# Fibo+Vol Pro [K]

Pine Script v6 upgrade of the original **Custom Fibo + Volume Buy/Sell** indicator.

| File | What it is |
|---|---|
| `FiboVolPro_K_Indicator.pine` | The indicator: paste into the TradingView Pine Editor and add it to the chart |
| `FiboVolPro_K_Strategy.pine` | The strategy (Strategy Tester version) |
| `src/fibo_vol_pro.pine.tpl` | The single source both files are generated from |
| `build.py` | `python build.py` regenerates both `.pine` files from the template |
| `backtest/` | Python replica of the confirmed engine, data loader, experiments and tests |
| `BACKTEST_REPORT.md` | Research and backtest results on real exchange data (read this before trading it) |

Both `.pine` files compile on TradingView's Pine v6 compiler with **0 errors and 0 warnings**
(checked through TradingView's own compile service). The indicator and the strategy are built
from one template. Every line of signal, risk and trade logic is identical; only the
`indicator()`/`strategy()` declaration and the order-routing block differ.

---

## 1. Audit of the original script

| # | Finding | Impact |
|---|---|---|
| 1 | Levels come from a rolling `ta.highest`/`ta.lowest` window and are redrawn only on the last bar. | Repaints. Levels move every bar, swings drop out of the window, and history shows nothing, so past setups cannot be judged. |
| 2 | Direction (`hiBar > loBar`) flips the moment a newer extreme prints. If the high and low are on the same bar, it silently treats the swing as down. | The same chart can show a long setup, then a short one, then a long one again. |
| 3 | `alertcondition(ta.cross(close, level))` uses levels that move every bar. | Alerts fire when a *level* moves through price, not only when price moves, and they repeat. They can also fire on unconfirmed bars. |
| 4 | Volume: the whole bar volume goes to buyers if the candle is green, to sellers if red; dojis get 0 for both. | Delta equals ±volume. Measured against Binance's real aggressor data, this overstates delta 3–14x (see report §4). |
| 5 | `Description` and `Last Tp` inputs do nothing. | Removed (no placeholders in the new version). |
| 6 | Ratios are not validated (for example TP below entry). | The new version rejects setups whose level order is inconsistent. |
| 7 | No trade lifecycle, risk sizing, statistics or strategy. | Added. |

Your default levels were checked. For a long, the price at ratio *r* is `High − r × (High − Low)`, so the stop
(1.0) sits on the swing origin.

| Entry | Risk | TP1 (0.5) | TP2 (0.4) | TP3 (0.3) |
|---|---|---|---|---|
| Entry 1 (0.80) | 0.20 × range | **1.5R** | **2.0R** | **2.5R** |
| Entry 2 (0.75) | 0.25 × range | 1.0R | 1.4R | 1.8R |

These are before fees. The dashboard shows the R:R and dollar results after fees.

---

## 2. Modes

**Dynamic (original, repaints).** This is the original rolling Fibonacci, kept for chart reading. Levels move,
and no trades, statistics or JSON alerts are produced.

**Confirmed.** Every decision is made on closed bars only:

1. A swing extreme is confirmed (see §3). The impulse origin is the opposite extreme within the
   lookback window before it, as in the original.
2. The levels are computed once and **frozen**: Scamer/SL, Entry 1, Entry 2, TP1, TP2 and TP3, plus a setup ID.
3. **No backdating.** If price already reached the entry between the extreme and the confirmation
   bar, the setup is discarded as *stale*.
4. Limit orders are *armed* at the confirmation bar's close and can only fill from the **next** bar.
   Filters (sessions, EMAs, RSI and so on) are evaluated on the last closed bar before the order works.
5. Once a fill happens, entries, stop and targets never move. The only exceptions are the break-even and
   trailing stops you enable, and those only ever tighten.
6. A pending setup ends when it **expires** (N bars), when **the swing extreme is exceeded** before the fill
   (optional), or when a newer confirmed setup **supersedes** it. While a trade is open, new setups
   are ignored (counted as *skipped*). This prevents duplicate signals and stacked exposure.
7. Every setup with a fill is recorded as a trade, winners and losers alike.

## 3. Swing confirmation (researched)

| Method | Rule | Lag |
|---|---|---|
| **Held extreme** (default) | The lookback high is confirmed once *N* closed bars (default 5) fail to exceed it. Pivot-style, and exactly the original's "highest in lookback" made non-repainting. | Fixed *N* bars |
| **ATR zigzag** | The extreme is confirmed once a close is *k*×ATR away from it (default 2.0). | Adaptive |

In the backtest (`BACKTEST_REPORT.md` §2), *held extreme* beat the zigzag on **every** timeframe from 1m to 4h,
pooled over 10 symbols (for example 5m: −0.071R vs −0.101R; 15m: −0.037R vs −0.071R per trade, averaged over all tested
variants). The zigzag's larger confirmation move more often turns setups stale before they can be traded.
The structure pivots (BOS/CHoCH) use a separate pivot length.

## 4. Trade management and execution realism

* **Entries.** Entry 1 only, Entry 2 only, or both. With both, the dollar risk is split (default 50/50),
  and each quantity is sized so that **the two stop-outs together equal the selected dollar risk**,
  fees and slippage included.
* **Exits.** Full exit at TP1, TP2 or TP3, or partial take-profits (default 50/30/20), with an optional
  runner that keeps the unallocated % on a trailing stop.
* **Break-even after TP1** (optional fee-inclusive offset) and an **ATR trailing stop after TP2**. Stop changes
  take effect from the next bar.
* **Unfilled entries are cancelled once TP1 prints.**
* **Ambiguous bars.** If one bar touches both the stop and a target, the default rule books the
  **stop**. An optional *open proximity* rule follows TradingView's broker emulator.
* **Fill bar.** A target on the same bar as the fill only counts if the bar *closed* beyond it, because
  only then is the order of events certain.
* **Costs.** Maker fee on limit entries and targets, taker fee plus N ticks of slippage on stops, and funding
  charged on every bar held (always as a cost, which is conservative).

## 5. Risk and prop-firm model

All values are inputs. Defaults: $2,500 account, $100 maximum drawdown, 95% split, $95 account cost,
and **$5 fixed risk**. Risk can be fixed $, % of balance, or % of the remaining drawdown allowance.
An optional cap stops you from risking more than X% of the remaining allowance.

* **Position size.** `qty = risk ÷ (|entry − stop| + maker × entry + taker × stop + slippage)`. Notional is capped
  by maximum leverage × balance and by a maximum notional. An optional quantity step rounds down.
* **Fee guard.** A setup is skipped when round-trip fees would exceed X% of its risk (default 30%).
* **Daily loss limit** (default $25), **maximum trades per day** (default 3), and a trading-day start hour in New York time.
* **Drawdown model.** *Static* (floor = start − $100) or *Trailing* (floor follows the closed-balance or intrabar-equity
  peak, optionally locked at the starting balance). The two are independent inputs. **Vest's exact rules
  were not verified.** Set them to match your account agreement.
* **Payout simulation.** When the profit reaches the payout minimum (and the minimum number of trading days), the profit × split is
  withdrawn and the balance is reset. After a breach, a new account can be "bought" (cost counted).

## 6. Volume and delta: estimates, not order flow

TradingView does not give Pine the exchange's aggressor (taker) volume for crypto, so every buy/sell figure
here is an **estimate**, and it is labelled that way on the dashboard.

* **Primary:** `request.security_lower_tf()` with 1-minute intrabars (5-minute above the 4h chart). Each
  intrabar is classified by close against open (ties broken by close against the previous close), the same idea as TradingView's
  built-in Volume Delta.
* **Fallback** (1-minute charts, or bars outside the 200k-intrabar limit): the chart bar's own direction.
* `request.footprint()` exists in v6 but was **not used**. TradingView restricts scripts that call it to
  Premium/Ultimate plans, so the script would stop working on lower plans. Its buy/sell split is also
  inferred from intrabar price action, so it is not genuine aggressor data either.
* Measured against Binance's real taker-buy volume (report §4), the 1-minute method has a correlation of
  about 0.75 and gets the sign right about 75% of the time. It overstates magnitude by roughly 2.4x.

The dashboard shows estimated buy and sell volume and percentages, delta, CVD (daily New York reset or none), relative volume
and an imbalance flag. The optional **volume confirmation** requires the impulse leg's summed delta to agree with the trade
direction by at least X% of the leg's volume.

## 7. Optional confirmations

Every confirmation has its own toggle, and all are off by default (pure Fibonacci):
EMA 9/20 alignment · EMA 200 trend · 200 EMA high/close ribbon · higher-timeframe EMA trend (previous closed HTF
bar, no lookahead) · market structure (trend aligned / BOS only / CHoCH only) · liquidity sweep at the swing origin ·
FVG inside the impulse · entry zone overlapping an unmitigated supply/demand zone · impulse volume delta ·
breakout and retest · RSI band · ATR % filter · minimum swing size in ATR · opening-range bias.
Which ones helped, and which did not, is in `BACKTEST_REPORT.md` §3.

## 8. Sessions (America/New_York, DST-aware)

24/7 (default, no filter), Asian (20:00–03:00), London (03:00–08:00), New York (08:00–16:00) and a custom session,
each with its own toggle and editable time. The 9:30 and 18:00 opening ranges have editable durations, can be drawn,
and feed the optional opening-range bias filter. Session statistics use the fill time.

## 9. Dashboards and visuals

There are two compact two-column dashboards, built for TradingView mobile and for sharing the chart with another indicator.

* **Trading dashboard** (top right by default): mode (Confirmed/Dynamic), market direction (Bullish/Bearish/Neutral,
  where structure and EMA 200 must agree), setup direction (Long/Short), status (Pending in orange, Active, Completed, Waiting),
  buy/sell volume %, delta/CVD, and RVOL/imbalance. Entries, stop and targets are already drawn on the chart, so they are not repeated.
* **Performance dashboard** (bottom right by default, Confirmed mode): trades, wins/losses, win rate, profit factor,
  net P&L and max drawdown.
* Green marks bullish or positive values, red bearish or negative, orange pending, and grey is informational.
* Each dashboard has its own on/off toggle and position (8 positions). Text size (Tiny is the default, for mobile) and
  background transparency are adjustable.
* All other statistics (expectancy, TP hit rates, sessions, long/short, prop breaches, payouts) are still calculated
  and drive the alerts and risk logic. They are just no longer displayed.
* **Clean mode** now only affects chart drawings (the active setup shows Scamer, entries and TP1). Historical setups are hidden by
  default and can be shown. Line colours and label size are inputs.

## 10. Alerts and automation (AutoKel)

Create **one** alert with the condition *"Any alert() function call"* and, if you want, a webhook URL.
Events are sent once per bar close:

`SETUP_NEW`, `LONG_ENTRY`, `SHORT_ENTRY`, `ENTRY1_FILLED`, `ENTRY2_FILLED`, `TP1_HIT`, `TP2_HIT`, `TP3_HIT`,
`STOP_HIT`, `BREAKEVEN_ON`, `TRAIL_ON`, `SETUP_INVALIDATED`

```json
{"event":"SETUP_NEW","tag":"fibovol","symbol":"BINANCE:BTCUSDT.P","tf":"15","dir":"long",
 "setup_id":"1764633600000L","entry1":91234.5,"entry2":91420.1,"stop":90490.2,"stop_initial":90490.2,
 "tp1":92350.4,"tp2":92722.3,"tp3":93094.2,"qty1":0.00537,"qty2":0,"qty_open":0,"risk_usd":5,
 "price":92010.0,"time":1764634500000}
```

The numbers above are illustrative. `setup_id` is stable for the life of a setup, so an automated system can place the
limit orders on `SETUP_NEW`, cancel them on `SETUP_INVALIDATED`, and reconcile with the other events. The
indicator also has static `alertcondition()` entries (new long or short setup, entry, target, stop, invalidation) using
TradingView placeholders.

## 11. Indicator vs strategy

The signals, levels, sizing, filters and lifecycle are identical. The difference is execution:

* The **indicator dashboard** uses the conservative engine above (stop first on ambiguous bars).
* The **strategy** sends real `strategy.entry()` limit orders and `strategy.exit()` brackets, so TradingView's
  broker emulator decides fills. The bar magnifier is on by default, which needs a Premium plan. Without it, the emulator uses its
  OHLC path assumption. If the engine closes a trade that the emulator still holds, the strategy closes it ("sync").
* The strategy's **Properties > Commission/Slippage** apply one commission rate to every fill. Set them to match the
  inputs (a blended or taker rate). The defaults are 0.05% and 2 ticks.
* `margin_long/short = 1` lets the script's own leverage cap do the limiting.

## 12. Limitations (read these)

* **No profitability claim.** See `BACKTEST_REPORT.md`. With the original defaults the system did **not** show an edge
  after realistic costs on the tested data. A variant (lookback 200, 10 confirmation bars, both entries, TP2, trend filter)
  showed a small positive walk-forward edge (about +0.05 to +0.09R per trade) that depends heavily on fees.
  The recommended settings are in report §9.
* The Python replica mirrors the Pine logic and is covered by tests, but it has not been run side by side with
  TradingView. Small differences in warm-up and tie-breaking are possible. The TradingView strategy's emulator also handles
  ambiguous bars differently.
* All volume and delta figures are estimates (§6).
* Funding is modelled as a constant cost per 8h, not the real funding history.
* Vest-specific rules (drawdown type, payout schedule, fees, minimum trading days, quantity steps) are inputs and were not verified.
* Intrabar data is limited by your TradingView plan. Older bars fall back to bar-direction delta.

## 13. Reproducing the backtest

```sh
cd backtest
pip install pandas numpy numba pyarrow pytest
python fetch_data.py DATA_DIR BTCUSDT:2024-11:2026-10 ETHUSDT:2024-11:2026-10   # public Binance archive
# set DATA in common.py to DATA_DIR, then:
python -m pytest -q test_engine.py          # logic tests
python grid_core.py out/A.parquet && python analyze_core.py out/A.parquet
python grid_filters.py out/B.parquet '{"length":200,"entryMode":3,"exitMode":2,"dailyLoss":0,"maxTrades":0,"ddCap":0,"payoutOn":false}' 5 15
python grid_wf.py out/D.parquet 5 15 && python analyze_wf.py out/D.parquet
python final_eval.py out/final
```
