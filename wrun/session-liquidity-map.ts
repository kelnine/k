//@lang=wrun-ts
// Session Liquidity Map: Asia, London and New York boxed around each session's high and low, each high and low ("ASIA High",
// "LNDN Low") running right until price trades through it, then fading where it was taken. The previous day, week and month
// highs and lows run to the axis, and levels that sit together share one tag ("Prev Day / Month High"). The prior day's range
// sets a SELL ZONE (its top quarter) and a BUY ZONE (its bottom quarter) with the 50% line between, every day gets a buy-versus-sell
// volume profile with its point of control, and a VWAP restarts with each day.

section("Sessions"); // a window and its zone per session; daylight saving follows the zone, bar by bar
param.session("asia", "20:00-00:00", { tz: "America/New_York", label: "Asia" });
param.session("london", "02:00-05:00", { tz: "America/New_York", label: "London" });
param.session("new_york", "09:30-11:00", { tz: "America/New_York", label: "New York" });
param.int("days_kept", 5, { min: 1, max: 10, label: "Days kept", description: "Days of session boxes kept on the chart; the oldest is reused" });
param.bool("extend_levels", true, { label: "Extend highs and lows until swept", description: "A closed session's high and low run right until price trades through them" });
section("Previous day, week and month");
param.bool("show_pd", true, { label: "Previous day" });
param.bool("show_pw", true, { label: "Previous week" });
param.bool("show_pm", true, { label: "Previous month" });
section("Sell and buy zones");
param.bool("show_zones", true, { label: "Show zones", description: "The top and bottom of the prior day's range, with its 50% line" });
param.number("zone_pct", 25.0, { min: 5, max: 50, step: 1, label: "Zone depth (% of the prior day's range)" });
param.int("zone_days", 3, { min: 1, max: 10, label: "Days of zones" });
section("Volume profile and VWAP");
param.bool("show_profile", true, { label: "Daily volume profile", description: "Needs a market with a volume profile feed (crypto); turn it off on stocks, futures and forex" });
param.bool("show_vwap", true, { label: "Daily VWAP" });

input("close", ohlcv.close); // the first input: the chart's own candles set the bar grid
input("d", candles.cells, { interval: "1d", bars: 70, description: "The newest 70 closed days: the prior day, week and month" });
input("profile", volume_profile.cells, { max_cells: 8192, when: "show_profile", description: "This bar's volume by price level, for the daily profile" });

output("vwap", line, overlay, { color: "#e91e63", width: 2, label: "VWAP", description: "Volume-weighted average price since the day opened" });
output("pdh", none, overlay, { description: "Previous day high" }); // the levels as data, for alerts and the Console
output("pdl", none, overlay, { description: "Previous day low" });
output("pwh", none, overlay, { description: "Previous week high" });
output("pwl", none, overlay, { description: "Previous week low" });
output("pmh", none, overlay, { description: "Previous month high" });
output("pml", none, overlay, { description: "Previous month low" });

// One profile per day, drawn by the chart from the exchange's own buy and sell volume at each price.
plot.profile({ name: "day_profile", cells: "profile", span: "session", session: "1d", mode: "stacked_bar", buy_color: "#2962ff", sell_color: "#f23645", width_frac: 0.35, value_area: 0.7, value_area_shade: true, poc: true, poc_color: "#ff9800", vah: false, val: false });

string("tag", { max_bytes: 48 }); // one bounded slot every tag and zone caption is written through
handles.box({ opacity: 0.08, borderWidth: 1 }); // session ranges and zones, in chart time and price
handles.line({ width: 1 }); // session highs and lows, prior levels, the zones' 50% lines
handles.label({ size: 11 }); // session tags in chart time and price; the prior-level tags pin themselves to the right edge

const SESSIONS = 3; // Asia, London, New York
const MAX_DAYS = 10; // the rings' ceiling (days_kept and zone_days are at most 10)
const SLOTS = SESSIONS * MAX_DAYS; // one slot per session per kept day
const LEVELS = 6; // prior day, week and month, high and low
const NAMES = ["ASIA", "LNDN", "NY"];
const TAG_X = 56.0; // prior-level tags end 56 px from the pane's right edge, clear of the price-axis pills

// Handle objects allocate once, at module load; ids are one space across kinds.
function makeBoxes(first: i32, count: i32): BoxHandle[] { const out: BoxHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.box(first + i)); return out; }
function makeLines(first: i32, count: i32): LineHandle[] { const out: LineHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.line(first + i)); return out; }
function makeLabels(first: i32, count: i32): LabelHandle[] { const out: LabelHandle[] = []; for (let i = 0; i < count; i += 1) out.push(draw.label(first + i)); return out; }
const sesBoxes = makeBoxes(0, SLOTS); // ids 0..29
const hiLines = makeLines(30, SLOTS); // 30..59
const loLines = makeLines(60, SLOTS); // 60..89
const hiTags = makeLabels(90, SLOTS); // 90..119
const loTags = makeLabels(120, SLOTS); // 120..149
const sellBoxes = makeBoxes(150, MAX_DAYS); // 150..159
const buyBoxes = makeBoxes(160, MAX_DAYS); // 160..169
const eqLines = makeLines(170, MAX_DAYS); // 170..179
const levelLines = makeLines(180, LEVELS); // 180..185
const levelTags = makeLabels(186, LEVELS); // 186..191

// Each session's window and zone, read from the settings in onStart().
const starts = new StaticArray<f64>(SESSIONS);
const ends = new StaticArray<f64>(SESSIONS);
const zones = new StaticArray<i32>(SESSIONS);
const inks = new StaticArray<i32>(SESSIONS);
let clocks: Clock[] = [];
const wasIn = new StaticArray<i32>(SESSIONS); // 1 when the previous bar sat inside the session
const cur = new StaticArray<i32>(SESSIONS); // the slot of the session's newest instance
const instances = new StaticArray<i32>(SESSIONS); // instances seen so far, per session

// Per slot: the instance's range, its first bar, and whether its high and low are still untaken.
const hiP = new StaticArray<f64>(SLOTS);
const loP = new StaticArray<f64>(SLOTS);
const startT = new StaticArray<f64>(SLOTS);
const hiLive = new StaticArray<i32>(SLOTS);
const loLive = new StaticArray<i32>(SLOTS);
const openNow = new StaticArray<i32>(SLOTS); // 1 while the instance's session is still running

// The prior levels gathered on the newest bar, and the order they sort into by price.
const lvPrice = new StaticArray<f64>(LEVELS);
const lvRank = new StaticArray<i32>(LEVELS); // 0 day, 1 week, 2 month
const lvHigh = new StaticArray<i32>(LEVELS); // 1 a high, 0 a low
const lvFrom = new StaticArray<f64>(LEVELS); // where its line starts: the first bar of the running period
const order = new StaticArray<i32>(LEVELS);
let lvCount = 0;

// The prior day, week and month, folded from the daily candles; a UTC clock marks the chart's own days.
const dayP = new Periods(period.DAY, 1);
const weekP = new Periods(period.WEEK, 1);
const monthP = new Periods(period.MONTH, 1);
let utc = new Clock("UTC");

let daysKept = 5; let extendLevels = true; let showPd = true; let showPw = true; let showPm = true;
let showZones = true; let zonePct = 25.0; let zoneDays = 3; let showVwap = true;
let sellInk: i32 = 0; let buyInk: i32 = 0;
let t: f64 = NaN; let prevT: f64 = NaN; let width: f64 = NaN; // width = the smallest gap between bar opens seen
let dayStart: f64 = NaN; let weekStart: f64 = NaN; let monthStart: f64 = NaN;
let pv = 0.0; let pvVolume = 0.0; // the day's price-times-volume and volume, for the VWAP
let zoneOn = false; let zoneFresh = false; let zoneCount = 0; let zoneSlot = 0;
let zTop: f64 = NaN; let zSellBottom: f64 = NaN; let zBuyTop: f64 = NaN; let zBottom: f64 = NaN; let zStart: f64 = NaN;

// A price in words: thousands grouped, cents on small prices, four decimals under one.
function sbGrouped(n: i64): void { if (n >= 1000) { sbGrouped(n / 1000); sb_text(","); const r = n % 1000; if (r < 100) sb_text("0"); if (r < 10) sb_text("0"); sb_int(r); } else sb_int(n); }
function sbPrice(v: f64): void { const a = Math.abs(v); if (a >= 1000.0) sbGrouped(i64(Math.round(a))); else if (a >= 1.0) sb_f64(a, 2); else sb_f64(a, 4); }

function addLevel(price: f64, rank: i32, high: i32, from: f64): void {
  if (isNaN(price) || lvCount >= LEVELS) return;
  lvPrice[lvCount] = price; lvRank[lvCount] = rank; lvHigh[lvCount] = high; lvFrom[lvCount] = from; order[lvCount] = lvCount;
  lvCount += 1;
}

// The prior levels on the newest bar: one line per level from the start of its running period to the axis, and one tag per
// group of levels that sit within a hair of each other, so the previous day's high on the month's high reads "Prev Day / Month High".
function drawPriorLevels(pdh: f64, pdl: f64, pwh: f64, pwl: f64, pmh: f64, pml: f64, close: f64): void {
  lvCount = 0;
  if (showPd) { addLevel(pdh, 0, 1, dayStart); addLevel(pdl, 0, 0, dayStart); }
  if (showPw) { addLevel(pwh, 1, 1, weekStart); addLevel(pwl, 1, 0, weekStart); }
  if (showPm) { addLevel(pmh, 2, 1, monthStart); addLevel(pml, 2, 0, monthStart); }
  for (let i = 1; i < lvCount; i += 1) { // insertion sort of the few levels by price
    const k = order[i];
    let j = i - 1;
    while (j >= 0 && lvPrice[order[j]] > lvPrice[k]) { order[j + 1] = order[j]; j -= 1; }
    order[j + 1] = k;
  }
  const lineInk = alpha(theme.TEXT, 0.55);
  const tagInk = alpha(theme.TEXT, 0.9);
  const right = t + width;
  const tol = Math.abs(close) * 0.0003; // levels within 0.03% share a tag
  let tagsUsed = 0;
  let i = 0;
  while (i < lvCount) {
    const p0 = lvPrice[order[i]];
    let hasDay = false; let hasWeek = false; let hasMonth = false; let allHigh = true; let allLow = true;
    let j = i;
    while (j < lvCount && lvPrice[order[j]] - p0 <= tol) {
      const k = order[j];
      const rank = lvRank[k];
      const from = isNaN(lvFrom[k]) ? t : lvFrom[k];
      levelLines[j].set(from, lvPrice[k], right, lvPrice[k]).color(lineInk).width(rank == 2 ? 2.0 : 1.0).style(rank == 1 ? LineStyle.Dashed : LineStyle.Solid).extend(Extend.Right);
      if (rank == 0) hasDay = true;
      if (rank == 1) hasWeek = true;
      if (rank == 2) hasMonth = true;
      if (lvHigh[k] == 1) allLow = false; else allHigh = false;
      j += 1;
    }
    sb_clear(); sb_text("Prev ");
    let first = true;
    if (hasDay) { sb_text("Day"); first = false; }
    if (hasWeek) { if (!first) sb_text(" / "); sb_text("Week"); first = false; }
    if (hasMonth) { if (!first) sb_text(" / "); sb_text("Month"); }
    if (allHigh) sb_text(" High"); else if (allLow) sb_text(" Low");
    sb_text("  "); sbPrice(p0);
    levelTags[tagsUsed].set(TAG_X, p0).text(str_tag_sb).color(tagInk).size(11).style(LabelStyle.Plain).anchor(ANCHOR_RIGHT).align(ALIGN_RIGHT).valign(VALIGN_BOTTOM);
    tagsUsed += 1;
    i = j;
  }
  for (let k = lvCount; k < LEVELS; k += 1) levelLines[k].delete(); // a level turned off or not yet known draws nothing
  for (let k = tagsUsed; k < LEVELS; k += 1) levelTags[k].delete();
}

// onStart() runs once before the first bar: read the settings and build a clock per session zone.
function onStart(): void {
  starts[0] = p_asia_start(); ends[0] = p_asia_end(); zones[0] = i32(p_asia_tz());
  starts[1] = p_london_start(); ends[1] = p_london_end(); zones[1] = i32(p_london_tz());
  starts[2] = p_new_york_start(); ends[2] = p_new_york_end(); zones[2] = i32(p_new_york_tz());
  clocks = [new Clock(SESSION_TZ_IDS[zones[0]]), new Clock(SESSION_TZ_IDS[zones[1]]), new Clock(SESSION_TZ_IDS[zones[2]])];
  daysKept = i32(p_days_kept()); if (daysKept < 1) daysKept = 1; if (daysKept > MAX_DAYS) daysKept = MAX_DAYS;
  extendLevels = pb_extend_levels();
  showPd = pb_show_pd(); showPw = pb_show_pw(); showPm = pb_show_pm();
  showZones = pb_show_zones();
  zonePct = p_zone_pct(); if (zonePct < 1.0) zonePct = 1.0; if (zonePct > 50.0) zonePct = 50.0;
  zoneDays = i32(p_zone_days()); if (zoneDays < 1) zoneDays = 1; if (zoneDays > MAX_DAYS) zoneDays = MAX_DAYS;
  showVwap = pb_show_vwap();
  inks[0] = fromHex("#2962ff"); // Asia blue
  inks[1] = fromHex("#f23645"); // London red
  inks[2] = fromHex("#089981"); // New York teal
  sellInk = fromHex("#f23645");
  buyInk = fromHex("#2962ff");
  for (let i = 0; i < SLOTS; i += 1) { hiP[i] = NaN; loP[i] = NaN; startT[i] = NaN; }
}

// onBar() runs once per bar: fold the daily candles, keep the day's VWAP, then draw the zones, the sessions and their sweeps;
// on the newest bar, the prior levels and their tags.
function onBar(): void {
  prevT = t; t = bar.time();
  const high = bar.high(); const low = bar.low(); const close = bar.close(); const volume = bar.volume();
  if (!isNaN(prevT) && t > prevT && (isNaN(width) || t - prevT < width)) width = t - prevT;

  // The prior day, week and month from the daily candles: a period counts once every bar of it has closed.
  const block = in_d_view();
  const cells = in_d_cells();
  dayP.load(block, cells, t);
  weekP.load(block, cells, t);
  monthP.load(block, cells, t);
  const pd = dayP.confirmed(0);
  const pdh = pd.high; const pdl = pd.low;
  const pw = weekP.confirmed(0);
  const pwh = pw.high; const pwl = pw.low;
  const pm = monthP.confirmed(0);
  const pmh = pm.high; const pml = pm.low;
  out_pdh(pdh); out_pdl(pdl); out_pwh(pwh); out_pwl(pwl); out_pmh(pmh); out_pml(pml);

  // The chart's own day, week and month, on the UTC calendar the daily candles use.
  utc.update(t);
  const newDay = utc.isNewDay();
  if (newDay) dayStart = t;
  if (utc.isNewWeek()) weekStart = t;
  if (utc.isNewMonth()) monthStart = t;

  // VWAP since the day opened; the first bar of each day is left blank so the days do not join.
  if (newDay) { pv = 0.0; pvVolume = 0.0; }
  if (!isNaN(volume) && volume > 0.0) { pv += ((high + low + close) / 3.0) * volume; pvVolume += volume; }
  out_vwap(showVwap && !newDay && pvVolume > 0.0 ? pv / pvVolume : NaN);

  for (let s = 0; s < SESSIONS; s += 1) clocks[s].update(t); // every bar, in each window's zone, daylight saving included
  if (isNaN(width)) return; // the first bar has no width yet: nothing to draw
  const right = t + width; // the newest bar's close

  // ---- SELL ZONE and BUY ZONE: the top and bottom of the prior day's range, drawn across each day
  if (showZones && width < 86400.0) {
    if (newDay) {
      zoneOn = false;
      const range = pdh - pdl;
      if (!isNaN(range) && range > 0.0) {
        zoneOn = true; zoneFresh = true;
        zoneSlot = zoneCount % zoneDays; zoneCount += 1; // the oldest day's zones move here
        zTop = pdh; zBottom = pdl; zStart = t;
        zSellBottom = pdh - (range * zonePct) / 100.0;
        zBuyTop = pdl + (range * zonePct) / 100.0;
      }
    }
    if (zoneOn) {
      const sell = sellBoxes[zoneSlot];
      const buy = buyBoxes[zoneSlot];
      const eq = eqLines[zoneSlot];
      const mid = (zTop + zBottom) / 2.0;
      sell.set(zStart, zTop, right, zSellBottom);
      buy.set(zStart, zBuyTop, right, zBottom);
      eq.set(zStart, mid, right, mid);
      if (zoneFresh) { // styled when the day's zones open: a reused box keeps its old look otherwise
        sell.color(sellInk).fill(sellInk).opacity(0.12).border(0.0);
        sb_clear(); sb_text("SELL ZONE");
        sell.text(str_tag_sb).textColor(sellInk).fontSize(11).align(ALIGN_RIGHT).valign(VALIGN_BOTTOM);
        buy.color(buyInk).fill(buyInk).opacity(0.1).border(0.0);
        sb_clear(); sb_text("BUY ZONE");
        buy.text(str_tag_sb).textColor(buyInk).fontSize(11).align(ALIGN_RIGHT).valign(VALIGN_TOP);
        eq.color(alpha(theme.MUTED, 0.8)).width(1.0).style(LineStyle.Dotted).extend(Extend.None);
        zoneFresh = false;
      }
    }
  }

  // ---- sessions: a box around each session's range, its high and low as lines tagged with the session's name
  if (width < 14400.0) { // 4h and coarser: a session is a bar or two, the boxes would say nothing
    for (let s = 0; s < SESSIONS; s += 1) {
      // A bar counts when its span reaches into the window: its open inside it, or the window opening before its close
      // (New York's 09:30 open inside the 09:00 bar of a 1h chart); lead = minutes from the bar's open to the window's start.
      const early = !inSession(t, starts[s], ends[s], zones[s]);
      const lead = (starts[s] - f64(clocks[s].hour() * 60 + clocks[s].minute()) + 1440.0) % 1440.0;
      const inNow = !early || (lead > 0.0 && lead * 60.0 < width);
      const ink = inks[s];
      if (inNow) {
        let id = cur[s];
        let fresh = false; let grew = false; let sank = false;
        if (wasIn[s] == 0) { // the session opens: the next ring slot (the oldest instance moves here)
          const slot = instances[s] % daysKept;
          instances[s] = instances[s] + 1;
          id = s * MAX_DAYS + slot; cur[s] = id;
          hiP[id] = high; loP[id] = low; startT[id] = t;
          hiLive[id] = 1; loLive[id] = 1; openNow[id] = 1;
          fresh = true;
        } else {
          if (high > hiP[id]) { hiP[id] = high; grew = true; }
          if (low < loP[id]) { loP[id] = low; sank = true; }
        }
        const x0 = startT[id]; const hi = hiP[id]; const lo = loP[id];
        sesBoxes[id].set(x0, hi, right, lo);
        hiLines[id].set(x0, hi, right, hi);
        loLines[id].set(x0, lo, right, lo);
        if (fresh) {
          sesBoxes[id].color(ink).fill(ink).opacity(0.08).border(1.0);
          hiLines[id].color(ink).width(1.0).style(LineStyle.Dashed).extend(Extend.None);
          loLines[id].color(ink).width(1.0).style(LineStyle.Dashed).extend(Extend.None);
        }
        if (fresh || grew) {
          sb_clear(); sb_text(NAMES[s]); sb_text(" High");
          hiTags[id].set(x0, hi).text(str_tag_sb);
          if (fresh) hiTags[id].color(ink).size(11).style(LabelStyle.Plain).align(ALIGN_LEFT).valign(VALIGN_BOTTOM);
        }
        if (fresh || sank) {
          sb_clear(); sb_text(NAMES[s]); sb_text(" Low");
          loTags[id].set(x0, lo).text(str_tag_sb);
          if (fresh) loTags[id].color(ink).size(11).style(LabelStyle.Plain).align(ALIGN_LEFT).valign(VALIGN_TOP);
        }
      } else if (wasIn[s] == 1) { // the session closed on the previous bar: its high and low become liquidity
        const id = cur[s];
        openNow[id] = 0;
        if (extendLevels) {
          hiLines[id].extend(Extend.Right);
          loLines[id].extend(Extend.Right);
        } else {
          hiLive[id] = 0; loLive[id] = 0;
        }
      }
      wasIn[s] = inNow ? 1 : 0;
    }

    // A closed session's high or low is swept by the first bar that trades through it: the line stops there and fades.
    for (let id = 0; id < SLOTS; id += 1) {
      if (openNow[id] == 1) continue;
      const faded = alpha(inks[id / MAX_DAYS], 0.35);
      if (hiLive[id] == 1 && high > hiP[id]) {
        hiLive[id] = 0;
        hiLines[id].set(startT[id], hiP[id], t, hiP[id]).extend(Extend.None).color(faded);
        hiTags[id].color(faded);
      }
      if (loLive[id] == 1 && low < loP[id]) {
        loLive[id] = 0;
        loLines[id].set(startT[id], loP[id], t, loP[id]).extend(Extend.None).color(faded);
        loTags[id].color(faded);
      }
    }
  }

  // ---- the prior day, week and month: drawn from the newest bar, to the axis
  if (bar.isLast()) drawPriorLevels(pdh, pdl, pwh, pwl, pmh, pml, close);
}
