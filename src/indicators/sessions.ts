import type { Candle } from '../data/types'
import { formatPrice } from '../engine/utils'
import type { IndicatorDef, IndicatorResult, IndicatorShape, ShapeLine } from './index'

/**
 * Session Liquidity Map — an intraday "where is the liquidity" overlay.
 *
 *   • Session ranges     — Asia / London / New York boxes, with each session's
 *                          high and low ("ASIA High", "LNDN Low", ...) extended
 *                          right until price sweeps it
 *   • Prior levels       — previous day / week / month high and low; levels
 *                          that coincide share one label ("Prev Day / Month High")
 *   • Sell / buy zones   — the premium and discount extremes of the prior day's
 *                          range, plus its 50% equilibrium
 *   • Volume profile     — one per trading day: buy vs sell volume per price row,
 *                          point of control and value area
 *   • VWAP               — anchored to each trading day
 *
 * Times are New York (DST-aware) and a trading day starts at 18:00 New York,
 * the CME Globex convention: Asia opens the day, then London, then New York.
 * Prior levels only use periods that are fully inside the loaded history.
 */

export interface SessionMapOptions {
  /** zone depth as a fraction of the prior day's range */
  zonePct: number
  /** trading days that get sell / buy zones */
  zoneDays: number
  /** trading days whose session boxes and levels are drawn */
  sessionDays: number
  /** volume-profile price rows */
  vpRows: number
  /** profile width as a fraction of the day's length */
  vpWidth: number
  /** trading days that get a profile (the current day included) */
  vpCount: number
  /** share of volume inside the value area */
  vpValueArea: number
  /** prior levels within this fraction of price share a label */
  mergeTol: number
}

const DEFAULTS: SessionMapOptions = {
  zonePct: 0.25,
  zoneDays: 3,
  sessionDays: 6,
  vpRows: 24,
  vpWidth: 0.28,
  vpCount: 3,
  vpValueArea: 0.7,
  mergeTol: 0.0003,
}

interface SessionDef {
  name: string
  /** minutes after New York midnight */
  start: number
  end: number
  rgb: string
}

const SESSIONS: SessionDef[] = [
  { name: 'ASIA', start: 20 * 60, end: 24 * 60, rgb: '41,98,255' },
  { name: 'LNDN', start: 2 * 60, end: 5 * 60, rgb: '242,54,69' },
  { name: 'NY', start: 9 * 60 + 30, end: 11 * 60, rgb: '8,153,129' },
]

const C = {
  level: 'rgba(209,214,224,0.7)',
  levelText: 'rgba(209,214,224,0.95)',
  sell: '242,54,69',
  buy: '41,98,255',
  eq: 'rgba(139,147,163,0.55)',
  poc: 'rgba(255,152,0,0.9)',
  vwap: '#e91e63',
  muted: 'rgba(139,147,163,0.85)',
}

const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const WEEK = 7 * DAY

// ---------------------------------------------------------------- time

const dstCache = new Map<number, [number, number]>()

/** US daylight-saving window for `year`, in UTC ms. */
function usDst(year: number): [number, number] {
  let r = dstCache.get(year)
  if (!r) {
    const mar1 = new Date(Date.UTC(year, 2, 1)).getUTCDay()
    const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay()
    const marSecondSunday = 1 + ((7 - mar1) % 7) + 7
    const novFirstSunday = 1 + ((7 - nov1) % 7)
    // switches happen at 02:00 local: 07:00 UTC in March, 06:00 UTC in November
    r = [Date.UTC(year, 2, marSecondSunday, 7), Date.UTC(year, 10, novFirstSunday, 6)]
    dstCache.set(year, r)
  }
  return r
}

/** New York wall-clock time, expressed as epoch ms read in UTC. */
function nyWall(t: number): number {
  const [a, b] = usDst(new Date(t).getUTCFullYear())
  return t - (t >= a && t < b ? 4 : 5) * HOUR
}

interface Period {
  start: number // first candle index
  end: number // last candle index
  hi: number
  lo: number
}

/** Contiguous runs of candles sharing a period key. */
function periods(candles: Candle[], keys: number[]): Period[] {
  const out: Period[] = []
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const last = out[out.length - 1]
    if (last && keys[i] === keys[last.start]) {
      last.end = i
      last.hi = Math.max(last.hi, c.high)
      last.lo = Math.min(last.lo, c.low)
    } else {
      out.push({ start: i, end: i, hi: c.high, lo: c.low })
    }
  }
  return out
}

// ---------------------------------------------------------------- indicator

export function makeSessionMap(opts: Partial<SessionMapOptions> = {}): IndicatorDef {
  const o: SessionMapOptions = { ...DEFAULTS, ...opts }
  return {
    id: 'sessionmap',
    name: 'Session Liquidity Map',
    kind: 'overlay',
    compute: (candles) => compute(candles, o),
  }
}

function compute(candles: Candle[], o: SessionMapOptions): IndicatorResult {
  const n = candles.length
  if (n < 3) return { plots: [], shapes: [], legend: [{ color: C.muted, value: '—' }] }

  let tfMs = Infinity
  for (let i = 1; i < Math.min(n, 50); i++) {
    const d = candles[i].time - candles[i - 1].time
    if (d > 0) tfMs = Math.min(tfMs, d)
  }

  // per-candle New York clock and period keys
  const minute: number[] = new Array(n)
  const dayKey: number[] = new Array(n)
  const weekKey: number[] = new Array(n)
  const monthKey: number[] = new Array(n)
  for (let i = 0; i < n; i++) {
    const wall = nyWall(candles[i].time)
    minute[i] = Math.floor((((wall % DAY) + DAY) % DAY) / MIN)
    const shifted = wall + 6 * HOUR // 18:00 NY → 00:00 of the next trading day
    dayKey[i] = Math.floor(shifted / DAY)
    weekKey[i] = Math.floor((shifted - 4 * DAY) / WEEK) // weeks start Monday (1970-01-05)
    const d = new Date(shifted)
    monthKey[i] = d.getUTCFullYear() * 12 + d.getUTCMonth()
  }

  const days = periods(candles, dayKey)
  const intraday = tfMs < DAY
  const sessionsOn = tfMs <= HOUR

  const zoneShapes: IndicatorShape[] = []
  const profileShapes: IndicatorShape[] = []
  const sessionBoxes: IndicatorShape[] = []
  const sessionLines: IndicatorShape[] = []
  const levelShapes: IndicatorShape[] = []
  const legend: { color: string; value: string }[] = []

  // ---- sell / buy zones from the prior day's range
  let zoneNow: { sellBottom: number; buyTop: number; eq: number } | null = null
  if (intraday) {
    // days[0] may be partial, so a zone needs a complete prior day (index ≥ 1)
    for (let k = Math.max(2, days.length - o.zoneDays); k < days.length; k++) {
      const prev = days[k - 1]
      const day = days[k]
      const range = prev.hi - prev.lo
      if (range <= 0) continue
      const isLast = k === days.length - 1
      const x1 = day.start - 0.5
      const x2 = isLast ? null : day.end + 0.5
      const sellBottom = prev.hi - range * o.zonePct
      const buyTop = prev.lo + range * o.zonePct
      const eq = prev.lo + range / 2
      zoneShapes.push(
        {
          type: 'box', x1, x2, yTop: prev.hi, yBottom: sellBottom,
          fill: `rgba(${C.sell},0.13)`, label: 'SELL ZONE', labelColor: `rgba(${C.sell},0.95)`,
        },
        {
          type: 'box', x1, x2, yTop: buyTop, yBottom: prev.lo,
          fill: `rgba(${C.buy},0.11)`, label: 'BUY ZONE', labelColor: `rgba(${C.buy},0.95)`,
        },
        { type: 'line', x1, x2, y1: eq, y2: eq, color: C.eq, dash: [2, 4] },
      )
      if (isLast) zoneNow = { sellBottom, buyTop, eq }
    }
  }

  // ---- per-day volume profiles
  if (sessionsOn) {
    const typicalLen = Math.round(DAY / tfMs)
    const first = days.length > 1 ? Math.max(1, days.length - o.vpCount) : 0
    for (let k = first; k < days.length; k++) {
      const isLast = k === days.length - 1
      const day = days[k]
      const len = day.end - day.start + 1
      const span = isLast ? Math.max(len, k > 0 ? days[k - 1].end - days[k - 1].start + 1 : typicalLen) : len
      profileShapes.push(...volumeProfile(candles, day, span, isLast, o))
    }
  }

  // ---- session ranges and their highs / lows
  let activeSession: SessionDef | null = null
  if (sessionsOn) {
    const lastDay = dayKey[n - 1]
    for (const s of SESSIONS) {
      let run: { x1: number; x2: number; hi: number; lo: number } | null = null
      const runs: { x1: number; x2: number; hi: number; lo: number }[] = []
      for (let i = 0; i < n; i++) {
        const inSess = minute[i] >= s.start && minute[i] < s.end
        if (inSess) {
          if (!run) {
            run = { x1: i, x2: i, hi: candles[i].high, lo: candles[i].low }
            runs.push(run)
          } else {
            run.x2 = i
            run.hi = Math.max(run.hi, candles[i].high)
            run.lo = Math.min(run.lo, candles[i].low)
          }
        } else {
          run = null
        }
      }
      if (run && run.x2 === n - 1) activeSession = s

      for (const r of runs) {
        if (lastDay - dayKey[r.x1] >= o.sessionDays) continue
        const open = r.x2 === n - 1
        sessionBoxes.push({
          type: 'box', x1: r.x1 - 0.5, x2: r.x2 + 0.5, yTop: r.hi, yBottom: r.lo,
          fill: `rgba(${s.rgb},0.08)`, stroke: `rgba(${s.rgb},0.35)`,
        })
        sessionLines.push(
          sessionLevel(candles, s, r.x1, r.x2, r.hi, true, open),
          sessionLevel(candles, s, r.x1, r.x2, r.lo, false, open),
        )
      }
    }
  }

  // ---- previous day / week / month levels
  {
    const kinds: { rank: number; name: string; keys: number[]; len: number }[] = [
      { rank: 0, name: 'Day', keys: dayKey, len: DAY },
      { rank: 1, name: 'Week', keys: weekKey, len: WEEK },
      { rank: 2, name: 'Month', keys: monthKey, len: 28 * DAY },
    ]
    const levels: { price: number; rank: number; name: string; high: boolean; x1: number }[] = []
    for (const k of kinds) {
      if (tfMs >= k.len) continue
      const ps = k.rank === 0 ? days : periods(candles, k.keys)
      if (ps.length < 3) continue // the prior period must be complete (ps[0] may be partial)
      const prev = ps[ps.length - 2]
      const x1 = ps[ps.length - 1].start - 0.5
      levels.push({ price: prev.hi, rank: k.rank, name: k.name, high: true, x1 })
      levels.push({ price: prev.lo, rank: k.rank, name: k.name, high: false, x1 })
    }
    levels.sort((a, b) => a.price - b.price)
    for (let i = 0; i < levels.length; ) {
      const first = levels[i]
      let j = i
      while (j < levels.length && levels[j].price - first.price <= first.price * o.mergeTol) j++
      const group = levels.slice(i, j)
      const names = [...group].sort((a, b) => a.rank - b.rank).map((l) => l.name)
      const side = group.every((l) => l.high) ? ' High' : group.every((l) => !l.high) ? ' Low' : ''
      group.forEach((l, gi) => {
        levelShapes.push({
          type: 'line', x1: l.x1, x2: null, y1: l.price, y2: l.price,
          color: C.level, width: l.rank === 2 ? 2 : 1, dash: l.rank === 1 ? [6, 4] : undefined,
          label: gi === 0 ? `Prev ${[...new Set(names)].join(' / ')}${side}` : undefined,
          labelColor: C.levelText,
        })
      })
      i = j
    }
  }

  // ---- VWAP anchored to each trading day (gap at each new day)
  const vwap: (number | null)[] = new Array(n).fill(null)
  if (intraday) {
    let pv = 0
    let vol = 0
    for (let i = 0; i < n; i++) {
      const c = candles[i]
      if (i === 0 || dayKey[i] !== dayKey[i - 1]) {
        pv = 0
        vol = 0
      }
      pv += ((c.high + c.low + c.close) / 3) * c.volume
      vol += c.volume
      const newDay = i > 0 && dayKey[i] !== dayKey[i - 1]
      vwap[i] = vol > 0 && !newDay ? pv / vol : null
    }
  }

  // ---- legend: where we are right now
  if (sessionsOn) {
    legend.push(
      activeSession
        ? { color: `rgb(${activeSession.rgb})`, value: activeSession.name }
        : { color: C.muted, value: 'Off-session' },
    )
  }
  if (zoneNow) {
    const px = candles[n - 1].close
    legend.push(
      px >= zoneNow.sellBottom
        ? { color: `rgb(${C.sell})`, value: 'Sell zone' }
        : px <= zoneNow.buyTop
          ? { color: `rgb(${C.buy})`, value: 'Buy zone' }
          : px >= zoneNow.eq
            ? { color: `rgba(${C.sell},0.75)`, value: 'Premium' }
            : { color: `rgba(${C.buy},0.75)`, value: 'Discount' },
    )
  }
  const lastVwap = vwap[n - 1] ?? vwap[n - 2]
  if (lastVwap !== null && lastVwap !== undefined) legend.push({ color: C.vwap, value: `VWAP ${formatPrice(lastVwap)}` })
  if (legend.length === 0) legend.push({ color: C.muted, value: '—' })

  return {
    plots: intraday ? [{ key: 'vwap', color: C.vwap, style: 'line', width: 1.5, values: vwap }] : [],
    // faint areas first, then ranges, then lines on top
    shapes: [...zoneShapes, ...profileShapes, ...sessionBoxes, ...levelShapes, ...sessionLines],
    legend,
  }
}

/**
 * A session high or low, drawn from the session open and extended right
 * until a later candle trades through it. Swept levels stop at the sweep and fade.
 */
function sessionLevel(
  candles: Candle[],
  s: SessionDef,
  x1: number,
  x2: number,
  price: number,
  high: boolean,
  open: boolean,
): ShapeLine {
  const label = `${s.name} ${high ? 'High' : 'Low'}`
  const base = { type: 'line' as const, x1: x1 - 0.5, y1: price, y2: price, label, labelPos: 'start' as const, labelSide: high ? ('above' as const) : ('below' as const) }
  if (open) {
    return { ...base, x2: x2 + 0.5, color: `rgba(${s.rgb},0.9)`, labelColor: `rgba(${s.rgb},1)` }
  }
  for (let j = x2 + 1; j < candles.length; j++) {
    if (high ? candles[j].high > price : candles[j].low < price) {
      return { ...base, x2: j, color: `rgba(${s.rgb},0.35)`, labelColor: `rgba(${s.rgb},0.55)`, dash: [4, 4] }
    }
  }
  return { ...base, x2: null, color: `rgba(${s.rgb},0.9)`, labelColor: `rgba(${s.rgb},1)`, dash: [4, 4] }
}

/**
 * One day's volume profile, anchored at the day's first candle. Each candle's
 * volume is spread across the price rows its range covers; up candles count as
 * buy volume, down candles as sell volume.
 */
function volumeProfile(candles: Candle[], day: Period, span: number, isLast: boolean, o: SessionMapOptions): IndicatorShape[] {
  const rows = o.vpRows
  const step = (day.hi - day.lo) / rows
  if (!(step > 0)) return []
  const buy = new Array(rows).fill(0)
  const sell = new Array(rows).fill(0)
  for (let i = day.start; i <= day.end; i++) {
    const c = candles[i]
    const up = c.close >= c.open
    const r1 = Math.max(0, Math.min(rows - 1, Math.floor((c.low - day.lo) / step)))
    const r2 = Math.max(0, Math.min(rows - 1, Math.floor((c.high - day.lo) / step)))
    const h = c.high - c.low
    for (let r = r1; r <= r2; r++) {
      let share = c.volume / (r2 - r1 + 1)
      if (h > 0) {
        const rLo = day.lo + r * step
        share = (c.volume * Math.max(0, Math.min(c.high, rLo + step) - Math.max(c.low, rLo))) / h
      }
      if (up) buy[r] += share
      else sell[r] += share
    }
  }
  const tot = buy.map((b, r) => b + sell[r])
  let poc = 0
  let sum = 0
  for (let r = 0; r < rows; r++) {
    sum += tot[r]
    if (tot[r] > tot[poc]) poc = r
  }
  const maxV = tot[poc]
  if (!(maxV > 0)) return []

  // value area: grow outward from the POC until it holds the target share
  let vaLo = poc
  let vaHi = poc
  let vaV = tot[poc]
  while (vaV < sum * o.vpValueArea && (vaLo > 0 || vaHi < rows - 1)) {
    const upV = vaHi < rows - 1 ? tot[vaHi + 1] : -1
    const dnV = vaLo > 0 ? tot[vaLo - 1] : -1
    if (upV >= dnV) vaV += tot[++vaHi]
    else vaV += tot[--vaLo]
  }

  const out: IndicatorShape[] = []
  const x0 = day.start - 0.5
  const maxW = span * o.vpWidth
  for (let r = 0; r < rows; r++) {
    if (tot[r] <= 0) continue
    const inVA = r >= vaLo && r <= vaHi
    const yBottom = day.lo + r * step
    const yTop = yBottom + step
    const wB = (buy[r] / maxV) * maxW
    const wS = (sell[r] / maxV) * maxW
    if (wB > 0) out.push({ type: 'box', x1: x0, x2: x0 + wB, yTop, yBottom, fill: `rgba(${C.buy},${inVA ? 0.3 : 0.12})` })
    if (wS > 0) out.push({ type: 'box', x1: x0 + wB, x2: x0 + wB + wS, yTop, yBottom, fill: `rgba(${C.sell},${inVA ? 0.3 : 0.12})` })
  }
  const pocY = day.lo + (poc + 0.5) * step
  out.push({ type: 'line', x1: x0, x2: isLast ? null : day.end + 0.5, y1: pocY, y2: pocY, color: C.poc, width: 1 })
  return out
}
