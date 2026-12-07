# SD-FVG: Supply/Demand + FVG Continuation

One strategy, two platforms:

| File | Platform | How to load |
|---|---|---|
| `pine/sd-fvg-continuation.pine` | TradingView, Pine Script v6 | Pine Editor, paste the file, click **Add to chart** |
| `openmarket/sd-fvg-continuation.wrun.ts` | OpenMarket wrun (TypeScript) | wrun editor, new script, paste the file, click **Run** |

## Logic

1. **Structure.** Swing pivots (`swing_len` bars each side). A close through
   the last swing low or high is a BOS, or a CHoCH when it flips the trend.
2. **Zones.** On a bearish break, the last up-close candle before it becomes a
   supply zone. On a bullish break, the last down-close candle becomes a
   demand zone.
3. **FVGs.** Every 3-candle imbalance at least `fvg_min_atr` × ATR wide is
   boxed. Gaps are removed once filled, and zones once price closes through
   them.
4. **Entry.** In a bearish trend, the strategy shorts when price wicks into a
   supply zone or bearish gap and closes red below its top. Longs are the
   mirror image. A zone is traded once at most.
5. **Exits.** The stop goes beyond the zone plus `stop_buf` × ATR, and the
   target is `rr` × risk. The stop moves to breakeven at +`be_at_r` R, then
   trails behind each new same-direction FVG.

Defaults: 3 contracts, 3R target, breakeven at 1R, at most 3 trades a day, and
no session filter (it covers both RTH and the Globex evening session).
