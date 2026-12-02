"""Experiment B: does each optional confirmation improve the base Fibonacci system?

Usage: python grid_filters.py OUT.parquet BASE_JSON TF [TF ...]
Every filter is tested alone on top of BASE, then the pairs of the filters given in
--pairs. Results are stored per 6 calendar windows (same split as Experiment A).
"""
import sys, json, itertools, multiprocessing as mp
import pandas as pd
import common as C, engine as E, metrics as M

FILTERS = {
    "none": {},
    "ema9_20": dict(cEma=True), "ema200": dict(cEma200=True), "ribbon200": dict(cRibbon=True),
    "htf4h": dict(cHtf=True, htfMin=240), "htf1h": dict(cHtf=True, htfMin=60), "htf1d": dict(cHtf=True, htfMin=1440),
    "struct_trend": dict(cStruct=1), "struct_bos": dict(cStruct=2), "struct_choch": dict(cStruct=3),
    "sweep": dict(cSweep=True), "fvg": dict(cFvg=True), "supply_demand": dict(cSd=True),
    "volume10": dict(cVol=True, volMinPct=10), "volume25": dict(cVol=True, volMinPct=25),
    "breakout_retest": dict(cBr=True), "rsi30_70": dict(cRsi=True), "atr_filter": dict(cAtr=True, atrMinPct=0.15, atrMaxPct=3.0),
    "minleg3atr": dict(minLegAtr=3.0), "minleg6atr": dict(minLegAtr=6.0),
    "sess_london_ny": dict(s247=False, sessMask=2 | 4), "sess_ny": dict(s247=False, sessMask=4), "sess_asia": dict(s247=False, sessMask=1),
    "longs_only": dict(allowShort=False), "shorts_only": dict(allowLong=False),
    "no_ext_cancel": dict(cancelExt=False), "expiry20": dict(expiry=20), "expiry150": dict(expiry=150),
    "stopbuf0.25atr": dict(stopBuf=0.25),
}


def job(args):
    sym, tf, base, combos = args
    df = C.bars(sym, tf)
    wins = M.windows(df.index)
    rows = []
    f = None
    for name, extra in combos:
        p = E.P(**{**base, **extra})
        if f is None or p.cHtf or getattr(f, "htf_key", None) is not None:
            f = E.prepare(df, p, C.TICK[sym], C.one_min(sym) if p.cHtf else None)
            f.htf_key = p.htfMin if p.cHtf else None
        tr, s = E.run(f, p)
        for wi, (a, b) in enumerate(wins):
            sub = tr[(tr.time >= a) & (tr.time < b)] if len(tr) else tr
            st = M.stats(sub)
            rows.append(dict(sym=sym, tf=tf, filt=name, win=wi, n=st["n"], sumR=st["sumR"],
                             wins=int((sub.R > 0).sum()) if len(sub) else 0,
                             gp=float(sub.R[sub.R > 0].sum()) if len(sub) else 0.0,
                             gl=float(-sub.R[sub.R <= 0].sum()) if len(sub) else 0.0,
                             sumR2=float((sub.R ** 2).sum()) if len(sub) else 0.0))
    print(sym, tf, "done", flush=True)
    return rows


if __name__ == "__main__":
    out, base_json, *rest = sys.argv[1:]
    pairs = []
    if "--pairs" in rest:
        i = rest.index("--pairs"); pairs = rest[i + 1:]; rest = rest[:i]
    tfs = [int(x) for x in rest]
    base = json.loads(base_json)
    combos = list(FILTERS.items())
    for a, b in itertools.combinations(pairs, 2):
        combos.append((f"{a}+{b}", {**FILTERS[a], **FILTERS[b]}))
    if len(pairs) >= 3:
        for a, b, c in itertools.combinations(pairs, 3):
            combos.append((f"{a}+{b}+{c}", {**FILTERS[a], **FILTERS[b], **FILTERS[c]}))
    tasks = [(s, t, base, combos) for s in C.SYMS for t in tfs]
    with mp.Pool(4) as pool:
        res = pool.map(job, tasks, chunksize=1)
    pd.DataFrame([r for rr in res for r in rr]).to_parquet(out)
    print("saved", out)
