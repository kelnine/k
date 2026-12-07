//@lang=wrun-ts
// =====================================================================================
//  XAU Confluence Scalper  (personal build for the OpenMarket wrun editor)
//
//  A gold scalping system that grades every BUY / SELL by confluence (0-7):
//    1 EMA stack (fast > mid > slow)        5 momentum (RSI rising, not stretched)
//    2 price on the right side of a rising   6 order flow (bar delta and 10-bar CVD
//      slow EMA                                 agree with the trade)
//    3 internal structure (BOS / CHoCH)      7 liquidity (a sweep of the opposite
//    4 VWAP side                                side in the last 10 bars)
//  Two triggers:
//    - Trend pullback: price dips into the EMA mid zone and closes back over the
//      fast EMA with a rejection candle.
//    - OB + FVG retest: an order block whose displacement left a fair value gap;
//      the first rejection candle back inside it triggers.
//  A+ = score at or above the A+ threshold, A = one below. Filters: session
//  (London / New York), cooldown, optional VWAP gate. Each signal gets an automatic
//  stop (beyond the wick or the zone, clamped in ATR) and three R-multiple targets.
//  Also draws buy-side / sell-side liquidity, sweeps, high-volume order-flow bubbles,
//  EMAs with a trend cloud, the session VWAP and a dashboard.
//
//  Works on any market; tuned for XAUUSD 1m-15m. Turn on "Real taker volume" only on
//  crypto markets.
// =====================================================================================

// ------------------------------------------------------------------ settings
page("Trend");
param.int("ema_fast", 9, { min: 2, max: 100, label: "Fast EMA" });
param.int("ema_mid", 21, { min: 3, max: 200, label: "Mid EMA" });
param.int("ema_slow", 50, { min: 5, max: 400, label: "Slow EMA" });
param.bool("vwap_gate", true, { label: "Require the VWAP side (buy above, sell below)" });
param.int("struct_len", 5, { min: 2, max: 20, label: "Structure pivot length" });

page("Setups");
param.bool("pullback_on", true, { label: "Trend pullback setup" });
param.number("pb_depth_atr", 0.3, { min: 0, max: 2, step: 0.05, label: "Pullback reaches the mid EMA within (x ATR)" });
param.bool("obfvg_on", true, { label: "OB + FVG retest setup" });
param.number("fvg_min_atr", 0.15, { min: 0, max: 2, step: 0.05, label: "Smallest FVG (x ATR)" });
param.int("zone_life", 80, { min: 5, max: 500, label: "Zones expire after (bars)" });
param.int("aplus_score", 5, { min: 3, max: 7, label: "Score for A+ (out of 7)" });
param.choice("grades", ["A+ only", "A and A+"], "A+ only", { label: "Show" });
param.choice("session", ["Any time", "London + New York", "London", "New York"], "London + New York", { label: "Session filter (New York time)" });
param.int("cooldown", 6, { min: 0, max: 100, label: "Bars between signals" });

page("Risk");
param.number("sl_atr", 0.3, { min: 0, max: 3, step: 0.05, label: "Stop buffer (x ATR 14)" });
param.number("min_sl_atr", 0.5, { min: 0.1, max: 5, step: 0.05, label: "Minimum stop distance (x ATR)" });
param.number("max_sl_atr", 3.0, { min: 0.5, max: 10, step: 0.1, label: "Skip when the stop is wider than (x ATR)" });
param.number("tp1_r", 1.0, { min: 0.25, max: 10, step: 0.25, label: "TP1 (R multiple)" });
param.number("tp2_r", 2.0, { min: 0.25, max: 10, step: 0.25, label: "TP2 (R multiple)" });
param.number("tp3_r", 3.0, { min: 0.25, max: 20, step: 0.25, label: "TP3 (R multiple)" });

page("Display");
param.bool("show_levels", true, { label: "Entry / SL / TP lines for the latest signal" });
param.bool("show_zones", true, { label: "OB + FVG zones" });
param.bool("show_liq", true, { label: "Buy-side / sell-side liquidity and sweeps" });
param.int("liq_len", 5, { min: 2, max: 30, label: "Liquidity pivot length" });
param.bool("show_bubbles", true, { label: "Order-flow bubbles on heavy-volume bars" });
param.bool("use_taker", false, { label: "Real taker buy/sell volume (crypto only)", description: "Turn ON only on crypto markets. Other markets do not serve taker volume." });

// ------------------------------------------------------------------ inputs
input("close", ohlcv.close);
input("buy_vol", trades.volume, { side: "BUY", missing: "zero", when: "use_taker", description: "Aggressive buy volume" });
input("sell_vol", trades.volume, { side: "SELL", missing: "zero", when: "use_taker", description: "Aggressive sell volume" });

// ------------------------------------------------------------------ outputs
output("fast_ema", line, overlay, { color: "#22d3ee", width: 1, label: "Fast EMA" });
output("mid_ema", line, overlay, { color: "#f59e0b", width: 2, label: "Mid EMA" });
output("slow_ema", line, overlay, { color: "#a855f7", width: 2, label: "Slow EMA" });
output("vwap", line, overlay, { color: "#d946ef", width: 1, line_style: "dashed", label: "VWAP" });
output("trend_idx", none, overlay, { description: "0 bear, 1 mixed, 2 bull" });
fill("fast_ema", "mid_ema", { color_by: "trend_idx", colors: ["#f23645", "#94a3b8", "#089981"], opacity: 0.18 });

output("bubble_y", none, overlay, { description: "Bubble position (the close)" });
output("bub_buy_s", none, overlay, { description: "Heavy buy-dominant bar" });
output("bub_buy_l", none, overlay, { description: "Very heavy buy-dominant bar" });
output("bub_sell_s", none, overlay, { description: "Heavy sell-dominant bar" });
output("bub_sell_l", none, overlay, { description: "Very heavy sell-dominant bar" });
render.shape("bubble_buy_small", { output: "bubble_y", shape: "circle", where: "bub_buy_s", color: "#22c55e99", width: 9 });
render.shape("bubble_buy_large", { output: "bubble_y", shape: "circle", where: "bub_buy_l", color: "#22c55e99", width: 16 });
render.shape("bubble_sell_small", { output: "bubble_y", shape: "circle", where: "bub_sell_s", color: "#ef444499", width: 9 });
render.shape("bubble_sell_large", { output: "bubble_y", shape: "circle", where: "bub_sell_l", color: "#ef444499", width: 16 });

const gAplusBuy = output("aplus_buy", none, overlay, { description: "1 on an A+ BUY" });
const gAplusSell = output("aplus_sell", none, overlay, { description: "1 on an A+ SELL" });
const gBuy = output("buy_any", none, overlay, { description: "1 on any shown BUY" });
const gSell = output("sell_any", none, overlay, { description: "1 on any shown SELL" });
const gTp1 = output("tp1_hit", none, overlay, { description: "1 when the open trade reaches TP1" });
const gTp2 = output("tp2_hit", none, overlay, { description: "1 when the open trade reaches TP2" });
const gSl = output("sl_hit", none, overlay, { description: "1 when the open trade is stopped" });
const gBsl = output("bsl_sweep", none, overlay, { description: "1 when buy-side liquidity is swept" });
const gSsl = output("ssl_sweep", none, overlay, { description: "1 when sell-side liquidity is swept" });
output("score", none, overlay, { description: "Best side's confluence score this bar (positive buy, negative sell)" });
output("score_abs", none, overlay, { description: "Best side's confluence score, 0-7" });
output("struct_idx", none, overlay, { description: "Dashboard color: structure" });
output("vwap_idx", none, overlay, { description: "Dashboard color: VWAP side" });
output("sess_idx", none, overlay, { description: "Dashboard color: session" });
output("last_idx", none, overlay, { description: "Dashboard color: last signal" });

// ------------------------------------------------------------------ text slots + dashboard
string("tag", { max_bytes: 48 });
string("trend_txt", { max_bytes: 16 });
string("struct_txt", { max_bytes: 16 });
string("vwap_txt", { max_bytes: 16 });
string("sess_txt", { max_bytes: 16 });
string("last_txt", { max_bytes: 40 });
string("trade_txt", { max_bytes: 40 });

render.hud("xau_dash", {
  position: "top_right",
  title: "XAU Scalper",
  columns: 2,
  tiles: [
    tile.pill("Trend", "trend_txt", { color_by: "trend_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("Structure", "struct_txt", { color_by: "struct_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("VWAP", "vwap_txt", { color_by: "vwap_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("Session", "sess_txt", { color_by: "sess_idx", colors: ["#94a3b8", "#f59e0b"] }),
    tile.pill("Last signal", "last_txt", { color_by: "last_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.meter("Confluence", "score_abs", { min: 0, max: 7, marks: [5], draw: "segments" }),
    tile.rows("Trade", [["Open", "trade_txt"]]),
  ],
});

// ------------------------------------------------------------------ alerts
alert("aplus_buy_alert", { when: gAplusBuy, message: "{{symbol}}: A+ BUY at {{close}}", description: "A+ BUY" });
alert("aplus_sell_alert", { when: gAplusSell, message: "{{symbol}}: A+ SELL at {{close}}", description: "A+ SELL" });
alert("buy_any_alert", { when: gBuy, message: "{{symbol}}: BUY at {{close}}", description: "Any shown BUY" });
alert("sell_any_alert", { when: gSell, message: "{{symbol}}: SELL at {{close}}", description: "Any shown SELL" });
alert("tp1_hit_alert", { when: gTp1, message: "{{symbol}}: TP1 reached at {{close}}", description: "TP1 reached" });
alert("tp2_hit_alert", { when: gTp2, message: "{{symbol}}: TP2 reached at {{close}}", description: "TP2 reached" });
alert("sl_hit_alert", { when: gSl, message: "{{symbol}}: stop hit at {{close}}", description: "Stop hit" });
alert("bsl_sweep_alert", { when: gBsl, message: "{{symbol}}: buy-side liquidity swept at {{close}}", description: "Buy-side sweep" });
alert("ssl_sweep_alert", { when: gSsl, message: "{{symbol}}: sell-side liquidity swept at {{close}}", description: "Sell-side sweep" });

// ------------------------------------------------------------------ handles
handles.line({ width: 1 });
handles.box({ opacity: 0.15, border_width: 1 });
handles.label({ size: 10 });

const C_BULL: i32 = rgba(8, 153, 129, 255);
const C_BEAR: i32 = rgba(242, 54, 69, 255);
const C_APLUS: i32 = rgba(250, 204, 21, 255);
const C_ENTRY: i32 = rgba(59, 130, 246, 255);
const C_TP: i32 = rgba(34, 197, 94, 255);
const C_SL: i32 = rgba(239, 68, 68, 255);
const C_MUTED: i32 = rgba(148, 163, 184, 255);
const C_TEXT: i32 = rgba(226, 232, 240, 255);
const C_WHITE: i32 = rgba(255, 255, 255, 255);
const C_BLACK: i32 = rgba(15, 23, 42, 255);
const C_OB_BULL: i32 = rgba(34, 197, 94, 255);
const C_OB_BEAR: i32 = rgba(239, 68, 68, 255);
const C_FVG: i32 = rgba(245, 158, 11, 255);
const C_BSL: i32 = rgba(96, 165, 250, 255);
const C_SSL: i32 = rgba(251, 146, 60, 255);

const sigTags = new HandlePool<LabelHandle>(0, 60);
const entryLine = draw.line(60);
const slLine = draw.line(61);
const tp1Line = draw.line(62);
const tp2Line = draw.line(63);
const tp3Line = draw.line(64);
const entryTag = draw.label(65);
const slTag = draw.label(66);
const tp1Tag = draw.label(67);
const tp2Tag = draw.label(68);
const tp3Tag = draw.label(69);
const ZONES: i32 = 4;
const LQ: i32 = 6;
function makeBoxes(first: i32, count: i32): BoxHandle[] {
  const out: BoxHandle[] = [];
  for (let i = 0; i < count; i += 1) out.push(draw.box(first + i));
  return out;
}
function makeLines(first: i32, count: i32): LineHandle[] {
  const out: LineHandle[] = [];
  for (let i = 0; i < count; i += 1) out.push(draw.line(first + i));
  return out;
}
const bullObBoxes = makeBoxes(70, ZONES);
const bullFvgBoxes = makeBoxes(74, ZONES);
const bearObBoxes = makeBoxes(78, ZONES);
const bearFvgBoxes = makeBoxes(82, ZONES);
const bslLines = makeLines(86, LQ);
const sslLines = makeLines(92, LQ);
const sweepTags = new HandlePool<LabelHandle>(100, 20);

// ------------------------------------------------------------------ structure engine (internal)
class SwingBreaks {
  len: i32;
  ph: PivotHigh;
  pl: PivotLow;
  hi: f64 = NaN;
  hiIdx: i32 = -1;
  hiOpen: bool = false;
  lo: f64 = NaN;
  loIdx: i32 = -1;
  loOpen: bool = false;
  trend: i32 = 0;
  event: i32 = 0; // 1 BOS up, 2 CHoCH up, -1 BOS down, -2 CHoCH down
  levelIdx: i32 = -1;

  constructor(len: i32) {
    this.len = len;
    this.ph = new PivotHigh(len, len);
    this.pl = new PivotLow(len, len);
  }

  update(high: f64, low: f64, close: f64, barIdx: i32): void {
    this.event = 0;
    const p = this.ph.update(high);
    if (!isNaN(p)) {
      this.hi = p;
      this.hiIdx = barIdx - this.len;
      this.hiOpen = true;
    }
    const q = this.pl.update(low);
    if (!isNaN(q)) {
      this.lo = q;
      this.loIdx = barIdx - this.len;
      this.loOpen = true;
    }
    if (this.hiOpen && close > this.hi) {
      this.event = this.trend < 0 ? 2 : 1;
      this.trend = 1;
      this.hiOpen = false;
      this.levelIdx = this.hiIdx;
    } else if (this.loOpen && close < this.lo) {
      this.event = this.trend > 0 ? -2 : -1;
      this.trend = -1;
      this.loOpen = false;
      this.levelIdx = this.loIdx;
    }
  }
}

// ------------------------------------------------------------------ state
const RING: i32 = 256;
const rT = new StaticArray<f64>(RING);
const rO = new StaticArray<f64>(RING);
const rH = new StaticArray<f64>(RING);
const rL = new StaticArray<f64>(RING);
const rC = new StaticArray<f64>(RING);

// recent FVGs (to pair with order blocks): top, bottom, middle-bar index
const FV: i32 = 12;
const fbTop = new StaticArray<f64>(FV);
const fbBot = new StaticArray<f64>(FV);
const fbIdx = new StaticArray<i32>(FV);
const fsTop = new StaticArray<f64>(FV);
const fsBot = new StaticArray<f64>(FV);
const fsIdx = new StaticArray<i32>(FV);
// POI zones (OB with a paired FVG)
const zbTop = new StaticArray<f64>(ZONES);
const zbBot = new StaticArray<f64>(ZONES);
const zbIdx = new StaticArray<i32>(ZONES);
const zbLive = new StaticArray<i32>(ZONES);
const zsTop = new StaticArray<f64>(ZONES);
const zsBot = new StaticArray<f64>(ZONES);
const zsIdx = new StaticArray<i32>(ZONES);
const zsLive = new StaticArray<i32>(ZONES);
// liquidity pools
const bslLvl = new StaticArray<f64>(LQ);
const bslT = new StaticArray<f64>(LQ);
const bslLive = new StaticArray<i32>(LQ);
const sslLvl = new StaticArray<f64>(LQ);
const sslT = new StaticArray<f64>(LQ);
const sslLive = new StaticArray<i32>(LQ);

let vwapGate = true;
let pullbackOn = true;
let pbDepth: f64 = 0.3;
let obfvgOn = true;
let fvgMinAtr: f64 = 0.15;
let zoneLife: i32 = 80;
let aplus: i32 = 5;
let showAOnly = true;
let sessionMode: i32 = 1;
let cooldown: i32 = 6;
let slAtr: f64 = 0.3;
let minSlAtr: f64 = 0.5;
let maxSlAtr: f64 = 3.0;
let tp1R: f64 = 1.0;
let tp2R: f64 = 2.0;
let tp3R: f64 = 3.0;
let showLevels = true;
let showZones = true;
let showLiq = true;
let liqLen: i32 = 5;
let showBubbles = true;
let useTaker = false;

let emaF = new Ema(9);
let emaM = new Ema(21);
let emaS = new Ema(50);
let vwapCalc = new Vwap("day");
let rsi = new Rsi(14);
let atr = new Atr(14);
let volSma = new Sma(20);
let cvd10 = new Sum(10);
let st = new SwingBreaks(5);
let liqPH = new PivotHigh(5, 5);
let liqPL = new PivotLow(5, 5);
let london = new Session("0300-1100", "America/New_York", "12345");
let newYork = new Session("0800-1700", "America/New_York", "12345");

let idx: i32 = -1;
let t: f64 = NaN;
let prevT: f64 = NaN;
let width: f64 = NaN;
let prevEmaS: f64 = NaN;
let prevRsi: f64 = NaN;
let prevClose: f64 = NaN;
let prevEmaF: f64 = NaN;
let fbNext: i32 = 0;
let fsNext: i32 = 0;
let zbNext: i32 = 0;
let zsNext: i32 = 0;
let bslNext: i32 = 0;
let sslNext: i32 = 0;
let lastBslSweep: i32 = -100000;
let lastSslSweep: i32 = -100000;
let lastSigIdx: i32 = -100000;
let lastSigDir: i32 = 0;
let lastSigAplus = false;

let tradeOpen = false;
let tradeDir: i32 = 0;
let tradeStart: f64 = NaN;
let entry: f64 = NaN;
let stop: f64 = NaN;
let tp1: f64 = NaN;
let tp2: f64 = NaN;
let tp3: f64 = NaN;
let hit1 = false;
let hit2 = false;
let hit3 = false;

function ri(i: i32): i32 {
  return ((i % RING) + RING) % RING;
}

function timeOf(i: i32): f64 {
  if (i >= 0 && idx - i < RING) return rT[ri(i)];
  return t - width * f64(idx - i);
}

function onStart(): void {
  vwapGate = pb_vwap_gate();
  pullbackOn = pb_pullback_on();
  pbDepth = p_pb_depth_atr();
  obfvgOn = pb_obfvg_on();
  fvgMinAtr = p_fvg_min_atr();
  zoneLife = i32(p_zone_life());
  aplus = i32(p_aplus_score());
  showAOnly = p_grades() < 0.5;
  sessionMode = i32(p_session());
  cooldown = i32(p_cooldown());
  slAtr = p_sl_atr();
  minSlAtr = p_min_sl_atr();
  maxSlAtr = p_max_sl_atr();
  tp1R = p_tp1_r();
  tp2R = p_tp2_r();
  tp3R = p_tp3_r();
  showLevels = pb_show_levels();
  showZones = pb_show_zones();
  showLiq = pb_show_liq();
  liqLen = i32(p_liq_len());
  showBubbles = pb_show_bubbles();
  useTaker = pb_use_taker();
  emaF = new Ema(i32(p_ema_fast()));
  emaM = new Ema(i32(p_ema_mid()));
  emaS = new Ema(i32(p_ema_slow()));
  st = new SwingBreaks(i32(p_struct_len()));
  liqPH = new PivotHigh(liqLen, liqLen);
  liqPL = new PivotLow(liqLen, liqLen);
  for (let i = 0; i < FV; i += 1) {
    fbIdx[i] = -100000;
    fsIdx[i] = -100000;
  }
}

// The order block of a break: the last opposite candle at the origin of the leg.
// Returns the ring bar index of the candle, or -1.
function findOrderBlock(bull: bool, fromIdx: i32): i32 {
  let start = fromIdx;
  if (idx - start > RING - 2) start = idx - (RING - 2);
  if (start < 0) start = 0;
  let best: i32 = -1;
  let bestP: f64 = NaN;
  for (let i = start; i < idx; i += 1) {
    const p = bull ? rL[ri(i)] : rH[ri(i)];
    if (isNaN(p)) continue;
    if (best < 0 || (bull ? p < bestP : p > bestP)) {
      best = i;
      bestP = p;
    }
  }
  if (best < 0) return -1;
  for (let j = 0; j < 4; j += 1) {
    const i = best - j;
    if (i < start) break;
    const k = ri(i);
    if (bull ? rC[k] < rO[k] : rC[k] > rO[k]) return i;
  }
  return best;
}

function placeLevel(ln: LineHandle, tg: LabelHandle, x1: f64, x2: f64, y: f64, col: i32, name: string, dashed: bool): void {
  ln.set(x1, y, x2, y).color(col).width(1.0).style(dashed ? LineStyle.Dashed : LineStyle.Solid);
  sb_clear();
  sb_text(name);
  sb_text(" ");
  sb_price(y, 0.0);
  tg.set(x2, y).text(str_tag_sb).style(LabelStyle.Box).fill(col).color(C_WHITE).size(9).align(ALIGN_LEFT);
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
  const vRaw = bar.volume();
  const v = isNaN(vRaw) ? 0.0 : vRaw;
  const k = ri(idx);
  rT[k] = t;
  rO[k] = o;
  rH[k] = h;
  rL[k] = l;
  rC[k] = c;

  // ---- order flow: bar delta (taker or candle estimate)
  let buy: f64 = 0.0;
  let sell: f64 = 0.0;
  if (useTaker) {
    buy = in_buy_vol();
    sell = in_sell_vol();
    if (isNaN(buy)) buy = 0.0;
    if (isNaN(sell)) sell = 0.0;
  } else {
    const rng = h - l;
    buy = rng > 0.0 ? v * (c - l) / rng : v * 0.5;
    sell = v - buy;
  }
  const delta = buy - sell;
  const effVol = useTaker ? buy + sell : v;

  // ---- every class updates on every bar
  const ef = emaF.update(c);
  const em = emaM.update(c);
  const es = emaS.update(c);
  const vw = vwapCalc.update(o, h, l, c, v, t);
  const rsiV = rsi.update(c);
  const atrV = atr.update(h, l, c);
  const vAvg = volSma.update(effVol);
  const cvd = cvd10.update(delta);
  st.update(h, l, c, idx);
  const lqHi = liqPH.update(h);
  const lqLo = liqPL.update(l);
  london.update(t);
  newYork.update(t);

  const ready = !isNaN(es) && !isNaN(atrV) && !isNaN(width) && !isNaN(prevClose);

  // ---- trend read
  let trendIdx: f64 = 1.0;
  if (!isNaN(es)) {
    if (ef > em && em > es) trendIdx = 2.0;
    else if (ef < em && em < es) trendIdx = 0.0;
  }
  const slowUp = !isNaN(prevEmaS) && es > prevEmaS;
  const slowDown = !isNaN(prevEmaS) && es < prevEmaS;
  const vwapUseful = isFinite(vw) && vw > 0.0; // no volume (some spot gold feeds) leaves VWAP undefined

  // ---- session
  let inSession = true;
  if (sessionMode == 1) inSession = london.isIn() || newYork.isIn();
  else if (sessionMode == 2) inSession = london.isIn();
  else if (sessionMode == 3) inSession = newYork.isIn();

  // ---- liquidity: sweeps of resting pools, then new pools
  let bslEv: f64 = 0.0;
  let sslEv: f64 = 0.0;
  for (let i = 0; i < LQ; i += 1) {
    if (bslLive[i] == 1 && h > bslLvl[i]) {
      bslLive[i] = 0;
      if (c < bslLvl[i]) {
        bslEv = 1.0;
        lastBslSweep = idx;
      }
      if (showLiq) bslLines[i].set(bslT[i], bslLvl[i], t, bslLvl[i]).color(C_MUTED).style(LineStyle.Dotted);
    }
    if (sslLive[i] == 1 && l < sslLvl[i]) {
      sslLive[i] = 0;
      if (c > sslLvl[i]) {
        sslEv = 1.0;
        lastSslSweep = idx;
      }
      if (showLiq) sslLines[i].set(sslT[i], sslLvl[i], t, sslLvl[i]).color(C_MUTED).style(LineStyle.Dotted);
    }
  }
  if (showLiq && !isNaN(width)) {
    if (bslEv > 0.0) {
      sb_clear();
      sb_text("BSL swept");
      sweepTags.next().set(t, h).text(str_tag_sb).style(LabelStyle.Plain).color(C_BSL).size(9).valign(VALIGN_BOTTOM);
    }
    if (sslEv > 0.0) {
      sb_clear();
      sb_text("SSL swept");
      sweepTags.next().set(t, l).text(str_tag_sb).style(LabelStyle.Plain).color(C_SSL).size(9).valign(VALIGN_TOP);
    }
  }
  if (!isNaN(lqHi) && !isNaN(width)) {
    const s = bslNext % LQ;
    bslNext += 1;
    bslLvl[s] = lqHi;
    bslT[s] = timeOf(idx - liqLen);
    bslLive[s] = 1;
    if (showLiq) bslLines[s].set(bslT[s], lqHi, t + width, lqHi).color(C_BSL).width(1.0).style(LineStyle.Dashed);
  }
  if (!isNaN(lqLo) && !isNaN(width)) {
    const s = sslNext % LQ;
    sslNext += 1;
    sslLvl[s] = lqLo;
    sslT[s] = timeOf(idx - liqLen);
    sslLive[s] = 1;
    if (showLiq) sslLines[s].set(sslT[s], lqLo, t + width, lqLo).color(C_SSL).width(1.0).style(LineStyle.Dashed);
  }

  // ---- fair value gaps (kept to pair with order blocks)
  if (idx >= 2 && !isNaN(atrV)) {
    const k1 = ri(idx - 1);
    const k2 = ri(idx - 2);
    const minGap = fvgMinAtr * atrV;
    if (l > rH[k2] && rC[k1] > rH[k2] && l - rH[k2] >= minGap) {
      const s = fbNext % FV;
      fbNext += 1;
      fbTop[s] = l;
      fbBot[s] = rH[k2];
      fbIdx[s] = idx - 1;
    }
    if (h < rL[k2] && rC[k1] < rL[k2] && rL[k2] - h >= minGap) {
      const s = fsNext % FV;
      fsNext += 1;
      fsTop[s] = rL[k2];
      fsBot[s] = h;
      fsIdx[s] = idx - 1;
    }
  }

  // ---- POI zones: update live ones (invalidate / expire) before checking triggers
  let poiBuy = false;
  let poiSell = false;
  let poiBuyBot: f64 = NaN;
  let poiSellTop: f64 = NaN;
  for (let i = 0; i < ZONES; i += 1) {
    if (zbLive[i] == 1) {
      if (c < zbBot[i] || idx - zbIdx[i] > zoneLife) {
        zbLive[i] = 0;
        bullObBoxes[i].delete();
        bullFvgBoxes[i].delete();
      } else if (idx > zbIdx[i] && l <= zbTop[i] && c > zbBot[i] && c > o) {
        zbLive[i] = 0; // first rejection retest uses the zone
        poiBuy = true;
        poiBuyBot = zbBot[i];
        if (showZones) bullObBoxes[i].setRightBottom(t, zbBot[i]).opacity(0.06);
      }
    }
    if (zsLive[i] == 1) {
      if (c > zsTop[i] || idx - zsIdx[i] > zoneLife) {
        zsLive[i] = 0;
        bearObBoxes[i].delete();
        bearFvgBoxes[i].delete();
      } else if (idx > zsIdx[i] && h >= zsBot[i] && c < zsTop[i] && c < o) {
        zsLive[i] = 0;
        poiSell = true;
        poiSellTop = zsTop[i];
        if (showZones) bearObBoxes[i].setRightBottom(t, zsBot[i]).opacity(0.06);
      }
    }
  }

  // ---- new POI on an internal structure break: the OB plus an FVG inside its leg
  if (obfvgOn && st.event != 0 && !isNaN(width)) {
    const bull = st.event > 0;
    const ob = findOrderBlock(bull, st.levelIdx);
    if (ob >= 0) {
      let fTop: f64 = NaN;
      let fBot: f64 = NaN;
      let fIdx: i32 = -1;
      for (let i = 0; i < FV; i += 1) {
        const gi = bull ? fbIdx[i] : fsIdx[i];
        if (gi > ob && gi <= idx && gi > fIdx) {
          fIdx = gi;
          fTop = bull ? fbTop[i] : fsTop[i];
          fBot = bull ? fbBot[i] : fsBot[i];
        }
      }
      if (fIdx >= 0) {
        const kk = ri(ob);
        const top = rH[kk];
        const bot = rL[kk];
        const left = rT[kk];
        if (bull) {
          const s = zbNext % ZONES;
          zbNext += 1;
          zbTop[s] = top;
          zbBot[s] = bot;
          zbIdx[s] = idx;
          zbLive[s] = 1;
          if (showZones) {
            sb_clear();
            sb_text("OB+FVG");
            bullObBoxes[s].set(left, top, t + width, bot).color(C_OB_BULL).fill(C_OB_BULL).opacity(0.16).border(1.0);
            bullObBoxes[s].text(str_tag_sb).textColor(C_TEXT).fontSize(8).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
            bullFvgBoxes[s].set(timeOf(fIdx), fTop, t + width, fBot).color(C_FVG).fill(C_FVG).opacity(0.10).border(1.0).borderStyle(LineStyle.Dotted);
          }
        } else {
          const s = zsNext % ZONES;
          zsNext += 1;
          zsTop[s] = top;
          zsBot[s] = bot;
          zsIdx[s] = idx;
          zsLive[s] = 1;
          if (showZones) {
            sb_clear();
            sb_text("OB+FVG");
            bearObBoxes[s].set(left, top, t + width, bot).color(C_OB_BEAR).fill(C_OB_BEAR).opacity(0.16).border(1.0);
            bearObBoxes[s].text(str_tag_sb).textColor(C_TEXT).fontSize(8).align(ALIGN_RIGHT).valign(VALIGN_MIDDLE);
            bearFvgBoxes[s].set(timeOf(fIdx), fTop, t + width, fBot).color(C_FVG).fill(C_FVG).opacity(0.10).border(1.0).borderStyle(LineStyle.Dotted);
          }
        }
      }
    }
  }

  // ---- triggers
  let pbBuy = false;
  let pbSell = false;
  if (pullbackOn && ready) {
    const depth = pbDepth * atrV;
    // dipped to the mid EMA zone, closed back over the fast EMA with a bullish candle
    pbBuy = trendIdx == 2.0 && l <= em + depth && c > ef && c > o && (prevClose <= prevEmaF || l < ef);
    pbSell = trendIdx == 0.0 && h >= em - depth && c < ef && c < o && (prevClose >= prevEmaF || h > ef);
  }
  const trigBuy = pbBuy || (poiBuy && st.trend >= 0);
  const trigSell = pbSell || (poiSell && st.trend <= 0);

  // ---- confluence score (0-7) for each side
  const rsiUp = !isNaN(rsiV) && !isNaN(prevRsi) && rsiV > prevRsi;
  const rsiDown = !isNaN(rsiV) && !isNaN(prevRsi) && rsiV < prevRsi;
  let sBuy: i32 = 0;
  let sSell: i32 = 0;
  if (ready) {
    if (trendIdx == 2.0) sBuy += 1;
    if (trendIdx == 0.0) sSell += 1;
    if (c > es && slowUp) sBuy += 1;
    if (c < es && slowDown) sSell += 1;
    if (st.trend > 0) sBuy += 1;
    if (st.trend < 0) sSell += 1;
    if (vwapUseful && c > vw) sBuy += 1;
    if (vwapUseful && c < vw) sSell += 1;
    if (rsiUp && rsiV >= 45.0 && rsiV <= 72.0) sBuy += 1;
    if (rsiDown && rsiV <= 55.0 && rsiV >= 28.0) sSell += 1;
    if (delta > 0.0 && cvd > 0.0) sBuy += 1;
    if (delta < 0.0 && cvd < 0.0) sSell += 1;
    if (idx - lastSslSweep <= 10) sBuy += 1;
    if (idx - lastBslSweep <= 10) sSell += 1;
  }

  // ---- signal
  let buySig = false;
  let sellSig = false;
  let isAplus = false;
  const cooled = idx - lastSigIdx > cooldown;
  const minShow = showAOnly ? aplus : aplus - 1;
  if (ready && inSession && cooled) {
    if (trigBuy && sBuy >= minShow && (!vwapGate || !vwapUseful || c > vw)) {
      buySig = true;
      isAplus = sBuy >= aplus;
    } else if (trigSell && sSell >= minShow && (!vwapGate || !vwapUseful || c < vw)) {
      sellSig = true;
      isAplus = sSell >= aplus;
    }
  }

  // ---- open trade management
  let tp1Ev: f64 = 0.0;
  let tp2Ev: f64 = 0.0;
  let slEv: f64 = 0.0;
  if (tradeOpen && t > tradeStart) {
    const isLong = tradeDir > 0;
    if (isLong ? l <= stop : h >= stop) {
      slEv = 1.0;
      tradeOpen = false;
    } else {
      if (!hit1 && (isLong ? h >= tp1 : l <= tp1)) {
        hit1 = true;
        tp1Ev = 1.0;
      }
      if (!hit2 && (isLong ? h >= tp2 : l <= tp2)) {
        hit2 = true;
        tp2Ev = 1.0;
      }
      if (!hit3 && (isLong ? h >= tp3 : l <= tp3)) {
        hit3 = true;
        tradeOpen = false;
      }
    }
  }

  // ---- auto stop / targets for a new signal
  if (buySig || sellSig) {
    const isLong = buySig;
    let s: f64 = isLong ? l - slAtr * atrV : h + slAtr * atrV;
    if (isLong && poiBuy && !isNaN(poiBuyBot)) s = Math.min(s, poiBuyBot - slAtr * atrV);
    if (!isLong && poiSell && !isNaN(poiSellTop)) s = Math.max(s, poiSellTop + slAtr * atrV);
    let risk = Math.abs(c - s);
    if (risk < minSlAtr * atrV) {
      risk = minSlAtr * atrV;
      s = isLong ? c - risk : c + risk;
    }
    if (risk > maxSlAtr * atrV) {
      buySig = false; // stop too wide for a scalp: skip it
      sellSig = false;
    } else {
      tradeOpen = true;
      tradeDir = isLong ? 1 : -1;
      tradeStart = t;
      entry = c;
      stop = s;
      tp1 = isLong ? c + tp1R * risk : c - tp1R * risk;
      tp2 = isLong ? c + tp2R * risk : c - tp2R * risk;
      tp3 = isLong ? c + tp3R * risk : c - tp3R * risk;
      hit1 = false;
      hit2 = false;
      hit3 = false;
      lastSigIdx = idx;
      lastSigDir = tradeDir;
      lastSigAplus = isAplus;
      sb_clear();
      sb_text(isLong ? "BUY " : "SELL ");
      sb_text(isAplus ? "A+ " : "A ");
      sb_int(isLong ? sBuy : sSell);
      sb_text("/7");
      if (isLong && poiBuy) sb_text(" OB");
      if (!isLong && poiSell) sb_text(" OB");
      const tg = sigTags.next();
      const fillCol = isAplus ? C_APLUS : (isLong ? C_BULL : C_BEAR);
      const inkCol = isAplus ? C_BLACK : C_WHITE;
      if (isLong) tg.set(t, l).text(str_tag_sb).style(LabelStyle.PointerUp).fill(fillCol).color(inkCol).size(10);
      else tg.set(t, h).text(str_tag_sb).style(LabelStyle.PointerDown).fill(fillCol).color(inkCol).size(10);
    }
  }

  // ---- outputs
  out_fast_ema(ef);
  out_mid_ema(em);
  out_slow_ema(es);
  out_vwap(vwapUseful ? vw : NaN);
  out_trend_idx(trendIdx);
  const rv = vAvg > 0.0 ? effVol / vAvg : 0.0;
  const buyDom = delta >= 0.0;
  out_bubble_y(c);
  out_bub_buy_s(showBubbles && buyDom && rv >= 2.0 && rv < 3.0 ? 1.0 : 0.0);
  out_bub_buy_l(showBubbles && buyDom && rv >= 3.0 ? 1.0 : 0.0);
  out_bub_sell_s(showBubbles && !buyDom && rv >= 2.0 && rv < 3.0 ? 1.0 : 0.0);
  out_bub_sell_l(showBubbles && !buyDom && rv >= 3.0 ? 1.0 : 0.0);
  out_aplus_buy(buySig && isAplus ? 1.0 : 0.0);
  out_aplus_sell(sellSig && isAplus ? 1.0 : 0.0);
  out_buy_any(buySig ? 1.0 : 0.0);
  out_sell_any(sellSig ? 1.0 : 0.0);
  out_tp1_hit(tp1Ev);
  out_tp2_hit(tp2Ev);
  out_sl_hit(slEv);
  out_bsl_sweep(bslEv);
  out_ssl_sweep(sslEv);
  out_score(sBuy >= sSell ? f64(sBuy) : -f64(sSell));
  out_score_abs(f64(sBuy >= sSell ? sBuy : sSell));
  out_struct_idx(f64(st.trend + 1));
  let vwIdx: f64 = 1.0;
  if (vwapUseful && c > vw) vwIdx = 2.0;
  else if (vwapUseful && c < vw) vwIdx = 0.0;
  out_vwap_idx(vwIdx);
  out_sess_idx(inSession && sessionMode != 0 ? 1.0 : 0.0);
  out_last_idx(f64(lastSigDir + 1));

  // ---- newest bar: stretch live drawings, trade lines, dashboard text
  if (bar.isLast() && !isNaN(width)) {
    const right = t + width * 8.0;
    for (let i = 0; i < ZONES; i += 1) {
      if (showZones && zbLive[i] == 1) bullObBoxes[i].setRightBottom(right, zbBot[i]);
      if (showZones && zsLive[i] == 1) bearObBoxes[i].setRightBottom(right, zsBot[i]);
    }
    for (let i = 0; i < LQ; i += 1) {
      if (showLiq && bslLive[i] == 1) bslLines[i].setXy2(right, bslLvl[i]);
      if (showLiq && sslLive[i] == 1) sslLines[i].setXy2(right, sslLvl[i]);
    }
    if (showLevels && !isNaN(entry)) {
      placeLevel(entryLine, entryTag, tradeStart, right, entry, C_ENTRY, "ENTRY", false);
      placeLevel(slLine, slTag, tradeStart, right, stop, C_SL, "SL", false);
      placeLevel(tp1Line, tp1Tag, tradeStart, right, tp1, C_TP, hit1 ? "TP1 hit" : "TP1", hit1);
      placeLevel(tp2Line, tp2Tag, tradeStart, right, tp2, C_TP, hit2 ? "TP2 hit" : "TP2", hit2);
      placeLevel(tp3Line, tp3Tag, tradeStart, right, tp3, C_TP, hit3 ? "TP3 hit" : "TP3", hit3);
    }

    sb_clear();
    if (trendIdx == 2.0) sb_text("BULL");
    else if (trendIdx == 0.0) sb_text("BEAR");
    else sb_text("MIXED");
    str_trend_txt_sb();

    sb_clear();
    if (st.trend > 0) sb_text("BULL");
    else if (st.trend < 0) sb_text("BEAR");
    else sb_text("WAIT");
    str_struct_txt_sb();

    sb_clear();
    if (!vwapUseful) sb_text("n/a");
    else if (c > vw) sb_text("ABOVE");
    else sb_text("BELOW");
    str_vwap_txt_sb();

    sb_clear();
    if (sessionMode == 0) sb_text("ANY TIME");
    else if (inSession) sb_text("OPEN");
    else sb_text("CLOSED");
    str_sess_txt_sb();

    sb_clear();
    if (lastSigDir == 0) sb_text("none yet");
    else {
      sb_text(lastSigDir > 0 ? "BUY " : "SELL ");
      sb_text(lastSigAplus ? "A+ (" : "A (");
      sb_int(idx - lastSigIdx);
      sb_text(" bars)");
    }
    str_last_txt_sb();

    sb_clear();
    if (!tradeOpen) sb_text("flat");
    else {
      sb_text(tradeDir > 0 ? "LONG " : "SHORT ");
      sb_price(entry, 0.0);
      if (hit2) sb_text(" TP2 hit");
      else if (hit1) sb_text(" TP1 hit");
    }
    str_trade_txt_sb();
  }

  prevEmaS = es;
  prevRsi = rsiV;
  prevClose = c;
  prevEmaF = ef;
}
