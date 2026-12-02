import numpy as np, pandas as pd


def stats(tr: pd.DataFrame) -> dict:
    n = len(tr)
    if n == 0:
        return dict(n=0, wr=np.nan, pf=np.nan, expR=np.nan, sumR=0.0, ddR=0.0, maxCL=0, tstat=np.nan)
    R = tr["R"].values
    gp = R[R > 0].sum(); gl = -R[R <= 0].sum()
    eq = np.cumsum(R); dd = (np.maximum.accumulate(np.concatenate([[0], eq]))[1:] - eq).max()
    cl = m = 0
    for r in R:
        cl = cl + 1 if r <= 0 else 0; m = max(m, cl)
    sd = R.std(ddof=1) if n > 1 else np.nan
    return dict(n=n, wr=(R > 0).mean(), pf=gp / gl if gl > 0 else np.inf, expR=R.mean(), sumR=R.sum(), ddR=max(dd, 0.0),
                maxCL=m, tstat=R.mean() / sd * np.sqrt(n) if sd and sd > 0 else np.nan)


def windows(index: pd.DatetimeIndex, k: int = 6):
    """k equal calendar blocks over the data span -> list of (start, end)."""
    a, b = index[0], index[-1]
    edges = pd.date_range(a, b, periods=k + 1)
    return list(zip(edges[:-1], edges[1:]))
