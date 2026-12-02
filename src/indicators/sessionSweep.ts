import type { Candle } from '../data/types'
import { formatPrice } from '../engine/utils'
import type { IndicatorDef, IndicatorResult, IndicatorShape } from './index'

/**
 * Session Sweep Zones — a session-liquidity sweep & reclaim overlay.
 *
 * The idea: resting stops sit just beyond the highs and lows of each trading
 * session. When price runs one of those levels and then closes back inside,
 * the run was a stop hunt and price often reverses toward the liquidity on
 * the other side.
 *
 *   1. Levels   — Asia, London and NY AM session highs/lows plus the previous
 *                 day's high/low (PDH / PDL), all in New York time.
 *   2. Sweep    — price trades through an untaken level…
 *   3. Reclaim  — …and closes back on the other side within `reclaimMinutes`.
 *                 Sweep of a low → BUY, sweep of a high → SELL.
 *   4. Plan     — entry at the reclaim close, stop beyond the sweep extreme
 *                 (+ ATR buffer, at least 1 ATR away), and up to four take-profits taken from the
 *                 opposing liquidity levels, topped up with R multiples.
 *   5. Manage   — after TP2 the stop moves to entry, after TP3 to TP1, etc.
 *
 * Every trade is simulated bar by bar on the loaded history so the legend can
 * show how the rules actually did — not just the winners.
 */

export interface SweepOptions {
  /** IANA time zone the sessions are defined in */
  tz: string
  /** trading day rolls over at this minute of the day (18:00 New York) */
  dayStart: number
  /** session windows, [startMinute, endMinute) in `tz` local time */
  sessions: { key: SessionKey; label: string; window: [number, number] }[]
  /** a sweep must close back over the level within this many minutes */
  reclaimMinutes: number
  atrLen: number
  /** stop goes this many ATRs beyond the sweep extreme */
  slBufferAtr: number
  /** stop is never closer to entry than this many ATRs */
  minRiskAtr: number
  /** skip setups whose risk is wider than this many ATRs */
  maxRiskAtr: number
  /** number of take-profit levels */
  tpCount: number
  /** first target must be at least this far away, in R */
  minTpR: number
  /** ignore liquidity targets further than this, in R */
  maxTpR: number
  /** R-multiple targets used where liquidity targets run out */
  rMultiples: number[]
  /** draw this many of the most recent trades */
  maxTradesShown: number
  /** draw session levels for this many recent trading days */
  levelDays: number
}

type SessionKey = 'asia' | 'london' | 'nyam'

const DEFAULTS: SweepOptions = {
  tz: 'America/New_York',
  dayStart: 18 * 60,
  sessions: [
    { key: 'asia', label: 'ASIA', window: [20 * 60, 24 * 60] },
    { key: 'london', label: 'LDN', window: [2 * 60, 5 * 60] },
    { key: 'nyam', label: 'NYAM', window: [9 * 60 + 30, 11 * 60] },
  ],
  reclaimMinutes: 120,
  atrLen: 14,
  slBufferAtr: 0.15,
  minRiskAtr: 1,
  maxRiskAtr: 4,
  tpCount: 4,
  minTpR: 1,
  maxTpR: 8,
  rMultiples: [1, 2, 3, 4, 5, 6],
  maxTradesShown: 3,
  levelDays: 1,
}

const C = {
  bull: '38,166,154',
  bear: '239,83,80',
  asia: '171,71,188',
  muted: 'rgba(139,147,163,0.85)',
  entry: 'rgba(209,212,220,0.9)',
}

// ---------------------------------------------------------------- types

export interface Level {
  name: string
  price: number
  kind: 'H' | 'L'
  day: number
  /** bar the level was set on (session extreme) */
  x1: number
  /** bar it becomes tradable (session finished) */
  live: number
  /** bar it was swept, or expired */
  end: number | null
  taken: boolean
}

export interface Target {
  price: number
  /** liquidity name, or e.g. "3R" */
  source: string
  hitIdx: number | null
}

export interface SweepTrade {
  dir: 1 | -1
  sweptLevel: string
  sweepIdx: number
  entryIdx: number
  entry: number
  sl: number
  /** stop after trailing (where it ended up) */
  finalSl: number
  risk: number
  targets: Target[]
  exitIdx: number | null
  outcome: 'open' | 'stop' | 'trail' | 'target' | 'time'
  /** realized R, assuming equal partial closes at each TP */
  r: number
}

interface PendingSweep {
  dir: 1 | -1
  level: Level
  idx: number
  extreme: number
}

// ---------------------------------------------------------------- time

function makeClock(tz: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  const cache = new Map<number, number>()
  /** tz offset in ms for the hour containing `ms` (DST-aware) */
  const offset = (ms: number): number => {
    const hour = Math.floor(ms / 3_600_000)
    let off = cache.get(hour)
    if (off === undefined) {
      const at = hour * 3_600_000
      const p: Record<string, number> = {}
      for (const part of fmt.formatToParts(new Date(at))) {
        if (part.type !== 'literal') p[part.type] = Number(part.value)
      }
      off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at
      cache.set(hour, off)
    }
    return off
  }
  return (ms: number, dayStart: number) => {
    const local = ms + offset(ms)
    const minute = Math.floor(local / 60_000)
    return {
      minuteOfDay: ((minute % 1440) + 1440) % 1440,
      day: Math.floor((minute - dayStart) / 1440),
    }
  }
}

function inWindow(m: number, [a, b]: [number, number]): boolean {
  return a < b ? m >= a && m < b : m >= a || m < b
}

function atrSeries(candles: Candle[], n: number): number[] {
  const out: number[] = new Array(candles.length).fill(0)
  let prev = 0
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const tr =
      i === 0
        ? c.high - c.low
        : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close))
    prev = i < n ? (prev * i + tr) / (i + 1) : (prev * (n - 1) + tr) / n
    out[i] = prev
  }
  return out
}

function barMs(candles: Candle[]): number {
  let best = Infinity
  for (let i = 1; i < Math.min(candles.length, 50); i++) {
    const d = candles[i].time - candles[i - 1].time
    if (d > 0 && d < best) best = d
  }
  return best
}

// ---------------------------------------------------------------- engine

export interface SweepAnalysis {
  levels: Level[]
  trades: SweepTrade[]
  asiaBoxes: { x1: number; x2: number; hi: number; lo: number; day: number }[]
  lastDay: number
}

/**
 * Pure analysis: session levels, sweeps and simulated trades. Exported so the
 * signal bot can reuse exactly the same rules as the chart.
 */
export function analyzeSessionSweeps(candles: Candle[], opts: Partial<SweepOptions> = {}): SweepAnalysis {
  const o: SweepOptions = { ...DEFAULTS, ...opts }
  const n = candles.length
  const clock = makeClock(o.tz)
  const atr = atrSeries(candles, o.atrLen)
  const bar = barMs(candles)
  const maxHold = Math.max(4, Math.round(86_400_000 / bar))
  const reclaimBars = Math.max(1, Math.ceil((o.reclaimMinutes * 60_000) / bar))

  const levels: Level[] = []
  const trades: SweepTrade[] = []
  const asiaBoxes: SweepAnalysis['asiaBoxes'] = []

  let day = Number.NaN
  let dayHi = -Infinity
  let dayLo = Infinity
  const sess = new Map<SessionKey, { hi: number; lo: number; hiIdx: number; loIdx: number; start: number } | null>()
  let pending: PendingSweep | null = null
  let trade: SweepTrade | null = null

  const finishSession = (key: SessionKey, label: string, t: number) => {
    const s = sess.get(key)
    if (!s) return
    levels.push({ name: `${label} H`, price: s.hi, kind: 'H', day, x1: s.hiIdx, live: t, end: null, taken: false })
    levels.push({ name: `${label} L`, price: s.lo, kind: 'L', day, x1: s.loIdx, live: t, end: null, taken: false })
    if (key === 'asia') asiaBoxes.push({ x1: s.start, x2: t - 1, hi: s.hi, lo: s.lo, day })
    sess.set(key, null)
  }

  for (let t = 0; t < n; t++) {
    const c = candles[t]
    const { minuteOfDay, day: d } = clock(c.time, o.dayStart)

    // ---- trading-day rollover: expire old levels, publish PDH / PDL
    if (d !== day) {
      if (!Number.isNaN(day)) {
        for (const s of o.sessions) finishSession(s.key, s.label, t)
        // a new day starts with a clean slate: yesterday's range becomes PDH / PDL
        for (const lv of levels) if (lv.end === null) lv.end = t
        if (dayHi > -Infinity) {
          levels.push({ name: 'PDH', price: dayHi, kind: 'H', day: d, x1: t, live: t, end: null, taken: false })
          levels.push({ name: 'PDL', price: dayLo, kind: 'L', day: d, x1: t, live: t, end: null, taken: false })
        }
        pending = null
      }
      day = d
      dayHi = -Infinity
      dayLo = Infinity
    }
    dayHi = Math.max(dayHi, c.high)
    dayLo = Math.min(dayLo, c.low)

    // ---- session ranges
    for (const s of o.sessions) {
      const inside = inWindow(minuteOfDay, s.window)
      const cur = sess.get(s.key)
      if (inside) {
        if (!cur) sess.set(s.key, { hi: c.high, lo: c.low, hiIdx: t, loIdx: t, start: t })
        else {
          if (c.high > cur.hi) {
            cur.hi = c.high
            cur.hiIdx = t
          }
          if (c.low < cur.lo) {
            cur.lo = c.low
            cur.loIdx = t
          }
        }
      } else if (cur) {
        finishSession(s.key, s.label, t)
      }
    }

    // ---- manage the open trade
    if (trade && t > trade.entryIdx) {
      manageTrade(trade, c, t, maxHold)
      if (trade.outcome !== 'open') trade = null
    }

    // ---- sweeps of live, untaken levels
    let sweptLow: Level | null = null
    let sweptHigh: Level | null = null
    for (const lv of levels) {
      if (lv.taken || lv.end !== null || lv.live > t) continue
      if (lv.kind === 'L' && c.low < lv.price) {
        lv.taken = true
        lv.end = t
        if (!sweptLow || lv.price < sweptLow.price) sweptLow = lv
      } else if (lv.kind === 'H' && c.high > lv.price) {
        lv.taken = true
        lv.end = t
        if (!sweptHigh || lv.price > sweptHigh.price) sweptHigh = lv
      }
    }
    if (sweptLow && sweptHigh) {
      pending = null // outside bar through both sides: no read
    } else if (sweptLow) {
      pending = { dir: 1, level: sweptLow, idx: t, extreme: c.low }
    } else if (sweptHigh) {
      pending = { dir: -1, level: sweptHigh, idx: t, extreme: c.high }
    }

    // ---- reclaim → new trade
    if (pending) {
      if (pending.dir === 1) pending.extreme = Math.min(pending.extreme, c.low)
      else pending.extreme = Math.max(pending.extreme, c.high)

      const reclaimed = pending.dir === 1 ? c.close > pending.level.price : c.close < pending.level.price
      if (reclaimed) {
        // one trade at a time: a reclaim while a trade is running is ignored
        const t2: SweepTrade | null = trade ? null : openTrade(pending, c, t, atr[t], levels, o)
        if (t2) {
          trades.push(t2)
          trade = t2
        }
        pending = null
      } else if (t - pending.idx >= reclaimBars) {
        pending = null
      }
    }
  }

  return { levels, trades, asiaBoxes, lastDay: day }
}

function openTrade(
  p: PendingSweep,
  c: Candle,
  t: number,
  atr: number,
  levels: Level[],
  o: SweepOptions,
): SweepTrade | null {
  const dir = p.dir
  const entry = c.close
  const structural = p.extreme - dir * atr * o.slBufferAtr
  const floor = entry - dir * atr * o.minRiskAtr
  const sl = dir === 1 ? Math.min(structural, floor) : Math.max(structural, floor)
  const risk = (entry - sl) * dir
  if (!(risk > 0) || (atr > 0 && risk > atr * o.maxRiskAtr)) return null

  const rOf = (price: number) => ((price - entry) * dir) / risk

  // opposing liquidity first, R multiples where it runs out
  const liq: Target[] = levels
    .filter((lv) => !lv.taken && lv.end === null && lv.live <= t && lv.kind === (dir === 1 ? 'H' : 'L'))
    .filter((lv) => rOf(lv.price) >= o.minTpR && rOf(lv.price) <= o.maxTpR)
    .map((lv) => ({ price: lv.price, source: lv.name, hitIdx: null }))
  const rTargets: Target[] = o.rMultiples
    .filter((m) => m >= o.minTpR)
    .map((m) => ({ price: entry + dir * m * risk, source: `${m}R`, hitIdx: null }))

  const all = [...liq, ...rTargets].sort((a, b) => rOf(a.price) - rOf(b.price))
  const targets: Target[] = []
  for (const cand of all) {
    const prev = targets[targets.length - 1]
    if (prev && rOf(cand.price) - rOf(prev.price) < 0.4) {
      // too close together: keep the liquidity level over a plain R multiple
      if (prev.source.endsWith('R') && !cand.source.endsWith('R')) targets[targets.length - 1] = cand
      continue
    }
    targets.push(cand)
    if (targets.length === o.tpCount) break
  }
  if (targets.length === 0) return null

  return {
    dir,
    sweptLevel: p.level.name,
    sweepIdx: p.idx,
    entryIdx: t,
    entry,
    sl,
    finalSl: sl,
    risk,
    targets,
    exitIdx: null,
    outcome: 'open',
    r: 0,
  }
}

function manageTrade(tr: SweepTrade, c: Candle, t: number, maxHold: number): void {
  const dir = tr.dir
  const n = tr.targets.length
  const share = 1 / n
  const hits = () => tr.targets.filter((x) => x.hitIdx !== null).length
  const rOf = (price: number) => ((price - tr.entry) * dir) / tr.risk

  // stop first if both are inside one bar (conservative)
  const adverse = dir === 1 ? c.low : c.high
  if ((adverse - tr.finalSl) * dir <= 0) {
    const left = 1 - hits() * share
    tr.r += left * rOf(tr.finalSl)
    tr.exitIdx = t
    tr.outcome = hits() === 0 ? 'stop' : 'trail'
    return
  }

  const favorable = dir === 1 ? c.high : c.low
  for (const tp of tr.targets) {
    if (tp.hitIdx !== null) continue
    if ((favorable - tp.price) * dir < 0) break
    tp.hitIdx = t
    tr.r += share * rOf(tp.price)
  }

  const h = hits()
  if (h === n) {
    tr.exitIdx = t
    tr.outcome = 'target'
    return
  }
  // trail: TP2 → stop to entry, TP3 → stop to TP1, …
  if (h >= 2) {
    const trail = h === 2 ? tr.entry : tr.targets[h - 3].price
    if ((trail - tr.finalSl) * dir > 0) tr.finalSl = trail
  }

  if (t - tr.entryIdx >= maxHold) {
    tr.r += (1 - h * share) * rOf(c.close)
    tr.exitIdx = t
    tr.outcome = 'time'
  }
}

// ---------------------------------------------------------------- overlay

export function makeSessionSweep(opts: Partial<SweepOptions> = {}): IndicatorDef {
  const o: SweepOptions = { ...DEFAULTS, ...opts }
  return {
    id: 'sessionsweep',
    name: 'Session Sweep Zones',
    kind: 'overlay',
    compute: (candles) => render(candles, o),
  }
}

function render(candles: Candle[], o: SweepOptions): IndicatorResult {
  const shapes: IndicatorShape[] = []
  if (candles.length < 30) return { plots: [], shapes, legend: [{ color: C.muted, value: '—' }] }
  if (barMs(candles) > 3_600_000) {
    return { plots: [], shapes, legend: [{ color: C.muted, value: 'use 1h or lower' }] }
  }

  const { levels, trades, asiaBoxes, lastDay } = analyzeSessionSweeps(candles, o)
  const minDay = lastDay - o.levelDays + 1

  // Asia range boxes
  for (const b of asiaBoxes) {
    if (b.day < minDay) continue
    shapes.push({
      type: 'box',
      x1: b.x1,
      x2: b.x2,
      yTop: b.hi,
      yBottom: b.lo,
      fill: `rgba(${C.asia},0.07)`,
      stroke: `rgba(${C.asia},0.35)`,
      label: 'ASIA',
      labelColor: `rgba(${C.asia},0.9)`,
    })
  }

  // session / prior-day liquidity levels
  for (const lv of levels) {
    if (lv.day < minDay) continue
    const color = lv.kind === 'H' ? `rgba(${C.bear},0.55)` : `rgba(${C.bull},0.55)`
    shapes.push({
      type: 'line',
      x1: lv.x1,
      x2: lv.end,
      y1: lv.price,
      y2: lv.price,
      color,
      dash: lv.taken ? [2, 3] : [6, 4],
      label: lv.taken ? `${lv.name} ✕` : lv.name,
      labelColor: color,
    })
  }

  // trades
  for (const tr of trades.slice(-o.maxTradesShown)) {
    const col = tr.dir === 1 ? C.bull : C.bear
    const last = tr.targets[tr.targets.length - 1].price
    const x2 = tr.exitIdx
    shapes.push({
      type: 'box',
      x1: tr.sweepIdx,
      x2,
      yTop: Math.max(tr.entry, tr.sl),
      yBottom: Math.min(tr.entry, tr.sl),
      fill: 'rgba(239,83,80,0.16)',
      label: tr.dir === 1 ? 'BUY ZONE' : 'SELL ZONE',
      labelColor: `rgba(${col},1)`,
    })
    shapes.push({
      type: 'box',
      x1: tr.entryIdx,
      x2,
      yTop: Math.max(tr.entry, last),
      yBottom: Math.min(tr.entry, last),
      fill: 'rgba(38,166,154,0.09)',
    })
    shapes.push({
      type: 'line',
      x1: tr.entryIdx,
      x2,
      y1: tr.entry,
      y2: tr.entry,
      color: C.entry,
      label: `ENTRY ${formatPrice(tr.entry)}`,
    })
    shapes.push({
      type: 'line',
      x1: tr.entryIdx,
      x2,
      y1: tr.sl,
      y2: tr.sl,
      color: `rgba(${C.bear},0.9)`,
      dash: [4, 3],
      label: `SL ${formatPrice(tr.sl)}`,
    })
    if (tr.finalSl !== tr.sl) {
      shapes.push({
        type: 'line',
        x1: tr.entryIdx,
        x2,
        y1: tr.finalSl,
        y2: tr.finalSl,
        color: 'rgba(253,216,53,0.8)',
        dash: [2, 2],
        label: 'TRAIL SL',
      })
    }
    tr.targets.forEach((tp, k) => {
      shapes.push({
        type: 'line',
        x1: tr.entryIdx,
        x2,
        y1: tp.price,
        y2: tp.price,
        color: `rgba(${C.bull},${tp.hitIdx !== null ? 1 : 0.6})`,
        width: tp.hitIdx !== null ? 2 : 1,
        label: `TP${k + 1} ${formatPrice(tp.price)} · ${tp.source}${tp.hitIdx !== null ? ' ✓' : ''}`,
      })
    })
    shapes.push({
      type: 'marker',
      x: tr.entryIdx,
      y: tr.dir === 1 ? candles[tr.sweepIdx].low : candles[tr.sweepIdx].high,
      text: tr.dir === 1 ? `▲ BUY · ${tr.sweptLevel} swept` : `▼ SELL · ${tr.sweptLevel} swept`,
      color: `rgba(${col},1)`,
      place: tr.dir === 1 ? 'below' : 'above',
    })
  }

  // legend: live state + honest stats over the loaded history
  const legend: { color: string; value: string }[] = []
  const open = trades.find((t) => t.outcome === 'open')
  if (open) {
    const hit = open.targets.filter((t) => t.hitIdx !== null).length
    legend.push({
      color: `rgba(${open.dir === 1 ? C.bull : C.bear},1)`,
      value: `${open.dir === 1 ? 'LONG' : 'SHORT'} ${hit}/${open.targets.length} TP`,
    })
  } else {
    legend.push({ color: C.muted, value: 'waiting for sweep' })
  }
  const closed = trades.filter((t) => t.outcome !== 'open')
  if (closed.length) {
    const tp1 = closed.filter((t) => t.targets[0].hitIdx !== null).length
    const totalR = closed.reduce((s, t) => s + t.r, 0)
    legend.push({
      color: totalR >= 0 ? `rgba(${C.bull},1)` : `rgba(${C.bear},1)`,
      value: `${closed.length} trades · TP1 ${Math.round((tp1 / closed.length) * 100)}% · ${totalR >= 0 ? '+' : ''}${totalR.toFixed(1)}R`,
    })
  }

  return { plots: [], shapes, legend }
}
