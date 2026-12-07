# OpenMarket indicators (personal builds)

Four indicators written in OpenMarket's **wrun** language (TypeScript syntax, compiled in
the chart editor). They are original builds of public trading ideas (smart-money structure,
absorption, range filters, confluence scalping), not copies of anyone's paid scripts.

| File | Indicator | What it draws |
| --- | --- | --- |
| `smc-structure-suite.ts` | SMC Structure Suite | swing and internal BOS / CHoCH, HH/HL/LH/LL tags, order blocks with buy/sell volume, breaker blocks, FVG and inverse FVG, liquidity sweeps graded A/B/C, EQH / EQL, PDH / PDL, premium / discount zones, killzone shading, an MTF trend dashboard (15m / 1H / 4H / 1D) and 12 alerts |
| `absorption-sweep-scanner.ts` | Absorption & Sweep Scanner | volume / wick absorption scored 0-100, liquidity sweeps, BUY / SELL signals with sweep and trend filters, the latest buyer and seller absorption zone, ENTRY / SL / TP1-3 lines, signal stats, a dashboard and 8 alerts |
| `adaptive-range-filter.ts` | Adaptive Range Filter + ATR | an ATR-adaptive range filter with a 4-layer trail band, an EMA, ADX / Choppiness / cooldown / EMA / higher-timeframe / ATR gates, LONG / SHORT signals, SL and TP lines, pivot levels, a gate dashboard, presets (NQ 1m, NQ 5m, Gold 5m, Crypto 15m) and 6 alerts |
| `xau-confluence-scalper.ts` | XAU Confluence Scalper | A+ / A BUY and SELL from trend pullbacks and OB + FVG retests, graded by a 0-7 confluence score (EMA stack, slow EMA, structure, VWAP, RSI, order flow, sweeps), a session filter, auto SL / TP1-3, liquidity lines, order-flow bubbles, an EMA cloud, VWAP, a dashboard and 9 alerts |

## Try one

1. Open a chart on openmarket.xyz and open the script editor.
2. Make a new indicator and replace everything in it with the whole contents of one `.ts`
   file. The first line must stay `//@lang=wrun-ts`.
3. Press **Run**. The indicator compiles and draws on the chart.
4. Open its settings to change lengths, filters and what is drawn.

### If the editor shows an error

These scripts were written against OpenMarket's published docs, but they could not be
compiled outside the editor, so a first run may stop on a small error. Right-click the
script's tab, choose **Copy for LLM**, and paste that text (code plus errors) back to
Claude to get a fixed version.

## Settings worth knowing

- **Crypto-only data.** "Crypto perps data" (SMC suite) and "Real taker buy/sell volume"
  (Absorption scanner, XAU scalper) are **off** by default so the scripts run on futures,
  gold and forex. Turn them on only on a crypto perpetual chart: the order-block volume,
  sweep grades and delta then use real taker volume, liquidations and open interest.
  Without them, buy/sell volume is estimated from where each candle closed in its range.
- **Presets.** The Range Filter has presets for NQ 1m, NQ 5m, Gold 5m and Crypto 15m in its
  settings. Start from the closest one.
- **Sessions.** The XAU scalper's session filter and the SMC killzones use New York time.
- **No volume.** Some spot gold and forex feeds carry no volume. VWAP and the order-flow
  parts then turn off quietly; the rest still works.
- **Higher-timeframe rows** (SMC dashboard, Range Filter HTF gate) are built from the bars
  loaded on the chart, so they need some history before they fill in.

## Alerts

Every indicator declares alerts (BOS, CHoCH, OB touches, sweeps, signals, TP / SL hits).
OpenMarket only lets you set alerts on a script after it is **published**, so publish it
(privately is fine) and then add alerts from the chart.

## Caveats

- Not financial advice. Signals are rule-based and settle when a bar closes (on the
  forming bar they can still appear and vanish). Swing points are confirmed a few bars
  late, by design. Test them (replay or paper trade) before trusting them with money.
- "ML" or "AI" features in the paid scripts these ideas came from are replaced here with
  transparent rules and presets.
