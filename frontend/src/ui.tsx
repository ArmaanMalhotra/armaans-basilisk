// Small shared UI building blocks (form fields, cards, badges).
import { ReactNode, useEffect, useState } from 'react'
import type { TrustLabel, Vec3 } from './types'
import { AXES } from './util'

export function Section({ title, children, defaultOpen = true, right, help }: {
  title: string; children: ReactNode; defaultOpen?: boolean; right?: ReactNode; help?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className={`card section ${open ? 'open' : ''}`}>
      <header onClick={() => setOpen(!open)}>
        <span className="chev">{open ? '▾' : '▸'}</span>
        <h3>{title}</h3>
        {help && <span className="muted small help-inline">{help}</span>}
        <span className="spacer" />
        <span onClick={(e) => e.stopPropagation()}>{right}</span>
      </header>
      {open && <div className="section-body">{children}</div>}
    </section>
  )
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`field ${wide ? 'wide' : ''}`} title={hint}>
      <span className="field-label">{label}{hint && <span className="hint-dot" title={hint}>?</span>}</span>
      {children}
    </label>
  )
}

/** Number input that lets the user type freely (e.g. "0." or "-") and commits valid numbers. */
export function Num({ value, onChange, step, min, max, nullable, placeholder, width }: {
  value: number | null | undefined; onChange: (v: number | null) => void; step?: number; min?: number; max?: number
  nullable?: boolean; placeholder?: string; width?: number
}) {
  const [text, setText] = useState(value === null || value === undefined ? '' : String(value))
  useEffect(() => {
    const cur = text.trim() === '' ? null : Number(text)
    if (cur !== value) setText(value === null || value === undefined ? '' : String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <input
      type="number" className="num" value={text} step={step ?? 'any'} min={min} max={max} placeholder={placeholder}
      style={width ? { width } : undefined}
      onChange={(e) => {
        setText(e.target.value)
        const t = e.target.value.trim()
        if (t === '') { if (nullable) onChange(null); return }
        const n = Number(t)
        if (Number.isFinite(n)) onChange(n)
      }}
      onBlur={() => { if (text.trim() === '' && !nullable && value !== null && value !== undefined) setText(String(value)) }}
    />
  )
}

export function Text({ value, onChange, placeholder, mono }: { value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean }) {
  return <input type="text" className={mono ? 'mono' : ''} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
}

export function Select<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string }[] | readonly T[]
}) {
  const opts = (options as any[]).map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)}>
      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
  )
}

export function AxisPicker({ value, onChange }: { value: Vec3; onChange: (v: Vec3) => void }) {
  const known = AXES.find((a) => a.v.every((x, i) => x === value[i]))
  const [custom, setCustom] = useState(!known)
  if (custom) {
    return (
      <span className="axis-custom">
        {[0, 1, 2].map((i) => (
          <Num key={i} width={56} value={value[i]} onChange={(n) => { const v = [...value] as Vec3; v[i] = n ?? 0; onChange(v) }} />
        ))}
        <button className="link" onClick={(e) => { e.preventDefault(); setCustom(false); onChange([0, 0, 1]) }}>axes</button>
      </span>
    )
  }
  return (
    <select value={known?.label ?? '+Z'} onChange={(e) => {
      if (e.target.value === 'custom') { setCustom(true); return }
      onChange(AXES.find((a) => a.label === e.target.value)!.v)
    }}>
      {AXES.map((a) => <option key={a.label} value={a.label}>{a.label}</option>)}
      <option value="custom">custom…</option>
    </select>
  )
}

export function Stat({ label, value, unit, tone, sub }: { label: string; value: ReactNode; unit?: string; tone?: 'good' | 'bad' | 'warn'; sub?: ReactNode }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}{unit && <span className="unit"> {unit}</span>}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

const LEVEL_TEXT: Record<TrustLabel['level'], string> = {
  validated: 'validated',
  first_order: 'first-order model',
  app_logic: 'app logic',
  caution: 'caution',
}
export function TrustBadges({ trust }: { trust: TrustLabel[] }) {
  return (
    <div className="trust">
      {trust.map((t) => (
        <div key={t.component} className={`trust-item ${t.level}`} title={t.detail}>
          <span className="trust-level">{LEVEL_TEXT[t.level]}</span>
          <span className="trust-comp">{t.component}</span>
          <div className="trust-detail">{t.detail}</div>
        </div>
      ))}
    </div>
  )
}

export function Progress({ value, label }: { value: number; label?: string }) {
  return (
    <div className="progress">
      <div className="bar" style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
      {label && <span>{label}</span>}
    </div>
  )
}

export function ErrorBox({ error, onClose }: { error: string | null; onClose?: () => void }) {
  if (!error) return null
  return (
    <div className="error-box">
      <pre>{error}</pre>
      {onClose && <button className="link" onClick={onClose}>dismiss</button>}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty muted">{children}</div>
}
