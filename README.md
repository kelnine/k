# KCharts

A fast, free, open charting platform — a TradingView-style experience built on a
fully custom canvas rendering engine, with no third-party charting library.

![stack](https://img.shields.io/badge/stack-TypeScript%20%C2%B7%20React%20%C2%B7%20Vite-blue)

## Features

- **Custom canvas engine** — candlesticks, volume, multi-pane layout, HiDPI-aware,
  renders only the visible range so it stays smooth with deep history.
- **Trading interactions** — drag to pan, scroll to zoom (anchored at the cursor),
  double-click to reset, crosshair with OHLC legend, infinite history loading as
  you pan back.
- **Indicators** — MA 20/50/200, EMA 21, Bollinger Bands, daily-anchored VWAP
  (overlays) plus RSI and MACD in their own synced panes.
- **Phantom Flow SMC** — a from-scratch Smart Money Concepts overlay: swing
  structure (HH/HL/LH/LL), BOS/CHoCH market-structure breaks, order blocks and
  fair-value-gap zones (auto-extended until mitigated/filled), and equal-high/low
  liquidity pools, with a live trend read-out in the legend.
- **Zone-to-Zone Liquidity Suite [K]** — a clean zone-to-zone trading overlay
  for 1m–1H charts (see [below](#zone-to-zone-liquidity-suite-k)). Shows the
  nearest higher-timeframe BUY zone below and SELL zone above price before price
  gets there, one shared set of structural levels, a fixed-range volume profile
  and at most one frozen trade plan (TP1–TP4 on structure, BONUS at the opposite
  zone). Every module has its own settings (⚙ next to the indicator in the
  Indicators menu). A TradingView **Pine Script v6** port with the same rules is
  in `pine/zone-to-zone-suite.pine`.
- **Drawing tools** — trendlines, horizontal levels, Fibonacci retracements, and
  text notes. Select, drag, re-anchor endpoints, delete with `Del`. Saved per
  symbol in `localStorage`.
- **Multi-chart layouts** — 1 / 2 / 4 chart grids with an active-chart concept;
  symbol search, timeframe, and indicators apply to the focused chart.
- **Watchlist** — live prices with up/down flashes and 24 h change.
- **Real-time streaming** — WebSocket candle updates with automatic reconnect.
- **Pluggable data layer** — everything talks to a small `DataAdapter` interface
  (`src/data/types.ts`). Ships with:
  - `BinanceAdapter` — free, keyless spot market data (REST + WebSocket)
  - `HyperliquidAdapter` — free, keyless perps data, including the HIP-3 `xyz`
    markets (gold, indices, FX). Used when Binance is unreachable, or forced
    with `?source=hyperliquid`
  - `DemoAdapter` — deterministic synthetic feed used automatically when the
    exchange is unreachable, so the app always works

## Zone-to-Zone Liquidity Suite [K]

![HYPE 5m](docs/z2z/hype-5m.png)

More: [HYPE 15m](docs/z2z/hype-15m.png) · [HYPE 1H](docs/z2z/hype-1h.png) ·
[HYPE 1H zoomed out](docs/z2z/hype-1h-zoomed-out.png) ·
[PUMP 5m](docs/z2z/pump-5m.png) · [PUMP 15m](docs/z2z/pump-15m.png) ·
[PUMP 1H](docs/z2z/pump-1h.png) · [Gold 15m](docs/z2z/gold-15m.png)

Built to stay readable at any zoom: by default it shows **one** setup (the live
one, or the last closed one for a few hours), the nearest zone on each side and
a few levels. Nothing from replaced setups is left behind.

| Module | What it does | Defaults |
| --- | --- | --- |
| Supply / demand zones | HTF zones built from a displacement leg (≤3 candles, ≥ 1.5 × HTF ATR, strong close) and its base candle, kept only if the leg broke HTF structure (BOS) and/or the base swept the previous swing. Only the nearest BUY zone below and SELL zone above price are drawn, extended right. Invalidated by a confirmed close beyond the zone (chart candle, HTF candle or any trade, your choice), retired after N touches. | 4H on, 1H / Daily off |
| Structural levels | Swing highs/lows, previous day high/low, Asia / London / NY AM (+ NY PM) highs/lows, HTF swing S/R and POC / VAH / VAL, merged when closer than 0.6 × ATR. Longs and shorts use the same set. | 3 shown above and below price |
| Session liquidity | America/New_York with DST; the trading day rolls at 18:00. Thin dashed lines, small labels; range boxes optional. | boxes off, NY PM off |
| Entry | **Confirmed:** sweep → reclaim → displacement candle → BOS/CHoCH of the minor swing. **Aggressive:** zone touch + rejection, or sweep + rejection. Optional retest entry, HTF trend filter, zone proximity filter; one signal per liquidity event / zone visit. | Confirmed, zone required, HTF filter off |
| Targets | TP1–TP4 from structural levels between entry and the opposite zone (BONUS). Fewer levels → fewer targets; fixed R:R only as an optional fallback. Entry, stop and targets are frozen at confirmation. | |
| Trade display | One profit box, one risk box, entry / SL / TP lines, hit checkmarks, trailing-stop line, axis price tags. Past setups only as small markers when switched on. | history off |
| Volume profile | Anchored to the trading day (≤15m) or the last major swing (above), with rows, value area, opacity and width settings. The buy/sell split uses real taker-buy volume when the feed has it (Binance) and is labelled **est.** when it is estimated from the close location. | on, 24 rows, 70 % VA |
| EMAs | 9 / 21 / 50 / 200, each with its own toggle and colour. | all off |
| Dashboard | HTF Bias · Session · Market Structure · Active Setup. | on |

**No repainting.** The engine only reads confirmed candles. A higher-timeframe
zone, swing or bias change is used only after the HTF candle that produced it
has closed. A setup's entry, stop and targets never change after confirmation.
The test harness replays a prefix of the data and checks that every setup it
found is identical once more data arrives.

The zone, entry and target recipes are transparent, configurable
approximations of supply/demand and liquidity concepts, not a replica of any
proprietary formula. The HTF trend filter is off by default because a
zone-to-zone plan takes both zones; switch it to "Not against HTF bias" for
fewer, trend-aligned setups.

**Pine Script v6 port** (`pine/zone-to-zone-suite.pine`):

- Same modules, settings groups and defaults.
- HTF candles come from `request.security(..., [1], lookahead_on)`, so only
  closed HTF bars are used.
- The engine advances on confirmed bars only.
- All drawings are rebuilt on the last bar.
- Where it differs:
  - TradingView has no taker buy/sell volume, so the profile split is either
    estimated (close location) or taken from 1-minute up/down volume, and the
    chart says which.
  - Label spacing adapts to the zoom level by default (the script then
    recalculates on scroll/zoom). Switch to fixed ATR spacing if you prefer.
  - HTF history is limited to what the chart has loaded.

**Session Sweep Zones** (`pine/session-sweep-zones.pine`) is the lightweight
Pine v6 script that came before the suite: session/PDH/PDL sweep → reclaim →
entry, SL and up to four targets, with the same alerts and a stats table
(trades, % reaching TP1, total R). The open trade and the newest closed trades
are drawn in full (TP ladder, short labels, one BUY/SELL banner on the SL
line); a closed trade only gets the full treatment when its labels have room
before the next trade (sized from the zoom by default), otherwise it shrinks
to a faded box with a result tag. Only today's untaken levels are drawn.
Logic runs on confirmed bars only and the drawings are rebuilt on the last
bar.

## Run it

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production bundle in dist/
```

## Adding a data source

Implement the four-method `DataAdapter` interface in `src/data/` (search,
historical candles, candle stream, ticker stream) and wire it into
`resolveAdapter()` in `src/data/index.ts`. Nothing else in the app needs to
change — the engine and UI are data-source agnostic.

## Architecture

```
src/
  data/        DataAdapter interface, Binance / Hyperliquid / demo adapters
  engine/      custom canvas chart engine (no chart libraries)
    chart.ts     panes, scales, interaction, rendering, streaming
    drawings.ts  drawing tools: render + hit-testing
    utils.ts     axis ticks, price/time formatting
  indicators/  pure-function indicator library + registry + per-indicator settings
    z2z/         Zone-to-Zone suite: HTF zones, engine, profile, renderer
  ui/          React shell: toolbar, layouts, watchlist, search
```
