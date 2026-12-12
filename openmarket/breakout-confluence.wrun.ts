//@lang=wrun-ts
// Combined Breakout Confluence v1.1 — wrun (OpenMarket) port of the Pine Script indicator.
//
// One bar-close workflow:
//   1) horizontal volatility channels are the primary breakout trigger;
//   2) anchored regression supplies directional context;
//   3) chart CISD, swing structure and confirmed HTF / MTF CISD add structure;
//   4) OHLCV-estimated flow, volume, RSI, ANOVA, sweeps and displacement add participation;
//   5) momentum supply / demand zones (chart + MTF + HTF) add location and retest context.
// A channel breakout arms a setup; it becomes LONG / SHORT when the weighted confluence score
// reaches the minimum inside the confirmation window. The score is NOT a win probability.
//
// Port notes:
//   - HTF / MTF candles are folded from the chart's own bars, and only COMPLETED higher-timeframe
//     candles are used (same no-repaint behaviour as Pine's lookahead_on + [1]).
//   - SMT and the rolling volume profile are not ported (both were off by default).

// ============================================================================
// SETTINGS
// ============================================================================

// 1. Signal engine
param.bool("confirmed_only", true, { label: "Signals only after bar close" });
param.int("confirm_window", 3, { min: 0, max: 20, label: "Bars allowed for confirmation" });
param.number("min_score", 65, { min: 0, max: 100, step: 1, label: "Minimum confluence score" });
param.int("cooldown", 5, { min: 0, max: 100, label: "Signal cooldown (bars)" });
param.bool("cancel_on_reentry", true, { label: "Cancel setup on close back inside" });
param.bool("show_setup_marks", true, { label: "Show raw channel breakouts" });
param.bool("show_signals", true, { label: "Show confirmed signals" });
param.bool("show_signal_labels", true, { label: "Signal labels carry score and factor count" });
param.bool("highlight_bars", true, { label: "Tint armed and signal bars" });
param.bool("show_dash", true, { label: "Show dashboard" });

// 2. Primary breakout channel
param.bool("show_channels", true, { label: "Show horizontal channels" });
param.bool("nested", false, { label: "Allow nested channels" });
param.bool("strong_close", true, { label: "Require candle midpoint outside" });
param.int("norm_len", 100, { min: 20, max: 500, label: "Normalization length" });
param.int("box_len", 14, { min: 2, max: 100, label: "Box detection length" });
param.int("min_duration", 10, { min: 3, max: 200, label: "Minimum channel duration" });
param.int("max_active_channels", 10, { min: 1, max: 12, label: "Maximum active channels" });

// 3. Anchored regression
param.bool("use_reg", true, { label: "Use regression in score" });
param.bool("show_reg", true, { label: "Show regression channel" });
param.int("reg_left", 5, { min: 2, max: 50, label: "Pivot left bars" });
param.int("reg_right", 5, { min: 2, max: 50, label: "Pivot confirmation bars" });
param.int("reg_max_bars", 300, { min: 20, max: 1000, label: "Maximum fitted bars" });
param.number("reg_width", 2.0, { min: 0.5, max: 5, step: 0.25, label: "Channel width (residual stdev)" });

// 4. Structure / CISD
param.bool("use_cisd", true, { label: "Use chart CISD in score" });
param.bool("use_swing", true, { label: "Use swing trend in score" });
param.bool("show_cisd", true, { label: "Show CISD zones" });
param.bool("show_swings", true, { label: "Show active SH / SL" });
param.bool("show_structure_breaks", false, { label: "Show BOS / CISD markers" });
param.int("swing_len", 5, { min: 2, max: 50, label: "Structure swing length" });
param.int("min_run", 2, { min: 1, max: 20, label: "Minimum candles in CISD leg" });
param.int("max_active_zones", 6, { min: 1, max: 20, label: "Maximum active CISD zones" });

// 5. Confirmed higher timeframes
param.bool("use_htf", true, { label: "Use HTF CISD in score" });
param.bool("use_mtf", true, { label: "Use MTF CISD in score" });
param.bool("block_htf_conflict", false, { label: "Block signals that conflict with HTF CISD" });
param.choice("htf_tf", ["1h", "4h", "1d", "1w"], "1d", { label: "Higher timeframe" });
param.choice("mtf_tf", ["15m", "1h", "4h", "1d"], "1h", { label: "Middle timeframe" });

// 6. Estimated flow / momentum
param.bool("use_flow", true, { label: "Use estimated buy/sell flow in score" });
param.bool("use_volume", true, { label: "Use above-average volume in score" });
param.bool("use_rsi", true, { label: "Use RSI direction in score" });
param.bool("use_variance", false, { label: "Use ANOVA variance regime in score" });
param.bool("use_sweep", true, { label: "Use recent liquidity sweep in score" });
param.bool("use_disp", true, { label: "Use recent displacement in score" });
param.bool("show_sweeps", true, { label: "Show liquidity sweeps" });
param.bool("show_disp", true, { label: "Show displacement candles" });
param.int("dom_len", 60, { min: 5, max: 500, label: "Flow estimation window" });
param.number("dom_threshold", 55, { min: 50, max: 80, step: 1, label: "Directional flow threshold (%)" });
param.int("vol_len", 20, { min: 2, max: 200, label: "Volume average length" });
param.int("rsi_len", 14, { min: 2, max: 100, label: "RSI length" });
param.int("anova_len", 14, { min: 5, max: 100, label: "ANOVA length" });
param.number("anova_z", 1.5, { min: 0, max: 5, step: 0.25, label: "Minimum absolute ANOVA Z" });
param.int("event_memory", 5, { min: 0, max: 50, label: "Sweep / displacement memory (bars)" });
param.int("atr_len", 14, { min: 2, max: 100, label: "ATR length" });
param.number("disp_mult", 1.6, { min: 0.5, max: 5, step: 0.1, label: "Displacement body (ATR multiple)" });

// 8. Supply / demand zones
param.bool("use_sd", true, { label: "Use recent zone retest in score" });
param.bool("show_sd", true, { label: "Show latest chart / MTF / HTF zones" });
param.bool("show_sd_retests", true, { label: "Show zone retest markers" });
param.bool("show_sd_breaks", false, { label: "Show zone break markers" });
param.int("sd_span", 4, { min: 2, max: 10, label: "Momentum span" });
param.int("sd_count", 4, { min: 1, max: 10, label: "Required momentum candles" });
param.number("sd_body_mult", 0.5, { min: 0.1, max: 3, step: 0.1, label: "Momentum body (average-body multiple)" });
param.int("sd_min_gap", 5, { min: 1, max: 100, label: "Minimum bars between new zones" });
param.int("sd_min_age", 10, { min: 0, max: 100, label: "Zone maturity (source-timeframe bars)" });
param.number("sd_max_atr", 1.5, { min: 0.25, max: 5, step: 0.25, label: "Maximum zone height (ATR)" });
param.choice("sd_invalidation", ["Close", "Wick"], "Close", { label: "Zone invalidation" });
param.int("sd_memory", 5, { min: 0, max: 50, label: "Retest confirmation memory (bars)" });

// 10. Confluence weights
param.number("w_base", 20, { min: 0, max: 100, step: 1, label: "Weight: primary breakout" });
param.number("w_reg", 12, { min: 0, max: 100, step: 1, label: "Weight: regression" });
param.number("w_cisd", 12, { min: 0, max: 100, step: 1, label: "Weight: chart CISD" });
param.number("w_swing", 8, { min: 0, max: 100, step: 1, label: "Weight: swing structure" });
param.number("w_htf", 10, { min: 0, max: 100, step: 1, label: "Weight: HTF CISD" });
param.number("w_mtf", 6, { min: 0, max: 100, step: 1, label: "Weight: MTF CISD" });
param.number("w_flow", 8, { min: 0, max: 100, step: 1, label: "Weight: estimated flow" });
param.number("w_volume", 5, { min: 0, max: 100, step: 1, label: "Weight: volume participation" });
param.number("w_rsi", 5, { min: 0, max: 100, step: 1, label: "Weight: RSI direction" });
param.number("w_variance", 4, { min: 0, max: 100, step: 1, label: "Weight: ANOVA variance regime" });
param.number("w_sweep", 5, { min: 0, max: 100, step: 1, label: "Weight: recent sweep" });
param.number("w_disp", 5, { min: 0, max: 100, step: 1, label: "Weight: recent displacement" });
param.number("w_sd", 8, { min: 0, max: 100, step: 1, label: "Weight: supply / demand retest" });

// 11. Targets / risk map
param.bool("show_targets", true, { label: "Show risk and targets" });
param.choice("stop_mode", ["ATR", "Broken channel edge", "Far channel edge"], "ATR", { label: "Stop placement" });
param.number("stop_atr", 1.25, { min: 0.25, max: 10, step: 0.25, label: "Stop distance (ATR)" });
param.number("edge_buffer", 0.25, { min: 0, max: 3, step: 0.05, label: "Channel-edge stop buffer (ATR)" });
param.choice("target_mode", ["ATR step", "R multiple"], "ATR step", { label: "Target spacing" });
param.number("target_atr", 1.5, { min: 0.25, max: 10, step: 0.25, label: "Target step (ATR)" });
param.number("target_r", 1.0, { min: 0.25, max: 10, step: 0.25, label: "Target step (R multiple)" });
param.int("target_count", 3, { min: 1, max: 4, label: "Number of targets" });
param.int("projection_bars", 40, { min: 10, max: 100, label: "Projection width (bars)" });

legend({ title: "Breakout Confluence" });

// ============================================================================
// OUTPUTS, MARKS, TINT, DASHBOARD, ALERTS
// ============================================================================

input("close", ohlcv.close); // the bar grid: the chart's own candles

const bullScoreOut = output("bull_score", none, overlay, { description: "Bull confluence score (0-100)" });
const bearScoreOut = output("bear_score", none, overlay, { description: "Bear confluence score (0-100)" });
output("anova_zscore", none, overlay, { description: "ANOVA Z score" });

// Marks: a price output drawn only where its gate output is nonzero.
output("long_mark", shape, overlay, { shape: "arrow_up", shape_where: "bull_signal", location: "below_bar", color: "#19c795", description: "Confirmed bullish confluence" });
output("short_mark", shape, overlay, { shape: "arrow_down", shape_where: "bear_signal", location: "above_bar", color: "#ef5b45", description: "Confirmed bearish confluence" });
output("set_bull_mark", shape, overlay, { shape: "circle", shape_where: "set_bull", location: "below_bar", color: "#19c795", description: "Raw bullish channel breakout" });
output("set_bear_mark", shape, overlay, { shape: "circle", shape_where: "set_bear", location: "above_bar", color: "#ef5b45", description: "Raw bearish channel breakout" });
output("cancel_mark", shape, overlay, { shape: "cross", shape_where: "setup_cancelled", location: "above_bar", color: "#8b93a3", description: "Setup cancelled" });
output("sweep_hi_mark", shape, overlay, { shape: "triangle_down", shape_where: "sweep_high", location: "above_bar", color: "#ef5b45", description: "High liquidity sweep" });
output("sweep_lo_mark", shape, overlay, { shape: "triangle_up", shape_where: "sweep_low", location: "below_bar", color: "#19c795", description: "Low liquidity sweep" });
output("disp_bull_mark", shape, overlay, { shape: "diamond", shape_where: "disp_bull", location: "below_bar", color: "#19c795", description: "Bullish displacement" });
output("disp_bear_mark", shape, overlay, { shape: "diamond", shape_where: "disp_bear", location: "above_bar", color: "#ef5b45", description: "Bearish displacement" });
output("demand_retest_mark", shape, overlay, { shape: "char", char: "R", shape_where: "demand_retest", location: "below_bar", color: "#19c795", description: "Demand zone retest" });
output("supply_retest_mark", shape, overlay, { shape: "char", char: "R", shape_where: "supply_retest", location: "above_bar", color: "#ef5b45", description: "Supply zone retest" });
output("supply_break_mark", shape, overlay, { shape: "char", char: "B", shape_where: "supply_break", location: "below_bar", color: "#19c795", description: "Supply zone break" });
output("demand_break_mark", shape, overlay, { shape: "char", char: "B", shape_where: "demand_break", location: "above_bar", color: "#ef5b45", description: "Demand zone break" });
output("bos_bull_mark", shape, overlay, { shape: "square", shape_where: "bos_bull", location: "below_bar", color: "#4f7cff", description: "Bullish break of structure" });
output("bos_bear_mark", shape, overlay, { shape: "square", shape_where: "bos_bear", location: "above_bar", color: "#4f7cff", description: "Bearish break of structure" });
output("cisd_bull_mark", shape, overlay, { shape: "flag", shape_where: "cisd_bull", location: "below_bar", color: "#19c795", description: "Bullish CISD shift" });
output("cisd_bear_mark", shape, overlay, { shape: "flag", shape_where: "cisd_bear", location: "above_bar", color: "#ef5b45", description: "Bearish CISD shift" });

// Gates (data-only, 1 on the event bar). Also used as alert conditions.
const bullSignalGate = output("bull_signal", none);
const bearSignalGate = output("bear_signal", none);
const setBullGate = output("set_bull", none);
const setBearGate = output("set_bear", none);
const cancelGate = output("setup_cancelled", none);
const sweepHighGate = output("sweep_high", none);
const sweepLowGate = output("sweep_low", none);
output("disp_bull", none);
output("disp_bear", none);
const demandRetestGate = output("demand_retest", none);
const supplyRetestGate = output("supply_retest", none);
const supplyBreakGate = output("supply_break", none);
const demandBreakGate = output("demand_break", none);
const bosBullGate = output("bos_bull", none);
const bosBearGate = output("bos_bear", none);
const cisdBullGate = output("cisd_bull", none);
const cisdBearGate = output("cisd_bear", none);
const channelGate = output("channel_formed", none);

// Armed / signal bar tint: 0 bull signal, 1 bear signal, 2 bull armed, 3 bear armed.
output("tint_on", none);
output("tint_kind", none);
render.bgcolor("tint", { where: "tint_on", color_by: "tint_kind", colors: ["#19c79526", "#ef5b4526", "#19c7950f", "#ef5b450f"] });

// Dashboard: 13 rows x 2 columns of string slots.
string("tag", { max_bytes: 96 });
string("k0", { max_bytes: 24 }); string("v0", { max_bytes: 64 });
string("k1", { max_bytes: 24 }); string("v1", { max_bytes: 64 });
string("k2", { max_bytes: 24 }); string("v2", { max_bytes: 64 });
string("k3", { max_bytes: 24 }); string("v3", { max_bytes: 64 });
string("k4", { max_bytes: 24 }); string("v4", { max_bytes: 64 });
string("k5", { max_bytes: 24 }); string("v5", { max_bytes: 64 });
string("k6", { max_bytes: 24 }); string("v6", { max_bytes: 64 });
string("k7", { max_bytes: 24 }); string("v7", { max_bytes: 64 });
string("k8", { max_bytes: 24 }); string("v8", { max_bytes: 64 });
string("k9", { max_bytes: 24 }); string("v9", { max_bytes: 64 });
string("k10", { max_bytes: 24 }); string("v10", { max_bytes: 64 });
string("k11", { max_bytes: 24 }); string("v11", { max_bytes: 64 });
string("k12", { max_bytes: 24 }); string("v12", { max_bytes: 64 });
render.table("dashboard", { rows: 13, cols: 2, cells: ["k0", "v0", "k1", "v1", "k2", "v2", "k3", "v3", "k4", "v4", "k5", "v5", "k6", "v6", "k7", "v7", "k8", "v8", "k9", "v9", "k10", "v10", "k11", "v11", "k12", "v12"], position: "top_right" });

alert("bullish_breakout", { when: bullSignalGate, title: "Bullish confluence breakout", message: "{{symbol}} {{interval}} bullish breakout at {{close}}. Score {{bull_score}}%", description: "Armed bullish breakout confirmed by the confluence score" });
alert("bearish_breakout", { when: bearSignalGate, title: "Bearish confluence breakout", message: "{{symbol}} {{interval}} bearish breakout at {{close}}. Score {{bear_score}}%", description: "Armed bearish breakout confirmed by the confluence score" });
alert("new_channel", { when: channelGate, title: "New breakout channel", message: "New breakout channel on {{symbol}} {{interval}}", description: "A new horizontal volatility channel formed" });
alert("bull_sweep", { when: sweepLowGate, title: "Bullish liquidity sweep", message: "Sell-side liquidity sweep on {{symbol}} {{interval}}", description: "Low swept and closed back above" });
alert("bear_sweep", { when: sweepHighGate, title: "Bearish liquidity sweep", message: "Buy-side liquidity sweep on {{symbol}} {{interval}}", description: "High swept and closed back below" });
alert("demand_retest_alert", { when: demandRetestGate, title: "Demand zone retest", message: "Demand zone retest on {{symbol}} {{interval}}", description: "Price came back into a mature demand zone" });
alert("supply_retest_alert", { when: supplyRetestGate, title: "Supply zone retest", message: "Supply zone retest on {{symbol}} {{interval}}", description: "Price came back into a mature supply zone" });
alert("supply_break_alert", { when: supplyBreakGate, title: "Supply zone break", message: "Supply zone break on {{symbol}} {{interval}}", description: "A supply zone was invalidated" });
alert("demand_break_alert", { when: demandBreakGate, title: "Demand zone break", message: "Demand zone break on {{symbol}} {{interval}}", description: "A demand zone was invalidated" });
alert("bull_bos", { when: bosBullGate, title: "Bullish break of structure", message: "Bullish break of structure on {{symbol}} {{interval}}", description: "Close above the last swing high" });
alert("bear_bos", { when: bosBearGate, title: "Bearish break of structure", message: "Bearish break of structure on {{symbol}} {{interval}}", description: "Close below the last swing low" });
alert("bull_cisd", { when: cisdBullGate, title: "Bullish CISD shift", message: "Bullish CISD shift on {{symbol}} {{interval}}", description: "Change in state of delivery, bullish" });
alert("bear_cisd", { when: cisdBearGate, title: "Bearish CISD shift", message: "Bearish CISD shift on {{symbol}} {{interval}}", description: "Change in state of delivery, bearish" });
alert("setup_cancelled_alert", { when: cancelGate, title: "Setup cancelled", message: "Breakout setup cancelled on {{symbol}} {{interval}}: price closed back inside the channel", description: "An armed setup failed before confirming" });
alert("raw_bull_breakout", { when: setBullGate, title: "Raw bullish channel breakout", message: "Raw bullish channel breakout on {{symbol}} {{interval}}", description: "Channel broken up; setup armed" });
alert("raw_bear_breakout", { when: setBearGate, title: "Raw bearish channel breakout", message: "Raw bearish channel breakout on {{symbol}} {{interval}}", description: "Channel broken down; setup armed" });

// Drawings the module owns (ids are one space across kinds).
handles.box({ opacity: 1.0, border_width: 0 });
handles.line({ width: 1 });
handles.label({ text: "tag", size: 10 });

// ============================================================================
// CONSTANTS, HANDLES, BUFFERS
// ============================================================================

const RING = 1024; // bars of history kept (regression window and channel length are at most 1000)
const CH_SLOTS = 24; // channels kept (active + finished)
const CZ_SLOTS = 24; // CISD zones kept (active + invalidated)
const TM_SLOTS = 8; // signal risk maps kept

function makeBoxes(first: i32, count: i32): BoxHandle[] { const out: BoxHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.box(first + i)); return out; }
function makeLines(first: i32, count: i32): LineHandle[] { const out: LineHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.line(first + i)); return out; }
function makeLabels(first: i32, count: i32): LabelHandle[] { const out: LabelHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.label(first + i)); return out; }

const chMainBox = makeBoxes(0, CH_SLOTS);
const chUpperBox = makeBoxes(24, CH_SLOTS);
const chLowerBox = makeBoxes(48, CH_SLOTS);
const chMidLine = makeLines(72, CH_SLOTS);
const czBox = makeBoxes(100, CZ_SLOTS);
const shLine = draw.line(130);
const slLine = draw.line(131);
const regLines = makeLines(140, 3);
const sdBoxes = makeBoxes(150, 6); // chart D, chart S, MTF D, MTF S, HTF D, HTF S
const tmRisk = makeBoxes(200, TM_SLOTS);
const tmTBox = makeBoxes(208, TM_SLOTS * 4);
const tmEntry = makeLines(240, TM_SLOTS);
const tmStop = makeLines(248, TM_SLOTS);
const tmTLine = makeLines(256, TM_SLOTS * 4);
const tmLabel = makeLabels(300, TM_SLOTS * 6);
const sigLabel = makeLabels(360, TM_SLOTS);

const tRing = new StaticArray<f64>(RING);
const hRing = new StaticArray<f64>(RING);
const lRing = new StaticArray<f64>(RING);
const cRing = new StaticArray<f64>(RING);
const volRing = new StaticArray<f64>(128); // channel volatility for the box-detection window

// channels
const chUsed = new StaticArray<i32>(CH_SLOTS);
const chActive = new StaticArray<i32>(CH_SLOTS);
const chSeq = new StaticArray<i32>(CH_SLOTS);
const chLeft = new StaticArray<f64>(CH_SLOTS);
const chRight = new StaticArray<f64>(CH_SLOTS);
const chTop = new StaticArray<f64>(CH_SLOTS);
const chBot = new StaticArray<f64>(CH_SLOTS);
const chEdge = new StaticArray<f64>(CH_SLOTS);
// CISD zones
const czUsed = new StaticArray<i32>(CZ_SLOTS);
const czActive = new StaticArray<i32>(CZ_SLOTS);
const czSeq = new StaticArray<i32>(CZ_SLOTS);
const czLeft = new StaticArray<f64>(CZ_SLOTS);
const czRight = new StaticArray<f64>(CZ_SLOTS);
const czTop = new StaticArray<f64>(CZ_SLOTS);
const czBot = new StaticArray<f64>(CZ_SLOTS);
const czLevel = new StaticArray<f64>(CZ_SLOTS);
const czDir = new StaticArray<i32>(CZ_SLOTS);

// ============================================================================
// COLORS AND SMALL HELPERS
// ============================================================================

function bullC(a: i32): i32 { return i32(rgba(25, 199, 149, a)); }
function bearC(a: i32): i32 { return i32(rgba(239, 91, 69, a)); }
function structC(a: i32): i32 { return i32(rgba(79, 124, 255, a)); }
function fgC(a: i32): i32 { return i32(rgba(200, 205, 215, a)); }
const CLEAR: i32 = i32(rgba(0, 0, 0, 0));
const WHITE: i32 = i32(rgba(255, 255, 255, 255));

function imax(a: i32, b: i32): i32 { return a > b ? a : b; }
function imin(a: i32, b: i32): i32 { return a < b ? a : b; }
function recent(eventBar: i32, now: i32, mem: i32): bool { return eventBar >= 0 && now - eventBar <= mem; }
function biasWord(s: i32): string { return s > 0 ? "Bull" : s < 0 ? "Bear" : "Neutral"; }
function tfSeconds(choice: i32, options: i32): f64 {
  // options 0: ["1h","4h","1d","1w"], options 1: ["15m","1h","4h","1d"]
  if (options == 0) return choice == 0 ? 3600.0 : choice == 1 ? 14400.0 : choice == 2 ? 86400.0 : 604800.0;
  return choice == 0 ? 900.0 : choice == 1 ? 3600.0 : choice == 2 ? 14400.0 : 86400.0;
}
function tfWordHtf(choice: i32): string { return choice == 0 ? "1H" : choice == 1 ? "4H" : choice == 2 ? "1D" : "1W"; }
function tfWordMtf(choice: i32): string { return choice == 0 ? "15m" : choice == 1 ? "1H" : choice == 2 ? "4H" : "1D"; }
function sbMeter(pct: f64): void {
  let filled = i32(Math.round(pct / 10.0));
  if (filled < 0) filled = 0;
  if (filled > 10) filled = 10;
  for (let i = 0; i < 10; i += 1) sb_text(i < filled ? "▰" : "▱");
  sb_text("  ");
}

// ============================================================================
// HIGHER-TIMEFRAME CANDLE FOLDER (completed candles only)
// ============================================================================

class Folder {
  sec: f64 = 0.0;
  key: f64 = NaN;
  o: f64 = NaN; h: f64 = NaN; l: f64 = NaN; c: f64 = NaN; t: f64 = NaN;
  co: f64 = NaN; ch: f64 = NaN; cl: f64 = NaN; cc: f64 = NaN; ct: f64 = NaN;
  constructor(sec: f64) { this.sec = sec; }
  bucket(t: f64): f64 {
    if (this.sec >= 604800.0) return Math.floor((Math.floor(t / 86400.0) + 3.0) / 7.0); // weeks open Monday
    return Math.floor(t / this.sec);
  }
  // Folds one chart bar; returns true when the previous higher-timeframe candle just completed.
  update(t: f64, o: f64, h: f64, l: f64, c: f64): bool {
    const k = this.bucket(t);
    let done = false;
    if (k != this.key) {
      if (!isNaN(this.key)) {
        this.co = this.o; this.ch = this.h; this.cl = this.l; this.cc = this.c; this.ct = this.t;
        done = true;
      }
      this.key = k; this.o = o; this.h = h; this.l = l; this.c = c; this.t = t;
    } else {
      this.h = Math.max(this.h, h); this.l = Math.min(this.l, l); this.c = c;
    }
    return done;
  }
}

// ============================================================================
// CISD STATE (used for HTF / MTF)
// ============================================================================

class Cisd {
  minRun: i32 = 2;
  state: i32 = 0;
  curDir: i32 = 0; curOpen: f64 = NaN; curLen: i32 = 0;
  bullOpen: f64 = NaN; bullLen: i32 = 0;
  bearOpen: f64 = NaN; bearLen: i32 = 0;
  constructor(minRun: i32) { this.minRun = minRun; }
  update(o: f64, c: f64): void {
    const dir = c >= o ? 1 : -1;
    if (dir != this.curDir) {
      if (this.curDir == 1) { this.bullOpen = this.curOpen; this.bullLen = this.curLen; }
      else if (this.curDir == -1) { this.bearOpen = this.curOpen; this.bearLen = this.curLen; }
      this.curDir = dir; this.curOpen = o; this.curLen = 1;
    } else {
      this.curLen += 1;
    }
    if (dir == 1 && !isNaN(this.bearOpen) && c > this.bearOpen) {
      if (this.bearLen >= this.minRun) this.state = 1;
      this.bearOpen = NaN;
    } else if (dir == -1 && !isNaN(this.bullOpen) && c < this.bullOpen) {
      if (this.bullLen >= this.minRun) this.state = -1;
      this.bullOpen = NaN;
    }
  }
}

// ============================================================================
// MOMENTUM SUPPLY / DEMAND ENGINE (latest zone per side)
// ============================================================================

class SdEngine {
  atr: Atr = new Atr(20);
  body: Sma = new Sma(20);
  ro: StaticArray<f64> = new StaticArray<f64>(16);
  rh: StaticArray<f64> = new StaticArray<f64>(16);
  rl: StaticArray<f64> = new StaticArray<f64>(16);
  rc: StaticArray<f64> = new StaticArray<f64>(16);
  rt: StaticArray<f64> = new StaticArray<f64>(16);
  rb: StaticArray<f64> = new StaticArray<f64>(16);
  n: i32 = 0;
  span: i32 = 4; req: i32 = 4; mult: f64 = 0.5; maxAtr: f64 = 1.5; wick: bool = false; gap: i32 = 5; minAge: i32 = 10;
  dTop: f64 = NaN; dBot: f64 = NaN; dStart: f64 = NaN; dStartN: i32 = -1; dBreak: i32 = 0;
  sTop: f64 = NaN; sBot: f64 = NaN; sStart: f64 = NaN; sStartN: i32 = -1; sBreak: i32 = 0;
  lastD: i32 = -1000000; lastS: i32 = -1000000;
  prevBull: bool = false; prevBear: bool = false;

  constructor(span: i32, req: i32, mult: f64, maxAtr: f64, wick: bool, gap: i32, minAge: i32) {
    this.span = span; this.req = imin(req, span); this.mult = mult; this.maxAtr = maxAtr;
    this.wick = wick; this.gap = gap; this.minAge = minAge;
  }

  dMature(): bool { return this.dStartN >= 0 && (this.n - 1) - this.dStartN >= this.minAge; }
  sMature(): bool { return this.sStartN >= 0 && (this.n - 1) - this.sStartN >= this.minAge; }

  update(o: f64, h: f64, l: f64, c: f64, t: f64): void {
    const idx = this.n;
    const a = this.atr.update(h, l, c);
    const ab = this.body.update(Math.abs(c - o));
    const slot = idx % 16;
    this.ro[slot] = o; this.rh[slot] = h; this.rl[slot] = l; this.rc[slot] = c; this.rt[slot] = t; this.rb[slot] = ab;
    // invalidate first so a same-bar replacement cannot hide the break event
    const dInv = this.wick ? l : Math.min(o, c);
    const sInv = this.wick ? h : Math.max(o, c);
    if (!isNaN(this.dBot) && dInv < this.dBot) { this.dTop = NaN; this.dBot = NaN; this.dStart = NaN; this.dStartN = -1; this.dBreak += 1; }
    if (!isNaN(this.sTop) && sInv > this.sTop) { this.sTop = NaN; this.sBot = NaN; this.sStart = NaN; this.sStartN = -1; this.sBreak += 1; }
    let bull = 0;
    let bear = 0;
    for (let off = 0; off < this.span; off += 1) {
      const j = idx - off;
      if (j < 0) break;
      const s = j % 16;
      const mo = this.ro[s];
      const mc = this.rc[s];
      if (Math.abs(mc - mo) >= this.rb[s] * this.mult) {
        if (mc > mo) bull += 1;
        else if (mc < mo) bear += 1;
      }
    }
    const bullImp = bull >= this.req;
    const bearImp = bear >= this.req;
    if (idx >= this.span) {
      const s = (idx - this.span) % 16;
      const srcH = this.rh[s];
      const srcL = this.rl[s];
      const mid = (srcH + srcL) * 0.5;
      const half = Math.min(srcH - srcL, a * this.maxAtr) * 0.5;
      if (bullImp && bull > bear && !this.prevBull && idx - this.lastD > this.gap) {
        this.dTop = mid + half; this.dBot = mid - half; this.dStart = this.rt[s]; this.dStartN = idx; this.lastD = idx;
      } else if (bearImp && bear > bull && !this.prevBear && idx - this.lastS > this.gap) {
        this.sTop = mid + half; this.sBot = mid - half; this.sStart = this.rt[s]; this.sStartN = idx; this.lastS = idx;
      }
    }
    this.prevBull = bullImp;
    this.prevBear = bearImp;
    this.n = idx + 1;
  }
}

// Per-context retest bookkeeping (previous chart bar's view of the zone).
class SdView {
  pdTop: f64 = NaN; pdStart: f64 = NaN; psBot: f64 = NaN; psStart: f64 = NaN;
  pdBreak: i32 = 0; psBreak: i32 = 0;
  demandTouch: bool = false; supplyTouch: bool = false;
  demandRetest: bool = false; supplyRetest: bool = false;
  demandBroke: bool = false; supplyBroke: bool = false;
  evaluate(e: SdEngine, enabled: bool, high: f64, low: f64, prevLow: f64, prevHigh: f64): void {
    this.demandTouch = false; this.supplyTouch = false; this.demandRetest = false; this.supplyRetest = false;
    this.demandBroke = false; this.supplyBroke = false;
    if (!enabled) return;
    this.demandTouch = e.dMature() && !isNaN(e.dTop) && low <= e.dTop && high >= e.dBot;
    this.supplyTouch = e.sMature() && !isNaN(e.sTop) && high >= e.sBot && low <= e.sTop;
    this.demandRetest = this.demandTouch && !isNaN(this.pdStart) && e.dStart == this.pdStart && prevLow > this.pdTop;
    this.supplyRetest = this.supplyTouch && !isNaN(this.psStart) && e.sStart == this.psStart && prevHigh < this.psBot;
    this.demandBroke = e.dBreak > this.pdBreak;
    this.supplyBroke = e.sBreak > this.psBreak;
    this.pdTop = e.dTop; this.pdStart = e.dStart; this.psBot = e.sBot; this.psStart = e.sStart;
    this.pdBreak = e.dBreak; this.psBreak = e.sBreak;
  }
}

// ============================================================================
// SETTINGS STATE (read in onStart)
// ============================================================================

let confirmedOnly = true; let confirmWindow = 3; let minScore: f64 = 65.0; let cooldown = 5; let cancelOnReentry = true;
let showSetupMarks = true; let showSignals = true; let showSignalLabels = true; let highlightBars = true; let showDash = true;
let showChannels = true; let nested = false; let strongClose = true; let boxLen = 14; let minDuration = 10; let maxActiveChannels = 10;
let useReg = true; let showReg = true; let regRight = 5; let regMaxBars = 300; let regWidth: f64 = 2.0;
let useCisd = true; let useSwing = true; let showCisd = true; let showSwings = true; let showStructureBreaks = false;
let swingLen = 5; let minRun = 2; let maxActiveZones = 6;
let useHtf = true; let useMtf = true; let blockHtfConflict = false; let htfChoice = 2; let mtfChoice = 1;
let useFlow = true; let useVolume = true; let useRsi = true; let useVariance = false; let useSweep = true; let useDisp = true;
let showSweeps = true; let showDisp = true; let domThreshold: f64 = 55.0; let anovaLen = 14; let anovaZMin: f64 = 1.5;
let eventMemory = 5; let dispMult: f64 = 1.6;
let useSd = true; let showSd = true; let showSdRetests = true; let showSdBreaks = false; let sdMemory = 5;
let wBase: f64 = 20.0; let wReg: f64 = 12.0; let wCisd: f64 = 12.0; let wSwing: f64 = 8.0; let wHtf: f64 = 10.0; let wMtf: f64 = 6.0;
let wFlow: f64 = 8.0; let wVolume: f64 = 5.0; let wRsi: f64 = 5.0; let wVariance: f64 = 4.0; let wSweep: f64 = 5.0; let wDisp: f64 = 5.0; let wSd: f64 = 8.0;
let showTargets = true; let stopMode = 0; let stopAtr: f64 = 1.25; let edgeBuffer: f64 = 0.25; let targetMode = 0;
let targetAtr: f64 = 1.5; let targetR: f64 = 1.0; let targetCount = 3; let projectionBars = 40;

// ============================================================================
// TA OBJECTS AND RUNNING STATE
// ============================================================================

let atrTa = new Atr(14);
let volAvgTa = new Sma(20);
let rsiTa = new Rsi(14);
let buySumTa = new Sum(60);
let sellSumTa = new Sum(60);
let chLowestTa = new Lowest(100);
let chHighestTa = new Highest(100);
let chVolTa = new Stdev(14);
let regPivotHigh = new PivotHigh(5, 5);
let regPivotLow = new PivotLow(5, 5);
let swPivotHigh = new PivotHigh(5, 5);
let swPivotLow = new PivotLow(5, 5);
let anovaAvg1 = new Sma(14); let anovaAvg2 = new Sma(14); let anovaAvg3 = new Sma(14);
let anovaSd1 = new Stdev(14); let anovaSd2 = new Stdev(14); let anovaSd3 = new Stdev(14);
let anovaMeanTa = new Sma(14);
let anovaDevTa = new Stdev(14);

let htfFold = new Folder(86400.0);
let mtfFold = new Folder(3600.0);
let htfCisdEng = new Cisd(2);
let mtfCisdEng = new Cisd(2);
let chartSd = new SdEngine(4, 4, 0.5, 1.5, false, 5, 10);
let mtfSd = new SdEngine(4, 4, 0.5, 1.5, false, 5, 10);
let htfSd = new SdEngine(4, 4, 0.5, 1.5, false, 5, 10);
const chartView = new SdView();
const mtfView = new SdView();
const htfView = new SdView();

let barSec: f64 = NaN; // chart interval in seconds (smallest gap seen)
let prevT: f64 = NaN;
let prevClose: f64 = NaN; let prevLow: f64 = NaN; let prevHigh: f64 = NaN;
let prevUpper: f64 = NaN; let prevLower: f64 = NaN;
let chResetBar = -1;
let chSeqCounter = 0;
let regAnchorBar = -1; let regAnchorPrice: f64 = NaN;
// chart CISD
let cCurDir = 0; let cCurStart: f64 = NaN; let cCurOpen: f64 = NaN; let cCurHigh: f64 = NaN; let cCurLow: f64 = NaN; let cCurLen = 0;
let cBearOpen: f64 = NaN; let cBearStart: f64 = NaN; let cBearLow: f64 = NaN; let cBearLen = 0;
let cBullOpen: f64 = NaN; let cBullStart: f64 = NaN; let cBullHigh: f64 = NaN; let cBullLen = 0;
let cisdState = 0; let czSeqCounter = 0;
// swing structure
let sLastHigh: f64 = NaN; let sLastHighT: f64 = NaN; let sLastLow: f64 = NaN; let sLastLowT: f64 = NaN;
let sHighCrossed = true; let sLowCrossed = true; let swingTrend = 0;
// sweeps
let swHigh: f64 = NaN; let swLow: f64 = NaN; let swHighActive = false; let swLowActive = false;
// event recency
let lastBullSweep = -1; let lastBearSweep = -1; let lastBullDisp = -1; let lastBearDisp = -1; let lastDemand = -1; let lastSupply = -1;
// setup state machine
let armedDir = 0; let armedUntil = -1; let armedBar = -1; let armedLevel: f64 = NaN; let armedOpposite: f64 = NaN; let lastSignalBar = -1000000;
let tmCursor = 0;
let lastSignalDir = 0; let lastSignalBarShown = -1;

// ============================================================================
// onStart: read the settings and size the helpers
// ============================================================================

function onStart(): void {
  confirmedOnly = pb_confirmed_only(); confirmWindow = i32(p_confirm_window()); minScore = p_min_score(); cooldown = i32(p_cooldown());
  cancelOnReentry = pb_cancel_on_reentry(); showSetupMarks = pb_show_setup_marks(); showSignals = pb_show_signals();
  showSignalLabels = pb_show_signal_labels(); highlightBars = pb_highlight_bars(); showDash = pb_show_dash();
  showChannels = pb_show_channels(); nested = pb_nested(); strongClose = pb_strong_close();
  boxLen = i32(p_box_len()); minDuration = i32(p_min_duration()); maxActiveChannels = i32(p_max_active_channels());
  useReg = pb_use_reg(); showReg = pb_show_reg(); regRight = i32(p_reg_right()); regMaxBars = i32(p_reg_max_bars()); regWidth = p_reg_width();
  useCisd = pb_use_cisd(); useSwing = pb_use_swing(); showCisd = pb_show_cisd(); showSwings = pb_show_swings(); showStructureBreaks = pb_show_structure_breaks();
  swingLen = i32(p_swing_len()); minRun = i32(p_min_run()); maxActiveZones = i32(p_max_active_zones());
  useHtf = pb_use_htf(); useMtf = pb_use_mtf(); blockHtfConflict = pb_block_htf_conflict();
  htfChoice = i32(p_htf_tf()); mtfChoice = i32(p_mtf_tf());
  useFlow = pb_use_flow(); useVolume = pb_use_volume(); useRsi = pb_use_rsi(); useVariance = pb_use_variance();
  useSweep = pb_use_sweep(); useDisp = pb_use_disp(); showSweeps = pb_show_sweeps(); showDisp = pb_show_disp();
  domThreshold = p_dom_threshold(); anovaLen = i32(p_anova_len()); anovaZMin = p_anova_z();
  eventMemory = i32(p_event_memory()); dispMult = p_disp_mult();
  useSd = pb_use_sd(); showSd = pb_show_sd(); showSdRetests = pb_show_sd_retests(); showSdBreaks = pb_show_sd_breaks(); sdMemory = i32(p_sd_memory());
  wBase = p_w_base(); wReg = p_w_reg(); wCisd = p_w_cisd(); wSwing = p_w_swing(); wHtf = p_w_htf(); wMtf = p_w_mtf();
  wFlow = p_w_flow(); wVolume = p_w_volume(); wRsi = p_w_rsi(); wVariance = p_w_variance(); wSweep = p_w_sweep(); wDisp = p_w_disp(); wSd = p_w_sd();
  showTargets = pb_show_targets(); stopMode = i32(p_stop_mode()); stopAtr = p_stop_atr(); edgeBuffer = p_edge_buffer();
  targetMode = i32(p_target_mode()); targetAtr = p_target_atr(); targetR = p_target_r(); targetCount = i32(p_target_count());
  projectionBars = i32(p_projection_bars());

  const normLen = i32(p_norm_len());
  atrTa = new Atr(i32(p_atr_len()));
  volAvgTa = new Sma(i32(p_vol_len()));
  rsiTa = new Rsi(i32(p_rsi_len()));
  buySumTa = new Sum(i32(p_dom_len()));
  sellSumTa = new Sum(i32(p_dom_len()));
  chLowestTa = new Lowest(normLen);
  chHighestTa = new Highest(normLen);
  regPivotHigh = new PivotHigh(i32(p_reg_left()), regRight);
  regPivotLow = new PivotLow(i32(p_reg_left()), regRight);
  swPivotHigh = new PivotHigh(swingLen, swingLen);
  swPivotLow = new PivotLow(swingLen, swingLen);
  anovaAvg1 = new Sma(anovaLen); anovaAvg2 = new Sma(anovaLen); anovaAvg3 = new Sma(anovaLen);
  anovaSd1 = new Stdev(anovaLen); anovaSd2 = new Stdev(anovaLen); anovaSd3 = new Stdev(anovaLen);
  anovaMeanTa = new Sma(anovaLen);
  anovaDevTa = new Stdev(anovaLen);

  htfFold = new Folder(tfSeconds(htfChoice, 0));
  mtfFold = new Folder(tfSeconds(mtfChoice, 1));
  htfCisdEng = new Cisd(minRun);
  mtfCisdEng = new Cisd(minRun);
  const span = i32(p_sd_span()); const cnt = i32(p_sd_count()); const bm = p_sd_body_mult(); const mx = p_sd_max_atr();
  const wick = i32(p_sd_invalidation()) == 1; const gap = i32(p_sd_min_gap()); const age = i32(p_sd_min_age());
  chartSd = new SdEngine(span, cnt, bm, mx, wick, gap, age);
  mtfSd = new SdEngine(span, cnt, bm, mx, wick, gap, age);
  htfSd = new SdEngine(span, cnt, bm, mx, wick, gap, age);
}

// ============================================================================
// DRAW HELPERS
// ============================================================================

function drawChannel(s: i32): void {
  const left = chLeft[s]; const right = chRight[s]; const top = chTop[s]; const bot = chBot[s]; const edge = chEdge[s];
  const mid = (top + bot) * 0.5;
  chMainBox[s].set(left, top, right, bot).fill(fgC(20)).color(CLEAR);
  chUpperBox[s].set(left, top, right, Math.max(bot, top - edge)).fill(bearC(56)).color(CLEAR);
  chLowerBox[s].set(left, Math.min(top, bot + edge), right, bot).fill(bullC(56)).color(CLEAR);
  chMidLine[s].set(left, mid, right, mid).color(fgC(115)).style(LineStyle.Dashed);
}

function deleteChannel(s: i32): void {
  if (chUsed[s] == 1) { chMainBox[s].delete(); chUpperBox[s].delete(); chLowerBox[s].delete(); chMidLine[s].delete(); }
  chUsed[s] = 0; chActive[s] = 0;
}

function drawZone(z: i32): void {
  const dir = czDir[z];
  czBox[z].set(czLeft[z], czTop[z], czRight[z], czBot[z]).fill(dir == 1 ? bullC(33) : bearC(28)).color(CLEAR);
}

function drawSdBox(id: i32, top: f64, bot: f64, start: f64, right: f64, demand: bool, tier: i32, name: string): void {
  const b = sdBoxes[id];
  if (!showSd || isNaN(top) || isNaN(bot) || isNaN(start)) { b.delete(); return; }
  const fillA = tier == 0 ? 41 : tier == 1 ? 28 : 18;
  const edgeA = tier == 0 ? 166 : tier == 1 ? 128 : 89;
  sb_clear(); sb_text(name); sb_text(demand ? " Demand" : " Supply");
  b.set(start, top, right, bot)
    .fill(demand ? bullC(fillA) : bearC(fillA))
    .color(demand ? bullC(edgeA) : bearC(edgeA))
    .border(1.0)
    .text(str_tag_sb)
    .textColor(i32(rgba(255, 255, 255, 180)))
    .fontSize(10)
    .align(ALIGN_RIGHT);
}

// ============================================================================
// onBar
// ============================================================================

function onBar(): void {
  const t = bar.time(); const o = bar.open(); const h = bar.high(); const l = bar.low(); const c = bar.close();
  const v = isNaN(bar.volume()) ? 0.0 : bar.volume();
  const bi = bar.index();
  const g = !confirmedOnly || bar.isClosed();
  if (!isNaN(prevT) && t > prevT && (isNaN(barSec) || t - prevT < barSec)) barSec = t - prevT;
  const width = isNaN(barSec) ? 60.0 : barSec;
  const rightEdge = t + width;

  const r = bi % RING;
  tRing[r] = t; hRing[r] = h; lRing[r] = l; cRing[r] = c;

  // ---------------------------------------------------------------- shared series
  const atrV = atrTa.update(h, l, c);
  const volAvg = volAvgTa.update(v);
  const volumeValid = volAvg > 0.0 && v > volAvg;
  const rsiV = rsiTa.update(c);
  const barRange = h - l;
  const buyFrac = barRange > 0.0 ? Math.max(0.0, Math.min(1.0, (c - l) / barRange)) : (c > o ? 1.0 : c < o ? 0.0 : 0.5);
  const buySum = buySumTa.update(v * buyFrac);
  const sellSum = sellSumTa.update(v - v * buyFrac);
  const bS = isNaN(buySum) ? 0.0 : buySum;
  const sS = isNaN(sellSum) ? 0.0 : sellSum;
  const buyPct = bS + sS > 0.0 ? 100.0 * bS / (bS + sS) : 50.0;
  // the strict half guards a threshold of 50, where both sides would otherwise be true at once
  const flowBull = buyPct >= domThreshold && buyPct > 50.0;
  const flowBear = buyPct <= 100.0 - domThreshold && buyPct < 50.0;

  // ---------------------------------------------------------------- channel volatility states
  const chLowest = chLowestTa.update(l);
  const chHighest = chHighestTa.update(h);
  const chRange = chHighest - chLowest;
  const chNorm = chRange > 0.0 ? (c - chLowest) / chRange : 0.5;
  const chVol = chVolTa.update(chNorm);
  volRing[bi % 128] = chVol;
  let upperState: f64 = NaN;
  let lowerState: f64 = NaN;
  const win = boxLen + 1;
  if (bi + 1 >= win) {
    let hiIdx = bi; let loIdx = bi; let bad = isNaN(chVol);
    for (let j = bi - 1; j >= bi - win + 1 && !bad; j -= 1) {
      const x = volRing[j % 128];
      if (isNaN(x)) { bad = true; break; }
      if (x > volRing[hiIdx % 128]) hiIdx = j;
      if (x < volRing[loIdx % 128]) loIdx = j;
    }
    if (!bad) {
      upperState = (f64(hiIdx - bi) + f64(boxLen)) / f64(imax(boxLen, 1));
      lowerState = (f64(loIdx - bi) + f64(boxLen)) / f64(imax(boxLen, 1));
    }
  }
  const valid = !isNaN(upperState) && !isNaN(lowerState) && !isNaN(prevUpper) && !isNaN(prevLower);
  const resetCross = valid && lowerState > upperState && prevLower <= prevUpper;
  const formationCross = valid && upperState > lowerState && prevUpper <= prevLower;
  prevUpper = upperState; prevLower = lowerState;
  if (resetCross) chResetBar = bi;
  const durRaw = imax(chResetBar >= 0 ? bi - chResetBar : 0, 1);
  const dur = imin(durRaw, 1000);
  const formation = g && formationCross && durRaw > minDuration;
  let channelFormed = false;

  if (formation) {
    let top = -Infinity; let bot = Infinity;
    for (let j = bi - dur + 1; j <= bi; j += 1) {
      if (j < 0) continue;
      top = Math.max(top, hRing[j % RING]);
      bot = Math.min(bot, lRing[j % RING]);
    }
    let overlaps = false;
    for (let s = 0; s < CH_SLOTS; s += 1) if (chActive[s] == 1 && top > chBot[s] && bot < chTop[s]) overlaps = true;
    if (nested || !overlaps) {
      // reuse the oldest slot
      let slot = 0; let oldest = 2147483647;
      for (let s = 0; s < CH_SLOTS; s += 1) {
        if (chUsed[s] == 0) { slot = s; oldest = -1; break; }
        if (chSeq[s] < oldest) { oldest = chSeq[s]; slot = s; }
      }
      deleteChannel(slot);
      chUsed[slot] = 1; chActive[slot] = 1; chSeq[slot] = chSeqCounter; chSeqCounter += 1;
      chLeft[slot] = tRing[imax(bi - dur + 1, 0) % RING]; chRight[slot] = rightEdge;
      chTop[slot] = top; chBot[slot] = bot; chEdge[slot] = isNaN(atrV) ? 0.0 : atrV * 0.5;
      channelFormed = true;
      // too many active channels: drop the oldest active one
      let activeCount = 0;
      for (let s = 0; s < CH_SLOTS; s += 1) if (chActive[s] == 1) activeCount += 1;
      while (activeCount > maxActiveChannels) {
        let os = -1; let oseq = 2147483647;
        for (let s = 0; s < CH_SLOTS; s += 1) if (chActive[s] == 1 && chSeq[s] < oseq) { oseq = chSeq[s]; os = s; }
        if (os < 0) break;
        deleteChannel(os);
        activeCount -= 1;
      }
    }
  }

  // breakout scan
  let bullBreak = false; let bearBreak = false; let breakLevel: f64 = NaN; let oppositeLevel: f64 = NaN; let breakSeq = -1;
  const decision = strongClose ? (o + c) * 0.5 : c;
  for (let s = 0; s < CH_SLOTS; s += 1) {
    if (chActive[s] != 1) continue;
    chRight[s] = rightEdge;
    const up = g && decision > chTop[s];
    const dn = g && decision < chBot[s];
    if (up || dn) {
      bullBreak = bullBreak || up;
      bearBreak = bearBreak || dn;
      if (chSeq[s] > breakSeq) { // the newest broken channel sets the levels
        breakSeq = chSeq[s];
        breakLevel = up ? chTop[s] : chBot[s];
        oppositeLevel = up ? chBot[s] : chTop[s];
      }
      chActive[s] = 0;
      chRight[s] = t;
    }
    if (showChannels) drawChannel(s);
  }

  // ---------------------------------------------------------------- anchored regression
  const rph = regPivotHigh.update(h);
  const rpl = regPivotLow.update(l);
  if (!isNaN(rpl)) { regAnchorBar = bi - regRight; regAnchorPrice = rpl; }
  if (!isNaN(rph)) { regAnchorBar = bi - regRight; regAnchorPrice = rph; }
  let regBull = false; let regBear = false;
  let regSlope: f64 = 0.0; let regIntercept: f64 = c; let regSd: f64 = 0.0; let regN = 0; let regStart = bi;
  if (useReg || showReg) {
    const available = regAnchorBar >= 0 ? bi - regAnchorBar + 1 : 0;
    const n = imin(available, regMaxBars);
    if (n >= 2) {
      const start = bi - n + 1;
      let sumX: f64 = 0.0; let sumX2: f64 = 0.0; let sumY: f64 = 0.0; let sumY2: f64 = 0.0; let sumXY: f64 = 0.0;
      for (let s = 0; s < n; s += 1) {
        const j = start + s;
        const y = j == regAnchorBar ? regAnchorPrice : cRing[j % RING];
        const x = f64(s);
        sumX += x; sumX2 += x * x; sumY += y; sumY2 += y * y; sumXY += x * y;
      }
      const fn = f64(n);
      const den = fn * sumX2 - sumX * sumX;
      regSlope = den != 0.0 ? (fn * sumXY - sumX * sumY) / den : 0.0;
      regIntercept = (sumY - regSlope * sumX) / fn;
      const sse = Math.max(0.0, sumY2 - regIntercept * sumY - regSlope * sumXY);
      regSd = n > 2 ? Math.sqrt(sse / (fn - 2.0)) : 0.0;
      const mid = regIntercept + regSlope * f64(n - 1);
      regBull = regSlope > 0.0 && c >= mid;
      regBear = regSlope < 0.0 && c <= mid;
      regN = n; regStart = start;
    }
  }

  // ---------------------------------------------------------------- chart CISD
  let cisdBull = false; let cisdBear = false;
  if (g) {
    const dir = c >= o ? 1 : -1;
    if (dir != cCurDir) {
      if (cCurDir == 1) { cBullOpen = cCurOpen; cBullStart = cCurStart; cBullHigh = cCurHigh; cBullLen = cCurLen; }
      else if (cCurDir == -1) { cBearOpen = cCurOpen; cBearStart = cCurStart; cBearLow = cCurLow; cBearLen = cCurLen; }
      cCurDir = dir; cCurStart = t; cCurOpen = o; cCurHigh = h; cCurLow = l; cCurLen = 1;
    } else {
      cCurHigh = isNaN(cCurHigh) ? h : Math.max(cCurHigh, h);
      cCurLow = isNaN(cCurLow) ? l : Math.min(cCurLow, l);
      cCurLen += 1;
    }
    let newDir = 0; let zTop: f64 = NaN; let zBot: f64 = NaN; let zLevel: f64 = NaN; let zLeft: f64 = NaN;
    if (dir == 1 && !isNaN(cBearOpen) && c > cBearOpen) {
      if (cBearLen >= minRun) { cisdState = 1; cisdBull = true; newDir = 1; zTop = cBearOpen; zBot = cBearLow; zLevel = cBearOpen; zLeft = cBearStart; }
      cBearOpen = NaN;
    } else if (dir == -1 && !isNaN(cBullOpen) && c < cBullOpen) {
      if (cBullLen >= minRun) { cisdState = -1; cisdBear = true; newDir = -1; zTop = cBullHigh; zBot = cBullOpen; zLevel = cBullOpen; zLeft = cBullStart; }
      cBullOpen = NaN;
    }
    if (newDir != 0 && showCisd) {
      let slot = 0; let oldest = 2147483647;
      for (let z = 0; z < CZ_SLOTS; z += 1) {
        if (czUsed[z] == 0) { slot = z; break; }
        if (czSeq[z] < oldest) { oldest = czSeq[z]; slot = z; }
      }
      czUsed[slot] = 1; czActive[slot] = 1; czSeq[slot] = czSeqCounter; czSeqCounter += 1;
      czLeft[slot] = zLeft; czRight[slot] = rightEdge; czTop[slot] = zTop; czBot[slot] = zBot; czLevel[slot] = zLevel; czDir[slot] = newDir;
    }
    for (let z = 0; z < CZ_SLOTS; z += 1) {
      if (czActive[z] != 1) continue;
      const invalid = (czDir[z] == 1 && c < czLevel[z]) || (czDir[z] == -1 && c > czLevel[z]);
      if (invalid) { czActive[z] = 0; czRight[z] = t; }
    }
  }
  // too many active zones: the oldest active one stops extending
  let activeZones = 0;
  for (let z = 0; z < CZ_SLOTS; z += 1) if (czActive[z] == 1) activeZones += 1;
  while (activeZones > maxActiveZones) {
    let oz = -1; let oseq = 2147483647;
    for (let z = 0; z < CZ_SLOTS; z += 1) if (czActive[z] == 1 && czSeq[z] < oseq) { oseq = czSeq[z]; oz = z; }
    if (oz < 0) break;
    czActive[oz] = 0; czRight[oz] = t; activeZones -= 1;
  }
  for (let z = 0; z < CZ_SLOTS; z += 1) {
    if (czUsed[z] != 1) continue;
    if (czActive[z] == 1) czRight[z] = rightEdge;
    if (showCisd) drawZone(z);
  }

  // ---------------------------------------------------------------- swing structure
  const sph = swPivotHigh.update(h);
  const spl = swPivotLow.update(l);
  let bosBull = false; let bosBear = false;
  const pivotT = tRing[imax(bi - swingLen, 0) % RING];
  if (g) {
    if (!isNaN(sph)) { sLastHigh = sph; sLastHighT = pivotT; sHighCrossed = false; }
    if (!isNaN(spl)) { sLastLow = spl; sLastLowT = pivotT; sLowCrossed = false; }
    if (!sHighCrossed && !isNaN(sLastHigh) && c > sLastHigh) { sHighCrossed = true; bosBull = true; swingTrend = 1; }
    if (!sLowCrossed && !isNaN(sLastLow) && c < sLastLow) { sLowCrossed = true; bosBear = true; swingTrend = -1; }
  }
  if (showSwings && !sHighCrossed && !isNaN(sLastHigh)) shLine.set(sLastHighT, sLastHigh, rightEdge, sLastHigh).color(structC(255)).width(1);
  else shLine.delete();
  if (showSwings && !sLowCrossed && !isNaN(sLastLow)) slLine.set(sLastLowT, sLastLow, rightEdge, sLastLow).color(structC(255)).width(1);
  else slLine.delete();

  // ---------------------------------------------------------------- confirmed HTF / MTF (fold the chart's bars)
  const htfSecs = tfSeconds(htfChoice, 0);
  const mtfSecs = tfSeconds(mtfChoice, 1);
  const htfIsHigher = !isNaN(barSec) && htfSecs > barSec;
  const mtfIsHigher = !isNaN(barSec) && mtfSecs > barSec;
  if (htfFold.update(t, o, h, l, c)) {
    htfCisdEng.update(htfFold.co, htfFold.cc);
    htfSd.update(htfFold.co, htfFold.ch, htfFold.cl, htfFold.cc, htfFold.ct);
  }
  if (mtfFold.update(t, o, h, l, c)) {
    mtfCisdEng.update(mtfFold.co, mtfFold.cc);
    mtfSd.update(mtfFold.co, mtfFold.ch, mtfFold.cl, mtfFold.cc, mtfFold.ct);
  }
  const htfCisd = htfIsHigher ? htfCisdEng.state : 0;
  const mtfCisd = mtfIsHigher ? mtfCisdEng.state : 0;

  // ---------------------------------------------------------------- supply / demand
  chartSd.update(o, h, l, c, t);
  chartView.evaluate(chartSd, true, h, l, prevLow, prevHigh);
  mtfView.evaluate(mtfSd, mtfIsHigher, h, l, prevLow, prevHigh);
  htfView.evaluate(htfSd, htfIsHigher, h, l, prevLow, prevHigh);
  const inDemand = chartView.demandTouch || mtfView.demandTouch || htfView.demandTouch;
  const inSupply = chartView.supplyTouch || mtfView.supplyTouch || htfView.supplyTouch;
  const demandRetest = g && (chartView.demandRetest || mtfView.demandRetest || htfView.demandRetest);
  const supplyRetest = g && (chartView.supplyRetest || mtfView.supplyRetest || htfView.supplyRetest);
  const supplyBroke = g && (chartView.supplyBroke || mtfView.supplyBroke || htfView.supplyBroke);
  const demandBroke = g && (chartView.demandBroke || mtfView.demandBroke || htfView.demandBroke);
  if (demandRetest) lastDemand = bi;
  if (supplyRetest) lastSupply = bi;

  // ---------------------------------------------------------------- sweeps / displacement
  if (!isNaN(sph)) { swHigh = sph; swHighActive = true; }
  if (!isNaN(spl)) { swLow = spl; swLowActive = true; }
  const sweepHigh = g && swHighActive && h > swHigh && c < swHigh;
  const sweepLow = g && swLowActive && l < swLow && c > swLow;
  // a level is consumed once swept or accepted through, so it cannot fire repeatedly
  if (g) {
    if (sweepHigh || (swHighActive && c > swHigh)) swHighActive = false;
    if (sweepLow || (swLowActive && c < swLow)) swLowActive = false;
  }
  const bigBody = !isNaN(atrV) && Math.abs(c - o) > atrV * dispMult;
  const dispBull = g && bigBody && c > o;
  const dispBear = g && bigBody && c < o;
  if (sweepLow) lastBullSweep = bi;
  if (sweepHigh) lastBearSweep = bi;
  if (dispBull) lastBullDisp = bi;
  if (dispBear) lastBearDisp = bi;

  // ---------------------------------------------------------------- ANOVA variance regime
  const m1 = anovaAvg1.update(prevClose); const m2 = anovaAvg2.update(prevLow); const m3 = anovaAvg3.update(prevHigh);
  const sd1 = anovaSd1.update(prevClose); const sd2 = anovaSd2.update(prevLow); const sd3 = anovaSd3.update(prevHigh);
  const fl = f64(anovaLen);
  // population stdev squared times n is the group sum of squares; within-group df is 3 * (n - 1)
  const within = (sd1 * sd1 + sd2 * sd2 + sd3 * sd3) * fl;
  const meanWithin = within / Math.max(fl * 3.0 - 3.0, 1.0);
  const tot = (m1 + m2 + m3) / 3.0;
  const between = fl * ((m1 - tot) * (m1 - tot) + (m2 - tot) * (m2 - tot) + (m3 - tot) * (m3 - tot)) / 2.0;
  const anovaRaw = isNaN(meanWithin) ? NaN : (meanWithin != 0.0 ? between / meanWithin : 0.0);
  const anovaMean = anovaMeanTa.update(anovaRaw);
  const anovaDev = anovaDevTa.update(anovaRaw);
  const anovaZ = anovaDev > 0.0 ? (anovaRaw - anovaMean) / anovaDev : 0.0;
  const varianceRegime = Math.abs(anovaZ) >= anovaZMin;

  // ---------------------------------------------------------------- confluence score
  const useHtfEff = useHtf && htfIsHigher;
  const useMtfEff = useMtf && mtfIsHigher;
  let maximumScore = wBase;
  if (useReg) maximumScore += wReg;
  if (useCisd) maximumScore += wCisd;
  if (useSwing) maximumScore += wSwing;
  if (useHtfEff) maximumScore += wHtf;
  if (useMtfEff) maximumScore += wMtf;
  if (useFlow) maximumScore += wFlow;
  if (useVolume) maximumScore += wVolume;
  if (useRsi) maximumScore += wRsi;
  if (useVariance) maximumScore += wVariance;
  if (useSweep) maximumScore += wSweep;
  if (useDisp) maximumScore += wDisp;
  if (useSd) maximumScore += wSd;
  let enabledFactors = 0;
  if (useReg) enabledFactors += 1; if (useCisd) enabledFactors += 1; if (useSwing) enabledFactors += 1;
  if (useHtfEff) enabledFactors += 1; if (useMtfEff) enabledFactors += 1; if (useFlow) enabledFactors += 1;
  if (useVolume) enabledFactors += 1; if (useRsi) enabledFactors += 1; if (useVariance) enabledFactors += 1;
  if (useSweep) enabledFactors += 1; if (useDisp) enabledFactors += 1; if (useSd) enabledFactors += 1;

  const demandRecent = recent(lastDemand, bi, sdMemory);
  const supplyRecent = recent(lastSupply, bi, sdMemory);
  let bullEarned = wBase; let bearEarned = wBase; let bullFactors = 0; let bearFactors = 0;
  if (useReg && regBull) { bullEarned += wReg; bullFactors += 1; }
  if (useReg && regBear) { bearEarned += wReg; bearFactors += 1; }
  if (useCisd && cisdState == 1) { bullEarned += wCisd; bullFactors += 1; }
  if (useCisd && cisdState == -1) { bearEarned += wCisd; bearFactors += 1; }
  if (useSwing && swingTrend == 1) { bullEarned += wSwing; bullFactors += 1; }
  if (useSwing && swingTrend == -1) { bearEarned += wSwing; bearFactors += 1; }
  if (useHtfEff && htfCisd == 1) { bullEarned += wHtf; bullFactors += 1; }
  if (useHtfEff && htfCisd == -1) { bearEarned += wHtf; bearFactors += 1; }
  if (useMtfEff && mtfCisd == 1) { bullEarned += wMtf; bullFactors += 1; }
  if (useMtfEff && mtfCisd == -1) { bearEarned += wMtf; bearFactors += 1; }
  if (useFlow && flowBull) { bullEarned += wFlow; bullFactors += 1; }
  if (useFlow && flowBear) { bearEarned += wFlow; bearFactors += 1; }
  if (useVolume && volumeValid) { bullEarned += wVolume; bullFactors += 1; bearEarned += wVolume; bearFactors += 1; }
  if (useRsi && rsiV > 50.0) { bullEarned += wRsi; bullFactors += 1; }
  if (useRsi && rsiV < 50.0) { bearEarned += wRsi; bearFactors += 1; }
  if (useVariance && varianceRegime) { bullEarned += wVariance; bullFactors += 1; bearEarned += wVariance; bearFactors += 1; }
  if (useSweep && recent(lastBullSweep, bi, eventMemory)) { bullEarned += wSweep; bullFactors += 1; }
  if (useSweep && recent(lastBearSweep, bi, eventMemory)) { bearEarned += wSweep; bearFactors += 1; }
  if (useDisp && recent(lastBullDisp, bi, eventMemory)) { bullEarned += wDisp; bullFactors += 1; }
  if (useDisp && recent(lastBearDisp, bi, eventMemory)) { bearEarned += wDisp; bearFactors += 1; }
  if (useSd && demandRecent) { bullEarned += wSd; bullFactors += 1; }
  if (useSd && supplyRecent) { bearEarned += wSd; bearFactors += 1; }
  const bullScore = maximumScore > 0.0 ? Math.min(100.0, 100.0 * bullEarned / maximumScore) : 0.0;
  const bearScore = maximumScore > 0.0 ? Math.min(100.0, 100.0 * bearEarned / maximumScore) : 0.0;

  // ---------------------------------------------------------------- setup state machine
  if (bullBreak && !bearBreak) {
    armedDir = 1; armedUntil = bi + confirmWindow; armedBar = bi; armedLevel = breakLevel; armedOpposite = oppositeLevel;
  } else if (bearBreak && !bullBreak) {
    armedDir = -1; armedUntil = bi + confirmWindow; armedBar = bi; armedLevel = breakLevel; armedOpposite = oppositeLevel;
  }
  // a close back through the broken edge means the breakout failed before it confirmed
  const setupFailed = cancelOnReentry && g && armedDir != 0 && !isNaN(armedLevel) && armedBar >= 0 && bi > armedBar &&
    ((armedDir == 1 && c < armedLevel) || (armedDir == -1 && c > armedLevel));
  if (setupFailed) { armedDir = 0; armedUntil = -1; }
  const bullHtfOk = !blockHtfConflict || !useHtfEff || htfCisd >= 0;
  const bearHtfOk = !blockHtfConflict || !useHtfEff || htfCisd <= 0;
  const cooldownDone = bi - lastSignalBar > cooldown;
  const bullSignal = g && armedDir == 1 && bi <= armedUntil && bullScore >= minScore && cooldownDone && bullHtfOk;
  const bearSignal = g && armedDir == -1 && bi <= armedUntil && bearScore >= minScore && cooldownDone && bearHtfOk;
  if (bullSignal || bearSignal) { lastSignalBar = bi; armedDir = 0; armedUntil = -1; lastSignalDir = bullSignal ? 1 : -1; lastSignalBarShown = bi; }
  if (armedDir != 0 && bi > armedUntil) { armedDir = 0; armedUntil = -1; }

  // ---------------------------------------------------------------- risk map and signal label
  if (bullSignal || bearSignal) {
    const dir = bullSignal ? 1 : -1;
    const fd = f64(dir);
    const sigFill = dir == 1 ? bullC(255) : bearC(255);
    const entry = c;
    const a = isNaN(atrV) ? 0.0 : atrV;
    const atrStop = entry - fd * a * stopAtr;
    const edgeStop = isNaN(armedLevel) ? atrStop : armedLevel - fd * a * edgeBuffer;
    const farStop = isNaN(armedOpposite) ? atrStop : armedOpposite - fd * a * edgeBuffer;
    let stop = stopMode == 1 ? edgeStop : stopMode == 2 ? farStop : atrStop;
    // a structural level can sit on the wrong side of a late entry, which would invert the risk
    if ((dir == 1 && stop >= entry) || (dir == -1 && stop <= entry)) stop = atrStop;
    const risk = Math.abs(entry - stop);
    const step = targetMode == 1 ? risk * targetR : a * targetAtr;
    const s = tmCursor; tmCursor = (tmCursor + 1) % TM_SLOTS;
    const xEnd = t + width * f64(projectionBars);

    if (showTargets && risk > 0.0) {
      tmRisk[s].set(t, Math.max(entry, stop), xEnd, Math.min(entry, stop)).fill(bearC(26)).color(bearC(115)).border(1.0);
      tmEntry[s].set(t, entry, xEnd, entry).color(dir == 1 ? bullC(217) : bearC(217)).width(2);
      tmStop[s].set(t, stop, xEnd, stop).color(bearC(140)).width(1);
      sb_clear(); sb_text("Entry "); sb_auto(entry);
      tmLabel[s * 6].set(xEnd, entry).text(str_tag_sb).style(LabelStyle.Plain).color(sigFill).align(ALIGN_LEFT);
      sb_clear(); sb_text("Stop "); sb_auto(stop); sb_text("   1R = "); sb_auto(risk);
      tmLabel[s * 6 + 1].set(xEnd, stop).text(str_tag_sb).style(LabelStyle.Plain).color(bearC(255)).align(ALIGN_LEFT);
      for (let k = 0; k < 4; k += 1) {
        const tb = tmTBox[s * 4 + k];
        const tl = tmTLine[s * 4 + k];
        const lb = tmLabel[s * 6 + 2 + k];
        if (k >= targetCount) { tb.delete(); tl.delete(); lb.delete(); continue; }
        const prevTarget = entry + fd * step * f64(k);
        const target = entry + fd * step * f64(k + 1);
        const fillA = 31 - imin((k + 1) * 5, 20);
        tb.set(t, Math.max(prevTarget, target), xEnd, Math.min(prevTarget, target)).fill(dir == 1 ? bullC(fillA) : bearC(fillA)).color(CLEAR);
        tl.set(t, target, xEnd, target).color(dir == 1 ? bullC(204 - k * 25) : bearC(204 - k * 25)).width(1);
        sb_clear(); sb_text("T"); sb_int(i64(k + 1)); sb_text("  "); sb_auto(target); sb_text("   "); sb_f64(step * f64(k + 1) / risk, 1); sb_text("R");
        lb.set(xEnd, target).text(str_tag_sb).style(LabelStyle.Plain).color(sigFill).align(ALIGN_LEFT);
      }
    }

    if (showSignals && showSignalLabels) {
      const score = dir == 1 ? bullScore : bearScore;
      const factors = dir == 1 ? bullFactors : bearFactors;
      sb_clear(); sb_text(dir == 1 ? "LONG " : "SHORT "); sb_f64(score, 0); sb_text("%   "); sb_int(i64(factors)); sb_text("/"); sb_int(i64(enabledFactors));
      sigLabel[s].set(t, dir == 1 ? l : h).text(str_tag_sb)
        .style(dir == 1 ? LabelStyle.PointerUp : LabelStyle.PointerDown)
        .fill(sigFill)
        .color(WHITE);
    }
  }

  // ---------------------------------------------------------------- outputs and gates
  out_bull_score(bullScore);
  out_bear_score(bearScore);
  out_anova_zscore(anovaZ);
  out_long_mark(l); out_short_mark(h);
  out_set_bull_mark(l); out_set_bear_mark(h); out_cancel_mark(h);
  out_sweep_hi_mark(h); out_sweep_lo_mark(l);
  out_disp_bull_mark(l); out_disp_bear_mark(h);
  out_demand_retest_mark(l); out_supply_retest_mark(h);
  out_supply_break_mark(l); out_demand_break_mark(h);
  out_bos_bull_mark(l); out_bos_bear_mark(h);
  out_cisd_bull_mark(l); out_cisd_bear_mark(h);

  out_bull_signal(showSignals && bullSignal ? 1.0 : 0.0);
  out_bear_signal(showSignals && bearSignal ? 1.0 : 0.0);
  out_set_bull(showSetupMarks && bullBreak ? 1.0 : 0.0);
  out_set_bear(showSetupMarks && bearBreak ? 1.0 : 0.0);
  out_setup_cancelled(showSetupMarks && setupFailed ? 1.0 : 0.0);
  out_sweep_high(showSweeps && sweepHigh ? 1.0 : 0.0);
  out_sweep_low(showSweeps && sweepLow ? 1.0 : 0.0);
  out_disp_bull(showDisp && dispBull ? 1.0 : 0.0);
  out_disp_bear(showDisp && dispBear ? 1.0 : 0.0);
  out_demand_retest(showSdRetests && demandRetest ? 1.0 : 0.0);
  out_supply_retest(showSdRetests && supplyRetest ? 1.0 : 0.0);
  out_supply_break(showSdBreaks && supplyBroke ? 1.0 : 0.0);
  out_demand_break(showSdBreaks && demandBroke ? 1.0 : 0.0);
  out_bos_bull(showStructureBreaks && bosBull ? 1.0 : 0.0);
  out_bos_bear(showStructureBreaks && bosBear ? 1.0 : 0.0);
  out_cisd_bull(showStructureBreaks && cisdBull ? 1.0 : 0.0);
  out_cisd_bear(showStructureBreaks && cisdBear ? 1.0 : 0.0);
  out_channel_formed(channelFormed ? 1.0 : 0.0);

  const tintKind = bullSignal ? 0.0 : bearSignal ? 1.0 : armedDir == 1 ? 2.0 : armedDir == -1 ? 3.0 : -1.0;
  out_tint_on(highlightBars && tintKind >= 0.0 ? 1.0 : 0.0);
  out_tint_kind(tintKind < 0.0 ? 0.0 : tintKind);

  // ---------------------------------------------------------------- newest bar: regression, zones, dashboard
  if (bar.isLast()) {
    if (showReg && regN >= 2) {
      const x1 = tRing[regStart % RING];
      const y1 = regIntercept;
      const y2 = regIntercept + regSlope * f64(regN - 1);
      const off = regWidth * regSd;
      const up = regSlope >= 0.0;
      regLines[0].set(x1, y1 + off, t, y2 + off).color(up ? bullC(191) : bearC(191)).width(1);
      regLines[1].set(x1, y1, t, y2).color(up ? bullC(128) : bearC(128)).width(1).style(LineStyle.Dashed);
      regLines[2].set(x1, y1 - off, t, y2 - off).color(up ? bullC(191) : bearC(191)).width(1);
    } else {
      regLines[0].delete(); regLines[1].delete(); regLines[2].delete();
    }

    const zoneRight = t + width * 15.0;
    drawSdBox(0, chartSd.dTop, chartSd.dBot, chartSd.dStart, zoneRight, true, 0, "Chart");
    drawSdBox(1, chartSd.sTop, chartSd.sBot, chartSd.sStart, zoneRight, false, 0, "Chart");
    drawSdBox(2, mtfIsHigher ? mtfSd.dTop : NaN, mtfSd.dBot, mtfSd.dStart, zoneRight, true, 1, tfWordMtf(mtfChoice));
    drawSdBox(3, mtfIsHigher ? mtfSd.sTop : NaN, mtfSd.sBot, mtfSd.sStart, zoneRight, false, 1, tfWordMtf(mtfChoice));
    drawSdBox(4, htfIsHigher ? htfSd.dTop : NaN, htfSd.dBot, htfSd.dStart, zoneRight, true, 2, tfWordHtf(htfChoice));
    drawSdBox(5, htfIsHigher ? htfSd.sTop : NaN, htfSd.sBot, htfSd.sStart, zoneRight, false, 2, tfWordHtf(htfChoice));

    if (showDash) {
      const factorDiff = bullFactors - bearFactors;
      const meterScore = armedDir == 1 ? bullScore : armedDir == -1 ? bearScore : Math.max(bullScore, bearScore);
      const meterFactors = armedDir == 1 ? bullFactors : armedDir == -1 ? bearFactors : imax(bullFactors, bearFactors);

      str_k0("BREAKOUT CONFLUENCE");
      sb_clear(); sb_text(factorDiff > 0 ? "▲" : factorDiff < 0 ? "▼" : "■"); str_v0_sb();

      str_k1("Bias");
      str_v1(factorDiff >= 3 ? "Strong bull" : factorDiff > 0 ? "Bull lean" : factorDiff <= -3 ? "Strong bear" : factorDiff < 0 ? "Bear lean" : "Mixed");

      str_k2("Setup");
      sb_clear();
      sb_text(armedDir == 1 ? "Bull armed" : armedDir == -1 ? "Bear armed" : "Idle");
      if (armedDir != 0 && armedUntil >= 0) { sb_text("   "); sb_int(i64(imax(armedUntil - bi, 0))); sb_text(" left"); }
      str_v2_sb();

      str_k3("Score");
      sb_clear(); sbMeter(meterScore); sb_f64(meterScore, 0); sb_text("% / "); sb_f64(minScore, 0); sb_text("%"); str_v3_sb();

      str_k4("Factors");
      sb_clear();
      if (enabledFactors > 0) sbMeter(100.0 * f64(meterFactors) / f64(enabledFactors));
      sb_int(i64(meterFactors)); sb_text(" of "); sb_int(i64(enabledFactors)); str_v4_sb();

      str_k5("Channels");
      let activeCh = 0;
      for (let s2 = 0; s2 < CH_SLOTS; s2 += 1) if (chActive[s2] == 1) activeCh += 1;
      sb_clear(); sb_int(i64(activeCh)); sb_text(" active"); str_v5_sb();

      str_k6("Regression");
      str_v6(!(useReg || showReg) ? "Off" : regBull ? "Bull" : regBear ? "Bear" : "Neutral");

      str_k7("CISD / Swing");
      sb_clear(); sb_text(biasWord(cisdState)); sb_text(" / "); sb_text(biasWord(swingTrend)); str_v7_sb();

      str_k8("HTF / MTF");
      sb_clear();
      sb_text(tfWordHtf(htfChoice)); sb_text(" "); sb_text(htfIsHigher ? biasWord(htfCisd) : "n/a");
      sb_text(" / ");
      sb_text(tfWordMtf(mtfChoice)); sb_text(" "); sb_text(mtfIsHigher ? biasWord(mtfCisd) : "n/a");
      str_v8_sb();

      str_k9("Est. flow");
      sb_clear(); sbMeter(buyPct); sb_text("B "); sb_f64(buyPct, 0); sb_text("%"); str_v9_sb();

      str_k10("Volume / RSI");
      sb_clear(); sb_text(volumeValid ? "High" : "Low"); sb_text(" / RSI "); sb_f64(isNaN(rsiV) ? 0.0 : rsiV, 1); str_v10_sb();

      str_k11("Supply / Demand");
      str_v11(demandRecent ? "Demand retest" : supplyRecent ? "Supply retest" : inDemand ? "In demand" : inSupply ? "In supply" : "No retest");

      str_k12("Signal");
      sb_clear();
      if (bullSignal) { sb_text("LONG "); sb_f64(bullScore, 0); sb_text("%"); }
      else if (bearSignal) { sb_text("SHORT "); sb_f64(bearScore, 0); sb_text("%"); }
      else if (setupFailed) sb_text("Setup cancelled");
      else if (lastSignalBarShown >= 0) { sb_text(lastSignalDir == 1 ? "Last LONG " : "Last SHORT "); sb_int(i64(bi - lastSignalBarShown)); sb_text(" bars ago"); }
      else sb_text("Waiting");
      str_v12_sb();
    }
  }

  prevT = t; prevClose = c; prevLow = l; prevHigh = h;
}
