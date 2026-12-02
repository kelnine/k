"""Python replica of the Fibo+Vol Pro [K] Confirmed-mode engine.

This mirrors src/fibo_vol_pro.pine.tpl step by step (same section numbering) so
that settings can be researched on real exchange data outside TradingView.
It uses the same closed-bar rules: setups are created on the confirmation bar,
orders are armed at that bar's close and can only fill from the next bar on.

Known, documented differences from TradingView:
* EMA/RSI/ATR warm-up seeds can differ slightly on the first few hundred bars.
* Pivot tie-breaking on exactly equal highs/lows may differ.
* The TradingView strategy's own broker emulator (bar magnifier) decides
  intrabar order on ambiguous bars; this engine (and the indicator's dashboard)
  use the conservative rule selected in the inputs.
"""
from __future__ import annotations

import dataclasses
import numpy as np
import pandas as pd
from numba import njit

EPS = 1e-12


# --------------------------------------------------------------------------- data
def load_1m(path) -> pd.DataFrame:
    df = pd.read_parquet(path)
    df.index = pd.to_datetime(df["open_time"], unit="ms", utc=True)
    return df.drop(columns=["open_time"])


def resample(df1: pd.DataFrame, minutes: int) -> pd.DataFrame:
    """Aggregate 1m bars to `minutes` bars (UTC aligned, like TradingView crypto charts).

    Adds two delta estimates for the chart bar:
      ltf_buy  : 1-minute intrabar classification (close vs open, ties by close vs previous close)
                 -> identical to the Pine request.security_lower_tf() method
      ohlc_buy : OHLC range-position estimate (research comparison only)
      bar_buy  : chart-bar direction (Pine fallback, used on 1-minute charts)
    and the genuine exchange-reported taker-buy volume for comparison only.
    """
    c, o, v = df1["close"].values, df1["open"].values, df1["volume"].values
    pc = np.concatenate([[o[0]], c[:-1]])
    d = np.where(c > o, 1.0, np.where(c < o, -1.0, np.where(c > pc, 1.0, np.where(c < pc, -1.0, 0.0))))
    buy1 = np.where(d > 0, v, np.where(d < 0, 0.0, v * 0.5))
    x = df1.assign(ltf_buy=buy1)
    if minutes == 1:
        out = x.copy()
        out["ltf_buy"] = np.nan  # no lower timeframe below 1m without seconds data
    else:
        rule = f"{minutes}min"
        out = x.resample(rule, label="left", closed="left").agg(
            {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum",
             "taker_buy_volume": "sum", "ltf_buy": "sum"}).dropna(subset=["open"])
    rg = (out["high"] - out["low"]).values
    out["ohlc_buy"] = np.where(rg > 0, out["volume"].values * (out["close"] - out["low"]).values / np.where(rg > 0, rg, 1), out["volume"].values * 0.5)
    # Pine fallback when no intrabars: classify the chart bar itself
    bc, bo, bv = out["close"].values, out["open"].values, out["volume"].values
    bpc = np.concatenate([[bo[0]], bc[:-1]])
    bd = np.where(bc > bo, 1.0, np.where(bc < bo, -1.0, np.where(bc > bpc, 1.0, np.where(bc < bpc, -1.0, 0.0))))
    out["bar_buy"] = np.where(bd > 0, bv, np.where(bd < 0, 0.0, bv * 0.5))
    return out


# --------------------------------------------------------------------------- indicators (Pine semantics)
@njit(cache=True)
def ema(x, n):
    a = 2.0 / (n + 1)
    out = np.empty_like(x)
    out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = a * x[i] + (1 - a) * out[i - 1]
    return out


@njit(cache=True)
def rma(x, n):
    out = np.full(len(x), np.nan)
    s = 0.0
    for i in range(len(x)):
        if i < n - 1:
            s += x[i]
        elif i == n - 1:
            s += x[i]
            out[i] = s / n
        else:
            out[i] = (out[i - 1] * (n - 1) + x[i]) / n
    return out


def atr(h, l, c, n):
    pc = np.concatenate([[np.nan], c[:-1]])
    tr = np.nanmax(np.vstack([h - l, np.abs(h - pc), np.abs(l - pc)]), axis=0)
    tr[0] = h[0] - l[0]
    return rma(tr, n)


def rsi(c, n):
    ch = np.diff(c, prepend=c[0])
    up = rma(np.maximum(ch, 0), n)
    dn = rma(np.maximum(-ch, 0), n)
    with np.errstate(divide="ignore", invalid="ignore"):
        r = np.where(dn == 0, 100.0, np.where(up == 0, 0.0, 100 - 100 / (1 + up / dn)))
    return r


@njit(cache=True)
def rolling_ext(h, l, n):
    """ta.highest/lowest and bar index of the extreme (most recent bar on ties, like ta.highestbars)."""
    m = len(h)
    hi = np.full(m, np.nan); lo = np.full(m, np.nan)
    hib = np.full(m, -1); lob = np.full(m, -1)
    for i in range(m):
        if i < n - 1:
            continue
        bh = i; bl = i
        for j in range(i, i - n, -1):
            if h[j] > h[bh]:
                bh = j
            if l[j] < l[bl]:
                bl = j
        hi[i] = h[bh]; lo[i] = l[bl]; hib[i] = bh; lob[i] = bl
    return hi, lo, hib, lob


@njit(cache=True)
def structure(h, l, c, n):
    """Confirmed pivots (len n), BOS/CHoCH trend, sweeps and FVG counts (mirrors Pine section)."""
    m = len(h)
    lastPH = np.full(m, np.nan); lastPL = np.full(m, np.nan)
    trend = np.zeros(m, np.int64); brkDir = np.zeros(m, np.int64); brkType = np.zeros(m, np.int64)  # 1 BOS, 2 CHoCH
    cBS = np.zeros(m, np.int64); cSS = np.zeros(m, np.int64); cBF = np.zeros(m, np.int64); cSF = np.zeros(m, np.int64)
    ph = np.nan; pl = np.nan; phB = True; plB = True; tr = 0; bd = 0; bt = 0
    bs = 0; ss = 0; bf = 0; sf = 0
    for i in range(m):
        bullSweep = (not np.isnan(pl)) and l[i] < pl and c[i] > pl
        bearSweep = (not np.isnan(ph)) and h[i] > ph and c[i] < ph
        if i >= 2 * n:
            k = i - n
            isH = True; isL = True
            for j in range(k - n, k + n + 1):
                if j == k:
                    continue
                if j < k:
                    if h[j] > h[k]: isH = False
                    if l[j] < l[k]: isL = False
                else:
                    if h[j] >= h[k]: isH = False
                    if l[j] <= l[k]: isL = False
            if isH:
                ph = h[k]; phB = False
            if isL:
                pl = l[k]; plB = False
        if (not phB) and (not np.isnan(ph)) and c[i] > ph:
            bt = 2 if tr == -1 else 1; bd = 1; tr = 1; phB = True
        if (not plB) and (not np.isnan(pl)) and c[i] < pl:
            bt = 2 if tr == 1 else 1; bd = -1; tr = -1; plB = True
        if bullSweep: bs += 1
        if bearSweep: ss += 1
        if i >= 2 and l[i] > h[i - 2]: bf += 1
        if i >= 2 and h[i] < l[i - 2]: sf += 1
        lastPH[i] = ph; lastPL[i] = pl; trend[i] = tr; brkDir[i] = bd; brkType[i] = bt
        cBS[i] = bs; cSS[i] = ss; cBF[i] = bf; cSF[i] = sf
    return lastPH, lastPL, trend, brkDir, brkType, cBS, cSS, cBF, cSF


@njit(cache=True)
def swing_events(h, l, c, atr_, rollHi, rollLo, n, R, engine, zzMult):
    """evDir, evBar, evPx, evSince per bar (engine 0 = held extreme, 1 = ATR zigzag)."""
    m = len(h)
    evDir = np.zeros(m, np.int64); evBar = np.full(m, -1); evPx = np.full(m, np.nan); evSince = np.full(m, np.nan)
    if engine == 0:
        for i in range(n + R, m):
            hiA = -1e300; loA = 1e300
            for j in range(i - R + 1, i + 1):
                hiA = max(hiA, h[j]); loA = min(loA, l[j])
            heldHi = h[i - R] > hiA and h[i - R] >= rollHi[i - R]
            heldLo = l[i - R] < loA and l[i - R] <= rollLo[i - R]
            if heldHi and not heldLo:
                evDir[i] = 1; evBar[i] = i - R; evPx[i] = h[i - R]; evSince[i] = loA
            elif heldLo and not heldHi:
                evDir[i] = -1; evBar[i] = i - R; evPx[i] = l[i - R]; evSince[i] = hiA
        return evDir, evBar, evPx, evSince
    zzDir = 1; zzHi = np.nan; zzHiBar = -1; zzLo = np.nan; zzLoBar = -1
    mnA = np.nan; mxA = np.nan; mnAB = -1; mxAB = -1
    for i in range(m):
        if np.isnan(atr_[i]):
            continue
        if np.isnan(zzHi):
            zzHi = h[i]; zzHiBar = i; zzLo = l[i]; zzLoBar = i
        elif zzDir == 1:
            if h[i] > zzHi:
                zzHi = h[i]; zzHiBar = i; mnA = np.nan; mnAB = -1
            else:
                if np.isnan(mnA) or l[i] < mnA:
                    mnA = l[i]; mnAB = i
                if c[i] < zzHi - zzMult * atr_[i]:
                    evDir[i] = 1; evBar[i] = zzHiBar; evPx[i] = zzHi; evSince[i] = mnA
                    zzDir = -1; zzLo = mnA; zzLoBar = mnAB; mxA = np.nan; mxAB = -1
        else:
            if l[i] < zzLo:
                zzLo = l[i]; zzLoBar = i; mxA = np.nan; mxAB = -1
            else:
                if np.isnan(mxA) or h[i] > mxA:
                    mxA = h[i]; mxAB = i
                if c[i] > zzLo + zzMult * atr_[i]:
                    evDir[i] = -1; evBar[i] = zzLoBar; evPx[i] = zzLo; evSince[i] = mxA
                    zzDir = 1; zzHi = mxA; zzHiBar = mxAB; mnA = np.nan; mnAB = -1
    return evDir, evBar, evPx, evSince


# --------------------------------------------------------------------------- parameters
@dataclasses.dataclass
class P:
    length: int = 90
    engine: int = 0            # 0 held extreme, 1 ATR zigzag
    confBars: int = 5
    zzMult: float = 2.0
    atrLen: int = 14
    minLegAtr: float = 0.0
    scamer: float = 1.0
    entry1: float = 0.8
    entry2: float = 0.75
    tp1: float = 0.5
    tp2: float = 0.4
    tp3: float = 0.3
    stopBuf: float = 0.0
    allowLong: bool = True
    allowShort: bool = True
    expiry: int = 60
    cancelExt: bool = True
    cancelTp1: bool = True
    entryMode: int = 1         # 1 E1 only, 2 E2 only, 3 both
    e1Weight: float = 50
    exitMode: int = 4          # 1 full TP1, 2 full TP2, 3 full TP3, 4 partial
    p1: float = 50
    p2: float = 30
    p3: float = 20
    runner: bool = False
    be: bool = True
    beFees: bool = True
    trail: bool = False
    trailAtr: float = 2.0
    ambig: int = 0             # 0 stop first, 1 open proximity
    feeMaker: float = 0.02
    feeTaker: float = 0.05
    slipTicks: int = 2
    funding: float = 0.01
    acct: float = 2500
    maxDD: float = 100
    ddTrailing: bool = False
    trailEquity: bool = False
    trailLock: bool = True
    split: float = 95
    cost: float = 95
    riskMode: int = 0          # 0 fixed, 1 % balance, 2 % remaining DD
    riskUsd: float = 5.0
    riskPct: float = 0.2
    riskDdPct: float = 5.0
    ddCap: float = 25
    maxLev: float = 20
    maxNotional: float = 0
    qtyStep: float = 0
    maxFeePct: float = 30
    dailyLoss: float = 25
    maxTrades: int = 3
    dayHour: int = 0
    payoutOn: bool = True
    payoutMin: float = 50
    payoutDays: int = 0
    restart: bool = True
    # confirmations
    cEma: bool = False
    cEma200: bool = False
    cRibbon: bool = False
    cHtf: bool = False
    htfMin: int = 240
    htfLen: int = 50
    cStruct: int = 0           # 0 off, 1 trend aligned, 2 BOS only, 3 CHoCH only
    msLen: int = 5
    cSweep: bool = False
    sweepTol: int = 3
    cFvg: bool = False
    cSd: bool = False
    sdDisp: float = 1.5
    cVol: bool = False
    volMinPct: float = 10
    volMinRv: float = 0
    cBr: bool = False
    brTol: float = 1.0
    cRsi: bool = False
    rsiLen: int = 14
    rsiLo: float = 30
    rsiHi: float = 70
    cAtr: bool = False
    atrMinPct: float = 0.05
    atrMaxPct: float = 3.0
    s247: bool = True
    sessMask: int = 0          # bit0 Asia, bit1 London, bit2 NY
    rvolLen: int = 20


SESS = {"Asia": (20 * 60, 3 * 60), "London": (3 * 60, 8 * 60), "New York": (8 * 60, 16 * 60)}


def in_sess(m, a, b):
    if a == b:
        return np.ones_like(m, dtype=bool)
    return (m >= a) & (m < b) if a < b else (m >= a) | (m < b)


# --------------------------------------------------------------------------- feature preparation
class Feat:
    pass


def prepare(df: pd.DataFrame, p: P, mintick: float, df1: pd.DataFrame | None = None, delta_src: str = "auto") -> Feat:
    f = Feat()
    f.idx = df.index
    o, h, l, c = (df[k].values.astype(np.float64) for k in ("open", "high", "low", "close"))
    v = df["volume"].values.astype(np.float64)
    f.o, f.h, f.l, f.c, f.v = o, h, l, c, v
    f.mintick = mintick
    f.barMin = (df.index[1] - df.index[0]).total_seconds() / 60.0
    f.atr = atr(h, l, c, p.atrLen)
    f.ema9 = ema(c, 9); f.ema20 = ema(c, 20); f.ema200 = ema(c, 200); f.emaH200 = ema(h, 200)
    f.rsi = rsi(c, p.rsiLen)
    f.volSma = pd.Series(v).rolling(p.rvolLen).mean().values
    if delta_src == "taker":
        buy = df["taker_buy_volume"].values
    elif delta_src == "ohlc":
        buy = df["ohlc_buy"].values
    elif np.all(np.isnan(df["ltf_buy"].values)):
        buy = df["bar_buy"].values
    else:
        buy = df["ltf_buy"].values
    f.delta = 2 * buy - v
    f.cumDelta = np.cumsum(f.delta); f.cumVol = np.cumsum(v)
    (f.lastPH, f.lastPL, f.trend, f.brkDir, f.brkType, f.cBS, f.cSS, f.cBF, f.cSF) = structure(h, l, c, p.msLen)
    # time features (New York)
    ny_open = df.index.tz_convert("America/New_York")
    close_t = df.index + pd.Timedelta(minutes=f.barMin)
    ny_close = close_t.tz_convert("America/New_York")
    f.nyMinOpen = (ny_open.hour * 60 + ny_open.minute).values
    nm = (ny_close.hour * 60 + ny_close.minute).values
    f.nyMinClose = nm
    shifted = (df.index - pd.Timedelta(hours=p.dayHour)).tz_convert("America/New_York")
    f.dayKey = (shifted.year * 10000 + shifted.month * 100 + shifted.day).values.astype(np.int64)
    ses = np.full(len(df), 3, np.int64)
    for k, name in [(2, "New York"), (1, "London"), (0, "Asia")]:
        a, b = SESS[name]
        ses[in_sess(f.nyMinOpen, a, b)] = k
    f.sesIdx = ses
    # HTF trend: previous completed HTF bar close and EMA (no lookahead)
    if p.cHtf:
        src = df1 if df1 is not None else df
        hc = src["close"].resample(f"{p.htfMin}min", label="left", closed="left").last().dropna()
        he = pd.Series(ema(hc.values, p.htfLen), index=hc.index)
        avail = hc.index + pd.Timedelta(minutes=p.htfMin)  # known at HTF bar close
        s_c = pd.Series(hc.values, index=avail); s_e = pd.Series(he.values, index=avail)
        f.htfC = s_c.reindex(df.index, method="ffill").values
        f.htfE = s_e.reindex(df.index, method="ffill").values
    else:
        f.htfC = np.full(len(df), np.nan); f.htfE = np.full(len(df), np.nan)
    set_swing(f, p)
    return f


def set_swing(f: Feat, p: P) -> Feat:
    """(Re)compute the lookback/engine dependent series in place."""
    key = (p.length, p.engine, p.confBars, p.zzMult)
    if getattr(f, "swing_key", None) == key:
        return f
    if getattr(f, "roll_len", None) != p.length:
        f.rollHi, f.rollLo, f.rollHiBar, f.rollLoBar = rolling_ext(f.h, f.l, p.length)
        f.roll_len = p.length
    f.evDir, f.evBar, f.evPx, f.evSince = swing_events(f.h, f.l, f.c, f.atr, f.rollHi, f.rollLo, p.length, p.confBars, p.engine, p.zzMult)
    f.swing_key = key
    return f


# --------------------------------------------------------------------------- the engine
@njit(cache=True)
def _zone_hit(tops, bots, cnt, a, b):
    zl = min(a, b); zh = max(a, b)
    for j in range(cnt):
        if zl <= tops[j] and zh >= bots[j]:
            return True
    return False


@njit(cache=True)
def run_core(o, h, l, c, v, atr_, ema9, ema20, ema200, emaH200, rsi_, volSma, htfC, htfE,
             rollHi, rollLo, rollHiBar, rollLoBar, cumDelta, cumVol,
             lastPH, lastPL, trend, brkDir, brkType, cBS, cSS, cBF, cSF,
             evDir, evBar, evPx, evSince, sesOk, sesIdx, dayKey, startBar,
             fp, ip, mintick, barMin):
    # float params
    (scamer, entry1, entry2, tp1, tp2, tp3, stopBuf, minLegAtr, e1Weight, p1, p2, p3, trailAtr,
     feeM, funding, acct, maxDD, split, riskUsd, riskPct, riskDdPct, ddCap, maxLev, maxNotional,
     qtyStep, maxFeePct, dailyLoss, payoutMin, sdDisp, volMinPct, volMinRv, brTol, rsiLo, rsiHi,
     atrMinPct, atrMaxPct) = (fp[0], fp[1], fp[2], fp[3], fp[4], fp[5], fp[6], fp[7], fp[8], fp[9], fp[10],
                                fp[11], fp[12], fp[13], fp[14], fp[15], fp[16], fp[17], fp[18], fp[19], fp[20],
                                fp[21], fp[22], fp[23], fp[24], fp[25], fp[26], fp[27], fp[28], fp[29], fp[30],
                                fp[31], fp[32], fp[33], fp[34], fp[35])
    (allowLong, allowShort, expiry, cancelExt, cancelTp1, entryMode, exitMode, runner, be, beFees, trail,
     ambig, slipTicks, ddTrailing, trailEquity, trailLock, riskMode, maxTrades, payoutOn, payoutDays, restart,
     cEma, cEma200, cRibbon, cHtf, cStruct, cSweep, sweepTol, cFvg, cSd, cVol, cBr, cRsi, cAtr) = (
        ip[0], ip[1], ip[2], ip[3], ip[4], ip[5], ip[6], ip[7], ip[8], ip[9], ip[10], ip[11], ip[12], ip[13],
        ip[14], ip[15], ip[16], ip[17], ip[18], ip[19], ip[20], ip[21], ip[22], ip[23], ip[24], ip[25], ip[26],
        ip[27], ip[28], ip[29], ip[30], ip[31], ip[32], ip[33])
    n = len(c)
    feeM = feeM / 100.0
    feeT = fp[36] / 100.0
    slip = slipTicks * mintick
    useE1 = entryMode != 2
    useE2 = entryMode != 1
    w1 = e1Weight / 100.0 if entryMode == 3 else (1.0 if useE1 else 0.0)
    w2 = 1.0 - w1
    fr1 = 0.0; fr2 = 0.0; fr3 = 0.0; frR = 0.0
    if exitMode == 1:
        fr1 = 1.0
    elif exitMode == 2:
        fr2 = 1.0
    elif exitMode == 3:
        fr3 = 1.0
    else:
        sP = p1 + p2 + p3
        k = 100.0 / sP if sP > 100 else 1.0
        fr1 = p1 * k / 100; fr2 = p2 * k / 100; fr3 = p3 * k / 100
        rest = max(0.0, 1 - fr1 - fr2 - fr3)
        if runner:
            frR = rest
        else:
            fr3 += rest
    # S/D zones
    dzT = np.zeros(10); dzB = np.zeros(10); dzN = 0
    szT = np.zeros(10); szB = np.zeros(10); szN = 0
    # account
    acctBal = acct; acctPeak = acct; acctFloor = acct - maxDD; acctDead = False
    breaches = 0; accounts = 1; payouts = 0; paidOut = 0.0; daysTraded = 0; lastTradeDay = 0
    dayPnl = 0.0; dayTrades = 0
    # trade log
    T = np.zeros((n // 2 + 10, 14))
    nt = 0
    # setup state
    sState = 0; sDir = 0; sH = np.nan; sL = np.nan; sOB = -1; sXB = -1; sCB = -1
    sStop = np.nan; sE1 = np.nan; sE2 = np.nan; sT1 = np.nan; sT2 = np.nan; sT3 = np.nan
    sQ1 = 0.0; sQ2 = 0.0; sRisk = 0.0; sRiskFilled = 0.0; sF1 = False; sF2 = False
    sQty = 0.0; sBase = 0.0; sAvg = np.nan; sCur = np.nan; sTp = 0; sBeOn = False; sTrailOn = False
    sExt = np.nan; sNet = 0.0; sTp1Hit = False; sTp2Hit = False; sTp3Hit = False; sArmed = False
    sSes = 3; sAcctLive = True; sFillBar = -1
    stSetups = 0; stInvalid = 0; stFiltered = 0; stStale = 0; stSkipped = 0
    minEq = acct
    for t in range(n):
        if t > 0 and dayKey[t] != dayKey[t - 1]:
            dayPnl = 0.0; dayTrades = 0
        # S/D zone maintenance (Pine computes before the engine)
        if t >= 1 and not np.isnan(atr_[t]):
            body = abs(c[t] - o[t])
            if c[t] > o[t] and body >= sdDisp * atr_[t]:
                if dzN == 10:
                    dzT[:9] = dzT[1:]; dzB[:9] = dzB[1:]; dzN = 9
                dzT[dzN] = max(o[t - 1], c[t - 1]); dzB[dzN] = l[t - 1]; dzN += 1
            if c[t] < o[t] and body >= sdDisp * atr_[t]:
                if szN == 10:
                    szT[:9] = szT[1:]; szB[:9] = szB[1:]; szN = 9
                szT[szN] = h[t - 1]; szB[szN] = min(o[t - 1], c[t - 1]); szN += 1
        j = dzN - 1
        while j >= 0:
            if c[t] < dzB[j]:
                dzT[j:dzN - 1] = dzT[j + 1:dzN].copy(); dzB[j:dzN - 1] = dzB[j + 1:dzN].copy(); dzN -= 1
            j -= 1
        j = szN - 1
        while j >= 0:
            if c[t] > szT[j]:
                szT[j:szN - 1] = szT[j + 1:szN].copy(); szB[j:szN - 1] = szB[j + 1:szN].copy(); szN -= 1
            j -= 1

        evInv = False; evNew = False; evClose = False
        # 1) fills & exits
        if sState >= 1:
            posAtOpen = sQty > EPS
            if posAtOpen:
                sNet -= sQty * c[t] * (funding / 100.0) * (barMin / 480.0)
            canFill = sTp == 0 and (sState == 2 or sArmed)
            newFill = False
            stopped = False
            if posAtOpen and ((sDir == 1 and o[t] <= sCur) or (sDir == -1 and o[t] >= sCur)):
                px = o[t] - sDir * slip
                sNet += sQty * (px - sAvg) * sDir - sQty * px * feeT
                sQty = 0.0; stopped = True
            if (not stopped) and canFill:
                if useE2 and (not sF2) and sQ2 > 0 and ((sDir == 1 and l[t] <= sE2) or (sDir == -1 and h[t] >= sE2)):
                    px = min(o[t], sE2) if sDir == 1 else max(o[t], sE2)
                    sNet -= sQ2 * px * feeM
                    sAvg = ((0.0 if np.isnan(sAvg) else sAvg) * sQty + px * sQ2) / (sQty + sQ2)
                    sQty += sQ2; sF2 = True
                    sRiskFilled += sQ2 * (abs(sE2 - sStop) + feeM * sE2 + feeT * sStop + slip)
                    newFill = True
                if useE1 and (not sF1) and sQ1 > 0 and ((sDir == 1 and l[t] <= sE1) or (sDir == -1 and h[t] >= sE1)):
                    px = min(o[t], sE1) if sDir == 1 else max(o[t], sE1)
                    sNet -= sQ1 * px * feeM
                    sAvg = ((0.0 if np.isnan(sAvg) else sAvg) * sQty + px * sQ1) / (sQty + sQ1)
                    sQty += sQ1; sF1 = True
                    sRiskFilled += sQ1 * (abs(sE1 - sStop) + feeM * sE1 + feeT * sStop + slip)
                    newFill = True
                if newFill:
                    sBase = sQty
                    if sState == 1:
                        sState = 2; sFillBar = t; sSes = sesIdx[t]; sAcctLive = not acctDead
                        dayTrades += 1
                        if dayKey[t] != lastTradeDay:
                            daysTraded += 1; lastTradeDay = dayKey[t]
            if (not stopped) and sQty > EPS:
                stopTouch = l[t] <= sCur if sDir == 1 else h[t] >= sCur
                h1 = (not sTp1Hit) and (h[t] >= sT1 if sDir == 1 else l[t] <= sT1)
                h2 = (not sTp2Hit) and (h[t] >= sT2 if sDir == 1 else l[t] <= sT2)
                h3 = (not sTp3Hit) and (h[t] >= sT3 if sDir == 1 else l[t] <= sT3)
                if newFill:
                    h1 = h1 and (c[t] >= sT1 if sDir == 1 else c[t] <= sT1)
                    h2 = h2 and (c[t] >= sT2 if sDir == 1 else c[t] <= sT2)
                    h3 = h3 and (c[t] >= sT3 if sDir == 1 else c[t] <= sT3)
                highFirst = ambig == 1 and (not newFill) and (((h[t] - o[t]) < (o[t] - l[t])) if sDir == 1 else ((o[t] - l[t]) < (h[t] - o[t])))
                tpsFirst = (not stopTouch) or highFirst
                if tpsFirst:
                    if h1:
                        sTp1Hit = True
                        q = min(sQty, sBase * fr1)
                        px = sT1 if newFill else (max(o[t], sT1) if sDir == 1 else min(o[t], sT1))
                        if q > EPS:
                            sNet += q * (px - sAvg) * sDir - q * px * feeM; sQty -= q
                        sTp = 1
                    if h2 and sTp1Hit:
                        sTp2Hit = True
                        q = min(sQty, sBase * fr2)
                        px = sT2 if newFill else (max(o[t], sT2) if sDir == 1 else min(o[t], sT2))
                        if q > EPS:
                            sNet += q * (px - sAvg) * sDir - q * px * feeM; sQty -= q
                        sTp = 2
                    if h3 and sTp2Hit:
                        sTp3Hit = True
                        q = min(sQty, sBase * fr3)
                        px = sT3 if newFill else (max(o[t], sT3) if sDir == 1 else min(o[t], sT3))
                        if q > EPS:
                            sNet += q * (px - sAvg) * sDir - q * px * feeM; sQty -= q
                        sTp = 3
                if stopTouch and sQty > EPS:
                    px = sCur - sDir * slip
                    sNet += sQty * (px - sAvg) * sDir - sQty * px * feeT
                    sQty = 0.0; stopped = True
            if sState == 2 and sQty <= EPS:
                evClose = True
        # 2) record finished trade
        if evClose:
            net = sNet
            rr = net / sRiskFilled if sRiskFilled > 0 else 0.0
            T[nt, 0] = sFillBar; T[nt, 1] = t; T[nt, 2] = sDir; T[nt, 3] = net; T[nt, 4] = rr
            T[nt, 5] = sRiskFilled; T[nt, 6] = 1.0 if sTp1Hit else 0.0; T[nt, 7] = 1.0 if sTp2Hit else 0.0
            T[nt, 8] = 1.0 if sTp3Hit else 0.0; T[nt, 9] = sSes; T[nt, 10] = sCB; T[nt, 11] = (1.0 if sF1 else 0.0) + (2.0 if sF2 else 0.0)
            T[nt, 12] = accounts; T[nt, 13] = 1.0 if sAcctLive else 0.0
            nt += 1
            dayPnl += net
            if sAcctLive and not acctDead:
                acctBal += net
                if ddTrailing and not trailEquity:
                    acctPeak = max(acctPeak, acctBal)
                if ddTrailing:
                    acctFloor = max(acctFloor, acctPeak - maxDD)
                    if trailLock:
                        acctFloor = min(acctFloor, acct)
                if acctBal <= acctFloor:
                    breaches += 1; acctDead = True
            sState = 0
        # 3) intrabar equity
        if sState == 2 and sAcctLive and not acctDead:
            worst = l[t] if sDir == 1 else h[t]
            best = h[t] if sDir == 1 else l[t]
            eqW = acctBal + sNet + sQty * (worst - sAvg) * sDir
            eqB = acctBal + sNet + sQty * (best - sAvg) * sDir
            minEq = min(minEq, eqW)
            if ddTrailing and trailEquity:
                acctPeak = max(acctPeak, eqB)
                acctFloor = max(acctFloor, acctPeak - maxDD)
                if trailLock:
                    acctFloor = min(acctFloor, acct)
            if eqW <= acctFloor:
                breaches += 1; acctDead = True
        if acctDead and restart and sState != 2:
            acctDead = False; acctBal = acct; acctPeak = acct; acctFloor = acct - maxDD
            accounts += 1; daysTraded = 0; lastTradeDay = 0
        if payoutOn and (not acctDead) and sState != 2 and acctBal - acct >= max(payoutMin, 0.01) and daysTraded >= payoutDays:
            paidOut += (acctBal - acct) * split / 100.0; payouts += 1
            acctBal = acct; acctPeak = acct; acctFloor = acct - maxDD; daysTraded = 0; lastTradeDay = 0
        # 4) stop management
        if sState == 2:
            if sTp1Hit and be and not sBeOn:
                bev = sAvg * (1 + ((feeM + feeT) if beFees else 0.0)) if sDir == 1 else sAvg * (1 - ((feeM + feeT) if beFees else 0.0))
                sCur = max(sCur, bev) if sDir == 1 else min(sCur, bev)
                sBeOn = True
            trailStart = (trail and sTp2Hit) or (frR > 0 and sTp3Hit)
            if trailStart and not sTrailOn:
                sTrailOn = True; sExt = h[t] if sDir == 1 else l[t]
            if sTrailOn:
                sExt = max(sExt, h[t]) if sDir == 1 else min(sExt, l[t])
                tr = sExt - trailAtr * atr_[t] if sDir == 1 else sExt + trailAtr * atr_[t]
                sCur = max(sCur, tr) if sDir == 1 else min(sCur, tr)
            if sTp1Hit and cancelTp1:
                if not sF1: sQ1 = 0.0
                if not sF2: sQ2 = 0.0
        # 5) invalidation
        if sState == 1:
            extBroken = h[t] > sH if sDir == 1 else l[t] < sL
            if t - sCB >= expiry:
                evInv = True
            elif cancelExt and extBroken:
                evInv = True
            if evInv:
                stInvalid += 1; sState = 0
        # 6) new setup
        if evDir[t] != 0 and t >= startBar and not np.isnan(atr_[t]):
            off = t - evBar[t]
            okDir = allowLong if evDir[t] == 1 else allowShort
            if off >= 0 and off < 900 and okDir:
                d = evDir[t]
                xBar = evBar[t]
                if d == 1:
                    H = evPx[t]; L = rollLo[t - off]; oBar = rollLoBar[t - off]
                else:
                    L = evPx[t]; H = rollHi[t - off]; oBar = rollHiBar[t - off]
                rng = H - L
                if oBar < xBar and rng > 0 and oBar >= 0 and t - oBar + sweepTol + 2 < 1000:
                    stSetups += 1
                    nStop = (H - scamer * rng if d == 1 else L + scamer * rng) - d * stopBuf * atr_[t]
                    nE1 = H - entry1 * rng if d == 1 else L + entry1 * rng
                    nE2 = H - entry2 * rng if d == 1 else L + entry2 * rng
                    nT1 = H - tp1 * rng if d == 1 else L + tp1 * rng
                    nT2 = H - tp2 * rng if d == 1 else L + tp2 * rng
                    nT3 = H - tp3 * rng if d == 1 else L + tp3 * rng
                    if useE1 and useE2:
                        shallow = max(nE1, nE2) if d == 1 else min(nE1, nE2)
                    else:
                        shallow = nE1 if useE1 else nE2
                    stale = evSince[t] <= shallow if d == 1 else evSince[t] >= shallow
                    ok = True
                    if minLegAtr > 0 and rng < minLegAtr * atr_[t]:
                        ok = False
                    if cStruct != 0:
                        want = 1 if cStruct == 2 else 2
                        okS = trend[t] == d and (cStruct == 1 or (brkDir[t] == d and brkType[t] == want))
                        if not okS:
                            ok = False
                    if cSweep:
                        a1 = t - xBar
                        a2 = min(t - oBar + sweepTol + 1, t)
                        nSw = (cBS[t - a1] - cBS[t - a2]) if d == 1 else (cSS[t - a1] - cSS[t - a2])
                        if nSw <= 0:
                            ok = False
                    if cFvg:
                        nF = (cBF[xBar] - cBF[oBar]) if d == 1 else (cSF[xBar] - cSF[oBar])
                        if nF <= 0:
                            ok = False
                    if cVol:
                        a2 = min(t - oBar + 1, t)
                        legD = cumDelta[xBar] - cumDelta[t - a2]
                        legV = cumVol[xBar] - cumVol[t - a2]
                        legPct = legD / legV * 100 * d if legV > 0 else 0.0
                        vs = volSma[oBar]
                        legRv = (legV / (xBar - oBar + 1)) / vs if (not np.isnan(vs)) and vs > 0 else 0.0
                        if legPct < volMinPct or (volMinRv > 0 and legRv < volMinRv):
                            ok = False
                    if cSd:
                        za = nE1 if useE1 else nE2
                        zb = nE2 if useE2 else nE1
                        hit = _zone_hit(dzT, dzB, dzN, za, zb) if d == 1 else _zone_hit(szT, szB, szN, za, zb)
                        if not hit:
                            ok = False
                    if cBr:
                        lvl = lastPH[oBar] if d == 1 else lastPL[oBar]
                        okB = (not np.isnan(lvl)) and lvl < H and lvl > L and abs(shallow - lvl) <= brTol * atr_[t]
                        if not okB:
                            ok = False
                    remain = acctBal - acctFloor
                    if riskMode == 0:
                        risk = riskUsd
                    elif riskMode == 1:
                        risk = acctBal * riskPct / 100
                    else:
                        risk = remain * riskDdPct / 100
                    if ddCap > 0:
                        risk = min(risk, remain * ddCap / 100)
                    pu1 = abs(nE1 - nStop) + feeM * nE1 + feeT * nStop + slip
                    pu2 = abs(nE2 - nStop) + feeM * nE2 + feeT * nStop + slip
                    if d == 1:
                        geomOk = nStop < min(nE1, nE2) and nT3 > nT2 and nT2 > nT1 and nT1 > max(nE1, nE2)
                    else:
                        geomOk = nStop > max(nE1, nE2) and nT3 < nT2 and nT2 < nT1 and nT1 < min(nE1, nE2)
                    q1 = risk * w1 / pu1 if (useE1 and geomOk) else 0.0
                    q2 = risk * w2 / pu2 if (useE2 and geomOk) else 0.0
                    notional = q1 * nE1 + q2 * nE2
                    maxNot = acctBal * maxLev
                    if maxNotional > 0:
                        maxNot = min(maxNot, maxNotional)
                    if notional > maxNot and notional > 0:
                        q1 *= maxNot / notional; q2 *= maxNot / notional
                    if qtyStep > 0:
                        q1 = np.floor(q1 / qtyStep) * qtyStep; q2 = np.floor(q2 / qtyStep) * qtyStep
                    dist = abs(shallow - nStop)
                    feeShare = (feeM * shallow + feeT * nStop) / dist * 100 if dist > 0 else 100.0
                    sizeOk = q1 + q2 > 0 and risk > 0 and feeShare <= maxFeePct and not acctDead
                    if not geomOk:
                        ok = False
                    if stale:
                        stStale += 1
                    elif (not ok) or (not sizeOk):
                        stFiltered += 1
                    elif sState == 2:
                        stSkipped += 1
                    else:
                        if sState == 1:
                            stInvalid += 1
                        sState = 1; sDir = d; sH = H; sL = L; sOB = oBar; sXB = xBar; sCB = t
                        sStop = nStop; sCur = nStop; sE1 = nE1; sE2 = nE2; sT1 = nT1; sT2 = nT2; sT3 = nT3
                        sQ1 = q1; sQ2 = q2; sRisk = q1 * pu1 + q2 * pu2; sRiskFilled = 0.0
                        sF1 = False; sF2 = False; sQty = 0.0; sBase = 0.0; sAvg = np.nan; sTp = 0
                        sBeOn = False; sTrailOn = False; sExt = np.nan; sNet = 0.0
                        sTp1Hit = False; sTp2Hit = False; sTp3Hit = False; sSes = 3; sFillBar = -1
        # 7) arm for next bar
        if sState == 1:
            d = sDir
            okA = sesOk[t] and not acctDead
            if cEma:
                okA = okA and (ema9[t] > ema20[t] if d == 1 else ema9[t] < ema20[t])
            if cEma200:
                okA = okA and (c[t] > ema200[t] if d == 1 else c[t] < ema200[t])
            if cRibbon:
                okA = okA and (c[t] > max(emaH200[t], ema200[t]) if d == 1 else c[t] < min(emaH200[t], ema200[t]))
            if cHtf:
                okA = okA and (not np.isnan(htfE[t])) and (htfC[t] > htfE[t] if d == 1 else htfC[t] < htfE[t])
            if cRsi:
                okA = okA and ((rsi_[t] >= rsiLo and rsi_[t] <= rsiHi) if d == 1 else (rsi_[t] >= 100 - rsiHi and rsi_[t] <= 100 - rsiLo))
            if cAtr:
                ap = atr_[t] / c[t] * 100
                okA = okA and ap >= atrMinPct and ap <= atrMaxPct
            if dailyLoss > 0:
                okA = okA and dayPnl > -dailyLoss
            if maxTrades > 0:
                okA = okA and dayTrades < maxTrades
            sArmed = okA
        else:
            sArmed = False
    summary = np.array([breaches, accounts, payouts, paidOut, stSetups, stInvalid, stFiltered, stStale, stSkipped, acctBal, minEq])
    return T[:nt], summary


def pack(p: P):
    fp = np.array([p.scamer, p.entry1, p.entry2, p.tp1, p.tp2, p.tp3, p.stopBuf, p.minLegAtr, p.e1Weight, p.p1, p.p2, p.p3,
                   p.trailAtr, p.feeMaker, p.funding, p.acct, p.maxDD, p.split, p.riskUsd, p.riskPct, p.riskDdPct, p.ddCap,
                   p.maxLev, p.maxNotional, p.qtyStep, p.maxFeePct, p.dailyLoss, p.payoutMin, p.sdDisp, p.volMinPct,
                   p.volMinRv, p.brTol, p.rsiLo, p.rsiHi, p.atrMinPct, p.atrMaxPct, p.feeTaker], dtype=np.float64)
    ip = np.array([p.allowLong, p.allowShort, p.expiry, p.cancelExt, p.cancelTp1, p.entryMode, p.exitMode, p.runner, p.be,
                   p.beFees, p.trail, p.ambig, p.slipTicks, p.ddTrailing, p.trailEquity, p.trailLock, p.riskMode, p.maxTrades,
                   p.payoutOn, p.payoutDays, p.restart, p.cEma, p.cEma200, p.cRibbon, p.cHtf, p.cStruct, p.cSweep, p.sweepTol,
                   p.cFvg, p.cSd, p.cVol, p.cBr, p.cRsi, p.cAtr], dtype=np.int64)
    return fp, ip


TRADE_COLS = ["fill_bar", "exit_bar", "dir", "net", "R", "risk", "tp1", "tp2", "tp3", "session", "conf_bar", "fills", "account", "acct_live"]
SUM_COLS = ["breaches", "accounts", "payouts", "paid_out", "setups", "invalid", "filtered", "stale", "skipped", "final_balance", "min_equity"]


def session_ok(f: Feat, p: P):
    """Session gate for the NEXT bar (evaluated on the closing bar's close time, like Pine)."""
    ok = np.ones(len(f.c), bool)
    if not p.s247:
        ok[:] = False
        for bit, name in [(1, "Asia"), (2, "London"), (4, "New York")]:
            if p.sessMask & bit:
                a, b = SESS[name]
                ok |= in_sess(f.nyMinClose, a, b)
    return ok


def run(f: Feat, p: P, start_bar: int = 0):
    fp, ip = pack(p)
    f.sesOk = session_ok(f, p)
    T, S = run_core(f.o, f.h, f.l, f.c, f.v, f.atr, f.ema9, f.ema20, f.ema200, f.emaH200, f.rsi, f.volSma, f.htfC, f.htfE,
                    f.rollHi, f.rollLo, f.rollHiBar.astype(np.int64), f.rollLoBar.astype(np.int64), f.cumDelta, f.cumVol,
                    f.lastPH, f.lastPL, f.trend, f.brkDir, f.brkType, f.cBS, f.cSS, f.cBF, f.cSF,
                    f.evDir, f.evBar.astype(np.int64), f.evPx, f.evSince, f.sesOk, f.sesIdx, f.dayKey, start_bar,
                    fp, ip, f.mintick, f.barMin)
    tr = pd.DataFrame(T, columns=TRADE_COLS)
    if len(tr):
        tr["time"] = f.idx[tr["fill_bar"].astype(int).values]
    return tr, dict(zip(SUM_COLS, S))
