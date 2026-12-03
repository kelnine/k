import type { Candle } from '../../data/types'

// ---------------------------------------------------------------- math

/** Wilder ATR; the first `n` bars use a running mean so early bars still get a value. */
export function atrSeries(c: Candle[], n = 14): number[] {
  const out = new Array<number>(c.length).fill(0)
  let prev = 0
  for (let i = 0; i < c.length; i++) {
    const tr =
      i === 0
        ? c[i].high - c[i].low
        : Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close))
    prev = i < n ? (prev * i + tr) / (i + 1) : (prev * (n - 1) + tr) / n
    out[i] = prev
  }
  return out
}

export function emaSeries(values: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null)
  const k = 2 / (n + 1)
  let prev: number | null = null
  let seed = 0
  for (let i = 0; i < values.length; i++) {
    if (prev === null) {
      seed += values[i]
      if (i === n - 1) prev = seed / n
    } else {
      prev = values[i] * k + prev * (1 - k)
    }
    out[i] = prev
  }
  return out
}

/** Smallest positive gap between the first candles = bar duration. */
export function barMs(c: Candle[], fallback: number): number {
  let best = Infinity
  for (let i = 1; i < Math.min(c.length, 60); i++) {
    const d = c[i].time - c[i - 1].time
    if (d > 0 && d < best) best = d
  }
  return isFinite(best) ? best : fallback
}

/**
 * Pivot test at bar `i` with `L` bars on each side. Only valid once bar
 * `i + L` has closed — callers must not use the result before then.
 */
export function pivotAt(c: Candle[], i: number, L: number): { high: boolean; low: boolean } {
  let high = true
  let low = true
  for (let k = 1; k <= L && (high || low); k++) {
    if (!(c[i].high > c[i - k].high && c[i].high >= c[i + k].high)) high = false
    if (!(c[i].low < c[i - k].low && c[i].low <= c[i + k].low)) low = false
  }
  return { high, low }
}

// ---------------------------------------------------------------- higher timeframe

/**
 * Closed higher-timeframe candles: the fetched HTF history, extended with
 * buckets aggregated from the chart's own candles. Only buckets that are
 * fully covered and finished by `now` are kept, so nothing still forming can
 * leak into the analysis.
 */
export function buildHtf(
  chart: Candle[],
  chartMs: number,
  fetched: Candle[] | undefined,
  htfMs: number,
  now: number,
): Candle[] {
  const out: Candle[] = []
  if (fetched) {
    for (const c of fetched) {
      if (c.time + htfMs > now) continue
      if (out.length && c.time <= out[out.length - 1].time) continue
      out.push(c)
    }
  }
  const lastFetched = out.length ? out[out.length - 1].time : -Infinity
  let cur: Candle | null = null
  let first = 0
  let last = 0
  const flush = () => {
    // complete = starts at the bucket open and its final chart bar has closed
    if (cur && first === cur.time && last + chartMs >= cur.time + htfMs && cur.time + htfMs <= now) out.push(cur)
  }
  for (const c of chart) {
    const bucket = Math.floor(c.time / htfMs) * htfMs
    if (bucket <= lastFetched) continue
    if (!cur || cur.time !== bucket) {
      flush()
      cur = { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }
      first = c.time
    } else {
      cur.high = Math.max(cur.high, c.high)
      cur.low = Math.min(cur.low, c.low)
      cur.close = c.close
      cur.volume += c.volume
    }
    last = c.time
  }
  flush()
  return out
}

// ---------------------------------------------------------------- time

export const NY = 'America/New_York'

/** Local minute-of-day and trading-day number in `tz` (DST-aware, cached per hour). */
export function makeClock(tz: string, dayStartMin: number) {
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
  const offset = (ms: number): number => {
    const hour = Math.floor(ms / 3_600_000)
    let off = cache.get(hour)
    if (off === undefined) {
      const at = hour * 3_600_000
      const p: Record<string, number> = {}
      for (const part of fmt.formatToParts(new Date(at))) if (part.type !== 'literal') p[part.type] = Number(part.value)
      off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at
      cache.set(hour, off)
    }
    return off
  }
  return (ms: number) => {
    const minute = Math.floor((ms + offset(ms)) / 60_000)
    return {
      minuteOfDay: ((minute % 1440) + 1440) % 1440,
      day: Math.floor((minute - dayStartMin) / 1440),
    }
  }
}

export interface SessionDef {
  key: 'asia' | 'london' | 'nyam' | 'nypm'
  label: string
  start: number
  end: number
}

export const SESSIONS: SessionDef[] = [
  { key: 'asia', label: 'ASIA', start: 20 * 60, end: 24 * 60 },
  { key: 'london', label: 'LDN', start: 2 * 60, end: 5 * 60 },
  { key: 'nyam', label: 'NYAM', start: 9 * 60 + 30, end: 11 * 60 },
  { key: 'nypm', label: 'NYPM', start: 13 * 60 + 30, end: 16 * 60 },
]

export const SESSION_NAMES: Record<SessionDef['key'], string> = {
  asia: 'Asia',
  london: 'London',
  nyam: 'New York AM',
  nypm: 'New York PM',
}

export function inSession(m: number, s: SessionDef): boolean {
  return s.start < s.end ? m >= s.start && m < s.end : m >= s.start || m < s.end
}
