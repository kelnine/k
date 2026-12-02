"""Experiment D: walk-forward over a focused candidate set (5m and 15m priority).

Candidates combine the settings that mattered in Experiments A/B:
lookback x confirmation bars x entry plan x exit plan x confirmation filter.
Per-window aggregates are stored; walk-forward selection is done in analyze_wf.py.
"""
import sys, itertools, multiprocessing as mp
import numpy as np, pandas as pd
import common as C, engine as E, metrics as M

LENS = [90, 150, 200, 250]
CONF = [3, 5, 10]
ENTRY = {"E1": 1, "both": 3}
EXITS = {"TP1": dict(exitMode=1), "TP2": dict(exitMode=2), "TP3": dict(exitMode=3), "partial_BE": dict(exitMode=4, be=True)}
FILT = {"none": {}, "struct_bos": dict(cStruct=2), "htf1d": dict(cHtf=True, htfMin=1440), "htf4h": dict(cHtf=True, htfMin=240),
        "volume10": dict(cVol=True, volMinPct=10), "bos+htf1d": dict(cStruct=2, cHtf=True, htfMin=1440)}
BASE = dict(dailyLoss=0, maxTrades=0, ddCap=0, payoutOn=False)


def htf_series(df, df1, minutes, length=50):
    hc = df1["close"].resample(f"{minutes}min", label="left", closed="left").last().dropna()
    he = pd.Series(E.ema(hc.values, length), index=hc.index)
    avail = hc.index + pd.Timedelta(minutes=minutes)
    return (pd.Series(hc.values, index=avail).reindex(df.index, method="ffill").values,
            pd.Series(he.values, index=avail).reindex(df.index, method="ffill").values)


def job(args):
    sym, tf = args
    df = C.bars(sym, tf); df1 = C.one_min(sym)
    wins = M.windows(df.index)
    f = E.prepare(df, E.P(**BASE), C.TICK[sym])
    htf = {m: htf_series(df, df1, m) for m in (240, 1440)}
    rows = []
    for L, R in itertools.product(LENS, CONF):
        E.set_swing(f, E.P(length=L, confBars=R))
        for (en, ev), (xn, xd), (fn, fd) in itertools.product(ENTRY.items(), EXITS.items(), FILT.items()):
            p = E.P(**BASE, length=L, confBars=R, entryMode=ev, **xd, **fd)
            if p.cHtf:
                f.htfC, f.htfE = htf[p.htfMin]
            tr, _ = E.run(f, p)
            for wi, (a, b) in enumerate(wins):
                sub = tr[(tr.time >= a) & (tr.time < b)] if len(tr) else tr
                R_ = sub.R.values if len(sub) else np.zeros(0)
                rows.append(dict(sym=sym, tf=tf, len=L, conf=R, entry=en, exit=xn, filt=fn, win=wi, n=len(R_),
                                 sumR=float(R_.sum()), sumR2=float((R_ ** 2).sum()), wins=int((R_ > 0).sum())))
    print(sym, tf, "done", flush=True)
    return rows


if __name__ == "__main__":
    out = sys.argv[1]
    tfs = [int(x) for x in sys.argv[2:]] or [5, 15]
    with mp.Pool(4) as pool:
        res = pool.map(job, [(s, t) for t in tfs for s in C.SYMS], chunksize=1)
    pd.DataFrame([r for rr in res for r in rr]).to_parquet(out)
    print("saved", out)
