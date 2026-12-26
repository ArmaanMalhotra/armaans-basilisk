import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Scenario } from '../types'
import { problems } from '../model/simple'
import { Readouts } from './Readouts'
import { SatelliteView } from './SatelliteView'
import { AdvancedForm } from './AdvancedForm'
import { SimpleForm } from './SimpleForm'

type Mode = 'simple' | 'advanced'
/** A flight on its way: fetching the simulator first, or flying. */
export interface Busy { getting: boolean; share: number }
const MODE = 'ab.mode'
export function BuildPage({ design, onChange, onView, busy, changed, original, demo, onReset }: { design: Scenario; onChange: (s: Scenario) => void; onView: () => void; busy: Busy | null; changed: boolean; original: string | null; demo: boolean; onReset: () => void }) {
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem(MODE) === 'advanced' ? 'advanced' : 'simple')), [open, setOpen] = useState<string[]>(['orbit'])
  const choose = (m: Mode) => { setMode(m); try { localStorage.setItem(MODE, m) } catch { /* it starts in Simple next time */ } }
  const [hover, setHover] = useState<string | null>(null), [sticky, setSticky] = useState<string | null>(null), [fromScene, setFromScene] = useState<string | null>(null)
  const left = useRef<HTMLDivElement>(null)
  const issues = useMemo(() => problems(design), [design])
  const onFocus = useCallback((g: string | null, stay = false) => { if (stay) setSticky(g); else setHover(g) }, [])
  const show = (g: string) => {
    const el = document.getElementById(`g-${g}`)
    el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 900)
  }
  const pick = useCallback((g: string) => { setSticky(g); setOpen([g]); requestAnimationFrame(() => show(g)) }, [])
  useEffect(() => { document.title = `${design.name} | Armaan's Basilisk` }, [design.name])
  const active = fromScene ?? hover ?? sticky
  return (
    <main className="build">
      <div className="inputs" ref={left} {...(busy !== null ? { inert: '' } : {})}>
        <header>
          {demo && <p className="lead">Design a small satellite and see if it would work. <button type="button" className="link" onClick={() => document.querySelector<HTMLButtonElement>('.menu > button')?.click()}>Other examples</button></p>}
          <input className="title" aria-label="Name of this design" value={design.name} maxLength={120} onChange={(e) => onChange({ ...design, name: e.target.value, spacecraft: { ...design.spacecraft, name: e.target.value || 'Satellite' } })} />
          {changed ? <p>Changed from the {original}. <button type="button" className="link" onClick={onReset}>Undo my changes</button></p> : <p>{design.description}</p>}
        </header>
        <div className="modes" role="radiogroup" aria-label="How many settings to show">
          {(['simple', 'advanced'] as Mode[]).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => choose(m)}>{m === 'simple' ? 'Simple' : 'Advanced'}</button>)}
        </div>
        {mode === 'simple' ? <SimpleForm design={design} onChange={onChange} onFocus={onFocus} toAdvanced={(g) => { choose('advanced'); pick(g) }} />
          : <AdvancedForm design={design} open={open} setOpen={setOpen} onChange={onChange} onFocus={onFocus} />}
      </div>
      <div className="stage">
        <SatelliteView design={design} focus={active} turnTo={sticky} onPick={pick} onHover={setFromScene} />
        <div className="under">
          <Readouts design={design} wrong={issues.length > 0} onGo={pick} />
          <div className="go">
            {issues.map((i) => <p key={i.text} className="issue">{i.text}</p>)}
            <button type="button" className="main" disabled={issues.length > 0 || busy !== null} style={busy !== null ? { '--p': `${busy.share * 100}%` } as React.CSSProperties : undefined} data-busy={busy !== null || undefined} onClick={onView}>{busy === null ? 'View this satellite' : busy.getting ? `Getting the simulator, ${Math.round(busy.share * 100)}%` : busy.share < 0.97 ? `Flying it, ${Math.round(busy.share * 100)}%` : 'Opening the view'}</button>
          </div>
        </div>
      </div>
    </main>
  )
}
