# Fibo+Vol Pro [K]: research and backtest report

*Generated 2026-12-02. Every number here comes from the scripts in `backtest/`, run on real exchange data.
The raw outputs are in `backtest/results/`. Nothing was fabricated, and nothing was run inside TradingView (see §1).*

## 0. Bottom line

1. **Your original settings (90-bar lookback, Entry 1, partial exits) have no edge.** On 5m they lose
   −0.09R per trade after realistic costs and are only +0.02R even with zero fees. In the Monte Carlo at $5 risk, a
   $100 drawdown account is more likely to breach (66%) than to reach a $50 payout (33%).
2. **A variant that keeps your Fibonacci ratios has a small, positive edge that survived walk-forward testing.**
   It uses a longer lookback (200), a slower confirmation (10 bars), both entries, a full exit at TP2, and a trend filter.
   Walk-forward out-of-sample results:
   **+0.055R to +0.093R per trade on 5m** (639–774 trades) and **+0.074R to +0.086R on 15m**
   (343–552 trades), over 16 months and 10 symbols.
3. **The edge is thin and fee-sensitive.** The same signals make about +0.14R per trade before costs. Charging the taker
   fee on every fill removes about 0.05R per trade.
4. **The most survivable setup for a $100 drawdown** is 5m or 15m, the settings in §9, static drawdown, **$5 risk or less**,
   traded on a basket of liquid perpetuals on the same account. At $5, the simulated chance of breaching before the first $50 payout
   is about **3–11% (static) / 6–16% (trailing)**. It roughly doubles at $10 and is about 25–33% at $20.
5. **Payouts would be small.** Roughly 30 trades a month across 10 symbols at +0.07–0.12R and $5 risk is
   about **$10–18 of profit a month before the split**, so recovering the $95 fee takes months. This is not
   a high-income system at this account size.
6. **The one-minute chart lost in every configuration tested.** Don't use it for this system.

## 1. Method

* **Data.** Binance USDT-M perpetual 1-minute klines from `data.binance.vision`, including exchange-reported
  taker-buy volume.
  * BTC, ETH, SOL, ZEC, XRP, DOGE, SUI and LINK: 2024-11-01 to 2026-10-31 (24 months).
  * HYPE: 2025-06 to 2026-10 (its listing).
  * ANT: 2022-06 to 2024-04 (delisted afterwards).

  The candles were resampled to 5m, 15m, 30m, 1h and 4h, aligned to UTC like TradingView crypto charts.
  Vest prices can differ slightly from Binance's.
* **Engine.** `backtest/engine.py` is a line-by-line replica of the Pine confirmed-mode logic, using closed bars only, with no
  backdating, the conservative stop-first rule on ambiguous bars, and the fill-bar rule. `backtest/test_engine.py` has 8 logic
  tests, all passing. **I could not run the TradingView Strategy Tester from this environment.** The Pine
  scripts were compiled on TradingView's compiler (0 errors, 0 warnings) but not executed there.
* **Costs.** By default, maker 0.02% on limit entries and targets, taker 0.05% plus 2 ticks of slippage on stops, and 0.01% funding per 8h
  charged as a cost. These are typical perp fee tiers, **not verified Vest fees**.
* **R.** Net dollar P/L ÷ planned dollar risk, fees included, so −1R is a full stop-out.
* **Overfitting control.**
  * Each symbol's history is split into 6 equal calendar windows.
  * "IS" means windows 1–4 and "OOS" means windows 5–6.
  * **Walk-forward:** for each window k from 3 to 6, the configuration is chosen using only windows k−2 and k−1,
    pooled over symbols, then measured on window k.

  The filter exploration in §4 looked at OOS numbers, so its "best filter" lists are biased.
  **The walk-forward numbers in §5 are the honest estimate.**

## 2. Core Fibonacci system (no filters)

Original settings (Entry 1, held-extreme confirmation of 5 bars), pooled over 10 symbols, 24 months, maker/taker costs:

| TF | Trades | Win rate | Exp. R (TP1 exit) | Exp. R (partial + BE) |
|---|---|---|---|---|
| 1m | 20,696 | 39.9% | −0.158 | −0.167 |
| 5m | 8,236 | 40.8% | −0.096 | −0.093 |
| 15m | 2,749 | 39.3% | −0.094 | −0.093 |
| 30m | 1,370 | 41.1% | −0.034 | −0.029 |
| 1h | 657 | 38.1% | −0.092 | −0.091 |
| 4h | 155 | 40.0% | −0.033 | −0.063 |

At a 1.5R first target, break-even needs a 40% win rate *before costs*. The original sits right on that line.

**Lookback comparison** (both entries, full exit at TP2, Exp. R per trade, IS → OOS):

| TF | 30 | 50 | 60 | **90** | 120 | 150 | 200 | 250 | 300 |
|---|---|---|---|---|---|---|---|---|---|
| 5m IS | −0.051 | −0.033 | −0.028 | −0.007 | 0.005 | −0.004 | **0.033** | 0.010 | 0.047 |
| 5m OOS | −0.029 | −0.058 | −0.042 | −0.021 | 0.007 | 0.017 | **0.064** | 0.025 | 0.101 |
| 15m IS | −0.022 | 0.007 | 0.012 | 0.016 | 0.027 | 0.045 | **0.093** | 0.134 | 0.065 |
| 15m OOS | 0.028 | 0.043 | 0.032 | −0.009 | 0.026 | 0.016 | **0.012** | −0.064 | 0.017 |

On 5m, longer lookbacks are better in both halves. On 15m the ranking is not stable. 200 was picked most often in walk-forward (11 of 16
choices). Values above 200 have few trades and are noisy.

* **Swing confirmation.** *Held extreme* beat the *ATR zigzag* on every timeframe, pooled. For example, all variants on 5m averaged
  −0.071R vs −0.101R, and on 15m −0.037R vs −0.071R.
* **Entries.** "Both entries" was chosen in **16 of 16** walk-forward picks. Splitting risk between 0.75 and 0.80 smooths the results.
* **Exits.** Full exit at TP2 was chosen in 9 of 16 picks, TP3 in 5 and TP1 in 2. Partial exits plus break-even did not beat a single full exit.

## 3. Costs versus signal (`results/A2_cost_decomposition.txt`)

| 5m | Gross (no costs) | Maker/taker (default) | All taker 0.05% |
|---|---|---|---|
| Original 90 / E1 / partial | +0.022R | −0.093R | −0.134R |
| 200 / both / TP2 | +0.141R | +0.043R | −0.000R |

Costs consume most of the gross edge. Using limit orders (maker) for entries and targets is essential.
**Enter your actual Vest fee schedule in the inputs.**

## 4. Optional confirmations (`results/B_*.txt`)

Each filter was tested on its own, then in pairs and triples. All are off by default.

**Base: 200 / both / TP2, 5m (none: IS +0.033R, OOS +0.064R)**

| Filter | IS exp R | OOS exp R | OOS symbols positive | Verdict |
|---|---|---|---|---|
| **BOS-only structure** | **+0.077** | **+0.095** | 8/10 | helps |
| **BOS + daily HTF trend** | **+0.116** | **+0.115** | 7/10 | helps most (fewer trades) |
| BOS + daily HTF + impulse volume ≥10% | +0.145 | +0.113 | 8/10 | small sample (312/196 trades) |
| Daily HTF trend alone | +0.041 | +0.076 | 6/10 | mild |
| ATR % filter | +0.035 | +0.069 | 8/10 | neutral |
| Volume confirmation (impulse delta ≥10%) | +0.028 | +0.085 | 8/10 | mixed |
| New York or London session only | +0.030 / +0.007 | +0.088 / +0.107 | 6–8/10 | mixed |
| Liquidity sweep | +0.031 | +0.053 | 8/10 | neutral to slightly negative |
| FVG in impulse | identical to none | | | no effect (every 200-bar impulse already has an FVG) |
| Supply/demand overlap | +0.006 | +0.031 | 6/10 | hurts |
| Breakout and retest | −0.013 | +0.012 | 6/10 | hurts |
| CHoCH-only structure | −0.025 | +0.009 | 6/10 | hurts |
| RSI 30–70 band | −0.025 | +0.048 | 6/10 | hurts |
| EMA 200 / 200 ribbon | −0.041 / −0.073 | +0.008 / +0.057 | 5–6/10 | hurts (cuts too many trades) |
| EMA 9/20 | −0.157 | +0.001 | 5/10 | hurts |

**15m:** the 4h HTF trend helped (IS +0.140, OOS +0.076). The daily HTF and volume filters showed good OOS on very
small samples. BOS-only did not carry over to 15m (OOS −0.087).

**Original base (90 / E1 / partial):** no filter made it positive in both halves on 5m or 15m.

## 5. Walk-forward validation (`results/D_walk_forward.txt`)

Candidates: lookback {90, 150, 200, 250} × confirmation bars {3, 5, 10} × entries {E1, both} × exits {TP1, TP2, TP3, partial+BE}
× filter {none, BOS, HTF 1D, HTF 4H, volume, BOS+HTF 1D}, which is 576 configurations per symbol and timeframe.

| TF | Selection score | OOS trades | OOS exp R |
|---|---|---|---|
| 5m | best exp R | 639 | **+0.055** |
| 5m | best t-statistic | 774 | **+0.093** |
| 15m | best exp R | 343 | **+0.086** |
| 15m | best t-statistic | 552 | **+0.074** |

Two or three of the four test windows were positive on 5m (depending on the selection score), and three of four on 15m. Settings chosen most often:
lookback 200, **10 confirmation bars**, both entries, TP2, and a filter of **BOS + HTF 1D** (5m) or **HTF 4H** (15m).
The earlier core-only walk-forward (no filters, 5 confirmation bars) gave 1m −0.065R, 5m +0.025R, 15m +0.052R,
30m +0.052R, 1h +0.028R and 4h +0.055R.

## 6. Robustness (`results/E_robustness_prop_montecarlo.txt`)

Exp. R per trade over 24 months and 10 symbols:

| Configuration | Trades | Default costs | Open-proximity intrabar rule | All taker | Taker + 6-tick slippage |
|---|---|---|---|---|---|
| Original 90/E1/partial, 5m | 8,071 | −0.093 | −0.092 | −0.134 | −0.155 |
| 200/both/TP2, 5m | 2,991 | +0.043 | +0.044 | −0.000 | −0.019 |
| + BOS, 5m | 1,661 | +0.083 | +0.084 | +0.036 | +0.018 |
| + BOS + HTF 1D, 5m | 889 | +0.116 | +0.116 | +0.067 | +0.050 |
| **WF pick 5m** (200/conf 10/both/TP2/BOS+HTF 1D) | 725 | +0.155 | +0.155 | +0.103 | +0.084 |
| **WF pick 15m** (200/conf 10/both/TP2/HTF 4H) | 593 | +0.149 | +0.149 | +0.121 | +0.108 |

The two "WF pick" rows use settings chosen with knowledge of the whole period, so they are optimistic. §5 is the unbiased estimate.
The intrabar rule hardly matters, because ambiguous bars are rare with stops this wide.

Per symbol, the WF pick 5m was positive on **10/10** symbols (+0.04 to +0.29R), and the WF pick 15m on 9/10 (SOL −0.08R).

## 7. Prop-firm survival ($100 drawdown)

**Monte Carlo.** Block bootstrap of the time-ordered R stream from the last 4/6 of the data, all symbols on one account,
measuring the chance of reaching +$50 (first payout) before losing $100:

| Configuration (stream exp R) | Risk | Payout first, static | Breach first, static | Payout first, trailing | Breach first, trailing | Median trades to payout |
|---|---|---|---|---|---|---|
| Original 90/E1 (−0.087) | $5 | 33% | **66%** | 31% | **69%** | 54 |
| 200/both/TP2/BOS (+0.071, close to the walk-forward level) | $2.50 | 80% | 1% | 80% | 3% | 141 |
| | **$5** | **88%** | **11%** | **84%** | **16%** | 59 |
| | $10 | 79% | 21% | 74% | 27% | 19 |
| | $15 | 74% | 26% | 69% | 31% | 9 |
| | $20 | 71% | 29% | 67% | 33% | 5 |
| WF pick 5m (+0.122, optimistic) | $2.50 | 94% | 0.1% | 94% | 0.4% | 118 |
| | **$5** | **96%** | **3%** | **94%** | **6%** | 50 |
| | $10 | 87% | 13% | 82% | 18% | 18 |
| | $20 | 76% | 24% | 70% | 30% | 5 |
| WF pick 15m (+0.148, optimistic) | $5 | 97% | 3% | 94% | 6% | 45 |
| | $10 | 88% | 13% | 83% | 17% | 16 |

At $2.50, about 4–19% of paths reach neither a payout nor a breach within 400 trades. Small risk is safe but slow.

**Chronological per-symbol simulation** (`final_eval.py`, $25 daily loss limit, 3 trades a day, payout at +$50, new account bought after a breach).
Each symbol traded its own account, so trade counts per account are low. Over 24 months, summed over 10 symbols:

* WF pick 5m, static: $5 had 0 breaches, 4 payouts, $195 paid; $10 had 1 breach, 14 payouts, $726 paid; $20 had 16 breaches, 47 payouts, $2,644 paid.
  Net of account costs ($95 × accounts bought) that is −$755 / −$319 / +$174. One symbol per account trades too
  rarely to cover the fee. **Trade a basket on one account.**
* Original 90/E1, static at $5: **44 breaches**, 12 payouts, net −$4,516.
* Trailing drawdown always made things worse than static at the same risk.
* The "never risk more than 25% of the remaining allowance" cap avoided breaches by shrinking size toward zero. In
  practice the account then stalls near the floor, so do not treat it as a guarantee.

## 8. Volume delta: estimate vs real aggressor data (`results/C_delta_vs_real_taker.txt`)

Per bar, compared with Binance's exchange-reported taker-buy volume:

| Method | TF | Correlation | Sign agreement | Magnitude vs real |
|---|---|---|---|---|
| **1-minute intrabar classification (used)** | 5m / 15m / 1h | 0.75 / 0.76 / 0.76 | 74% / 75% / 76% | 2.4–2.5× |
| Chart-bar direction (fallback, original idea) | 1m / 5m / 1h | 0.71 / 0.69 / 0.64 | 73% / 74% / 75% | 3.4× / 5.5× / 13.6× |
| OHLC range split (rejected) | 5m | 0.52 | 67% | 2.9× |

The volume-confirmation filter is useful only as a weak tie-breaker. Do not read the dashboard's buy/sell % as real order flow.

## 9. Recommended settings for a $100-drawdown account

These are not the script defaults; the defaults keep your original concept.

| Input | 5m | 15m alternative |
|---|---|---|
| Swing lookback | **200** | **200** |
| Swing confirmation | Held extreme, **10** bars | Held extreme, **10** bars |
| Entries | **Both entries**, 50% on Entry 1 | Both entries, 50% |
| Exit plan | **Full exit at TP2** | Full exit at TP2 |
| Market structure | **BOS only** | Off |
| Higher-timeframe trend | **On, 1D**, EMA 50 | **On, 240**, EMA 50 |
| Other confirmations | Off | Off |
| Sessions | 24/7 | 24/7 |
| Risk | **Fixed $5** (≤ $5 until there is profit buffer) | Fixed $5 |
| Drawdown model | Static if Vest allows it (trailing is worse in every test) | |
| Daily loss / trades per day | $25 / 3 | $25 / 3 |
| Fees | **Your real Vest maker/taker fees** | |

Use limit orders for entries and targets. Avoid 1-minute charts. Spread trades across several liquid perpetuals on the
same account, because a single symbol produces only about 3 trades a month with these filters.

**How to confirm this in TradingView before risking money:**

1. Open the strategy on `BINANCE:BTCUSDT.P` (and others) at 5m and enter the settings above.
2. In Properties, set Commission to your taker fee for a conservative report and keep the bar magnifier on.
3. Use *Trade from/until* to test only the last 6 months first.
4. Compare the Strategy Tester's trades with the indicator's performance table. Differences come from TradingView's own
   intrabar fill model and from Vest/Binance price differences.
5. Paper-trade it (for example in AutoKel through the JSON alerts) for at least 50–100 trades before going live.

## 10. Limitations

* This is a historical simulation of 24 months (HYPE 17, ANT 23), mostly one market regime per symbol. Past results do not guarantee
  future results, and the measured edge (+0.05 to +0.09R out of sample) is close to statistical noise per window.
* The Python engine replicates the Pine logic but was not run side by side with TradingView's Strategy Tester.
* The fees, funding (a constant cost), prices (Binance, not Vest) and prop rules (payout at +$50, re-purchase at $95,
  daily reset at midnight New York) are assumptions. Change them to match your actual account terms.
* The Monte Carlo pools symbols that are correlated (crypto moves together), so real drawdowns can cluster more than the
  bootstrap shows.
