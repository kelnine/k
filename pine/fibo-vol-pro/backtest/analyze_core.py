"""Analyse Experiment A: lookback comparison, IS/OOS split and walk-forward selection."""
import sys
import numpy as np, pandas as pd

g = pd.read_parquet(sys.argv[1])
KEY = ["len", "eng", "entry", "exit"]


def agg(d, by):
    a = d.groupby(by).agg(n=("n", "sum"), sumR=("sumR", "sum"), wins=("wins", "sum"), gp=("gp", "sum"), gl=("gl", "sum"), sumR2=("sumR2", "sum"))
    a["expR"] = a.sumR / a.n
    a["wr"] = a.wins / a.n
    a["pf"] = a.gp / a.gl
    var = a.sumR2 / a.n - a.expR ** 2
    a["t"] = a.expR / np.sqrt(var / a.n)
    return a


IS = g[g.win <= 3]; OOS = g[g.win >= 4]
pd.set_option("display.width", 250)

print("=== 1. Original defaults (E1 only, held5) by timeframe and exit, all symbols pooled, FULL period ===")
d = g[(g.len == 90) & (g.eng == "held5") & (g.entry == "E1")]
print(agg(d, ["tf", "exit"])[["n", "wr", "pf", "expR", "t"]].round(3).unstack("exit").to_string())

print("\n=== 2. Lookback comparison (held5, E1, partial_BE) pooled over symbols: IS expR | OOS expR | n ===")
d = g[(g.eng == "held5") & (g.entry == "E1") & (g.exit == "partial_BE")]
a1 = agg(d[d.win <= 3], ["tf", "len"])["expR"].unstack("len"); a2 = agg(d[d.win >= 4], ["tf", "len"])["expR"].unstack("len")
n = agg(d, ["tf", "len"])["n"].unstack("len")
print("IS\n", a1.round(3).to_string()); print("OOS\n", a2.round(3).to_string()); print("trades\n", n.to_string())

print("\n=== 3. Best configs per timeframe on IS (pooled symbols, n>=150), with their OOS ===")
ai = agg(IS, ["tf"] + KEY); ao = agg(OOS, ["tf"] + KEY)
j = ai.join(ao, rsuffix="_oos")
for tf, sub in j.groupby(level=0):
    sub = sub[sub.n >= 150].sort_values("expR", ascending=False).head(6)
    print(f"-- tf {tf}m"); print(sub[["n", "wr", "pf", "expR", "t", "n_oos", "wr_oos", "pf_oos", "expR_oos", "t_oos"]].round(3).to_string())

print("\n=== 4. Walk-forward: config picked on the previous 2 windows (pooled symbols, per tf), tested on the next window ===")
rows = []
for tf in sorted(g.tf.unique()):
    gt = g[g.tf == tf]
    for k in range(2, 6):
        tr = agg(gt[gt.win.isin([k - 2, k - 1])], KEY)
        tr = tr[tr.n >= 60]
        if tr.empty:
            continue
        best = tr.expR.idxmax()
        te = agg(gt[gt.win == k], KEY).loc[best]
        rows.append(dict(tf=tf, test_win=k, pick=" / ".join(map(str, best)), train_expR=tr.loc[best, "expR"], test_n=te.n, test_sumR=te.sumR, test_expR=te.expR))
wf = pd.DataFrame(rows)
print(wf.round(3).to_string())
s = wf.groupby("tf").agg(test_n=("test_n", "sum"), test_sumR=("test_sumR", "sum"))
s["wf_expR"] = s.test_sumR / s.test_n
print(s.round(3).to_string())

print("\n=== 5. Consistency: share of symbols with positive OOS expR (IS-best config per tf) ===")
for tf, sub in j.groupby(level=0):
    sub = sub[sub.n >= 150]
    if sub.empty:
        continue
    best = sub.expR.idxmax()
    per = g[(g.tf == tf) & (g.len == best[1]) & (g.eng == best[2]) & (g.entry == best[3]) & (g.exit == best[4]) & (g.win >= 4)]
    ps = agg(per, ["sym"])
    print(tf, best[1:], "positive OOS symbols:", int((ps.expR > 0).sum()), "/", len(ps), " per-symbol OOS expR:", ps.expR.round(2).to_dict())
