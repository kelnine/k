//@lang=wrun-ts
// ============================================================================
//  AIO Trading Suite [K] - OpenMarket (wrun) Edition v1.0
//
//  Hand port of the TradingView Pine v6 "AIO Trading Suite [K] - Performance
//  Edition" to OpenMarket's wrun language (TypeScript syntax, AssemblyScript).
//  Modules: MTF trend dashboard, FVG zones, three 15m opening ranges
//  (London / New York / CME Globex), EMA 9/20, auto trendlines, 4H supply &
//  demand zones and the EMA 200 high/close ribbon.
//  Not ported: the volume profile (OpenMarket has native profiles) and the
//  Pine alert() switchboard (every event is a declared alert below instead).
//
//  STATUS: written against the published wrun documentation and type-checked
//  locally with AssemblyScript against stand-ins for the wrun kit. It has NOT
//  been compiled by OpenMarket's editor or run on a chart by the author.
//  pine/REPORT.md section 9 lists every difference from the Pine version.
//
//  No repainting: wrun hands onBar() one bar at a time, so nothing can read a
//  later bar. Higher-timeframe values come from CLOSED candles only (candles
//  streams), the same values the Pine version reads with [1] + lookahead_on.
// ============================================================================

chart.interval_sec();

// ---------------------------------------------------------------------------
//  SETTINGS
// ---------------------------------------------------------------------------
section("1 - MTF Trend Dashboard");
param.bool("mtf_on", true, { label: "Enable MTF trend dashboard" });
param.choice("mtf_method", ["Structure", "EMA"], "Structure", { label: "Trend method", hint: "Structure: bullish after a close above the last swing high, bearish after a close below the last swing low. EMA: fast EMA above slow EMA." });
param.int("swing_len", 5, { min: 1, max: 50, label: "Swing length (Structure)" });
param.int("mtf_ema_fast", 9, { min: 1, max: 200, label: "Fast EMA" });
param.int("mtf_ema_slow", 21, { min: 2, max: 400, label: "Slow EMA" });
param.bool("row_1m", true, { label: "Row 1m" });
param.bool("row_3m", true, { label: "Row 3m" });
param.bool("row_5m", true, { label: "Row 5m" });
param.bool("row_15m", true, { label: "Row 15m" });
param.bool("row_1h", true, { label: "Row 1H" });
param.bool("row_4h", true, { label: "Row 4H" });
param.bool("row_1d", true, { label: "Row 1D" });
param.bool("row_1w", true, { label: "Row 1W" });

section("2 - FVG Zones");
param.bool("show_fvg", true, { label: "Show fair value gaps" });
param.number("fvg_min_atr", 0.25, { min: 0.0, max: 5.0, step: 0.05, label: "Min gap size (x ATR 14)" });
param.int("fvg_max", 10, { min: 1, max: 50, label: "Max active zones", hint: "Basic Lite caps this at 5." });
param.choice("fvg_mitig", ["Wick", "Close"], "Wick", { label: "Mitigated when" });
param.bool("fvg_keep", false, { label: "Keep mitigated zones on chart", hint: "Ignored in Basic Lite." });
param.int("fvg_keep_n", 10, { min: 1, max: 40, label: "Mitigated zones kept (max)" });
param.bool("fvg_mid", true, { label: "Show 50% line" });
param.int("fvg_extend", 15, { min: 0, max: 200, label: "Extend right (bars)" });
param.color("fvg_bull_col", "#E8622C", { label: "Bullish fill" });
param.color("fvg_bear_col", "#1E1E1E", { label: "Bearish fill" });
param.color("fvg_border_col", "#000000", { label: "Border" });
param.color("fvg_mid_col", "#000000", { label: "50% line" });

section("4 - Opening Range Breakouts");
param.bool("orb_lon_on", true, { label: "London" });
param.color("orb_lon_col", "#AB47BC", { label: "London colour" });
param.session("orb_lon_range", "03:00-03:15", { tz: "America/New_York", label: "London range", hint: "For the actual London open pick 08:00-08:15 and the Europe/London zone." });
param.session("orb_lon_active", "03:00-09:30", { tz: "America/New_York", label: "London levels active" });
param.bool("orb_ny_on", true, { label: "New York" });
param.color("orb_ny_col", "#42A5F5", { label: "New York colour" });
param.session("orb_ny_range", "09:30-09:45", { tz: "America/New_York", label: "New York range" });
param.session("orb_ny_active", "09:30-16:00", { tz: "America/New_York", label: "New York levels active" });
param.bool("orb_glx_on", true, { label: "CME Globex" });
param.color("orb_glx_col", "#FFB300", { label: "Globex colour" });
param.session("orb_glx_range", "18:00-18:15", { tz: "America/New_York", label: "Globex range" });
param.session("orb_glx_active", "18:00-03:00", { tz: "America/New_York", label: "Globex levels active" });
param.bool("orb_signals", true, { label: "Breakout signals", hint: "First candle close outside the completed range; one long and one short per range." });
param.bool("orb_filter", true, { label: "Only in the direction of the 9/20 EMAs" });
param.bool("orb_retest", true, { label: "Retest confirmation" });
param.number("orb_rt_tol", 0.10, { min: 0.0, max: 1.0, step: 0.05, label: "Retest tolerance (x ATR 14)" });
param.bool("orb_require_full", true, { label: "Require complete range data" });
param.bool("orb_box", true, { label: "Range box" });
param.bool("orb_mid", true, { label: "Midpoint" });
param.bool("orb_labels", true, { label: "Level labels" });
param.bool("orb_markers", true, { label: "Signal markers" });
param.int("orb_ext", 5, { min: 0, max: 50, label: "Extend active levels past last bar" });
param.int("orb_hist", 2, { min: 0, max: 10, label: "Historical ranges kept (per ORB)", hint: "Clean Mode and Basic Lite force 0." });

section("5 - EMA 9/20");
param.bool("show_ema", true, { label: "Show EMAs" });
param.int("fast_len", 9, { min: 1, max: 500, label: "Fast" });
param.color("fast_col", "#00bcd4", { label: "Fast colour" });
param.int("slow_len", 20, { min: 1, max: 500, label: "Slow" });
param.color("slow_col", "#ffeb3b", { label: "Slow colour" });
param.bool("ema_fill", true, { label: "Trend fill between EMAs" });

section("6 - Auto Trendlines");
param.bool("tl_on", true, { label: "Enable auto trendlines" });
param.int("pivot_len", 8, { min: 2, max: 60, label: "Pivot length (swing sensitivity)" });
param.bool("auto_adapt", true, { label: "Auto-adapt pivot length to timeframe" });
param.int("min_touches", 2, { min: 2, max: 6, label: "Minimum touches" });
param.int("max_per_side", 3, { min: 1, max: 8, label: "Maximum active trendlines (per side)" });
param.int("max_analyze", 400, { min: 80, max: 1000, label: "Maximum bars to analyze" });
param.int("min_pivot_dist", 10, { min: 2, max: 300, label: "Minimum distance between pivots (bars)" });
param.number("strong_thr", 60.0, { min: 10.0, max: 100.0, step: 1.0, label: "Strength threshold (Strong)" });
param.number("min_score", 35.0, { min: 0.0, max: 100.0, step: 1.0, label: "Minimum score to keep a line" });
param.number("tol_atr", 0.35, { min: 0.05, max: 2.0, step: 0.05, label: "Touch tolerance (ATR x)" });
param.int("pair_depth", 6, { min: 2, max: 14, label: "Anchor pairing depth" });
param.int("max_viol", 1, { min: 0, max: 6, label: "Max allowed violations" });
param.choice("slope_mode", ["Classic", "Any Slope"], "Classic", { label: "Slope filter" });

section("6b - Trendline Breakouts & Filters");
param.choice("break_mode", ["Aggressive", "Confirmed"], "Confirmed", { label: "Breakout mode" });
param.bool("require_close", true, { label: "Candle close confirmation" });
param.bool("second_conf", false, { label: "Second-candle confirmation" });
param.bool("enable_retest", true, { label: "Retest detection" });
param.number("retest_tol", 0.30, { min: 0.05, max: 2.0, step: 0.05, label: "Retest tolerance (ATR x)" });
param.int("retest_window", 30, { min: 3, max: 200, label: "Retest window (bars)" });
param.bool("use_atr_f", true, { label: "ATR breakout distance filter" });
param.number("atr_break", 0.25, { min: 0.0, max: 3.0, step: 0.05, label: "ATR distance (x ATR)" });
param.bool("use_vol_f", false, { label: "Volume confirmation filter" });
param.number("vol_mult", 1.2, { min: 0.5, max: 5.0, step: 0.1, label: "Volume > SMA x" });
param.int("vol_len", 20, { min: 2, max: 200, label: "Volume SMA length" });
param.bool("use_body_f", true, { label: "Minimum candle body filter" });
param.number("min_body", 0.25, { min: 0.0, max: 3.0, step: 0.05, label: "Min body (x ATR)" });
param.bool("use_ema_f", false, { label: "EMA trend direction filter" });

section("6c - Trendline Display");
param.bool("show_res", true, { label: "Resistance trendlines" });
param.bool("show_sup", true, { label: "Support trendlines" });
param.choice("broken_policy", ["Hide", "Keep", "Keep most recent"], "Keep most recent", { label: "Broken trendlines" });
param.int("keep_broken_n", 2, { min: 1, max: 8, label: "Keep N most recent broken" });
param.bool("show_brk_lbl", true, { label: "Breakout labels" });
param.bool("show_rt_lbl", true, { label: "Retest labels" });
param.bool("tl_clean", false, { label: "Trendline clean mode (best S/R + active setup only)", hint: "Also forced on by Clean Mode and Basic Lite." });
param.int("tl_extend", 8, { min: 0, max: 100, label: "Project active lines forward (bars)" });
param.color("res_col", "#ef5350", { label: "Resistance" });
param.color("sup_col", "#26a69a", { label: "Support" });
param.color("broken_col", "#787b86", { label: "Broken" });
param.bool("show_e9", false, { label: "Plot EMA 9" });
param.bool("show_e21", false, { label: "Plot EMA 21" });
param.bool("show_e50", false, { label: "Plot EMA 50" });
param.bool("show_e200", false, { label: "Plot EMA 200" });

section("7 - 4H Supply & Demand");
param.bool("sd_on", true, { label: "Enable 4H supply & demand zones", hint: "Price-action estimates built from CLOSED 4H candles only." });
param.int("sd_atr_len", 14, { min: 2, max: 100, label: "4H ATR length" });
param.number("sd_disp", 1.5, { min: 0.5, max: 5.0, step: 0.1, label: "Displacement body >= x ATR" });
param.bool("sd_bos", true, { label: "Displacement must break structure" });
param.int("sd_bos_len", 10, { min: 2, max: 50, label: "Structure lookback (4H candles)" });
param.int("sd_base_max", 3, { min: 1, max: 5, label: "Max base candles" });
param.number("sd_base_body", 0.6, { min: 0.1, max: 2.0, step: 0.05, label: "Base candle body <= x ATR" });
param.bool("sd_req_base", false, { label: "Require a base" });
param.choice("sd_prox", ["Body", "Wick"], "Body", { label: "Proximal edge" });
param.number("sd_max_h", 2.0, { min: 0.2, max: 6.0, step: 0.1, label: "Max zone height (x ATR)" });
param.choice("sd_invalid", ["4H close", "Wick"], "4H close", { label: "Invalidate on" });
param.int("sd_show_n", 2, { min: 0, max: 4, label: "Zones shown per side (nearest)" });
param.int("sd_track", 8, { min: 2, max: 20, label: "Zones tracked per side" });
param.bool("sd_show_inv", false, { label: "Show last invalidated zone (grey)" });
param.int("sd_ext", 20, { min: 0, max: 200, label: "Extend right (bars)" });
param.color("sd_dem_col", "#26A69A", { label: "Buy zone" });
param.color("sd_sup_col", "#EF5350", { label: "Sell zone" });
param.int("sd_fill_t", 82, { min: 50, max: 95, label: "Fill transparency" });

section("8 - EMA 200 Ribbon");
param.bool("rib_on", true, { label: "Enable EMA high/close ribbon", hint: "Approximation of 'PB-EMA 200 high close': band between EMA(high) and EMA(close)." });
param.int("rib_len", 200, { min: 2, max: 1000, label: "EMA period" });
param.choice("rib_rule", ["Close beyond band (hold inside)", "Close vs EMA(close)", "EMA(close) slope"], "Close beyond band (hold inside)", { label: "Colour rule" });
param.color("rib_bull", "#4CAF50", { label: "Bullish" });
param.color("rib_bear", "#F44336", { label: "Bearish" });

section("10 - Performance & Display");
param.choice("perf_mode", ["Basic Lite", "Standard"], "Basic Lite", { label: "Performance mode", hint: "Basic Lite: 5 FVGs, no kept mitigated FVGs, trendline clean display, 10 trendline labels, no ORB history." });
param.bool("clean_mode", true, { label: "Clean Mode", hint: "Latest ORB ranges only, best trendlines only." });
param.bool("dash_on", true, { label: "Show dashboard" });
param.choice("dash_pos", ["Top Left", "Top Center", "Top Right", "Middle Left", "Middle Right", "Bottom Left", "Bottom Center", "Bottom Right"], "Bottom Right", { label: "Dashboard position" });
param.choice("dash_size", ["Tiny", "Small", "Normal", "Large"], "Small", { label: "Dashboard text" });
param.bool("dash_tl", true, { label: "Dashboard: trendline rows" });
param.bool("dash_ctx", true, { label: "Dashboard: ORB / 4H zone / ribbon rows" });

// ---------------------------------------------------------------------------
//  INPUTS
//  The chart's own candles first (the bar grid). Then one stream of CLOSED
//  candles per higher timeframe. chart_interval_below: a stream is fetched
//  only on charts finer than its timeframe; on that timeframe the row is
//  computed from the chart's own bars, and on coarser charts the row is
//  skipped (same as Basic Lite in the Pine version).
// ---------------------------------------------------------------------------
input("close", ohlcv.close);
input("c3m", candles.cells, { interval: "3m", bars: 100, chart_interval_below: "3m" });
input("c5m", candles.cells, { interval: "5m", bars: 100, chart_interval_below: "5m" });
input("c15m", candles.cells, { interval: "15m", bars: 100, chart_interval_below: "15m" });
input("c1h", candles.cells, { interval: "1h", bars: 100, chart_interval_below: "1h" });
input("c4h", candles.cells, { interval: "4h", bars: 200, chart_interval_below: "4h" });
input("c1d", candles.cells, { interval: "1d", bars: 100, chart_interval_below: "1d" });
input("c1w", candles.cells, { interval: "1w", bars: 100, chart_interval_below: "1w" });

// ---------------------------------------------------------------------------
//  OUTPUTS: lines, fills, signal marks
// ---------------------------------------------------------------------------
output("ema_fast", line, overlay, { color: "@fast_col", width: 2, label: "Fast EMA", legend: false });
output("ema_slow", line, overlay, { color: "@slow_col", width: 2, label: "Slow EMA", legend: false });
output("ema_state", none, overlay, { description: "0 fast above slow, 1 below" });
fill("ema_fast", "ema_slow", { color_by: "ema_state", colors: ["#26a69a", "#ef5350"], opacity: 0.12 });

output("rib_state", none, overlay, { description: "0 bullish, 1 bearish, 2 no colour yet" });
output("rib_h", line, overlay, { color_by: "rib_state", colors: ["@rib_bull", "@rib_bear", "#808080"], width: 1, opacity: 0.8, label: "Ribbon EMA(high)", legend: false });
output("rib_c", line, overlay, { color_by: "rib_state", colors: ["@rib_bull", "@rib_bear", "#808080"], width: 1, opacity: 0.8, label: "Ribbon EMA(close)", legend: false });
fill("rib_h", "rib_c", { color_by: "rib_state", colors: ["@rib_bull", "@rib_bear", "#808080"], opacity: 0.4 });

output("tl_e9", line, overlay, { color: "#ffb74d", width: 1, label: "TL EMA 9", legend: false });
output("tl_e21", line, overlay, { color: "#42a5f5", width: 1, label: "TL EMA 21", legend: false });
output("tl_e50", line, overlay, { color: "#ab47bc", width: 1, label: "TL EMA 50", legend: false });
output("tl_e200", line, overlay, { color: "#787b86", width: 2, label: "TL EMA 200", legend: false });

output("sig_low", none, overlay, { description: "The bar low, where long marks sit" });
output("sig_high", none, overlay, { description: "The bar high, where short marks sit" });
output("m_lon_l", none);
output("m_lon_s", none);
output("m_ny_l", none);
output("m_ny_s", none);
output("m_gx_l", none);
output("m_gx_s", none);
output("m_rt_l", none);
output("m_rt_s", none);
render.shape("mark_lon_l", { output: "sig_low", shape: "triangle_up", where: "m_lon_l", color: "@orb_lon_col", location: "below_bar", width: 8 });
render.shape("mark_lon_s", { output: "sig_high", shape: "triangle_down", where: "m_lon_s", color: "@orb_lon_col", location: "above_bar", width: 8 });
render.shape("mark_ny_l", { output: "sig_low", shape: "triangle_up", where: "m_ny_l", color: "@orb_ny_col", location: "below_bar", width: 8 });
render.shape("mark_ny_s", { output: "sig_high", shape: "triangle_down", where: "m_ny_s", color: "@orb_ny_col", location: "above_bar", width: 8 });
render.shape("mark_gx_l", { output: "sig_low", shape: "triangle_up", where: "m_gx_l", color: "@orb_glx_col", location: "below_bar", width: 8 });
render.shape("mark_gx_s", { output: "sig_high", shape: "triangle_down", where: "m_gx_s", color: "@orb_glx_col", location: "above_bar", width: 8 });
render.shape("mark_rt_l", { output: "sig_low", shape: "circle", where: "m_rt_l", color: "#26a69a", location: "below_bar", width: 6 });
render.shape("mark_rt_s", { output: "sig_high", shape: "circle", where: "m_rt_s", color: "#ef5350", location: "above_bar", width: 6 });

// ---------------------------------------------------------------------------
//  ALERT GATES (data-only, 1 on the bar the event happens) and alerts
// ---------------------------------------------------------------------------
const gMtfBull = output("g_mtf_bull", none);
const gMtfBear = output("g_mtf_bear", none);
const gLonL = output("g_lon_l", none);
const gLonS = output("g_lon_s", none);
const gNyL = output("g_ny_l", none);
const gNyS = output("g_ny_s", none);
const gGxL = output("g_gx_l", none);
const gGxS = output("g_gx_s", none);
const gOrbRL = output("g_orb_rl", none);
const gOrbRS = output("g_orb_rs", none);
const gEmaUp = output("g_ema_up", none);
const gEmaDn = output("g_ema_dn", none);
const gTlBullBrk = output("g_tl_bull_brk", none);
const gTlBearBrk = output("g_tl_bear_brk", none);
const gTlBullRt = output("g_tl_bull_rt", none);
const gTlBearRt = output("g_tl_bear_rt", none);
const gTlBullConf = output("g_tl_bull_conf", none);
const gTlBearConf = output("g_tl_bear_conf", none);
const gTlNewSup = output("g_tl_new_sup", none);
const gTlNewRes = output("g_tl_new_res", none);
const gSdEntryBuy = output("g_sd_entry_buy", none);
const gSdEntrySell = output("g_sd_entry_sell", none);
const gSdRejBuy = output("g_sd_rej_buy", none);
const gSdRejSell = output("g_sd_rej_sell", none);
const gRibUp = output("g_rib_up", none);
const gRibDn = output("g_rib_dn", none);

alert("all_tf_bullish", { when: gMtfBull, message: "{{symbol}}: every timeframe in the dashboard is now Bullish", description: "All timeframes bullish" });
alert("all_tf_bearish", { when: gMtfBear, message: "{{symbol}}: every timeframe in the dashboard is now Bearish", description: "All timeframes bearish" });
alert("london_orb_long", { when: gLonL, message: "{{symbol}} closed above the London opening range high", description: "London ORB long" });
alert("london_orb_short", { when: gLonS, message: "{{symbol}} closed below the London opening range low", description: "London ORB short" });
alert("ny_orb_long", { when: gNyL, message: "{{symbol}} closed above the New York opening range high", description: "NY ORB long" });
alert("ny_orb_short", { when: gNyS, message: "{{symbol}} closed below the New York opening range low", description: "NY ORB short" });
alert("globex_orb_long", { when: gGxL, message: "{{symbol}} closed above the Globex opening range high", description: "Globex ORB long" });
alert("globex_orb_short", { when: gGxS, message: "{{symbol}} closed below the Globex opening range low", description: "Globex ORB short" });
alert("orb_retest_long", { when: gOrbRL, message: "{{symbol}} retested a broken opening range high and held", description: "ORB retest long confirmed" });
alert("orb_retest_short", { when: gOrbRS, message: "{{symbol}} retested a broken opening range low and held", description: "ORB retest short confirmed" });
alert("ema_cross_up", { when: gEmaUp, message: "{{symbol}} fast EMA crossed above slow EMA", description: "EMA cross up" });
alert("ema_cross_down", { when: gEmaDn, message: "{{symbol}} fast EMA crossed below slow EMA", description: "EMA cross down" });
alert("tl_bull_breakout", { when: gTlBullBrk, message: "{{symbol}} AutoTL: bullish breakout of resistance trendline", description: "Bullish Trendline Breakout" });
alert("tl_bear_breakdown", { when: gTlBearBrk, message: "{{symbol}} AutoTL: bearish breakdown of support trendline", description: "Bearish Trendline Breakdown" });
alert("tl_bull_retest", { when: gTlBullRt, message: "{{symbol}} AutoTL: price retesting broken resistance trendline", description: "Bullish Retest" });
alert("tl_bear_retest", { when: gTlBearRt, message: "{{symbol}} AutoTL: price retesting broken support trendline", description: "Bearish Retest" });
alert("tl_bull_retest_ok", { when: gTlBullConf, message: "{{symbol}} AutoTL: bullish retest confirmed - holding above broken resistance", description: "Confirmed Bullish Retest" });
alert("tl_bear_retest_ok", { when: gTlBearConf, message: "{{symbol}} AutoTL: bearish retest confirmed - holding below broken support", description: "Confirmed Bearish Retest" });
alert("tl_new_strong_sup", { when: gTlNewSup, message: "{{symbol}} AutoTL: new strong ascending support trendline detected", description: "New Strong Support Trendline" });
alert("tl_new_strong_res", { when: gTlNewRes, message: "{{symbol}} AutoTL: new strong descending resistance trendline detected", description: "New Strong Resistance Trendline" });
alert("sd_buy_entry", { when: gSdEntryBuy, message: "{{symbol}} entered a 4H buy zone", description: "4H buy zone entry" });
alert("sd_sell_entry", { when: gSdEntrySell, message: "{{symbol}} entered a 4H sell zone", description: "4H sell zone entry" });
alert("sd_buy_rejection", { when: gSdRejBuy, message: "{{symbol}} touched a 4H buy zone and closed above it", description: "4H buy zone rejection" });
alert("sd_sell_rejection", { when: gSdRejSell, message: "{{symbol}} touched a 4H sell zone and closed below it", description: "4H sell zone rejection" });
alert("ribbon_bullish", { when: gRibUp, message: "{{symbol}} EMA high/close ribbon turned bullish", description: "Ribbon turned bullish" });
alert("ribbon_bearish", { when: gRibDn, message: "{{symbol}} EMA high/close ribbon turned bearish", description: "Ribbon turned bearish" });

// ---------------------------------------------------------------------------
//  DASHBOARD: one table, 2 columns x 17 rows, written on the newest bar only
// ---------------------------------------------------------------------------
string("d0a", { max_bytes: 24 }); string("d0b", { max_bytes: 32 });
string("d1a", { max_bytes: 16 }); string("d1b", { max_bytes: 40 });
string("d2a", { max_bytes: 16 }); string("d2b", { max_bytes: 40 });
string("d3a", { max_bytes: 16 }); string("d3b", { max_bytes: 40 });
string("d4a", { max_bytes: 16 }); string("d4b", { max_bytes: 40 });
string("d5a", { max_bytes: 16 }); string("d5b", { max_bytes: 40 });
string("d6a", { max_bytes: 16 }); string("d6b", { max_bytes: 40 });
string("d7a", { max_bytes: 16 }); string("d7b", { max_bytes: 40 });
string("d8a", { max_bytes: 16 }); string("d8b", { max_bytes: 40 });
string("d9a", { max_bytes: 16 }); string("d9b", { max_bytes: 40 });
string("d10a", { max_bytes: 16 }); string("d10b", { max_bytes: 40 });
string("d11a", { max_bytes: 16 }); string("d11b", { max_bytes: 40 });
string("d12a", { max_bytes: 16 }); string("d12b", { max_bytes: 40 });
string("d13a", { max_bytes: 16 }); string("d13b", { max_bytes: 40 });
string("d14a", { max_bytes: 16 }); string("d14b", { max_bytes: 40 });
string("d15a", { max_bytes: 16 }); string("d15b", { max_bytes: 40 });
string("d16a", { max_bytes: 16 }); string("d16b", { max_bytes: 40 });
// Value-cell fill: 0 no trend, 1 bullish, 2 bearish, 3 neutral panel
output("df1", none); output("df2", none); output("df3", none); output("df4", none);
output("df5", none); output("df6", none); output("df7", none); output("df8", none);
output("df9", none); output("df10", none); output("df11", none); output("df12", none);
output("df13", none); output("df14", none); output("df15", none); output("df16", none);
// Value-cell text: 0 white, 1 green, 2 red, 3 orange, 4 grey, 5 light, 6 ribbon bull, 7 ribbon bear
output("dt1", none); output("dt2", none); output("dt3", none); output("dt4", none);
output("dt5", none); output("dt6", none); output("dt7", none); output("dt8", none);
output("dt9", none); output("dt10", none); output("dt11", none); output("dt12", none);
output("dt13", none); output("dt14", none); output("dt15", none); output("dt16", none);
output("dash_rows", none);
output("dash_posi", none);
output("dash_font", none);
render.table("dash", {
  rows: 17,
  cols: 2,
  cells: ["d0a", "d0b", "d1a", "d1b", "d2a", "d2b", "d3a", "d3b", "d4a", "d4b", "d5a", "d5b", "d6a", "d6b", "d7a", "d7b", "d8a", "d8b",
    "d9a", "d9b", "d10a", "d10b", "d11a", "d11b", "d12a", "d12b", "d13a", "d13b", "d14a", "d14b", "d15a", "d15b", "d16a", "d16b"],
  position: "bottom_right",
  position_by: "dash_posi",
  positions: ["top_left", "top_center", "top_right", "middle_left", "middle_right", "bottom_left", "bottom_center", "bottom_right"],
  font_size: 11,
  font_size_by: "dash_font",
  rows_by: "dash_rows",
  cell_padding: 4,
  align: "center",
  text_color: "#FFFFFF",
  background_color: "#3A3A3A",
  background_opacity: 1.0,
  border_color: "#6B6B6B",
  border_width: 1,
  grid_color: "#6B6B6B",
  grid_width: 1,
  grid_lines: "all",
  styles: [
    { cell: "d0b", color: "#000000" },
    { cell: "d1b", color_by: "df1", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt1", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d2b", color_by: "df2", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt2", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d3b", color_by: "df3", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt3", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d4b", color_by: "df4", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt4", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d5b", color_by: "df5", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt5", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d6b", color_by: "df6", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt6", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d7b", color_by: "df7", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt7", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d8b", color_by: "df8", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt8", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d9b", color_by: "df9", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt9", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d10b", color_by: "df10", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt10", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d11b", color_by: "df11", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt11", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d12b", color_by: "df12", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt12", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d13b", color_by: "df13", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt13", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d14b", color_by: "df14", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt14", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d15b", color_by: "df15", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt15", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
    { cell: "d16b", color_by: "df16", colors: ["#555555", "#E8622C", "#000000", "#131722"], text_color_by: "dt16", text_colors: ["#FFFFFF", "#26a69a", "#ef5350", "#ffb74d", "#b2b5be", "#d1d4dc", "@rib_bull", "@rib_bear"] },
  ],
});

// ---------------------------------------------------------------------------
//  DRAWING HANDLES (ids are one space across kinds)
//    FVG boxes 0..99, FVG 50% lines 100..199
//    ORB 200..415 (3 ORBs x 12 slots: box, 3 lines, 2 labels)
//    4H zones 600..609
//    Trendlines 700..763, trendline labels 800..829
// ---------------------------------------------------------------------------
string("tag", { max_bytes: 40 });
handles.box({ opacity: 1.0, border_width: 1 });
handles.line({ width: 1 });
handles.label({ text: "tag", size: 10 });

// ===========================================================================
//  MODULE STATE (everything that lives across bars is allocated here or in
//  onStart(); the sandbox forbids memory growth once the bars start)
// ===========================================================================
function makeBoxes(first: i32, count: i32): BoxHandle[] { const out: BoxHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.box(first + i)); return out; }
function makeLines(first: i32, count: i32): LineHandle[] { const out: LineHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.line(first + i)); return out; }
function makeLabels(first: i32, count: i32): LabelHandle[] { const out: LabelHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.label(first + i)); return out; }

let bars = new BarTimes(25000, 0.0);
let isLite = true;
let cleanMode = true;
let chartSec: f64 = 60.0;
let t: f64 = NaN;
let barIdx: i32 = -1;

// shared series
let atr14 = new Atr(14);
let atrVal: f64 = NaN;
let atrNow: f64 = NaN;
let prevH1: f64 = NaN; let prevH2: f64 = NaN;
let prevL1: f64 = NaN; let prevL2: f64 = NaN;

// ---- 5 EMA 9/20 ------------------------------------------------------------
let emaF = new Ema(9);
let emaS = new Ema(20);
let emaCross = new Cross();
let showEma = true; let emaFillOn = true;
let emaBullState = false; let emaBearState = false;

// ---- 8 ribbon ----------------------------------------------------------------
let ribEmaH = new Ema(200);
let ribEmaC = new Ema(200);
let ribOn = true; let ribRule: i32 = 0; let ribLen: i32 = 200;
let ribDir: i32 = 0;
let ribCPrev: f64 = NaN;

// ===========================================================================
//  1 - MTF TREND
// ===========================================================================
let mtfOn = true; let mtfMethod: i32 = 0;
let swingLen: i32 = 5; let mtfFast: i32 = 9; let mtfSlow: i32 = 21;

class MtfRow {
  ph: PivotHigh; pl: PivotLow; ef: Ema; es: Ema;
  lastH: f64 = NaN; lastL: f64 = NaN;
  trS: i32 = 0; val: i32 = 0; seen: bool = false;
  constructor(len: i32, f: i32, s: i32) {
    this.ph = new PivotHigh(len, len);
    this.pl = new PivotLow(len, len);
    this.ef = new Ema(f);
    this.es = new Ema(s);
  }
  // One completed candle of this row's timeframe (original f_structure + EMA test).
  feed(h: f64, l: f64, c: f64, method: i32): void {
    const p1 = this.ph.update(h);
    const p2 = this.pl.update(l);
    if (!isNaN(p1)) this.lastH = p1;
    if (!isNaN(p2)) this.lastL = p2;
    if (!isNaN(this.lastH) && c > this.lastH) { this.trS = 1; this.lastH = NaN; }
    if (!isNaN(this.lastL) && c < this.lastL) { this.trS = -1; this.lastL = NaN; }
    const a = this.ef.update(c);
    const b = this.es.update(c);
    const e: i32 = a > b ? 1 : -1;
    this.val = method == 0 ? this.trS : e;
    this.seen = true;
  }
}

const ROWS = 8;
const ROW_SEC: StaticArray<f64> = [60.0, 180.0, 300.0, 900.0, 3600.0, 14400.0, 86400.0, 604800.0];
const ROW_NAME: StaticArray<string> = ["1m", "3m", "5m", "15m", "1H", "4H", "1D", "1W"];
let rowOn = new StaticArray<bool>(ROWS);
let rows: MtfRow[] = [];
let localRow = new MtfRow(5, 9, 21);   // the row on the chart's own timeframe
let localRowIdx: i32 = -1;
let allBullPrev = false; let allBearPrev = false;

// a row is shown when switched on and not finer than the chart
function rowUse(r: i32): bool {
  return mtfOn && unchecked(rowOn[r]) && unchecked(ROW_SEC[r]) >= chartSec - 0.5;
}
function rowVal(r: i32): i32 {
  if (r == localRowIdx) return localRow.seen ? localRow.val : 0;
  const row = rows[r];
  return row.seen ? row.val : 0;
}

// Feed every closed candle a stream delivered on this bar, oldest first.
// Tuple: [offset_ms, open, high, low, close, volume]
function feedStream(r: i32, n: i32, view: StaticArray<f64>): void {
  if (n <= 0) return;
  const row = rows[r];
  for (let i = 0; i + 5 < n; i += 6) {
    row.feed(unchecked(view[i + 2]), unchecked(view[i + 3]), unchecked(view[i + 4]), mtfMethod);
  }
}

// The 4H stream feeds both the 4H row and the supply & demand zones.
function feedStream4h(n: i32, view: StaticArray<f64>): void {
  if (n <= 0) return;
  const use = rowUse(5);
  for (let i = 0; i + 5 < n; i += 6) {
    if (use) rows[5].feed(unchecked(view[i + 2]), unchecked(view[i + 3]), unchecked(view[i + 4]), mtfMethod);
    sdFeedCandle(t + unchecked(view[i]) / 1000.0, unchecked(view[i + 1]), unchecked(view[i + 2]), unchecked(view[i + 3]), unchecked(view[i + 4]));
  }
}

// ===========================================================================
//  2 - FVG ZONES
// ===========================================================================
const FVG_CAP = 100;
const fvgBoxes = makeBoxes(0, FVG_CAP);
const fvgMids = makeLines(100, FVG_CAP);
const fvTop = new StaticArray<f64>(FVG_CAP);
const fvBot = new StaticArray<f64>(FVG_CAP);
const fvBull = new StaticArray<bool>(FVG_CAP);
const fvState = new StaticArray<i32>(FVG_CAP);   // 0 free, 1 active, 2 kept (mitigated)
const fvSerial = new StaticArray<i32>(FVG_CAP);  // creation order (active) / retire order (kept)
let fvgSerialNext: i32 = 0;
let showFvg = true; let fvgMinAtr: f64 = 0.25; let fvgMaxEff: i32 = 10; let fvgWick = true;
let fvgKeepEff = false; let fvgKeepN: i32 = 10; let fvgMid = true; let fvgExt: i32 = 15;
let fvgBullCol: i32 = 0; let fvgBearCol: i32 = 0; let fvgBorderCol: i32 = 0; let fvgMidCol: i32 = 0;

function fvgCount(state: i32): i32 {
  let c = 0;
  for (let i = 0; i < FVG_CAP; i++) if (unchecked(fvState[i]) == state) c++;
  return c;
}
function fvgOldest(state: i32): i32 {
  let best = -1; let bs: i32 = i32.MAX_VALUE;
  for (let i = 0; i < FVG_CAP; i++) {
    if (unchecked(fvState[i]) == state && unchecked(fvSerial[i]) < bs) { bs = unchecked(fvSerial[i]); best = i; }
  }
  return best;
}
function fvgKill(i: i32): void {
  fvgBoxes[i].delete();
  fvgMids[i].delete();
  fvState[i] = 0;
}
function fvgFree(): i32 {
  for (let i = 0; i < FVG_CAP; i++) if (unchecked(fvState[i]) == 0) return i;
  return -1;
}

function fvgStep(): void {
  const high = bar.high(); const low = bar.low(); const close = bar.close();
  // retire mitigated zones (same test as the original)
  for (let i = 0; i < FVG_CAP; i++) {
    if (unchecked(fvState[i]) != 1) continue;
    const bull = unchecked(fvBull[i]);
    const hit = bull ? (fvgWick ? low : close) < unchecked(fvBot[i]) : (fvgWick ? high : close) > unchecked(fvTop[i]);
    if (!hit) continue;
    if (fvgKeepEff) {
      fvgBoxes[i].setRightBottom(t, unchecked(fvBot[i]));
      if (fvgMid) fvgMids[i].setXy2(t, (unchecked(fvTop[i]) + unchecked(fvBot[i])) / 2.0);
      fvState[i] = 2;
      fvSerial[i] = fvgSerialNext++;
      if (fvgCount(2) > fvgKeepN) { const o = fvgOldest(2); if (o >= 0) fvgKill(o); }
    } else {
      fvgKill(i);
    }
  }
  // new gaps: candle 1 high vs candle 3 low (bullish) / candle 1 low vs candle 3 high (bearish)
  if (isNaN(prevH2) || isNaN(atrVal)) return;
  const bullGap = low > prevH2 && (low - prevH2) >= fvgMinAtr * atrVal;
  const bearGap = high < prevL2 && (prevL2 - high) >= fvgMinAtr * atrVal;
  if (!bullGap && !bearGap) return;
  let slot = fvgFree();
  if (slot < 0) { slot = fvgOldest(2); if (slot >= 0) fvgKill(slot); else { slot = fvgOldest(1); fvgKill(slot); } }
  const top = bullGap ? low : prevL2;
  const bot = bullGap ? prevH2 : high;
  const left = bars.ago(2);
  const right = t + f64(fvgExt) * chartSec;
  fvTop[slot] = top; fvBot[slot] = bot; fvBull[slot] = bullGap; fvState[slot] = 1; fvSerial[slot] = fvgSerialNext++;
  fvgBoxes[slot].set(left, top, right, bot).fill(bullGap ? fvgBullCol : fvgBearCol).color(fvgBorderCol).opacity(1.0).border(1.0);
  if (fvgMid) fvgMids[slot].set(left, (top + bot) / 2.0, right, (top + bot) / 2.0).color(fvgMidCol).width(1.0).style(LineStyle.Dashed);
  if (fvgCount(1) > fvgMaxEff) { const o = fvgOldest(1); if (o >= 0) fvgKill(o); }
}

// live zones are re-extended on the newest bar only
function fvgExtendLast(): void {
  const right = t + f64(fvgExt) * chartSec;
  for (let i = 0; i < FVG_CAP; i++) {
    if (unchecked(fvState[i]) != 1) continue;
    fvgBoxes[i].setRightBottom(right, unchecked(fvBot[i]));
    if (fvgMid) fvgMids[i].setXy2(right, (unchecked(fvTop[i]) + unchecked(fvBot[i])) / 2.0);
  }
}

// ===========================================================================
//  4 - THREE 15-MINUTE OPENING RANGES
// ===========================================================================
const ORB_SLOTS = 12;            // ring per ORB: kept ranges + the forming one
const ORB_N = 3 * ORB_SLOTS;
const orbBoxH = makeBoxes(200, ORB_N);     // ids 200..235
const orbHiH = makeLines(236, ORB_N);      // ids 236..271
const orbLoH = makeLines(272, ORB_N);      // ids 272..307
const orbMidH = makeLines(308, ORB_N);     // ids 308..343
const orbHiLb = makeLabels(344, ORB_N);    // ids 344..379
const orbLoLb = makeLabels(380, ORB_N);    // ids 380..415
let orbSignals = true; let orbFilter = true; let orbRetest = true; let orbRtTol: f64 = 0.10;
let orbRequireFull = true; let orbShowBox = true; let orbShowMid = true; let orbLabels = true;
let orbMarkers = true; let orbExt: i32 = 5; let orbKeepN: i32 = 0;

class Orb {
  enabled: bool = false; tag: string = ""; col: i32 = 0; idx: i32 = 0;
  rs: f64 = 0.0; re: f64 = 0.0; rz: i32 = 0;    // range window (minutes, zone index)
  as_: f64 = 0.0; ae: f64 = 0.0; az: i32 = 0;   // active window
  sup: bool = false; need: i32 = 1; ring: i32 = 1;
  prevIn: bool = false;
  // current range
  has: bool = false; formed: bool = false; active: bool = false;
  hi: f64 = NaN; lo: f64 = NaN; startT: f64 = NaN; barsIn: i32 = 0; slot: i32 = 0; count: i32 = 0;
  longDone: bool = false; shortDone: bool = false; longWait: bool = false; shortWait: bool = false;
  brkLBar: i32 = -1; brkSBar: i32 = -1;
  // per slot: formed and still extending
  slotActive: StaticArray<bool> = new StaticArray<bool>(ORB_SLOTS);
  slotHi: StaticArray<f64> = new StaticArray<f64>(ORB_SLOTS);
  slotLo: StaticArray<f64> = new StaticArray<f64>(ORB_SLOTS);
  slotUsed: StaticArray<bool> = new StaticArray<bool>(ORB_SLOTS);
  // per-bar results
  sigL: bool = false; sigS: bool = false; rtL: bool = false; rtS: bool = false;
}

let orbs: Orb[] = [];

// k: 1 high line, 2 low line, 3 mid line; 4 high label, 5 low label
function orbBox(o: Orb, slot: i32): BoxHandle { return orbBoxH[o.idx * ORB_SLOTS + slot]; }
function orbLine(o: Orb, slot: i32, k: i32): LineHandle {
  const i = o.idx * ORB_SLOTS + slot;
  return k == 1 ? orbHiH[i] : k == 2 ? orbLoH[i] : orbMidH[i];
}
function orbLabel(o: Orb, slot: i32, k: i32): LabelHandle {
  const i = o.idx * ORB_SLOTS + slot;
  return k == 4 ? orbHiLb[i] : orbLoLb[i];
}

function orbErase(o: Orb, slot: i32): void {
  orbBox(o, slot).delete();
  orbLine(o, slot, 1).delete(); orbLine(o, slot, 2).delete(); orbLine(o, slot, 3).delete();
  orbLabel(o, slot, 4).delete(); orbLabel(o, slot, 5).delete();
  o.slotActive[slot] = false;
  o.slotUsed[slot] = false;
}

// move the right end of a formed range's levels to x
function orbMoveRight(o: Orb, slot: i32, x: f64): void {
  const hi = unchecked(o.slotHi[slot]); const lo = unchecked(o.slotLo[slot]);
  orbLine(o, slot, 1).setXy2(x, hi);
  orbLine(o, slot, 2).setXy2(x, lo);
  if (orbShowMid) orbLine(o, slot, 3).setXy2(x, (hi + lo) / 2.0);
  if (orbLabels) {
    sb_clear(); sb_text(o.tag); sb_text(" H");
    orbLabel(o, slot, 4).set(x, hi).text(str_tag_sb);
    sb_clear(); sb_text(o.tag); sb_text(" L");
    orbLabel(o, slot, 5).set(x, lo).text(str_tag_sb);
  }
}

function orbStopAt(o: Orb, slot: i32, x: f64): void {
  o.slotActive[slot] = false;
  orbMoveRight(o, slot, x);
}

function winMinutes(s: f64, e: f64): f64 {
  let d = e - s;
  if (d <= 0.0) d += 1440.0;
  return d;
}

function orbSetup(o: Orb, enabled: bool, tag: string, col: i32, idx: i32, rs: f64, re: f64, rz: f64, as_: f64, ae: f64, az: f64): void {
  o.enabled = enabled; o.tag = tag; o.col = col; o.idx = idx;
  o.rs = rs; o.re = re; o.rz = i32(rz); o.as_ = as_; o.ae = ae; o.az = i32(az);
  const winSec = winMinutes(rs, re) * 60.0;
  // supported only when chart bars tile the window exactly (1m, 3m, 5m, 15m for a 15-minute range)
  o.sup = chartSec < 86400.0 && chartSec <= winSec && (winSec % chartSec) == 0.0;
  o.need = o.sup ? i32(Math.round(winSec / chartSec)) : 1;
  o.ring = orbKeepN + 2;
  if (o.ring > ORB_SLOTS) o.ring = ORB_SLOTS;
}

function orbStep(o: Orb): void {
  o.sigL = false; o.sigS = false; o.rtL = false; o.rtS = false;
  if (!o.enabled || !o.sup) return;
  const high = bar.high(); const low = bar.low(); const close = bar.close();
  const inW = inSession(t, o.rs, o.re, o.rz);
  const inAct = inSession(t, o.as_, o.ae, o.az);
  const wStart = inW && !o.prevIn;
  const wEnd = !inW && o.prevIn;
  o.prevIn = inW;

  if (wStart) {
    if (o.has) {
      if (!o.formed) orbErase(o, o.slot);
      else if (unchecked(o.slotActive[o.slot])) orbStopAt(o, o.slot, bars.ago(1));
    }
    o.slot = o.count % o.ring;
    o.count += 1;
    orbErase(o, o.slot);
    o.has = true; o.formed = false; o.active = false;
    o.hi = high; o.lo = low; o.startT = t; o.barsIn = 1;
    o.longDone = false; o.shortDone = false; o.longWait = false; o.shortWait = false;
    o.brkLBar = -1; o.brkSBar = -1;
    o.slotUsed[o.slot] = true;
    if (orbShowBox) orbBox(o, o.slot).set(t, high, t, low).fill(alpha(o.col, 0.10)).color(alpha(o.col, 0.40)).opacity(1.0).border(1.0);
  } else if (inW && o.has && !o.formed) {
    o.hi = Math.max(o.hi, high);
    o.lo = Math.min(o.lo, low);
    o.barsIn += 1;
    if (orbShowBox) orbBox(o, o.slot).set(o.startT, o.hi, t, o.lo);
  }

  // the range completes when the first bar AFTER the window opens
  if (wEnd && o.has && !o.formed) {
    if (o.barsIn >= o.need || !orbRequireFull) {
      const s = o.slot;
      o.formed = true; o.active = true;
      o.slotActive[s] = true; o.slotHi[s] = o.hi; o.slotLo[s] = o.lo;
      orbLine(o, s, 1).set(o.startT, o.hi, t, o.hi).color(o.col).width(1.0).style(LineStyle.Solid);
      orbLine(o, s, 2).set(o.startT, o.lo, t, o.lo).color(o.col).width(1.0).style(LineStyle.Solid);
      const mid = (o.hi + o.lo) / 2.0;
      if (orbShowMid) orbLine(o, s, 3).set(o.startT, mid, t, mid).color(alpha(o.col, 0.5)).width(1.0).style(LineStyle.Dotted);
      if (orbLabels) {
        sb_clear(); sb_text(o.tag); sb_text(" H");
        orbLabel(o, s, 4).set(t, o.hi).text(str_tag_sb).color(o.col).style(LabelStyle.Plain).align(ALIGN_LEFT).size(10);
        sb_clear(); sb_text(o.tag); sb_text(" L");
        orbLabel(o, s, 5).set(t, o.lo).text(str_tag_sb).color(o.col).style(LabelStyle.Plain).align(ALIGN_LEFT).size(10);
      }
      // keep at most orbKeepN + 1 formed ranges: the next ring slot holds the oldest
      const nxt = o.count % o.ring;
      if (nxt != s && unchecked(o.slotUsed[nxt])) orbErase(o, nxt);
    } else {
      // incomplete data inside the window: never draw a partial range
      orbErase(o, o.slot);
      o.has = false;
    }
  }

  if (o.has && o.formed && o.active) {
    if (!inAct) {
      o.active = false;
      orbStopAt(o, o.slot, t);
    } else {
      const tol = (isNaN(atrVal) ? 0.0 : atrVal) * orbRtTol;
      // retests (only on bars after the breakout bar)
      if (orbRetest && o.longWait && barIdx > o.brkLBar) {
        if (low <= o.hi + tol && close > o.hi) { o.rtL = true; o.longWait = false; }
        else if (close < o.hi) o.longWait = false;
      }
      if (orbRetest && o.shortWait && barIdx > o.brkSBar) {
        if (high >= o.lo - tol && close < o.lo) { o.rtS = true; o.shortWait = false; }
        else if (close > o.lo) o.shortWait = false;
      }
      // breakouts: original rule (first close outside, one per side)
      if (orbSignals && !o.longDone && close > o.hi && (!orbFilter || emaBullState)) {
        o.sigL = true; o.longDone = true; o.longWait = true; o.brkLBar = barIdx;
      }
      if (orbSignals && !o.shortDone && close < o.lo && (!orbFilter || emaBearState)) {
        o.sigS = true; o.shortDone = true; o.shortWait = true; o.brkSBar = barIdx;
      }
    }
  }
}

function orbExtendLast(o: Orb): void {
  if (!o.enabled || !o.sup) return;
  const x = t + f64(orbExt) * chartSec;
  for (let s = 0; s < o.ring; s++) if (unchecked(o.slotActive[s])) orbMoveRight(o, s, x);
}

function orbStatus(o: Orb): string {
  if (!o.sup) return "n/a";
  if (!o.has) return "-";
  if (!o.formed) return "...";
  if (o.longDone && o.shortDone) return "UP+DN";
  if (o.longDone) return "UP";
  if (o.shortDone) return "DN";
  if (o.active) return "ON";
  return "-";
}

// ===========================================================================
//  7 - 4H SUPPLY & DEMAND (built from CLOSED 4H candles only)
// ===========================================================================
const SD_RING = 64;
const SD_CAP = 21;
const sdO = new StaticArray<f64>(SD_RING);
const sdH = new StaticArray<f64>(SD_RING);
const sdL = new StaticArray<f64>(SD_RING);
const sdC = new StaticArray<f64>(SD_RING);
const sdT = new StaticArray<f64>(SD_RING);
const sdA = new StaticArray<f64>(SD_RING);
let sdCount: i32 = 0;           // 4H candles seen
let sdAtr = new Atr(14);
let sdOn = true; let sdSupported = true; let sdActive = true;
let sdDisp: f64 = 1.5; let sdBos = true; let sdBosLen: i32 = 10; let sdBaseMax: i32 = 3;
let sdBaseBody: f64 = 0.6; let sdReqBase = false; let sdProxBody = true; let sdMaxH: f64 = 2.0;
let sdInvClose = true; let sdShowN: i32 = 2; let sdTrack: i32 = 8; let sdShowInv = false;
let sdExt: i32 = 20; let sdDemCol: i32 = 0; let sdSupCol: i32 = 0; let sdFillA: f64 = 0.18;

// zones per side, oldest first: [0] demand (buy), [1] supply (sell)
class SdSide {
  n: i32 = 0;
  top: StaticArray<f64> = new StaticArray<f64>(SD_CAP);
  bot: StaticArray<f64> = new StaticArray<f64>(SD_CAP);
  left: StaticArray<f64> = new StaticArray<f64>(SD_CAP);
  state: StaticArray<i32> = new StaticArray<i32>(SD_CAP);   // 0 fresh, 1 tested, 2 mitigated, 3 invalidated
  inside: StaticArray<bool> = new StaticArray<bool>(SD_CAP);
  endT: StaticArray<f64> = new StaticArray<f64>(SD_CAP);
  removeAt(idx: i32): void {
    for (let i = idx; i < this.n - 1; i++) {
      this.top[i] = this.top[i + 1]; this.bot[i] = this.bot[i + 1]; this.left[i] = this.left[i + 1];
      this.state[i] = this.state[i + 1]; this.inside[i] = this.inside[i + 1]; this.endT[i] = this.endT[i + 1];
    }
    this.n -= 1;
  }
  overlaps(tp: f64, bt: f64): bool {
    for (let i = 0; i < this.n; i++) {
      if (unchecked(this.state[i]) < 3 && tp >= unchecked(this.bot[i]) && bt <= unchecked(this.top[i])) return true;
    }
    return false;
  }
  push(tp: f64, bt: f64, lf: f64, track: i32): void {
    if (this.n >= SD_CAP) this.removeAt(0);
    const i = this.n;
    this.top[i] = tp; this.bot[i] = bt; this.left[i] = lf; this.state[i] = 0; this.inside[i] = false; this.endT[i] = NaN;
    this.n += 1;
    // trim: drop the first invalidated zone, else the oldest
    while (this.n > track) {
      let idx = 0;
      for (let k = 0; k < this.n; k++) { if (unchecked(this.state[k]) == 3) { idx = k; break; } }
      this.removeAt(idx);
    }
  }
  live(): i32 {
    let c = 0;
    for (let i = 0; i < this.n; i++) if (unchecked(this.state[i]) < 3) c++;
    return c;
  }
}
let sdDem = new SdSide();
let sdSup = new SdSide();
let sdEntryBuy = false; let sdEntrySell = false; let sdRejBuy = false; let sdRejSell = false;

// candle k candles back (0 = the one that just closed)
function sdAt(arr: StaticArray<f64>, k: i32): f64 {
  if (k >= sdCount || k >= SD_RING) return NaN;
  return unchecked(arr[(sdCount - 1 - k) % SD_RING]);
}

// one completed 4H candle (original f_sdCalc, then the invalidation / new-zone step)
function sdFeedCandle(ot: f64, o: f64, h: f64, l: f64, c: f64): void {
  const a = sdAtr.update(h, l, c);
  const slot = sdCount % SD_RING;
  sdO[slot] = o; sdH[slot] = h; sdL[slot] = l; sdC[slot] = c; sdT[slot] = ot; sdA[slot] = a;
  sdCount += 1;
  if (!sdActive) return;

  // 1) invalidation by this completed 4H close (zones that existed before this candle)
  if (sdInvClose) {
    for (let i = 0; i < sdDem.n; i++) if (unchecked(sdDem.state[i]) < 3 && c < unchecked(sdDem.bot[i])) { sdDem.state[i] = 3; sdDem.endT[i] = t; }
    for (let i = 0; i < sdSup.n; i++) if (unchecked(sdSup.state[i]) < 3 && c > unchecked(sdSup.top[i])) { sdSup.state[i] = 3; sdSup.endT[i] = t; }
  }
  if (isNaN(a)) return;

  // 2) displacement candle
  let hh: f64 = NaN; let ll: f64 = NaN;
  if (sdCount > sdBosLen) {
    hh = -Infinity; ll = Infinity;
    for (let k = 1; k <= sdBosLen; k++) { hh = Math.max(hh, sdAt(sdH, k)); ll = Math.min(ll, sdAt(sdL, k)); }
  }
  const body = Math.abs(c - o);
  const bullD = c > o && body >= sdDisp * a && (!sdBos || c > hh);
  const bearD = c < o && body >= sdDisp * a && (!sdBos || c < ll);
  if (!bullD && !bearD) return;

  // 3) base candles before it
  let zTop: f64 = NaN; let zBot: f64 = NaN; let zLeft: f64 = NaN; let nb = 0;
  for (let i = 1; i <= sdBaseMax; i++) {
    const ci = sdAt(sdC, i); const oi = sdAt(sdO, i);
    if (isNaN(ci)) break;
    let ai = sdAt(sdA, i);
    if (isNaN(ai)) ai = a;
    const bi = Math.abs(ci - oi);
    if (!(bi <= sdBaseBody * ai)) break;
    const hi = sdAt(sdH, i); const li = sdAt(sdL, i);
    const pTop = bullD ? (sdProxBody ? Math.max(oi, ci) : hi) : hi;
    const pBot = bullD ? li : (sdProxBody ? Math.min(oi, ci) : li);
    zTop = isNaN(zTop) ? pTop : Math.max(zTop, pTop);
    zBot = isNaN(zBot) ? pBot : Math.min(zBot, pBot);
    zLeft = sdAt(sdT, i);
    nb += 1;
  }
  if (nb == 0 && !sdReqBase && sdCount > 1) {
    const o1 = sdAt(sdO, 1); const c1 = sdAt(sdC, 1); const h1 = sdAt(sdH, 1); const l1 = sdAt(sdL, 1);
    zTop = bullD ? (sdProxBody ? Math.max(o1, c1) : h1) : h1;
    zBot = bullD ? l1 : (sdProxBody ? Math.min(o1, c1) : l1);
    zLeft = sdAt(sdT, 1);
  }
  const okZ = !isNaN(zTop) && !isNaN(zBot) && zTop > zBot && (zTop - zBot) <= sdMaxH * a;
  if (!okZ) return;
  // 4) new zone (overlapping duplicates skipped)
  if (bullD && !sdDem.overlaps(zTop, zBot)) sdDem.push(zTop, zBot, zLeft, sdTrack);
  if (bearD && !sdSup.overlaps(zTop, zBot)) sdSup.push(zTop, zBot, zLeft, sdTrack);
}

// entry / rejection / mitigation on chart candles
function sdChartStep(): void {
  sdEntryBuy = false; sdEntrySell = false; sdRejBuy = false; sdRejSell = false;
  if (!sdActive) return;
  const high = bar.high(); const low = bar.low(); const close = bar.close();
  for (let i = 0; i < sdDem.n; i++) {
    if (unchecked(sdDem.state[i]) >= 3) continue;
    const zt = unchecked(sdDem.top[i]); const zb = unchecked(sdDem.bot[i]);
    if (!sdInvClose && low < zb) { sdDem.state[i] = 3; sdDem.endT[i] = t; continue; }
    const touch = low <= zt && high >= zb;
    if (touch && !unchecked(sdDem.inside[i])) { sdEntryBuy = true; if (unchecked(sdDem.state[i]) == 0) sdDem.state[i] = 1; }
    if (touch && close > zt) sdRejBuy = true;
    if (low <= (zt + zb) / 2.0 && unchecked(sdDem.state[i]) < 2) sdDem.state[i] = 2;
    sdDem.inside[i] = touch;
  }
  for (let i = 0; i < sdSup.n; i++) {
    if (unchecked(sdSup.state[i]) >= 3) continue;
    const zt = unchecked(sdSup.top[i]); const zb = unchecked(sdSup.bot[i]);
    if (!sdInvClose && high > zt) { sdSup.state[i] = 3; sdSup.endT[i] = t; continue; }
    const touch = high >= zb && low <= zt;
    if (touch && !unchecked(sdSup.inside[i])) { sdEntrySell = true; if (unchecked(sdSup.state[i]) == 0) sdSup.state[i] = 1; }
    if (touch && close < zb) sdRejSell = true;
    if (high >= (zt + zb) / 2.0 && unchecked(sdSup.state[i]) < 2) sdSup.state[i] = 2;
    sdSup.inside[i] = touch;
  }
}

// Reused box pool, drawn on the newest bar: ids 600..603 buy, 604..607 sell, 608..609 invalid
const sdBoxes = makeBoxes(600, 10);
const sdPick = new StaticArray<i32>(SD_CAP);
const sdDist = new StaticArray<f64>(SD_CAP);

function sdDrawSide(side: SdSide, first: i32, base: i32, word: string): void {
  const close = bar.close();
  // insertion sort of live zones by distance from the close
  let m = 0;
  for (let i = 0; i < side.n; i++) {
    if (unchecked(side.state[i]) >= 3) continue;
    const zt = unchecked(side.top[i]); const zb = unchecked(side.bot[i]);
    const d = close > zt ? close - zt : close < zb ? zb - close : 0.0;
    let pos = m;
    for (let k = 0; k < m; k++) { if (d < unchecked(sdDist[k])) { pos = k; break; } }
    for (let k = m; k > pos; k--) { sdDist[k] = sdDist[k - 1]; sdPick[k] = sdPick[k - 1]; }
    sdDist[pos] = d; sdPick[pos] = i;
    m += 1;
  }
  const right = t + f64(sdExt) * chartSec;
  for (let k = 0; k < 4; k++) {
    const b = sdBoxes[first + k];
    if (k < sdShowN && k < m) {
      const i = unchecked(sdPick[k]);
      const st = unchecked(side.state[i]);
      const a = st == 0 ? sdFillA : st == 1 ? Math.max(0.02, sdFillA - 0.05) : Math.max(0.02, sdFillA - 0.10);
      sb_clear(); sb_text(word);
      if (st == 1) sb_text(" - tested"); else if (st == 2) sb_text(" - mitigated");
      b.set(unchecked(side.left[i]), unchecked(side.top[i]), right, unchecked(side.bot[i]))
        .fill(alpha(base, a)).color(alpha(base, 0.5)).opacity(1.0).border(1.0)
        .text(str_tag_sb).textColor(alpha(base, 0.9)).fontSize(9).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
    } else {
      b.delete();
    }
  }
}

function sdDrawInvalid(side: SdSide, id: i32): void {
  const b = sdBoxes[id];
  let best = -1;
  for (let i = 0; i < side.n; i++) {
    if (unchecked(side.state[i]) == 3 && (best < 0 || unchecked(side.endT[i]) > unchecked(side.endT[best]))) best = i;
  }
  if (!sdShowInv || best < 0) { b.delete(); return; }
  sb_clear(); sb_text("4H ZONE - invalid");
  b.set(unchecked(side.left[best]), unchecked(side.top[best]), unchecked(side.endT[best]), unchecked(side.bot[best]))
    .fill(alpha(ink.GRAY, 0.12)).color(alpha(ink.GRAY, 0.4)).opacity(1.0).border(1.0)
    .text(str_tag_sb).textColor(alpha(ink.GRAY, 0.8)).fontSize(9).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
}

// ===========================================================================
//  6 - AUTO TRENDLINE DETECTOR PRO
// ===========================================================================
const HIST = 1101;                 // the validator reads up to 1000 bars back
const hHi = new StaticArray<f64>(HIST);
const hLo = new StaticArray<f64>(HIST);
const hCl = new StaticArray<f64>(HIST);
const hAtr = new StaticArray<f64>(HIST);
function histAt(arr: StaticArray<f64>, off: i32): f64 {
  if (off < 0 || off > barIdx || off >= HIST) return NaN;
  return unchecked(arr[(barIdx - off) % HIST]);
}

let tlOn = true; let L: i32 = 8; let minTouches: i32 = 2; let maxPerSide: i32 = 3; let maxAnalyze: i32 = 400;
let minDist: i32 = 10; let clusterG: i32 = 8; let strongThr: f64 = 60.0; let minScore: f64 = 35.0;
let tolATR: f64 = 0.35; let pairDepth: i32 = 6; let maxViol: i32 = 1; let anySlope = false;
let aggressive = false; let requireClose = true; let secondConf = false; let enableRetest = true;
let retestTolATR: f64 = 0.30; let retestWindow: i32 = 30; let useATRf = true; let atrBreakMult: f64 = 0.25;
let useVolf = false; let volMult: f64 = 1.2; let useBodyf = true; let minBodyATR: f64 = 0.25; let useEmaf = false;
let showRes = true; let showSup = true; let brokenPolicy: i32 = 2; let keepBrokenN: i32 = 2;
let showBrkLbl = true; let showRtLbl = true; let tlCleanEff = true; let tlExtend: i32 = 8;
let resCol: i32 = 0; let supCol: i32 = 0; let brokenCol: i32 = 0; let tlLabMax: i32 = 10;
let showE9 = false; let showE21 = false; let showE50 = false; let showE200 = false;

let tlE9 = new Ema(9); let tlE21 = new Ema(21); let tlE50 = new Ema(50); let tlE200 = new Ema(200);
let volSma = new Sma(20);
let tlPh = new PivotHigh(8, 8);
let tlPl = new PivotLow(8, 8);

class TL {
  slot: i32 = 0; id: i32 = 0;
  x1: i32 = 0; y1: f64 = 0.0; x2: i32 = 0; y2: f64 = 0.0; slope: f64 = 0.0; isRes: bool = false;
  score: f64 = 0.0; touches: i32 = 0; viol: i32 = 0; lastTouch: i32 = 0; createdBar: i32 = 0;
  broken: bool = false; brokeBar: i32 = 0; pending: bool = false; pendingBar: i32 = 0;
  retestSeen: bool = false; retestBar: i32 = 0; retestConf: bool = false; failed: bool = false;
}
const TL_CAP = 64;
function makeTls(): TL[] { const out: TL[] = []; for (let i = 0; i < TL_CAP; i++) { const x = new TL(); x.slot = i; out.push(x); } return out; }
const tlPool = makeTls();
const tlLines = makeLines(700, TL_CAP);
const tlUsed = new StaticArray<bool>(TL_CAP);
const tlOrd = new StaticArray<i32>(TL_CAP);    // live lines in creation order (Pine array order)
let tlN: i32 = 0;
let tlNextId: i32 = 0;

const tlLabs = makeLabels(800, 30);
let tlLabCount: i32 = 0;

// pivots, oldest first
const PIV_CAP = 61;
class PivList {
  n: i32 = 0;
  b: StaticArray<i32> = new StaticArray<i32>(PIV_CAP);
  p: StaticArray<f64> = new StaticArray<f64>(PIV_CAP);
  s: StaticArray<f64> = new StaticArray<f64>(PIV_CAP);
  shift(): void {
    for (let i = 0; i < this.n - 1; i++) { this.b[i] = this.b[i + 1]; this.p[i] = this.p[i + 1]; this.s[i] = this.s[i + 1]; }
    this.n -= 1;
  }
  push(bb: i32, pp: f64, ss: f64): void {
    if (this.n >= PIV_CAP) this.shift();
    this.b[this.n] = bb; this.p[this.n] = pp; this.s[this.n] = ss; this.n += 1;
  }
  trim(maxA: i32): void {
    while (this.n > 0 && unchecked(this.b[0]) < barIdx - maxA) this.shift();
    while (this.n > 60) this.shift();
  }
}
let phList = new PivList();
let plList = new PivList();

// validator results
let vTc: i32 = 0; let vVc: i32 = 0; let vLastT: i32 = 0; let vDev: f64 = 0.0;

function tlVal(y1: f64, slope: f64, x1: i32, b: i32): f64 { return y1 + slope * f64(b - x1); }

// One pass over the candidate span; exits early once violations exceed the maximum.
function tlValidate(x1: i32, y1: f64, slope: f64, isRes: bool, x2: i32, tolM: f64, gap: i32): void {
  let tc = 0; let vc = 0; let dsum = 0.0; let lastT = -999999; let prevV = false;
  if (x1 <= x2) {
    for (let b = x1; b <= x2; b++) {
      const off = barIdx - b;
      if (off >= 0 && off <= 1000) {
        const lv = y1 + slope * f64(b - x1);
        let atb = histAt(hAtr, off);
        if (isNaN(atb)) atb = atrNow;
        const tol = atb * tolM;
        const px = isRes ? histAt(hHi, off) : histAt(hLo, off);
        const cl = histAt(hCl, off);
        const d = Math.abs(px - lv);
        if (d <= tol && (b - lastT) >= gap) { tc += 1; dsum += d; lastT = b; }
        const v = isRes ? cl > lv + tol : cl < lv - tol;
        if (v && !prevV) vc += 1;
        prevV = v;
      }
      if (vc > maxViol) break;
    }
  }
  vTc = tc; vVc = vc; vLastT = lastT; vDev = tc > 0 ? dsum / f64(tc) : 0.0;
}

function tlAlreadyBroken(x1: i32, y1: f64, slope: f64, isRes: bool, fromB: i32, toB: i32, tolM: f64): bool {
  if (fromB > toB) return false;
  for (let b = fromB; b <= toB; b++) {
    const off = barIdx - b;
    if (off >= 0 && off <= 1000) {
      const lv = y1 + slope * f64(b - x1);
      let a = histAt(hAtr, off);
      if (isNaN(a)) a = atrNow;
      const tol = a * tolM;
      const cl = histAt(hCl, off);
      if (isRes ? cl > lv + tol : cl < lv - tol) return true;
    }
  }
  return false;
}

function tlScore(tc: i32, vc: i32, avgDev: f64, tolAbs: f64, span: i32, lastT: i32, strA: f64, strB: f64): f64 {
  const sTouch = Math.min(f64(tc), 6.0) / 6.0 * 30.0;
  const sSpan = Math.min(f64(span) / (f64(maxAnalyze) * 0.6), 1.0) * 15.0;
  const sResp = tolAbs > 0.0 ? Math.max(0.0, 1.0 - avgDev / tolAbs) * 20.0 : 0.0;
  const age = f64(Math.max(0, barIdx - lastT));
  const sRec = Math.max(0.0, 1.0 - age / (f64(maxAnalyze) * 0.5)) * 15.0;
  const sStruct = (strA + strB) / 2.0 * 20.0;
  const pen = f64(vc) * 12.0;
  return Math.max(0.0, Math.min(100.0, sTouch + sSpan + sResp + sRec + sStruct - pen));
}

function tlPushLabel(y: f64, word: string, c: i32, below: bool): void {
  const lb = tlLabs[tlLabCount % tlLabMax];
  tlLabCount += 1;
  sb_clear(); sb_text(word);
  lb.set(t, y).text(str_tag_sb).style(below ? LabelStyle.PointerUp : LabelStyle.PointerDown)
    .fill(alpha(c, 0.88)).color(ink.WHITE).size(9);
}

function tlRemoveAt(pos: i32): void {
  const s = unchecked(tlOrd[pos]);
  tlLines[s].delete();
  tlUsed[s] = false;
  for (let i = pos; i < tlN - 1; i++) tlOrd[i] = tlOrd[i + 1];
  tlN -= 1;
}

function tlFreeSlot(): i32 {
  for (let i = 0; i < TL_CAP; i++) if (!unchecked(tlUsed[i])) return i;
  return -1;
}

// returns true when a new line was created
function tlAdd(isRes: bool, x1: i32, y1: f64, x2: i32, y2: f64, slope: f64, tc: i32, vc: i32, sc: f64, lastT: i32): bool {
  for (let k = 0; k < tlN; k++) {
    const tl = tlPool[unchecked(tlOrd[k])];
    if (tl.isRes == isRes && !tl.broken) {
      const v1 = tlVal(tl.y1, tl.slope, tl.x1, barIdx);
      const v2 = tlVal(y1, slope, x1, barIdx);
      if (Math.abs(v1 - v2) <= atrNow * 0.5 && Math.abs(tl.slope - slope) <= atrNow * 0.08) {
        if (sc > tl.score) {
          tl.x1 = x1; tl.y1 = y1; tl.x2 = x2; tl.y2 = y2; tl.slope = slope;
          tl.touches = tc; tl.viol = vc; tl.score = sc; tl.lastTouch = lastT;
        }
        return false;
      }
    }
  }
  let s = tlFreeSlot();
  if (s < 0) { tlRemoveAt(0); s = tlFreeSlot(); }
  const tl = tlPool[s];
  tl.id = tlNextId; tl.x1 = x1; tl.y1 = y1; tl.x2 = x2; tl.y2 = y2; tl.slope = slope; tl.isRes = isRes;
  tl.score = sc; tl.touches = tc; tl.viol = vc; tl.lastTouch = lastT; tl.createdBar = barIdx;
  tl.broken = false; tl.brokeBar = 0; tl.pending = false; tl.pendingBar = 0;
  tl.retestSeen = false; tl.retestBar = 0; tl.retestConf = false; tl.failed = false;
  tlUsed[s] = true;
  tlOrd[tlN] = s; tlN += 1;
  const x1t = bars.at(x1); const x2t = bars.at(x2);
  if (!isNaN(x1t) && !isNaN(x2t)) tlLines[s].set(x1t, y1, x2t, y2).color(isRes ? resCol : supCol).width(1.0).style(LineStyle.Solid);
  return true;
}

function tlPrune(isRes: bool): void {
  while (true) {
    let cnt = 0; let worstI = -1; let worstS = 1e10;
    for (let k = 0; k < tlN; k++) {
      const tl = tlPool[unchecked(tlOrd[k])];
      if (tl.isRes == isRes && !tl.broken) {
        cnt += 1;
        if (tl.score < worstS) { worstS = tl.score; worstI = k; }
      }
    }
    if (cnt > maxPerSide && worstI >= 0) tlRemoveAt(worstI);
    else break;
  }
}

let alNewStrongRes = false; let alNewStrongSup = false;
let alBullBreak = false; let alBearBreak = false; let alBullRetest = false; let alBearRetest = false;
let alBullConf = false; let alBearConf = false;
// setup word: 0 None, 1 BREAKOUT, 2 BREAKDOWN, 3 BULL RETEST, 4 BEAR RETEST, 5 BULL RETEST OK, 6 BEAR RETEST OK
const SETUP_WORDS: StaticArray<string> = ["None", "BREAKOUT", "BREAKDOWN", "BULL RETEST", "BEAR RETEST", "BULL RETEST OK", "BEAR RETEST OK"];
let setupCode: i32 = 0; let setupBar: i32 = 0; let setupId: i32 = -1;

function tlPivotSide(isRes: bool, pv: f64, list: PivList, prom: f64): void {
  const pb = barIdx - L;
  const pst = isRes ? (pv >= prom ? 1.0 : 0.6) : (pv <= prom ? 1.0 : 0.6);
  list.push(pb, pv, pst);
  list.trim(maxAnalyze);
  const n = list.n;
  if (n >= 2) {
    const startI = max<i32>(0, n - 1 - pairDepth);
    const endI = n - 2;
    for (let i = startI; i <= endI; i++) {
      const ab = unchecked(list.b[i]); const ap = unchecked(list.p[i]); const ast = unchecked(list.s[i]);
      const span = pb - ab;
      if (span >= minDist && ab >= barIdx - maxAnalyze) {
        const slope = (pv - ap) / f64(span);
        const slopeOk = anySlope || (isRes ? slope <= atrNow * 0.02 : slope >= -atrNow * 0.02);
        // cheap blind-window check first, then the span validation (both required)
        if (slopeOk && !tlAlreadyBroken(ab, ap, slope, isRes, pb + 1, barIdx, tolATR)) {
          tlValidate(ab, ap, slope, isRes, pb, tolATR, clusterG);
          if (vTc >= minTouches && vVc <= maxViol) {
            const sc = tlScore(vTc, vVc, vDev, atrNow * tolATR, span, vLastT, ast, pst);
            if (sc >= minScore) {
              if (tlAdd(isRes, ab, ap, pb, pv, slope, vTc, vVc, sc, vLastT)) {
                tlNextId += 1;
                if (sc >= strongThr) { if (isRes) alNewStrongRes = true; else alNewStrongSup = true; }
              }
            }
          }
        }
      }
    }
    tlPrune(isRes);
  }
}

function tlStep(emaBullOk: bool, emaBearOk: bool, volOk: bool, bodyOk: bool, brkDist: f64): void {
  alNewStrongRes = false; alNewStrongSup = false;
  alBullBreak = false; alBearBreak = false; alBullRetest = false; alBearRetest = false;
  alBullConf = false; alBearConf = false;
  const high = bar.high(); const low = bar.low(); const close = bar.close(); const open = bar.open();
  const ph = tlPh.update(high);
  const pl = tlPl.update(low);
  if (!tlOn) return;
  const w = max<i32>(3, L * 3);
  if (!isNaN(ph)) {
    let prom = -Infinity;
    for (let k = L; k < L + w; k++) { const v = histAt(hHi, k); if (!isNaN(v)) prom = Math.max(prom, v); }
    tlPivotSide(true, ph, phList, prom);
  }
  if (!isNaN(pl)) {
    let prom = Infinity;
    for (let k = L; k < L + w; k++) { const v = histAt(hLo, k); if (!isNaN(v)) prom = Math.min(prom, v); }
    tlPivotSide(false, pl, plList, prom);
  }

  // breakout / retest state machine
  for (let k = 0; k < tlN; k++) {
    const tl = tlPool[unchecked(tlOrd[k])];
    const lv = tlVal(tl.y1, tl.slope, tl.x1, barIdx);
    const doBreak = !tl.broken && barIdx > tl.x2;
    const doRetest = tl.broken && enableRetest && !tl.failed && barIdx > tl.brokeBar && barIdx - tl.brokeBar <= retestWindow;
    if (doBreak) {
      const pierce = tl.isRes
        ? (aggressive ? high > lv + brkDist : close > lv + brkDist)
        : (aggressive ? low < lv - brkDist : close < lv - brkDist);
      const closeOk = !requireClose || (tl.isRes ? close > lv : close < lv);
      const filtOk = volOk && bodyOk && (tl.isRes ? emaBullOk : emaBearOk);
      const raw = pierce && closeOk && filtOk;
      let confirm = false;
      if (raw && !secondConf) confirm = true;
      if (raw && secondConf && !tl.pending) { tl.pending = true; tl.pendingBar = barIdx; }
      if (raw && secondConf && tl.pending && barIdx > tl.pendingBar) confirm = true;
      if (!raw && tl.pending && barIdx > tl.pendingBar) tl.pending = false;
      if (confirm) {
        tl.broken = true; tl.brokeBar = barIdx; tl.pending = false;
        setupBar = barIdx; setupId = tl.id; setupCode = tl.isRes ? 1 : 2;
        if (tl.isRes) alBullBreak = true; else alBearBreak = true;
        if (showBrkLbl) tlPushLabel(tl.isRes ? low - atrNow * 0.6 : high + atrNow * 0.6, unchecked(SETUP_WORDS[setupCode]), tl.isRes ? resCol : supCol, tl.isRes);
      }
    }
    if (doRetest) {
      const rtol = atrNow * retestTolATR;
      const failNow = tl.isRes ? close < lv - rtol : close > lv + rtol;
      if (failNow) tl.failed = true;
      const hit = tl.isRes ? low <= lv + rtol : high >= lv - rtol;
      if (!tl.failed && !tl.retestSeen && hit) {
        tl.retestSeen = true; tl.retestBar = barIdx;
        setupBar = barIdx; setupId = tl.id; setupCode = tl.isRes ? 3 : 4;
        if (tl.isRes) alBullRetest = true; else alBearRetest = true;
        if (showRtLbl) tlPushLabel(tl.isRes ? low - atrNow * 0.5 : high + atrNow * 0.5, "RETEST", ink.BLUE, tl.isRes);
      }
      const confOk = tl.isRes
        ? (close > lv + rtol * 0.5 && close > open && emaBullOk)
        : (close < lv - rtol * 0.5 && close < open && emaBearOk);
      if (!tl.failed && tl.retestSeen && !tl.retestConf && barIdx > tl.retestBar && confOk) {
        tl.retestConf = true;
        setupBar = barIdx; setupId = tl.id; setupCode = tl.isRes ? 5 : 6;
        if (tl.isRes) alBullConf = true; else alBearConf = true;
        if (showRtLbl) tlPushLabel(tl.isRes ? low - atrNow * 0.7 : high + atrNow * 0.7, "CONFIRMED RETEST", tl.isRes ? ink.TEAL : ink.RED, tl.isRes);
      }
    }
  }
  if (setupCode != 0 && barIdx - setupBar > max<i32>(20, retestWindow)) { setupCode = 0; setupId = -1; }

  // garbage collection (original rules)
  for (let k = tlN - 1; k >= 0; k--) {
    if (k >= tlN) continue;
    const tl = tlPool[unchecked(tlOrd[k])];
    let kill = false;
    if (tl.broken && barIdx - tl.brokeBar > retestWindow + 60) kill = true;
    if (!tl.broken && tl.x1 < barIdx - maxAnalyze * 2) kill = true;
    if (!tl.broken) {
      const lv = tlVal(tl.y1, tl.slope, tl.x1, barIdx);
      if (Math.abs(lv - close) > atrNow * 20.0) kill = true;
    }
    if (kill) {
      if (setupId == tl.id) setupId = -1;
      tlRemoveAt(k);
    }
  }
  while (true) {
    let cnt = 0; let oldI = -1; let oldB: i32 = i32.MAX_VALUE;
    for (let k = 0; k < tlN; k++) {
      const tl = tlPool[unchecked(tlOrd[k])];
      if (tl.broken) { cnt += 1; if (tl.brokeBar < oldB) { oldB = tl.brokeBar; oldI = k; } }
    }
    if (cnt > 8 && oldI >= 0) {
      if (setupId == tlPool[unchecked(tlOrd[oldI])].id) setupId = -1;
      tlRemoveAt(oldI);
    } else break;
  }
}

let topScore: f64 = 0.0; let hasRes = false; let hasSup = false;

// rendering on the newest bar only (only the final state is ever shown)
function tlRender(): void {
  topScore = 0.0; hasRes = false; hasSup = false;
  let bestResId = -1; let bestSupId = -1; let bestResS = -1.0; let bestSupS = -1.0;
  for (let k = 0; k < tlN; k++) {
    const tl = tlPool[unchecked(tlOrd[k])];
    if (tl.broken) continue;
    topScore = Math.max(topScore, tl.score);
    if (tl.isRes) { hasRes = true; if (tl.score > bestResS) { bestResS = tl.score; bestResId = tl.id; } }
    else { hasSup = true; if (tl.score > bestSupS) { bestSupS = tl.score; bestSupId = tl.id; } }
  }
  for (let k = 0; k < tlN; k++) {
    const tl = tlPool[unchecked(tlOrd[k])];
    let rightX = tl.broken ? min<i32>(barIdx, tl.brokeBar + retestWindow) : barIdx + tlExtend;
    rightX = max<i32>(rightX, tl.x2);
    let vis = tl.isRes ? showRes : showSup;
    if (tl.broken) {
      let newer = 0;
      for (let j = 0; j < tlN; j++) { const o = tlPool[unchecked(tlOrd[j])]; if (o.broken && o.brokeBar > tl.brokeBar) newer += 1; }
      vis = vis && (brokenPolicy == 1 || (brokenPolicy == 2 && newer < keepBrokenN));
    }
    if (tlCleanEff) vis = vis && (tl.id == bestResId || tl.id == bestSupId || tl.id == setupId);
    const strong = tl.score >= strongThr;
    const base = tl.broken ? brokenCol : (tl.isRes ? resCol : supCol);
    const a = vis ? (tl.broken ? 0.55 : (strong ? 1.0 : 0.65)) : 0.0;
    const ln = tlLines[tl.slot];
    const x1t = bars.at(tl.x1); const x2t = bars.at(rightX);
    if (isNaN(x1t) || isNaN(x2t) || a == 0.0) { ln.delete(); continue; }
    ln.set(x1t, tl.y1, x2t, tlVal(tl.y1, tl.slope, tl.x1, rightX))
      .color(alpha(base, a))
      .width(tl.broken ? 1.0 : (strong ? 3.0 : 1.0))
      .style(tl.broken ? LineStyle.Dotted : (strong ? LineStyle.Solid : LineStyle.Dashed));
  }
}

// ===========================================================================
//  DASHBOARD helpers
// ===========================================================================
function tfLabel(sec: f64): string {
  if (sec < 60.0) return "<1m";
  if (sec == 60.0) return "1m";
  if (sec == 120.0) return "2m";
  if (sec == 180.0) return "3m";
  if (sec == 300.0) return "5m";
  if (sec == 600.0) return "10m";
  if (sec == 900.0) return "15m";
  if (sec == 1800.0) return "30m";
  if (sec == 2700.0) return "45m";
  if (sec == 3600.0) return "1H";
  if (sec == 7200.0) return "2H";
  if (sec == 14400.0) return "4H";
  if (sec == 21600.0) return "6H";
  if (sec == 28800.0) return "8H";
  if (sec == 43200.0) return "12H";
  if (sec == 86400.0) return "1D";
  if (sec == 259200.0) return "3D";
  if (sec == 604800.0) return "1W";
  return "TF";
}

function setCell(r: i32, a: string, b: string): void {
  switch (r) {
    case 0: str_d0a(a); str_d0b(b); break;
    case 1: str_d1a(a); str_d1b(b); break;
    case 2: str_d2a(a); str_d2b(b); break;
    case 3: str_d3a(a); str_d3b(b); break;
    case 4: str_d4a(a); str_d4b(b); break;
    case 5: str_d5a(a); str_d5b(b); break;
    case 6: str_d6a(a); str_d6b(b); break;
    case 7: str_d7a(a); str_d7b(b); break;
    case 8: str_d8a(a); str_d8b(b); break;
    case 9: str_d9a(a); str_d9b(b); break;
    case 10: str_d10a(a); str_d10b(b); break;
    case 11: str_d11a(a); str_d11b(b); break;
    case 12: str_d12a(a); str_d12b(b); break;
    case 13: str_d13a(a); str_d13b(b); break;
    case 14: str_d14a(a); str_d14b(b); break;
    case 15: str_d15a(a); str_d15b(b); break;
    default: str_d16a(a); str_d16b(b); break;
  }
}

// fill: 0 no trend, 1 bullish, 2 bearish, 3 panel; text: see the table declaration
function setCellColor(r: i32, fillIdx: f64, textIdx: f64): void {
  switch (r) {
    case 1: out_df1(fillIdx); out_dt1(textIdx); break;
    case 2: out_df2(fillIdx); out_dt2(textIdx); break;
    case 3: out_df3(fillIdx); out_dt3(textIdx); break;
    case 4: out_df4(fillIdx); out_dt4(textIdx); break;
    case 5: out_df5(fillIdx); out_dt5(textIdx); break;
    case 6: out_df6(fillIdx); out_dt6(textIdx); break;
    case 7: out_df7(fillIdx); out_dt7(textIdx); break;
    case 8: out_df8(fillIdx); out_dt8(textIdx); break;
    case 9: out_df9(fillIdx); out_dt9(textIdx); break;
    case 10: out_df10(fillIdx); out_dt10(textIdx); break;
    case 11: out_df11(fillIdx); out_dt11(textIdx); break;
    case 12: out_df12(fillIdx); out_dt12(textIdx); break;
    case 13: out_df13(fillIdx); out_dt13(textIdx); break;
    case 14: out_df14(fillIdx); out_dt14(textIdx); break;
    case 15: out_df15(fillIdx); out_dt15(textIdx); break;
    default: out_df16(fillIdx); out_dt16(textIdx); break;
  }
}

let dashOn = true; let dashPos: i32 = 7; let dashSize: i32 = 1; let dashTL = true; let dashCtx = true;
const FONT_SIZES: StaticArray<f64> = [9.0, 11.0, 13.0, 15.0];

function drawDashboard(): void {
  setCell(0, isLite ? "AIO - Lite" : "AIO - Std", tfLabel(chartSec));
  let r = 1;
  if (mtfOn) {
    for (let i = 0; i < ROWS; i++) {
      if (!rowUse(i)) continue;
      const v = rowVal(i);
      setCell(r, unchecked(ROW_NAME[i]), v == 1 ? "Bullish" : v == -1 ? "Bearish" : "-");
      setCellColor(r, v == 1 ? 1.0 : v == -1 ? 2.0 : 0.0, 0.0);
      r += 1;
    }
  }
  if (tlOn && dashTL) {
    const trendBull = tlTrendBull; const trendBear = tlTrendBear;
    setCell(r, "TL trend", trendBull ? "BULLISH" : trendBear ? "BEARISH" : "NEUTRAL");
    setCellColor(r, 3.0, trendBull ? 1.0 : trendBear ? 2.0 : 4.0); r += 1;
    setCell(r, "TL lines", "R " + (hasRes ? "ok" : "-") + "  S " + (hasSup ? "ok" : "-"));
    setCellColor(r, 3.0, 5.0); r += 1;
    setCell(r, "TL setup", unchecked(SETUP_WORDS[setupCode]));
    const bullSetup = setupCode == 1 || setupCode == 3 || setupCode == 5;
    const bearSetup = setupCode == 2 || setupCode == 4 || setupCode == 6;
    setCellColor(r, 3.0, bullSetup ? 1.0 : bearSetup ? 2.0 : 4.0); r += 1;
    const strTxt = topScore > 0.0 ? (topScore >= strongThr ? "STRONG" : topScore >= strongThr * 0.7 ? "MODERATE" : "WEAK") : "-";
    setCell(r, "TL strength", strTxt);
    setCellColor(r, 3.0, topScore >= strongThr ? 1.0 : topScore >= strongThr * 0.7 ? 3.0 : 4.0); r += 1;
  }
  if (dashCtx) {
    const lonOn = orbs[0].enabled; const nyOn = orbs[1].enabled; const gxOn = orbs[2].enabled;
    if (lonOn || nyOn || gxOn) {
      let o = "";
      if (lonOn) o = "LDN " + orbStatus(orbs[0]);
      if (nyOn) o = (o.length > 0 ? o + "  " : "") + "NY " + orbStatus(orbs[1]);
      if (gxOn) o = (o.length > 0 ? o + "  " : "") + "GLX " + orbStatus(orbs[2]);
      setCell(r, "ORB 15m", o);
      setCellColor(r, 3.0, 5.0); r += 1;
    }
    if (sdOn) {
      const z = !sdSupported ? "n/a above 4H" : "Buy " + sdDem.live().toString() + "  Sell " + sdSup.live().toString();
      setCell(r, "4H zones", z);
      setCellColor(r, 3.0, 5.0); r += 1;
    }
    if (ribOn) {
      setCell(r, "EMA " + ribLen.toString(), ribDir == 1 ? "Bullish" : ribDir == -1 ? "Bearish" : "-");
      setCellColor(r, 3.0, ribDir == 1 ? 6.0 : ribDir == -1 ? 7.0 : 4.0); r += 1;
    }
  }
  const shown = r;
  // every cell must be written for the table to show this bar
  while (r <= 16) { setCell(r, "", ""); setCellColor(r, 3.0, 0.0); r += 1; }
  out_dash_rows(dashOn ? f64(shown) : 0.0);
  out_dash_posi(f64(dashPos));
  out_dash_font(unchecked(FONT_SIZES[dashSize]));
}

// ===========================================================================
//  onStart: read every setting once
// ===========================================================================
let tlTrendBull = false; let tlTrendBear = false;

function packed(v: f64, a: f64): i32 { return alpha(fromPacked(v), a); }

function onStart(): void {
  chartSec = p_chart_interval_sec();
  if (!(chartSec > 0.0)) chartSec = 60.0;
  bars = new BarTimes(25000, chartSec);
  isLite = p_perf_mode() == 0.0;
  cleanMode = pb_clean_mode();

  atr14 = new Atr(14);

  showEma = pb_show_ema(); emaFillOn = pb_ema_fill();
  emaF = new Ema(i32(p_fast_len()));
  emaS = new Ema(i32(p_slow_len()));
  emaCross = new Cross();

  ribOn = pb_rib_on(); ribLen = i32(p_rib_len()); ribRule = i32(p_rib_rule());
  ribEmaH = new Ema(ribLen); ribEmaC = new Ema(ribLen);

  // 1 MTF
  mtfOn = pb_mtf_on(); mtfMethod = i32(p_mtf_method());
  swingLen = i32(p_swing_len()); mtfFast = i32(p_mtf_ema_fast()); mtfSlow = i32(p_mtf_ema_slow());
  rowOn[0] = pb_row_1m(); rowOn[1] = pb_row_3m(); rowOn[2] = pb_row_5m(); rowOn[3] = pb_row_15m();
  rowOn[4] = pb_row_1h(); rowOn[5] = pb_row_4h(); rowOn[6] = pb_row_1d(); rowOn[7] = pb_row_1w();
  rows = [];
  for (let i = 0; i < ROWS; i++) rows.push(new MtfRow(swingLen, mtfFast, mtfSlow));
  localRow = new MtfRow(swingLen, mtfFast, mtfSlow);
  localRowIdx = -1;
  for (let i = 0; i < ROWS; i++) if (Math.abs(unchecked(ROW_SEC[i]) - chartSec) < 0.5) localRowIdx = i;

  // 2 FVG
  showFvg = pb_show_fvg(); fvgMinAtr = p_fvg_min_atr();
  fvgMaxEff = i32(p_fvg_max()); if (isLite && fvgMaxEff > 5) fvgMaxEff = 5;
  fvgWick = p_fvg_mitig() == 0.0;
  fvgKeepEff = pb_fvg_keep() && !isLite; fvgKeepN = i32(p_fvg_keep_n());
  fvgMid = pb_fvg_mid(); fvgExt = i32(p_fvg_extend());
  fvgBullCol = packed(p_fvg_bull_col(), 0.25);
  fvgBearCol = packed(p_fvg_bear_col(), 0.55);
  fvgBorderCol = packed(p_fvg_border_col(), 1.0);
  fvgMidCol = packed(p_fvg_mid_col(), 1.0);

  // 4 ORB
  orbSignals = pb_orb_signals(); orbFilter = pb_orb_filter(); orbRetest = pb_orb_retest(); orbRtTol = p_orb_rt_tol();
  orbRequireFull = pb_orb_require_full(); orbShowBox = pb_orb_box(); orbShowMid = pb_orb_mid(); orbLabels = pb_orb_labels();
  orbMarkers = pb_orb_markers(); orbExt = i32(p_orb_ext());
  orbKeepN = (cleanMode || isLite) ? 0 : i32(p_orb_hist());
  orbs = [new Orb(), new Orb(), new Orb()];
  orbSetup(orbs[0], pb_orb_lon_on(), "LDN", fromPacked(p_orb_lon_col()), 0,
    p_orb_lon_range_start(), p_orb_lon_range_end(), p_orb_lon_range_tz(), p_orb_lon_active_start(), p_orb_lon_active_end(), p_orb_lon_active_tz());
  orbSetup(orbs[1], pb_orb_ny_on(), "NY", fromPacked(p_orb_ny_col()), 1,
    p_orb_ny_range_start(), p_orb_ny_range_end(), p_orb_ny_range_tz(), p_orb_ny_active_start(), p_orb_ny_active_end(), p_orb_ny_active_tz());
  orbSetup(orbs[2], pb_orb_glx_on(), "GLX", fromPacked(p_orb_glx_col()), 2,
    p_orb_glx_range_start(), p_orb_glx_range_end(), p_orb_glx_range_tz(), p_orb_glx_active_start(), p_orb_glx_active_end(), p_orb_glx_active_tz());

  // 6 trendlines
  tlOn = pb_tl_on();
  const adaptLen = chartSec <= 60.0 ? 12 : chartSec <= 300.0 ? 10 : chartSec <= 900.0 ? 9 : chartSec <= 3600.0 ? 8 : chartSec <= 14400.0 ? 7 : 6;
  L = pb_auto_adapt() ? adaptLen : i32(p_pivot_len());
  if (L < 2) L = 2;
  minTouches = i32(p_min_touches()); maxPerSide = i32(p_max_per_side()); maxAnalyze = i32(p_max_analyze());
  minDist = max<i32>(i32(p_min_pivot_dist()), L); clusterG = max<i32>(2, L);
  strongThr = p_strong_thr(); minScore = p_min_score(); tolATR = p_tol_atr(); pairDepth = i32(p_pair_depth());
  maxViol = i32(p_max_viol()); anySlope = p_slope_mode() == 1.0;
  aggressive = p_break_mode() == 0.0; requireClose = pb_require_close(); secondConf = pb_second_conf();
  enableRetest = pb_enable_retest(); retestTolATR = p_retest_tol(); retestWindow = i32(p_retest_window());
  useATRf = pb_use_atr_f(); atrBreakMult = p_atr_break(); useVolf = pb_use_vol_f(); volMult = p_vol_mult();
  useBodyf = pb_use_body_f(); minBodyATR = p_min_body(); useEmaf = pb_use_ema_f();
  showRes = pb_show_res(); showSup = pb_show_sup(); brokenPolicy = i32(p_broken_policy()); keepBrokenN = i32(p_keep_broken_n());
  showBrkLbl = pb_show_brk_lbl(); showRtLbl = pb_show_rt_lbl();
  tlCleanEff = pb_tl_clean() || cleanMode || isLite; tlExtend = i32(p_tl_extend());
  resCol = fromPacked(p_res_col()); supCol = fromPacked(p_sup_col()); brokenCol = fromPacked(p_broken_col());
  tlLabMax = isLite ? 10 : 30;
  showE9 = pb_show_e9(); showE21 = pb_show_e21(); showE50 = pb_show_e50(); showE200 = pb_show_e200();
  volSma = new Sma(i32(p_vol_len()));
  tlPh = new PivotHigh(L, L);
  tlPl = new PivotLow(L, L);

  // 7 S&D
  sdOn = pb_sd_on();
  sdSupported = chartSec < 86400.0 && chartSec <= 14400.0;
  sdActive = sdOn && sdSupported;
  sdAtr = new Atr(i32(p_sd_atr_len()));
  sdDisp = p_sd_disp(); sdBos = pb_sd_bos(); sdBosLen = i32(p_sd_bos_len()); sdBaseMax = i32(p_sd_base_max());
  sdBaseBody = p_sd_base_body(); sdReqBase = pb_sd_req_base(); sdProxBody = p_sd_prox() == 0.0; sdMaxH = p_sd_max_h();
  sdInvClose = p_sd_invalid() == 0.0; sdShowN = i32(p_sd_show_n()); sdTrack = i32(p_sd_track()); sdShowInv = pb_sd_show_inv();
  sdExt = i32(p_sd_ext()); sdDemCol = fromPacked(p_sd_dem_col()); sdSupCol = fromPacked(p_sd_sup_col());
  sdFillA = (100.0 - p_sd_fill_t()) / 100.0;

  // 10 display
  dashOn = pb_dash_on(); dashPos = i32(p_dash_pos()); dashSize = i32(p_dash_size());
  dashTL = pb_dash_tl(); dashCtx = pb_dash_ctx();
}

// ===========================================================================
//  onBar
// ===========================================================================
let sdLocalPrevT: f64 = NaN;
let pO: f64 = NaN; let pH: f64 = NaN; let pL: f64 = NaN; let pC: f64 = NaN;

function gate(b: bool): f64 { return b ? 1.0 : 0.0; }

function onBar(): void {
  t = bar.time();
  bars.update(t);
  barIdx = bars.index();
  const open = bar.open(); const high = bar.high(); const low = bar.low(); const close = bar.close();

  // ---- shared series ----
  atrVal = atr14.update(high, low, close);
  atrNow = isNaN(atrVal) ? high - low : atrVal;
  if (atrNow <= 0.0) atrNow = 0.0001 * Math.max(1.0, Math.abs(close));
  const slot = barIdx % HIST;
  hHi[slot] = high; hLo[slot] = low; hCl[slot] = close; hAtr[slot] = atrVal;

  // ---- 5 EMA 9/20 ----
  const ef = emaF.update(close);
  const es = emaS.update(close);
  emaBullState = ef > es;
  emaBearState = ef < es;
  const crossed = emaCross.update(ef, es);
  out_ema_fast(showEma ? ef : NaN);
  out_ema_slow(showEma ? es : NaN);
  out_ema_state(showEma && emaFillOn && !isNaN(ef) && !isNaN(es) ? (emaBullState ? 0.0 : 1.0) : NaN);

  // ---- 8 ribbon ----
  const rH = ribEmaH.update(high);
  const rC = ribEmaC.update(close);
  const prevDir = ribDir;
  if (ribRule == 0) {
    if (close > Math.max(rH, rC)) ribDir = 1; else if (close < Math.min(rH, rC)) ribDir = -1;
  } else if (ribRule == 1) {
    if (close > rC) ribDir = 1; else if (close < rC) ribDir = -1;
  } else {
    if (rC > ribCPrev) ribDir = 1; else if (rC < ribCPrev) ribDir = -1;
  }
  ribCPrev = rC;
  out_rib_h(ribOn ? rH : NaN);
  out_rib_c(ribOn ? rC : NaN);
  out_rib_state(ribDir == 1 ? 0.0 : ribDir == -1 ? 1.0 : 2.0);
  const ribFlipUp = ribOn && ribDir == 1 && prevDir == -1;
  const ribFlipDn = ribOn && ribDir == -1 && prevDir == 1;

  // ---- 1 MTF rows ----
  if (localRowIdx >= 0) localRow.feed(high, low, close, mtfMethod);
  if (rowUse(1)) feedStream(1, in_c3m_cells(), in_c3m_view());
  if (rowUse(2)) feedStream(2, in_c5m_cells(), in_c5m_view());
  if (rowUse(3)) feedStream(3, in_c15m_cells(), in_c15m_view());
  if (rowUse(4)) feedStream(4, in_c1h_cells(), in_c1h_view());
  feedStream4h(in_c4h_cells(), in_c4h_view());
  if (rowUse(6)) feedStream(6, in_c1d_cells(), in_c1d_view());
  if (rowUse(7)) feedStream(7, in_c1w_cells(), in_c1w_view());
  // a 4H chart feeds the zones from its own bars: the previous bar is the last closed 4H candle
  if (Math.abs(chartSec - 14400.0) < 0.5) {
    if (t != sdLocalPrevT) {
      if (!isNaN(pC)) sdFeedCandle(sdLocalPrevT, pO, pH, pL, pC);
      sdLocalPrevT = t;
    }
    pO = open; pH = high; pL = low; pC = close;
  }
  let anyRow = false; let allBull = true; let allBear = true;
  for (let i = 0; i < ROWS; i++) {
    if (!rowUse(i)) continue;
    anyRow = true;
    const v = rowVal(i);
    if (v != 1) allBull = false;
    if (v != -1) allBear = false;
  }
  allBull = anyRow && allBull; allBear = anyRow && allBear;
  const mtfBullFlip = allBull && !allBullPrev;
  const mtfBearFlip = allBear && !allBearPrev;
  allBullPrev = allBull; allBearPrev = allBear;

  // ---- 2 FVG ----
  if (showFvg) fvgStep();

  // ---- 4 ORB ----
  for (let i = 0; i < 3; i++) orbStep(orbs[i]);

  // ---- 7 S&D ----
  sdChartStep();

  // ---- 6 trendlines ----
  const e9 = tlE9.update(close); const e21 = tlE21.update(close); const e50 = tlE50.update(close); const e200 = tlE200.update(close);
  const vs = volSma.update(bar.volume());
  const e50Bull = isNaN(e50) ? false : close > e50;
  const e50Bear = isNaN(e50) ? false : close < e50;
  const e200Bull = isNaN(e200) ? true : close > e200;
  const e200Bear = isNaN(e200) ? true : close < e200;
  const stackBull = e9 > e21 && (isNaN(e50) || e21 > e50);
  const stackBear = e9 < e21 && (isNaN(e50) || e21 < e50);
  tlTrendBull = e50Bull && e200Bull && stackBull;
  tlTrendBear = e50Bear && e200Bear && stackBear;
  const volOk = !useVolf || isNaN(bar.volume()) || isNaN(vs) || bar.volume() > vs * volMult;
  const bodyOk = !useBodyf || Math.abs(close - open) >= atrNow * minBodyATR;
  const emaBullOk = !useEmaf || ((isNaN(e50) || close > e50) && (isNaN(e21) || e9 > e21));
  const emaBearOk = !useEmaf || ((isNaN(e50) || close < e50) && (isNaN(e21) || e9 < e21));
  const brkDist = useATRf ? atrNow * atrBreakMult : 0.0;
  tlStep(emaBullOk, emaBearOk, volOk, bodyOk, brkDist);
  out_tl_e9(tlOn && showE9 ? e9 : NaN);
  out_tl_e21(tlOn && showE21 ? e21 : NaN);
  out_tl_e50(tlOn && showE50 && !tlCleanEff ? e50 : NaN);
  out_tl_e200(tlOn && showE200 && !tlCleanEff ? e200 : NaN);

  // ---- newest bar: extend live drawings, draw zones, trendlines, dashboard ----
  if (bar.isLast()) {
    if (showFvg) fvgExtendLast();
    for (let i = 0; i < 3; i++) orbExtendLast(orbs[i]);
    if (sdActive) {
      sdDrawSide(sdDem, 0, sdDemCol, "4H BUY ZONE");
      sdDrawSide(sdSup, 4, sdSupCol, "4H SELL ZONE");
      sdDrawInvalid(sdDem, 8);
      sdDrawInvalid(sdSup, 9);
    }
    if (tlOn) tlRender();
    drawDashboard();
  }

  // ---- marks and alert gates ----
  const lon = orbs[0]; const ny = orbs[1]; const gx = orbs[2];
  const orbAnyRL = lon.rtL || ny.rtL || gx.rtL;
  const orbAnyRS = lon.rtS || ny.rtS || gx.rtS;
  out_sig_low(low); out_sig_high(high);
  out_m_lon_l(gate(orbMarkers && lon.sigL)); out_m_lon_s(gate(orbMarkers && lon.sigS));
  out_m_ny_l(gate(orbMarkers && ny.sigL)); out_m_ny_s(gate(orbMarkers && ny.sigS));
  out_m_gx_l(gate(orbMarkers && gx.sigL)); out_m_gx_s(gate(orbMarkers && gx.sigS));
  out_m_rt_l(gate(orbMarkers && orbAnyRL)); out_m_rt_s(gate(orbMarkers && orbAnyRS));

  out_g_mtf_bull(gate(mtfBullFlip)); out_g_mtf_bear(gate(mtfBearFlip));
  out_g_lon_l(gate(lon.sigL)); out_g_lon_s(gate(lon.sigS));
  out_g_ny_l(gate(ny.sigL)); out_g_ny_s(gate(ny.sigS));
  out_g_gx_l(gate(gx.sigL)); out_g_gx_s(gate(gx.sigS));
  out_g_orb_rl(gate(orbAnyRL)); out_g_orb_rs(gate(orbAnyRS));
  out_g_ema_up(gate(crossed == 1)); out_g_ema_dn(gate(crossed == -1));
  out_g_tl_bull_brk(gate(alBullBreak)); out_g_tl_bear_brk(gate(alBearBreak));
  out_g_tl_bull_rt(gate(alBullRetest)); out_g_tl_bear_rt(gate(alBearRetest));
  out_g_tl_bull_conf(gate(alBullConf)); out_g_tl_bear_conf(gate(alBearConf));
  out_g_tl_new_sup(gate(alNewStrongSup)); out_g_tl_new_res(gate(alNewStrongRes));
  out_g_sd_entry_buy(gate(sdEntryBuy)); out_g_sd_entry_sell(gate(sdEntrySell));
  out_g_sd_rej_buy(gate(sdRejBuy)); out_g_sd_rej_sell(gate(sdRejSell));
  out_g_rib_up(gate(ribFlipUp)); out_g_rib_dn(gate(ribFlipDn));

  prevH2 = prevH1; prevH1 = high;
  prevL2 = prevL1; prevL1 = low;
}
