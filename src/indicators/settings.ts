import type { IndicatorDef, SettingValues } from './index'

/**
 * Per-indicator user settings, persisted in localStorage and shared by every
 * chart. Values are always merged over the indicator's declared defaults, so
 * adding a new setting never breaks an older saved blob.
 */

const KEY = (id: string) => `kcharts:ind-settings:${id}`
const listeners = new Set<() => void>()
const cache = new Map<string, SettingValues>()

function read(id: string): SettingValues {
  try {
    const raw = localStorage.getItem(KEY(id))
    return raw ? (JSON.parse(raw) as SettingValues) : {}
  } catch {
    return {}
  }
}

export function getSettings(def: IndicatorDef): SettingValues {
  const hit = cache.get(def.id)
  if (hit) return hit
  const out: SettingValues = {}
  const saved = read(def.id)
  for (const s of def.settings ?? []) {
    const v = saved[s.key]
    out[s.key] = v !== undefined && typeof v === typeof s.default ? v : s.default
  }
  cache.set(def.id, out)
  return out
}

export function setSetting(def: IndicatorDef, key: string, value: boolean | number | string): void {
  const next = { ...getSettings(def), [key]: value }
  cache.set(def.id, next)
  try {
    localStorage.setItem(KEY(def.id), JSON.stringify(next))
  } catch {
    /* storage unavailable: setting still applies for this session */
  }
  listeners.forEach((fn) => fn())
}

export function resetSettings(def: IndicatorDef): void {
  cache.delete(def.id)
  try {
    localStorage.removeItem(KEY(def.id))
  } catch {
    /* ignore */
  }
  listeners.forEach((fn) => fn())
}

export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
