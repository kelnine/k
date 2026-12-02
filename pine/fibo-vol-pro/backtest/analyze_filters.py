import sys
import numpy as np, pandas as pd

for path in sys.argv[1:]:
    g = pd.read_parquet(path)
    print(f"\n##### {path.split('/')[-1]}")
    for tf, gt in g.groupby("tf"):
        def a(d):
            x = d.groupby("filt").agg(n=("n", "sum"), sumR=("sumR", "sum"), sumR2=("sumR2", "sum"), wins=("wins", "sum"))
            x["expR"] = x.sumR / x.n
            x["t"] = x.expR / np.sqrt((x.sumR2 / x.n - x.expR ** 2) / x.n)
            x["wr"] = x.wins / x.n
            return x
        IS, OOS = a(gt[gt.win <= 3]), a(gt[gt.win >= 4])
        per = gt[gt.win >= 4].groupby(["filt", "sym"]).agg(n=("n", "sum"), s=("sumR", "sum"))
        pos = (per.s > 0).groupby("filt").sum().astype(int).astype(str) + "/" + per.groupby("filt").size().astype(str)
        t = IS[["n", "wr", "expR", "t"]].join(OOS[["n", "wr", "expR", "t"]], rsuffix="_oos")
        t["dIS"] = t.expR - t.loc["none", "expR"]; t["dOOS"] = t.expR_oos - t.loc["none", "expR_oos"]
        t["pos_sym_oos"] = pos
        t = t.sort_values("expR", ascending=False)
        print(f"-- tf {tf}m  (IS = first 4/6 of data, OOS = last 2/6)")
        print(t.round(3).to_string())
