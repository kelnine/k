import type { Candle } from '../../data/types'

/**
 * Fixed-range volume profile over candles [from, to].
 *
 * Each candle's volume is spread evenly across the price rows its range
 * covers. The buy/sell split uses the feed's real taker-buy volume when every
 * candle in the range has it; otherwise it is ESTIMATED from where the candle
 * closed inside its range (close near the high ≈ buyers in control), and
 * `estimated` is set so the chart can say so.
 */

export interface Profile {
  from: number
  to: number
  lo: number
  hi: number
  rowH: number
  buy: number[]
  sell: number[]
  pocRow: number
  poc: number
  vah: number
  val: number
  vaLoRow: number
  vaHiRow: number
  estimated: boolean
}

export function computeProfile(c: Candle[], from: number, to: number, rows: number, vaPct: number): Profile | null {
  if (to - from < 5) return null
  let lo = Infinity
  let hi = -Infinity
  let real = true
  for (let i = from; i <= to; i++) {
    lo = Math.min(lo, c[i].low)
    hi = Math.max(hi, c[i].high)
    if (c[i].buyVolume === undefined) real = false
  }
  if (!(hi > lo)) return null
  const rowH = (hi - lo) / rows
  const buy = new Array<number>(rows).fill(0)
  const sell = new Array<number>(rows).fill(0)

  for (let i = from; i <= to; i++) {
    const k = c[i]
    if (!(k.volume > 0)) continue
    const range = k.high - k.low
    const buyShare = real
      ? Math.min(1, Math.max(0, (k.buyVolume ?? 0) / k.volume))
      : range > 0
        ? (k.close - k.low) / range
        : 0.5
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor((k.low - lo) / rowH)))
    const r1 = Math.max(0, Math.min(rows - 1, Math.floor((k.high - lo) / rowH)))
    const per = k.volume / (r1 - r0 + 1)
    for (let r = r0; r <= r1; r++) {
      buy[r] += per * buyShare
      sell[r] += per * (1 - buyShare)
    }
  }

  const tot = buy.map((b, r) => b + sell[r])
  let pocRow = 0
  for (let r = 1; r < rows; r++) if (tot[r] > tot[pocRow]) pocRow = r
  const total = tot.reduce((s, v) => s + v, 0)
  if (!(total > 0)) return null // no volume on this feed
  let acc = tot[pocRow]
  let a = pocRow
  let b = pocRow
  while (acc < (total * vaPct) / 100 && (a > 0 || b < rows - 1)) {
    const down = a > 0 ? tot[a - 1] : -1
    const up = b < rows - 1 ? tot[b + 1] : -1
    if (up >= down) acc += tot[++b]
    else acc += tot[--a]
  }

  return {
    from,
    to,
    lo,
    hi,
    rowH,
    buy,
    sell,
    pocRow,
    poc: lo + (pocRow + 0.5) * rowH,
    vah: lo + (b + 1) * rowH,
    val: lo + a * rowH,
    vaLoRow: a,
    vaHiRow: b,
    estimated: !real,
  }
}
