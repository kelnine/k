//@lang=wrun-ts
// =====================================================================================
//  Adaptive Range Filter + ATR  (personal build for the OpenMarket wrun editor)
//
//  A range filter whose step size comes from ATR (optionally blended with the
//  smoothed average bar-to-bar range and scaled up or down with the volatility
//  regime). The filter only moves when price travels more than the range, so it
//  ignores noise. Around it:
//    - a 4-layer gradient trail band on the trailing side (the outer edge is the stop),
//    - an EMA overlay,
//    - anti-chop gates: ADX floor, Choppiness ceiling, cooldown, EMA alignment,
//      higher-timeframe EMA bias and a minimum ATR %,
//    - LONG / SHORT signals with stop, TP1 and TP2 for the latest one,
//    - a dashboard of every gate, and alerts.
//  Presets are starting points for NQ, gold and crypto; tune them on your own charts.
// =====================================================================================

// ------------------------------------------------------------------ settings
page("Filter");
param.choice("src_kind", ["Close", "HL2", "HLC3", "OHLC4"], "Close", { label: "Source" });
param.choice("basis", ["ATR", "Smoothed average range", "Blend of both"], "ATR", { label: "Range basis" });
param.int("atr_len", 14, { min: 2, max: 200, label: "ATR length" });
param.int("smooth_len", 27, { min: 2, max: 300, label: "Average-range length" });
param.number("mult", 2.0, { min: 0.1, max: 10, step: 0.1, label: "Range multiplier" });
param.bool("adapt", true, { label: "Scale the range with the volatility regime" });
param.bool("color_candles", true, { label: "Color candles by filter direction" });

page("Gates");
param.number("adx_min", 20, { min: 0, max: 60, step: 1, label: "ADX at least (0 = off)" });
param.number("chop_max", 55, { min: 30, max: 100, step: 1, label: "Choppiness at most (100 = off)" });
param.int("cooldown", 10, { min: 0, max: 200, label: "Cooldown between signals (bars)" });
param.int("late_bars", 6, { min: 0, max: 100, label: "Signal at most this many bars after the flip" });
param.bool("ema_gate", true, { label: "Trade only on the EMA's side (long above, short below)" });
param.int("ema_len", 200, { min: 5, max: 500, label: "EMA length" });
param.choice("htf", ["Off", "15m", "1H", "4H", "1D"], "1H", { label: "Higher-timeframe EMA bias" });
param.int("htf_ema", 50, { min: 2, max: 400, label: "Higher-timeframe EMA length" });
param.number("min_atr_pct", 0, { min: 0, max: 5, step: 0.01, label: "Minimum ATR (% of price, 0 = off)" });

page("Trade levels");
param.bool("show_levels", true, { label: "Stop / TP lines for the latest signal" });
param.number("tp1_r", 1.0, { min: 0.25, max: 10, step: 0.25, label: "TP1 (R multiple)" });
param.number("tp2_r", 2.0, { min: 0.25, max: 20, step: 0.25, label: "TP2 (R multiple)" });
param.bool("show_pivots", true, { label: "Latest pivot high / low" });
param.int("pivot_len", 5, { min: 2, max: 30, label: "Pivot length" });

presets({
  "NQ 1m": { mult: 2.5, atr_len: 14, adx_min: 22, chop_max: 52, cooldown: 12, htf: "15m" },
  "NQ 5m": { mult: 2.0, atr_len: 14, adx_min: 20, chop_max: 55, cooldown: 8, htf: "1H" },
  "Gold 5m": { mult: 2.2, atr_len: 21, adx_min: 20, chop_max: 55, cooldown: 8, htf: "1H" },
  "Crypto 15m": { mult: 1.8, atr_len: 14, adx_min: 18, chop_max: 58, cooldown: 6, htf: "4H" },
});

// ------------------------------------------------------------------ inputs
input("close", ohlcv.close);
input("trade_date", time.trade_date, { description: "Exchange trade date, for a 1D bias" });

// ------------------------------------------------------------------ outputs
output("filter", line, overlay, { color_by: "dir_idx", colors: ["#f23645", "#089981"], width: 3, label: "Range filter" });
output("band1", line, overlay, { color_by: "dir_idx", colors: ["#f2364540", "#08998140"], width: 1, legend: false });
output("band2", line, overlay, { color_by: "dir_idx", colors: ["#f2364530", "#08998130"], width: 1, legend: false });
output("band3", line, overlay, { color_by: "dir_idx", colors: ["#f2364520", "#08998120"], width: 1, legend: false });
output("band4", line, overlay, { color_by: "dir_idx", colors: ["#f2364560", "#08998160"], width: 1, line_style: "dotted", label: "Trail stop" });
output("ema", line, overlay, { color: "#94a3b8", width: 1, line_style: "dashed", label: "EMA" });
output("dir_idx", none, overlay, { description: "0 down, 1 up: the filter's direction" });
fill("filter", "band1", { color_by: "dir_idx", colors: ["#f23645", "#089981"], opacity: 0.30 });
fill("band1", "band2", { color_by: "dir_idx", colors: ["#f23645", "#089981"], opacity: 0.20 });
fill("band2", "band3", { color_by: "dir_idx", colors: ["#f23645", "#089981"], opacity: 0.12 });
fill("band3", "band4", { color_by: "dir_idx", colors: ["#f23645", "#089981"], opacity: 0.06 });

const gLong = output("long_signal", none, overlay, { description: "1 on a LONG signal" });
const gShort = output("short_signal", none, overlay, { description: "1 on a SHORT signal" });
const gFlipUp = output("flip_up", none, overlay, { description: "1 when the filter turns up (no gates)" });
const gFlipDown = output("flip_down", none, overlay, { description: "1 when the filter turns down (no gates)" });
const gTp1 = output("tp1_hit", none, overlay, { description: "1 when the open trade reaches TP1" });
const gStop = output("stop_hit", none, overlay, { description: "1 when the open trade is stopped" });
output("adx", none, overlay, { description: "ADX" });
output("chop", none, overlay, { description: "Choppiness index" });
output("gates_ok", none, overlay, { description: "Gates passing for the current direction, 0-6" });
output("sig_idx", none, overlay, { description: "Dashboard color: 0 short, 1 wait, 2 long" });
output("htf_idx", none, overlay, { description: "Dashboard color of the higher-timeframe bias" });
output("bc_on", none, overlay, { description: "1 where candles are tinted" });
render.barcolor("dir_candles", { where: "bc_on", color_by: "dir_idx", colors: ["#f23645", "#089981"] });

// ------------------------------------------------------------------ text slots + dashboard
string("tag", { max_bytes: 40 });
string("sig_txt", { max_bytes: 16 });
string("htf_txt", { max_bytes: 16 });
string("adx_txt", { max_bytes: 24 });
string("chop_txt", { max_bytes: 24 });
string("ema_txt", { max_bytes: 24 });
string("cool_txt", { max_bytes: 24 });
string("vol_txt", { max_bytes: 24 });
string("trade_txt", { max_bytes: 40 });

render.hud("rf_dash", {
  position: "top_right",
  title: "Range Filter Gates",
  columns: 2,
  tiles: [
    tile.pill("Signal", "sig_txt", { color_by: "sig_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.pill("HTF bias", "htf_txt", { color_by: "htf_idx", colors: ["#f23645", "#94a3b8", "#089981"] }),
    tile.rows("Gates", [["ADX", "adx_txt"], ["Chop", "chop_txt"], ["EMA", "ema_txt"], ["Cooldown", "cool_txt"], ["ATR", "vol_txt"], ["Trade", "trade_txt"]]),
    tile.meter("Gates passing", "gates_ok", { min: 0, max: 6, marks: [3, 5], draw: "segments" }),
  ],
});

// ------------------------------------------------------------------ alerts
alert("long_signal_alert", { when: gLong, message: "{{symbol}}: LONG (range filter) at {{close}}", description: "LONG signal (all gates)" });
alert("short_signal_alert", { when: gShort, message: "{{symbol}}: SHORT (range filter) at {{close}}", description: "SHORT signal (all gates)" });
alert("flip_up_alert", { when: gFlipUp, message: "{{symbol}}: range filter turned up at {{close}}", description: "Filter turned up (no gates)" });
alert("flip_down_alert", { when: gFlipDown, message: "{{symbol}}: range filter turned down at {{close}}", description: "Filter turned down (no gates)" });
alert("tp1_hit_alert", { when: gTp1, message: "{{symbol}}: TP1 reached at {{close}}", description: "Open trade reached TP1" });
alert("stop_hit_alert", { when: gStop, message: "{{symbol}}: stop hit at {{close}}", description: "Open trade stopped out" });

// ------------------------------------------------------------------ handles
handles.line({ width: 1 });
handles.label({ size: 10 });

const C_BULL: i32 = rgba(8, 153, 129, 255);
const C_BEAR: i32 = rgba(242, 54, 69, 255);
const C_TP: i32 = rgba(34, 197, 94, 255);
const C_SL: i32 = rgba(239, 68, 68, 255);
const C_ENTRY: i32 = rgba(59, 130, 246, 255);
const C_PIVOT: i32 = rgba(167, 139, 250, 255);
const C_WHITE: i32 = rgba(255, 255, 255, 255);

const sigTags = new HandlePool<LabelHandle>(0, 60);
const entryLine = draw.line(60);
const slLine = draw.line(61);
const tp1Line = draw.line(62);
const tp2Line = draw.line(63);
const entryTag = draw.label(64);
const slTag = draw.label(65);
const tp1Tag = draw.label(66);
const tp2Tag = draw.label(67);
const phLine = draw.line(68);
const plLine = draw.line(69);
const phTag = draw.label(70);
const plTag = draw.label(71);

// ------------------------------------------------------------------ state
let srcKind: i32 = 0;
let basis: i32 = 0;
let mult: f64 = 2.0;
let adapt = true;
let colorCandles = true;
let adxMin: f64 = 20.0;
let chopMax: f64 = 55.0;
let cooldown: i32 = 10;
let lateBars: i32 = 6;
let emaGate = true;
let htfChoice: i32 = 2;
let minAtrPct: f64 = 0.0;
let showLevels = true;
let tp1R: f64 = 1.0;
let tp2R: f64 = 2.0;
let showPivots = true;
let pivotLen: i32 = 5;

let atr = new Atr(14);
let atrAvg = new Sma(100);
let rngFast = new Ema(27);
let rngSlow = new Ema(53);
let ema = new Ema(200);
let adx = new Adx(14);
let chop = new Choppiness(14);
let htfRes = new Resampler(tf.HOUR, true);
let htfEma = new Smoothed("ema", 50);
let ph = new PivotHigh(5, 5);
let pl = new PivotLow(5, 5);

let idx: i32 = -1;
let t: f64 = NaN;
let prevT: f64 = NaN;
let width: f64 = NaN;
let prevSrc: f64 = NaN;
let filt: f64 = NaN;
let dir: i32 = 0;
let flipIdx: i32 = -100000;
let lastSig: i32 = 0;
let lastSigIdx: i32 = -100000;
let htfBias: i32 = 0;

let tradeOpen = false;
let tradeDir: i32 = 0;
let tradeStart: f64 = NaN;
let entry: f64 = NaN;
let stop: f64 = NaN;
let tp1: f64 = NaN;
let tp2: f64 = NaN;
let hit1 = false;
let hit2 = false;

let pivHi: f64 = NaN;
let pivHiT: f64 = NaN;
let pivLo: f64 = NaN;
let pivLoT: f64 = NaN;
const RING: i32 = 64;
const times = new StaticArray<f64>(RING);

function htfOption(choice: i32): i32 {
  if (choice == 1) return tf.FIFTEEN_MINUTES;
  if (choice == 2) return tf.HOUR;
  if (choice == 3) return tf.FOUR_HOURS;
  return tf.DAY;
}

function onStart(): void {
  srcKind = i32(p_src_kind());
  basis = i32(p_basis());
  mult = p_mult();
  adapt = pb_adapt();
  colorCandles = pb_color_candles();
  adxMin = p_adx_min();
  chopMax = p_chop_max();
  cooldown = i32(p_cooldown());
  lateBars = i32(p_late_bars());
  emaGate = pb_ema_gate();
  htfChoice = i32(p_htf());
  minAtrPct = p_min_atr_pct();
  showLevels = pb_show_levels();
  tp1R = p_tp1_r();
  tp2R = p_tp2_r();
  showPivots = pb_show_pivots();
  pivotLen = i32(p_pivot_len());
  if (pivotLen > RING - 2) pivotLen = RING - 2;

  const atrLen = i32(p_atr_len());
  atr = new Atr(atrLen);
  adx = new Adx(atrLen);
  chop = new Choppiness(atrLen);
  const n = i32(p_smooth_len());
  rngFast = new Ema(n);
  rngSlow = new Ema(n * 2 - 1);
  ema = new Ema(i32(p_ema_len()));
  htfRes = new Resampler(htfOption(htfChoice), true);
  htfEma = new Smoothed("ema", i32(p_htf_ema()));
  ph = new PivotHigh(pivotLen, pivotLen);
  pl = new PivotLow(pivotLen, pivotLen);
}

function sourceValue(o: f64, h: f64, l: f64, c: f64): f64 {
  if (srcKind == 1) return (h + l) * 0.5;
  if (srcKind == 2) return (h + l + c) / 3.0;
  if (srcKind == 3) return (o + h + l + c) * 0.25;
  return c;
}

function placeLevel(ln: LineHandle, tg: LabelHandle, x1: f64, x2: f64, y: f64, col: i32, name: string, dashed: bool): void {
  ln.set(x1, y, x2, y).color(col).width(1.0).style(dashed ? LineStyle.Dashed : LineStyle.Solid);
  sb_clear();
  sb_text(name);
  sb_text(" ");
  sb_price(y, 0.0);
  tg.set(x2, y).text(str_tag_sb).style(LabelStyle.Box).fill(col).color(C_WHITE).size(9).align(ALIGN_LEFT);
}

function passMark(ok: bool): void {
  sb_text(ok ? "  ok" : "  no");
}

function onBar(): void {
  idx += 1;
  prevT = t;
  t = bar.time();
  if (!isNaN(prevT) && t > prevT && (isNaN(width) || t - prevT < width)) width = t - prevT;
  times[idx % RING] = t;
  const o = bar.open();
  const h = bar.high();
  const l = bar.low();
  const c = bar.close();
  const src = sourceValue(o, h, l, c);

  // ---- every class updates on every bar
  const atrV = atr.update(h, l, c);
  const atrMean = atrAvg.update(atrV);
  const change = isNaN(prevSrc) ? NaN : Math.abs(src - prevSrc);
  const avgRng = rngSlow.update(rngFast.update(change));
  prevSrc = src;
  const emaV = ema.update(c);
  const adxV = adx.update(h, l, c);
  const chopV = chop.update(h, l, c);
  htfRes.update(t, in_trade_date(), o, h, l, c, bar.volume());
  if (htfRes.closed()) htfEma.commit(htfRes.last.close);
  const pHi = ph.update(h);
  const pLo = pl.update(l);
  if (!isNaN(pHi)) {
    pivHi = pHi;
    pivHiT = times[(idx - pivotLen + RING) % RING];
  }
  if (!isNaN(pLo)) {
    pivLo = pLo;
    pivLoT = times[(idx - pivotLen + RING) % RING];
  }

  // ---- higher-timeframe bias (confirmed candles only)
  htfBias = 0;
  const htfOn = htfChoice > 0 && !htfRes.refused();
  if (htfOn) {
    const he = htfEma.value();
    const hc = htfRes.last.close;
    if (!isNaN(he) && !isNaN(hc)) htfBias = hc > he ? 1 : -1;
  }

  // ---- adaptive range
  let base: f64 = atrV;
  if (basis == 1) base = avgRng;
  else if (basis == 2) base = (atrV + avgRng) * 0.5;
  let regime: f64 = 1.0;
  if (adapt && !isNaN(atrMean) && atrMean > 0.0 && !isNaN(atrV)) regime = Math.max(0.75, Math.min(1.5, atrV / atrMean));
  const rng = mult * base * regime;
  if (isNaN(rng) || !(rng > 0.0)) return; // warm-up: nothing drawn yet

  // ---- the filter
  const prevFilt = filt;
  if (isNaN(prevFilt)) filt = src;
  else if (src > prevFilt) filt = src - rng < prevFilt ? prevFilt : src - rng;
  else if (src < prevFilt) filt = src + rng > prevFilt ? prevFilt : src + rng;
  let flipUp = false;
  let flipDown = false;
  if (!isNaN(prevFilt)) {
    if (filt > prevFilt && dir != 1) {
      dir = 1;
      flipUp = true;
      flipIdx = idx;
    } else if (filt < prevFilt && dir != -1) {
      dir = -1;
      flipDown = true;
      flipIdx = idx;
    }
  }

  // ---- gates for the current direction
  const adxOk = adxMin <= 0.0 || (!isNaN(adxV) && adxV >= adxMin);
  const chopOk = chopMax >= 100.0 || (!isNaN(chopV) && chopV <= chopMax);
  const coolOk = idx - lastSigIdx > cooldown;
  const emaOk = !emaGate || isNaN(emaV) || (dir > 0 ? c > emaV : c < emaV);
  const htfOk = !htfOn || htfBias == 0 || htfBias == dir;
  const atrPct = c > 0.0 && !isNaN(atrV) ? atrV / c * 100.0 : NaN;
  const volOk = minAtrPct <= 0.0 || (!isNaN(atrPct) && atrPct >= minAtrPct);
  let gates: i32 = 0;
  if (adxOk) gates += 1;
  if (chopOk) gates += 1;
  if (coolOk) gates += 1;
  if (emaOk) gates += 1;
  if (htfOk) gates += 1;
  if (volOk) gates += 1;
  const fresh = idx - flipIdx <= lateBars;

  let longSig = false;
  let shortSig = false;
  if (dir != 0 && gates == 6 && fresh && lastSig != dir) {
    if (dir > 0) longSig = true;
    else shortSig = true;
  }

  // ---- open trade management
  let tp1Ev: f64 = 0.0;
  let stopEv: f64 = 0.0;
  if (tradeOpen && t > tradeStart) {
    const isLong = tradeDir > 0;
    if (isLong ? l <= stop : h >= stop) {
      stopEv = 1.0;
      tradeOpen = false;
    } else {
      if (!hit1 && (isLong ? h >= tp1 : l <= tp1)) {
        hit1 = true;
        tp1Ev = 1.0;
      }
      if (!hit2 && (isLong ? h >= tp2 : l <= tp2)) {
        hit2 = true;
        tradeOpen = false;
      }
    }
  }

  const bandSide: f64 = dir >= 0 ? -1.0 : 1.0; // the band trails behind price
  const outer = filt + bandSide * rng;

  if ((longSig || shortSig) && !isNaN(width)) {
    lastSig = dir;
    lastSigIdx = idx;
    const e = c;
    const s = outer;
    const risk = Math.abs(e - s);
    if (risk > 0.0) {
      tradeOpen = true;
      tradeDir = dir;
      tradeStart = t;
      entry = e;
      stop = s;
      tp1 = longSig ? e + tp1R * risk : e - tp1R * risk;
      tp2 = longSig ? e + tp2R * risk : e - tp2R * risk;
      hit1 = false;
      hit2 = false;
    }
    sb_clear();
    sb_text(longSig ? "LONG" : "SHORT");
    const tg = sigTags.next();
    if (longSig) tg.set(t, l).text(str_tag_sb).style(LabelStyle.PointerUp).fill(C_BULL).color(C_WHITE).size(10);
    else tg.set(t, h).text(str_tag_sb).style(LabelStyle.PointerDown).fill(C_BEAR).color(C_WHITE).size(10);
  }

  // ---- outputs
  out_filter(filt);
  out_band1(filt + bandSide * rng * 0.25);
  out_band2(filt + bandSide * rng * 0.5);
  out_band3(filt + bandSide * rng * 0.75);
  out_band4(outer);
  out_ema(emaV);
  out_dir_idx(dir > 0 ? 1.0 : 0.0);
  out_long_signal(longSig ? 1.0 : 0.0);
  out_short_signal(shortSig ? 1.0 : 0.0);
  out_flip_up(flipUp ? 1.0 : 0.0);
  out_flip_down(flipDown ? 1.0 : 0.0);
  out_tp1_hit(tp1Ev);
  out_stop_hit(stopEv);
  out_adx(adxV);
  out_chop(chopV);
  out_gates_ok(f64(gates));
  let sigIdx: f64 = 1.0;
  if (lastSig > 0 && tradeOpen) sigIdx = 2.0;
  else if (lastSig < 0 && tradeOpen) sigIdx = 0.0;
  out_sig_idx(sigIdx);
  out_htf_idx(f64(htfBias + 1));
  out_bc_on(colorCandles && dir != 0 ? 1.0 : 0.0);

  // ---- newest bar: levels, pivots, dashboard text
  if (bar.isLast() && !isNaN(width)) {
    const right = t + width * 8.0;
    if (showLevels && !isNaN(entry)) {
      placeLevel(entryLine, entryTag, tradeStart, right, entry, C_ENTRY, "ENTRY", false);
      placeLevel(slLine, slTag, tradeStart, right, stop, C_SL, "SL", false);
      placeLevel(tp1Line, tp1Tag, tradeStart, right, tp1, C_TP, hit1 ? "TP1 hit" : "TP1", hit1);
      placeLevel(tp2Line, tp2Tag, tradeStart, right, tp2, C_TP, hit2 ? "TP2 hit" : "TP2", hit2);
    }
    if (showPivots && !isNaN(pivHi)) {
      phLine.set(pivHiT, pivHi, right, pivHi).color(C_PIVOT).width(1.0).style(LineStyle.Dotted);
      sb_clear();
      sb_text("PIVOT H ");
      sb_price(pivHi, 0.0);
      phTag.set(right, pivHi).text(str_tag_sb).style(LabelStyle.Plain).color(C_PIVOT).size(9).align(ALIGN_LEFT);
    }
    if (showPivots && !isNaN(pivLo)) {
      plLine.set(pivLoT, pivLo, right, pivLo).color(C_PIVOT).width(1.0).style(LineStyle.Dotted);
      sb_clear();
      sb_text("PIVOT L ");
      sb_price(pivLo, 0.0);
      plTag.set(right, pivLo).text(str_tag_sb).style(LabelStyle.Plain).color(C_PIVOT).size(9).align(ALIGN_LEFT);
    }

    sb_clear();
    if (sigIdx == 2.0) sb_text("LONG");
    else if (sigIdx == 0.0) sb_text("SHORT");
    else sb_text(dir > 0 ? "WAIT (up)" : "WAIT (down)");
    str_sig_txt_sb();

    sb_clear();
    if (htfChoice == 0) sb_text("off");
    else if (htfRes.refused()) sb_text("n/a here");
    else if (htfBias > 0) sb_text("BULL");
    else if (htfBias < 0) sb_text("BEAR");
    else sb_text("warming up");
    str_htf_txt_sb();

    sb_clear();
    if (isNaN(adxV)) sb_text("warming up");
    else sb_f64(adxV, 1);
    passMark(adxOk);
    str_adx_txt_sb();

    sb_clear();
    if (isNaN(chopV)) sb_text("warming up");
    else sb_f64(chopV, 1);
    passMark(chopOk);
    str_chop_txt_sb();

    sb_clear();
    sb_text(!emaGate ? "off" : (isNaN(emaV) ? "warming up" : (emaOk ? "aligned" : "against")));
    passMark(emaOk);
    str_ema_txt_sb();

    sb_clear();
    if (coolOk) sb_text("ready");
    else {
      sb_int(cooldown - (idx - lastSigIdx) + 1);
      sb_text(" bars left");
    }
    str_cool_txt_sb();

    sb_clear();
    if (isNaN(atrPct)) sb_text("warming up");
    else {
      sb_f64(atrPct, 3);
      sb_text("%");
    }
    passMark(volOk);
    str_vol_txt_sb();

    sb_clear();
    if (!tradeOpen) sb_text("flat");
    else {
      sb_text(tradeDir > 0 ? "LONG " : "SHORT ");
      sb_price(entry, 0.0);
      if (hit1) sb_text(" TP1 hit");
    }
    str_trade_txt_sb();
  }
}
