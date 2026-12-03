import type { Candle, Timeframe } from '../../data/types'
import { TF_MS } from '../../data/types'
import { analyzeHtf, type HtfAnalysis, type Zone } from './htf'
import type { Z2ZOptions } from './options'
import { computeProfile, type Profile } from './profile'
import { atrSeries, buildHtf, inSession, makeClock, NY, pivotAt, SESSIONS, type SessionDef } from './series'

/**
 * Zone-to-Zone engine. Walks the CONFIRMED candles once, in order, and keeps
 * every decision causal: a bar only sees itself and what came before it.
 * Once a setup is confirmed its entry, stop and targets are frozen.
 */

// ---------------------------------------------------------------- types

export type LevelSource = 'pd' | 'session' | 'swing' | 'htf' | 'poc' | 'vah' | 'val'

export interface Level {
  id: number
  price: number
  kind: 'H' | 'L' | 'N'
  source: LevelSource
  name: string
  score: number
  /** bar the level comes from (where its line starts) */
  originIdx: number
  /** first bar at which the level is known */
  liveFrom: number
  /** first bar that traded through it (liquidity taken) */
  takenIdx: number | null
  /** bar from which it no longer counts */
  expiredIdx: number | null
}

export interface MergedLevel {
  price: number
  names: string[]
  sources: LevelSource[]
  score: number
  originIdx: number
  kind: 'H' | 'L' | 'N'
}

export interface ZoneState extends Zone {
  activeFrom: number
  brokenIdx: number | null
  retiredIdx: number | null
  touches: number
  signalTouch: number
  originIdx: number
}

export interface Target {
  label: string
  price: number
  name: string
  bonus: boolean
  hitIdx: number | null
}

export interface Setup {
  id: number
  dir: 1 | -1
  trigger: string
  confirmIdx: number
  fillIdx: number | null
  expiresIdx: number
  entry: number
  stop: number
  trail: number
  trailIdx: number | null
  risk: number
  targets: Target[]
  status: 'pending' | 'open' | 'closed' | 'cancelled'
  exitIdx: number | null
  outcome: 'stop' | 'trail' | 'target' | 'missed' | 'expired' | null
  zoneId: number | null
}

export interface SessionRange {
  key: SessionDef['key']
  label: string
  startIdx: number
  endIdx: number
  hi: number
  lo: number
  hiIdx: number
  loIdx: number
  active: boolean
}

export interface Analysis {
  /** confirmed bars analysed (the forming bar, if any, is excluded) */
  n: number
  atr: number[]
  setups: Setup[]
  zones: ZoneState[]
  levels: Level[]
  merged: MergedLevel[]
  profile: Profile | null
  sessionsToday: SessionRange[]
  htfBias: 1 | -1 | 0
  biasTf: Timeframe
  structure: { trend: 1 | -1 | 0; event: 'BOS' | 'CHoCH' | null }
  session: SessionDef['key'] | null
  watching: { dir: 1 | -1; stage: string } | null
}

// ---------------------------------------------------------------- helpers

const MINOR = 2 // pivot strength for the BOS/CHoCH that confirms an entry
const KEEP_SWINGS = 6
const KEEP_HTF_SWINGS = 4

function zoneTfs(o: Z2ZOptions): Timeframe[] {
  const out: Timeframe[] = []
  if (o.zones1h) out.push('1h')
  if (o.zones4h) out.push('4h')
  if (o.zonesD) out.push('1d')
  return out
}

export function requiredHtf(o: Z2ZOptions): Timeframe[] {
  const s = new Set<Timeframe>(zoneTfs(o))
  s.add(o.biasTf)
  return [...s]
}

/** Merge levels closer than `thr` into one, keeping the strongest member's price. */
export function mergeLevels(levels: Level[], thr: number): MergedLevel[] {
  const sorted = [...levels].sort((a, b) => a.price - b.price)
  const out: MergedLevel[] = []
  let group: Level[] = []
  const flush = () => {
    if (!group.length) return
    const best = group.reduce((a, b) => (b.score > a.score ? b : a))
    const names: string[] = []
    for (const g of [...group].sort((a, b) => b.score - a.score)) if (!names.includes(g.name)) names.push(g.name)
    out.push({
      price: best.price,
      names,
      sources: [...new Set(group.map((g) => g.source))],
      score: group.reduce((s, g) => s + g.score, 0),
      originIdx: Math.min(...group.map((g) => g.originIdx)),
      kind: best.kind,
    })
    group = []
  }
  for (const l of sorted) {
    if (group.length && l.price - group[0].price > thr) flush()
    group.push(l)
  }
  flush()
  return out
}

function firstIndexAtOrAfter(c: Candle[], time: number): number {
  let lo = 0
  let hi = c.length - 1
  if (hi < 0 || time <= c[0].time) return 0
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (c[mid].time < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

// ---------------------------------------------------------------- engine

export function analyze(
  candles: Candle[],
  tfMs: number,
  htfFetched: Partial<Record<Timeframe, Candle[]>>,
  o: Z2ZOptions,
  now: number,
): Analysis {
  const total = candles.length
  // exclude a still-forming last candle
  const n = total > 0 && candles[total - 1].time + tfMs > now ? total - 1 : total
  const c = candles
  const atr = atrSeries(c.slice(0, Math.max(n, 1)), 14)
  const clock = makeClock(NY, 18 * 60)
  const minutes = (m: number) => Math.max(1, Math.ceil((m * 60_000) / tfMs))
  const reclaimBars = minutes(o.reclaimMin)
  const confirmBars = minutes(o.confirmMin)
  const retestBars = minutes(o.retestMin)
  const sessions = SESSIONS.filter((s) => s.key !== 'nypm' || o.nyPm)

  // ---- HTF analyses (zones need TF ≥ chart TF)
  const htf: HtfAnalysis[] = []
  const chartConfirmed = c.slice(0, n)
  for (const tf of requiredHtf(o)) {
    const ms = TF_MS[tf]
    if (ms < tfMs) continue
    const H = buildHtf(chartConfirmed, tfMs, htfFetched[tf], ms, now)
    htf.push(analyzeHtf(H, tf, ms, o))
  }
  const zoneTfSet = new Set(zoneTfs(o))
  const ptr = htf.map(() => ({ z: 0, s: 0, t: 0 }))

  // ---- state
  let levelSeq = 1
  const levels: Level[] = []
  const zones: ZoneState[] = []
  const setups: Setup[] = []
  let htfBias: 1 | -1 | 0 = 0

  let day = Number.NaN
  let dayHi = -Infinity
  let dayLo = Infinity
  let dayHiIdx = 0
  let dayLoIdx = 0
  let dayStartIdx = 0
  let prevDayStartIdx = 0
  let sessionsToday: SessionRange[] = []
  const majorH: { idx: number; price: number }[] = []
  const majorL: { idx: number; price: number }[] = []
  let minorH: number | null = null
  let minorL: number | null = null
  let trend: 1 | -1 | 0 = 0
  let structEvent: 'BOS' | 'CHoCH' | null = null
  let crossedH = true
  let crossedL = true

  let active = null as Setup | null
  let cooldownUntil = -1
  let canTrade = false
  type Watch = {
    dir: 1 | -1
    level: Level
    extreme: number
    start: number
    reclaimed: boolean
    disp: boolean
    bos: number
    zone: ZoneState | null
  }
  const watch: Record<1 | -1, Watch | null> = { 1: null, [-1]: null } as Record<1 | -1, Watch | null>
  // aggressive mode: recent sweeps still waiting for a rejection close
  const recentSweep: Record<1 | -1, { level: Level; extreme: number; idx: number } | null> = {
    1: null,
    [-1]: null,
  } as Record<1 | -1, { level: Level; extreme: number; idx: number } | null>

  // `live` holds only unexpired levels so per-bar scans stay small
  let live: Level[] = []
  const addLevel = (l: Omit<Level, 'id' | 'takenIdx' | 'expiredIdx'>) => {
    const lv: Level = { ...l, id: levelSeq++, takenIdx: null, expiredIdx: null }
    levels.push(lv)
    live.push(lv)
    return lv
  }
  const expireWhere = (t: number, pred: (l: Level) => boolean) => {
    live = live.filter((l) => {
      if (!pred(l)) return true
      l.expiredIdx = t
      return false
    })
  }
  /** keep only the newest `keep` live levels of a source/kind */
  const capLevels = (t: number, source: LevelSource, kind: 'H' | 'L', keep: number) => {
    const same = live.filter((l) => l.source === source && l.kind === kind)
    if (same.length <= keep) return
    const drop = new Set(same.slice(0, same.length - keep))
    expireWhere(t, (l) => drop.has(l))
  }
  const liveLevels = (t: number) => live.filter((l) => l.liveFrom <= t)

  const activeZones = (t: number) =>
    zones.filter((z) => z.activeFrom <= t && z.brokenIdx === null && z.retiredIdx === null)

  const nearestZone = (t: number, dir: 1 | -1, price: number, prox: number): ZoneState | null => {
    let best: ZoneState | null = null
    let bestD = Infinity
    for (const z of activeZones(t)) {
      if (z.dir !== dir) continue
      const d = price > z.top ? price - z.top : price < z.bottom ? z.bottom - price : 0
      if (d <= prox && d < bestD) {
        best = z
        bestD = d
      }
    }
    return best
  }

  const profileRange = (t: number): [number, number] => {
    let from: number
    const anchor = o.profileAnchor === 'auto' ? (tfMs <= 15 * 60_000 ? 'day' : 'swing') : o.profileAnchor
    if (anchor === 'day') {
      from = t - dayStartIdx < 24 ? prevDayStartIdx : dayStartIdx
    } else if (anchor === 'swing') {
      const hs = majorH.slice(-2).map((s) => s.idx)
      const ls = majorL.slice(-2).map((s) => s.idx)
      const last = [...hs, ...ls].sort((a, b) => b - a)
      from = last.length >= 2 ? last[1] : t - o.profileBars
      if (t - from < 30) from = last.length >= 3 ? last[2] : t - 30
    } else {
      from = t - o.profileBars + 1
    }
    return [Math.max(0, from), t]
  }

  const htfOriginIdx = (time: number) => firstIndexAtOrAfter(c, time)

  // ---- trade construction (values frozen here)
  const buildSetup = (
    dir: 1 | -1,
    t: number,
    extreme: number,
    trigger: string,
    retestPrice: number | null,
    zone: ZoneState | null,
  ): Setup | null => {
    const a = atr[t] || c[t].high - c[t].low
    const close = c[t].close
    const entry = o.retest && retestPrice !== null && (close - retestPrice) * dir > 0 ? retestPrice : close
    let structural = extreme - dir * o.slBufferAtr * a
    if (zone) structural = dir === 1 ? Math.min(structural, zone.bottom - o.slBufferAtr * a) : Math.max(structural, zone.top + o.slBufferAtr * a)
    const floor = entry - dir * o.minRiskAtr * a
    const stop = dir === 1 ? Math.min(structural, floor) : Math.max(structural, floor)
    const risk = (entry - stop) * dir
    if (!(risk > 0) || risk > o.maxRiskAtr * a) return null

    // BONUS: nearest opposite zone in the trade's direction
    let bonus: number | null = null
    if (o.bonusZone) {
      for (const z of activeZones(t)) {
        if (z.dir !== -dir) continue
        const edge = dir === 1 ? z.bottom : z.top
        const r = ((edge - entry) * dir) / risk
        if (r >= o.minTpR && r <= o.maxTpR && (bonus === null || (edge - bonus) * dir < 0)) bonus = edge
      }
    }

    // TP1..TP4: shared structural levels between entry and the bonus zone
    const pool = structuralLevels(t)
    const thr = o.mergeAtr * a
    const merged = mergeLevels(pool, thr)
    const cands = merged.filter((m) => {
      const r = ((m.price - entry) * dir) / risk
      if (r < o.minTpR || r > o.maxTpR) return false
      if (bonus !== null && (bonus - m.price) * dir < Math.max(thr, 0.25 * a)) return false
      return true
    })
    const picked = [...cands]
      .sort((x, y) => y.score - x.score || Math.abs(x.price - entry) - Math.abs(y.price - entry))
      .slice(0, o.maxTargets)
      .sort((x, y) => (x.price - y.price) * dir)
    const targets: Target[] = picked.map((m, k) => ({
      label: `TP${k + 1}`,
      price: m.price,
      name: m.names.slice(0, 2).join('/'),
      bonus: false,
      hitIdx: null,
    }))
    if (targets.length === 0 && o.rrFallback) {
      for (let k = 1; k <= o.maxTargets; k++) {
        const price = entry + dir * k * risk
        if (bonus !== null && (bonus - price) * dir <= 0) break
        targets.push({ label: `TP${k}`, price, name: `${k}R`, bonus: false, hitIdx: null })
      }
    }
    if (bonus !== null) targets.push({ label: 'BONUS', price: bonus, name: 'opposite zone', bonus: true, hitIdx: null })
    if (targets.length === 0) return null

    const filled = entry === close
    return {
      id: setups.length + 1,
      dir,
      trigger,
      confirmIdx: t,
      fillIdx: filled ? t : null,
      expiresIdx: t + retestBars,
      entry,
      stop,
      trail: stop,
      trailIdx: null,
      risk,
      targets,
      status: filled ? 'open' : 'pending',
      exitIdx: null,
      outcome: null,
      zoneId: zone?.id ?? null,
    }
  }

  const structuralLevels = (t: number): Level[] => {
    const out = liveLevels(t).filter((l) => {
      if (l.source === 'swing') return o.levelSwings
      if (l.source === 'htf') return o.levelHtf
      if (l.source === 'session') return o.levelSessions
      if (l.source === 'pd') return o.levelPd
      return true
    })
    if (o.levelProfile) {
      const [from, to] = profileRange(t)
      const p = computeProfile(c, from, to, o.profileRows, o.profileVa)
      if (p) {
        const base = { kind: 'N' as const, originIdx: from, liveFrom: t, takenIdx: null, expiredIdx: null }
        out.push({ ...base, id: -1, price: p.poc, source: 'poc', name: 'POC', score: 2 })
        out.push({ ...base, id: -2, price: p.vah, source: 'vah', name: 'VAH', score: 1.5 })
        out.push({ ...base, id: -3, price: p.val, source: 'val', name: 'VAL', score: 1.5 })
      }
    }
    return out
  }

  const htfAllows = (dir: 1 | -1) =>
    o.htfFilter === 'off' || (o.htfFilter === 'strict' ? htfBias === dir : htfBias !== -dir)

  const tryOpen = (s: Setup | null) => {
    if (!s) return false
    setups.push(s)
    active = s
    canTrade = false // one setup per bar
    watch[1] = null
    watch[-1] = null
    recentSweep[1] = null
    recentSweep[-1] = null
    return true
  }

  // ======================================================== bar loop
  for (let t = 0; t < n; t++) {
    const k = c[t]
    const a = atr[t] || k.high - k.low
    const barEnd = k.time + tfMs
    const { minuteOfDay, day: d } = clock(k.time)

    // ---- trading-day rollover (18:00 New York)
    if (d !== day) {
      if (!Number.isNaN(day)) {
        expireWhere(t, (l) => l.source === 'session' || l.source === 'pd')
        if (dayHi > -Infinity) {
          addLevel({ price: dayHi, kind: 'H', source: 'pd', name: 'PDH', score: 3, originIdx: dayHiIdx, liveFrom: t })
          addLevel({ price: dayLo, kind: 'L', source: 'pd', name: 'PDL', score: 3, originIdx: dayLoIdx, liveFrom: t })
        }
        prevDayStartIdx = dayStartIdx
      }
      day = d
      dayStartIdx = t
      dayHi = -Infinity
      dayLo = Infinity
      sessionsToday = []
    }
    if (k.high > dayHi) {
      dayHi = k.high
      dayHiIdx = t
    }
    if (k.low < dayLo) {
      dayLo = k.low
      dayLoIdx = t
    }

    // ---- session ranges (levels become live when the session ends)
    for (const s of sessions) {
      const inside = inSession(minuteOfDay, s)
      let r = sessionsToday.find((x) => x.key === s.key)
      if (inside) {
        if (!r) {
          r = { key: s.key, label: s.label, startIdx: t, endIdx: t, hi: k.high, lo: k.low, hiIdx: t, loIdx: t, active: true }
          sessionsToday.push(r)
        } else if (r.active) {
          if (k.high > r.hi) {
            r.hi = k.high
            r.hiIdx = t
          }
          if (k.low < r.lo) {
            r.lo = k.low
            r.loIdx = t
          }
          r.endIdx = t
        }
      } else if (r && r.active) {
        r.active = false
        addLevel({ price: r.hi, kind: 'H', source: 'session', name: `${s.label} H`, score: 2, originIdx: r.hiIdx, liveFrom: t })
        addLevel({ price: r.lo, kind: 'L', source: 'session', name: `${s.label} L`, score: 2, originIdx: r.loIdx, liveFrom: t })
      }
    }

    // ---- chart swings: major (levels + structure) and minor (entry BOS)
    const S = o.swingStrength
    if (t - S >= S) {
      const i = t - S
      const p = pivotAt(c, i, S)
      if (p.high) {
        majorH.push({ idx: i, price: c[i].high })
        crossedH = false
        addLevel({ price: c[i].high, kind: 'H', source: 'swing', name: 'SWING H', score: 1, originIdx: i, liveFrom: t })
        capLevels(t, 'swing', 'H', KEEP_SWINGS)
      }
      if (p.low) {
        majorL.push({ idx: i, price: c[i].low })
        crossedL = false
        addLevel({ price: c[i].low, kind: 'L', source: 'swing', name: 'SWING L', score: 1, originIdx: i, liveFrom: t })
        capLevels(t, 'swing', 'L', KEEP_SWINGS)
      }
    }
    if (t - MINOR >= MINOR) {
      const p = pivotAt(c, t - MINOR, MINOR)
      if (p.high) minorH = c[t - MINOR].high
      if (p.low) minorL = c[t - MINOR].low
    }
    const mh = majorH[majorH.length - 1]
    const ml = majorL[majorL.length - 1]
    if (mh && !crossedH && k.close > mh.price) {
      crossedH = true
      structEvent = trend === -1 ? 'CHoCH' : 'BOS'
      trend = 1
    }
    if (ml && !crossedL && k.close < ml.price) {
      crossedL = true
      structEvent = trend === 1 ? 'CHoCH' : 'BOS'
      trend = -1
    }

    // ---- higher-timeframe results that closed by the end of this bar
    htf.forEach((A, h) => {
      const p = ptr[h]
      while (p.t < A.trend.length && A.trend[p.t].readyTime <= barEnd) {
        if (A.tf === o.biasTf) htfBias = A.trend[p.t].trend
        p.t++
      }
      while (p.z < A.zones.length && A.zones[p.z].readyTime <= barEnd) {
        const z = A.zones[p.z++]
        if (!zoneTfSet.has(A.tf)) continue
        zones.push({
          ...z,
          activeFrom: t + 1,
          brokenIdx: null,
          retiredIdx: null,
          touches: 0,
          signalTouch: -1,
          originIdx: htfOriginIdx(z.originTime),
        })
      }
      while (p.s < A.swings.length && A.swings[p.s].readyTime <= barEnd) {
        const sw = A.swings[p.s++]
        if (A.tf !== o.biasTf) continue
        const tag = A.tf === '1d' ? 'D' : A.tf.toUpperCase()
        addLevel({
          price: sw.price,
          kind: sw.kind,
          source: 'htf',
          name: `${tag} ${sw.kind}`,
          score: 3,
          originIdx: htfOriginIdx(sw.originTime),
          liveFrom: t + 1,
        })
        capLevels(t, 'htf', sw.kind, KEEP_HTF_SWINGS)
      }
    })

    // ---- zone lifecycle on this bar
    for (const z of zones) {
      if (z.activeFrom > t || z.brokenIdx !== null || z.retiredIdx !== null) continue
      const buf = o.zoneBreakAtr * a
      let broken = false
      if (o.zoneInvalidation === 'close') broken = z.dir === 1 ? k.close < z.bottom - buf : k.close > z.top + buf
      else if (o.zoneInvalidation === 'wick') broken = z.dir === 1 ? k.low < z.bottom - buf : k.high > z.top + buf
      else broken = z.htfBreakTime !== null && z.htfBreakTime <= barEnd
      if (broken) {
        z.brokenIdx = t
        continue
      }
      const touching = z.dir === 1 ? k.low <= z.top : k.high >= z.bottom
      const prev = t > 0 ? c[t - 1] : null
      const wasOutside = !prev || (z.dir === 1 ? prev.low > z.top : prev.high < z.bottom)
      if (touching && wasOutside) {
        z.touches++
        if (o.zoneMaxTouches > 0 && z.touches > o.zoneMaxTouches) z.retiredIdx = t
      }
    }

    // ---- liquidity taken this bar (each level can only be swept once)
    const swept: Record<1 | -1, Level | null> = { 1: null, [-1]: null } as Record<1 | -1, Level | null>
    // the most significant level swept on each side (highest score, then deepest)
    const better = (cur: Level | null, l: Level, dir: 1 | -1) =>
      !cur || l.score > cur.score || (l.score === cur.score && (l.price - cur.price) * dir < 0)
    for (const l of live) {
      if (l.takenIdx !== null || l.liveFrom > t) continue
      if (l.kind === 'L' && k.low < l.price) {
        l.takenIdx = t
        if (better(swept[1], l, 1)) swept[1] = l
      } else if (l.kind === 'H' && k.high > l.price) {
        l.takenIdx = t
        if (better(swept[-1], l, -1)) swept[-1] = l
      }
    }

    // ---- manage the live / pending setup
    if (active && t > active.confirmIdx) {
      const s: Setup = active
      if (s.status === 'pending') {
        const tp1 = s.targets[0].price
        if (t > s.expiresIdx) {
          s.status = 'cancelled'
          s.outcome = 'expired'
          s.exitIdx = t
        } else if ((k.close - tp1) * s.dir >= 0 && (s.dir === 1 ? k.low > s.entry : k.high < s.entry)) {
          s.status = 'cancelled' // ran to TP1 without coming back
          s.outcome = 'missed'
          s.exitIdx = t
        } else if (s.dir === 1 ? k.low <= s.entry : k.high >= s.entry) {
          s.status = 'open'
          s.fillIdx = t
          if (s.dir === 1 ? k.low <= s.stop : k.high >= s.stop) {
            s.status = 'closed'
            s.outcome = 'stop'
            s.exitIdx = t
          }
        }
      } else if (s.status === 'open' && t > (s.fillIdx ?? t)) {
        manage(s, k, t, o)
      }
      if (s.status === 'closed' || s.status === 'cancelled') {
        active = null
        cooldownUntil = t + o.cooldownBars
      }
    }

    // ---- look for a new setup
    canTrade = !active && t > cooldownUntil && t >= 30
    const prox = o.zoneProxAtr * a

    if (o.entryMode === 'confirmed') {
      for (const dir of [1, -1] as const) {
        const lv = swept[dir]
        if (lv) {
          const ext = dir === 1 ? k.low : k.high
          const zone = nearestZone(t, dir, ext, prox)
          if (!o.requireZone || zone) {
            let bos = dir === 1 ? minorH : minorL
            if (bos === null || (bos - lv.price) * dir <= 0) {
              bos = dir === 1 ? -Infinity : Infinity
              for (let q = Math.max(0, t - 12); q <= t; q++) bos = dir === 1 ? Math.max(bos, c[q].high) : Math.min(bos, c[q].low)
            }
            watch[dir] = { dir, level: lv, extreme: ext, start: t, reclaimed: false, disp: false, bos, zone }
          }
        }
        const w = watch[dir]
        if (!w) continue
        if (t - w.start > confirmBars) {
          watch[dir] = null
          continue
        }
        w.extreme = dir === 1 ? Math.min(w.extreme, k.low) : Math.max(w.extreme, k.high)
        if (!w.reclaimed) {
          if ((k.close - w.level.price) * dir > 0) w.reclaimed = true
          else if (t - w.start >= reclaimBars) {
            watch[dir] = null
            continue
          }
        }
        if (w.reclaimed && isDisplacement(k, dir, a, o.minDispAtr)) w.disp = true
        if (w.reclaimed && w.disp && (k.close - w.bos) * dir > 0) {
          watch[dir] = null
          if (!canTrade || !htfAllows(dir)) continue
          if (w.zone && w.zone.signalTouch === w.zone.touches) continue // same zone visit already traded
          const s = buildSetup(dir, t, w.extreme, `${w.level.name} sweep`, w.bos, null)
          if (tryOpen(s) && w.zone) w.zone.signalTouch = w.zone.touches
        }
      }
    } else {
      for (const dir of [1, -1] as const) {
        const lv = swept[dir]
        if (lv) recentSweep[dir] = { level: lv, extreme: dir === 1 ? k.low : k.high, idx: t }
        const rs = recentSweep[dir]
        if (rs) {
          rs.extreme = dir === 1 ? Math.min(rs.extreme, k.low) : Math.max(rs.extreme, k.high)
          if (t - rs.idx > reclaimBars) recentSweep[dir] = null
        }
        if (!canTrade || !htfAllows(dir) || !isRejection(k, dir, a, o.minDispAtr)) continue

        // a) qualified touch of a valid zone
        let fired = false
        for (const z of activeZones(t)) {
          if (z.dir !== dir || z.signalTouch === z.touches) continue
          const touched = dir === 1 ? k.low <= z.top && k.close > z.bottom : k.high >= z.bottom && k.close < z.top
          if (!touched) continue
          const s = buildSetup(dir, t, dir === 1 ? k.low : k.high, `${z.tf.toUpperCase()} ${dir === 1 ? 'demand' : 'supply'} touch`, dir === 1 ? z.top : z.bottom, z)
          if (tryOpen(s)) {
            z.signalTouch = z.touches
            fired = true
          }
          break
        }
        if (fired || !rs) continue
        // b) liquidity sweep + rejection back through the level
        if ((k.close - rs.level.price) * dir <= 0) continue
        const zone = nearestZone(t, dir, rs.extreme, prox)
        if (o.requireZone && !zone) continue
        if (zone && zone.signalTouch === zone.touches) continue
        const s = buildSetup(dir, t, rs.extreme, `${rs.level.name} sweep`, rs.level.price, null)
        if (tryOpen(s)) {
          recentSweep[dir] = null
          if (zone) zone.signalTouch = zone.touches
        }
      }
    }
  }

  // ---- snapshot at the last confirmed bar
  const last = n - 1
  let profile: Profile | null = null
  if (o.profile && n > 10) {
    const [from, to] = profileRange(last)
    profile = computeProfile(c, from, to, o.profileRows, o.profileVa)
  }
  const aLast = atr[last] || 0
  const pool = n > 0 ? structuralLevels(last).filter((l) => !['poc', 'vah', 'val'].includes(l.source)) : []
  const merged = mergeLevels(pool, o.mergeAtr * aLast)
  let session: SessionDef['key'] | null = null
  if (n > 0) {
    const m = clock(c[last].time).minuteOfDay
    session = sessions.find((s) => inSession(m, s))?.key ?? null
  }
  const w = watch[1] ?? watch[-1]
  const ws = w ? { dir: w.dir, stage: !w.reclaimed ? 'swept, awaiting reclaim' : !w.disp ? 'reclaimed, awaiting displacement' : 'awaiting BOS' } : null

  return {
    n,
    atr,
    setups,
    zones,
    levels,
    merged,
    profile,
    sessionsToday,
    htfBias,
    biasTf: o.biasTf,
    structure: { trend, event: structEvent },
    session,
    watching: ws,
  }
}

function isDisplacement(k: Candle, dir: 1 | -1, atr: number, minAtr: number): boolean {
  const range = k.high - k.low
  const body = (k.close - k.open) * dir
  if (!(range > 0) || body <= 0) return false
  const closeStrength = dir === 1 ? (k.close - k.low) / range : (k.high - k.close) / range
  return body >= minAtr * atr && closeStrength >= 0.7
}

function isRejection(k: Candle, dir: 1 | -1, atr: number, minAtr: number): boolean {
  const range = k.high - k.low
  if (!(range > 0) || (k.close - k.open) * dir < 0) return false
  const closeStrength = dir === 1 ? (k.close - k.low) / range : (k.high - k.close) / range
  return closeStrength >= 0.6 && range >= minAtr * atr
}

/** Stop first when both are inside one bar (conservative), then targets in order, then trail. */
function manage(s: Setup, k: Candle, t: number, o: Z2ZOptions): void {
  const adverse = s.dir === 1 ? k.low : k.high
  if ((adverse - s.trail) * s.dir <= 0) {
    s.status = 'closed'
    s.exitIdx = t
    s.outcome = s.targets.some((x) => x.hitIdx !== null) ? 'trail' : 'stop'
    return
  }
  const fav = s.dir === 1 ? k.high : k.low
  for (const tp of s.targets) {
    if (tp.hitIdx !== null) continue
    if ((fav - tp.price) * s.dir < 0) break
    tp.hitIdx = t
  }
  const hits = s.targets.filter((x) => x.hitIdx !== null).length
  if (hits === s.targets.length) {
    s.status = 'closed'
    s.exitIdx = t
    s.outcome = 'target'
    return
  }
  const lag = o.trail === 'step1' ? 1 : o.trail === 'step2' ? 2 : o.trail === 'be' ? 1 : -1
  if (lag > 0 && hits >= lag) {
    const to = o.trail === 'be' ? s.entry : hits === lag ? s.entry : s.targets[hits - lag - 1].price
    if ((to - s.trail) * s.dir > 0) {
      s.trail = to
      s.trailIdx = t
    }
  }
}
