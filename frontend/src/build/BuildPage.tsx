import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Scenario } from '../types'
import { problems } from '../model/simple'
import { Readouts } from './Readouts'
import { SatelliteView } from './SatelliteView'
import { SimpleForm } from './SimpleForm'

export type Mode = 'simple' | 'advanced'
export function BuildPage({ design, onChange, onView, busy, changed, onReset }: { design: Scenario; onChange: (s: Scenario) => void; onView: () => void; busy: string | null; changed: boolean; onReset: () => void }) {
  const [mode, setMode] = useState<Mode>('simple')
  const [hover, setHover] = useState<string | null>(null), [sticky, setSticky] = useState<string | null>(null), [fromScene, setFromScene] = useState<string | null>(null)
  const left = useRef<HTMLDivElement>(null)
  const issues = useMemo(() => problems(design), [design])
  const onFocus = useCallback((g: string | null, stay = false) => { if (stay) setSticky(g); else setHover(g) }, [])
  const pick = useCallback((g: string) => {
    setSticky(g)
    const el = document.getElementById(`g-${g}`)
    el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 900)
  }, [])
  useEffect(() => { document.title = `${design.name} | Armaan's Basilisk` }, [design.name])
  const active = fromScene ?? hover ?? sticky
  return (
    <main className="build">
      <div className="inputs" ref={left}>
        <header>
          <input className="title" aria-label="Name of this design" value={design.name} maxLength={120} onChange={(e) => onChange({ ...design, name: e.target.value, spacecraft: { ...design.spacecraft, name: e.target.value || 'Satellite' } })} />
          <p>{design.description}{changed && <> <button type="button" className="link" onClick={onReset}>Undo my changes</button></>}</p>
        </header>
        <SimpleForm design={design} onChange={onChange} onFocus={onFocus} toAdvanced={() => setMode('advanced')} />
      </div>
      <div className="stage">
        <SatelliteView design={design} focus={active} turnTo={sticky} onPick={pick} onHover={setFromScene} />
        <div className="under">
          <Readouts design={design} onGo={pick} />
          <div className="go">
            {issues.map((i) => <p key={i.text} className="issue">{i.text}</p>)}
            <button type="button" className="main" disabled={issues.length > 0 || !!busy} onClick={onView}>{busy ?? 'View this satellite'}</button>
          </div>
        </div>
      </div>
    </main>
  )
}
