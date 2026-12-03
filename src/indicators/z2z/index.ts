import type { Candle } from '../../data/types'
import { TF_MS } from '../../data/types'
import type { IndicatorContext, IndicatorDef, IndicatorResult, IndicatorShape, PanelRow, Plot } from '../index'
import { analyze, requiredHtf, type Analysis, type Setup } from './engine'
import { resolveOptions, Z2Z_SETTINGS, type Z2ZOptions } from './options'
import { emaSeries, SESSION_NAMES } from './series'

/**
 * Zone-to-Zone Liquidity Suite [K]
 *
 * A clean zone-to-zone trading overlay: higher-timeframe BUY / SELL zones
 * that are drawn before price gets there, one shared set of structural
 * levels, a confirmed entry engine, and at most one frozen trade plan
 * (TP1–TP4 on structural levels, BONUS at the opposite zone).
 *
 * The zone and entry recipes are transparent, configurable approximations of
 * supply/demand and liquidity concepts — not a replica of any proprietary
 * formula.
 */

const GREEN = '38,166,154'
const RED = '239,83,80'
const GOLD = '224,168,79'
const LEVEL = 'rgba(178,184,196,0.42)'
const LEVEL_TEXT = 'rgba(178,184,196,0.9)'

export function makeZoneToZone(): IndicatorDef {
  return {
    id: 'z2z',
    name: 'Zone-to-Zone Liquidity Suite [K]',
    kind: 'overlay',
    settings: Z2Z_SETTINGS,
    htf: (values, tfMs) => requiredHtf(resolveOptions(values)).filter((tf) => TF_MS[tf] > tfMs),
    // live setup extends `setupExtendBars` past the last candle; keep it and its labels on screen
    rightMargin: (values) => resolveOptions(values).setupExtendBars + 4,
    compute: (candles, ctx) => render(candles, ctx),
  }
}

function render(candles: Candle[], ctx: IndicatorContext): IndicatorResult {
  const o = resolveOptions(ctx.settings)
  const tfMs = ctx.tfMs
  if (tfMs > 3_600_000) {
    return { plots: [], legend: [{ color: 'rgba(139,147,163,0.9)', value: 'built for 1m–1H charts' }] }
  }
  if (candles.length < 60) return { plots: [], legend: [{ color: 'rgba(139,147,163,0.9)', value: 'loading…' }] }

  const A = analyze(candles, tfMs, ctx.htf, o, ctx.now)
  const lastIdx = candles.length - 1
  const last = A.n - 1
  if (last < 30) return { plots: emaPlots(candles, o), legend: [] }
  const close = candles[lastIdx].close
  const atr = A.atr[last] || close * 0.001
  const shapes: IndicatorShape[] = []

  // ---- which setup is on the chart: the live one, or the latest closed one for a while
  const setup = pickSetup(A, last, o, tfMs)

  // ---- session boxes (optional, today only)
  if (o.sessionBoxes) {
    for (const r of A.sessionsToday) {
      shapes.push({
        type: 'box',
        x1: r.startIdx,
        x2: r.endIdx,
        yTop: r.hi,
        yBottom: r.lo,
        fill: 'rgba(171,71,188,0.06)',
        stroke: 'rgba(171,71,188,0.25)',
        label: r.label,
        labelColor: 'rgba(171,71,188,0.8)',
      })
    }
  }

  // ---- nearest BUY zone below / SELL zone above, per enabled timeframe
  const zoneShown = new Set<number>()
  for (const tf of ['1d', '4h', '1h'] as const) {
    const on = tf === '4h' ? o.zones4h : tf === '1h' ? o.zones1h : o.zonesD
    if (!on || TF_MS[tf] < tfMs) continue
    const cap = o.zoneMaxDistAtr * atr * Math.sqrt(TF_MS[tf] / tfMs) // ≈ HTF ATR multiples
    const live = A.zones.filter((z) => z.tf === tf && z.activeFrom <= last && z.brokenIdx === null && z.retiredIdx === null)
    let buy = null as (typeof live)[number] | null
    let sell = null as (typeof live)[number] | null
    for (const z of live) {
      if (z.dir === 1 && z.bottom < close && close - z.top <= cap && (!buy || z.top > buy.top)) buy = z
      if (z.dir === -1 && z.top > close && z.bottom - close <= cap && (!sell || z.bottom < sell.bottom)) sell = z
    }
    for (const z of [buy, sell]) {
      if (!z) continue
      zoneShown.add(z.id)
      const col = z.dir === 1 ? GREEN : RED
      shapes.push({
        type: 'box',
        x1: z.originIdx,
        x2: null,
        yTop: z.top,
        yBottom: z.bottom,
        fill: `rgba(${col},0.13)`,
        stroke: `rgba(${col},0.4)`,
        label: `${z.dir === 1 ? 'BUY ZONE' : 'SELL ZONE'} · ${tf === '1d' ? 'D' : tf.toUpperCase()}`,
        labelColor: `rgba(${col},1)`,
        labelPos: 'right',
        priority: 6,
      })
    }
  }

  // ---- volume profile
  const p = A.profile
  if (p) {
    const L = p.to - p.from + 1
    const width = Math.max(4, (L * o.profileWidth) / 100)
    const tot = p.buy.map((b, r) => b + p.sell[r])
    const max = Math.max(...tot)
    const alpha = o.profileOpacity / 100
    const gap = p.rowH * 0.08
    for (let r = 0; r < tot.length; r++) {
      if (!(tot[r] > 0) || !(max > 0)) continue
      const len = (width * tot[r]) / max
      const buyLen = (len * p.buy[r]) / tot[r]
      const inVa = r >= p.vaLoRow && r <= p.vaHiRow
      const a = inVa ? alpha : alpha * 0.5
      const yTop = p.lo + (r + 1) * p.rowH - gap
      const yBottom = p.lo + r * p.rowH + gap
      if (buyLen > 0) shapes.push({ type: 'box', x1: p.from, x2: p.from + buyLen, yTop, yBottom, fill: `rgba(${GREEN},${a})` })
      if (len - buyLen > 0)
        shapes.push({ type: 'box', x1: p.from + buyLen, x2: p.from + len, yTop, yBottom, fill: `rgba(${RED},${a})` })
    }
    // lines end a few bars into the right margin so their labels clear the newest candles
    const vpEnd = lastIdx + 5
    shapes.push({ type: 'line', x1: p.from, x2: vpEnd, y1: p.poc, y2: p.poc, color: 'rgba(255,183,77,0.85)', width: 1.5, label: 'POC', priority: 3 })
    shapes.push({ type: 'line', x1: p.from, x2: vpEnd, y1: p.vah, y2: p.vah, color: 'rgba(171,71,188,0.55)', dash: [4, 3], label: 'VAH', priority: 2 })
    shapes.push({ type: 'line', x1: p.from, x2: vpEnd, y1: p.val, y2: p.val, color: 'rgba(171,71,188,0.55)', dash: [4, 3], label: 'VAL', priority: 2 })
    shapes.push({
      type: 'marker',
      x: p.from + width / 2,
      y: p.lo,
      text: p.estimated ? 'VP · est. buy/sell' : 'VP · taker buy/sell',
      color: 'rgba(139,147,163,0.9)',
      place: 'below',
      small: true,
    })
  }

  // ---- structural levels: the nearest few above and below price
  if (o.showLevels) {
    const thr = Math.max(o.mergeAtr * atr, atr * 0.15)
    const taken = setup ? [setup.entry, setup.stop, ...setup.targets.map((t) => t.price)] : []
    const keep = (price: number) => !taken.some((x) => Math.abs(x - price) < thr)
    const above = A.merged.filter((m) => m.price > close && keep(m.price)).sort((a, b) => a.price - b.price)
    const below = A.merged.filter((m) => m.price < close && keep(m.price)).sort((a, b) => b.price - a.price)
    for (const m of [...above.slice(0, o.levelsPerSide), ...below.slice(0, o.levelsPerSide)]) {
      const dashed = m.sources.every((s) => s === 'session' || s === 'pd')
      shapes.push({
        type: 'line',
        x1: m.originIdx,
        x2: null,
        y1: m.price,
        y2: m.price,
        color: LEVEL,
        dash: dashed ? [5, 4] : undefined,
        label: m.names.slice(0, 2).join(' · '),
        labelColor: LEVEL_TEXT,
        priority: 1,
      })
    }
  }

  // ---- past setups as small markers (off by default)
  if (o.showHistory) {
    for (const s of A.setups.slice(-80)) {
      if (s === setup || s.fillIdx === null) continue
      const won = s.targets.some((t) => t.hitIdx !== null)
      shapes.push({
        type: 'marker',
        x: s.fillIdx,
        y: s.dir === 1 ? candles[s.fillIdx].low : candles[s.fillIdx].high,
        text: s.dir === 1 ? '▲' : '▼',
        color: s.status === 'open' ? 'rgba(139,147,163,0.9)' : won ? `rgba(${GREEN},0.9)` : `rgba(${RED},0.9)`,
        place: s.dir === 1 ? 'below' : 'above',
        small: true,
      })
    }
  }

  // ---- the one trade plan
  if (setup) drawSetup(shapes, setup, candles, lastIdx, o)

  return {
    plots: emaPlots(candles, o),
    shapes,
    legend: [legendChip(A, setup)],
    panel: o.dashboard ? dashboard(A, setup) : undefined,
  }
}

function pickSetup(A: Analysis, last: number, o: Z2ZOptions, tfMs: number): Setup | null {
  const keepBars = (o.keepClosedHours * 3_600_000) / tfMs
  for (let i = A.setups.length - 1; i >= 0; i--) {
    const s = A.setups[i]
    if (s.status === 'open' || s.status === 'pending') return s
    if (s.status === 'closed' && s.exitIdx !== null && last - s.exitIdx <= keepBars) return s
    if (s.status === 'closed') return null
  }
  return null
}

function drawSetup(shapes: IndicatorShape[], s: Setup, candles: Candle[], lastIdx: number, o: Z2ZOptions): void {
  const live = s.status === 'open' || s.status === 'pending'
  const x1 = s.fillIdx ?? s.confirmIdx
  const x2 = live ? Math.max(lastIdx + o.setupExtendBars, x1 + 6) : Math.max(s.exitIdx ?? lastIdx, x1 + 4)
  const final = s.targets[s.targets.length - 1].price
  const tags = live && o.axisTags

  shapes.push({
    type: 'box',
    x1,
    x2,
    yTop: Math.max(s.entry, final),
    yBottom: Math.min(s.entry, final),
    fill: `rgba(${GREEN},${live ? 0.11 : 0.07})`,
  })
  shapes.push({
    type: 'box',
    x1,
    x2,
    yTop: Math.max(s.entry, s.stop),
    yBottom: Math.min(s.entry, s.stop),
    fill: `rgba(${RED},${live ? 0.14 : 0.08})`,
  })
  shapes.push({
    type: 'line',
    x1,
    x2,
    y1: s.entry,
    y2: s.entry,
    color: 'rgba(209,212,220,0.9)',
    dash: s.status === 'pending' ? [4, 3] : undefined,
    label: s.status === 'pending' ? 'ENTRY · limit' : 'ENTRY',
    priority: 9,
    axisTag: tags ? '#5d6470' : undefined,
  })
  shapes.push({
    type: 'line',
    x1,
    x2,
    y1: s.stop,
    y2: s.stop,
    color: `rgba(${RED},0.95)`,
    label: 'SL',
    priority: 9,
    axisTag: tags ? '#c94845' : undefined,
  })
  for (const t of s.targets) {
    const hit = t.hitIdx !== null
    const col = t.bonus ? GOLD : GREEN
    shapes.push({
      type: 'line',
      x1,
      x2,
      y1: t.price,
      y2: t.price,
      color: `rgba(${col},${hit ? 1 : 0.8})`,
      width: hit ? 2 : 1,
      label: `${t.label}${hit && o.showChecks ? ' ✓' : ''}`,
      labelColor: `rgba(${col},1)`,
      priority: 8,
      axisTag: tags ? (t.bonus ? '#b0832f' : '#1f8a80') : undefined,
    })
  }
  if (o.showTrail && s.trailIdx !== null && s.trail !== s.stop) {
    const onLevel = s.trail === s.entry || s.targets.some((t) => t.price === s.trail)
    shapes.push({
      type: 'line',
      x1: s.trailIdx,
      x2,
      y1: s.trail,
      y2: s.trail,
      color: 'rgba(253,216,53,0.85)',
      dash: [3, 3],
      label: onLevel ? undefined : 'TRAIL',
      priority: 7,
    })
  }
  const at = s.fillIdx ?? s.confirmIdx
  shapes.push({
    type: 'marker',
    x: at,
    y: s.dir === 1 ? candles[at].low : candles[at].high,
    text: s.dir === 1 ? '▲' : '▼',
    color: `rgba(${s.dir === 1 ? GREEN : RED},1)`,
    place: s.dir === 1 ? 'below' : 'above',
    small: true,
  })
}

function emaPlots(candles: Candle[], o: Z2ZOptions): Plot[] {
  const closes = candles.map((c) => c.close)
  const plots: Plot[] = []
  const add = (on: boolean, n: number, color: string) => {
    if (on) plots.push({ key: `ema${n}`, color: fade(color, 0.7), style: 'line', width: 1, values: emaSeries(closes, n) })
  }
  add(o.ema9, 9, o.ema9Color)
  add(o.ema21, 21, o.ema21Color)
  add(o.ema50, 50, o.ema50Color)
  add(o.ema200, 200, o.ema200Color)
  return plots
}

function fade(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const v = parseInt(m[1], 16)
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`
}

function setupText(s: Setup | null): { text: string; color: string } {
  if (!s) return { text: 'None', color: 'rgba(139,147,163,1)' }
  const side = s.dir === 1 ? 'Long' : 'Short'
  const col = `rgba(${s.dir === 1 ? GREEN : RED},1)`
  if (s.status === 'pending') return { text: `${side} · awaiting retest`, color: col }
  const hits = s.targets.filter((t) => t.hitIdx !== null).length
  if (s.status === 'open') return { text: `${side} · ${hits}/${s.targets.length} targets`, color: col }
  const how = s.outcome === 'target' ? 'all targets' : s.outcome === 'trail' ? `trailed out after ${hits}` : 'stopped'
  return { text: `${side} closed · ${how}`, color: 'rgba(139,147,163,1)' }
}

function dashboard(A: Analysis, s: Setup | null): PanelRow[] {
  const biasTf = A.biasTf === '1d' ? 'D' : A.biasTf.toUpperCase()
  const bias = A.htfBias === 1 ? 'Bullish' : A.htfBias === -1 ? 'Bearish' : 'Neutral'
  const tone = (d: number) => (d === 1 ? `rgba(${GREEN},1)` : d === -1 ? `rgba(${RED},1)` : 'rgba(139,147,163,1)')
  const st = A.structure
  const structure = st.trend === 0 ? 'Ranging' : `${st.trend === 1 ? 'Bullish' : 'Bearish'}${st.event ? ` · ${st.event}` : ''}`
  let setupRow = setupText(s)
  if (!s && A.watching) {
    setupRow = {
      text: `Watching ${A.watching.dir === 1 ? 'long' : 'short'} · ${A.watching.stage}`,
      color: 'rgba(209,212,220,0.9)',
    }
  }
  return [
    { label: 'HTF Bias', value: `${bias} · ${biasTf}`, color: tone(A.htfBias) },
    { label: 'Session', value: A.session ? SESSION_NAMES[A.session] : 'Off-session' },
    { label: 'Structure', value: structure, color: tone(st.trend) },
    { label: 'Active Setup', value: setupRow.text, color: setupRow.color },
  ]
}

function legendChip(A: Analysis, s: Setup | null): { color: string; value: string } {
  const t = setupText(s)
  return { color: t.color, value: s ? t.text : A.watching ? 'watching' : 'no active setup' }
}
