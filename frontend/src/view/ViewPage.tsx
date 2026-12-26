import { useEffect, useMemo, useRef, useState } from 'react'
import { Flight } from '../model/flight'
import { caseName, chanceText, eventText, fixText, keyNumbers, verdict } from '../model/verdict'
import { stationFinding } from '../model/findings'
import { upgradeScenario } from '../model/scenario'
import type { Scenario } from '../types'
import type { ViewName } from '../three/globeScene'
import { Clock } from './clock'
import { Detail } from './Detail'
import { Globe } from './Globe'
import { Layers, type LayerId } from './Layers'
import { TimeBar } from './TimeBar'
import { inBrowser, type Case, type Flown, type Source, type Study } from './result'

const wide = () => matchMedia('(min-width: 861px)').matches
export function ViewPage({ source, onBack, onDesign }: { source: Source; onBack: () => void; onDesign: (d: Scenario) => void }) {
  const [main, setMain] = useState<Flown | null>(null), [study, setStudy] = useState<Study | null>(null), [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    setMain(null); setStudy(null); setError(null)
    source.first().then((x) => { if (!gone) { setMain(x); onDesign(upgradeScenario(x.run.scenario)) } }, (e) => { if (!gone) setError(e.message) })
    source.study((s) => { if (!gone) setStudy(s) }, () => gone).catch(() => {})
    return () => { gone = true }
  }, [source.key])
  if (error) return <main className="blank"><p>{error}</p><button type="button" className="second" onClick={onBack}>Back to Build</button></main>
  if (!main) return <main className="blank" aria-busy="true"><p>Opening the flight…</p></main>
  return <Flying key={source.key} source={source} main={main} study={study} />
}

function Flying({ source, main, study }: { source: Source; main: Flown; study: Study | null }) {
  const [shown, setShown] = useState<{ id: Case['id'] | 'first'; data: Flown }>({ id: 'first', data: main }), [loading, setLoading] = useState<string | null>(null)
  const flight = useMemo(() => new Flight(shown.data.viz), [shown.data]), clock = useMemo(() => new Clock(), [])
  clock.end = flight.end
  useEffect(() => () => clock.stop(), [clock])
  const [layers, setLayers] = useState<Record<LayerId, boolean>>({ data: true, solar: true, battery: false, camera: false, shadow: false }), [view, setView] = useState<ViewName>('whole'), [big, setBig] = useState(wide)
  useEffect(() => { const m = matchMedia('(min-width: 861px)'), f = () => setBig(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  const kept = useRef(new Map<string, Flown>([['first', main]]))
  const pick = async (id: Case['id'] | 'first') => {
    const c = study?.cases.find((x) => x.id === id)
    let d = kept.current.get(id)
    if (!d && c) { setLoading(id); try { d = await source.other(c); kept.current.set(id, d) } catch { /* stay on what is shown */ } setLoading(null) }
    if (d) setShown({ id, data: d })
  }
  const first = main.run, name = first.scenario.name, now = study?.cases.find((c) => c.id === shown.id)
  const p = now?.problem ?? study?.problem, say = p && verdict(p, shown.data.viz)
  useEffect(() => { document.title = `${name} | Armaan's Basilisk` }, [name])
  const chance = shown.id === 'first' ? study?.chance : shown.id === 'fix' ? study?.chance_fix : null
  const event = now && now.id !== 'fix' ? eventText(now) : null
  return (
    <main className="view">
      <section className="hook" aria-label="Result">
        <Globe run={shown.data.run} flight={flight} clock={clock} layers={layers} inset={big ? 0.34 : 0} view={view} onView={setView} fresh={shown.id} />
        <div className="say">
          <h1>{name}</h1>
          {event && <p className="event">{event}</p>}
          {say ? <><h2 className={say.tone}>{say.head}</h2><p className="body">{say.body}</p></> : <p className="body">Working out the verdict…</p>}
          {study && shown.id === 'first' && study.problem.id !== 'ok' && <p className={study.fix && !study.fix.none ? 'fix' : 'fix none'}>{study.fix ? `${fixText(study.fix, study.problem, study.chance_fix)}${study.fix.none && study.problem.id === 'no_contact' ? ` ${stationFinding(study.stations, study.problem) ?? ''}` : ''}${!study.fix.none && !study.chance_fix && !study.done ? ' Still being checked.' : ''}` : 'Testing fixes…'}</p>}
          {first.scenario.spacecraft.loads.some((l) => l.payload_type === 'laser') && <p className="caveat">Only the laser’s power and aim are simulated.</p>}
          {inBrowser(first) && <p className="caveat">Flown in your browser, on a copy of Basilisk.</p>}
          {p && <dl>{keyNumbers(p, shown.data.run).map((k) => <div key={k.label}><dt>{k.label}</dt><dd className={k.tone === 'good' ? '' : k.tone}>{k.value}</dd></div>)}</dl>}
          {(shown.id === 'first' || shown.id === 'fix') && <p className="chance">{chance ? chanceText(chance) : study && !study.done ? `Test runs: ${study.progress?.stage.startsWith('chance') ? `${study.progress.done} of ${study.progress.total}` : 'waiting'}` : ''}</p>}
        </div>
        <Layers run={shown.data.run} flight={flight} clock={clock} on={layers} set={setLayers}>
          {study && study.cases.length > 0 && <li className="whatif"><label>What if<select value={shown.id} onChange={(e) => pick(e.target.value as Case['id'])} disabled={!!loading}>
            <option value="first">As designed</option>{study.cases.map((c) => <option key={c.id} value={c.id}>{caseName(c, study.fix)}</option>)}</select></label></li>}
        </Layers>
        <div className="viewbtns" role="group" aria-label="View">{(['whole', 'close'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v === 'whole' ? 'Whole orbit' : 'Close up'}</button>)}</div>
        <TimeBar run={shown.data.run} flight={flight} clock={clock} />
        <a className="more" href="#detail" onClick={(e) => { e.preventDefault(); document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth' }) }}>More detail<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.600" aria-hidden><path d="m3 6 5 5 5-5" /></svg></a>
      </section>
      <Detail run={shown.data.run} flight={flight} clock={clock} study={study} first={main.run} source={source} now={now ?? null} />
    </main>
  )
}
