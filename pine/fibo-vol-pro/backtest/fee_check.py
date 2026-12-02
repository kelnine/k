"""Separate signal edge from trading costs: same signals, different cost assumptions."""
import pandas as pd, common as C, engine as E, metrics as M
from multiprocessing import Pool

SC = {"gross (0 fees, 0 slip, 0 funding)": dict(feeMaker=0, feeTaker=0, slipTicks=0, funding=0, maxFeePct=100),
      "maker 0.02% / taker 0.05% (default)": dict(),
      "maker-ish 0.02%/side": dict(feeMaker=0.0, feeTaker=0.02),
      "taker, fees<=10% of risk only": dict(maxFeePct=10)}
CFG = {"orig 90/E1/partialBE": dict(length=90, entryMode=1, exitMode=4),
       "200/both/TP2": dict(length=200, entryMode=3, exitMode=2)}
BASE = dict(dailyLoss=0, maxTrades=0, ddCap=0, payoutOn=False)


def job(a):
    sym, tf = a
    df = C.bars(sym, tf); out = []
    for cn, cfg in CFG.items():
        f = None
        for sn, sc in SC.items():
            p = E.P(**{**BASE, **cfg, **sc})
            f = E.prepare(df, p, C.TICK[sym]) if f is None else E.set_swing(f, p)
            tr, _ = E.run(f, p)
            out.append(dict(sym=sym, tf=tf, cfg=cn, costs=sn, n=len(tr), sumR=tr.R.sum() if len(tr) else 0, wins=(tr.R > 0).sum() if len(tr) else 0))
    return out


if __name__ == "__main__":
    with Pool(4) as p:
        r = p.map(job, [(s, t) for s in C.SYMS for t in (5, 15, 60)])
    d = pd.DataFrame([x for y in r for x in y]).groupby(["tf", "cfg", "costs"]).sum(numeric_only=True)
    d["expR"] = d.sumR / d.n; d["wr"] = d.wins / d.n
    print(d[["n", "wr", "expR"]].round(3).to_string())
