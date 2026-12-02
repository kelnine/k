"""Walk-forward selection on Experiment D results.

For each test window k (2..5), choose the configuration with the best score on
windows k-2 and k-1 (pooled over all symbols), then record its result on window k.
Nothing from window k is used to choose the configuration for window k.
"""
import sys
import numpy as np, pandas as pd

g = pd.read_parquet(sys.argv[1])
KEY = ["len", "conf", "entry", "exit", "filt"]
MIN_N = int(sys.argv[2]) if len(sys.argv) > 2 else 100


def agg(d):
    a = d.groupby(KEY).agg(n=("n", "sum"), sumR=("sumR", "sum"), sumR2=("sumR2", "sum"), wins=("wins", "sum"))
    a["expR"] = a.sumR / a.n
    a["t"] = a.expR / np.sqrt((a.sumR2 / a.n - a.expR ** 2) / a.n)
    return a


out = []
for tf, gt in g.groupby("tf"):
    for score in ["expR", "t"]:
        tot_n = tot_s = 0
        for k in range(2, 6):
            tr = agg(gt[gt.win.isin([k - 2, k - 1])])
            tr = tr[tr.n >= MIN_N]
            best = tr[score].idxmax()
            te = agg(gt[gt.win == k]).loc[best]
            per = gt[(gt.win == k)].set_index(KEY).loc[best].groupby("sym").sumR.sum()
            out.append(dict(tf=tf, score=score, test_win=k, pick=" / ".join(map(str, best)), train_expR=round(tr.loc[best, "expR"], 3),
                            train_n=int(tr.loc[best, "n"]), test_n=int(te.n), test_expR=round(te.expR, 3), test_sumR=round(te.sumR, 1),
                            pos_syms=f"{int((per > 0).sum())}/{len(per)}"))
wf = pd.DataFrame(out)
pd.set_option("display.width", 250)
print(wf.to_string())
s = wf.groupby(["tf", "score"]).agg(n=("test_n", "sum"), sumR=("test_sumR", "sum"))
s["wf_expR"] = (s.sumR / s.n).round(3)
print("\nWalk-forward out-of-sample totals (16 months, 10 symbols):")
print(s.to_string())

print("\nStability: how often each setting was chosen")
for c in ["len", "conf", "entry", "exit", "filt"]:
    print(c, wf.pick.str.split(" / ").str[KEY.index(c)].value_counts().to_dict())

print("\nFull-period top 10 per tf (for reference, NOT out-of-sample):")
for tf, gt in g.groupby("tf"):
    a = agg(gt); a = a[a.n >= 3 * MIN_N].sort_values("t", ascending=False).head(10)
    print(f"-- {tf}m"); print(a[["n", "expR", "t"]].round(3).to_string())
