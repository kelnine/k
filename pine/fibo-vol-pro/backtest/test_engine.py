"""Logic validation for the confirmed-mode engine (run: python -m pytest -q test_engine.py)."""
import numpy as np, pandas as pd
import engine as E
import common as C

CLEAN = dict(length=10, confBars=2, feeMaker=0.0, feeTaker=0.0, slipTicks=0, funding=0.0, maxFeePct=100, dailyLoss=0, maxTrades=0,
             ddCap=0, payoutOn=False, expiry=50, exitMode=1, entryMode=1, be=False, atrLen=3, rvolLen=3)


def make(rows):
    idx = pd.date_range("2025-01-06 14:00", periods=len(rows), freq="5min", tz="UTC")
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=idx, dtype=float)
    df["volume"] = 1.0; df["taker_buy_volume"] = 0.5; df["ltf_buy"] = np.nan
    df["ohlc_buy"] = 0.5; df["bar_buy"] = 0.5
    return df


def impulse_then(tail):
    """Bars 0-10: impulse from 100 to 200 (swing low 100 at bar 1, high 200 at bar 10),
    bars 11-12 hold below the high (confirmation at bar 12 with confBars=2), then `tail`."""
    rows = [(105, 106, 104, 105), (101, 102, 100, 101)]
    px = 101
    for i in range(2, 10):
        nx = px + 11
        rows.append((px, nx + 1, px - 1, nx)); px = nx
    rows.append((px, 200, px - 1, 198))           # bar 10: swing high 200
    rows.append((198, 199, 190, 192))             # bar 11
    rows.append((192, 195, 185, 186))             # bar 12: confirms the high
    return make(rows + tail)


def run(df, **kw):
    p = E.P(**{**CLEAN, **kw})
    f = E.prepare(df, p, 0.01)
    return E.run(f, p)


# Levels for H=200, L=100: stop 100, E1 120, E2 125, TP1 150, TP2 160, TP3 170
def test_no_fill_before_confirmation():
    # bar 12 already trades through E1 -> setup must be stale (never backdated)
    df = impulse_then([(150, 151, 140, 145)] * 3)
    df.iloc[12] = [192, 195, 115, 186, 1, 0.5, np.nan, 0.5, 0.5]
    tr, s = run(df)
    assert len(tr) == 0 and s["stale"] >= 1


def test_fill_then_tp1():
    tail = [(180, 182, 150, 152), (152, 153, 119, 125), (125, 151, 124, 150), (150, 150, 149, 149)]
    tr, s = run(impulse_then(tail))
    assert len(tr) == 1
    t = tr.iloc[0]
    assert t.fill_bar == 14 and t.conf_bar == 12 and t.fill_bar > t.conf_bar
    assert abs(t.R - 1.5) < 1e-6           # (150-120)/(120-100)


def test_ambiguous_bar_is_a_loss():
    # bar 15 touches both TP1 (150) and the stop (100) -> conservative rule books the stop
    tail = [(180, 182, 150, 152), (152, 153, 119, 125), (125, 155, 99, 120), (120, 121, 119, 120)]
    tr, _ = run(impulse_then(tail))
    assert len(tr) == 1 and abs(tr.iloc[0].R + 1.0) < 1e-6
    tr2, _ = run(impulse_then(tail), ambig=1)   # open-proximity: open 125 is closer to the low -> still a loss
    assert abs(tr2.iloc[0].R + 1.0) < 1e-6


def test_fill_bar_target_needs_close_beyond():
    # fill bar spikes to 155 but closes at 140: TP1 must NOT be booked on the fill bar
    tail = [(180, 182, 150, 152), (152, 155, 119, 140), (140, 141, 99, 100)]
    tr, _ = run(impulse_then(tail))
    assert abs(tr.iloc[0].R + 1.0) < 1e-6
    # fill bar closes above TP1 -> TP1 is certain (fill happened before the close)
    tail = [(180, 182, 150, 152), (152, 156, 119, 151), (151, 152, 150, 151)]
    tr, _ = run(impulse_then(tail))
    assert abs(tr.iloc[0].R - 1.5) < 1e-6 and tr.iloc[0].exit_bar == 14


def test_breakeven_after_tp1():
    # partial: 50% at TP1, then BE stop hit -> net = 0.5 * 1.5R
    tail = [(180, 182, 150, 152), (152, 153, 119, 125), (125, 151, 124, 150), (150, 150, 110, 112)]
    tr, _ = run(impulse_then(tail), exitMode=4, p1=50, p2=30, p3=20, be=True, beFees=False)
    assert abs(tr.iloc[0].R - 0.75) < 1e-6


def test_expiry_and_extreme_invalidation():
    tail = [(186, 199, 180, 190)] * 60
    _, s = run(impulse_then(tail), expiry=5)
    assert s["invalid"] >= 1
    tail = [(186, 205, 180, 190)]
    _, s = run(impulse_then(tail))
    assert s["invalid"] >= 1


def test_both_entries_risk_within_budget():
    tail = [(180, 182, 150, 152), (152, 153, 119, 125), (125, 126, 99, 100)]
    tr, _ = run(impulse_then(tail), entryMode=3, e1Weight=50, riskUsd=5.0)
    assert abs(tr.iloc[0].net + 5.0) < 1e-6   # both filled and stopped: exactly the $5 budget


def test_real_data_invariants():
    df = C.bars("ETHUSDT", 15)
    p = E.P(dailyLoss=0, maxTrades=0, ddCap=0, payoutOn=False, entryMode=3)
    tr, _ = E.run(E.prepare(df, p, C.TICK["ETHUSDT"]), p)
    assert len(tr) > 50
    assert (tr.fill_bar > tr.conf_bar).all()                       # never backdated
    assert tr.R.min() > -1.3                                       # loss bounded (gaps/funding only beyond -1R)
    assert (tr.risk <= 5.0 + 1e-6).all()                           # combined risk within the $5 budget
