"""Experiment E: robustness + prop-firm survival for the candidate configurations.

* Robustness: intrabar rule, cost stress (all-taker, double slippage), per-symbol and per-half results.
* Prop survival: chronological account simulation per symbol (static and trailing $100 drawdown,
  daily loss limit, payouts, re-purchase after breach) at $2.50 / $5 / $10 / $15 / $20 risk, plus a
  block-bootstrap Monte Carlo on the pooled walk-forward-period R stream.
"""
import sys, json
import numpy as np, pandas as pd
from multiprocessing import Pool
import common as C, engine as E, metrics as M
from prop_sim import monte_carlo
from grid_wf import htf_series

CANDIDATES = {
    "original_90_E1_partial (5m)": (5, dict(length=90, entryMode=1, exitMode=4)),
    "200_both_TP2 (5m)": (5, dict(length=200, entryMode=3, exitMode=2)),
    "200_both_TP2_BOS (5m)": (5, dict(length=200, entryMode=3, exitMode=2, cStruct=2)),
    "200_both_TP2_BOS_HTF1D (5m)": (5, dict(length=200, entryMode=3, exitMode=2, cStruct=2, cHtf=True, htfMin=1440)),
    "200_both_TP2_HTF4H (15m)": (15, dict(length=200, entryMode=3, exitMode=2, cHtf=True, htfMin=240)),
    "WF pick 5m: 200/conf10/both/TP2/BOS+HTF1D": (5, dict(length=200, confBars=10, entryMode=3, exitMode=2, cStruct=2, cHtf=True, htfMin=1440)),
    "WF pick 15m: 200/conf10/both/TP2/HTF4H": (15, dict(length=200, confBars=10, entryMode=3, exitMode=2, cHtf=True, htfMin=240)),
}
STRESS = {"base (maker .02 / taker .05, 2 ticks)": {}, "open-proximity intrabar rule": dict(ambig=1),
          "all taker .05": dict(feeMaker=0.05), "taker .05 + 6 ticks slip": dict(feeMaker=0.05, slipTicks=6)}
RISKS = [2.5, 5.0, 10.0, 15.0, 20.0]
NOLIM = dict(dailyLoss=0, maxTrades=0, ddCap=0, payoutOn=False)
PROP = dict(dailyLoss=25, maxTrades=3, ddCap=0, payoutOn=True, payoutMin=50, restart=True)


def feat(sym, tf, cfg):
    df = C.bars(sym, tf)
    f = E.prepare(df, E.P(**cfg), C.TICK[sym])
    if cfg.get("cHtf"):
        f.htfC, f.htfE = htf_series(df, C.one_min(sym), cfg["htfMin"])
    return df, f


def job(args):
    sym, name = args
    tf, cfg = CANDIDATES[name]
    df, f = feat(sym, tf, cfg)
    w = M.windows(df.index)
    rob, prop, trades = [], [], []
    for sn, sx in STRESS.items():
        tr, _ = E.run(f, E.P(**{**NOLIM, **cfg, **sx}))
        st = M.stats(tr)
        rob.append(dict(cand=name, sym=sym, stress=sn, n=st["n"], sumR=st["sumR"], wins=int((tr.R > 0).sum()) if len(tr) else 0))
        if sn.startswith("base"):
            t2 = tr.assign(sym=sym, cand=name, wf=(tr.time >= w[2][0]) if len(tr) else [])
            trades.append(t2[["time", "sym", "cand", "R", "net", "dir", "session", "tp1", "tp2", "tp3", "wf"]])
    for model in ("Static", "Trailing"):
        for r in RISKS:
            for cap in (0, 25):
                p = E.P(**{**cfg, **PROP, "riskUsd": r, "ddCap": cap, "ddTrailing": model == "Trailing"})
                tr, s = E.run(f, p)
                prop.append(dict(cand=name, sym=sym, model=model, risk=r, ddcap=cap, trades=len(tr), breaches=int(s["breaches"]),
                                 accounts=int(s["accounts"]), payouts=int(s["payouts"]), paid=s["paid_out"],
                                 cost=95 * s["accounts"], months=(df.index[-1] - df.index[0]).days / 30.4))
    return rob, prop, pd.concat(trades)


if __name__ == "__main__":
    out = sys.argv[1]
    with Pool(4) as pool:
        res = pool.map(job, [(s, n) for n in CANDIDATES for s in C.SYMS], chunksize=1)
    rob = pd.DataFrame([x for r in res for x in r[0]]); prop = pd.DataFrame([x for r in res for x in r[1]])
    trades = pd.concat([r[2] for r in res])
    rob.to_parquet(out + "_rob.parquet"); prop.to_parquet(out + "_prop.parquet"); trades.to_parquet(out + "_trades.parquet")
    pd.set_option("display.width", 250)
    a = rob.groupby(["cand", "stress"]).sum(numeric_only=True); a["expR"] = a.sumR / a.n; a["wr"] = a.wins / a.n
    print("== robustness (24 months, 10 symbols, R per trade)"); print(a[["n", "wr", "expR"]].round(3).unstack("stress").to_string())
    print("\n== per symbol expR (base costs)")
    b = rob[rob.stress.str.startswith("base")].assign(expR=lambda d: d.sumR / d.n)
    print(b.pivot(index="sym", columns="cand", values="expR").round(3).to_string())
    print("\n== chronological prop simulation, summed over 10 symbols (each symbol = its own account sequence)")
    pp = prop.groupby(["cand", "model", "ddcap", "risk"]).sum(numeric_only=True)
    pp["net_cash"] = pp.paid - pp.cost
    pp["breach_per_account"] = pp.breaches / pp.accounts
    print(pp[["trades", "accounts", "breaches", "payouts", "paid", "cost", "net_cash", "breach_per_account"]].round(2).to_string())
    print("\n== Monte Carlo on the walk-forward-period R stream (last 4/6 of data), $100 DD, payout at +$50")
    rows = []
    for cand, d in trades[trades.wf].groupby("cand"):
        Rs = d.sort_values("time").R.values
        for model in ("Static", "Trailing"):
            for r in RISKS:
                rows.append(dict(cand=cand, model=model, n=len(Rs), expR=Rs.mean(), **monte_carlo(Rs, r, trailing=model == "Trailing")))
    print(pd.DataFrame(rows).round(3).to_string())
