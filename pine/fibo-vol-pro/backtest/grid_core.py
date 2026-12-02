"""Experiment A: core Fibonacci system without confirmations.

For every symbol x timeframe x lookback x swing engine x entry plan x exit plan,
record per-window trade statistics (6 equal calendar windows) so that in-sample,
out-of-sample and walk-forward results can be derived without re-running.
R multiples are net of fees (0.05%/side), 2-tick stop slippage and funding.
"""
import sys, itertools, dataclasses, multiprocessing as mp
import numpy as np, pandas as pd
import common as C, engine as E, metrics as M

TFS = [1, 5, 15, 30, 60, 240]
LENS = [30, 50, 60, 90, 120, 150, 200, 250, 300]
ENGINES = [(0, 5, 2.0, "held5"), (1, 5, 2.0, "zz2.0")]
ENTRIES = {1: "E1", 2: "E2", 3: "both"}
EXITS = {"TP1": dict(exitMode=1), "TP2": dict(exitMode=2), "TP3": dict(exitMode=3),
         "partial_BE": dict(exitMode=4, be=True), "partial_noBE": dict(exitMode=4, be=False),
         "partial_BE_trail": dict(exitMode=4, be=True, trail=True, runner=True, p1=50, p2=25, p3=15)}
BASE = dict(dailyLoss=0, maxTrades=0, ddCap=0, payoutOn=False, restart=True)


def job(args):
    sym, tf = args
    df = C.bars(sym, tf)
    wins = M.windows(df.index)
    p0 = E.P(**BASE)
    f = E.prepare(df, p0, C.TICK[sym])
    rows = []
    for L, (eng, R, zz, ename) in itertools.product(LENS, ENGINES):
        for em, ename2 in ENTRIES.items():
            for xn, xd in EXITS.items():
                p = E.P(**BASE, length=L, engine=eng, confBars=R, zzMult=zz, entryMode=em, **xd)
                E.set_swing(f, p)
                tr, s = E.run(f, p)
                for wi, (a, b) in enumerate(wins):
                    sub = tr[(tr.time >= a) & (tr.time < b)] if len(tr) else tr
                    st = M.stats(sub)
                    rows.append(dict(sym=sym, tf=tf, len=L, eng=ename, entry=ename2, exit=xn, win=wi,
                                     n=st["n"], sumR=st["sumR"], wins=int((sub.R > 0).sum()) if len(sub) else 0,
                                     gp=float(sub.R[sub.R > 0].sum()) if len(sub) else 0.0,
                                     gl=float(-sub.R[sub.R <= 0].sum()) if len(sub) else 0.0,
                                     sumR2=float((sub.R ** 2).sum()) if len(sub) else 0.0,
                                     tp1=float(sub.tp1.sum()) if len(sub) else 0.0))
    print(sym, tf, "done", flush=True)
    return rows


if __name__ == "__main__":
    out = sys.argv[1]
    tasks = [(s, t) for s in C.SYMS for t in TFS]
    tasks.sort(key=lambda x: x[1])  # 1m (heaviest) first
    with mp.Pool(4) as pool:
        res = pool.map(job, tasks, chunksize=1)
    pd.DataFrame([r for rr in res for r in rr]).to_parquet(out)
    print("saved", out)
