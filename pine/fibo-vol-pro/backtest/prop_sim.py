"""Experiment C: prop-firm survival for a chosen configuration.

1. Chronological simulation with the full engine (daily limits, drawdown model,
   payouts and re-purchase after a breach) per symbol and risk level.
2. Monte Carlo: bootstrap the pooled out-of-sample R stream (block bootstrap of
   10 trades to keep some streak structure) and estimate, for each $ risk, the
   probability of reaching a payout before breaching the $100 drawdown.
Fees are already inside the R multiples; R = net $ / planned $ risk.
"""
import sys, json
import numpy as np, pandas as pd
import common as C, engine as E


def chrono(cfg: dict, syms, tf, risks, models=("Static", "Trailing"), oos_from=None):
    rows = []
    for sym in syms:
        df = C.bars(sym, tf)
        start = 0 if oos_from is None else int(np.searchsorted(df.index, df.index[0] + (df.index[-1] - df.index[0]) * oos_from))
        for model in models:
            for r in risks:
                p = E.P(**{**cfg, "riskUsd": r, "ddTrailing": model == "Trailing"})
                f = E.prepare(df, p, C.TICK[sym])
                tr, s = E.run(f, p, start_bar=start)
                cost = p.cost * s["accounts"]
                rows.append(dict(sym=sym, model=model, risk=r, trades=len(tr), breaches=int(s["breaches"]),
                                 accounts=int(s["accounts"]), payouts=int(s["payouts"]), paid=round(s["paid_out"], 2),
                                 cost=cost, net_cash=round(s["paid_out"] - cost, 2)))
    return pd.DataFrame(rows)


def monte_carlo(R, risk, max_dd=100.0, payout_at=50.0, trailing=False, n_paths=20000, horizon=400, block=10, seed=7):
    rng = np.random.default_rng(seed)
    R = np.asarray(R)
    nb = int(np.ceil(horizon / block))
    starts = rng.integers(0, max(1, len(R) - block), size=(n_paths, nb))
    seq = np.concatenate([R[s:s + block] for s in starts.ravel()]).reshape(n_paths, -1)[:, :horizon] if len(R) > block else rng.choice(R, (n_paths, horizon))
    pnl = np.cumsum(seq * risk, axis=1)
    if trailing:
        peak = np.maximum.accumulate(np.maximum(pnl, 0), axis=1)
        floor = np.minimum(peak - max_dd, 0.0)  # trailing, locked at the starting balance
    else:
        floor = np.full_like(pnl, -max_dd)
    breach = pnl <= floor
    hit = pnl >= payout_at
    first_b = np.where(breach.any(1), breach.argmax(1), horizon + 1)
    first_h = np.where(hit.any(1), hit.argmax(1), horizon + 1)
    p_pay = (first_h < first_b).mean()
    p_breach = (first_b < first_h).mean()
    return dict(risk=risk, p_payout_first=round(p_pay, 3), p_breach_first=round(p_breach, 3),
                p_neither=round(1 - p_pay - p_breach, 3),
                med_trades_to_payout=float(np.median(first_h[first_h < first_b])) if p_pay > 0 else np.nan)
