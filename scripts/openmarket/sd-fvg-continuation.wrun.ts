//@lang=wrun-ts
// ─────────────────────────────────────────────────────────────────────────────
//  Supply/Demand + FVG Continuation (SD-FVG): OpenMarket wrun strategy
//
//  Port of scripts/pine/sd-fvg-continuation.pine.
//  1. A close through the last swing low or high is a BOS (or a CHoCH when the
//     trend flips).
//  2. The candle the move came from (last up-close before a bearish break,
//     last down-close before a bullish one) becomes a supply/demand zone.
//  3. Every 3-candle imbalance becomes a fair value gap (FVG).
//  4. Sell retraces into supply or bearish gaps that reject with a red candle
//     while the trend is bearish (longs are the mirror image).
//  5. The stop goes beyond the zone plus an ATR buffer, the target is an
//     R multiple, the stop moves to breakeven at +1R, then trails behind each
//     new gap the move prints.
//
//  Sizing is fixed contracts (qtyValue). Set the tester's commission to your
//  broker's per-contract fee.
// ─────────────────────────────────────────────────────────────────────────────

strategy({
  initialCapital: 50000,
  qtyType: "fixed",
  qtyValue: 3,
  pyramiding: 1,
  fillModel: "pathHeuristic",
  bracketsOnEntryBar: true,
});

// ── Settings ─────────────────────────────────────────────────────────────────
param.int("swing_len", 5, { min: 1, max: 20, label: "Swing pivot length" });
param.int("ob_lookback", 10, { min: 1, max: 50, label: "Order-block lookback (bars)" });
param.int("zone_max_age", 300, { min: 10, max: 5000, label: "Zone / gap max age (bars)" });
param.number("fvg_min_atr", 0.1, { min: 0, max: 5, step: 0.05, label: "Min FVG size (x ATR)" });
param.choice("direction", ["Both", "Short only", "Long only"], "Both");
param.choice("entry_on", ["Zone + FVG", "Zone", "FVG"], "Zone + FVG");
param.int("atr_len", 14, { min: 1, max: 200, label: "ATR length" });
param.number("stop_buf", 0.25, { min: 0, max: 5, step: 0.05, label: "Stop buffer (x ATR)" });
param.number("rr", 3.0, { min: 0.5, max: 20, step: 0.25, label: "Target (R multiple)" });
param.number("be_at_r", 1.0, { min: 0, max: 10, step: 0.25, label: "Breakeven at R (0 = off)" });
param.bool("trail_fvg", true);
param.int("max_trades_day", 3, { min: 1, max: 50, label: "Max trades per day" });
param.bool("use_session", false);
param.int("sess_start", 930, { min: 0, max: 2359, label: "Session start, New York HHMM" });
param.int("sess_end", 1600, { min: 0, max: 2359, label: "Session end, New York HHMM" });
param.int("ny_hours_behind_utc", 5, { min: 0, max: 12, label: "New York hours behind UTC (5 winter, 4 summer)" });
param.bool("show_zones", true);
param.bool("show_fvg", true);

// ── Outputs & alerts ─────────────────────────────────────────────────────────
output("stop", line, overlay, { color: "#f23645", width: 1, line_style: "dashed", label: "Stop" });
output("target", line, overlay, { color: "#089981", width: 1, line_style: "dashed", label: "Target" });
output("short_entry", shape, overlay, { color: "#f23645", shape: "triangle_down", location: "above_bar", label: "Short" });
output("long_entry", shape, overlay, { color: "#089981", shape: "triangle_up", location: "below_bar", label: "Long" });
output("bear_break", shape, overlay, { color: "#f23645", shape: "cross", label: "Bearish BOS / CHoCH" });
output("bull_break", shape, overlay, { color: "#089981", shape: "cross", label: "Bullish BOS / CHoCH" });
const shortSig = output("short_signal", none);
const longSig = output("long_signal", none);
alert("sd_fvg_short", { when: shortSig, message: "{{symbol}} SD-FVG SHORT @ {{close}}", description: "Short entry" });
alert("sd_fvg_long", { when: longSig, message: "{{symbol}} SD-FVG LONG @ {{close}}", description: "Long entry" });

// ── Bar history (ring buffer) ────────────────────────────────────────────────
const N: i32 = 128;
const oBuf = new StaticArray<f64>(N);
const hBuf = new StaticArray<f64>(N);
const lBuf = new StaticArray<f64>(N);
const cBuf = new StaticArray<f64>(N);
const tBuf = new StaticArray<f64>(N);
let cur: i32 = 0;   // next write slot
let seen: i32 = 0;  // bars stored so far

// k = 0 is the current bar, k = 1 the previous one, and so on
function ago(buf: StaticArray<f64>, k: i32): f64 {
  return buf[(cur - 1 - k + N) % N];
}

// ── Zone / gap pool (one slot = one box handle) ──────────────────────────────
const MAXZ: i32 = 48;
const zTop = new StaticArray<f64>(MAXZ);
const zBot = new StaticArray<f64>(MAXZ);
const zDir = new StaticArray<i32>(MAXZ);   // -1 supply / bearish gap, +1 demand / bullish gap
const zBorn = new StaticArray<i32>(MAXZ);
const zGap = new StaticArray<bool>(MAXZ);
const zAlive = new StaticArray<bool>(MAXZ);
const zTraded = new StaticArray<bool>(MAXZ);
const zDrawn = new StaticArray<bool>(MAXZ);
const zoneBox: BoxHandle[] = [
  draw.box(0), draw.box(1), draw.box(2), draw.box(3), draw.box(4), draw.box(5), draw.box(6), draw.box(7),
  draw.box(8), draw.box(9), draw.box(10), draw.box(11), draw.box(12), draw.box(13), draw.box(14), draw.box(15),
  draw.box(16), draw.box(17), draw.box(18), draw.box(19), draw.box(20), draw.box(21), draw.box(22), draw.box(23),
  draw.box(24), draw.box(25), draw.box(26), draw.box(27), draw.box(28), draw.box(29), draw.box(30), draw.box(31),
  draw.box(32), draw.box(33), draw.box(34), draw.box(35), draw.box(36), draw.box(37), draw.box(38), draw.box(39),
  draw.box(40), draw.box(41), draw.box(42), draw.box(43), draw.box(44), draw.box(45), draw.box(46), draw.box(47),
];

// ── Settings (read once in onStart) ──────────────────────────────────────────
let swingLen: i32 = 5;
let obLookback: i32 = 10;
let maxAge: i32 = 300;
let fvgMinAtr: f64 = 0.1;
let allowShort: bool = true;
let allowLong: bool = true;
let useZones: bool = true;
let useGaps: bool = true;
let stopBuf: f64 = 0.25;
let rr: f64 = 3.0;
let beAtR: f64 = 1.0;
let trailFvg: bool = true;
let maxTrades: i32 = 3;
let useSession: bool = false;
let sessStart: i32 = 930;
let sessEnd: i32 = 1600;
let nyBehind: f64 = 5.0;
let showZones: bool = true;
let showFvg: bool = true;
let atr = new Atr(14);

// ── Run state ────────────────────────────────────────────────────────────────
let swingHi: f64 = NaN;
let swingLo: f64 = NaN;
let hiTaken: bool = true;
let loTaken: bool = true;
let trend: i32 = 0;
let stopPx: f64 = NaN;
let tpPx: f64 = NaN;
let riskPts: f64 = NaN;
let beDone: bool = false;
let tradesToday: i32 = 0;
let lastDay: f64 = NaN;

function onStart(): void {
  swingLen = i32(p_swing_len());
  obLookback = i32(p_ob_lookback());
  maxAge = i32(p_zone_max_age());
  fvgMinAtr = p_fvg_min_atr();
  const dir = i32(p_direction());     // 0 Both, 1 Short only, 2 Long only
  allowShort = dir != 2;
  allowLong = dir != 1;
  const mode = i32(p_entry_on());     // 0 Zone + FVG, 1 Zone, 2 FVG
  useZones = mode != 2;
  useGaps = mode != 1;
  stopBuf = p_stop_buf();
  rr = p_rr();
  beAtR = p_be_at_r();
  trailFvg = pb_trail_fvg();
  maxTrades = i32(p_max_trades_day());
  useSession = pb_use_session();
  sessStart = i32(p_sess_start());
  sessEnd = i32(p_sess_end());
  nyBehind = p_ny_hours_behind_utc();
  showZones = pb_show_zones();
  showFvg = pb_show_fvg();
  atr = new Atr(i32(p_atr_len()));
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function isPivotHigh(L: i32): bool {
  const ctr = ago(hBuf, L);
  for (let k = 0; k <= 2 * L; k++) {
    if (k == L) continue;
    const v = ago(hBuf, k);
    if (k < L) { if (v > ctr) return false; }   // right side (newer bars)
    else { if (v >= ctr) return false; }        // left side (older bars)
  }
  return true;
}

function isPivotLow(L: i32): bool {
  const ctr = ago(lBuf, L);
  for (let k = 0; k <= 2 * L; k++) {
    if (k == L) continue;
    const v = ago(lBuf, k);
    if (k < L) { if (v < ctr) return false; }
    else { if (v <= ctr) return false; }
  }
  return true;
}

function killSlot(s: i32): void {
  if (zDrawn[s]) zoneBox[s].delete();
  zAlive[s] = false;
  zDrawn[s] = false;
}

function spawn(dir: i32, isGap: bool, top: f64, bot: f64, left: f64, now: f64, bi: i32): void {
  let slot: i32 = -1;
  let oldest: i32 = 2147483647;
  let oldestSlot: i32 = 0;
  for (let s = 0; s < MAXZ; s++) {
    if (!zAlive[s]) { slot = s; break; }
    if (zBorn[s] < oldest) { oldest = zBorn[s]; oldestSlot = s; }
  }
  if (slot < 0) { killSlot(oldestSlot); slot = oldestSlot; }

  zTop[slot] = top;
  zBot[slot] = bot;
  zDir[slot] = dir;
  zBorn[slot] = bi;
  zGap[slot] = isGap;
  zAlive[slot] = true;
  zTraded[slot] = false;
  zDrawn[slot] = false;

  const doDraw = isGap ? showFvg : showZones;
  if (doDraw) {
    const col = isGap
      ? (dir < 0 ? rgba(120, 123, 134, 77) : rgba(93, 96, 107, 77))
      : (dir < 0 ? rgba(242, 54, 69, 64) : rgba(8, 153, 129, 64));
    zoneBox[slot].set(left, top, now, bot).fill(col).border(col);
    zDrawn[slot] = true;
  }
}

// index (bars ago) of the order-block candle before a break
function findOrderBlock(bearish: bool): i32 {
  for (let k = 1; k <= obLookback; k++) {
    const o = ago(oBuf, k);
    const c = ago(cBuf, k);
    if (bearish ? c > o : c < o) return k;
  }
  // fallback: most extreme candle in the lookback
  let idx: i32 = 1;
  for (let k = 2; k <= obLookback; k++) {
    if (bearish ? ago(hBuf, k) > ago(hBuf, idx) : ago(lBuf, k) < ago(lBuf, idx)) idx = k;
  }
  return idx;
}

// ── Per bar ──────────────────────────────────────────────────────────────────
function onBar(): void {
  const o = bar.open();
  const h = bar.high();
  const l = bar.low();
  const c = bar.close();
  const t = bar.time();
  const bi = bar.index();

  oBuf[cur] = o; hBuf[cur] = h; lBuf[cur] = l; cBuf[cur] = c; tBuf[cur] = t;
  cur = (cur + 1) % N;
  seen++;
  const a = atr.update(h, l, c);

  // CME trading day rolls at 17:00 Chicago time; shifting UTC by +2h lands that on midnight
  const dayKey = Math.floor((t + 7200.0) / 86400.0);
  if (dayKey != lastDay) { lastDay = dayKey; tradesToday = 0; }

  if (seen < 2 * swingLen + 3 || seen < obLookback + 2 || isNaN(a)) return;

  // session filter (New York clock)
  const secs = ((t - nyBehind * 3600.0) % 86400.0 + 86400.0) % 86400.0;
  const hhmm = i32(Math.floor(secs / 3600.0)) * 100 + i32(Math.floor((secs % 3600.0) / 60.0));
  const inSess = !useSession || (hhmm >= sessStart && hhmm < sessEnd);

  // ── structure ──
  if (isPivotHigh(swingLen)) { swingHi = ago(hBuf, swingLen); hiTaken = false; }
  if (isPivotLow(swingLen)) { swingLo = ago(lBuf, swingLen); loTaken = false; }

  let bearMark: f64 = NaN;
  let bullMark: f64 = NaN;
  if (!loTaken && c < swingLo) {
    loTaken = true;
    trend = -1;
    bearMark = swingLo;
    const k = findOrderBlock(true);
    spawn(-1, false, ago(hBuf, k), ago(lBuf, k), ago(tBuf, k), t, bi);
  }
  if (!hiTaken && c > swingHi) {
    hiTaken = true;
    trend = 1;
    bullMark = swingHi;
    const k = findOrderBlock(false);
    spawn(1, false, ago(hBuf, k), ago(lBuf, k), ago(tBuf, k), t, bi);
  }

  // ── fair value gaps (+ trail stop behind fresh ones) ──
  const pos0 = strategy.positionSize();
  const l2 = ago(lBuf, 2);
  const h2 = ago(hBuf, 2);
  if (h < l2 && (l2 - h) >= fvgMinAtr * a) {
    spawn(-1, true, l2, h, ago(tBuf, 2), t, bi);
    if (trailFvg && pos0 < 0.0) stopPx = Math.min(stopPx, l2 + a * stopBuf);
  }
  if (l > h2 && (l - h2) >= fvgMinAtr * a) {
    spawn(1, true, l, h2, ago(tBuf, 2), t, bi);
    if (trailFvg && pos0 > 0.0) stopPx = Math.max(stopPx, h2 - a * stopBuf);
  }

  // ── manage open position (exits are re-sent every bar) ──
  const pos = strategy.positionSize();
  if (pos < 0.0) {
    const avg = strategy.positionAvgPrice();
    if (beAtR > 0.0 && !beDone && l <= avg - riskPts * beAtR) { stopPx = Math.min(stopPx, avg); beDone = true; }
    strategy.exit("SX").from("S").stop(stopPx).limit(tpPx).send();
  } else if (pos > 0.0) {
    const avg = strategy.positionAvgPrice();
    if (beAtR > 0.0 && !beDone && h >= avg + riskPts * beAtR) { stopPx = Math.max(stopPx, avg); beDone = true; }
    strategy.exit("LX").from("L").stop(stopPx).limit(tpPx).send();
  }

  // ── walk zones: entries, mitigation, expiry ──
  const flat = pos == 0.0;
  const canShort = flat && allowShort && inSess && tradesToday < maxTrades;
  const canLong = flat && allowLong && inSess && tradesToday < maxTrades;
  let goShort = false;
  let goLong = false;
  let sigStop: f64 = NaN;

  for (let s = 0; s < MAXZ; s++) {
    if (!zAlive[s]) continue;
    const usable = zGap[s] ? useGaps : useZones;
    let dead = false;
    if (zDir[s] < 0) {
      if (canShort && !goShort && usable && !zTraded[s] && trend < 0 && zBorn[s] < bi
          && h >= zBot[s] && c < zTop[s] && c < o) {
        goShort = true;
        sigStop = Math.max(zTop[s], h);
        zTraded[s] = true;
      }
      dead = zGap[s] ? h >= zTop[s] : c > zTop[s];
    } else {
      if (canLong && !goLong && usable && !zTraded[s] && trend > 0 && zBorn[s] < bi
          && l <= zTop[s] && c > zBot[s] && c > o) {
        goLong = true;
        sigStop = Math.min(zBot[s], l);
        zTraded[s] = true;
      }
      dead = zGap[s] ? l <= zBot[s] : c < zBot[s];
    }
    if (dead || bi - zBorn[s] > maxAge) killSlot(s);
    else if (zDrawn[s]) zoneBox[s].setRightBottom(t, zBot[s]);
  }

  // ── entries (market order, fills next bar open) ──
  let shortMark: f64 = NaN;
  let longMark: f64 = NaN;
  if (goShort) {
    const stp = sigStop + a * stopBuf;
    const risk = stp - c;
    if (risk > 0.0) {
      stopPx = stp; tpPx = c - risk * rr; riskPts = risk; beDone = false;
      tradesToday++;
      strategy.short("S").send();
      strategy.exit("SX").from("S").stop(stopPx).limit(tpPx).send();
      shortMark = h;
    }
  }
  if (goLong) {
    const stp = sigStop - a * stopBuf;
    const risk = c - stp;
    if (risk > 0.0) {
      stopPx = stp; tpPx = c + risk * rr; riskPts = risk; beDone = false;
      tradesToday++;
      strategy.long("L").send();
      strategy.exit("LX").from("L").stop(stopPx).limit(tpPx).send();
      longMark = l;
    }
  }

  // ── outputs ──
  const showLevels = pos != 0.0 || !isNaN(shortMark) || !isNaN(longMark);
  out_stop(showLevels ? stopPx : NaN);
  out_target(showLevels ? tpPx : NaN);
  out_short_entry(shortMark);
  out_long_entry(longMark);
  out_bear_break(bearMark);
  out_bull_break(bullMark);
  out_short_signal(isNaN(shortMark) ? 0.0 : 1.0);
  out_long_signal(isNaN(longMark) ? 0.0 : 1.0);
}
