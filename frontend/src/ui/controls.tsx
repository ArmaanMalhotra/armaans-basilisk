import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { sig } from '../format'

/** A label that explains itself when pointed at or focused. */
export function Label({ children, eng, tip, htmlFor }: { children: ReactNode; eng?: string; tip?: string; htmlFor?: string }) {
  const id = useId()
  return (
    <span className="label">
      <label htmlFor={htmlFor}>{children}</label>
      {tip && <span className="tip" tabIndex={0} role="note" aria-describedby={id}><i aria-hidden>i</i><span id={id} role="tooltip">{tip}{eng && <b> {eng}</b>}</span></span>}
    </span>
  )
}

/** What to say when something typed cannot be used. Nothing changes silently. */
export const refused = (t: string, kept: string) => `“${t.trim()}” cannot be used here, so it stays at ${kept}.`

const STEPS = 1000
export interface QuantityProps { floor?: number; label: string; eng?: string; tip?: string; unit?: string; value: number; min: number; max: number; log?: boolean; step?: number; onChange: (v: number) => void; note?: ReactNode; show?: (v: number) => string; parse?: (t: string) => number }
/** Slider with a number box. The slider covers the usual range; the box takes any number the design allows. */
export function Quantity({ floor = 0, label, eng, tip, unit, value, min, max, log, step, onChange, note, show, parse }: QuantityProps) {
  const id = useId(), [text, setText] = useState<string | null>(null), [no, setNo] = useState<string | null>(null), zero = log && min <= 0, lo = zero ? max / 1e5 : min
  const at = (v: number) => (log ? (v <= 0 ? 0 : Math.log(Math.max(v, lo) / lo) / Math.log(max / lo)) : (v - min) / (max - min)) * STEPS
  const from = (p: number) => {
    if (p <= 0) return min
    const v = log ? lo * (max / lo) ** (p / STEPS) : min + (max - min) * p / STEPS
    return step ? Math.round(v / step) * step : Number(v.toPrecision(log ? 2 : 3))
  }
  const tidy = (v: number) => Number(v.toPrecision(10))
  const shown = text ?? (parse && show ? show(value) : String(Number(value.toPrecision(5))))
  const read = (t: string) => { const v = parse ? parse(t) : Number(t.replace(',', '.').replace('−', '-')); return t.trim() && Number.isFinite(v) && v >= floor ? v : null }
  const commit = (t: string) => { setText(t); setNo(null); const v = read(t); if (v !== null) onChange(v) }
  const done = () => { if (text?.trim() && read(text) === null) setNo(refused(text, show ? show(value) : `${sig(value)}${unit ? ` ${unit}` : ''}`)); setText(null) }
  const pos = Math.max(0, Math.min(STEPS, at(value)))
  return (
    <div className="field quantity">
      <Label eng={eng} tip={tip} htmlFor={id}>{label}</Label>
      <input type="range" min={0} max={STEPS} value={pos} style={{ '--p': `${pos / STEPS * 100}%` } as React.CSSProperties} aria-label={label} aria-valuetext={show ? show(value) : `${sig(value)} ${unit ?? ''}`}
        onKeyDown={(e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d && step && !log) { e.preventDefault(); onChange(tidy(Math.max(min, Math.min(max, (Math.round(value / step) + d) * step)))) } else if (d) { e.preventDefault(); onChange(tidy(from(Math.max(0, Math.min(STEPS, pos + d * 10))))) } }}
        onChange={(e) => onChange(tidy(from(Number(e.target.value))))} />
      <span className="numbox"><input id={id} inputMode="decimal" size={6} value={shown} onChange={(e) => commit(e.target.value)} aria-invalid={!!no || undefined} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done() }} />{unit && <em>{unit}</em>}</span>
      {no ? <p className="note" role="alert">{no}</p> : note && <p className="note">{note}</p>}
    </div>
  )
}

export interface Option<T> { value: T; label: string; icon?: ReactNode }
/** A row of picture buttons, one of which is chosen. */
export function Choice<T>({ label, eng, tip, value, options, onChange, eq = Object.is, compact }: { label: string; eng?: string; tip?: string; value: T | null; options: Option<T>[]; onChange: (v: T) => void; eq?: (a: T, b: T) => boolean; compact?: boolean }) {
  const name = useId(), ref = useRef<HTMLDivElement>(null)
  const k = options.findIndex((o) => value !== null && eq(o.value, value))
  const move = (d: number) => { const n = (Math.max(0, k) + d + options.length) % options.length; onChange(options[n].value); ref.current?.querySelectorAll<HTMLButtonElement>('button')[n]?.focus() }
  return (
    <div className="field choice">
      <Label eng={eng} tip={tip}>{label}</Label>
      <div className={compact ? 'options compact' : 'options'} role="radiogroup" aria-label={label} ref={ref} style={{ '--n': options.length === 8 ? 4 : options.length } as React.CSSProperties}
        onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1) } if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1) } }}>
        {options.map((o, i) => (
          <button key={name + i} type="button" role="radio" aria-checked={i === k} tabIndex={i === Math.max(0, k) ? 0 : -1} onClick={() => { if (i !== k) onChange(o.value) }}>{o.icon}<span>{o.label}</span></button>
        ))}
      </div>
    </div>
  )
}

export function Select<T extends string>({ label, eng, tip, value, options, onChange }: { label: string; eng?: string; tip?: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId()
  return (
    <div className="field select">
      <Label eng={eng} tip={tip} htmlFor={id}>{label}</Label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </div>
  )
}

/** A header menu. Closes on a click elsewhere, Escape, or a choice. */
export function Menu({ label, title, children, wide }: { label: ReactNode; title: string; children: (close: () => void) => ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus() } }
    addEventListener('pointerdown', out); addEventListener('keydown', key)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', key) }
  }, [open])
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="quiet" aria-haspopup="true" aria-expanded={open} aria-label={title} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className={wide ? 'sheet wide' : 'sheet'}>{children(() => setOpen(false))}</div>}
    </div>
  )
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close() }} aria-label={title}>
      <div className="dialog"><button type="button" className="close" aria-label="Close" onClick={() => ref.current?.close()}>×</button><h2>{title}</h2>{children}</div>
    </dialog>
  )
}
