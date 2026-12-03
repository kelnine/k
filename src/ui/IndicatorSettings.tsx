import { useEffect, useState } from 'react'
import type { IndicatorDef, SettingDef } from '../indicators'
import { getSettings, resetSettings, setSetting, subscribeSettings } from '../indicators/settings'

/**
 * Schema-driven settings dialog. Every module of an indicator is its own
 * collapsible group; changes apply live to every chart using the indicator.
 */
export function IndicatorSettings({ def, onClose }: { def: IndicatorDef; onClose(): void }) {
  const [, force] = useState(0)
  useEffect(() => subscribeSettings(() => force((x) => x + 1)), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const values = getSettings(def)
  const groups = new Map<string, SettingDef[]>()
  for (const s of def.settings ?? []) groups.set(s.group, [...(groups.get(s.group) ?? []), s])
  const [open, setOpen] = useState<string | null>([...groups.keys()][0] ?? null)

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-label={`${def.name} settings`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>{def.name}</span>
          <button className="modal-x" onClick={onClose} title="Close">
            ×
          </button>
        </div>
        <div className="modal-body">
          {[...groups.entries()].map(([group, items]) => (
            <section key={group} className={`set-group${open === group ? ' open' : ''}`}>
              <button className="set-group-head" onClick={() => setOpen(open === group ? null : group)}>
                <span>{group}</span>
                <span className="set-caret">{open === group ? '▾' : '▸'}</span>
              </button>
              {open === group && (
                <div className="set-rows">
                  {items.map((s) => (
                    <label key={s.key} className="set-row">
                      <span className="set-label">{s.label}</span>
                      <Control def={def} s={s} value={values[s.key]} />
                    </label>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
        <div className="modal-foot">
          <button className="bar-btn" onClick={() => resetSettings(def)}>
            Reset to defaults
          </button>
          <button className="bar-btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

function Control({ def, s, value }: { def: IndicatorDef; s: SettingDef; value: boolean | number | string }) {
  switch (s.type) {
    case 'bool':
      return <input type="checkbox" checked={value as boolean} onChange={(e) => setSetting(def, s.key, e.target.checked)} />
    case 'number':
      return (
        <input
          type="number"
          className="set-num"
          value={value as number}
          min={s.min}
          max={s.max}
          step={s.step}
          onChange={(e) => {
            const v = parseFloat(e.target.value)
            if (Number.isFinite(v)) setSetting(def, s.key, Math.min(s.max ?? v, Math.max(s.min ?? v, v)))
          }}
        />
      )
    case 'select':
      return (
        <select className="set-select" value={value as string} onChange={(e) => setSetting(def, s.key, e.target.value)}>
          {s.options.map((op) => (
            <option key={op.value} value={op.value}>
              {op.label}
            </option>
          ))}
        </select>
      )
    case 'color':
      return <input type="color" className="set-color" value={value as string} onChange={(e) => setSetting(def, s.key, e.target.value)} />
  }
}
