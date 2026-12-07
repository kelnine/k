//@lang=wrun-ts
// =====================================================================================
//  SMC Structure Suite  (personal build for the OpenMarket wrun editor)
//
//  Swing + internal BOS / CHoCH, HH / HL / LH / LL tags, order blocks with buy/sell
//  volume, breaker blocks, FVG + inverse FVG, liquidity sweeps graded A / B / C,
//  EQH / EQL, PDH / PDL, premium / discount, killzones, a multi-timeframe dashboard
//  and 12 alerts.
//
//  Volume split: estimated from each candle (close location in the range) on every
//  market. Turn on "Crypto perps data" on a crypto perpetual to use real taker
//  buy/sell volume, liquidations and open interest instead (sweep grades then use
//  liquidation spikes + OI drop).
// =====================================================================================

// ------------------------------------------------------------------ settings
page("Structure");
param.int("swing_len", 10, { min: 3, max: 50, label: "Swing length", description: "Bars on each side a swing pivot must beat" });
param.int("internal_len", 3, { min: 2, max: 20, label: "Internal length", description: "Bars on each side an internal pivot must beat" });
param.bool("show_swing", true, { label: "Swing BOS / CHoCH" });
param.bool("show_internal", true, { label: "Internal BOS / CHoCH" });
param.bool("show_hhll", true, { label: "HH / HL / LH / LL tags" });
param.bool("color_candles", false, { label: "Color candles by internal trend" });

page("Zones");
param.bool("show_ob", true, { label: "Order blocks" });
param.choice("ob_source", ["Swing structure", "Internal structure"], "Internal structure", { label: "Build order blocks from" });
param.int("ob_keep", 4, { min: 1, max: 8, label: "Order blocks per side" });
param.bool("show_breakers", true, { label: "Breaker blocks (a failed OB flips)" });
param.bool("show_fvg", true, { label: "Fair value gaps" });
param.bool("show_ifvg", true, { label: "Inverse FVGs (a filled gap flips)" });
param.number("fvg_min_atr", 0.2, { min: 0, max: 3, step: 0.05, label: "Smallest FVG (x ATR 14)" });
param.int("fvg_keep", 4, { min: 1, max: 8, label: "FVGs per side" });

page("Liquidity");
param.bool("show_sweeps", true, { label: "Liquidity sweeps" });
param.int("liq_len", 5, { min: 2, max: 30, label: "Liquidity pivot length" });
param.bool("show_eq", true, { label: "Equal highs / lows" });
param.number("eq_atr", 0.1, { min: 0.01, max: 1, step: 0.01, label: "EQH / EQL tolerance (x ATR 14)" });
param.bool("show_pdhl", true, { label: "Previous day high / low" });
param.bool("show_pd", true, { label: "Premium / discount zones" });
param.bool("show_sessions", false, { label: "Killzones: Asia, London, NY AM, NY PM (New York time)" });
param.bool("use_derivs", false, { label: "Crypto perps data (taker volume, liquidations, OI)", description: "Turn ON only on crypto perpetual markets. Other markets do not serve these feeds." });
param.number("liq_z", 2.0, { min: 0.5, max: 6, step: 0.1, label: "Liquidation spike for an A grade (z-score)" });

page("Dashboard");
param.int("htf_len", 3, { min: 1, max: 10, label: "Pivot length on the higher timeframes" });

// ------------------------------------------------------------------ inputs
input("close", ohlcv.close);
input("trade_date", time.trade_date, { description: "Exchange trade date, for the daily levels and the 1D row" });
input("buy_vol", trades.volume, { side: "BUY", missing: "zero", when: "use_derivs", description: "Aggressive buy volume (coins)" });
input("sell_vol", trades.volume, { side: "SELL", missing: "zero", when: "use_derivs", description: "Aggressive sell volume (coins)" });
input("long_liq", liquidations.liquidations, { side: "SELL", missing: "zero", when: "use_derivs", description: "Long liquidations in USD" });
input("short_liq", liquidations.liquidations, { side: "BUY", missing: "zero", when: "use_derivs", description: "Short liquidations in USD" });
input("oi", oi.close, { when: "use_derivs", description: "Open interest in USD" });

// ------------------------------------------------------------------ outputs (data-only: alerts, dashboard colors, tints)
const evBullBos = output("bull_bos", none, overlay, { description: "1 on a bullish swing break of structure" });
const evBearBos = output("bear_bos", none, overlay, { description: "1 on a bearish swing break of structure" });
const evBullChoch = output("bull_choch", none, overlay, { description: "1 on a bullish swing change of character" });
const evBearChoch = output("bear_choch", none, overlay, { description: "1 on a bearish swing change of character" });
const evObBull = output("ob_touch_bull", none, overlay, { description: "1 on the first touch of a bullish order block" });
const evObBear = output("ob_touch_bear", none, overlay, { description: "1 on the first touch of a bearish order block" });
const evFvgBull = output("fvg_bull", none, overlay, { description: "1 when a bullish FVG forms" });
const evFvgBear = output("fvg_bear", none, overlay, { description: "1 when a bearish FVG forms" });
const evBsl = output("bsl_sweep", none, overlay, { description: "1 when buy-side liquidity is swept (wick above, close back below)" });
const evSsl = output("ssl_sweep", none, overlay, { description: "1 when sell-side liquidity is swept (wick below, close back above)" });
const evEqh = output("eqh", none, overlay, { description: "1 when equal highs form" });
const evEql = output("eql", none, overlay, { description: "1 when equal lows form" });
output("swing_trend", none, overlay, { description: "Swing trend: 1 bull, -1 bear, 0 none" });
output("internal_trend", none, overlay, { description: "Internal trend: 1 bull, -1 bear, 0 none" });
output("pd_pos", none, overlay, { description: "Close inside the dealing range: 0 = range low (discount), 100 = range high (premium)" });
output("sw_idx", none, overlay, { description: "Dashboard color index for the swing trend" });
output("in_idx", none, overlay, { description: "Dashboard color index for the internal trend" });
output("tf1_idx", none, overlay, { description: "Dashboard color index, 15m" });
output("tf2_idx", none, overlay, { description: "Dashboard color index, 1H" });
output("tf3_idx", none, overlay, { description: "Dashboard color index, 4H" });
output("tf4_idx", none, overlay, { description: "Dashboard color index, 1D" });
output("sess_on", none, overlay, { description: "1 inside a killzone" });
output("sess_idx", none, overlay, { description: "0 Asia, 1 London, 2 NY AM, 3 NY PM" });
output("bc_on", none, overlay, { description: "1 where candles are tinted" });
output("bc_idx", none, overlay, { description: "0 bear tint, 1 bull tint" });

render.bgcolor("killzones", { where: "sess_on", color_by: "sess_idx", colors: ["#a855f714", "#3b82f614", "#f59e0b14", "#22c55e14"] });
render.barcolor("trend_candles", { where: "bc_on", color_by: "bc_idx", colors: ["#f23645", "#089981"] });

// ------------------------------------------------------------------ text slots
string("tag", { max_bytes: 64 });
string("sw_txt", { max_bytes: 16 });
string("in_txt", { max_bytes: 16 });
string("tf1_txt", { max_bytes: 16 });
string("tf2_txt", { max_bytes: 16 });
string("tf3_txt", { max_bytes: 16 });
string("tf4_txt", { max_bytes: 16 });
string("target_txt", { max_bytes: 48 });
string("sweep_txt", { max_bytes: 48 });
string("oi_txt", { max_bytes: 48 });
string("liq_txt", { max_bytes: 48 });

render.hud("smc_dash", {
  position: "top_right",
  title: "SMC Structure",
  columns: 2,
  tiles: [
    tile.pill("Swing", "sw_txt", { color_by: "sw_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("Internal", "in_txt", { color_by: "in_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("HTF 15m", "tf1_txt", { color_by: "tf1_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("HTF 1H", "tf2_txt", { color_by: "tf2_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("HTF 4H", "tf3_txt", { color_by: "tf3_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("HTF 1D", "tf4_txt", { color_by: "tf4_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.rows("Liquidity", [["Target", "target_txt"], ["Last sweep", "sweep_txt"], ["OI this leg", "oi_txt"], ["Liq this leg", "liq_txt"]]),
    tile.meter("Discount / Premium", "pd_pos", { min: 0, max: 100, marks: [50], draw: "split" }),
  ],
});

// ------------------------------------------------------------------ alerts (publish the script first, then add them from the bell)
alert("bull_bos_alert", { when: evBullBos, message: "{{symbol}}: bullish BOS at {{close}}", description: "Bullish break of structure (swing)" });
alert("bear_bos_alert", { when: evBearBos, message: "{{symbol}}: bearish BOS at {{close}}", description: "Bearish break of structure (swing)" });
alert("bull_choch_alert", { when: evBullChoch, message: "{{symbol}}: bullish CHoCH at {{close}}", description: "Bullish change of character (swing)" });
alert("bear_choch_alert", { when: evBearChoch, message: "{{symbol}}: bearish CHoCH at {{close}}", description: "Bearish change of character (swing)" });
alert("ob_touch_bull_alert", { when: evObBull, message: "{{symbol}}: price tapped a bullish order block at {{close}}", description: "First touch of a bullish order block" });
alert("ob_touch_bear_alert", { when: evObBear, message: "{{symbol}}: price tapped a bearish order block at {{close}}", description: "First touch of a bearish order block" });
alert("fvg_bull_alert", { when: evFvgBull, message: "{{symbol}}: bullish FVG formed at {{close}}", description: "Bullish fair value gap formed" });
alert("fvg_bear_alert", { when: evFvgBear, message: "{{symbol}}: bearish FVG formed at {{close}}", description: "Bearish fair value gap formed" });
alert("bsl_sweep_alert", { when: evBsl, message: "{{symbol}}: buy-side liquidity swept at {{close}}", description: "Buy-side liquidity sweep" });
alert("ssl_sweep_alert", { when: evSsl, message: "{{symbol}}: sell-side liquidity swept at {{close}}", description: "Sell-side liquidity sweep" });
alert("eqh_alert", { when: evEqh, message: "{{symbol}}: equal highs formed", description: "Equal highs (buy-side liquidity pool)" });
alert("eql_alert", { when: evEql, message: "{{symbol}}: equal lows formed", description: "Equal lows (sell-side liquidity pool)" });

// ------------------------------------------------------------------ drawing handles
handles.line({ width: 1 });
handles.box({ opacity: 0.15, border_width: 1 });
handles.label({ size: 10, style: "plain" });

// Colors (packed). Ids below are one space across lines, boxes and labels.
const C_BULL: i32 = rgba(8, 153, 129, 255);
const C_BEAR: i32 = rgba(242, 54, 69, 255);
const C_BULL_SOFT: i32 = rgba(8, 153, 129, 170);
const C_BEAR_SOFT: i32 = rgba(242, 54, 69, 170);
const C_OB_BULL: i32 = rgba(22, 163, 74, 255);
const C_OB_BEAR: i32 = rgba(220, 38, 38, 255);
const C_BRK_BULL: i32 = rgba(34, 211, 238, 255);
const C_BRK_BEAR: i32 = rgba(251, 146, 60, 255);
const C_FVG_BULL: i32 = rgba(74, 222, 128, 255);
const C_FVG_BEAR: i32 = rgba(248, 113, 113, 255);
const C_IFVG_BULL: i32 = rgba(167, 139, 250, 255);
const C_IFVG_BEAR: i32 = rgba(244, 114, 182, 255);
const C_TEXT: i32 = rgba(226, 232, 240, 255);
const C_MUTED: i32 = rgba(148, 163, 184, 255);
const C_LIQ: i32 = rgba(250, 204, 21, 255);
const C_WHITE: i32 = rgba(255, 255, 255, 255);

const swLines = new HandlePool<LineHandle>(0, 30);
const swTags = new HandlePool<LabelHandle>(30, 30);
const inLines = new HandlePool<LineHandle>(60, 30);
const inTags = new HandlePool<LabelHandle>(90, 30);
const hlTags = new HandlePool<LabelHandle>(120, 40);
const sweepTags = new HandlePool<LabelHandle>(160, 20);
const sweepLines = new HandlePool<LineHandle>(180, 20);
const eqLines = new HandlePool<LineHandle>(200, 12);
const eqTags = new HandlePool<LabelHandle>(212, 12);

const MAX_ZONES: i32 = 8;
function makeBoxes(first: i32, count: i32): BoxHandle[] {
  const out: BoxHandle[] = [];
  for (let i = 0; i < count; i += 1) out.push(draw.box(first + i));
  return out;
}
const obBullBoxes = makeBoxes(230, MAX_ZONES);
const obBearBoxes = makeBoxes(240, MAX_ZONES);
const fvgBullBoxes = makeBoxes(250, MAX_ZONES);
const fvgBearBoxes = makeBoxes(260, MAX_ZONES);
const pdhLine = draw.line(270);
const pdlLine = draw.line(271);
const pdhTag = draw.label(272);
const pdlTag = draw.label(273);
const premBox = draw.box(274);
const eqBox = draw.box(275);
const discBox = draw.box(276);
const premTag = draw.label(277);
const eqTag = draw.label(278);
const discTag = draw.label(279);

// ------------------------------------------------------------------ structure engine
// A pivot is confirmed `len` bars after it prints (no repainting). Each pivot can be
// broken once, by a CLOSE beyond it: with the trend = BOS, against it = CHoCH.
class SwingBreaks {
  len: i32;
  ph: PivotHigh;
  pl: PivotLow;
  hi: f64 = NaN;
  hiIdx: i32 = -1;
  hiOpen: bool = false;
  prevHi: f64 = NaN;
  lo: f64 = NaN;
  loIdx: i32 = -1;
  loOpen: bool = false;
  prevLo: f64 = NaN;
  trend: i32 = 0;
  event: i32 = 0; // 1 BOS up, 2 CHoCH up, -1 BOS down, -2 CHoCH down
  newHi: bool = false;
  newLo: bool = false;
  level: f64 = NaN;
  levelIdx: i32 = -1;

  constructor(len: i32) {
    this.len = len;
    this.ph = new PivotHigh(len, len);
    this.pl = new PivotLow(len, len);
  }

  update(high: f64, low: f64, close: f64, barIdx: i32): void {
    this.event = 0;
    this.newHi = false;
    this.newLo = false;
    const p = this.ph.update(high);
    if (!isNaN(p)) {
      this.prevHi = this.hi;
      this.hi = p;
      this.hiIdx = barIdx - this.len;
      this.hiOpen = true;
      this.newHi = true;
    }
    const q = this.pl.update(low);
    if (!isNaN(q)) {
      this.prevLo = this.lo;
      this.lo = q;
      this.loIdx = barIdx - this.len;
      this.loOpen = true;
      this.newLo = true;
    }
    if (this.hiOpen && close > this.hi) {
      this.event = this.trend < 0 ? 2 : 1;
      this.trend = 1;
      this.hiOpen = false;
      this.level = this.hi;
      this.levelIdx = this.hiIdx;
    } else if (this.loOpen && close < this.lo) {
      this.event = this.trend > 0 ? -2 : -1;
      this.trend = -1;
      this.loOpen = false;
      this.level = this.lo;
      this.levelIdx = this.loIdx;
    }
  }
}

// ------------------------------------------------------------------ state
const RING: i32 = 512; // bars of history kept for order-block searches
const rT = new StaticArray<f64>(RING);
const rO = new StaticArray<f64>(RING);
const rH = new StaticArray<f64>(RING);
const rL = new StaticArray<f64>(RING);
const rC = new StaticArray<f64>(RING);
const rBuy = new StaticArray<f64>(RING);
const rSell = new StaticArray<f64>(RING);

// order blocks: arrays per side, state 0 empty, 1 order block, 2 breaker
const obBTop = new StaticArray<f64>(MAX_ZONES);
const obBBot = new StaticArray<f64>(MAX_ZONES);
const obBLeft = new StaticArray<f64>(MAX_ZONES);
const obBState = new StaticArray<i32>(MAX_ZONES);
const obBTouched = new StaticArray<i32>(MAX_ZONES);
const obSTop = new StaticArray<f64>(MAX_ZONES);
const obSBot = new StaticArray<f64>(MAX_ZONES);
const obSLeft = new StaticArray<f64>(MAX_ZONES);
const obSState = new StaticArray<i32>(MAX_ZONES);
const obSTouched = new StaticArray<i32>(MAX_ZONES);
// fair value gaps: state 0 empty, 1 gap, 2 inverse gap
const fBTop = new StaticArray<f64>(MAX_ZONES);
const fBBot = new StaticArray<f64>(MAX_ZONES);
const fBState = new StaticArray<i32>(MAX_ZONES);
const fSTop = new StaticArray<f64>(MAX_ZONES);
const fSBot = new StaticArray<f64>(MAX_ZONES);
const fSState = new StaticArray<i32>(MAX_ZONES);
// liquidity pools (recent pivot highs / lows not yet traded through)
const LQ: i32 = 10;
const lqHi = new StaticArray<f64>(LQ);
const lqHiT = new StaticArray<f64>(LQ);
const lqHiOpen = new StaticArray<i32>(LQ);
const lqLo = new StaticArray<f64>(LQ);
const lqLoT = new StaticArray<f64>(LQ);
const lqLoOpen = new StaticArray<i32>(LQ);

let swingLen: i32 = 10;
let showSwing = true;
let showInternal = true;
let showHhll = true;
let colorCandles = false;
let showOb = true;
let obFromSwing = false;
let obKeep: i32 = 4;
let showBreakers = true;
let showFvg = true;
let showIfvg = true;
let fvgMinAtr: f64 = 0.2;
let fvgKeep: i32 = 4;
let showSweeps = true;
let liqLen: i32 = 5;
let showEq = true;
let eqAtr: f64 = 0.1;
let showPdhl = true;
let showPd = true;
let showSessions = false;
let derivs = false;
let liqZ: f64 = 2.0;

let sw = new SwingBreaks(10);
let inn = new SwingBreaks(3);
let liqPH = new PivotHigh(5, 5);
let liqPL = new PivotLow(5, 5);
let atr = new Atr(14);
let volSma = new Sma(20);
let longLiqSma = new Sma(96);
let longLiqSd = new Stdev(96);
let shortLiqSma = new Sma(96);
let shortLiqSd = new Stdev(96);
let day = new Resampler(tf.DAY, true);
let r1 = new Resampler(tf.FIFTEEN_MINUTES, true);
let r2 = new Resampler(tf.HOUR, true);
let r3 = new Resampler(tf.FOUR_HOURS, true);
let r4 = new Resampler(tf.DAY, true);
let m1 = new MarketStructure(3, 3);
let m2 = new MarketStructure(3, 3);
let m3 = new MarketStructure(3, 3);
let m4 = new MarketStructure(3, 3);
let asia = new Session("2000-2400", "America/New_York", "01234");
let london = new Session("0200-0500", "America/New_York", "12345");
let nyAm = new Session("0830-1100", "America/New_York", "12345");
let nyPm = new Session("1330-1600", "America/New_York", "12345");

let idx: i32 = -1;
let t: f64 = NaN;
let prevT: f64 = NaN;
let width: f64 = NaN;
let obBNext: i32 = 0;
let obSNext: i32 = 0;
let fBNext: i32 = 0;
let fSNext: i32 = 0;
let lqHiNext: i32 = 0;
let lqLoNext: i32 = 0;
let lastPivHi: f64 = NaN;
let lastPivHiT: f64 = NaN;
let lastPivLo: f64 = NaN;
let lastPivLoT: f64 = NaN;
let pdh: f64 = NaN;
let pdl: f64 = NaN;
let pdStart: f64 = NaN;
let pdhOpen = false;
let pdlOpen = false;
let trailTop: f64 = NaN;
let trailBot: f64 = NaN;
let trailTopIdx: i32 = -1;
let trailBotIdx: i32 = -1;
let prevOi: f64 = NaN;
let legOiStart: f64 = NaN;
let legLongLiq: f64 = 0.0;
let legShortLiq: f64 = 0.0;
let lastSweepSide: i32 = 0; // 1 BSL, -1 SSL
let lastSweepGrade: i32 = 0;
let lastSweepIdx: i32 = -1;
let lastSweepLiq: f64 = NaN;

function ri(i: i32): i32 {
  return ((i % RING) + RING) % RING;
}

// The open time of bar i (from the ring while it is held, else stepped back from now).
function timeOf(i: i32): f64 {
  if (i >= 0 && idx - i < RING) return rT[ri(i)];
  return t - width * f64(idx - i);
}

function gradeLetter(g: i32): void {
  if (g >= 3) sb_text("A");
  else if (g == 2) sb_text("B");
  else sb_text("C");
}

function trendWord(tr: i32): void {
  if (tr > 0) sb_text("Bull");
  else if (tr < 0) sb_text("Bear");
  else sb_text("Wait");
}

function onStart(): void {
  swingLen = i32(p_swing_len());
  showSwing = pb_show_swing();
  showInternal = pb_show_internal();
  showHhll = pb_show_hhll();
  colorCandles = pb_color_candles();
  showOb = pb_show_ob();
  obFromSwing = p_ob_source() < 0.5;
  obKeep = i32(p_ob_keep());
  showBreakers = pb_show_breakers();
  showFvg = pb_show_fvg();
  showIfvg = pb_show_ifvg();
  fvgMinAtr = p_fvg_min_atr();
  fvgKeep = i32(p_fvg_keep());
  showSweeps = pb_show_sweeps();
  liqLen = i32(p_liq_len());
  showEq = pb_show_eq();
  eqAtr = p_eq_atr();
  showPdhl = pb_show_pdhl();
  showPd = pb_show_pd();
  showSessions = pb_show_sessions();
  derivs = pb_use_derivs();
  liqZ = p_liq_z();
  if (obKeep < 1) obKeep = 1;
  if (obKeep > MAX_ZONES) obKeep = MAX_ZONES;
  if (fvgKeep < 1) fvgKeep = 1;
  if (fvgKeep > MAX_ZONES) fvgKeep = MAX_ZONES;

  sw = new SwingBreaks(swingLen);
  inn = new SwingBreaks(i32(p_internal_len()));
  liqPH = new PivotHigh(liqLen, liqLen);
  liqPL = new PivotLow(liqLen, liqLen);
  const htfLen = i32(p_htf_len());
  m1 = new MarketStructure(htfLen, htfLen);
  m2 = new MarketStructure(htfLen, htfLen);
  m3 = new MarketStructure(htfLen, htfLen);
  m4 = new MarketStructure(htfLen, htfLen);
  for (let i = 0; i < LQ; i += 1) {
    lqHiOpen[i] = 0;
    lqLoOpen[i] = 0;
  }
}

// One higher timeframe: fold the chart bar, step its structure on each closed candle.
function stepHtf(r: Resampler, m: MarketStructure, td: f64, o: f64, h: f64, l: f64, c: f64, v: f64): void {
  r.update(t, td, o, h, l, c, v);
  if (r.closed()) m.update(r.last.high, r.last.low, r.last.close);
}

function htfText(r: Resampler, m: MarketStructure): void {
  sb_clear();
  if (r.refused()) sb_text("n/a");
  else trendWord(m.trend());
}

function htfIdx(r: Resampler, m: MarketStructure): f64 {
  if (r.refused()) return 1.0;
  return f64(m.trend() + 1);
}

function drawBreak(s: SwingBreaks, swing: bool): void {
  const up = s.event > 0;
  const x1 = timeOf(s.levelIdx);
  const col = up ? (swing ? C_BULL : C_BULL_SOFT) : (swing ? C_BEAR : C_BEAR_SOFT);
  const ln = swing ? swLines.next() : inLines.next();
  ln.set(x1, s.level, t, s.level).color(col).width(swing ? 1.5 : 1.0).style(swing ? LineStyle.Solid : LineStyle.Dashed);
  sb_clear();
  sb_text(s.event == 2 || s.event == -2 ? "CHoCH" : "BOS");
  const tg = swing ? swTags.next() : inTags.next();
  tg.set((x1 + t) * 0.5, s.level).text(str_tag_sb).color(col).style(LabelStyle.Plain).size(swing ? 11 : 9).valign(up ? VALIGN_BOTTOM : VALIGN_TOP);
}

// The order block for a break: the last opposite candle at the origin of the leg that broke the pivot.
function makeOrderBlock(bull: bool, fromIdx: i32): void {
  let start = fromIdx;
  if (idx - start > RING - 2) start = idx - (RING - 2);
  if (start < 0) start = 0;
  let best: i32 = -1;
  let bestP: f64 = NaN;
  for (let i = start; i < idx; i += 1) {
    const k = ri(i);
    const p = bull ? rL[k] : rH[k];
    if (isNaN(p)) continue;
    if (best < 0 || (bull ? p < bestP : p > bestP)) {
      best = i;
      bestP = p;
    }
  }
  if (best < 0) return;
  let ob = best;
  for (let j = 0; j < 4; j += 1) {
    const i = best - j;
    if (i < start) break;
    const k = ri(i);
    const opposite = bull ? rC[k] < rO[k] : rC[k] > rO[k];
    if (opposite) {
      ob = i;
      break;
    }
  }
  const kk = ri(ob);
  const top = rH[kk];
  const bot = rL[kk];
  if (isNaN(top) || isNaN(bot) || top <= bot) return;
  let legBuy: f64 = 0.0;
  let legSell: f64 = 0.0;
  for (let i = ob; i <= idx; i += 1) {
    const k = ri(i);
    legBuy += rBuy[k];
    legSell += rSell[k];
  }
  const left = rT[kk];
  const total = legBuy + legSell;
  const buyPct = total > 0.0 ? legBuy / total * 100.0 : 50.0;
  sb_clear();
  sb_text(bull ? "Bull OB " : "Bear OB ");
  if (derivs) sb_text("$");
  sb_compact(total, 1);
  sb_text("  B ");
  sb_int(i32(Math.round(buyPct)));
  sb_text("% / S ");
  sb_int(100 - i32(Math.round(buyPct)));
  sb_text("%");
  if (bull) {
    const s = obBNext % obKeep;
    obBNext += 1;
    obBTop[s] = top;
    obBBot[s] = bot;
    obBLeft[s] = left;
    obBState[s] = 1;
    obBTouched[s] = 0;
    const bx = obBullBoxes[s];
    bx.set(left, top, t + width, bot).color(C_OB_BULL).fill(C_OB_BULL).opacity(0.18).border(1.0).borderStyle(LineStyle.Solid);
    bx.text(str_tag_sb).textColor(C_TEXT).fontSize(9).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
  } else {
    const s = obSNext % obKeep;
    obSNext += 1;
    obSTop[s] = top;
    obSBot[s] = bot;
    obSLeft[s] = left;
    obSState[s] = 1;
    obSTouched[s] = 0;
    const bx = obBearBoxes[s];
    bx.set(left, top, t + width, bot).color(C_OB_BEAR).fill(C_OB_BEAR).opacity(0.18).border(1.0).borderStyle(LineStyle.Solid);
    bx.text(str_tag_sb).textColor(C_TEXT).fontSize(9).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
  }
}

function sweepGrade(bsl: bool, o: f64, h: f64, l: f64, c: f64, v: f64, vAvg: f64, liq: f64, liqMean: f64, liqSd: f64, oiNow: f64): i32 {
  if (derivs) {
    const z = liqSd > 0.0 && !isNaN(liqMean) ? (liq - liqMean) / liqSd : 0.0;
    const oiChg = prevOi > 0.0 && !isNaN(oiNow) ? (oiNow - prevOi) / prevOi * 100.0 : 0.0;
    if (z >= liqZ && oiChg < 0.0) return 3;
    if (z >= liqZ || oiChg <= -0.1 || z >= liqZ * 0.5) return 2;
    return 1;
  }
  const rng = h - l;
  const wick = rng > 0.0 ? (bsl ? h - Math.max(o, c) : Math.min(o, c) - l) / rng : 0.0;
  const rv = vAvg > 0.0 && !isNaN(v) ? v / vAvg : 1.0;
  if (rv >= 2.0 && wick >= 0.5) return 3;
  if (rv >= 1.3 || wick >= 0.5) return 2;
  return 1;
}

function onBar(): void {
  idx += 1;
  prevT = t;
  t = bar.time();
  if (!isNaN(prevT) && t > prevT && (isNaN(width) || t - prevT < width)) width = t - prevT;
  const o = bar.open();
  const h = bar.high();
  const l = bar.low();
  const c = bar.close();
  const v = bar.volume();
  const td = in_trade_date();

  // ---- volume split: real taker volume (crypto perps) or a candle estimate
  let buy: f64 = 0.0;
  let sell: f64 = 0.0;
  if (derivs) {
    buy = in_buy_vol() * c; // coins -> USD notional
    sell = in_sell_vol() * c;
  } else {
    const vv = isNaN(v) ? 0.0 : v;
    const rng = h - l;
    buy = rng > 0.0 ? vv * (c - l) / rng : vv * 0.5;
    sell = vv - buy;
  }
  const k = ri(idx);
  rT[k] = t;
  rO[k] = o;
  rH[k] = h;
  rL[k] = l;
  rC[k] = c;
  rBuy[k] = buy;
  rSell[k] = sell;

  // ---- indicators updated every bar
  const atrV = atr.update(h, l, c);
  const vAvg = volSma.update(isNaN(v) ? 0.0 : v);
  const longLiq = derivs ? in_long_liq() : 0.0;
  const shortLiq = derivs ? in_short_liq() : 0.0;
  const oiNow = derivs ? in_oi() : NaN;
  const longMean = longLiqSma.update(longLiq);
  const longSd = longLiqSd.update(longLiq);
  const shortMean = shortLiqSma.update(shortLiq);
  const shortSd = shortLiqSd.update(shortLiq);

  sw.update(h, l, c, idx);
  inn.update(h, l, c, idx);
  const liqHiP = liqPH.update(h);
  const liqLoP = liqPL.update(l);

  day.update(t, td, o, h, l, c, v);
  stepHtf(r1, m1, td, o, h, l, c, v);
  stepHtf(r2, m2, td, o, h, l, c, v);
  stepHtf(r3, m3, td, o, h, l, c, v);
  stepHtf(r4, m4, td, o, h, l, c, v);
  asia.update(t);
  london.update(t);
  nyAm.update(t);
  nyPm.update(t);

  // ---- leg accounting for the dashboard (restarts on every swing break)
  if (sw.event != 0) {
    legOiStart = oiNow;
    legLongLiq = 0.0;
    legShortLiq = 0.0;
  }
  legLongLiq += longLiq;
  legShortLiq += shortLiq;

  // ---- premium / discount range
  if (sw.newHi) {
    trailTop = sw.hi;
    trailTopIdx = sw.hiIdx;
  }
  if (sw.newLo) {
    trailBot = sw.lo;
    trailBotIdx = sw.loIdx;
  }
  if (!isNaN(trailTop) && h > trailTop) trailTop = h;
  if (!isNaN(trailBot) && l < trailBot) trailBot = l;

  // ---- previous day levels
  if (day.closed()) {
    pdh = day.last.high;
    pdl = day.last.low;
    pdStart = t;
    pdhOpen = true;
    pdlOpen = true;
  }

  let fBull: f64 = 0.0;
  let fBear: f64 = 0.0;
  let obTouchBull: f64 = 0.0;
  let obTouchBear: f64 = 0.0;
  let fvgBullNew: f64 = 0.0;
  let fvgBearNew: f64 = 0.0;
  let bslEv: f64 = 0.0;
  let sslEv: f64 = 0.0;
  let eqhEv: f64 = 0.0;
  let eqlEv: f64 = 0.0;

  if (!isNaN(width)) {
    // ---- structure breaks
    if (showSwing && sw.event != 0) drawBreak(sw, true);
    const sameAsSwing = sw.event != 0 && ((sw.event > 0) == (inn.event > 0));
    if (showInternal && inn.event != 0 && !sameAsSwing) drawBreak(inn, false);
    if (showHhll && sw.newHi) {
      sb_clear();
      sb_text(isNaN(sw.prevHi) ? "H" : (sw.hi > sw.prevHi ? "HH" : "LH"));
      hlTags.next().set(timeOf(sw.hiIdx), sw.hi).text(str_tag_sb).color(C_MUTED).style(LabelStyle.Plain).size(9).valign(VALIGN_BOTTOM);
    }
    if (showHhll && sw.newLo) {
      sb_clear();
      sb_text(isNaN(sw.prevLo) ? "L" : (sw.lo > sw.prevLo ? "HL" : "LL"));
      hlTags.next().set(timeOf(sw.loIdx), sw.lo).text(str_tag_sb).color(C_MUTED).style(LabelStyle.Plain).size(9).valign(VALIGN_TOP);
    }

    // ---- order blocks and breakers: update the live ones, then add the new one
    if (showOb) {
      for (let i = 0; i < MAX_ZONES; i += 1) {
        const st = obBState[i];
        if (st == 1) {
          if (c < obBBot[i]) {
            if (showBreakers) {
              obBState[i] = 2; // failed bullish OB -> bearish breaker (resistance)
              sb_clear();
              sb_text("Breaker -");
              obBullBoxes[i].color(C_BRK_BEAR).fill(C_BRK_BEAR).opacity(0.12).borderStyle(LineStyle.Dashed).text(str_tag_sb).textColor(C_TEXT);
            } else {
              obBState[i] = 0;
              obBullBoxes[i].delete();
            }
          } else if (l <= obBTop[i] && obBTouched[i] == 0) {
            obBTouched[i] = 1;
            obTouchBull = 1.0;
          }
        } else if (st == 2) {
          if (c > obBTop[i]) {
            obBState[i] = 0;
            obBullBoxes[i].delete();
          }
        }
        const ss = obSState[i];
        if (ss == 1) {
          if (c > obSTop[i]) {
            if (showBreakers) {
              obSState[i] = 2; // failed bearish OB -> bullish breaker (support)
              sb_clear();
              sb_text("Breaker +");
              obBearBoxes[i].color(C_BRK_BULL).fill(C_BRK_BULL).opacity(0.12).borderStyle(LineStyle.Dashed).text(str_tag_sb).textColor(C_TEXT);
            } else {
              obSState[i] = 0;
              obBearBoxes[i].delete();
            }
          } else if (h >= obSBot[i] && obSTouched[i] == 0) {
            obSTouched[i] = 1;
            obTouchBear = 1.0;
          }
        } else if (ss == 2) {
          if (c < obSBot[i]) {
            obSState[i] = 0;
            obBearBoxes[i].delete();
          }
        }
      }
      const src = obFromSwing ? sw : inn;
      if (src.event > 0) makeOrderBlock(true, src.levelIdx);
      else if (src.event < 0) makeOrderBlock(false, src.levelIdx);
    }

    // ---- fair value gaps and inverse gaps
    if (showFvg) {
      for (let i = 0; i < MAX_ZONES; i += 1) {
        const st = fBState[i];
        if (st == 1 && c < fBBot[i]) {
          if (showIfvg) {
            fBState[i] = 2; // filled bullish gap -> bearish inverse gap
            sb_clear();
            sb_text("iFVG -");
            fvgBullBoxes[i].color(C_IFVG_BEAR).fill(C_IFVG_BEAR).opacity(0.14).borderStyle(LineStyle.Dashed).text(str_tag_sb).textColor(C_TEXT);
          } else {
            fBState[i] = 0;
            fvgBullBoxes[i].delete();
          }
        } else if (st == 2 && c > fBTop[i]) {
          fBState[i] = 0;
          fvgBullBoxes[i].delete();
        }
        const ss = fSState[i];
        if (ss == 1 && c > fSTop[i]) {
          if (showIfvg) {
            fSState[i] = 2; // filled bearish gap -> bullish inverse gap
            sb_clear();
            sb_text("iFVG +");
            fvgBearBoxes[i].color(C_IFVG_BULL).fill(C_IFVG_BULL).opacity(0.14).borderStyle(LineStyle.Dashed).text(str_tag_sb).textColor(C_TEXT);
          } else {
            fSState[i] = 0;
            fvgBearBoxes[i].delete();
          }
        } else if (ss == 2 && c < fSBot[i]) {
          fSState[i] = 0;
          fvgBearBoxes[i].delete();
        }
      }
      if (idx >= 2 && !isNaN(atrV)) {
        const k1 = ri(idx - 1);
        const k2 = ri(idx - 2);
        const minGap = fvgMinAtr * atrV;
        if (l > rH[k2] && rC[k1] > rH[k2] && l - rH[k2] >= minGap) {
          const s = fBNext % fvgKeep;
          fBNext += 1;
          fBTop[s] = l;
          fBBot[s] = rH[k2];
          fBState[s] = 1;
          sb_clear();
          sb_text("FVG +");
          fvgBullBoxes[s].set(rT[k1], l, t + width, rH[k2]).color(C_FVG_BULL).fill(C_FVG_BULL).opacity(0.14).border(1.0).borderStyle(LineStyle.Solid);
          fvgBullBoxes[s].text(str_tag_sb).textColor(C_TEXT).fontSize(8).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
          fvgBullNew = 1.0;
        }
        if (h < rL[k2] && rC[k1] < rL[k2] && rL[k2] - h >= minGap) {
          const s = fSNext % fvgKeep;
          fSNext += 1;
          fSTop[s] = rL[k2];
          fSBot[s] = h;
          fSState[s] = 1;
          sb_clear();
          sb_text("FVG -");
          fvgBearBoxes[s].set(rT[k1], rL[k2], t + width, h).color(C_FVG_BEAR).fill(C_FVG_BEAR).opacity(0.14).border(1.0).borderStyle(LineStyle.Solid);
          fvgBearBoxes[s].text(str_tag_sb).textColor(C_TEXT).fontSize(8).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
          fvgBearNew = 1.0;
        }
      }
    }

    // ---- liquidity sweeps: a wick through a resting pool and a close back inside
    let bslLevel: f64 = NaN;
    let bslT: f64 = NaN;
    let sslLevel: f64 = NaN;
    let sslT: f64 = NaN;
    for (let i = 0; i < LQ; i += 1) {
      if (lqHiOpen[i] == 1 && h > lqHi[i]) {
        if (c < lqHi[i] && (isNaN(bslLevel) || lqHi[i] > bslLevel)) {
          bslLevel = lqHi[i];
          bslT = lqHiT[i];
        }
        lqHiOpen[i] = 0;
      }
      if (lqLoOpen[i] == 1 && l < lqLo[i]) {
        if (c > lqLo[i] && (isNaN(sslLevel) || lqLo[i] < sslLevel)) {
          sslLevel = lqLo[i];
          sslT = lqLoT[i];
        }
        lqLoOpen[i] = 0;
      }
    }
    if (pdhOpen && !isNaN(pdh) && h > pdh) {
      if (c < pdh && (isNaN(bslLevel) || pdh > bslLevel)) {
        bslLevel = pdh;
        bslT = pdStart;
      }
      pdhOpen = false;
    }
    if (pdlOpen && !isNaN(pdl) && l < pdl) {
      if (c > pdl && (isNaN(sslLevel) || pdl < sslLevel)) {
        sslLevel = pdl;
        sslT = pdStart;
      }
      pdlOpen = false;
    }
    if (!isNaN(bslLevel)) {
      bslEv = 1.0;
      const g = sweepGrade(true, o, h, l, c, v, vAvg, shortLiq, shortMean, shortSd, oiNow);
      lastSweepSide = 1;
      lastSweepGrade = g;
      lastSweepIdx = idx;
      lastSweepLiq = shortLiq;
      if (showSweeps) {
        sweepLines.next().set(bslT, bslLevel, t, bslLevel).color(C_LIQ).width(1.0).style(LineStyle.Dotted);
        sb_clear();
        sb_text("BSL x ");
        gradeLetter(g);
        if (derivs && shortLiq > 0.0) {
          sb_text(" $");
          sb_compact(shortLiq, 1);
        }
        sweepTags.next().set(t, h).text(str_tag_sb).style(LabelStyle.PointerDown).fill(g >= 3 ? C_BEAR : C_MUTED).color(C_WHITE).size(9);
      }
    }
    if (!isNaN(sslLevel)) {
      sslEv = 1.0;
      const g = sweepGrade(false, o, h, l, c, v, vAvg, longLiq, longMean, longSd, oiNow);
      lastSweepSide = -1;
      lastSweepGrade = g;
      lastSweepIdx = idx;
      lastSweepLiq = longLiq;
      if (showSweeps) {
        sweepLines.next().set(sslT, sslLevel, t, sslLevel).color(C_LIQ).width(1.0).style(LineStyle.Dotted);
        sb_clear();
        sb_text("SSL x ");
        gradeLetter(g);
        if (derivs && longLiq > 0.0) {
          sb_text(" $");
          sb_compact(longLiq, 1);
        }
        sweepTags.next().set(t, l).text(str_tag_sb).style(LabelStyle.PointerUp).fill(g >= 3 ? C_BULL : C_MUTED).color(C_WHITE).size(9);
      }
    }

    // ---- new liquidity pivots: EQH / EQL check, then join the pool
    if (!isNaN(liqHiP)) {
      const pt = timeOf(idx - liqLen);
      if (!isNaN(lastPivHi) && !isNaN(atrV) && Math.abs(liqHiP - lastPivHi) <= eqAtr * atrV) {
        eqhEv = 1.0;
        if (showEq) {
          eqLines.next().set(lastPivHiT, lastPivHi, pt, liqHiP).color(C_BEAR).width(1.0).style(LineStyle.Dashed);
          sb_clear();
          sb_text("EQH");
          eqTags.next().set((lastPivHiT + pt) * 0.5, Math.max(lastPivHi, liqHiP)).text(str_tag_sb).color(C_BEAR).style(LabelStyle.Plain).size(9).valign(VALIGN_BOTTOM);
        }
      }
      lastPivHi = liqHiP;
      lastPivHiT = pt;
      const s = lqHiNext % LQ;
      lqHiNext += 1;
      lqHi[s] = liqHiP;
      lqHiT[s] = pt;
      lqHiOpen[s] = 1;
    }
    if (!isNaN(liqLoP)) {
      const pt = timeOf(idx - liqLen);
      if (!isNaN(lastPivLo) && !isNaN(atrV) && Math.abs(liqLoP - lastPivLo) <= eqAtr * atrV) {
        eqlEv = 1.0;
        if (showEq) {
          eqLines.next().set(lastPivLoT, lastPivLo, pt, liqLoP).color(C_BULL).width(1.0).style(LineStyle.Dashed);
          sb_clear();
          sb_text("EQL");
          eqTags.next().set((lastPivLoT + pt) * 0.5, Math.min(lastPivLo, liqLoP)).text(str_tag_sb).color(C_BULL).style(LabelStyle.Plain).size(9).valign(VALIGN_TOP);
        }
      }
      lastPivLo = liqLoP;
      lastPivLoT = pt;
      const s = lqLoNext % LQ;
      lqLoNext += 1;
      lqLo[s] = liqLoP;
      lqLoT[s] = pt;
      lqLoOpen[s] = 1;
    }
  }

  // ---- killzones and candle tint
  let sessOn: f64 = 0.0;
  let sessIdx: f64 = NaN;
  if (showSessions && !isNaN(width) && width <= 3600.0) {
    if (asia.isIn()) { sessOn = 1.0; sessIdx = 0.0; }
    else if (london.isIn()) { sessOn = 1.0; sessIdx = 1.0; }
    else if (nyAm.isIn()) { sessOn = 1.0; sessIdx = 2.0; }
    else if (nyPm.isIn()) { sessOn = 1.0; sessIdx = 3.0; }
  }
  const dealRange = trailTop - trailBot;
  let pdPos: f64 = NaN;
  if (!isNaN(dealRange) && dealRange > 0.0) pdPos = Math.max(0.0, Math.min(100.0, (c - trailBot) / dealRange * 100.0));

  // ---- outputs
  out_bull_bos(sw.event == 1 ? 1.0 : 0.0);
  out_bear_bos(sw.event == -1 ? 1.0 : 0.0);
  out_bull_choch(sw.event == 2 ? 1.0 : 0.0);
  out_bear_choch(sw.event == -2 ? 1.0 : 0.0);
  out_ob_touch_bull(obTouchBull);
  out_ob_touch_bear(obTouchBear);
  out_fvg_bull(fvgBullNew);
  out_fvg_bear(fvgBearNew);
  out_bsl_sweep(bslEv);
  out_ssl_sweep(sslEv);
  out_eqh(eqhEv);
  out_eql(eqlEv);
  out_swing_trend(f64(sw.trend));
  out_internal_trend(f64(inn.trend));
  out_pd_pos(pdPos);
  out_sw_idx(f64(sw.trend + 1));
  out_in_idx(f64(inn.trend + 1));
  out_tf1_idx(htfIdx(r1, m1));
  out_tf2_idx(htfIdx(r2, m2));
  out_tf3_idx(htfIdx(r3, m3));
  out_tf4_idx(htfIdx(r4, m4));
  out_sess_on(sessOn);
  out_sess_idx(sessIdx);
  out_bc_on(colorCandles && inn.trend != 0 ? 1.0 : 0.0);
  out_bc_idx(inn.trend > 0 ? 1.0 : 0.0);

  // ---- newest bar only: stretch live zones, daily levels, premium/discount, dashboard text
  if (bar.isLast() && !isNaN(width)) {
    const right = t + width * 6.0;
    for (let i = 0; i < MAX_ZONES; i += 1) {
      if (showOb && obBState[i] > 0) obBullBoxes[i].setRightBottom(right, obBBot[i]);
      if (showOb && obSState[i] > 0) obBearBoxes[i].setRightBottom(right, obSBot[i]);
      if (showFvg && fBState[i] > 0) fvgBullBoxes[i].setRightBottom(right, fBBot[i]);
      if (showFvg && fSState[i] > 0) fvgBearBoxes[i].setRightBottom(right, fSBot[i]);
    }

    if (showPdhl && width < 86400.0 && !isNaN(pdh) && !isNaN(pdl)) {
      const tagX = t + width * 8.0;
      pdhLine.set(pdStart, pdh, tagX, pdh).color(C_MUTED).width(1.0).style(LineStyle.Dashed);
      pdlLine.set(pdStart, pdl, tagX, pdl).color(C_MUTED).width(1.0).style(LineStyle.Dashed);
      sb_clear();
      sb_text("PDH ");
      sb_price(pdh, 0.0);
      pdhTag.set(tagX, pdh).text(str_tag_sb).color(C_MUTED).style(LabelStyle.Plain).size(9).align(ALIGN_LEFT);
      sb_clear();
      sb_text("PDL ");
      sb_price(pdl, 0.0);
      pdlTag.set(tagX, pdl).text(str_tag_sb).color(C_MUTED).style(LabelStyle.Plain).size(9).align(ALIGN_LEFT);
    }

    if (showPd && !isNaN(dealRange) && dealRange > 0.0) {
      const left = timeOf(trailTopIdx > trailBotIdx ? trailTopIdx : trailBotIdx);
      const right2 = t + width * 12.0;
      const mid = trailBot + dealRange * 0.5;
      premBox.set(left, trailTop, right2, trailTop - dealRange * 0.25).color(C_BEAR).fill(C_BEAR).opacity(0.06).border(0.0);
      eqBox.set(left, mid + dealRange * 0.025, right2, mid - dealRange * 0.025).color(C_MUTED).fill(C_MUTED).opacity(0.10).border(0.0);
      discBox.set(left, trailBot + dealRange * 0.25, right2, trailBot).color(C_BULL).fill(C_BULL).opacity(0.06).border(0.0);
      sb_clear();
      sb_text("Premium");
      premTag.set(right2, trailTop).text(str_tag_sb).color(C_BEAR).style(LabelStyle.Plain).size(9).align(ALIGN_RIGHT).valign(VALIGN_TOP);
      sb_clear();
      sb_text("Equilibrium");
      eqTag.set(right2, mid).text(str_tag_sb).color(C_MUTED).style(LabelStyle.Plain).size(9).align(ALIGN_RIGHT);
      sb_clear();
      sb_text("Discount");
      discTag.set(right2, trailBot).text(str_tag_sb).color(C_BULL).style(LabelStyle.Plain).size(9).align(ALIGN_RIGHT).valign(VALIGN_BOTTOM);
    }

    // dashboard
    sb_clear();
    trendWord(sw.trend);
    str_sw_txt_sb();
    sb_clear();
    trendWord(inn.trend);
    str_in_txt_sb();
    htfText(r1, m1);
    str_tf1_txt_sb();
    htfText(r2, m2);
    str_tf2_txt_sb();
    htfText(r3, m3);
    str_tf3_txt_sb();
    htfText(r4, m4);
    str_tf4_txt_sb();

    // target: the nearest untouched pool in the direction of the swing trend
    let target: f64 = NaN;
    const up = sw.trend >= 0;
    for (let i = 0; i < LQ; i += 1) {
      if (up && lqHiOpen[i] == 1 && lqHi[i] > c && (isNaN(target) || lqHi[i] < target)) target = lqHi[i];
      if (!up && lqLoOpen[i] == 1 && lqLo[i] < c && (isNaN(target) || lqLo[i] > target)) target = lqLo[i];
    }
    if (up && pdhOpen && !isNaN(pdh) && pdh > c && (isNaN(target) || pdh < target)) target = pdh;
    if (!up && pdlOpen && !isNaN(pdl) && pdl < c && (isNaN(target) || pdl > target)) target = pdl;
    sb_clear();
    if (isNaN(target) || c <= 0.0) sb_text("none open");
    else {
      sb_text(up ? "BSL " : "SSL ");
      sb_signed((target - c) / c * 100.0, 2);
      sb_text("%");
    }
    str_target_txt_sb();

    sb_clear();
    if (lastSweepSide == 0) sb_text("none yet");
    else {
      sb_text(lastSweepSide > 0 ? "BSL " : "SSL ");
      gradeLetter(lastSweepGrade);
      if (derivs && lastSweepLiq > 0.0) {
        sb_text(" $");
        sb_compact(lastSweepLiq, 1);
      }
      sb_text(", ");
      sb_int(idx - lastSweepIdx);
      sb_text(" bars ago");
    }
    str_sweep_txt_sb();

    sb_clear();
    if (!derivs) sb_text("turn on crypto data");
    else if (isNaN(legOiStart) || legOiStart <= 0.0 || isNaN(oiNow)) sb_text("waiting");
    else {
      const chg = (oiNow - legOiStart) / legOiStart * 100.0;
      sb_signed(chg, 2);
      sb_text(chg >= 0.0 ? "% building" : "% unwinding");
    }
    str_oi_txt_sb();

    sb_clear();
    if (!derivs) sb_text("turn on crypto data");
    else {
      sb_text("L $");
      sb_compact(legLongLiq, 1);
      sb_text(" / S $");
      sb_compact(legShortLiq, 1);
    }
    str_liq_txt_sb();
  }

  if (!isNaN(oiNow)) prevOi = oiNow;
}
