# Pure Price Action [K]

A Pine Script v6 overlay indicator for TradingView that reads the chart bar by
bar, inspired by Al Brooks' price action method. It reimplements the public
concepts from Brooks' books. It does not copy anyone's proprietary indicator.

**Files:**
- [`pure_price_action_k.pine`](pure_price_action_k.pine): the full price action indicator.
- [`key_levels_k.pine`](key_levels_k.pine): **Pure Price Action [K] · Key Levels**, a
  standalone levels-only version (see [Key Levels version](#key-levels-version)).

## Install

1. Open TradingView, then **Pine Editor** at the bottom of the chart.
2. Paste the whole file into a new indicator and click **Add to chart**.
3. Open the settings (gear icon). The groups are numbered 1–10 in the order you
   are likely to change them.

It is tuned for 1-, 5- and 15-minute charts and works on any symbol and
timeframe. Sessions, opening ranges and time-of-day opens only apply to
intraday charts.

## Display modes

| Mode | What you see |
|---|---|
| **Clean** (default) | Key levels, session shading, signals that meet the minimum score, Entry/SL/TP of the latest signal, dashboard |
| **Standard** | + HH/HL/LH/LL/DT/DB swing labels, swing breakouts (BO), liquidity sweeps (✕), H1/H2/L1/L2 counts, Always In flips (AIL/AIS), wedge pushes, trading-range zone, measured moves, 20 EMA |
| **Advanced** | + H3/H4/L3/L4, inside/outside bars (i, ii, ioi, o, oo), strong trend bars (•), follow-through (FT), micro double tops/bottoms (mDT/mDB), climaxes (BC/SC/exh), signal-bar marks (▴/▾), and lower-score signals shown faded |

The mode is a ceiling. Every feature also has its own toggle, so you can switch
things off inside any mode. All calculations run in every mode, so the
dashboard, the score and alerts never depend on what is drawn.

## How a signal is produced

Brooks trades with **stop entries**. The indicator does the same:

1. When a bar closes, it is tested as a **signal bar** for every setup. The test
   covers the setup's structure, the market context and the bar's quality.
2. If it qualifies, the dashboard shows the pending order, for example
   `▲ H2 · buy stop 67,802.50 · 4/5`.
3. The next bar is the **entry bar** if it trades 1 tick beyond the signal bar.
   The signal label prints on that bar when it closes. The stop goes 1 tick
   beyond the other end of the signal bar. TP1 and TP2 are R multiples, or a
   measured move if you choose that.
4. If the next bar doesn't trigger, the order is gone. That bar may itself
   become the new signal bar, as Brooks describes.

Setups, in priority order: **MTR → FBO → Wedge → BOPB → H1/L1 → H2/L2 → H3-H4/L3-L4.**

### Score (0–5)

| Point | Long (short is mirrored) |
|---|---|
| Context | With-trend setups: Always In Long. Reversals: their structural precondition is met (MTR, FBO, or a wedge that is not inside a tight bear channel) |
| Signal bar | Quality ≥ 2/3: bull body, close in the top 40%, small upper tail |
| Location | At or near support (swing low, PDL, PWL, session low, OR low, range low), the EMA for with-trend setups, or the bottom third of a trading range |
| Second entry | H2 or later, or an MTR (the test is the second attempt by definition) |
| HTF / slope | HTF bias agrees (when enabled); otherwise the chart EMA is rising |

Signals below **Minimum signal score** (default 3) are hidden, or shown faded in
Advanced mode, and never alert. Same-side signals are at least *N* bars apart
(default 3). Each wedge and each MTR can fire only once.

## Objective rules vs discretionary concepts

Brooks says most of his method is context reading that a trader learns, not a
checklist. The table shows exactly what the code does. **Objective** means the
definition is mechanical and the code matches it. **Approximation** means the
concept needs judgment and the code uses a rule that captures the common case
but will disagree with a discretionary reader on some charts.

| Concept | Type | Rule used |
|---|---|---|
| Inside / outside bar, ii, ioi, oo | Objective | `H ≤ H[1] and L ≥ L[1]` / `H > H[1] and L < L[1]` and sequences of them |
| Signal bar / entry bar | Objective | Entry bar = next bar trading 1 tick past the signal bar; stop 1 tick past its other end |
| Signal-bar quality | Approximation | Score 0–3 from body direction, close location, tails, overlap with the prior bar and size vs the average bar |
| H1–H4 / L1–L4 | Objective core, approximate reset | H(n) = n-th bar in a pullback whose high exceeds the prior bar's high. Leg 1 starts on any lower high; later legs need a lower high **and** a lower low. Resets on a new high of the move or on a break of the last swing low |
| First / second entry | Objective given the count | H1/L1 = first entry, H2/L2 = second. Reversal setups count as second entries from the second attempt on |
| Two-legged pullback | Objective given the count | H2 / L2 |
| Strong trend bar | Approximation | Body ≥ 55% of range, close in the outer 30%, range ≥ 0.8 × the 20-bar average |
| Follow-through | Objective given the above | The bar after a strong trend bar has a same-direction body and closes at or beyond it |
| Always In Long / Short | Approximation | Flips on a spike (two strong trend bars, or one with follow-through) that closes beyond the last 5 bars on the right side of the EMA, or on a strong swing-point breakout. Unchanged otherwise |
| Swing highs/lows, HH/HL/LH/LL, DT/DB | Objective (fractal) | Pivot with *left/right* bars. Equal within 0.2 × average bar = DT/DB. Confirmed *right* bars late |
| Breakout | Objective | First close beyond the last swing high/low |
| Liquidity sweep | Objective | Wick through a level from the other side, close back on the original side |
| Failed breakout / trap (FBO) | Objective core | Traded through a level within the last 3 bars after closing on the other side, now closes back. Blocked against a strong opposite trend |
| Breakout pullback (BOPB) | Approximation | Strong-bodied close through a level, a move of ≥ 0.5 average bar away, then a return to within 0.35 average bar while holding the level |
| Micro double top/bottom | Objective | Consecutive bars with highs (lows) within the tolerance at a 10-bar extreme |
| Wedge (3 pushes) | Approximation | Three successively lower (higher) minor swings within 60 bars, at least 2 average bars deep, signal bar at the 3rd push. Channel geometry and momentum loss are **not** checked |
| Major trend reversal | Approximation | (1) A close above the last lower high while the structure is bearish (the trend-line break). (2) A pullback that retraces ≥ 60% of that leg, making a higher or lower low (the test). (3) A reversal signal bar within 60 bars. Real trend lines are not drawn |
| Tight vs broad channel | Approximation | Efficiency ratio over 20 bars ≥ 0.45 with ≥ 60% of bars not touching the EMA = tight. A trending move that is neither tight nor a range = broad |
| Trading range / tight trading range | Approximation | Efficiency < 0.20 and a flat EMA. Tight trading range adds ≥ 55% bar overlap and a height ≤ 5 average bars |
| Climax / exhaustion | Approximation | An oversized strong trend bar (≥ 2.2× average) ≥ 1.5 average bars from the EMA, or 3 strong trend bars ≥ 2.5 away. Exhaustion = a strong opposite bar that closes past the climax bar's midpoint within 3 bars |
| Measured move | Objective given the swings | Leg 1 = leg 2 from the last higher low / lower high, or range height added to a range breakout |
| Key levels, sessions, opening ranges | Objective | Clock and calendar rules in America/New_York, with daylight saving handled by TradingView's timezone engine |

What the indicator **cannot** judge the way a trader does: whether a trend
line is the "right" one, whether a channel is drawn well, how strong a reversal
looks relative to everything on the screen, magnets that are not in the level
list, news, and the trader's equation for a specific trade. Use the labels as a
structured second opinion, not as orders.

## Non-repainting and no lookahead

- Signals, counts, annotations and alerts are created only on bar close
  (`barstate.isconfirmed`). The forming bar is never used as a signal bar.
- Swing labels are confirmed `right` bars after the swing and are then placed
  back on the swing bar. This is the only back-dated drawing. Nothing acts on a
  swing before it is confirmed.
- Daily, weekly and HTF data use the **previous** closed bar with
  `lookahead_on` (`high[1]`, `close[1]`), the standard non-repainting form.
- Key levels and the dashboard refresh on the last bar, so they always show
  current values. Their inputs are confirmed data. The dashboard says
  `(bar not closed)` when the forming bar has already triggered a pending order.

## Alerts

- Individual conditions: buy/sell signal, Always In Long/Short, bull/bear
  breakout, sweep of a high/low, buy/sell climax.
- Detailed messages with entry, SL, TP1, TP2 and score: create **one** alert
  with **Any alert() function call** and choose the message types in group 9.

## Notes and limits

- Day/week boundary **Exchange** uses the symbol's own daily and weekly bars:
  18:00 New York for CME futures, 00:00 UTC for crypto, the regular session for
  stocks. The **18:00 / 00:00 New York** options build days from chart bars, so
  load enough history.
- The 09:30, 18:00 and midnight opens are exact when the chart timeframe lines
  up with the time (1m, 5m, 15m, 30m). On a 1h futures chart, 09:30 uses the
  first bar after 09:30.
- The 15-minute opening range needs a chart timeframe of 15m or lower; the
  1-hour opening range needs 1h or lower.
- Default sessions (New York time): Asia 20:00–00:00, London 02:00–05:00,
  NY AM 09:30–12:00, NY PM 13:30–16:00. They are all editable.

## Key Levels version

[`key_levels_k.pine`](key_levels_k.pine) is a separate, lightweight indicator
that only draws key levels. Use it on its own, or next to the main indicator
with the main indicator's levels switched off (group 5) so nothing is drawn
twice.

What it adds over the levels in the main indicator:

- **Everything on by default:** previous day and week high/low, daily and
  weekly open, Asia, London and New York high/low, midnight and 09:30 opens,
  15-minute and 1-hour opening ranges, and the nearest unbroken swing
  resistance (R1, R2) and support (S1, S2). The 18:00 open is off by default
  because, with the Exchange boundary on CME futures, it equals the daily open.
- **Price-scale tags** in each level's color, like the tags on the right axis
  of the reference charts. Levels more than 3% from price get no tag so they
  don't squeeze the autoscale; their lines and labels are still drawn.
- **Prices on the labels** by default, at the **Small** size.
- **Taken levels fade.** A level is "taken" once price trades through it after
  it was set, for example today's high above PDH, or price above the Asia high
  after Asia closes. The tooltip marks it `taken ✓`.
- **Swing S/R shows the nearest levels.** It lists the closest unbroken swing
  highs above price and swing lows below price, not just the most recent ones.
  Swing strength defaults to 10 bars per side, so these are larger swings than
  the main indicator's structure swings.
- **Line extent:** from where each level was set (default), or across the whole
  chart.
- **Alerts:** close through any completed key level, and first trade through
  PDH, PDL, PWH or PWL. Create one alert with **Any alert() function call**.
  Two individual alert conditions are also available.
- **Session shading** is available but off by default, because the main
  indicator already shades sessions.

Session times, opening-range windows and the day/week boundary work exactly as
in the main indicator.
