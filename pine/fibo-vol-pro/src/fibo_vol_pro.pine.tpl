//@version=6
// ============================================================================
//  Fibo+Vol Pro [K]
//  Upgrade of "Custom Fibo + Volume Buy/Sell" (original concept & ratios kept).
//  BUILD FILE: generated from src/fibo_vol_pro.pine.tpl by build.py.
//  The indicator and the strategy share byte-identical signal/trade logic;
//  only the declaration and the order-routing block differ.
//
//  IMPORTANT
//  * All buy/sell volume and delta values are ESTIMATES derived from price
//    action (lower-timeframe candle direction, or the chart bar direction).
//    They are NOT exchange-reported aggressor (taker) volume.
//  * Statistics are a simulation using conservative intrabar assumptions.
//    They are not a guarantee of future results.
// ============================================================================
//#if INDICATOR
indicator("Fibo+Vol Pro [K]", shorttitle = "Fibo+Vol Pro", overlay = true, max_lines_count = 500, max_labels_count = 500, max_boxes_count = 50, max_bars_back = 1000)
//#endif
//#if STRATEGY
strategy("Fibo+Vol Pro [K] Strategy", shorttitle = "Fibo+Vol Pro S", overlay = true, max_lines_count = 500, max_labels_count = 500, max_boxes_count = 50, max_bars_back = 1000, initial_capital = 2500, currency = currency.USD, default_qty_type = strategy.fixed, default_qty_value = 1, pyramiding = 2, commission_type = strategy.commission.percent, commission_value = 0.05, slippage = 2, margin_long = 1, margin_short = 1, process_orders_on_close = false, calc_on_every_tick = false, use_bar_magnifier = true, fill_orders_on_standard_ohlc = true)
//#endif

// ============================================================================
// INPUTS
// ============================================================================
G_MODE = "① Mode & swing structure"
i_mode      = input.string("Confirmed", "Mode", options = ["Confirmed", "Dynamic (original, repaints)"], group = G_MODE, tooltip = "Confirmed: closed-bar swing confirmation, frozen levels, simulated trades, statistics and alerts.\nDynamic: the original rolling highest/lowest Fibonacci for market analysis only (levels move, no trades or statistics).")
i_len       = input.int(90, "Swing lookback (bars)", minval = 5, maxval = 500, group = G_MODE)
i_engine    = input.string("Held extreme", "Swing confirmation", options = ["Held extreme", "ATR zigzag"], group = G_MODE, tooltip = "Held extreme: the lookback high (low) is confirmed once no bar has exceeded it for N closed bars (pivot-style, fixed lag).\nATR zigzag: the extreme is confirmed once price closes a set ATR multiple away from it (adaptive lag).")
i_confBars  = input.int(5, "Held extreme: confirmation bars", minval = 1, maxval = 50, group = G_MODE)
i_zzMult    = input.float(2.0, "ATR zigzag: reversal (x ATR)", minval = 0.25, step = 0.25, group = G_MODE)
i_atrLen    = input.int(14, "ATR length", minval = 1, group = G_MODE)
i_minLegAtr = input.float(0.0, "Minimum swing size (x ATR, 0 = off)", minval = 0, step = 0.5, group = G_MODE)

G_FIB = "② Fibonacci levels"
i_scamer = input.float(1.0,  "Scamer / Stop loss", step = 0.05, group = G_FIB)
i_entry1 = input.float(0.8,  "Entry 1",            step = 0.05, group = G_FIB)
i_entry2 = input.float(0.75, "Entry 2",            step = 0.05, group = G_FIB)
i_tp1    = input.float(0.5,  "TP 1",               step = 0.05, group = G_FIB)
i_tp2    = input.float(0.4,  "TP 2",               step = 0.05, group = G_FIB)
i_tp3    = input.float(0.3,  "TP 3",               step = 0.05, group = G_FIB)
i_stopBuf = input.float(0.0, "Stop buffer beyond Scamer (x ATR)", minval = 0, step = 0.05, group = G_FIB)

G_LIFE = "③ Setup lifecycle"
i_allowLong  = input.bool(true, "Allow long setups", group = G_LIFE)
i_allowShort = input.bool(true, "Allow short setups", group = G_LIFE)
i_expiry     = input.int(60, "Expire unfilled setup after (bars)", minval = 1, group = G_LIFE)
i_cancelExt  = input.bool(true, "Invalidate if swing extreme is exceeded before fill", group = G_LIFE)
i_cancelTp1  = input.bool(true, "Cancel unfilled entry once TP1 is reached", group = G_LIFE)

G_EXEC = "④ Trade management"
i_entryMode = input.string("Entry 1 only", "Entries", options = ["Entry 1 only", "Entry 2 only", "Both entries"], group = G_EXEC)
i_e1Weight  = input.float(50, "Both entries: % of risk on Entry 1", minval = 0, maxval = 100, step = 5, group = G_EXEC)
i_exitMode  = input.string("Partial take profits", "Exit plan", options = ["Full exit at TP1", "Full exit at TP2", "Full exit at TP3", "Partial take profits"], group = G_EXEC)
i_p1        = input.float(50, "Partial: % closed at TP1", minval = 0, maxval = 100, group = G_EXEC)
i_p2        = input.float(30, "Partial: % closed at TP2", minval = 0, maxval = 100, group = G_EXEC)
i_p3        = input.float(20, "Partial: % closed at TP3", minval = 0, maxval = 100, group = G_EXEC)
i_runner    = input.bool(false, "Runner: keep the unallocated % with a trailing stop", group = G_EXEC)
i_be        = input.bool(true, "Break-even stop after TP1", group = G_EXEC)
i_beFees    = input.bool(true, "Break-even includes round-trip fees", group = G_EXEC)
i_trail     = input.bool(false, "Trailing stop after TP2", group = G_EXEC)
i_trailAtr  = input.float(2.0, "Trailing distance (x ATR)", minval = 0.1, step = 0.1, group = G_EXEC)
i_ambig     = input.string("Stop first (conservative)", "Bar touches stop and target", options = ["Stop first (conservative)", "Open proximity (TradingView-like)"], group = G_EXEC)
i_feeMaker  = input.float(0.02, "Limit order fee: entries & targets (%)", minval = 0, step = 0.005, group = G_EXEC, tooltip = "Maker fee. Set to your exchange's actual schedule (default is a typical perp maker tier, not verified for Vest).")
i_feeTaker  = input.float(0.05, "Market order fee: stops (%)", minval = 0, step = 0.005, group = G_EXEC, tooltip = "Taker fee. The strategy's Properties > Commission applies ONE rate to every fill; set it between these two (or to the taker rate for a conservative report).")
i_slipTicks = input.int(2, "Stop slippage (ticks)", minval = 0, group = G_EXEC, tooltip = "Keep equal to the strategy's Properties > Slippage.")
i_funding   = input.float(0.01, "Funding cost per 8h (%) (always charged)", minval = 0, step = 0.005, group = G_EXEC)

G_RISK = "⑤ Risk & prop firm"
i_acct      = input.float(2500, "Account size ($)", minval = 1, group = G_RISK)
i_maxDD     = input.float(100, "Maximum drawdown ($)", minval = 1, group = G_RISK)
i_ddModel   = input.string("Static", "Drawdown model", options = ["Static", "Trailing"], group = G_RISK)
i_trailBase = input.string("Closed balance", "Trailing drawdown follows", options = ["Closed balance", "Intrabar equity"], group = G_RISK)
i_trailLock = input.bool(true, "Trailing floor stops at starting balance", group = G_RISK)
i_split     = input.float(95, "Profit split (%)", minval = 0, maxval = 100, group = G_RISK)
i_cost      = input.float(95, "Account purchase cost ($)", minval = 0, group = G_RISK)
i_riskMode  = input.string("Fixed $", "Risk per trade", options = ["Fixed $", "% of balance", "% of remaining drawdown"], group = G_RISK)
i_riskUsd   = input.float(5.0, "Fixed risk ($) [test 2.5 / 5 / 10 / 15 / 20]", minval = 0.1, step = 2.5, group = G_RISK)
i_riskPct   = input.float(0.2, "Risk (% of balance)", minval = 0.01, step = 0.05, group = G_RISK)
i_riskDdPct = input.float(5.0, "Risk (% of remaining drawdown)", minval = 0.1, step = 0.5, group = G_RISK)
i_ddCap     = input.float(25, "Never risk more than (% of remaining drawdown, 0 = off)", minval = 0, maxval = 100, group = G_RISK)
i_maxLev    = input.float(20, "Maximum leverage (x)", minval = 1, group = G_RISK)
i_maxNotional = input.float(0, "Maximum notional per setup ($, 0 = off)", minval = 0, group = G_RISK)
i_qtyStep   = input.float(0, "Quantity step (0 = no rounding)", minval = 0, group = G_RISK)
i_maxFeePct = input.float(30, "Skip setup if fees exceed (% of risk)", minval = 1, maxval = 100, group = G_RISK)
i_dailyLoss = input.float(25, "Daily loss limit ($, 0 = off)", minval = 0, group = G_RISK)
i_maxTrades = input.int(3, "Maximum trades per day (0 = off)", minval = 0, group = G_RISK)
i_dayHour   = input.int(0, "Trading day starts at (New York hour)", minval = 0, maxval = 23, group = G_RISK)
i_payoutOn  = input.bool(true, "Simulate payout withdrawals", group = G_RISK)
i_payoutMin = input.float(50, "Payout: minimum profit ($)", minval = 0, group = G_RISK)
i_payoutDays = input.int(0, "Payout: minimum trading days", minval = 0, group = G_RISK)
i_restart   = input.bool(true, "After a breach, simulate buying a new account", group = G_RISK)

G_CONF = "⑥ Entry confirmations (all optional)"
i_cEma      = input.bool(false, "EMA 9 / EMA 20 alignment", group = G_CONF)
i_cEma200   = input.bool(false, "EMA 200 trend filter", group = G_CONF)
i_cRibbon   = input.bool(false, "200 EMA high/close ribbon", group = G_CONF)
i_cHtf      = input.bool(false, "Higher-timeframe trend", inline = "htf", group = G_CONF)
i_htfTf     = input.timeframe("240", "", inline = "htf", group = G_CONF)
i_htfLen    = input.int(50, "HTF EMA length", minval = 1, group = G_CONF)
i_cStruct   = input.string("Off", "Market structure", options = ["Off", "Trend aligned", "BOS only", "CHoCH only"], group = G_CONF)
i_msLen     = input.int(5, "Structure pivot length", minval = 1, group = G_CONF)
i_cSweep    = input.bool(false, "Liquidity sweep at swing origin", group = G_CONF)
i_sweepTol  = input.int(3, "Sweep tolerance (bars before origin)", minval = 0, group = G_CONF)
i_cFvg      = input.bool(false, "Fair value gap inside the impulse", group = G_CONF)
i_cSd       = input.bool(false, "Entry zone overlaps supply/demand zone", group = G_CONF)
i_sdDisp    = input.float(1.5, "S/D displacement body (x ATR)", minval = 0.1, step = 0.1, group = G_CONF)
i_cVol      = input.bool(false, "Volume confirmation (impulse delta)", group = G_CONF)
i_cBr       = input.bool(false, "Breakout and retest", group = G_CONF)
i_brTol     = input.float(1.0, "Retest tolerance (x ATR)", minval = 0.1, step = 0.1, group = G_CONF)
i_cRsi      = input.bool(false, "RSI band", group = G_CONF)
i_rsiLen    = input.int(14, "RSI length", minval = 2, group = G_CONF)
i_rsiLo     = input.float(30, "RSI band low (long) / mirrored for short", minval = 0, maxval = 100, group = G_CONF)
i_rsiHi     = input.float(70, "RSI band high (long) / mirrored for short", minval = 0, maxval = 100, group = G_CONF)
i_cAtr      = input.bool(false, "ATR volatility filter", group = G_CONF)
i_atrMinPct = input.float(0.05, "ATR min (% of price)", minval = 0, step = 0.01, group = G_CONF)
i_atrMaxPct = input.float(3.0, "ATR max (% of price)", minval = 0, step = 0.1, group = G_CONF)

G_VOL = "⑦ Volume & delta (estimated)"
i_ltfMode   = input.string("Auto", "Delta source timeframe", options = ["Auto", "Custom", "Off (bar direction)"], group = G_VOL, tooltip = "Auto: 1-minute intrabars up to the 4H chart, 5-minute above. On a 1-minute chart, or where intrabars are not available, the delta falls back to classifying the chart bar by direction.")
i_ltfCustom = input.timeframe("1", "Custom lower timeframe", group = G_VOL)
i_cvdReset  = input.string("Daily (New York)", "CVD reset", options = ["Daily (New York)", "None"], group = G_VOL)
i_rvolLen   = input.int(20, "Relative volume length", minval = 2, group = G_VOL)
i_imbPct    = input.float(30, "Imbalance threshold (% of volume)", minval = 1, maxval = 100, group = G_VOL)
i_volMinPct = input.float(10, "Volume confirm: impulse delta ≥ (% of impulse volume)", minval = 0, maxval = 100, group = G_VOL)
i_volMinRv  = input.float(0, "Volume confirm: impulse relative volume ≥ (0 = off)", minval = 0, step = 0.1, group = G_VOL)

G_SES = "⑧ Sessions (America/New_York, DST aware)"
i_s247   = input.bool(true, "24/7 (no session filter)", group = G_SES)
i_sAsia  = input.bool(false, "Asian",    inline = "a", group = G_SES)
i_sAsiaT = input.session("2000-0300", "", inline = "a", group = G_SES)
i_sLon   = input.bool(false, "London",   inline = "l", group = G_SES)
i_sLonT  = input.session("0300-0800", "", inline = "l", group = G_SES)
i_sNy    = input.bool(false, "New York", inline = "n", group = G_SES)
i_sNyT   = input.session("0800-1600", "", inline = "n", group = G_SES)
i_sCus   = input.bool(false, "Custom",   inline = "c", group = G_SES)
i_sCusT  = input.session("1000-1200", "", inline = "c", group = G_SES)
i_or930  = input.bool(false, "Show 9:30 opening range", group = G_SES)
i_or930m = input.int(15, "9:30 opening range (minutes)", minval = 1, maxval = 240, group = G_SES)
i_or18   = input.bool(false, "Show 18:00 opening range", group = G_SES)
i_or18m  = input.int(15, "18:00 opening range (minutes)", minval = 1, maxval = 240, group = G_SES)
i_cOr    = input.bool(false, "Opening-range bias filter (long above / short below last OR mid)", group = G_SES)

G_VIS = "⑨ Display"
i_clean    = input.bool(false, "Clean mode", group = G_VIS, tooltip = "Only the active setup and a compact dashboard.")
i_dash     = input.bool(true, "Show setup dashboard", group = G_VIS)
i_dashPos  = input.string("Top right", "Dashboard position", options = ["Top right", "Top left", "Bottom right", "Bottom left", "Middle right"], group = G_VIS)
i_stats    = input.bool(true, "Show performance dashboard", group = G_VIS)
i_statsPos = input.string("Bottom right", "Performance position", options = ["Top right", "Top left", "Bottom right", "Bottom left", "Middle right"], group = G_VIS)
i_txtSize  = input.string("Small", "Text size", options = ["Tiny", "Small", "Normal"], group = G_VIS)
i_hist     = input.bool(false, "Show historical setups", group = G_VIS)
i_histMax  = input.int(30, "Historical setups kept", minval = 1, maxval = 60, group = G_VIS)
i_marks    = input.bool(true, "Show fill / exit markers", group = G_VIS)
i_showEma  = input.bool(false, "Plot EMAs used by enabled filters", group = G_VIS)
c_long   = input.color(#089981, "Long / short colors", inline = "c1", group = G_VIS)
c_short  = input.color(#F23645, "", inline = "c1", group = G_VIS)
c_stop   = input.color(#F23645, "Stop / entry / target colors", inline = "c2", group = G_VIS)
c_entry  = input.color(#FF9800, "", inline = "c2", group = G_VIS)
c_tp     = input.color(#2962FF, "", inline = "c2", group = G_VIS)

G_AL = "⑩ Alerts"
i_alerts = input.bool(true, "Send JSON alert() events", group = G_AL, tooltip = "Create one alert with condition 'Any alert() function call'. Message bodies are webhook-ready JSON.")
i_tag    = input.string("fibovol", "Strategy tag in JSON", group = G_AL)

G_WIN = "⑪ Test window"
i_from = input.time(timestamp("2020-01-01T00:00:00"), "Trade from", group = G_WIN)
i_to   = input.time(timestamp("2099-01-01T00:00:00"), "Trade until", group = G_WIN)

// ============================================================================
// CONSTANTS / HELPERS
// ============================================================================
TZ      = "America/New_York"
isConf  = i_mode == "Confirmed"
txtSize = i_txtSize == "Tiny" ? size.tiny : i_txtSize == "Normal" ? size.normal : size.small
feeM    = i_feeMaker / 100.0
feeT    = i_feeTaker / 100.0
slip    = i_slipTicks * syminfo.mintick
barMin  = timeframe.in_seconds() / 60.0
EPS     = 1e-12

f_pos(string p) =>
    switch p
        "Top left"     => position.top_left
        "Bottom right" => position.bottom_right
        "Bottom left"  => position.bottom_left
        "Middle right" => position.middle_right
        => position.top_right

// "HHMM-HHMM" -> minutes of day
f_sessMin(string s, bool startPart) =>
    int o = startPart ? 0 : 5
    int(str.tonumber(str.substring(s, o, o + 2))) * 60 + int(str.tonumber(str.substring(s, o + 2, o + 4)))

f_inSess(int m, string s) =>
    int a = f_sessMin(s, true)
    int b = f_sessMin(s, false)
    bool r = false
    if not na(a) and not na(b)
        r := a == b ? true : a < b ? (m >= a and m < b) : (m >= a or m < b)
    r

f_nyMin(int t) =>
    hour(t, TZ) * 60 + minute(t, TZ)

f_sessName(int m) =>
    f_inSess(m, i_sAsiaT) ? "Asia" : f_inSess(m, i_sLonT) ? "London" : f_inSess(m, i_sNyT) ? "New York" : "Other"

f_num(float x) =>
    na(x) ? "null" : str.tostring(x, "#.########")

f_px(float x) =>
    na(x) ? "-" : str.tostring(x, format.mintick)

f_usd(float x) =>
    na(x) ? "-" : (x < 0 ? "-$" : "$") + str.tostring(math.abs(x), "#,##0.00")

// ============================================================================
// EXIT ALLOCATION
// ============================================================================
float fr1 = 0.0
float fr2 = 0.0
float fr3 = 0.0
float frR = 0.0
if i_exitMode == "Full exit at TP1"
    fr1 := 1.0
else if i_exitMode == "Full exit at TP2"
    fr2 := 1.0
else if i_exitMode == "Full exit at TP3"
    fr3 := 1.0
else
    float sP = i_p1 + i_p2 + i_p3
    float k = sP > 100 ? 100.0 / sP : 1.0
    fr1 := i_p1 * k / 100.0
    fr2 := i_p2 * k / 100.0
    fr3 := i_p3 * k / 100.0
    float rest = math.max(0.0, 1.0 - fr1 - fr2 - fr3)
    if i_runner
        frR := rest
    else
        fr3 += rest
useE1 = i_entryMode != "Entry 2 only"
useE2 = i_entryMode != "Entry 1 only"
w1    = i_entryMode == "Both entries" ? i_e1Weight / 100.0 : useE1 ? 1.0 : 0.0
w2    = 1.0 - w1

// ============================================================================
// CORE SERIES (computed on every bar)
// ============================================================================
atr     = ta.atr(i_atrLen)
ema9    = ta.ema(close, 9)
ema20   = ta.ema(close, 20)
ema200  = ta.ema(close, 200)
emaH200 = ta.ema(high, 200)
rsi     = ta.rsi(close, i_rsiLen)
volSma  = ta.sma(volume, i_rvolLen)

// Higher timeframe: previous completed HTF bar only (no repainting, no lookahead leak)
[htfC, htfE] = request.security(syminfo.tickerid, i_htfTf, [close[1], ta.ema(close, i_htfLen)[1]], lookahead = barmerge.lookahead_on)

// Rolling window (original logic)
rollHi    = ta.highest(high, i_len)
rollLo    = ta.lowest(low, i_len)
rollHiBar = bar_index + ta.highestbars(high, i_len)
rollLoBar = bar_index + ta.lowestbars(low, i_len)

// ---------------------------------------------------------------------------
// VOLUME DELTA (estimate)
// ---------------------------------------------------------------------------
chartSec = timeframe.in_seconds()
autoLtf  = chartSec <= 60 ? "" : chartSec <= 14400 ? "1" : "5"
ltfTf    = i_ltfMode == "Auto" ? autoLtf : i_ltfMode == "Custom" ? i_ltfCustom : ""
useLtf   = ltfTf != "" and timeframe.in_seconds(ltfTf) < chartSec
[aC, aO, aV, aPC] = request.security_lower_tf(syminfo.tickerid, useLtf ? ltfTf : "1", [close, open, nz(volume), nz(close[1], open)], ignore_invalid_timeframe = true)
float buyV = 0.0
float sellV = 0.0
string deltaSrc = "Bar direction est."
int nIntra = useLtf ? array.size(aV) : 0
if nIntra > 0
    for i = 0 to nIntra - 1
        float c  = array.get(aC, i)
        float o  = array.get(aO, i)
        float v  = array.get(aV, i)
        float pc = array.get(aPC, i)
        int d = c > o ? 1 : c < o ? -1 : c > pc ? 1 : c < pc ? -1 : 0
        if d == 1
            buyV += v
        else if d == -1
            sellV += v
        else
            buyV += v * 0.5
            sellV += v * 0.5
    deltaSrc := "LTF " + ltfTf + " est."
else
    // fallback: classify the chart bar itself (tested closer to real aggressor flow than an OHLC range split)
    float vv = nz(volume)
    int d0 = close > open ? 1 : close < open ? -1 : close > nz(close[1], open) ? 1 : close < nz(close[1], open) ? -1 : 0
    buyV := d0 == 1 ? vv : d0 == -1 ? 0.0 : vv * 0.5
    sellV := vv - buyV
    deltaSrc := "Bar direction est."
totV   = buyV + sellV
delta  = buyV - sellV
buyPct = totV > 0 ? buyV / totV * 100 : 50.0
rvol   = volSma > 0 ? nz(volume) / volSma : na
imbPct = totV > 0 ? delta / totV * 100 : 0.0

tShift   = time - i_dayHour * 3600000
dayKey   = year(tShift, TZ) * 10000 + month(tShift, TZ) * 100 + dayofmonth(tShift, TZ)
newDay   = dayKey != dayKey[1]
var float cvd = 0.0
if i_cvdReset == "Daily (New York)" and newDay
    cvd := 0.0
cvd += delta
var float cumDelta = 0.0
var float cumVol   = 0.0
cumDelta += delta
cumVol   += totV

// ---------------------------------------------------------------------------
// MARKET STRUCTURE (confirmed pivots), sweeps, FVG, supply/demand
// ---------------------------------------------------------------------------
msPH = ta.pivothigh(high, i_msLen, i_msLen)
msPL = ta.pivotlow(low, i_msLen, i_msLen)
var float lastPH = na
var float lastPL = na
var bool  phBroken = true
var bool  plBroken = true
var int   msTrend = 0
var int   lastBrkDir = 0
var string lastBrkType = ""
// sweeps use the levels known BEFORE this bar's pivot update
bool bullSweep = not na(lastPL) and low < lastPL and close > lastPL
bool bearSweep = not na(lastPH) and high > lastPH and close < lastPH
if not na(msPH)
    lastPH := msPH
    phBroken := false
if not na(msPL)
    lastPL := msPL
    plBroken := false
if not phBroken and not na(lastPH) and close > lastPH
    lastBrkType := msTrend == -1 ? "CHoCH" : "BOS"
    lastBrkDir := 1
    msTrend := 1
    phBroken := true
if not plBroken and not na(lastPL) and close < lastPL
    lastBrkType := msTrend == 1 ? "CHoCH" : "BOS"
    lastBrkDir := -1
    msTrend := -1
    plBroken := true
var int cumBullSweep = 0
var int cumBearSweep = 0
cumBullSweep += bullSweep ? 1 : 0
cumBearSweep += bearSweep ? 1 : 0
bool bullFvg = bar_index >= 2 and low > high[2]
bool bearFvg = bar_index >= 2 and high < low[2]
var int cumBullFvg = 0
var int cumBearFvg = 0
cumBullFvg += bullFvg ? 1 : 0
cumBearFvg += bearFvg ? 1 : 0

// supply / demand zones: base candle before a displacement candle
var array<float> dzTop = array.new_float()
var array<float> dzBot = array.new_float()
var array<float> szTop = array.new_float()
var array<float> szBot = array.new_float()
if bar_index >= 1 and not na(atr)
    float body = math.abs(close - open)
    if close > open and body >= i_sdDisp * atr
        dzTop.push(math.max(open[1], close[1]))
        dzBot.push(low[1])
        if dzTop.size() > 10
            dzTop.shift()
            dzBot.shift()
    if close < open and body >= i_sdDisp * atr
        szTop.push(high[1])
        szBot.push(math.min(open[1], close[1]))
        if szTop.size() > 10
            szTop.shift()
            szBot.shift()
if dzTop.size() > 0
    for j = dzTop.size() - 1 to 0
        if close < dzBot.get(j)
            dzTop.remove(j)
            dzBot.remove(j)
if szTop.size() > 0
    for j = szTop.size() - 1 to 0
        if close > szTop.get(j)
            szTop.remove(j)
            szBot.remove(j)

f_zoneHit(array<float> tops, array<float> bots, float a, float b) =>
    bool hit = false
    float zl = math.min(a, b)
    float zh = math.max(a, b)
    if tops.size() > 0
        for j = 0 to tops.size() - 1
            if zl <= tops.get(j) and zh >= bots.get(j)
                hit := true
    hit

// ---------------------------------------------------------------------------
// OPENING RANGES (New York time)
// ---------------------------------------------------------------------------
nyNow = f_nyMin(time)
f_inWin(int m, int s, int d) =>
    int e = (s + d) % 1440
    s < e ? (m >= s and m < e) : (m >= s or m < e)
in930 = f_inWin(nyNow, 570, i_or930m)
in18  = f_inWin(nyNow, 1080, i_or18m)
var float or930H = na
var float or930L = na
var float or18H = na
var float or18L = na
var float orMid = na
var line orL1 = na
var line orL2 = na
var line orL3 = na
var line orL4 = na
if in930 and not in930[1]
    or930H := high
    or930L := low
else if in930
    or930H := math.max(or930H, high)
    or930L := math.min(or930L, low)
if not in930 and in930[1] and not na(or930H)
    orMid := (or930H + or930L) / 2
    if i_or930 and not i_clean
        line.delete(orL1)
        line.delete(orL2)
        orL1 := line.new(bar_index, or930H, bar_index + 1, or930H, color = color.new(color.gray, 30), style = line.style_dotted, extend = extend.right)
        orL2 := line.new(bar_index, or930L, bar_index + 1, or930L, color = color.new(color.gray, 30), style = line.style_dotted, extend = extend.right)
if in18 and not in18[1]
    or18H := high
    or18L := low
else if in18
    or18H := math.max(or18H, high)
    or18L := math.min(or18L, low)
if not in18 and in18[1] and not na(or18H)
    orMid := (or18H + or18L) / 2
    if i_or18 and not i_clean
        line.delete(orL3)
        line.delete(orL4)
        orL3 := line.new(bar_index, or18H, bar_index + 1, or18H, color = color.new(color.purple, 30), style = line.style_dotted, extend = extend.right)
        orL4 := line.new(bar_index, or18L, bar_index + 1, or18L, color = color.new(color.purple, 30), style = line.style_dotted, extend = extend.right)

// ---------------------------------------------------------------------------
// SWING CONFIRMATION ENGINES
// ---------------------------------------------------------------------------
R = i_confBars
hiAfter = ta.highest(high, R)
loAfter = ta.lowest(low, R)
heldHi = bar_index >= i_len + R and high[R] > hiAfter and high[R] >= rollHi[R]
heldLo = bar_index >= i_len + R and low[R] < loAfter and low[R] <= rollLo[R]

var int   zzDir = 1
var float zzHi = na
var int   zzHiBar = na
var float zzLo = na
var int   zzLoBar = na
var float zzMinAfter = na
var float zzMaxAfter = na
var int   zzMinAfterBar = na
var int   zzMaxAfterBar = na
bool  zzHiEvt = false
bool  zzLoEvt = false
int   zzEvtBar = na
float zzEvtPx = na
float zzSince = na
if not na(atr)
    if na(zzHi)
        zzHi := high
        zzHiBar := bar_index
        zzLo := low
        zzLoBar := bar_index
    else if zzDir == 1
        if high > zzHi
            zzHi := high
            zzHiBar := bar_index
            zzMinAfter := na
            zzMinAfterBar := na
        else
            if na(zzMinAfter) or low < zzMinAfter
                zzMinAfter := low
                zzMinAfterBar := bar_index
            if close < zzHi - i_zzMult * atr
                zzHiEvt := true
                zzEvtBar := zzHiBar
                zzEvtPx := zzHi
                zzSince := zzMinAfter
                zzDir := -1
                zzLo := zzMinAfter
                zzLoBar := zzMinAfterBar
                zzMaxAfter := na
                zzMaxAfterBar := na
    else
        if low < zzLo
            zzLo := low
            zzLoBar := bar_index
            zzMaxAfter := na
            zzMaxAfterBar := na
        else
            if na(zzMaxAfter) or high > zzMaxAfter
                zzMaxAfter := high
                zzMaxAfterBar := bar_index
            if close > zzLo + i_zzMult * atr
                zzLoEvt := true
                zzEvtBar := zzLoBar
                zzEvtPx := zzLo
                zzSince := zzMaxAfter
                zzDir := 1
                zzHi := zzMaxAfter
                zzHiBar := zzMaxAfterBar
                zzMinAfter := na
                zzMinAfterBar := na

// unified swing event: evDir = +1 confirmed swing HIGH (bullish leg), -1 confirmed swing LOW (bearish leg)
int   evDir = 0
int   evBar = na
float evPx = na
float evSince = na   // most adverse price traded after the extreme, up to and including this bar
if i_engine == "Held extreme"
    if heldHi and not heldLo
        evDir := 1
        evBar := bar_index - R
        evPx := high[R]
        evSince := loAfter
    else if heldLo and not heldHi
        evDir := -1
        evBar := bar_index - R
        evPx := low[R]
        evSince := hiAfter
else
    if zzHiEvt
        evDir := 1
        evBar := zzEvtBar
        evPx := zzEvtPx
        evSince := zzSince
    else if zzLoEvt
        evDir := -1
        evBar := zzEvtBar
        evPx := zzEvtPx
        evSince := zzSince

// ---------------------------------------------------------------------------
// ACCOUNT / PROP FIRM STATE
// ---------------------------------------------------------------------------
var float acctBal   = i_acct
var float acctPeak  = i_acct
var float acctFloor = i_acct - i_maxDD
var bool  acctDead  = false
var int   breaches  = 0
var int   accounts  = 1
var int   payouts   = 0
var float paidOut   = 0.0
var int   daysTraded = 0
var int   lastTradeDay = 0
var float dayPnl = 0.0
var int   dayTrades = 0
if newDay
    dayPnl := 0.0
    dayTrades := 0

f_floor(float fl, float peak) =>
    float r = fl
    if i_ddModel == "Trailing"
        r := math.max(fl, peak - i_maxDD)
        if i_trailLock
            r := math.min(r, i_acct)
    r

// ---------------------------------------------------------------------------
// STATISTICS
// ---------------------------------------------------------------------------
var int   stN = 0
var int   stW = 0
var int   stL = 0
var int   stBE = 0
var float stGP = 0.0
var float stGL = 0.0
var float stSumR = 0.0
var float stEq = 0.0
var float stPeak = 0.0
var float stMaxDD = 0.0
var int   stCW = 0
var int   stCL = 0
var int   stMaxCW = 0
var int   stMaxCL = 0
var int   stTp1 = 0
var int   stTp2 = 0
var int   stTp3 = 0
var int   stLN = 0
var int   stLW = 0
var float stLNet = 0.0
var int   stSN = 0
var int   stSW = 0
var float stSNet = 0.0
var array<int>   sesN   = array.from(0, 0, 0, 0)
var array<int>   sesW   = array.from(0, 0, 0, 0)
var array<float> sesNet = array.from(0.0, 0.0, 0.0, 0.0)
var int stSetups = 0
var int stInvalid = 0
var int stFiltered = 0
var int stStale = 0
var int stSkipped = 0

f_sesIdx(string s) =>
    s == "Asia" ? 0 : s == "London" ? 1 : s == "New York" ? 2 : 3

// ---------------------------------------------------------------------------
// SETUP / TRADE STATE (frozen once created)
// ---------------------------------------------------------------------------
var int    sState = 0      // 0 none, 1 pending (orders working), 2 in trade
var int    sDir = 0
var string sId = ""
var int    sSeq = 0
var float  sH = na
var float  sL = na
var int    sOB = na        // swing origin bar
var int    sXB = na        // swing extreme bar
var int    sCB = na        // confirmation bar
var float  sStop = na      // initial stop (frozen)
var float  sE1 = na
var float  sE2 = na
var float  sT1 = na
var float  sT2 = na
var float  sT3 = na
var float  sQ1 = 0.0
var float  sQ2 = 0.0
var float  sRisk = 0.0     // planned $ risk (both entries)
var float  sRiskFilled = 0.0
var bool   sF1 = false
var bool   sF2 = false
var float  sPx1 = na
var float  sPx2 = na
var float  sQty = 0.0
var float  sBase = 0.0
var float  sAvg = na
var float  sCur = na       // current working stop
var int    sTp = 0
var bool   sBeOn = false
var bool   sTrailOn = false
var float  sExt = na
var float  sNet = 0.0
var bool   sTp1Hit = false
var bool   sTp2Hit = false
var bool   sTp3Hit = false
var bool   sArmed = false
var string sSes = ""
var bool   sAcctLive = true
var int    sFillBar = na
var string sStatus = "No setup"
var string sLastResult = ""

// event flags for alerts / markers (reset each bar)
bool evNew = false
bool evFill1 = false
bool evFill2 = false
bool evFirstFill = false
bool evTp1 = false
bool evTp2 = false
bool evTp3 = false
bool evSl = false
bool evBe = false
bool evTrail = false
bool evInv = false
bool evClose = false
string invReason = ""
float exitPxLast = na

inWindow = time >= i_from and time <= i_to

// ============================================================================
// ENGINE (Confirmed mode, closed bars only)
// ============================================================================
f_pnl(int d, float q, float px, float avg, float fee) =>
    q * (px - avg) * d - q * px * fee

// Fibonacci price: 0 = swing extreme, 1 = swing origin
f_lv(int d, float H, float L, float r) =>
    d == 1 ? H - r * (H - L) : L + r * (H - L)

if isConf and barstate.isconfirmed
    // ---------------------------------------------------------------- 1) fills & exits for orders that were live during this bar
    if sState >= 1
        bool posAtOpen = sQty > EPS
        float qtyAtOpen = sQty
        // funding on the position held through this bar
        if posAtOpen
            sNet -= sQty * close * (i_funding / 100.0) * (barMin / 480.0)
        bool canFill = sTp == 0 and (sState == 2 or sArmed)
        bool newFill = false
        // gap/open beyond stop for a position held from before
        bool stopped = false
        if posAtOpen and ((sDir == 1 and open <= sCur) or (sDir == -1 and open >= sCur))
            float px = open - sDir * slip
            sNet += f_pnl(sDir, sQty, px, sAvg, feeT)
            sQty := 0.0
            stopped := true
            exitPxLast := px
        if not stopped and canFill
            if useE2 and not sF2 and sQ2 > 0 and ((sDir == 1 and low <= sE2) or (sDir == -1 and high >= sE2))
                float px = sDir == 1 ? math.min(open, sE2) : math.max(open, sE2)
                sNet -= sQ2 * px * feeM
                sAvg := (nz(sAvg) * sQty + px * sQ2) / (sQty + sQ2)
                sQty += sQ2
                sF2 := true
                sPx2 := px
                sRiskFilled += sQ2 * (math.abs(sE2 - sStop) + feeM * sE2 + feeT * sStop + slip)
                newFill := true
                evFill2 := true
            if useE1 and not sF1 and sQ1 > 0 and ((sDir == 1 and low <= sE1) or (sDir == -1 and high >= sE1))
                float px = sDir == 1 ? math.min(open, sE1) : math.max(open, sE1)
                sNet -= sQ1 * px * feeM
                sAvg := (nz(sAvg) * sQty + px * sQ1) / (sQty + sQ1)
                sQty += sQ1
                sF1 := true
                sPx1 := px
                sRiskFilled += sQ1 * (math.abs(sE1 - sStop) + feeM * sE1 + feeT * sStop + slip)
                newFill := true
                evFill1 := true
            if newFill
                sBase := sQty
                if sState == 1
                    sState := 2
                    sFillBar := bar_index
                    sSes := f_sessName(nyNow)
                    sAcctLive := not acctDead
                    dayTrades += 1
                    evFirstFill := true
                    if dayKey != lastTradeDay
                        daysTraded += 1
                        lastTradeDay := dayKey
        // exits
        if not stopped and sQty > EPS
            bool stopTouch = sDir == 1 ? low <= sCur : high >= sCur
            // targets reachable this bar
            bool h1 = not sTp1Hit and (sDir == 1 ? high >= sT1 : low <= sT1)
            bool h2 = not sTp2Hit and (sDir == 1 ? high >= sT2 : low <= sT2)
            bool h3 = not sTp3Hit and (sDir == 1 ? high >= sT3 : low <= sT3)
            if newFill
                // after a fill on this bar a target only counts if the close is beyond it (certain ordering)
                h1 := h1 and (sDir == 1 ? close >= sT1 : close <= sT1)
                h2 := h2 and (sDir == 1 ? close >= sT2 : close <= sT2)
                h3 := h3 and (sDir == 1 ? close >= sT3 : close <= sT3)
            bool highFirst = i_ambig == "Open proximity (TradingView-like)" and not newFill and (sDir == 1 ? (high - open) < (open - low) : (open - low) < (high - open))
            bool tpsFirst = not stopTouch or highFirst
            if tpsFirst
                if h1
                    sTp1Hit := true
                    evTp1 := true
                    float q = math.min(sQty, sBase * fr1)
                    float px = newFill ? sT1 : sDir == 1 ? math.max(open, sT1) : math.min(open, sT1)
                    if q > EPS
                        sNet += f_pnl(sDir, q, px, sAvg, feeM)
                        sQty -= q
                        exitPxLast := px
                    sTp := 1
                if h2 and sTp1Hit
                    sTp2Hit := true
                    evTp2 := true
                    float q = math.min(sQty, sBase * fr2)
                    float px = newFill ? sT2 : sDir == 1 ? math.max(open, sT2) : math.min(open, sT2)
                    if q > EPS
                        sNet += f_pnl(sDir, q, px, sAvg, feeM)
                        sQty -= q
                        exitPxLast := px
                    sTp := 2
                if h3 and sTp2Hit
                    sTp3Hit := true
                    evTp3 := true
                    float q = math.min(sQty, sBase * fr3)
                    float px = newFill ? sT3 : sDir == 1 ? math.max(open, sT3) : math.min(open, sT3)
                    if q > EPS
                        sNet += f_pnl(sDir, q, px, sAvg, feeM)
                        sQty -= q
                        exitPxLast := px
                    sTp := 3
            if stopTouch and sQty > EPS
                float px = sCur - sDir * slip
                sNet += f_pnl(sDir, sQty, px, sAvg, feeT)
                sQty := 0.0
                stopped := true
                exitPxLast := px
        if stopped
            evSl := true
        // trade finished?
        if sState == 2 and sQty <= EPS
            evClose := true
    // ---------------------------------------------------------------- 2) record a finished trade
    if evClose
        float net = sNet
        float rr = sRiskFilled > 0 ? net / sRiskFilled : 0.0
        stN += 1
        if net > 0
            stW += 1
            stGP += net
            stCW += 1
            stCL := 0
        else
            stL += 1
            stGL += -net
            stCL += 1
            stCW := 0
        if math.abs(rr) < 0.1
            stBE += 1
        stMaxCW := math.max(stMaxCW, stCW)
        stMaxCL := math.max(stMaxCL, stCL)
        stSumR += rr
        stEq += net
        stPeak := math.max(stPeak, stEq)
        stMaxDD := math.max(stMaxDD, stPeak - stEq)
        stTp1 += sTp1Hit ? 1 : 0
        stTp2 += sTp2Hit ? 1 : 0
        stTp3 += sTp3Hit ? 1 : 0
        if sDir == 1
            stLN += 1
            stLW += net > 0 ? 1 : 0
            stLNet += net
        else
            stSN += 1
            stSW += net > 0 ? 1 : 0
            stSNet += net
        int si = f_sesIdx(sSes)
        sesN.set(si, sesN.get(si) + 1)
        sesW.set(si, sesW.get(si) + (net > 0 ? 1 : 0))
        sesNet.set(si, sesNet.get(si) + net)
        dayPnl += net
        if sAcctLive and not acctDead
            acctBal += net
            if i_ddModel == "Trailing" and i_trailBase == "Closed balance"
                acctPeak := math.max(acctPeak, acctBal)
            acctFloor := f_floor(acctFloor, acctPeak)
            if acctBal <= acctFloor
                breaches += 1
                acctDead := true
        sLastResult := (net > 0 ? "WIN " : "LOSS ") + f_usd(net) + " (" + str.tostring(rr, "#.##") + "R)"
        sStatus := "Closed: " + sLastResult
        sState := 0
    // ---------------------------------------------------------------- 3) intrabar equity check while in trade
    if sState == 2 and sAcctLive and not acctDead
        float worstPx = sDir == 1 ? low : high
        float bestPx  = sDir == 1 ? high : low
        float eqWorst = acctBal + sNet + sQty * (worstPx - sAvg) * sDir
        float eqBest  = acctBal + sNet + sQty * (bestPx - sAvg) * sDir
        if i_ddModel == "Trailing" and i_trailBase == "Intrabar equity"
            acctPeak := math.max(acctPeak, eqBest)
            acctFloor := f_floor(acctFloor, acctPeak)
        if eqWorst <= acctFloor
            breaches += 1
            acctDead := true
    // restart after a breach (only once flat)
    if acctDead and i_restart and sState != 2
        acctDead := false
        acctBal := i_acct
        acctPeak := i_acct
        acctFloor := i_acct - i_maxDD
        accounts += 1
        daysTraded := 0
        lastTradeDay := 0
    // payout simulation (only when flat)
    if i_payoutOn and not acctDead and sState != 2 and acctBal - i_acct >= math.max(i_payoutMin, 0.01) and daysTraded >= i_payoutDays
        paidOut += (acctBal - i_acct) * i_split / 100.0
        payouts += 1
        acctBal := i_acct
        acctPeak := i_acct
        acctFloor := i_acct - i_maxDD
        daysTraded := 0
        lastTradeDay := 0
    // ---------------------------------------------------------------- 4) stop management (takes effect from the next bar)
    if sState == 2
        if sTp1Hit and i_be and not sBeOn
            float be = sDir == 1 ? sAvg * (1 + (i_beFees ? feeM + feeT : 0)) : sAvg * (1 - (i_beFees ? feeM + feeT : 0))
            sCur := sDir == 1 ? math.max(sCur, be) : math.min(sCur, be)
            sBeOn := true
            evBe := true
        bool trailStart = (i_trail and sTp2Hit) or (frR > 0 and sTp3Hit)
        if trailStart and not sTrailOn
            sTrailOn := true
            sExt := sDir == 1 ? high : low
            evTrail := true
        if sTrailOn
            sExt := sDir == 1 ? math.max(sExt, high) : math.min(sExt, low)
            float tr = sDir == 1 ? sExt - i_trailAtr * atr : sExt + i_trailAtr * atr
            sCur := sDir == 1 ? math.max(sCur, tr) : math.min(sCur, tr)
        if sTp1Hit and i_cancelTp1
            sQ1 := sF1 ? sQ1 : 0.0
            sQ2 := sF2 ? sQ2 : 0.0
        sStatus := "In trade " + (sDir == 1 ? "LONG" : "SHORT") + (sTp > 0 ? " | TP" + str.tostring(sTp) + " hit" : "") + (sTrailOn ? " | trailing" : sBeOn ? " | BE" : "")
    // ---------------------------------------------------------------- 5) pending setup invalidation / expiry
    if sState == 1
        bool extBroken = sDir == 1 ? high > sH : low < sL
        if bar_index - sCB >= i_expiry
            evInv := true
            invReason := "expired"
        else if i_cancelExt and extBroken
            evInv := true
            invReason := "extreme exceeded"
        if evInv
            stInvalid += 1
            sState := 0
            sStatus := "Invalidated (" + invReason + ")"
    // ---------------------------------------------------------------- 6) new confirmed setup
    if evDir != 0 and inWindow and not na(atr)
        int off = bar_index - evBar
        bool okDir = evDir == 1 ? i_allowLong : i_allowShort
        if off >= 0 and off < 900 and okDir
            float H = na
            float L = na
            int oBar = na
            int xBar = evBar
            if evDir == 1
                H := evPx
                L := rollLo[off]
                oBar := rollLoBar[off]
            else
                L := evPx
                H := rollHi[off]
                oBar := rollHiBar[off]
            float rng = H - L
            if oBar < xBar and rng > 0 and bar_index - oBar + i_sweepTol + 2 < 1000
                stSetups += 1
                int d = evDir
                float nStop = f_lv(d, H, L, i_scamer) - d * i_stopBuf * atr
                float nE1 = f_lv(d, H, L, i_entry1)
                float nE2 = f_lv(d, H, L, i_entry2)
                float nT1 = f_lv(d, H, L, i_tp1)
                float nT2 = f_lv(d, H, L, i_tp2)
                float nT3 = f_lv(d, H, L, i_tp3)
                float shallow = useE1 and useE2 ? (d == 1 ? math.max(nE1, nE2) : math.min(nE1, nE2)) : useE1 ? nE1 : nE2
                // never backdate: skip if price already reached the entry before confirmation
                bool stale = d == 1 ? evSince <= shallow : evSince >= shallow
                // setup-time confirmations
                bool pass = true
                string why = ""
                if i_minLegAtr > 0 and rng < i_minLegAtr * atr
                    pass := false
                    why := "small swing"
                if i_cStruct != "Off"
                    bool okS = msTrend == d and (i_cStruct == "Trend aligned" or (lastBrkDir == d and lastBrkType == (i_cStruct == "BOS only" ? "BOS" : "CHoCH")))
                    if not okS
                        pass := false
                        why := "structure"
                if i_cSweep
                    int a1 = bar_index - xBar
                    int a2 = math.min(bar_index - oBar + i_sweepTol + 1, bar_index)
                    int nSw = d == 1 ? cumBullSweep[a1] - cumBullSweep[a2] : cumBearSweep[a1] - cumBearSweep[a2]
                    if nSw <= 0
                        pass := false
                        why := "no sweep"
                if i_cFvg
                    int a1 = bar_index - xBar
                    int a2 = bar_index - oBar
                    int nF = d == 1 ? cumBullFvg[a1] - cumBullFvg[a2] : cumBearFvg[a1] - cumBearFvg[a2]
                    if nF <= 0
                        pass := false
                        why := "no FVG"
                if i_cVol
                    int a1 = bar_index - xBar
                    int a2 = math.min(bar_index - oBar + 1, bar_index)
                    float legD = cumDelta[a1] - cumDelta[a2]
                    float legV = cumVol[a1] - cumVol[a2]
                    float legPct = legV > 0 ? legD / legV * 100 * d : 0.0
                    float legRv = nz(volSma[bar_index - oBar]) > 0 ? (legV / (xBar - oBar + 1)) / volSma[bar_index - oBar] : 0.0
                    if legPct < i_volMinPct or (i_volMinRv > 0 and legRv < i_volMinRv)
                        pass := false
                        why := "volume"
                if i_cSd
                    float za = useE1 ? nE1 : nE2
                    float zb = useE2 ? nE2 : nE1
                    bool hit = d == 1 ? f_zoneHit(dzTop, dzBot, za, zb) : f_zoneHit(szTop, szBot, za, zb)
                    if not hit
                        pass := false
                        why := "no S/D zone"
                if i_cBr
                    float lvl = d == 1 ? lastPH[bar_index - oBar] : lastPL[bar_index - oBar]
                    bool okB = not na(lvl) and (d == 1 ? (lvl < H and lvl > L) : (lvl > L and lvl < H)) and math.abs(shallow - lvl) <= i_brTol * atr
                    if not okB
                        pass := false
                        why := "no breakout/retest"
                // risk sizing (frozen)
                float remain = acctBal - acctFloor
                float riskUsd = i_riskMode == "Fixed $" ? i_riskUsd : i_riskMode == "% of balance" ? acctBal * i_riskPct / 100.0 : remain * i_riskDdPct / 100.0
                if i_ddCap > 0
                    riskUsd := math.min(riskUsd, remain * i_ddCap / 100.0)
                float pu1 = math.abs(nE1 - nStop) + feeM * nE1 + feeT * nStop + slip
                float pu2 = math.abs(nE2 - nStop) + feeM * nE2 + feeT * nStop + slip
                bool geomOk = (d == 1 ? (nStop < math.min(nE1, nE2) and nT3 > nT2 and nT2 > nT1 and nT1 > math.max(nE1, nE2)) : (nStop > math.max(nE1, nE2) and nT3 < nT2 and nT2 < nT1 and nT1 < math.min(nE1, nE2)))
                float q1 = useE1 and geomOk ? riskUsd * w1 / pu1 : 0.0
                float q2 = useE2 and geomOk ? riskUsd * w2 / pu2 : 0.0
                float notional = q1 * nE1 + q2 * nE2
                float maxNot = acctBal * i_maxLev
                if i_maxNotional > 0
                    maxNot := math.min(maxNot, i_maxNotional)
                if notional > maxNot and notional > 0
                    q1 *= maxNot / notional
                    q2 *= maxNot / notional
                if i_qtyStep > 0
                    q1 := math.floor(q1 / i_qtyStep) * i_qtyStep
                    q2 := math.floor(q2 / i_qtyStep) * i_qtyStep
                float feeShare = math.abs(shallow - nStop) > 0 ? (feeM * shallow + feeT * nStop) / math.abs(shallow - nStop) * 100 : 100.0
                bool sizeOk = q1 + q2 > 0 and riskUsd > 0 and feeShare <= i_maxFeePct and not acctDead
                if not geomOk
                    pass := false
                    why := "level order"
                if stale
                    stStale += 1
                else if not pass or not sizeOk
                    stFiltered += 1
                else if sState == 2
                    stSkipped += 1
                else
                    if sState == 1
                        stInvalid += 1
                        evInv := true
                        invReason := "superseded"
                    sSeq += 1
                    sState := 1
                    sDir := d
                    sId := str.tostring(time, "#") + (d == 1 ? "L" : "S")
                    sH := H
                    sL := L
                    sOB := oBar
                    sXB := xBar
                    sCB := bar_index
                    sStop := nStop
                    sCur := nStop
                    sE1 := nE1
                    sE2 := nE2
                    sT1 := nT1
                    sT2 := nT2
                    sT3 := nT3
                    sQ1 := q1
                    sQ2 := q2
                    sRisk := q1 * pu1 + q2 * pu2
                    sRiskFilled := 0.0
                    sF1 := false
                    sF2 := false
                    sPx1 := na
                    sPx2 := na
                    sQty := 0.0
                    sBase := 0.0
                    sAvg := na
                    sTp := 0
                    sBeOn := false
                    sTrailOn := false
                    sExt := na
                    sNet := 0.0
                    sTp1Hit := false
                    sTp2Hit := false
                    sTp3Hit := false
                    sSes := ""
                    sFillBar := na
                    evNew := true
                    sStatus := "Pending " + (d == 1 ? "LONG" : "SHORT") + " limit(s) working"
    // ---------------------------------------------------------------- 7) arm orders for the NEXT bar (filters use this closed bar only)
    if sState == 1
        int nm = f_nyMin(time_close)
        bool sesOk = i_s247 or (i_sAsia and f_inSess(nm, i_sAsiaT)) or (i_sLon and f_inSess(nm, i_sLonT)) or (i_sNy and f_inSess(nm, i_sNyT)) or (i_sCus and f_inSess(nm, i_sCusT))
        int d = sDir
        bool ok = sesOk and inWindow and not acctDead
        if i_cEma
            ok := ok and (d == 1 ? ema9 > ema20 : ema9 < ema20)
        if i_cEma200
            ok := ok and (d == 1 ? close > ema200 : close < ema200)
        if i_cRibbon
            ok := ok and (d == 1 ? close > math.max(emaH200, ema200) : close < math.min(emaH200, ema200))
        if i_cHtf
            ok := ok and not na(htfE) and (d == 1 ? htfC > htfE : htfC < htfE)
        if i_cRsi
            ok := ok and (d == 1 ? (rsi >= i_rsiLo and rsi <= i_rsiHi) : (rsi >= 100 - i_rsiHi and rsi <= 100 - i_rsiLo))
        if i_cAtr
            float ap = atr / close * 100
            ok := ok and ap >= i_atrMinPct and ap <= i_atrMaxPct
        if i_cOr
            ok := ok and not na(orMid) and (d == 1 ? close > orMid : close < orMid)
        if i_dailyLoss > 0
            ok := ok and dayPnl > -i_dailyLoss
        if i_maxTrades > 0
            ok := ok and dayTrades < i_maxTrades
        sArmed := ok
        sStatus := "Pending " + (d == 1 ? "LONG" : "SHORT") + (ok ? " | armed" : " | waiting (filters)")
    else
        sArmed := false

// ============================================================================
// ORDER ROUTING
// ============================================================================
//#if STRATEGY
if isConf and barstate.isconfirmed
    if sState == 0 or evInv or evClose
        strategy.cancel("E1")
        strategy.cancel("E2")
        for nm in array.from("E1 TP1", "E1 TP2", "E1 TP3", "E2 TP1", "E2 TP2", "E2 TP3")
            strategy.cancel(nm)
        if strategy.position_size != 0 and sState != 2
            strategy.close_all(comment = "sync")
    if sState >= 1
        dirS = sDir == 1 ? strategy.long : strategy.short
        bool live = sTp == 0 and (sState == 2 or sArmed)
        if useE1 and not sF1 and sQ1 > 0 and live
            strategy.entry("E1", dirS, qty = sQ1, limit = sE1, comment = "E1 " + sId)
        else if not sF1
            strategy.cancel("E1")
        if useE2 and not sF2 and sQ2 > 0 and live
            strategy.entry("E2", dirS, qty = sQ2, limit = sE2, comment = "E2 " + sId)
        else if not sF2
            strategy.cancel("E2")
        for k = 1 to 2
            string eid = k == 1 ? "E1" : "E2"
            float q = k == 1 ? sQ1 : sQ2
            bool used = k == 1 ? useE1 : useE2
            if used and q > 0
                if fr1 > 0 and not sTp1Hit
                    strategy.exit(eid + " TP1", eid, qty = q * fr1, limit = sT1, stop = sCur, comment_profit = "TP1", comment_loss = "SL")
                else
                    strategy.cancel(eid + " TP1")
                if fr2 > 0 and not sTp2Hit
                    strategy.exit(eid + " TP2", eid, qty = q * fr2, limit = sT2, stop = sCur, comment_profit = "TP2", comment_loss = "SL")
                else
                    strategy.cancel(eid + " TP2")
                if fr3 > 0 and not sTp3Hit
                    strategy.exit(eid + " TP3", eid, qty = q * fr3, limit = sT3, stop = sCur, comment_profit = "TP3", comment_loss = "SL")
                else
                    strategy.cancel(eid + " TP3")
                if frR > 0
                    strategy.exit(eid + " RUN", eid, qty = q * frR, stop = sCur, comment_loss = "Runner")
    if sState == 2 and strategy.position_size == 0 and not na(sFillBar) and bar_index > sFillBar + 1
        sStatus := sStatus + " | broker flat"
//#endif

// ============================================================================
// ALERTS (webhook JSON)
// ============================================================================
f_json(string ev) =>
    string s = '{"event":"' + ev + '","tag":"' + i_tag + '","symbol":"' + syminfo.tickerid + '","tf":"' + timeframe.period + '","dir":"' + (sDir == 1 ? "long" : "short") + '","setup_id":"' + sId + '"'
    s += ',"entry1":' + f_num(useE1 ? sE1 : na) + ',"entry2":' + f_num(useE2 ? sE2 : na) + ',"stop":' + f_num(sCur) + ',"stop_initial":' + f_num(sStop)
    s += ',"tp1":' + f_num(sT1) + ',"tp2":' + f_num(sT2) + ',"tp3":' + f_num(sT3)
    s += ',"qty1":' + f_num(sQ1) + ',"qty2":' + f_num(sQ2) + ',"qty_open":' + f_num(sQty) + ',"risk_usd":' + f_num(sRisk)
    s += ',"price":' + f_num(close) + ',"time":' + str.tostring(time_close, "#") + '}'
    s

if i_alerts and isConf and barstate.isconfirmed
    if evInv
        alert(f_json("SETUP_INVALIDATED") , alert.freq_once_per_bar_close)
    if evNew
        alert(f_json("SETUP_NEW"), alert.freq_once_per_bar_close)
    if evFirstFill
        alert(f_json(sDir == 1 ? "LONG_ENTRY" : "SHORT_ENTRY"), alert.freq_once_per_bar_close)
    if evFill1
        alert(f_json("ENTRY1_FILLED"), alert.freq_once_per_bar_close)
    if evFill2
        alert(f_json("ENTRY2_FILLED"), alert.freq_once_per_bar_close)
    if evTp1
        alert(f_json("TP1_HIT"), alert.freq_once_per_bar_close)
    if evTp2
        alert(f_json("TP2_HIT"), alert.freq_once_per_bar_close)
    if evTp3
        alert(f_json("TP3_HIT"), alert.freq_once_per_bar_close)
    if evSl
        alert(f_json("STOP_HIT"), alert.freq_once_per_bar_close)
    if evBe
        alert(f_json("BREAKEVEN_ON"), alert.freq_once_per_bar_close)
    if evTrail
        alert(f_json("TRAIL_ON"), alert.freq_once_per_bar_close)

//#if INDICATOR
alertcondition(evNew and sDir == 1, "New long setup", '{"event":"SETUP_NEW","dir":"long","symbol":"{{ticker}}","tf":"{{interval}}","price":{{close}},"time":"{{timenow}}"}')
alertcondition(evNew and sDir == -1, "New short setup", '{"event":"SETUP_NEW","dir":"short","symbol":"{{ticker}}","tf":"{{interval}}","price":{{close}},"time":"{{timenow}}"}')
alertcondition(evFirstFill and sDir == 1, "Long entry", '{"event":"LONG_ENTRY","symbol":"{{ticker}}","tf":"{{interval}}","price":{{close}},"time":"{{timenow}}"}')
alertcondition(evFirstFill and sDir == -1, "Short entry", '{"event":"SHORT_ENTRY","symbol":"{{ticker}}","tf":"{{interval}}","price":{{close}},"time":"{{timenow}}"}')
alertcondition(evTp1 or evTp2 or evTp3, "Target reached", '{"event":"TP_HIT","symbol":"{{ticker}}","tf":"{{interval}}","price":{{close}},"time":"{{timenow}}"}')
alertcondition(evSl, "Stop reached", '{"event":"STOP_HIT","symbol":"{{ticker}}","tf":"{{interval}}","price":{{close}},"time":"{{timenow}}"}')
alertcondition(evInv, "Setup invalidated", '{"event":"SETUP_INVALIDATED","symbol":"{{ticker}}","tf":"{{interval}}","time":"{{timenow}}"}')
//#endif

// ============================================================================
// DRAWINGS
// ============================================================================
var array<line>  actLines  = array.new_line()
var array<label> actLabels = array.new_label()
var array<line>  histLines = array.new_line()

f_clearActive() =>
    while actLabels.size() > 0
        label.delete(actLabels.pop())
    while actLines.size() > 0
        line.delete(actLines.pop())

f_mkLine(float y, color col, string sty, int x1) =>
    line ln = line.new(x1, y, bar_index + 8, y, color = col, style = sty, width = 1)
    actLines.push(ln)

f_mkLabel(string txt, float y, color col) =>
    label lb = label.new(bar_index + 8, y, txt, style = label.style_label_left, color = color.new(col, 85), textcolor = col, size = txtSize)
    actLabels.push(lb)

// archive or delete the previous setup's drawing when a setup ends or is replaced
if isConf and (evInv or evClose or evNew)
    if actLines.size() > 0
        if i_hist and not i_clean and (evClose or (evInv and not evNew))
            while actLabels.size() > 0
                label.delete(actLabels.pop())
            while actLines.size() > 0
                line ln = actLines.shift()
                line.set_x2(ln, bar_index)
                line.set_color(ln, color.new(color.gray, 55))
                histLines.push(ln)
            while histLines.size() > i_histMax * 7
                line.delete(histLines.shift())
        else
            f_clearActive()

if isConf and evNew
    int x1 = sOB
    color dc = sDir == 1 ? c_long : c_short
    f_mkLine(sH, color.new(dc, 50), line.style_dotted, x1)
    f_mkLine(sStop, c_stop, line.style_dashed, x1)
    if useE1
        f_mkLine(sE1, c_entry, line.style_solid, x1)
    if useE2
        f_mkLine(sE2, color.new(c_entry, 30), line.style_solid, x1)
    f_mkLine(sT1, c_tp, line.style_dotted, x1)
    f_mkLine(sT2, c_tp, line.style_dotted, x1)
    f_mkLine(sT3, c_tp, line.style_dotted, x1)
    f_mkLabel("Scamer/SL " + f_px(sStop), sStop, c_stop)
    if useE1
        f_mkLabel("Entry 1 " + f_px(sE1), sE1, c_entry)
    if useE2
        f_mkLabel("Entry 2 " + f_px(sE2), sE2, c_entry)
    f_mkLabel("TP1 " + f_px(sT1), sT1, c_tp)
    if not i_clean
        f_mkLabel("TP2 " + f_px(sT2), sT2, c_tp)
        f_mkLabel("TP3 " + f_px(sT3), sT3, c_tp)

// keep active drawings extended to the current bar; move SL label with the working stop
if isConf and barstate.islast and actLines.size() > 0
    for ln in actLines
        line.set_x2(ln, bar_index + 8)
    for lb in actLabels
        label.set_x(lb, bar_index + 8)
    if sState == 2 and actLines.size() > 1
        line.set_y1(actLines.get(1), sCur)
        line.set_y2(actLines.get(1), sCur)
        if actLabels.size() > 0
            label.set_y(actLabels.get(0), sCur)
            label.set_text(actLabels.get(0), (sTrailOn ? "Trail SL " : sBeOn ? "BE SL " : "Scamer/SL ") + f_px(sCur))

// markers
showMk = isConf and i_marks and not i_clean
plotshape(showMk and evFirstFill and sDir == 1,  "Long fill",  shape.triangleup,   location.belowbar, c_long,  size = size.tiny)
plotshape(showMk and evFirstFill and sDir == -1, "Short fill", shape.triangledown, location.abovebar, c_short, size = size.tiny)
plotshape(showMk and (evTp1 or evTp2 or evTp3) ? exitPxLast : na, "Target", shape.circle, location.absolute, c_tp, size = size.tiny, display = display.pane)
plotshape(showMk and evSl ? exitPxLast : na, "Stop", shape.xcross, location.absolute, c_stop, size = size.tiny, display = display.pane)
plot(i_showEma and i_cEma ? ema9 : na, "EMA 9", color.new(color.aqua, 20))
plot(i_showEma and i_cEma ? ema20 : na, "EMA 20", color.new(color.orange, 20))
plot(i_showEma and (i_cEma200 or i_cRibbon) ? ema200 : na, "EMA 200 close", color.new(color.gray, 10), 2)
plot(i_showEma and i_cRibbon ? emaH200 : na, "EMA 200 high", color.new(color.gray, 50))

// ---------------------------------------------------------------------------
// DYNAMIC MODE: original rolling Fibonacci (repaints by design)
// ---------------------------------------------------------------------------
var array<line>  dynLines  = array.new_line()
var array<label> dynLabels = array.new_label()
if not isConf and barstate.islast
    while dynLines.size() > 0
        line.delete(dynLines.pop())
    while dynLabels.size() > 0
        label.delete(dynLabels.pop())
    bool up = rollHiBar > rollLoBar
    float rg = rollHi - rollLo
    int x1 = math.min(rollHiBar, rollLoBar)
    array<string> nms = array.from("Scamer", "Entry 1", "Entry 2", "TP 1", "TP 2", "TP 3")
    array<float>  rts = array.from(i_scamer, i_entry1, i_entry2, i_tp1, i_tp2, i_tp3)
    array<color>  cls = array.from(c_stop, c_entry, c_entry, c_tp, c_tp, c_tp)
    for j = 0 to 5
        float r = rts.get(j)
        float p = up ? rollHi - r * rg : rollLo + r * rg
        dynLines.push(line.new(x1, p, bar_index, p, color = cls.get(j), style = j == 0 ? line.style_dashed : line.style_solid, extend = extend.right))
        dynLabels.push(label.new(bar_index, p, nms.get(j) + " (" + str.tostring(r) + ") " + f_px(p) + "  [dynamic]", style = label.style_label_left, color = color.new(cls.get(j), 85), textcolor = cls.get(j), size = txtSize))

// ============================================================================
// DASHBOARDS
// ============================================================================
var table dash = table.new(f_pos(i_dashPos), 2, 26, bgcolor = color.new(#131722, 10), frame_color = color.new(color.gray, 60), frame_width = 1, border_color = color.new(color.gray, 85), border_width = 1)
var table perf = table.new(f_pos(i_statsPos), 4, 16, bgcolor = color.new(#131722, 10), frame_color = color.new(color.gray, 60), frame_width = 1, border_color = color.new(color.gray, 85), border_width = 1)

f_c(int c, int r, string s, color col) =>
    table.cell(perf, c, r, s, text_color = col, text_size = txtSize, text_halign = c % 2 == 0 ? text.align_left : text.align_right)

f_row(table t, int r, string k, string v, color vc) =>
    table.cell(t, 0, r, k, text_color = color.new(color.white, 25), text_size = txtSize, text_halign = text.align_left)
    table.cell(t, 1, r, v, text_color = vc, text_size = txtSize, text_halign = text.align_right)

if barstate.islast and i_dash
    table.clear(dash, 0, 0, 1, 25)
    color W = color.white
    string mdir = msTrend == 1 and close > ema200 ? "Bullish" : msTrend == -1 and close < ema200 ? "Bearish" : msTrend == 1 ? "Bullish structure / below EMA200" : msTrend == -1 ? "Bearish structure / above EMA200" : "Neutral"
    color mcol = str.startswith(mdir, "Bull") ? c_long : str.startswith(mdir, "Bear") ? c_short : color.gray
    table.cell(dash, 0, 0, "Fibo+Vol Pro [K]", text_color = W, text_size = txtSize, text_halign = text.align_left)
    table.cell(dash, 1, 0, isConf ? "CONFIRMED" : "DYNAMIC (repaints)", text_color = isConf ? c_long : color.orange, text_size = txtSize)
    int r = 1
    f_row(dash, r, "Market direction", mdir, mcol)
    r += 1
    if isConf
        bool has = sState >= 1
        f_row(dash, r, "Setup", has ? (sDir == 1 ? "LONG " : "SHORT ") + sId : "none", has ? (sDir == 1 ? c_long : c_short) : color.gray)
        r += 1
        f_row(dash, r, "Status", sStatus, W)
        r += 1
        if has or sLastResult != ""
            if useE1
                f_row(dash, r, "Entry 1", f_px(sE1) + (sF1 ? " ✔" : ""), c_entry)
                r += 1
            if useE2
                f_row(dash, r, "Entry 2", f_px(sE2) + (sF2 ? " ✔" : ""), c_entry)
                r += 1
            f_row(dash, r, "Stop loss", f_px(sCur) + (sCur != sStop ? " (init " + f_px(sStop) + ")" : ""), c_stop)
            r += 1
            float qT = sQ1 + sQ2
            float avgE = qT > 0 ? (sQ1 * sE1 + sQ2 * sE2) / qT : na
            array<float> tps = array.from(sT1, sT2, sT3)
            for j = 0 to 2
                float tp = tps.get(j)
                float pr = sQ1 * (math.abs(tp - sE1) - feeM * (sE1 + tp)) + sQ2 * (math.abs(tp - sE2) - feeM * (sE2 + tp))
                string rrS = sRisk > 0 ? str.tostring(pr / sRisk, "#.##") + "R" : "-"
                if not i_clean or j == 0
                    f_row(dash, r, "TP" + str.tostring(j + 1), f_px(tp) + "  " + f_usd(pr) + "  " + rrS, c_tp)
                    r += 1
            f_row(dash, r, "Size (qty / notional)", str.tostring(qT, "#.####") + " / " + f_usd(qT * nz(avgE)), W)
            r += 1
            f_row(dash, r, "Dollar risk", f_usd(sRisk), c_stop)
            r += 1
        if not i_clean
            f_row(dash, r, "Buy / Sell volume", str.tostring(buyPct, "#") + "% / " + str.tostring(100 - buyPct, "#") + "%", buyPct >= 50 ? c_long : c_short)
            r += 1
            f_row(dash, r, "Delta / CVD", str.tostring(delta, format.volume) + " / " + str.tostring(cvd, format.volume), delta >= 0 ? c_long : c_short)
            r += 1
            f_row(dash, r, "RVOL / Imbalance", str.tostring(rvol, "#.##") + "x / " + str.tostring(imbPct, "#") + "%" + (math.abs(imbPct) >= i_imbPct ? " !" : ""), math.abs(imbPct) >= i_imbPct ? (imbPct > 0 ? c_long : c_short) : W)
            r += 1
            f_row(dash, r, "Delta source", deltaSrc + " (not real aggressor data)", color.gray)
            r += 1
            f_row(dash, r, "Volume filter", i_cVol ? "ON" : "off", i_cVol ? c_long : color.gray)
            r += 1
        f_row(dash, r, "Account / floor", f_usd(acctBal) + " / " + f_usd(acctFloor), acctDead ? c_short : W)
        r += 1
        f_row(dash, r, "Remaining drawdown", f_usd(acctBal - acctFloor), (acctBal - acctFloor) < 3 * i_riskUsd ? c_short : W)
        r += 1
        f_row(dash, r, "Est. payout (split " + str.tostring(i_split) + "%)", f_usd(math.max(0, acctBal - i_acct) * i_split / 100.0), c_long)
        r += 1
    else
        f_row(dash, r, "Note", "Levels move with the rolling window", color.orange)
        r += 1
        f_row(dash, r, "Buy / Sell / Delta", str.tostring(buyV, format.volume) + " / " + str.tostring(sellV, format.volume) + " / " + str.tostring(delta, format.volume), delta >= 0 ? c_long : c_short)
        r += 1
        f_row(dash, r, "Delta source", deltaSrc, color.gray)

if barstate.islast and i_stats and isConf and not i_clean
    table.clear(perf, 0, 0, 3, 15)
    color W = color.white
    float wr = stN > 0 ? stW / stN * 100 : 0.0
    float pf = stGL > 0 ? stGP / stGL : na
    float net = stGP - stGL
    float exp = stN > 0 ? net / stN : 0.0
    float avgR = stN > 0 ? stSumR / stN : 0.0
    f_c(0, 0, "Performance (simulated)", W)
    f_c(1, 0, str.tostring(stN) + " trades", W)
    f_c(2, 0, "Setups", W)
    f_c(3, 0, str.tostring(stSetups), W)
    f_c(0, 1, "Wins / Losses", W)
    f_c(1, 1, str.tostring(stW) + " / " + str.tostring(stL), W)
    f_c(2, 1, "Win rate", W)
    f_c(3, 1, str.tostring(wr, "#.0") + "%", wr >= 50 ? c_long : W)
    f_c(0, 2, "Profit factor", W)
    f_c(1, 2, na(pf) ? "-" : str.tostring(pf, "#.00"), nz(pf) >= 1 ? c_long : c_short)
    f_c(2, 2, "Expectancy", W)
    f_c(3, 2, f_usd(exp) + " / " + str.tostring(avgR, "#.00") + "R", exp >= 0 ? c_long : c_short)
    f_c(0, 3, "Gross profit / loss", W)
    f_c(1, 3, f_usd(stGP) + " / " + f_usd(-stGL), W)
    f_c(2, 3, "Net profit", W)
    f_c(3, 3, f_usd(net), net >= 0 ? c_long : c_short)
    f_c(0, 4, "Max drawdown", W)
    f_c(1, 4, f_usd(-stMaxDD), stMaxDD >= i_maxDD ? c_short : W)
    f_c(2, 4, "Max consec. W / L", W)
    f_c(3, 4, str.tostring(stMaxCW) + " / " + str.tostring(stMaxCL), W)
    f_c(0, 5, "TP1 / TP2 / TP3 hit", W)
    f_c(1, 5, stN > 0 ? str.tostring(stTp1 / stN * 100, "#") + "% / " + str.tostring(stTp2 / stN * 100, "#") + "% / " + str.tostring(stTp3 / stN * 100, "#") + "%" : "-", W)
    f_c(2, 5, "Break-even trades", W)
    f_c(3, 5, str.tostring(stBE), W)
    f_c(0, 6, "Long n / WR / net", W)
    f_c(1, 6, str.tostring(stLN) + " / " + (stLN > 0 ? str.tostring(stLW / stLN * 100, "#") : "0") + "% / " + f_usd(stLNet), stLNet >= 0 ? c_long : c_short)
    f_c(2, 6, "Short n / WR / net", W)
    f_c(3, 6, str.tostring(stSN) + " / " + (stSN > 0 ? str.tostring(stSW / stSN * 100, "#") : "0") + "% / " + f_usd(stSNet), stSNet >= 0 ? c_long : c_short)
    array<string> sn = array.from("Asia", "London", "New York", "Other")
    for j = 0 to 3
        int rr = 7 + int(j / 2)
        int cc = (j % 2) * 2
        int n = sesN.get(j)
        f_c(cc, rr, sn.get(j), W)
        f_c(cc + 1, rr, str.tostring(n) + " / " + (n > 0 ? str.tostring(sesW.get(j) / n * 100, "#") : "0") + "% / " + f_usd(sesNet.get(j)), sesNet.get(j) >= 0 ? c_long : c_short)
    f_c(0, 9, "Prop breaches / accounts", W)
    f_c(1, 9, str.tostring(breaches) + " / " + str.tostring(accounts), breaches > 0 ? c_short : c_long)
    f_c(2, 9, "Payouts (count / $)", W)
    f_c(3, 9, str.tostring(payouts) + " / " + f_usd(paidOut), W)
    float costs = i_cost * accounts
    f_c(0, 10, "Account cost / recovery", W)
    f_c(1, 10, f_usd(costs) + " / " + f_usd(paidOut - costs), paidOut >= costs ? c_long : c_short)
    bool eligible = not acctDead and acctBal - i_acct >= i_payoutMin and daysTraded >= i_payoutDays
    f_c(2, 10, "Payout eligible now", W)
    f_c(3, 10, eligible ? "YES" : "no", eligible ? c_long : color.gray)
    f_c(0, 11, "Invalid / filtered / stale", W)
    f_c(1, 11, str.tostring(stInvalid) + " / " + str.tostring(stFiltered) + " / " + str.tostring(stStale), color.gray)
    f_c(2, 11, "Skipped (in trade)", W)
    f_c(3, 11, str.tostring(stSkipped), color.gray)
    f_c(0, 12, "Intrabar rule", W)
    f_c(1, 12, i_ambig == "Stop first (conservative)" ? "stop first" : "open proximity", color.gray)
    f_c(2, 12, "Fees / slip", W)
    f_c(3, 12, str.tostring(i_feeMaker) + "/" + str.tostring(i_feeTaker) + "% / " + str.tostring(i_slipTicks) + "t", color.gray)
