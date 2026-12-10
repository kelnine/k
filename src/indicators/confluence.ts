import type { Candle, Timeframe } from '../data/types'
import { TF_MS } from '../data/types'
import type { IndicatorDef, IndicatorResult, IndicatorShape } from './index'

/**
 * Breakout Confluence — a KCharts port of the "Combined Breakout Confluence v1.1"
 * Pine Script indicator.
 *
 * One bar-close workflow:
 *   1) horizontal volatility channels are the primary breakout trigger;
 *   2) anchored OLS regression supplies directional context;
 *   3) chart CISD, swing structure and confirmed HTF / MTF CISD add structure;
 *   4) OHLCV-estimated flow, volume, RSI, ANOVA, sweeps and displacement add participation;
 *   5) momentum supply / demand zones (chart + MTF + HTF) add location and retest context.
 * A breakout arms a setup; it becomes a LONG / SHORT signal once the weighted
 * confluence score reaches the minimum inside the confirmation window.
 * The score is a CONFLUENCE SCORE, not a win probability.
 *
 * Differences from the Pine original:
 *   • HTF / MTF state comes from resampling the loaded chart candles (no
 *     request.security), using only the last COMPLETED higher-timeframe bar,
 *     which matches the original's lookahead_on + [1] non-repainting request.
 *     The higher timeframe therefore only sees as much history as the chart has loaded.
 *   • SMT (needs a second symbol) and the rolling volume profile are not ported;
 *     both were off by default in the original.
 *   • The dashboard is the legend read-out; bar tinting is not drawn.
 */

export type StopMode = 'ATR' | 'Broken channel edge' | 'Far channel edge'
export type TargetMode = 'ATR step' | 'R multiple'

export interface ConfluenceWeights {
  base: number
  reg: number
  cisd: number
  swing: number
  htf: number
  mtf: number
  flow: number
  volume: number
  rsi: number
  variance: number
  sweep: number
  disp: number
  supplyDemand: number
}

export interface ConfluenceOptions {
  // 1. signal engine
  confirmedOnly: boolean
  confirmWindow: number
  minScore: number
  cooldown: number
  cancelOnReentry: boolean
  showSetupMarks: boolean
  showSignals: boolean
  // 2. primary breakout channel
  showChannels: boolean
  nested: boolean
  strongClose: boolean
  normLen: number
  boxLen: number
  minDuration: number
  maxActiveChannels: number
  channelHistory: number
  // 3. anchored regression
  useReg: boolean
  showReg: boolean
  regLeft: number
  regRight: number
  regMaxBars: number
  regWidth: number
  // 4. structure / CISD
  useCisd: boolean
  useSwing: boolean
  showCisd: boolean
  showSwings: boolean
  showPivots: boolean
  showStructureBreaks: boolean
  swingLen: number
  signalPivotLen: number
  minRun: number
  maxActiveZones: number
  zoneHistory: number
  // 5. confirmed higher timeframes
  useHtf: boolean
  useMtf: boolean
  blockHtfConflict: boolean
  htfTf: Timeframe
  mtfTf: Timeframe
  // 6. estimated flow / momentum
  useFlow: boolean
  useVolume: boolean
  useRsi: boolean
  useVariance: boolean
  useSweep: boolean
  useDisp: boolean
  showSweeps: boolean
  showDisp: boolean
  domLen: number
  domThreshold: number
  volLen: number
  rsiLen: number
  anovaLen: number
  anovaZ: number
  eventMemory: number
  atrLen: number
  dispMult: number
  // 8. supply / demand
  useSupplyDemand: boolean
  showSupplyDemand: boolean
  showSdRetests: boolean
  showSdBreaks: boolean
  sdMomentumSpan: number
  sdMomentumCount: number
  sdBodyMult: number
  sdMinGap: number
  sdMinAge: number
  sdMaxAtr: number
  sdInvalidation: 'Close' | 'Wick'
  sdMemory: number
  // 10. weights
  weights: ConfluenceWeights
  // 11. targets / risk map
  showTargets: boolean
  stopMode: StopMode
  stopAtr: number
  edgeBuffer: number
  targetMode: TargetMode
  targetAtr: number
  targetR: number
  targetCount: number
  projectionBars: number
  targetHistory: number
  // 12. display
  bullColor: string
  bearColor: string
  structColor: string
  showSignalLabels: boolean
}

export const CONFLUENCE_DEFAULTS: ConfluenceOptions = {
  confirmedOnly: true,
  confirmWindow: 3,
  minScore: 65,
  cooldown: 5,
  cancelOnReentry: true,
  showSetupMarks: true,
  showSignals: true,

  showChannels: true,
  nested: false,
  strongClose: true,
  normLen: 100,
  boxLen: 14,
  minDuration: 10,
  maxActiveChannels: 10,
  channelHistory: 12,

  useReg: true,
  showReg: true,
  regLeft: 5,
  regRight: 5,
  regMaxBars: 300,
  regWidth: 2,

  useCisd: true,
  useSwing: true,
  showCisd: true,
  showSwings: true,
  showPivots: false,
  showStructureBreaks: false,
  swingLen: 5,
  signalPivotLen: 10,
  minRun: 2,
  maxActiveZones: 6,
  zoneHistory: 15,

  useHtf: true,
  useMtf: true,
  blockHtfConflict: false,
  htfTf: '1d',
  mtfTf: '1h',

  useFlow: true,
  useVolume: true,
  useRsi: true,
  useVariance: false,
  useSweep: true,
  useDisp: true,
  showSweeps: true,
  showDisp: true,
  domLen: 60,
  domThreshold: 55,
  volLen: 20,
  rsiLen: 14,
  anovaLen: 14,
  anovaZ: 1.5,
  eventMemory: 5,
  atrLen: 14,
  dispMult: 1.6,

  useSupplyDemand: true,
  showSupplyDemand: true,
  showSdRetests: true,
  showSdBreaks: false,
  sdMomentumSpan: 4,
  sdMomentumCount: 4,
  sdBodyMult: 0.5,
  sdMinGap: 5,
  sdMinAge: 10,
  sdMaxAtr: 1.5,
  sdInvalidation: 'Close',
  sdMemory: 5,

  weights: {
    base: 20,
    reg: 12,
    cisd: 12,
    swing: 8,
    htf: 10,
    mtf: 6,
    flow: 8,
    volume: 5,
    rsi: 5,
    variance: 4,
    sweep: 5,
    disp: 5,
    supplyDemand: 8,
  },

  showTargets: true,
  stopMode: 'ATR',
  stopAtr: 1.25,
  edgeBuffer: 0.25,
  targetMode: 'ATR step',
  targetAtr: 1.5,
  targetR: 1,
  targetCount: 3,
  projectionBars: 40,
  targetHistory: 8,

  bullColor: '#19c795',
  bearColor: '#ef5b45',
  structColor: '#4f7cff',
  showSignalLabels: true,
}

/** A confirmed LONG / SHORT signal with its risk map, for reuse outside the chart (e.g. the bot). */
export interface ConfluenceSignal {
  index: number
  time: number
  side: 'long' | 'short'
  score: number
  factors: number
  enabledFactors: number
  entry: number
  stop: number
  targets: number[]
}

export interface ConfluenceRun {
  shapes: IndicatorShape[]
  legend: { color: string; value: string }[]
  signals: ConfluenceSignal[]
  bullScore: number[]
  bearScore: number[]
}

// ============================================================================
// series helpers (NaN plays the role of Pine's na)
// ============================================================================

const ok = (v: number): boolean => Number.isFinite(v)

function rollingSum(src: number[], len: number): number[] {
  const out = new Array<number>(src.length).fill(NaN)
  let sum = 0
  let bad = 0
  for (let i = 0; i < src.length; i++) {
    if (ok(src[i])) sum += src[i]
    else bad++
    if (i >= len) {
      if (ok(src[i - len])) sum -= src[i - len]
      else bad--
    }
    if (i >= len - 1 && bad === 0) out[i] = sum
  }
  return out
}

function sma(src: number[], len: number): number[] {
  return rollingSum(src, len).map((v) => v / len)
}

/** Pine's ta.rma: seeded with the SMA of the first `len` valid values. */
function rma(src: number[], len: number): number[] {
  const out = new Array<number>(src.length).fill(NaN)
  let prev = NaN
  let seed = 0
  let count = 0
  for (let i = 0; i < src.length; i++) {
    const v = src[i]
    if (!ok(v)) continue
    if (!ok(prev)) {
      seed += v
      count++
      if (count === len) prev = seed / len
    } else {
      prev = (prev * (len - 1) + v) / len
    }
    out[i] = prev
  }
  return out
}

function atr(c: Candle[], len: number): number[] {
  const tr = c.map((k, i) =>
    i === 0
      ? k.high - k.low
      : Math.max(k.high - k.low, Math.abs(k.high - c[i - 1].close), Math.abs(k.low - c[i - 1].close)),
  )
  return rma(tr, len)
}

function rsi(src: number[], len: number): number[] {
  const up = src.map((v, i) => (i === 0 ? NaN : Math.max(v - src[i - 1], 0)))
  const dn = src.map((v, i) => (i === 0 ? NaN : Math.max(src[i - 1] - v, 0)))
  const ru = rma(up, len)
  const rd = rma(dn, len)
  return ru.map((u, i) => {
    const d = rd[i]
    if (!ok(u) || !ok(d)) return NaN
    return d === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / d)
  })
}

/** Rolling variance; biased = population (Pine's ta.stdev default), unbiased = sample. */
function variance(src: number[], len: number, biased: boolean): number[] {
  const out = new Array<number>(src.length).fill(NaN)
  for (let i = len - 1; i < src.length; i++) {
    let mean = 0
    let bad = false
    for (let j = i - len + 1; j <= i; j++) {
      if (!ok(src[j])) {
        bad = true
        break
      }
      mean += src[j]
    }
    if (bad) continue
    mean /= len
    let ss = 0
    for (let j = i - len + 1; j <= i; j++) ss += (src[j] - mean) ** 2
    out[i] = ss / (biased ? len : Math.max(len - 1, 1))
  }
  return out
}

function stdev(src: number[], len: number): number[] {
  return variance(src, len, true).map(Math.sqrt)
}

function extreme(src: number[], len: number, max: boolean): number[] {
  const out = new Array<number>(src.length).fill(NaN)
  for (let i = len - 1; i < src.length; i++) {
    let best = src[i]
    for (let j = i - len + 1; j < i; j++) best = max ? Math.max(best, src[j]) : Math.min(best, src[j])
    out[i] = best
  }
  return out
}

/** Pine's ta.highestbars / ta.lowestbars: offset (<= 0) of the extreme within `len` bars. */
function extremeBars(src: number[], len: number, max: boolean): number[] {
  const out = new Array<number>(src.length).fill(NaN)
  for (let i = len - 1; i < src.length; i++) {
    let bestIdx = i
    let bad = !ok(src[i])
    for (let j = i - 1; j >= i - len + 1 && !bad; j--) {
      if (!ok(src[j])) bad = true
      else if (max ? src[j] > src[bestIdx] : src[j] < src[bestIdx]) bestIdx = j
    }
    if (!bad) out[i] = bestIdx - i
  }
  return out
}

function crossover(a: number[], b: number[], i: number): boolean {
  return i > 0 && ok(a[i]) && ok(b[i]) && ok(a[i - 1]) && ok(b[i - 1]) && a[i] > b[i] && a[i - 1] <= b[i - 1]
}

/** Value of a pivot confirmed on bar i (the pivot itself sits on bar i - right), else NaN. */
function pivots(src: number[], left: number, right: number, high: boolean): number[] {
  const out = new Array<number>(src.length).fill(NaN)
  for (let i = left + right; i < src.length; i++) {
    const p = i - right
    const v = src[p]
    let isPivot = true
    for (let k = 1; k <= left && isPivot; k++) if (!(high ? v > src[p - k] : v < src[p - k])) isPivot = false
    for (let k = 1; k <= right && isPivot; k++) if (!(high ? v >= src[p + k] : v <= src[p + k])) isPivot = false
    if (isPivot) out[i] = v
  }
  return out
}

function buyFraction(k: Candle): number {
  const range = k.high - k.low
  if (range > 0) return Math.max(0, Math.min(1, (k.close - k.low) / range))
  return k.close > k.open ? 1 : k.close < k.open ? 0 : 0.5
}

/** "#rrggbb" + Pine-style transparency (0 = opaque, 100 = invisible) → rgba(). */
function col(hex: string, transp = 0): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, 1 - transp / 100)).toFixed(3)})`
}

const FG = '#c8cdd7'
const GRAY = '#8b93a3'

function fmt(v: number): string {
  if (!ok(v)) return '—'
  const a = Math.abs(v)
  const d = a >= 1000 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 8
  return v.toFixed(d)
}

const biasText = (s: number): string => (s > 0 ? 'Bull' : s < 0 ? 'Bear' : 'Neutral')

// ============================================================================
// higher-timeframe resampling (confirmed bars only)
// ============================================================================

const DAY = 86_400_000

function bucketOf(t: number, tf: Timeframe): number {
  // Binance weeks open Monday 00:00 UTC; the epoch is a Thursday.
  return tf === '1w' ? Math.floor((t - 4 * DAY) / TF_MS['1w']) : Math.floor(t / TF_MS[tf])
}

function resample(c: Candle[], tf: Timeframe): { bars: Candle[]; map: number[] } {
  const bars: Candle[] = []
  const map: number[] = new Array(c.length)
  let key = NaN
  for (let i = 0; i < c.length; i++) {
    const k = c[i]
    const b = bucketOf(k.time, tf)
    if (b !== key) {
      key = b
      bars.push({ ...k })
    } else {
      const cur = bars[bars.length - 1]
      cur.high = Math.max(cur.high, k.high)
      cur.low = Math.min(cur.low, k.low)
      cur.close = k.close
      cur.volume += k.volume
    }
    map[i] = bars.length - 1
  }
  return { bars, map }
}

function chartTfMs(c: Candle[]): number {
  const diffs: number[] = []
  for (let i = Math.max(1, c.length - 60); i < c.length; i++) diffs.push(c[i].time - c[i - 1].time)
  if (diffs.length === 0) return 0
  diffs.sort((a, b) => a - b)
  return diffs[Math.floor(diffs.length / 2)]
}

/** Stateful CISD (f_cisdState) evaluated on every bar of a candle series. */
function cisdSeries(c: Candle[], minRun: number): number[] {
  const out: number[] = new Array(c.length)
  let state = 0
  let curDir = 0
  let curOpen = NaN
  let curLen = 0
  let lastBullOpen = NaN
  let lastBullLen = 0
  let lastBearOpen = NaN
  let lastBearLen = 0
  for (let i = 0; i < c.length; i++) {
    const k = c[i]
    const dir = k.close >= k.open ? 1 : -1
    if (dir !== curDir) {
      if (curDir === 1) {
        lastBullOpen = curOpen
        lastBullLen = curLen
      } else if (curDir === -1) {
        lastBearOpen = curOpen
        lastBearLen = curLen
      }
      curDir = dir
      curOpen = k.open
      curLen = 1
    } else {
      curLen++
    }
    if (dir === 1 && ok(lastBearOpen) && k.close > lastBearOpen) {
      if (lastBearLen >= minRun) state = 1
      lastBearOpen = NaN
    } else if (dir === -1 && ok(lastBullOpen) && k.close < lastBullOpen) {
      if (lastBullLen >= minRun) state = -1
      lastBullOpen = NaN
    }
    out[i] = state
  }
  return out
}

// ============================================================================
// momentum supply / demand engine (latest zone per side)
// ============================================================================

interface SdSeries {
  dTop: number[]
  dBot: number[]
  dStart: number[] // zone start time (ms)
  dMature: boolean[]
  dBreak: number[]
  sTop: number[]
  sBot: number[]
  sStart: number[]
  sMature: boolean[]
  sBreak: number[]
}

function emptySd(n: number): SdSeries {
  return {
    dTop: new Array(n).fill(NaN),
    dBot: new Array(n).fill(NaN),
    dStart: new Array(n).fill(NaN),
    dMature: new Array(n).fill(false),
    dBreak: new Array(n).fill(0),
    sTop: new Array(n).fill(NaN),
    sBot: new Array(n).fill(NaN),
    sStart: new Array(n).fill(NaN),
    sMature: new Array(n).fill(false),
    sBreak: new Array(n).fill(0),
  }
}

function supplyDemand(c: Candle[], o: ConfluenceOptions): SdSeries {
  const n = c.length
  const out = emptySd(n)
  const localAtr = atr(c, 20)
  const avgBody = sma(
    c.map((k) => Math.abs(k.close - k.open)),
    20,
  )
  const span = o.sdMomentumSpan
  const required = Math.min(o.sdMomentumCount, span)
  let dTop = NaN
  let dBot = NaN
  let dStart = NaN
  let dStartBar = NaN
  let dBreak = 0
  let sTop = NaN
  let sBot = NaN
  let sStart = NaN
  let sStartBar = NaN
  let sBreak = 0
  let lastD = NaN
  let lastS = NaN
  let prevBullImp = false
  let prevBearImp = false

  for (let i = 0; i < n; i++) {
    const k = c[i]
    const dInv = o.sdInvalidation === 'Wick' ? k.low : Math.min(k.open, k.close)
    const sInv = o.sdInvalidation === 'Wick' ? k.high : Math.max(k.open, k.close)
    // invalidate first so a same-bar replacement cannot hide the break event
    if (ok(dBot) && dInv < dBot) {
      dTop = dBot = dStart = dStartBar = NaN
      dBreak++
    }
    if (ok(sTop) && sInv > sTop) {
      sTop = sBot = sStart = sStartBar = NaN
      sBreak++
    }
    let bull = 0
    let bear = 0
    for (let off = 0; off < span && i - off >= 0; off++) {
      const m = c[i - off]
      if (Math.abs(m.close - m.open) >= avgBody[i - off] * o.sdBodyMult) {
        if (m.close > m.open) bull++
        else if (m.close < m.open) bear++
      }
    }
    const bullImp = bull >= required
    const bearImp = bear >= required
    if (i >= span) {
      const src = c[i - span]
      const mid = (src.high + src.low) / 2
      const half = Math.min(src.high - src.low, localAtr[i] * o.sdMaxAtr) * 0.5
      if (bullImp && bull > bear && !prevBullImp && (!ok(lastD) || i - lastD > o.sdMinGap)) {
        dTop = mid + half
        dBot = mid - half
        dStart = src.time
        dStartBar = i
        lastD = i
      } else if (bearImp && bear > bull && !prevBearImp && (!ok(lastS) || i - lastS > o.sdMinGap)) {
        sTop = mid + half
        sBot = mid - half
        sStart = src.time
        sStartBar = i
        lastS = i
      }
    }
    prevBullImp = bullImp
    prevBearImp = bearImp
    out.dTop[i] = dTop
    out.dBot[i] = dBot
    out.dStart[i] = dStart
    out.dMature[i] = ok(dStartBar) && i - dStartBar >= o.sdMinAge
    out.dBreak[i] = dBreak
    out.sTop[i] = sTop
    out.sBot[i] = sBot
    out.sStart[i] = sStart
    out.sMature[i] = ok(sStartBar) && i - sStartBar >= o.sdMinAge
    out.sBreak[i] = sBreak
  }
  return out
}

/** Map a higher-timeframe series onto chart bars using the last completed HTF bar only. */
function mapConfirmed<T>(src: T[], map: number[], fallback: T): T[] {
  return map.map((k) => (k >= 1 ? src[k - 1] : fallback))
}

function mapSd(sd: SdSeries, map: number[]): SdSeries {
  return {
    dTop: mapConfirmed(sd.dTop, map, NaN),
    dBot: mapConfirmed(sd.dBot, map, NaN),
    dStart: mapConfirmed(sd.dStart, map, NaN),
    dMature: mapConfirmed(sd.dMature, map, false),
    dBreak: mapConfirmed(sd.dBreak, map, 0),
    sTop: mapConfirmed(sd.sTop, map, NaN),
    sBot: mapConfirmed(sd.sBot, map, NaN),
    sStart: mapConfirmed(sd.sStart, map, NaN),
    sMature: mapConfirmed(sd.sMature, map, false),
    sBreak: mapConfirmed(sd.sBreak, map, 0),
  }
}

function indexAtOrAfter(c: Candle[], t: number): number {
  let lo = 0
  let hi = c.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (c[mid].time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

// ============================================================================
// main computation
// ============================================================================

interface Channel {
  left: number
  right: number
  top: number
  bottom: number
  edge: number
}

interface Zone {
  x1: number
  x2: number | null
  top: number
  bottom: number
  level: number
  dir: number
}

export function runConfluence(candles: Candle[], opts: Partial<ConfluenceOptions> = {}): ConfluenceRun {
  const o: ConfluenceOptions = {
    ...CONFLUENCE_DEFAULTS,
    ...opts,
    weights: { ...CONFLUENCE_DEFAULTS.weights, ...(opts.weights ?? {}) },
  }
  const w = o.weights
  const n = candles.length
  const shapes: IndicatorShape[] = []
  const bullScoreOut = new Array<number>(n).fill(NaN)
  const bearScoreOut = new Array<number>(n).fill(NaN)
  const signals: ConfluenceSignal[] = []
  if (n < 30) {
    return { shapes, legend: [{ color: GRAY, value: 'not enough data' }], signals, bullScore: bullScoreOut, bearScore: bearScoreOut }
  }

  const BULL = o.bullColor
  const BEAR = o.bearColor
  const STRUCT = o.structColor
  const highs = candles.map((k) => k.high)
  const lows = candles.map((k) => k.low)
  const closes = candles.map((k) => k.close)
  const gate = (i: number): boolean => !o.confirmedOnly || i < n - 1

  // ---------------------------------------------------------------- shared series
  const atrV = atr(candles, o.atrLen)
  const vol = candles.map((k) => (ok(k.volume) ? k.volume : 0))
  const volAvg = sma(vol, o.volLen)
  const rsiV = rsi(closes, o.rsiLen)
  const buyVol = candles.map((k, i) => vol[i] * buyFraction(k))
  const buySum = rollingSum(buyVol, o.domLen)
  const sellSum = rollingSum(
    buyVol.map((b, i) => vol[i] - b),
    o.domLen,
  )
  const buyPct = buySum.map((b, i) => {
    const total = (ok(b) ? b : 0) + (ok(sellSum[i]) ? sellSum[i] : 0)
    return total > 0 ? (100 * (ok(b) ? b : 0)) / total : 50
  })

  // ---------------------------------------------------------------- channel volatility states
  const chLowest = extreme(lows, o.normLen, false)
  const chHighest = extreme(highs, o.normLen, true)
  const chNorm = closes.map((c, i) => {
    const r = chHighest[i] - chLowest[i]
    return r > 0 ? (c - chLowest[i]) / r : 0.5
  })
  const chVol = stdev(chNorm, 14)
  const boxLen = Math.max(o.boxLen, 1)
  const upperState = extremeBars(chVol, o.boxLen + 1, true).map((v) => (v + o.boxLen) / boxLen)
  const lowerState = extremeBars(chVol, o.boxLen + 1, false).map((v) => (v + o.boxLen) / boxLen)

  // ---------------------------------------------------------------- pivots
  const regPH = pivots(highs, o.regLeft, o.regRight, true)
  const regPL = pivots(lows, o.regLeft, o.regRight, false)
  const sPH = pivots(highs, o.swingLen, o.swingLen, true)
  const sPL = pivots(lows, o.swingLen, o.swingLen, false)
  const mPH = o.showPivots ? pivots(highs, o.signalPivotLen, o.signalPivotLen, true) : null
  const mPL = o.showPivots ? pivots(lows, o.signalPivotLen, o.signalPivotLen, false) : null

  // ---------------------------------------------------------------- regression prefix sums
  const P1 = new Array<number>(n + 1).fill(0)
  const P2 = new Array<number>(n + 1).fill(0)
  const PJ = new Array<number>(n + 1).fill(0)
  for (let j = 0; j < n; j++) {
    P1[j + 1] = P1[j] + closes[j]
    P2[j + 1] = P2[j] + closes[j] * closes[j]
    PJ[j + 1] = PJ[j] + j * closes[j]
  }

  // ---------------------------------------------------------------- ANOVA variance regime
  const g1 = closes.map((_, i) => (i > 0 ? closes[i - 1] : NaN))
  const g2 = lows.map((_, i) => (i > 0 ? lows[i - 1] : NaN))
  const g3 = highs.map((_, i) => (i > 0 ? highs[i - 1] : NaN))
  const aL = o.anovaLen
  const a1 = sma(g1, aL)
  const a2 = sma(g2, aL)
  const a3 = sma(g3, aL)
  const v1 = variance(g1, aL, false)
  const v2 = variance(g2, aL, false)
  const v3 = variance(g3, aL, false)
  const anovaRaw = a1.map((m1, i) => {
    const m2 = a2[i]
    const m3 = a3[i]
    const tot = (m1 + m2 + m3) / 3
    const within = (v1[i] + v2[i] + v3[i]) * (aL - 1)
    const meanWithin = within / Math.max(aL * 3 - 3, 1)
    const between = (aL * ((m1 - tot) ** 2 + (m2 - tot) ** 2 + (m3 - tot) ** 2)) / 2
    if (!ok(meanWithin)) return NaN
    return meanWithin !== 0 ? between / meanWithin : 0
  })
  const anovaMean = sma(anovaRaw, aL)
  const anovaDev = stdev(anovaRaw, aL)
  const anovaZ = anovaRaw.map((r, i) => (anovaDev[i] > 0 ? (r - anovaMean[i]) / anovaDev[i] : 0))

  // ---------------------------------------------------------------- HTF / MTF (confirmed)
  const tfMs = chartTfMs(candles)
  const htfHigher = TF_MS[o.htfTf] > tfMs
  const mtfHigher = TF_MS[o.mtfTf] > tfMs
  const htf = htfHigher ? resample(candles, o.htfTf) : null
  const mtf = mtfHigher ? resample(candles, o.mtfTf) : null
  const htfCisd = htf ? mapConfirmed(cisdSeries(htf.bars, o.minRun), htf.map, 0) : new Array<number>(n).fill(0)
  const mtfCisd = mtf ? mapConfirmed(cisdSeries(mtf.bars, o.minRun), mtf.map, 0) : new Array<number>(n).fill(0)

  // ---------------------------------------------------------------- supply / demand contexts
  const sdCtx: { name: string; sd: SdSeries; tier: number }[] = [{ name: 'Chart', sd: supplyDemand(candles, o), tier: 0 }]
  if (mtf) sdCtx.push({ name: o.mtfTf.toUpperCase(), sd: mapSd(supplyDemand(mtf.bars, o), mtf.map), tier: 1 })
  if (htf) sdCtx.push({ name: o.htfTf.toUpperCase(), sd: mapSd(supplyDemand(htf.bars, o), htf.map), tier: 2 })

  const touches = (sd: SdSeries, i: number, demand: boolean): boolean => {
    const k = candles[i]
    if (demand) return sd.dMature[i] && ok(sd.dTop[i]) && k.low <= sd.dTop[i] && k.high >= sd.dBot[i]
    return sd.sMature[i] && ok(sd.sTop[i]) && k.high >= sd.sBot[i] && k.low <= sd.sTop[i]
  }
  const retests = (sd: SdSeries, i: number, demand: boolean): boolean => {
    if (i === 0 || !touches(sd, i, demand)) return false
    if (demand) return ok(sd.dStart[i - 1]) && sd.dStart[i] === sd.dStart[i - 1] && candles[i - 1].low > sd.dTop[i - 1]
    return ok(sd.sStart[i - 1]) && sd.sStart[i] === sd.sStart[i - 1] && candles[i - 1].high < sd.sBot[i - 1]
  }

  // ---------------------------------------------------------------- score bookkeeping
  const useHtfEff = o.useHtf && htfHigher
  const useMtfEff = o.useMtf && mtfHigher
  const enabled: [boolean, number][] = [
    [o.useReg, w.reg],
    [o.useCisd, w.cisd],
    [o.useSwing, w.swing],
    [useHtfEff, w.htf],
    [useMtfEff, w.mtf],
    [o.useFlow, w.flow],
    [o.useVolume, w.volume],
    [o.useRsi, w.rsi],
    [o.useVariance, w.variance],
    [o.useSweep, w.sweep],
    [o.useDisp, w.disp],
    [o.useSupplyDemand, w.supplyDemand],
  ]
  const maximumScore = enabled.reduce((s, [on, wt]) => s + (on ? wt : 0), w.base)
  const enabledFactors = enabled.reduce((s, [on]) => s + (on ? 1 : 0), 0)

  // ---------------------------------------------------------------- state
  // channels
  let chResetBar = NaN
  let active: Channel[] = []
  const chHistory: Channel[] = []
  // regression anchor
  let regAnchorBar = NaN
  let regAnchorPrice = NaN
  let reg = { slope: 0, intercept: 0, sd: 0, count: 0, start: 0 }
  // chart CISD
  let cCurDir = 0
  let cCurStart = NaN
  let cCurOpen = NaN
  let cCurHigh = NaN
  let cCurLow = NaN
  let cCurLen = 0
  let cBearOpen = NaN
  let cBearStart = NaN
  let cBearLow = NaN
  let cBearLen = 0
  let cBullOpen = NaN
  let cBullStart = NaN
  let cBullHigh = NaN
  let cBullLen = 0
  let cisdState = 0
  let zones: Zone[] = []
  const zoneHistory: Zone[] = []
  // swing structure
  let sLastHigh = NaN
  let sLastHighBar = NaN
  let sLastLow = NaN
  let sLastLowBar = NaN
  let sHighCrossed = true
  let sLowCrossed = true
  let swingTrend = 0
  // sweeps
  let swHigh = NaN
  let swLow = NaN
  let swHighActive = false
  let swLowActive = false
  // event recency
  const last = { bullSweep: NaN, bearSweep: NaN, bullDisp: NaN, bearDisp: NaN, demand: NaN, supply: NaN }
  const recent = (bar: number, i: number, mem: number): boolean => ok(bar) && i - bar <= mem
  // setup state machine
  let armedDir = 0
  let armedUntil = NaN
  let armedBar = NaN
  let armedLevel = NaN
  let armedOpposite = NaN
  let lastSignalBar = NaN

  // drawings collected per-bar
  const targetMaps: IndicatorShape[][] = []
  const signalMarks: IndicatorShape[] = []
  const eventMarks: IndicatorShape[] = []
  type Mark = { text: string; color: string }
  const above = new Map<number, Mark[]>()
  const below = new Map<number, Mark[]>()
  const mark = (i: number, place: 'above' | 'below', text: string, color: string): void => {
    const m = place === 'above' ? above : below
    if (!m.has(i)) m.set(i, [])
    m.get(i)!.push({ text, color })
  }

  // values captured on the last bar for the legend
  let L = {
    bullScore: 0,
    bearScore: 0,
    bullFactors: 0,
    bearFactors: 0,
    regBull: false,
    regBear: false,
    flowBull: false,
    flowBear: false,
    demandRetest: false,
    supplyRetest: false,
    inDemand: false,
    inSupply: false,
    setupFailed: false,
    signal: 0,
  }

  for (let i = 0; i < n; i++) {
    const k = candles[i]
    const g = gate(i)

    // ============================================================ breakout channels
    if (crossover(lowerState, upperState, i)) chResetBar = i
    const durRaw = Math.max(ok(chResetBar) ? i - chResetBar : 0, 1)
    const dur = Math.min(durRaw, 1000)
    if (g && crossover(upperState, lowerState, i) && durRaw > o.minDuration) {
      let top = -Infinity
      let bottom = Infinity
      for (let j = Math.max(0, i - dur + 1); j <= i; j++) {
        top = Math.max(top, highs[j])
        bottom = Math.min(bottom, lows[j])
      }
      const overlaps = active.some((c) => top > c.bottom && bottom < c.top)
      if (o.nested || !overlaps) {
        active.unshift({ left: i - dur + 1, right: i, top, bottom, edge: ok(atrV[i]) ? atrV[i] * 0.5 : 0 })
      }
    }
    while (active.length > o.maxActiveChannels) active.pop()

    let bullBreak = false
    let bearBreak = false
    let breakLevel = NaN
    let oppositeLevel = NaN
    const decision = o.strongClose ? (k.open + k.close) / 2 : k.close
    for (let ci = active.length - 1; ci >= 0; ci--) {
      const ch = active[ci]
      ch.right = i
      const up = g && decision > ch.top
      const dn = g && decision < ch.bottom
      if (up || dn) {
        bullBreak = bullBreak || up
        bearBreak = bearBreak || dn
        breakLevel = up ? ch.top : ch.bottom
        oppositeLevel = up ? ch.bottom : ch.top
        chHistory.push(ch)
        active.splice(ci, 1)
      }
    }

    // ============================================================ anchored regression
    if (ok(regPL[i])) {
      regAnchorBar = i - o.regRight
      regAnchorPrice = regPL[i]
    }
    if (ok(regPH[i])) {
      regAnchorBar = i - o.regRight
      regAnchorPrice = regPH[i]
    }
    let regBull = false
    let regBear = false
    if (o.useReg || o.showReg) {
      const available = ok(regAnchorBar) ? i - regAnchorBar + 1 : 0
      const N = Math.min(available, o.regMaxBars)
      if (N >= 2) {
        const start = i - N + 1
        let sumY = P1[i + 1] - P1[start]
        let sumY2 = P2[i + 1] - P2[start]
        const sumXY = PJ[i + 1] - PJ[start] - start * sumY
        if (start === regAnchorBar) {
          // the anchor bar contributes the pivot price instead of its close (x = 0, so sumXY is unchanged)
          sumY += regAnchorPrice - closes[start]
          sumY2 += regAnchorPrice * regAnchorPrice - closes[start] * closes[start]
        }
        const sumX = (N * (N - 1)) / 2
        const sumX2 = ((N - 1) * N * (2 * N - 1)) / 6
        const den = N * sumX2 - sumX * sumX
        const slope = den !== 0 ? (N * sumXY - sumX * sumY) / den : 0
        const intercept = (sumY - slope * sumX) / N
        const sse = Math.max(0, sumY2 - intercept * sumY - slope * sumXY)
        const sd = N > 2 ? Math.sqrt(sse / (N - 2)) : 0
        const mid = intercept + slope * (N - 1)
        regBull = slope > 0 && k.close >= mid
        regBear = slope < 0 && k.close <= mid
        reg = { slope, intercept, sd, count: N, start }
      } else {
        reg = { slope: 0, intercept: k.close, sd: 0, count: N, start: i }
      }
    }

    // ============================================================ chart CISD
    let cisdBull = false
    let cisdBear = false
    if (g) {
      const dir = k.close >= k.open ? 1 : -1
      if (dir !== cCurDir) {
        if (cCurDir === 1) {
          cBullOpen = cCurOpen
          cBullStart = cCurStart
          cBullHigh = cCurHigh
          cBullLen = cCurLen
        } else if (cCurDir === -1) {
          cBearOpen = cCurOpen
          cBearStart = cCurStart
          cBearLow = cCurLow
          cBearLen = cCurLen
        }
        cCurDir = dir
        cCurStart = i
        cCurOpen = k.open
        cCurHigh = k.high
        cCurLow = k.low
        cCurLen = 1
      } else {
        cCurHigh = ok(cCurHigh) ? Math.max(cCurHigh, k.high) : k.high
        cCurLow = ok(cCurLow) ? Math.min(cCurLow, k.low) : k.low
        cCurLen++
      }
      if (dir === 1 && ok(cBearOpen) && k.close > cBearOpen) {
        if (cBearLen >= o.minRun) {
          cisdState = 1
          cisdBull = true
          if (o.showCisd) zones.push({ x1: cBearStart, x2: null, top: cBearOpen, bottom: cBearLow, level: cBearOpen, dir: 1 })
        }
        cBearOpen = NaN
      } else if (dir === -1 && ok(cBullOpen) && k.close < cBullOpen) {
        if (cBullLen >= o.minRun) {
          cisdState = -1
          cisdBear = true
          if (o.showCisd) zones.push({ x1: cBullStart, x2: null, top: cBullHigh, bottom: cBullOpen, level: cBullOpen, dir: -1 })
        }
        cBullOpen = NaN
      }
      zones = zones.filter((z) => {
        const invalid = (z.dir === 1 && k.close < z.level) || (z.dir === -1 && k.close > z.level)
        if (invalid) {
          z.x2 = i
          zoneHistory.push(z)
        }
        return !invalid
      })
    }
    while (zones.length > o.maxActiveZones) {
      const z = zones.shift()!
      z.x2 = i
      zoneHistory.push(z)
    }
    while (zoneHistory.length > o.zoneHistory) zoneHistory.shift()

    // ============================================================ swing structure
    let bosBull = false
    let bosBear = false
    if (g) {
      if (ok(sPH[i])) {
        sLastHigh = sPH[i]
        sLastHighBar = i - o.swingLen
        sHighCrossed = false
      }
      if (ok(sPL[i])) {
        sLastLow = sPL[i]
        sLastLowBar = i - o.swingLen
        sLowCrossed = false
      }
      if (!sHighCrossed && ok(sLastHigh) && k.close > sLastHigh) {
        sHighCrossed = true
        bosBull = true
        swingTrend = 1
      }
      if (!sLowCrossed && ok(sLastLow) && k.close < sLastLow) {
        sLowCrossed = true
        bosBear = true
        swingTrend = -1
      }
    }

    // ============================================================ supply / demand events
    let demandRetest = false
    let supplyRetest = false
    let inDemand = false
    let inSupply = false
    let supplyBroke = false
    let demandBroke = false
    for (const ctx of sdCtx) {
      inDemand = inDemand || touches(ctx.sd, i, true)
      inSupply = inSupply || touches(ctx.sd, i, false)
      demandRetest = demandRetest || retests(ctx.sd, i, true)
      supplyRetest = supplyRetest || retests(ctx.sd, i, false)
      if (i > 0) {
        supplyBroke = supplyBroke || ctx.sd.sBreak[i] > ctx.sd.sBreak[i - 1]
        demandBroke = demandBroke || ctx.sd.dBreak[i] > ctx.sd.dBreak[i - 1]
      }
    }
    demandRetest = g && demandRetest
    supplyRetest = g && supplyRetest
    supplyBroke = g && supplyBroke
    demandBroke = g && demandBroke
    if (demandRetest) last.demand = i
    if (supplyRetest) last.supply = i

    // ============================================================ sweeps / displacement
    if (ok(sPH[i])) {
      swHigh = sPH[i]
      swHighActive = true
    }
    if (ok(sPL[i])) {
      swLow = sPL[i]
      swLowActive = true
    }
    const sweepHigh = g && swHighActive && k.high > swHigh && k.close < swHigh
    const sweepLow = g && swLowActive && k.low < swLow && k.close > swLow
    // a level is consumed once swept or accepted through, so it cannot fire repeatedly
    if (g) {
      if (sweepHigh || (swHighActive && k.close > swHigh)) swHighActive = false
      if (sweepLow || (swLowActive && k.close < swLow)) swLowActive = false
    }
    const bigBody = ok(atrV[i]) && Math.abs(k.close - k.open) > atrV[i] * o.dispMult
    const dispBull = g && bigBody && k.close > k.open
    const dispBear = g && bigBody && k.close < k.open
    if (sweepLow) last.bullSweep = i
    if (sweepHigh) last.bearSweep = i
    if (dispBull) last.bullDisp = i
    if (dispBear) last.bearDisp = i

    // ============================================================ confluence score
    const flowBull = buyPct[i] >= o.domThreshold && buyPct[i] > 50
    const flowBear = buyPct[i] <= 100 - o.domThreshold && buyPct[i] < 50
    const volumeValid = volAvg[i] > 0 && vol[i] > volAvg[i]
    const varianceRegime = Math.abs(anovaZ[i]) >= o.anovaZ
    const rsiBull = rsiV[i] > 50
    const rsiBear = rsiV[i] < 50
    const demandRecent = recent(last.demand, i, o.sdMemory)
    const supplyRecent = recent(last.supply, i, o.sdMemory)

    const bullHits: [boolean, number][] = [
      [o.useReg && regBull, w.reg],
      [o.useCisd && cisdState === 1, w.cisd],
      [o.useSwing && swingTrend === 1, w.swing],
      [useHtfEff && htfCisd[i] === 1, w.htf],
      [useMtfEff && mtfCisd[i] === 1, w.mtf],
      [o.useFlow && flowBull, w.flow],
      [o.useVolume && volumeValid, w.volume],
      [o.useRsi && rsiBull, w.rsi],
      [o.useVariance && varianceRegime, w.variance],
      [o.useSweep && recent(last.bullSweep, i, o.eventMemory), w.sweep],
      [o.useDisp && recent(last.bullDisp, i, o.eventMemory), w.disp],
      [o.useSupplyDemand && demandRecent, w.supplyDemand],
    ]
    const bearHits: [boolean, number][] = [
      [o.useReg && regBear, w.reg],
      [o.useCisd && cisdState === -1, w.cisd],
      [o.useSwing && swingTrend === -1, w.swing],
      [useHtfEff && htfCisd[i] === -1, w.htf],
      [useMtfEff && mtfCisd[i] === -1, w.mtf],
      [o.useFlow && flowBear, w.flow],
      [o.useVolume && volumeValid, w.volume],
      [o.useRsi && rsiBear, w.rsi],
      [o.useVariance && varianceRegime, w.variance],
      [o.useSweep && recent(last.bearSweep, i, o.eventMemory), w.sweep],
      [o.useDisp && recent(last.bearDisp, i, o.eventMemory), w.disp],
      [o.useSupplyDemand && supplyRecent, w.supplyDemand],
    ]
    const bullEarned = bullHits.reduce((s, [hit, wt]) => s + (hit ? wt : 0), w.base)
    const bearEarned = bearHits.reduce((s, [hit, wt]) => s + (hit ? wt : 0), w.base)
    const bullFactors = bullHits.reduce((s, [hit]) => s + (hit ? 1 : 0), 0)
    const bearFactors = bearHits.reduce((s, [hit]) => s + (hit ? 1 : 0), 0)
    const bullScore = maximumScore > 0 ? Math.min(100, (100 * bullEarned) / maximumScore) : 0
    const bearScore = maximumScore > 0 ? Math.min(100, (100 * bearEarned) / maximumScore) : 0
    bullScoreOut[i] = bullScore
    bearScoreOut[i] = bearScore

    // ============================================================ setup state machine
    if (bullBreak && !bearBreak) {
      armedDir = 1
      armedUntil = i + o.confirmWindow
      armedBar = i
      armedLevel = breakLevel
      armedOpposite = oppositeLevel
    } else if (bearBreak && !bullBreak) {
      armedDir = -1
      armedUntil = i + o.confirmWindow
      armedBar = i
      armedLevel = breakLevel
      armedOpposite = oppositeLevel
    }
    // a close back through the broken edge means the breakout failed before it confirmed
    const setupFailed =
      o.cancelOnReentry &&
      g &&
      armedDir !== 0 &&
      ok(armedLevel) &&
      ok(armedBar) &&
      i > armedBar &&
      ((armedDir === 1 && k.close < armedLevel) || (armedDir === -1 && k.close > armedLevel))
    if (setupFailed) {
      armedDir = 0
      armedUntil = NaN
    }
    const bullHtfOk = !o.blockHtfConflict || !useHtfEff || htfCisd[i] >= 0
    const bearHtfOk = !o.blockHtfConflict || !useHtfEff || htfCisd[i] <= 0
    const cooldownDone = !ok(lastSignalBar) || i - lastSignalBar > o.cooldown
    const bullSignal = g && armedDir === 1 && i <= armedUntil && bullScore >= o.minScore && cooldownDone && bullHtfOk
    const bearSignal = g && armedDir === -1 && i <= armedUntil && bearScore >= o.minScore && cooldownDone && bearHtfOk
    if (bullSignal || bearSignal) {
      lastSignalBar = i
      armedDir = 0
      armedUntil = NaN
    }
    if (armedDir !== 0 && i > armedUntil) {
      armedDir = 0
      armedUntil = NaN
    }

    // ============================================================ risk map
    if (bullSignal || bearSignal) {
      const dir = bullSignal ? 1 : -1
      const sigColor = dir === 1 ? BULL : BEAR
      const entry = k.close
      const a = ok(atrV[i]) ? atrV[i] : 0
      const atrStop = entry - dir * a * o.stopAtr
      const edgeStop = ok(armedLevel) ? armedLevel - dir * a * o.edgeBuffer : atrStop
      const farStop = ok(armedOpposite) ? armedOpposite - dir * a * o.edgeBuffer : atrStop
      let stop = o.stopMode === 'Broken channel edge' ? edgeStop : o.stopMode === 'Far channel edge' ? farStop : atrStop
      // a structural level can sit on the wrong side of a late entry, which would invert the risk
      if ((dir === 1 && stop >= entry) || (dir === -1 && stop <= entry)) stop = atrStop
      const risk = Math.abs(entry - stop)
      const step = o.targetMode === 'R multiple' ? risk * o.targetR : a * o.targetAtr
      const targets: number[] = []
      for (let t = 1; t <= o.targetCount; t++) targets.push(entry + dir * step * t)
      const score = dir === 1 ? bullScore : bearScore
      const factors = dir === 1 ? bullFactors : bearFactors
      signals.push({
        index: i,
        time: k.time,
        side: dir === 1 ? 'long' : 'short',
        score,
        factors,
        enabledFactors,
        entry,
        stop,
        targets,
      })

      if (o.showTargets) {
        const end = i + o.projectionBars
        const map: IndicatorShape[] = [
          {
            type: 'box',
            x1: i,
            x2: end,
            yTop: Math.max(entry, stop),
            yBottom: Math.min(entry, stop),
            fill: col(BEAR, 90),
            stroke: col(BEAR, 55),
          },
          {
            type: 'line',
            x1: i,
            x2: end,
            y1: entry,
            y2: entry,
            color: col(sigColor, 15),
            width: 2,
            label: `Entry ${fmt(entry)}`,
            labelColor: sigColor,
          },
          {
            type: 'line',
            x1: i,
            x2: end,
            y1: stop,
            y2: stop,
            color: col(BEAR, 45),
            label: `Stop ${fmt(stop)} · 1R ${fmt(risk)}`,
            labelColor: BEAR,
          },
        ]
        targets.forEach((tp, idx) => {
          const prev = idx === 0 ? entry : targets[idx - 1]
          const r = risk > 0 ? (step * (idx + 1)) / risk : NaN
          map.push({
            type: 'box',
            x1: i,
            x2: end,
            yTop: Math.max(prev, tp),
            yBottom: Math.min(prev, tp),
            fill: col(sigColor, 88 + Math.min((idx + 1) * 2, 8)),
          })
          map.push({
            type: 'line',
            x1: i,
            x2: end,
            y1: tp,
            y2: tp,
            color: col(sigColor, 20 + (idx + 1) * 10),
            label: `T${idx + 1} ${fmt(tp)}${ok(r) ? ` · ${r.toFixed(1)}R` : ''}`,
            labelColor: sigColor,
          })
        })
        targetMaps.push(map)
      }

      if (o.showSignals) {
        const text = o.showSignalLabels
          ? `${dir === 1 ? 'LONG' : 'SHORT'} ${Math.round(score)}% ${factors}/${enabledFactors}`
          : dir === 1
            ? 'LONG'
            : 'SHORT'
        signalMarks.push({
          type: 'marker',
          x: i,
          y: dir === 1 ? k.low : k.high,
          text: (dir === 1 ? '▲ ' : '▼ ') + text,
          color: sigColor,
          place: dir === 1 ? 'below' : 'above',
          stack: 0,
        })
      }
    }

    // ============================================================ event markers
    if (o.showSetupMarks && bullBreak) mark(i, 'below', 'SET', col(BULL, 25))
    if (o.showSetupMarks && bearBreak) mark(i, 'above', 'SET', col(BEAR, 25))
    if (o.showSetupMarks && setupFailed) mark(i, 'above', 'cancelled', GRAY)
    if (o.showSweeps && sweepHigh) mark(i, 'above', 'SWP', BEAR)
    if (o.showSweeps && sweepLow) mark(i, 'below', 'SWP', BULL)
    if (o.showDisp && dispBull) mark(i, 'below', 'D', BULL)
    if (o.showDisp && dispBear) mark(i, 'above', 'D', BEAR)
    if (o.showSdRetests && demandRetest) mark(i, 'below', 'R', BULL)
    if (o.showSdRetests && supplyRetest) mark(i, 'above', 'R', BEAR)
    if (o.showSdBreaks && supplyBroke) mark(i, 'below', 'B', BULL)
    if (o.showSdBreaks && demandBroke) mark(i, 'above', 'B', BEAR)
    if (o.showStructureBreaks && bosBull) mark(i, 'below', 'BOS', STRUCT)
    if (o.showStructureBreaks && bosBear) mark(i, 'above', 'BOS', STRUCT)
    if (o.showStructureBreaks && cisdBull) mark(i, 'below', 'CISD', BULL)
    if (o.showStructureBreaks && cisdBear) mark(i, 'above', 'CISD', BEAR)
    if (mPH && ok(mPH[i])) {
      const p = i - o.signalPivotLen
      eventMarks.push({ type: 'marker', x: p, y: highs[p], text: '▼', color: BEAR, place: 'above' })
    }
    if (mPL && ok(mPL[i])) {
      const p = i - o.signalPivotLen
      eventMarks.push({ type: 'marker', x: p, y: lows[p], text: '▲', color: BULL, place: 'below' })
    }

    if (i === n - 1) {
      L = {
        bullScore,
        bearScore,
        bullFactors,
        bearFactors,
        regBull,
        regBear,
        flowBull,
        flowBear,
        demandRetest: demandRecent,
        supplyRetest: supplyRecent,
        inDemand,
        inSupply,
        setupFailed,
        signal: bullSignal ? 1 : bearSignal ? -1 : 0,
      }
    }
  }

  // ================================================================ assemble drawings
  // zones first (faint), structure next, risk maps, markers last
  if (o.showSupplyDemand) {
    for (const ctx of sdCtx) {
      const sd = ctx.sd
      const i = n - 1
      const fillT = [84, 89, 93][ctx.tier]
      const strokeT = [35, 50, 65][ctx.tier]
      if (ok(sd.dTop[i]) && ok(sd.dStart[i])) {
        shapes.push({
          type: 'box',
          x1: indexAtOrAfter(candles, sd.dStart[i]),
          x2: null,
          yTop: sd.dTop[i],
          yBottom: sd.dBot[i],
          fill: col(BULL, fillT),
          stroke: col(BULL, strokeT),
          label: `${ctx.name} Demand`,
          labelColor: col(BULL, 10),
        })
      }
      if (ok(sd.sTop[i]) && ok(sd.sStart[i])) {
        shapes.push({
          type: 'box',
          x1: indexAtOrAfter(candles, sd.sStart[i]),
          x2: null,
          yTop: sd.sTop[i],
          yBottom: sd.sBot[i],
          fill: col(BEAR, fillT),
          stroke: col(BEAR, strokeT),
          label: `${ctx.name} Supply`,
          labelColor: col(BEAR, 10),
        })
      }
    }
  }

  if (o.showCisd) {
    for (const z of [...zoneHistory, ...zones]) {
      shapes.push({
        type: 'box',
        x1: z.x1,
        x2: z.x2,
        yTop: z.top,
        yBottom: z.bottom,
        fill: col(z.dir === 1 ? BULL : BEAR, z.dir === 1 ? 87 : 89),
      })
    }
  }

  if (o.showChannels) {
    const drawChannel = (ch: Channel, live: boolean): void => {
      const mid = (ch.top + ch.bottom) / 2
      const x2 = live ? null : ch.right
      shapes.push({ type: 'box', x1: ch.left, x2, yTop: ch.top, yBottom: ch.bottom, fill: col(FG, 92) })
      shapes.push({
        type: 'box',
        x1: ch.left,
        x2,
        yTop: ch.top,
        yBottom: Math.max(ch.bottom, ch.top - ch.edge),
        fill: col(BEAR, 78),
      })
      shapes.push({
        type: 'box',
        x1: ch.left,
        x2,
        yTop: Math.min(ch.top, ch.bottom + ch.edge),
        yBottom: ch.bottom,
        fill: col(BULL, 78),
      })
      shapes.push({ type: 'line', x1: ch.left, x2: live ? n - 1 : ch.right, y1: mid, y2: mid, color: col(FG, 55), dash: [4, 4] })
    }
    for (const ch of chHistory.slice(-o.channelHistory)) drawChannel(ch, false)
    for (const ch of active) drawChannel(ch, true)
  }

  if (o.showReg && reg.count >= 2) {
    const regColor = reg.slope >= 0 ? BULL : BEAR
    const x1 = reg.start
    const x2 = n - 1
    const y1 = reg.intercept
    const y2 = reg.intercept + reg.slope * (reg.count - 1)
    const off = o.regWidth * reg.sd
    shapes.push({ type: 'line', x1, x2, y1: y1 + off, y2: y2 + off, color: col(regColor, 25) })
    shapes.push({ type: 'line', x1, x2, y1, y2, color: col(regColor, 50), dash: [5, 4] })
    shapes.push({ type: 'line', x1, x2, y1: y1 - off, y2: y2 - off, color: col(regColor, 25) })
  }

  if (o.showSwings) {
    if (!sHighCrossed && ok(sLastHigh)) {
      shapes.push({ type: 'line', x1: sLastHighBar, x2: null, y1: sLastHigh, y2: sLastHigh, color: STRUCT, label: 'SH', labelColor: STRUCT })
    }
    if (!sLowCrossed && ok(sLastLow)) {
      shapes.push({ type: 'line', x1: sLastLowBar, x2: null, y1: sLastLow, y2: sLastLow, color: STRUCT, label: 'SL', labelColor: STRUCT })
    }
  }

  for (const map of targetMaps.slice(-o.targetHistory)) shapes.push(...map)

  // stacked event markers: the signal label (if any) sits closest to the bar
  const signalBars = new Set(signalMarks.slice(-o.targetHistory).map((s) => (s as { x: number }).x))
  const emit = (m: Map<number, Mark[]>, place: 'above' | 'below'): void => {
    const keys = [...m.keys()].sort((a, b) => a - b).slice(-200)
    for (const i of keys) {
      let stack = signalBars.has(i) ? 1 : 0
      for (const e of m.get(i)!) {
        shapes.push({
          type: 'marker',
          x: i,
          y: place === 'above' ? highs[i] : lows[i],
          text: e.text,
          color: e.color,
          place,
          stack: stack++,
        })
      }
    }
  }
  emit(above, 'above')
  emit(below, 'below')
  shapes.push(...eventMarks.slice(-40))
  shapes.push(...signalMarks.slice(-o.targetHistory))

  // ================================================================ legend (dashboard)
  const factorDiff = L.bullFactors - L.bearFactors
  const biasLabel =
    factorDiff >= 3 ? 'Strong bull' : factorDiff > 0 ? 'Bull lean' : factorDiff <= -3 ? 'Strong bear' : factorDiff < 0 ? 'Bear lean' : 'Mixed'
  const biasColor = factorDiff > 0 ? BULL : factorDiff < 0 ? BEAR : FG
  const armedColor = armedDir === 1 ? BULL : armedDir === -1 ? BEAR : GRAY
  const barsLeft = armedDir !== 0 && ok(armedUntil) ? Math.max(armedUntil - (n - 1), 0) : NaN
  const setupText = (armedDir === 1 ? 'Bull armed' : armedDir === -1 ? 'Bear armed' : 'Idle') + (ok(barsLeft) ? ` ${barsLeft} left` : '')
  const meterScore = armedDir === 1 ? L.bullScore : armedDir === -1 ? L.bearScore : Math.max(L.bullScore, L.bearScore)
  const meterFactors = armedDir === 1 ? L.bullFactors : armedDir === -1 ? L.bearFactors : Math.max(L.bullFactors, L.bearFactors)
  const scoreColor =
    meterScore < o.minScore ? GRAY : armedDir !== 0 ? armedColor : L.bullScore >= L.bearScore ? BULL : BEAR
  const lastHtf = htfCisd[n - 1]
  const lastMtf = mtfCisd[n - 1]
  const tfColor = lastHtf === lastMtf ? (lastHtf > 0 ? BULL : lastHtf < 0 ? BEAR : GRAY) : FG
  const sdText = L.demandRetest
    ? 'Demand retest'
    : L.supplyRetest
      ? 'Supply retest'
      : L.inDemand
        ? 'In demand'
        : L.inSupply
          ? 'In supply'
          : 'No retest'
  const sdColor = L.demandRetest || L.inDemand ? BULL : L.supplyRetest || L.inSupply ? BEAR : GRAY
  const lastSig = signals[signals.length - 1]
  const sigText = L.signal
    ? `${L.signal > 0 ? 'LONG' : 'SHORT'} now`
    : L.setupFailed
      ? 'Setup cancelled'
      : lastSig
        ? `Last ${lastSig.side.toUpperCase()} ${n - 1 - lastSig.index} bars ago`
        : 'Waiting'
  const sigColor = L.signal > 0 ? BULL : L.signal < 0 ? BEAR : lastSig ? (lastSig.side === 'long' ? BULL : BEAR) : GRAY

  const legend = [
    { color: biasColor, value: biasLabel },
    { color: armedColor, value: setupText },
    { color: scoreColor, value: `Score ${Math.round(meterScore)}%/${Math.round(o.minScore)}%` },
    { color: biasColor, value: `${meterFactors}/${enabledFactors} factors` },
    { color: tfColor, value: `${o.htfTf.toUpperCase()} ${htfHigher ? biasText(lastHtf) : 'n/a'} · ${o.mtfTf.toUpperCase()} ${mtfHigher ? biasText(lastMtf) : 'n/a'}` },
    { color: L.flowBull ? BULL : L.flowBear ? BEAR : FG, value: `Flow B ${Math.round(buyPct[n - 1])}%` },
    { color: sdColor, value: sdText },
    { color: sigColor, value: sigText },
  ]

  return { shapes, legend, signals, bullScore: bullScoreOut, bearScore: bearScoreOut }
}

export function makeConfluence(opts: Partial<ConfluenceOptions> = {}): IndicatorDef {
  return {
    id: 'confluence',
    name: 'Breakout Confluence',
    kind: 'overlay',
    compute(candles): IndicatorResult {
      const run = runConfluence(candles, opts)
      return { plots: [], shapes: run.shapes, legend: run.legend }
    },
  }
}
