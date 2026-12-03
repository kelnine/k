import type { Candle, Timeframe } from '../../data/types'
import type { Z2ZOptions } from './options'
import { atrSeries, pivotAt } from './series'

/**
 * Higher-timeframe analysis: supply / demand zones, HTF swing levels and HTF
 * structure bias. Everything decided at HTF bar j uses only HTF bars 0..j, and
 * each result carries `readyTime` = the close time of the HTF bar that
 * produced it. The chart loop only applies a result once a chart bar has
 * closed at or after that time, so there is no lookahead.
 *
 * Zone recipe (a transparent approximation of supply/demand):
 *   1. Displacement — up to 3 same-colour candles whose combined move is at
 *      least `zoneDispAtr` × HTF ATR, closing in the strong half of its range.
 *   2. Base — the last opposite-colour candle before that leg (else the candle
 *      just before it). Demand = base high → lowest low of base..leg start
 *      (supply mirrored), capped at `zoneMaxHeightAtr` × HTF ATR.
 *   3. Qualification — the leg broke the last confirmed HTF swing (BOS), now
 *      or within `zoneBosBars`, and/or the base swept the prior swing low/high
 *      (liquidity), per `zoneRequire`.
 */

export interface Zone {
  id: number
  tf: Timeframe
  /** 1 = demand (BUY ZONE), -1 = supply (SELL ZONE) */
  dir: 1 | -1
  top: number
  bottom: number
  originTime: number
  readyTime: number
  reason: 'BOS' | 'sweep' | 'displacement'
  /** close time of the HTF bar that closed beyond the zone (htfClose mode) */
  htfBreakTime: number | null
}

export interface HtfSwing {
  kind: 'H' | 'L'
  price: number
  originTime: number
  readyTime: number
}

export interface HtfAnalysis {
  tf: Timeframe
  ms: number
  zones: Zone[]
  swings: HtfSwing[]
  /** bias changes in time order */
  trend: { readyTime: number; trend: 1 | -1 }[]
}

const PIVOT = 2

let zoneSeq = 1

export function analyzeHtf(H: Candle[], tf: Timeframe, ms: number, o: Z2ZOptions): HtfAnalysis {
  const zones: Zone[] = []
  const swings: HtfSwing[] = []
  const trend: HtfAnalysis['trend'] = []
  const m = H.length
  if (m < PIVOT * 2 + 3) return { tf, ms, zones, swings, trend }

  const atr = atrSeries(H, 14)
  const highs: { idx: number; price: number }[] = []
  const lows: { idx: number; price: number }[] = []
  let crossedH = true
  let crossedL = true
  let lastTrend = 0
  let lastBullK = -1
  let lastBearK = -1
  const pending: { z: Zone; ref: number; expires: number }[] = []
  const live: Zone[] = [] // ready, not yet broken on an HTF close

  const lastBefore = (arr: { idx: number; price: number }[], idx: number) => {
    for (let q = arr.length - 1; q >= 0; q--) if (arr[q].idx < idx) return arr[q]
    return null
  }

  for (let j = 0; j < m; j++) {
    const c = H[j]
    const ready = c.time + ms
    const a = atr[j] || c.high - c.low

    // ---- swings confirmed now (pivot at j - PIVOT)
    const i = j - PIVOT
    if (i >= PIVOT) {
      const p = pivotAt(H, i, PIVOT)
      if (p.high) {
        highs.push({ idx: i, price: H[i].high })
        swings.push({ kind: 'H', price: H[i].high, originTime: H[i].time, readyTime: ready })
        crossedH = false
      }
      if (p.low) {
        lows.push({ idx: i, price: H[i].low })
        swings.push({ kind: 'L', price: H[i].low, originTime: H[i].time, readyTime: ready })
        crossedL = false
      }
    }

    // ---- HTF structure (bias)
    const sh = highs[highs.length - 1]
    const sl = lows[lows.length - 1]
    if (sh && !crossedH && c.close > sh.price) {
      crossedH = true
      if (lastTrend !== 1) trend.push({ readyTime: ready, trend: 1 })
      lastTrend = 1
    }
    if (sl && !crossedL && c.close < sl.price) {
      crossedL = true
      if (lastTrend !== -1) trend.push({ readyTime: ready, trend: -1 })
      lastTrend = -1
    }

    // ---- zones waiting for their BOS
    for (let q = pending.length - 1; q >= 0; q--) {
      const p = pending[q]
      const d = p.z.dir
      const broken = d === 1 ? c.close < p.z.bottom : c.close > p.z.top
      if (broken || j > p.expires) {
        pending.splice(q, 1)
      } else if ((c.close - p.ref) * d > 0) {
        p.z.readyTime = ready
        p.z.reason = 'BOS'
        zones.push(p.z)
        live.push(p.z)
        pending.splice(q, 1)
      }
    }

    // ---- HTF-close invalidation of live zones
    const buf = o.zoneBreakAtr * a
    for (let q = live.length - 1; q >= 0; q--) {
      const z = live[q]
      if (z.readyTime >= ready) continue
      if (z.dir === 1 ? c.close < z.bottom - buf : c.close > z.top + buf) {
        z.htfBreakTime = ready
        live.splice(q, 1)
      }
    }

    // ---- new displacement legs → candidate zones
    for (const d of [1, -1] as const) {
      const isDir = (k: number) => (H[k].close - H[k].open) * d > 0
      if (!isDir(j)) continue
      let k = j
      while (k - 1 >= 0 && j - (k - 1) < 3 && isDir(k - 1)) k--
      if (k === (d === 1 ? lastBullK : lastBearK)) continue // same leg already used
      const leg = (c.close - H[k].open) * d
      const range = c.high - c.low
      const strong = range > 0 && (d === 1 ? c.close - c.low : c.high - c.close) >= 0.5 * range
      if (!(leg >= o.zoneDispAtr * a && strong)) continue
      if (d === 1) lastBullK = k
      else lastBearK = k

      let b = k - 1
      for (let q = k - 1; q >= Math.max(0, k - 3); q--) {
        if ((H[q].close - H[q].open) * d < 0) {
          b = q
          break
        }
      }
      if (b < 0) continue

      let distal = d === 1 ? Infinity : -Infinity
      for (let q = b; q <= k; q++) distal = d === 1 ? Math.min(distal, H[q].low) : Math.max(distal, H[q].high)
      let proximal = d === 1 ? H[b].high : H[b].low
      const cap = o.zoneMaxHeightAtr * a
      if (Math.abs(proximal - distal) > cap) proximal = distal + d * cap
      if ((proximal - distal) * d <= 0) continue

      // liquidity: the base ran the previous swing on its side
      const prevSwing = d === 1 ? lastBefore(lows, b) : lastBefore(highs, b)
      const sweep = !!prevSwing && (distal - prevSwing.price) * d < 0
      // structure: the leg closed beyond the last swing on the other side
      const ref = d === 1 ? lastBefore(highs, k) : lastBefore(lows, k)
      let bos = false
      if (ref) for (let q = k; q <= j; q++) if ((H[q].close - ref.price) * d > 0) bos = true

      const z: Zone = {
        id: zoneSeq++,
        tf,
        dir: d,
        top: Math.max(proximal, distal),
        bottom: Math.min(proximal, distal),
        originTime: H[b].time,
        readyTime: ready,
        reason: bos ? 'BOS' : sweep ? 'sweep' : 'displacement',
        htfBreakTime: null,
      }
      const qualified =
        o.zoneRequire === 'displacement' || bos || (o.zoneRequire === 'bosOrSweep' && sweep)
      if (qualified) {
        zones.push(z)
        live.push(z)
      } else if (ref) {
        pending.push({ z, ref: ref.price, expires: j + o.zoneBosBars })
      }
    }
  }

  zones.sort((x, y) => x.readyTime - y.readyTime)
  return { tf, ms, zones, swings, trend }
}
