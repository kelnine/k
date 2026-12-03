import type { SettingDef, SettingValues } from '../index'

/**
 * Every tunable of the Zone-to-Zone Liquidity Suite. Each module has its own
 * settings group so it can be switched off or tuned on its own. Defaults aim
 * for a clean chart: one setup, the nearest zone on each side, a handful of
 * levels, no history.
 */

const G = {
  zones: 'Supply / demand zones',
  levels: 'Structural levels',
  sessions: 'Session liquidity',
  entry: 'Entry confirmation',
  risk: 'Risk & targets',
  trade: 'Trade display',
  profile: 'Volume profile',
  ema: 'Moving averages',
  dash: 'Dashboard',
}

const sel = (...opts: [string, string][]) => opts.map(([value, label]) => ({ value, label }))

export const Z2Z_SETTINGS: SettingDef[] = [
  // ---- zones
  { group: G.zones, key: 'zones4h', label: '4H zones', type: 'bool', default: true },
  { group: G.zones, key: 'zones1h', label: '1H zones', type: 'bool', default: false },
  { group: G.zones, key: 'zonesD', label: 'Daily zones', type: 'bool', default: false },
  {
    group: G.zones,
    key: 'zoneRequire',
    label: 'Zone must have',
    type: 'select',
    default: 'bosOrSweep',
    options: sel(['bosOrSweep', 'Displacement + (BOS or liquidity sweep)'], ['bos', 'Displacement + BOS'], ['displacement', 'Displacement only']),
  },
  { group: G.zones, key: 'zoneDispAtr', label: 'Displacement leg ≥ (HTF ATR)', type: 'number', default: 1.5, min: 0.5, max: 5, step: 0.1 },
  { group: G.zones, key: 'zoneBosBars', label: 'BOS must follow within (HTF bars)', type: 'number', default: 6, min: 1, max: 30, step: 1 },
  { group: G.zones, key: 'zoneMaxHeightAtr', label: 'Max zone height (HTF ATR)', type: 'number', default: 0.8, min: 0.2, max: 3, step: 0.1 },
  {
    group: G.zones,
    key: 'zoneInvalidation',
    label: 'Invalidate on',
    type: 'select',
    default: 'close',
    options: sel(['close', 'Candle close beyond zone'], ['htfClose', 'HTF candle close beyond zone'], ['wick', 'Any trade beyond zone']),
  },
  { group: G.zones, key: 'zoneBreakAtr', label: 'Break buffer (ATR)', type: 'number', default: 0.1, min: 0, max: 2, step: 0.05 },
  { group: G.zones, key: 'zoneMaxTouches', label: 'Retire after touches (0 = never)', type: 'number', default: 3, min: 0, max: 10, step: 1 },
  { group: G.zones, key: 'zoneMaxDistAtr', label: 'Hide zones farther than (HTF ATR)', type: 'number', default: 8, min: 1, max: 50, step: 1 },

  // ---- levels
  { group: G.levels, key: 'showLevels', label: 'Show levels', type: 'bool', default: true },
  { group: G.levels, key: 'levelsPerSide', label: 'Levels shown above / below price', type: 'number', default: 3, min: 1, max: 10, step: 1 },
  { group: G.levels, key: 'mergeAtr', label: 'Merge levels closer than (ATR)', type: 'number', default: 0.6, min: 0, max: 5, step: 0.1 },
  { group: G.levels, key: 'swingStrength', label: 'Swing strength (bars each side)', type: 'number', default: 6, min: 2, max: 30, step: 1 },
  { group: G.levels, key: 'levelSwings', label: 'Use swing highs / lows', type: 'bool', default: true },
  { group: G.levels, key: 'levelHtf', label: 'Use HTF support / resistance', type: 'bool', default: true },
  { group: G.levels, key: 'levelSessions', label: 'Use session highs / lows', type: 'bool', default: true },
  { group: G.levels, key: 'levelPd', label: 'Use previous day high / low', type: 'bool', default: true },
  { group: G.levels, key: 'levelProfile', label: 'Use POC / VAH / VAL', type: 'bool', default: true },

  // ---- sessions
  { group: G.sessions, key: 'nyPm', label: 'NY PM session (13:30–16:00)', type: 'bool', default: false },
  { group: G.sessions, key: 'sessionBoxes', label: 'Session range boxes', type: 'bool', default: false },

  // ---- entry
  {
    group: G.entry,
    key: 'entryMode',
    label: 'Entry mode',
    type: 'select',
    default: 'confirmed',
    options: sel(['confirmed', 'Confirmed: sweep → reclaim → displacement → BOS/CHoCH'], ['aggressive', 'Aggressive: zone touch or sweep + rejection']),
  },
  { group: G.entry, key: 'retest', label: 'Wait for retest before entry', type: 'bool', default: false },
  { group: G.entry, key: 'requireZone', label: 'Require a valid zone nearby', type: 'bool', default: true },
  { group: G.entry, key: 'zoneProxAtr', label: 'Zone proximity (ATR)', type: 'number', default: 1, min: 0, max: 10, step: 0.25 },
  {
    group: G.entry,
    key: 'htfFilter',
    label: 'HTF trend filter',
    type: 'select',
    default: 'off',
    options: sel(['off', 'Off (trade both zones)'], ['notAgainst', 'Not against HTF bias'], ['strict', 'Only with HTF bias']),
  },
  { group: G.entry, key: 'biasTf', label: 'HTF bias timeframe', type: 'select', default: '4h', options: sel(['1h', '1H'], ['4h', '4H'], ['1d', 'Daily']) },
  { group: G.entry, key: 'minDispAtr', label: 'Min displacement candle (ATR)', type: 'number', default: 1, min: 0, max: 5, step: 0.1 },
  { group: G.entry, key: 'reclaimMin', label: 'Reclaim window (minutes)', type: 'number', default: 120, min: 5, max: 1440, step: 5 },
  { group: G.entry, key: 'confirmMin', label: 'Confirmation window (minutes)', type: 'number', default: 240, min: 5, max: 2880, step: 5 },
  { group: G.entry, key: 'retestMin', label: 'Retest window (minutes)', type: 'number', default: 180, min: 5, max: 2880, step: 5 },

  // ---- risk & targets
  { group: G.risk, key: 'slBufferAtr', label: 'Stop buffer beyond sweep (ATR)', type: 'number', default: 0.2, min: 0, max: 3, step: 0.05 },
  { group: G.risk, key: 'minRiskAtr', label: 'Min stop distance (ATR)', type: 'number', default: 0.8, min: 0, max: 5, step: 0.1 },
  { group: G.risk, key: 'maxRiskAtr', label: 'Skip if stop wider than (ATR)', type: 'number', default: 5, min: 0.5, max: 20, step: 0.5 },
  { group: G.risk, key: 'maxTargets', label: 'Max targets (TP1–TP4)', type: 'number', default: 4, min: 1, max: 4, step: 1 },
  { group: G.risk, key: 'minTpR', label: 'Nearest target at least (R)', type: 'number', default: 0.6, min: 0.1, max: 5, step: 0.1 },
  { group: G.risk, key: 'maxTpR', label: 'Ignore targets beyond (R)', type: 'number', default: 12, min: 2, max: 50, step: 1 },
  { group: G.risk, key: 'bonusZone', label: 'BONUS = opposite zone', type: 'bool', default: true },
  { group: G.risk, key: 'rrFallback', label: 'Fixed R:R fallback when no levels', type: 'bool', default: false },
  {
    group: G.risk,
    key: 'trail',
    label: 'Trailing stop',
    type: 'select',
    default: 'step1',
    options: sel(['off', 'Off'], ['be', 'Breakeven after TP1'], ['step1', 'Step: TP1→entry, TP2→TP1, …'], ['step2', 'Step: TP2→entry, TP3→TP1, …']),
  },
  { group: G.risk, key: 'cooldownBars', label: 'Bars to wait after a trade', type: 'number', default: 3, min: 0, max: 100, step: 1 },

  // ---- trade display
  { group: G.trade, key: 'showHistory', label: 'Show past setups as markers', type: 'bool', default: false },
  { group: G.trade, key: 'showChecks', label: 'Target-hit checkmarks', type: 'bool', default: true },
  { group: G.trade, key: 'showTrail', label: 'Trailing stop line', type: 'bool', default: true },
  { group: G.trade, key: 'axisTags', label: 'Price tags on axis', type: 'bool', default: true },
  { group: G.trade, key: 'keepClosedHours', label: 'Keep a closed setup visible for (hours)', type: 'number', default: 8, min: 0, max: 240, step: 1 },
  { group: G.trade, key: 'setupExtendBars', label: 'Extend live setup right (bars)', type: 'number', default: 10, min: 2, max: 60, step: 1 },

  // ---- volume profile
  { group: G.profile, key: 'profile', label: 'Fixed range volume profile', type: 'bool', default: true },
  {
    group: G.profile,
    key: 'profileAnchor',
    label: 'Anchor',
    type: 'select',
    default: 'auto',
    options: sel(['auto', 'Auto (session ≤15m, swing above)'], ['day', 'Current trading day'], ['swing', 'Last confirmed major swing'], ['bars', 'Fixed lookback']),
  },
  { group: G.profile, key: 'profileBars', label: 'Lookback bars (fixed mode)', type: 'number', default: 200, min: 20, max: 2000, step: 10 },
  { group: G.profile, key: 'profileRows', label: 'Rows', type: 'number', default: 24, min: 6, max: 80, step: 1 },
  { group: G.profile, key: 'profileWidth', label: 'Width (% of range)', type: 'number', default: 30, min: 5, max: 100, step: 5 },
  { group: G.profile, key: 'profileOpacity', label: 'Opacity (%)', type: 'number', default: 35, min: 5, max: 100, step: 5 },
  { group: G.profile, key: 'profileVa', label: 'Value area (%)', type: 'number', default: 70, min: 50, max: 95, step: 1 },

  // ---- EMAs
  { group: G.ema, key: 'ema9', label: 'EMA 9', type: 'bool', default: false },
  { group: G.ema, key: 'ema9Color', label: 'EMA 9 colour', type: 'color', default: '#5c9ded' },
  { group: G.ema, key: 'ema21', label: 'EMA 21', type: 'bool', default: false },
  { group: G.ema, key: 'ema21Color', label: 'EMA 21 colour', type: 'color', default: '#e0a84f' },
  { group: G.ema, key: 'ema50', label: 'EMA 50', type: 'bool', default: false },
  { group: G.ema, key: 'ema50Color', label: 'EMA 50 colour', type: 'color', default: '#b07fd8' },
  { group: G.ema, key: 'ema200', label: 'EMA 200', type: 'bool', default: false },
  { group: G.ema, key: 'ema200Color', label: 'EMA 200 colour', type: 'color', default: '#d86a6a' },

  // ---- dashboard
  { group: G.dash, key: 'dashboard', label: 'Show dashboard', type: 'bool', default: true },
]

export type EntryMode = 'confirmed' | 'aggressive'
export type Invalidation = 'close' | 'htfClose' | 'wick'
export type HtfFilter = 'off' | 'notAgainst' | 'strict'
export type TrailMode = 'off' | 'be' | 'step1' | 'step2'
export type ZoneRequire = 'bosOrSweep' | 'bos' | 'displacement'
export type ProfileAnchor = 'auto' | 'day' | 'swing' | 'bars'

export interface Z2ZOptions {
  zones4h: boolean
  zones1h: boolean
  zonesD: boolean
  zoneRequire: ZoneRequire
  zoneDispAtr: number
  zoneBosBars: number
  zoneMaxHeightAtr: number
  zoneInvalidation: Invalidation
  zoneBreakAtr: number
  zoneMaxTouches: number
  zoneMaxDistAtr: number
  showLevels: boolean
  levelsPerSide: number
  mergeAtr: number
  swingStrength: number
  levelSwings: boolean
  levelHtf: boolean
  levelSessions: boolean
  levelPd: boolean
  levelProfile: boolean
  nyPm: boolean
  sessionBoxes: boolean
  entryMode: EntryMode
  retest: boolean
  requireZone: boolean
  zoneProxAtr: number
  htfFilter: HtfFilter
  biasTf: '1h' | '4h' | '1d'
  minDispAtr: number
  reclaimMin: number
  confirmMin: number
  retestMin: number
  slBufferAtr: number
  minRiskAtr: number
  maxRiskAtr: number
  maxTargets: number
  minTpR: number
  maxTpR: number
  bonusZone: boolean
  rrFallback: boolean
  trail: TrailMode
  cooldownBars: number
  showHistory: boolean
  showChecks: boolean
  showTrail: boolean
  axisTags: boolean
  keepClosedHours: number
  setupExtendBars: number
  profile: boolean
  profileAnchor: ProfileAnchor
  profileBars: number
  profileRows: number
  profileWidth: number
  profileOpacity: number
  profileVa: number
  ema9: boolean
  ema9Color: string
  ema21: boolean
  ema21Color: string
  ema50: boolean
  ema50Color: string
  ema200: boolean
  ema200Color: string
  dashboard: boolean
}

export function resolveOptions(values: Partial<SettingValues> = {}): Z2ZOptions {
  const out: Record<string, unknown> = {}
  for (const s of Z2Z_SETTINGS) {
    const v = values[s.key]
    out[s.key] = v !== undefined && typeof v === typeof s.default ? v : s.default
  }
  return out as unknown as Z2ZOptions
}
