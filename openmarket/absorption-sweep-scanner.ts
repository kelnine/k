//@lang=wrun-ts
// =====================================================================================
//  Absorption & Sweep Scanner  (personal build for the OpenMarket wrun editor)
//
//  Reads buying and selling pressure from volume behaviour, candle structure and
//  rejection wicks:
//    - Buyer absorption: heavy volume, a long lower wick and a close in the upper half
//      (sellers hit the bid and price would not go lower).
//    - Seller absorption: the mirror (buyers lifted the offer and price would not rise).
//    - Liquidity sweeps: a wick through the high / low of the last N bars that closes
//      back inside.
//  Each absorption bar gets a 0-100 score; a BUY / SELL signal needs the score, the
//  optional sweep and trend filters and a cooldown. The latest signal draws entry,
//  stop and three targets, the latest buyer / seller absorption zone is boxed, and a
//  dashboard shows pressure, trend, the last event and simple hit-rate stats.
//
//  Volume split is estimated from the candle on every market. Turn on "Real taker
//  volume" on crypto markets to score real aggressive buy/sell volume instead.
// =====================================================================================

// ------------------------------------------------------------------ settings
page("Absorption");
param.int("vol_len", 20, { min: 5, max: 200, label: "Volume average length" });
param.number("vol_mult", 1.5, { min: 1, max: 5, step: 0.1, label: "Heavy volume (x average)" });
param.number("wick_min", 0.45, { min: 0.1, max: 0.9, step: 0.05, label: "Rejection wick (share of the bar's range)" });
param.int("min_score", 60, { min: 30, max: 100, label: "Minimum absorption score (0-100)" });
param.bool("use_taker", false, { label: "Real taker buy/sell volume (crypto only)", description: "Turn ON only on crypto markets. Other markets do not serve taker volume." });

page("Signals");
param.int("sweep_len", 20, { min: 3, max: 200, label: "Sweep lookback (bars)" });
param.bool("need_sweep", false, { label: "Only signal after a liquidity sweep" });
param.int("sweep_window", 5, { min: 0, max: 30, label: "Sweep must be within (bars)" });
param.choice("trend_mode", ["Off", "With the EMA trend", "Against the EMA trend"], "Off", { label: "Trend filter" });
param.int("ema_len", 50, { min: 5, max: 400, label: "EMA length" });
param.int("cooldown", 5, { min: 0, max: 100, label: "Bars between signals" });
param.bool("show_ema", true, { label: "Show the EMA" });
param.bool("show_dots", true, { label: "Dot every absorption bar (signal or not)" });

page("Trade levels");
param.bool("show_levels", true, { label: "Entry / SL / TP lines for the latest signal" });
param.number("sl_atr", 0.25, { min: 0, max: 3, step: 0.05, label: "Stop buffer beyond the wick (x ATR 14)" });
param.number("tp1_r", 1.0, { min: 0.25, max: 10, step: 0.25, label: "TP1 (R multiple)" });
param.number("tp2_r", 2.0, { min: 0.25, max: 10, step: 0.25, label: "TP2 (R multiple)" });
param.number("tp3_r", 3.0, { min: 0.25, max: 20, step: 0.25, label: "TP3 (R multiple)" });
param.int("press_len", 20, { min: 5, max: 200, label: "Pressure window (bars)" });

// ------------------------------------------------------------------ inputs
input("close", ohlcv.close);
input("buy_vol", trades.volume, { side: "BUY", missing: "zero", when: "use_taker", description: "Aggressive buy volume" });
input("sell_vol", trades.volume, { side: "SELL", missing: "zero", when: "use_taker", description: "Aggressive sell volume" });

// ------------------------------------------------------------------ outputs
output("ema", line, overlay, { color: "#f59e0b", width: 1, label: "EMA" });
output("y_below", none, overlay, { description: "Sweep mark position under the bar" });
output("y_above", none, overlay, { description: "Sweep mark position over the bar" });
output("y_below2", none, overlay, { description: "Absorption dot position under the bar" });
output("y_above2", none, overlay, { description: "Absorption dot position over the bar" });
const gSweepBull = output("sweep_bull", none, overlay, { description: "1 on a bullish sweep (wick under the recent low, close back above)" });
const gSweepBear = output("sweep_bear", none, overlay, { description: "1 on a bearish sweep (wick over the recent high, close back below)" });
const gAbsBull = output("abs_bull", none, overlay, { description: "1 on a buyer-absorption bar" });
const gAbsBear = output("abs_bear", none, overlay, { description: "1 on a seller-absorption bar" });
const gBuy = output("buy_signal", none, overlay, { description: "1 on a BUY signal" });
const gSell = output("sell_signal", none, overlay, { description: "1 on a SELL signal" });
const gTp1 = output("tp1_hit", none, overlay, { description: "1 when the open trade reaches TP1" });
const gSl = output("sl_hit", none, overlay, { description: "1 when the open trade is stopped" });
output("dot_bull", none, overlay, { description: "Absorption dot gate (bull)" });
output("dot_bear", none, overlay, { description: "Absorption dot gate (bear)" });
output("score", none, overlay, { description: "Absorption score of this bar, 0-100 (positive bull, negative bear)" });
output("buy_share", none, overlay, { description: "Buy volume share over the pressure window, percent" });
output("press_idx", none, overlay, { description: "Dashboard color: 0 bearish, 1 neutral, 2 bullish" });
output("trend_idx", none, overlay, { description: "Dashboard color: 0 bearish, 1 flat, 2 bullish" });
output("event_idx", none, overlay, { description: "Dashboard color of the last event" });

render.shape("sweep_bull_mark", { output: "y_below", shape: "triangle_up", where: "sweep_bull", color: "#22d3ee", width: 8 });
render.shape("sweep_bear_mark", { output: "y_above", shape: "triangle_down", where: "sweep_bear", color: "#f59e0b", width: 8 });
render.shape("abs_bull_dot", { output: "y_below2", shape: "circle", where: "dot_bull", color: "#22c55e", width: 5 });
render.shape("abs_bear_dot", { output: "y_above2", shape: "circle", where: "dot_bear", color: "#ef4444", width: 5 });

// ------------------------------------------------------------------ text slots + dashboard
string("tag", { max_bytes: 48 });
string("press_txt", { max_bytes: 16 });
string("trend_txt", { max_bytes: 16 });
string("event_txt", { max_bytes: 32 });
string("stats1", { max_bytes: 32 });
string("stats2", { max_bytes: 32 });
string("stats3", { max_bytes: 40 });

render.hud("abs_dash", {
  position: "top_right",
  title: "Absorption Scanner",
  columns: 1,
  tiles: [
    tile.meter("Buy share", "buy_share", { min: 0, max: 100, marks: [50], draw: "split" }),
    tile.pill("Pressure", "press_txt", { color_by: "press_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("EMA trend", "trend_txt", { color_by: "trend_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("Last event", "event_txt", { color_by: "event_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.rows("Signal stats", [["Signals", "stats1"], ["TP1 before SL", "stats2"], ["Open trade", "stats3"]]),
  ],
});

// ------------------------------------------------------------------ alerts
alert("buy_signal_alert", { when: gBuy, message: "{{symbol}}: BUY (buyer absorption) at {{close}}", description: "BUY signal" });
alert("sell_signal_alert", { when: gSell, message: "{{symbol}}: SELL (seller absorption) at {{close}}", description: "SELL signal" });
alert("abs_bull_alert", { when: gAbsBull, message: "{{symbol}}: buyer absorption bar at {{close}}", description: "Buyer absorption (any score above the minimum)" });
alert("abs_bear_alert", { when: gAbsBear, message: "{{symbol}}: seller absorption bar at {{close}}", description: "Seller absorption (any score above the minimum)" });
alert("sweep_bull_alert", { when: gSweepBull, message: "{{symbol}}: sell-side sweep at {{close}}", description: "Bullish liquidity sweep" });
alert("sweep_bear_alert", { when: gSweepBear, message: "{{symbol}}: buy-side sweep at {{close}}", description: "Bearish liquidity sweep" });
alert("tp1_hit_alert", { when: gTp1, message: "{{symbol}}: TP1 reached at {{close}}", description: "Open trade reached TP1" });
alert("sl_hit_alert", { when: gSl, message: "{{symbol}}: stop hit at {{close}}", description: "Open trade stopped out" });

// ------------------------------------------------------------------ drawing handles
handles.line({ width: 1 });
handles.box({ opacity: 0.15, border_width: 1 });
handles.label({ size: 10 });

const C_BULL: i32 = rgba(8, 153, 129, 255);
const C_BEAR: i32 = rgba(242, 54, 69, 255);
const C_ENTRY: i32 = rgba(59, 130, 246, 255);
const C_TP: i32 = rgba(34, 197, 94, 255);
const C_SL: i32 = rgba(239, 68, 68, 255);
const C_MUTED: i32 = rgba(148, 163, 184, 255);
const C_TEXT: i32 = rgba(226, 232, 240, 255);
const C_WHITE: i32 = rgba(255, 255, 255, 255);
const C_ZONE_BULL: i32 = rgba(45, 212, 191, 255);
const C_ZONE_BEAR: i32 = rgba(251, 113, 133, 255);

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
const buyerZone = draw.box(70);
const sellerZone = draw.box(71);

// ------------------------------------------------------------------ state
let volLen: i32 = 20;
let volMult: f64 = 1.5;
let wickMin: f64 = 0.45;
let minScore: f64 = 60.0;
let useTaker = false;
let sweepWindow: i32 = 5;
let needSweep = false;
let trendMode: i32 = 0;
let cooldown: i32 = 5;
let showEma = true;
let showDots = true;
let showLevels = true;
let slAtr: f64 = 0.25;
let tp1R: f64 = 1.0;
let tp2R: f64 = 2.0;
let tp3R: f64 = 3.0;

let volSma = new Sma(20);
let atr = new Atr(14);
let ema = new Ema(50);
let hiWin = new Highest(20);
let loWin = new Lowest(20);
let buySum = new Sum(20);
let sellSum = new Sum(20);

let t: f64 = NaN;
let prevT: f64 = NaN;
let width: f64 = NaN;
let idx: i32 = -1;
let prevEma: f64 = NaN;
let priorHi: f64 = NaN;
let priorLo: f64 = NaN;
let lastBullSweep: i32 = -100000;
let lastBearSweep: i32 = -100000;
let lastSignal: i32 = -100000;
let lastEvent: i32 = 0; // 1 buyer abs, -1 seller abs, 2 bull sweep, -2 bear sweep
let lastEventIdx: i32 = -1;

// the latest trade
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
let signals: i32 = 0;
let tp1First: i32 = 0;
let slFirst: i32 = 0;
let tp3Count: i32 = 0;
let resolved = false; // TP1-vs-SL race decided for the open trade

// zones
let buyerZoneLive = false;
let buyerTop: f64 = NaN;
let buyerBot: f64 = NaN;
let sellerZoneLive = false;
let sellerTop: f64 = NaN;
let sellerBot: f64 = NaN;

function onStart(): void {
  volLen = i32(p_vol_len());
  volMult = p_vol_mult();
  wickMin = p_wick_min();
  minScore = p_min_score();
  useTaker = pb_use_taker();
  needSweep = pb_need_sweep();
  sweepWindow = i32(p_sweep_window());
  trendMode = i32(p_trend_mode());
  cooldown = i32(p_cooldown());
  showEma = pb_show_ema();
  showDots = pb_show_dots();
  showLevels = pb_show_levels();
  slAtr = p_sl_atr();
  tp1R = p_tp1_r();
  tp2R = p_tp2_r();
  tp3R = p_tp3_r();
  volSma = new Sma(volLen);
  ema = new Ema(i32(p_ema_len()));
  const sweepLen = i32(p_sweep_len());
  hiWin = new Highest(sweepLen);
  loWin = new Lowest(sweepLen);
  const pressLen = i32(p_press_len());
  buySum = new Sum(pressLen);
  sellSum = new Sum(pressLen);
}

function clamp01(x: f64): f64 {
  if (isNaN(x)) return 0.0;
  return Math.max(0.0, Math.min(1.0, x));
}

// Score 0-100 for one side. bull = buyer absorption (lower wick), else seller absorption.
function absorptionScore(bull: bool, o: f64, h: f64, l: f64, c: f64, relVol: f64, buy: f64, sell: f64, swept: bool, recentSweep: bool): f64 {
  const rng = h - l;
  if (!(rng > 0.0)) return 0.0;
  const wick = bull ? Math.min(o, c) - l : h - Math.max(o, c);
  const wickShare = wick / rng;
  const closeLoc = bull ? (c - l) / rng : (h - c) / rng; // 1 = closed at the far end from the wick
  // gates: heavy volume, a real rejection wick, a close in the half away from the wick
  if (relVol < volMult || wickShare < wickMin || closeLoc < 0.5) return 0.0;
  let score = 25.0 * clamp01(relVol / (2.0 * volMult));
  score += 25.0 * clamp01(wickShare / 0.75);
  score += 15.0 * clamp01((closeLoc - 0.5) * 2.0);
  if (useTaker) {
    const tot = buy + sell;
    const dPct = tot > 0.0 ? (buy - sell) / tot : 0.0;
    // buyer absorption is strongest when sellers were the aggressors (negative delta) and price still held
    const against = bull ? -dPct : dPct;
    if (against > 0.0) score += 20.0;
    else if (against > -0.1) score += 10.0;
  } else {
    score += 10.0;
  }
  if (swept) score += 15.0;
  else if (recentSweep) score += 8.0;
  return Math.min(100.0, score);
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

  // ---- buy / sell split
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
  const effVol = useTaker ? buy + sell : v;

  // ---- rolling values (every bar)
  const vAvg = volSma.update(effVol);
  const atrV = atr.update(h, l, c);
  const emaV = ema.update(c);
  const bSum = buySum.update(buy);
  const sSum = sellSum.update(sell);
  const hiPrior = priorHi; // highest high of the previous N bars (this bar excluded)
  const loPrior = priorLo;
  priorHi = hiWin.update(h);
  priorLo = loWin.update(l);

  let trendDir: i32 = 0;
  if (!isNaN(emaV) && !isNaN(prevEma)) {
    if (c > emaV && emaV >= prevEma) trendDir = 1;
    else if (c < emaV && emaV <= prevEma) trendDir = -1;
  }
  prevEma = emaV;

  // ---- liquidity sweeps
  const sweepBull = !isNaN(loPrior) && l < loPrior && c > loPrior;
  const sweepBear = !isNaN(hiPrior) && h > hiPrior && c < hiPrior;
  if (sweepBull) {
    lastBullSweep = idx;
    lastEvent = 2;
    lastEventIdx = idx;
  }
  if (sweepBear) {
    lastBearSweep = idx;
    lastEvent = -2;
    lastEventIdx = idx;
  }

  // ---- absorption scores
  const relVol = vAvg > 0.0 ? effVol / vAvg : 0.0;
  const recentBull = idx - lastBullSweep <= sweepWindow;
  const recentBear = idx - lastBearSweep <= sweepWindow;
  let bullScore = absorptionScore(true, o, h, l, c, relVol, buy, sell, sweepBull, recentBull);
  let bearScore = absorptionScore(false, o, h, l, c, relVol, buy, sell, sweepBear, recentBear);
  if (bullScore > 0.0 && bearScore > 0.0) {
    if (bullScore >= bearScore) bearScore = 0.0;
    else bullScore = 0.0;
  }
  const absBull = bullScore >= minScore;
  const absBear = bearScore >= minScore;
  if (absBull) {
    lastEvent = 1;
    lastEventIdx = idx;
  }
  if (absBear) {
    lastEvent = -1;
    lastEventIdx = idx;
  }

  // ---- signals: absorption + filters + cooldown
  let buySig = false;
  let sellSig = false;
  const cooled = idx - lastSignal > cooldown;
  if (absBull && cooled && !isNaN(atrV)) {
    let ok = true;
    if (needSweep && !recentBull) ok = false;
    if (trendMode == 1 && trendDir != 1) ok = false;
    if (trendMode == 2 && trendDir != -1) ok = false;
    buySig = ok;
  }
  if (!buySig && absBear && cooled && !isNaN(atrV)) {
    let ok = true;
    if (needSweep && !recentBear) ok = false;
    if (trendMode == 1 && trendDir != -1) ok = false;
    if (trendMode == 2 && trendDir != 1) ok = false;
    sellSig = ok;
  }

  // ---- manage the open trade before a new one replaces it
  let tp1Ev: f64 = 0.0;
  let slEv: f64 = 0.0;
  if (tradeOpen && t > tradeStart) {
    const isLong = tradeDir > 0;
    const slHit = isLong ? l <= stop : h >= stop;
    const t1 = isLong ? h >= tp1 : l <= tp1;
    const t2 = isLong ? h >= tp2 : l <= tp2;
    const t3 = isLong ? h >= tp3 : l <= tp3;
    if (slHit) {
      // a bar that touches both the stop and TP1 is counted as a loss (conservative)
      if (!resolved) {
        slFirst += 1;
        resolved = true;
      }
      slEv = 1.0;
      tradeOpen = false;
    } else {
      if (t1 && !hit1) {
        hit1 = true;
        tp1Ev = 1.0;
        if (!resolved) {
          tp1First += 1;
          resolved = true;
        }
      }
      if (t2) hit2 = true;
      if (t3 && !hit3) {
        hit3 = true;
        tp3Count += 1;
        tradeOpen = false;
      }
    }
  }

  if ((buySig || sellSig) && !isNaN(width)) {
    lastSignal = idx;
    signals += 1;
    const isLong = buySig;
    const e = c;
    const s = isLong ? l - slAtr * atrV : h + slAtr * atrV;
    const risk = Math.abs(e - s);
    if (risk > 0.0) {
      tradeOpen = true;
      tradeDir = isLong ? 1 : -1;
      tradeStart = t;
      entry = e;
      stop = s;
      tp1 = isLong ? e + tp1R * risk : e - tp1R * risk;
      tp2 = isLong ? e + tp2R * risk : e - tp2R * risk;
      tp3 = isLong ? e + tp3R * risk : e - tp3R * risk;
      hit1 = false;
      hit2 = false;
      hit3 = false;
      resolved = false;
    }
    sb_clear();
    sb_text(isLong ? "BUY " : "SELL ");
    sb_int(i32(Math.round(isLong ? bullScore : bearScore)));
    const tg = sigTags.next();
    if (isLong) tg.set(t, l).text(str_tag_sb).style(LabelStyle.PointerUp).fill(C_BULL).color(C_WHITE).size(10);
    else tg.set(t, h).text(str_tag_sb).style(LabelStyle.PointerDown).fill(C_BEAR).color(C_WHITE).size(10);
  }

  // ---- absorption zones: the latest buyer and seller zone, live until closed through
  if (!isNaN(width)) {
    if (buyerZoneLive && c < buyerBot) {
      buyerZoneLive = false;
      buyerZone.delete();
    }
    if (sellerZoneLive && c > sellerTop) {
      sellerZoneLive = false;
      sellerZone.delete();
    }
    if (absBull) {
      buyerTop = Math.min(o, c);
      buyerBot = l;
      buyerZoneLive = true;
      sb_clear();
      sb_text("BUYER ABSORPTION");
      buyerZone.set(t, buyerTop, t + width, buyerBot).color(C_ZONE_BULL).fill(C_ZONE_BULL).opacity(0.18).border(1.0);
      buyerZone.text(str_tag_sb).textColor(C_TEXT).fontSize(8).align(ALIGN_LEFT).valign(VALIGN_MIDDLE);
    }
    if (absBear) {
      sellerTop = h;
      sellerBot = Math.max(o, c);
      sellerZoneLive = true;
      sb_clear();
      sb_text("SELLER ABSORPTION");
      sellerZone.set(t, sellerTop, t + width, sellerBot).color(C_ZONE_BEAR).fill(C_ZONE_BEAR).opacity(0.18).border(1.0);
      sellerZone.text(str_tag_sb).textColor(C_TEXT).fontSize(8).align(ALIGN_LEFT).valign(VALIGN_MIDDLE);
    }
  }

  // ---- outputs
  const pad = isNaN(atrV) ? (h - l) * 0.5 : atrV * 0.3;
  out_ema(showEma ? emaV : NaN);
  out_y_below(l - pad);
  out_y_above(h + pad);
  out_y_below2(l - pad * 2.5);
  out_y_above2(h + pad * 2.5);
  out_sweep_bull(sweepBull ? 1.0 : 0.0);
  out_sweep_bear(sweepBear ? 1.0 : 0.0);
  out_abs_bull(absBull ? 1.0 : 0.0);
  out_abs_bear(absBear ? 1.0 : 0.0);
  out_buy_signal(buySig ? 1.0 : 0.0);
  out_sell_signal(sellSig ? 1.0 : 0.0);
  out_tp1_hit(tp1Ev);
  out_sl_hit(slEv);
  out_dot_bull(showDots && absBull && !buySig ? 1.0 : 0.0);
  out_dot_bear(showDots && absBear && !sellSig ? 1.0 : 0.0);
  out_score(bullScore >= bearScore ? bullScore : -bearScore);
  const tot = bSum + sSum;
  const share = tot > 0.0 ? bSum / tot * 100.0 : NaN;
  out_buy_share(share);
  let pressIdx: f64 = 1.0;
  if (!isNaN(share) && share >= 55.0) pressIdx = 2.0;
  else if (!isNaN(share) && share <= 45.0) pressIdx = 0.0;
  out_press_idx(pressIdx);
  out_trend_idx(f64(trendDir + 1));
  let evIdx: f64 = 1.0;
  if (lastEvent == 1 || lastEvent == 2) evIdx = 2.0;
  else if (lastEvent == -1 || lastEvent == -2) evIdx = 0.0;
  out_event_idx(evIdx);

  // ---- newest bar: trade lines, zone extension, dashboard text
  if (bar.isLast() && !isNaN(width)) {
    const right = t + width * 8.0;
    if (buyerZoneLive) buyerZone.setRightBottom(right, buyerBot);
    if (sellerZoneLive) sellerZone.setRightBottom(right, sellerBot);

    if (showLevels && !isNaN(entry)) {
      placeLevel(entryLine, entryTag, tradeStart, right, entry, C_ENTRY, "ENTRY", false);
      placeLevel(slLine, slTag, tradeStart, right, stop, C_SL, "SL", false);
      placeLevel(tp1Line, tp1Tag, tradeStart, right, tp1, C_TP, hit1 ? "TP1 hit" : "TP1", hit1);
      placeLevel(tp2Line, tp2Tag, tradeStart, right, tp2, C_TP, hit2 ? "TP2 hit" : "TP2", hit2);
      placeLevel(tp3Line, tp3Tag, tradeStart, right, tp3, C_TP, hit3 ? "TP3 hit" : "TP3", hit3);
    }

    sb_clear();
    if (pressIdx == 2.0) sb_text("BULLISH");
    else if (pressIdx == 0.0) sb_text("BEARISH");
    else sb_text("NEUTRAL");
    str_press_txt_sb();

    sb_clear();
    if (trendDir > 0) sb_text("BULLISH");
    else if (trendDir < 0) sb_text("BEARISH");
    else sb_text("FLAT");
    str_trend_txt_sb();

    sb_clear();
    if (lastEvent == 1) sb_text("BUYER ABSORPTION");
    else if (lastEvent == -1) sb_text("SELLER ABSORPTION");
    else if (lastEvent == 2) sb_text("BULL SWEEP");
    else if (lastEvent == -2) sb_text("BEAR SWEEP");
    else sb_text("NONE YET");
    if (lastEvent != 0) {
      sb_text(" (");
      sb_int(idx - lastEventIdx);
      sb_text(")");
    }
    str_event_txt_sb();

    sb_clear();
    sb_int(signals);
    str_stats1_sb();

    sb_clear();
    const decided = tp1First + slFirst;
    if (decided == 0) sb_text("no results yet");
    else {
      sb_int(i32(Math.round(f64(tp1First) / f64(decided) * 100.0)));
      sb_text("% of ");
      sb_int(decided);
      sb_text(", TP3 x");
      sb_int(tp3Count);
    }
    str_stats2_sb();

    sb_clear();
    if (!tradeOpen) sb_text("flat");
    else {
      sb_text(tradeDir > 0 ? "LONG from " : "SHORT from ");
      sb_price(entry, 0.0);
    }
    str_stats3_sb();
  }
}
