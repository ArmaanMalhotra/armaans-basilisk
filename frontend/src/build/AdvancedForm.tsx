import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Failure, Scenario, Vec3 } from '../types'
import { addTo, applies, autoInertia, edit, failureTargets, inertiaIsAuto, itemApplies, LIST_TITLES, LISTS, MENUS, moveFirst, PARAMS, realPath, removeFrom, SETTINGS, summary, type ListSpec, type Setting } from '../model/advanced'
import { bodyDims, isPayload, sideOf, SIDES } from '../model/geometry'
import { getPath } from '../model/scenario'
import { problems } from '../model/simple'
import { clock, readClock, sig } from '../format'
import { Label, Quantity, refused } from '../ui/controls'
import { PlacePicker } from '../ui/PlacePicker'

type Change = (s: Scenario) => void
const num = (t: string) => Number(t.trim().replace(',', '.').replace('−', '-'))

/** A box that keeps what is being typed until it makes sense. */
function Box({ value, onChange, label, placeholder, unit, mono, wide }: { value: string; onChange: (t: string) => boolean | void; label: string; placeholder?: string; unit?: string; mono?: boolean; wide?: boolean }) {
  const [text, setText] = useState<string | null>(null), [bad, setBad] = useState(false), [no, setNo] = useState<string | null>(null)
  const done = () => { if (bad && text?.trim()) setNo(refused(text, value || 'what it was')); setBad(false); setText(null) }
  return <><span className={`numbox${wide ? ' wide' : ''}${mono ? ' mono' : ''}`}><input aria-label={label} value={text ?? value} placeholder={placeholder} spellCheck={false} aria-invalid={!!no || undefined} onChange={(e) => { setText(e.target.value); setNo(null); setBad(onChange(e.target.value) === false) }} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done() }} />{unit && <em>{unit}</em>}</span>{no && <span className="refused" role="alert">{no}</span>}</>
}
function Numbers({ value, labels, unit, onChange }: { value: number[]; labels: string[]; unit?: string; onChange: (v: number[]) => void }) {
  return <span className="three">{value.map((x, i) => <span key={i} className="one"><i>{labels[i]}</i><Box label={labels[i]} value={String(Number(x.toPrecision(9)))} onChange={(t) => { const v = num(t); if (!t.trim() || !Number.isFinite(v)) return false; onChange(value.map((y, j) => (j === i ? v : y))) }} /></span>)}{unit && <em>{unit}</em>}</span>
}
const Tick = ({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) => <label className="tick"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>

/** Rates and storage are shown in the unit that suits the number when the menu opens. */
const BIG: Partial<Record<Setting['kind'], [string, string]>> = { rate: ['kbit/s', 'Mbit/s'], bytes: ['MB', 'GB'] }
const BLANK: Record<string, string> = {
  'spacecraft.comms.antenna_side_body': 'The side aimed at stations', 'spacecraft.loads[].mounted_on_body': 'Not set', 'spacecraft.loads[].payload_type': 'Not a payload', 'spacecraft.comms.band': 'Not set', 'failures[].target': 'All of them',
}
const EMPTY: Record<string, string> = {
  'simulation.output_step_s': 'same', 'failures[].end_hours': 'end', 'targets[].min_sun_elevation_deg': 'any time', 'ground_stations[].g_over_t_dBK': 'shared', 'mission.disposal_drag_area_m2': 'same', 'monte_carlo.dispersions[].mean': 'design',
  'spacecraft.comms.link.antenna_beamwidth_deg': 'ignored', 'spacecraft.comms.link.atmospheric_loss_dB': 'estimated', 'orbit<keplerian>.semi_major_axis_km': 'not used',
}

function Field({ e, path, s, onChange }: { e: Setting; path: string; s: Scenario; onChange: Change }) {
  const v = getPath(s, path), id = useId(), set = (x: unknown) => onChange(edit(s, path, x)), eng = `${e.eng}.`
  const pair = BIG[e.kind], [big] = useState(() => !!pair && v >= 1000), k = pair && big ? 1000 : 1, unit = pair ? pair[big ? 1 : 0] : e.unit
  const row = (input: ReactNode, note?: ReactNode, tall = false) => <div className={`field${tall ? ' tall' : ''}`} data-path={e.path}><Label eng={eng} tip={e.help} htmlFor={id}>{e.label}</Label><div className="input">{input}</div>{note && <p className="note plain">{note}</p>}</div>
  switch (e.kind) {
    case 'readonly': return row(<span className="value">{v}</span>)
    case 'text': case 'mono': return row(<Box label={e.label} wide mono={e.kind === 'mono'} value={v ?? ''} onChange={(t) => { if (t.trim() || e.nullable || e.kind === 'mono' || e.path.endsWith('note')) set(e.nullable && !t.trim() ? null : t) }} />, null, e.kind === 'mono')
    case 'longtext': return row(<textarea id={id} rows={3} value={v ?? ''} onChange={(x) => set(x.target.value)} />, null, true)
    case 'bool': return row(<Tick on={!!v} onChange={set}>{v ? 'Yes' : 'No'}</Tick>)
    case 'link': return row(<Tick on={!!v} onChange={set}>{v ? 'Yes' : 'No'}</Tick>)
    case 'select': return row(<select id={id} value={v ?? ''} onChange={(x) => set(x.target.value || null)}>{(e.nullable && v === null) && <option value="">{BLANK[e.path] ?? 'Not set'}</option>}{e.options!.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>)
    case 'param': return row(<select id={id} value={v} onChange={(x) => set(x.target.value)}>{PARAMS.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>)
    case 'station': return row(<select id={id} value={v ?? ''} onChange={(x) => set(x.target.value || null)}><option value="">The first one</option>{s.ground_stations.map((g) => <option key={g.name}>{g.name}</option>)}</select>)
    case 'failure_target': {
      const f = getPath(s, path.replace(/\.target$/, '')) as Failure
      return row(<select id={id} value={v ?? ''} onChange={(x) => set(x.target.value || null)}><option value="">All of them</option>{failureTargets(s, f).map((n) => <option key={n}>{n}</option>)}</select>)
    }
    case 'stations': return row(<span className="ticks">{s.ground_stations.map((g) => { const on = !v || v.includes(g.name); return <Tick key={g.name} on={on} onChange={(x) => { const now = s.ground_stations.map((q) => q.name).filter((n) => (n === g.name ? x : !v || v.includes(n))); if (now.length) set(now.length === s.ground_stations.length ? null : now) }}>{g.name}</Tick> })}{!s.ground_stations.length && 'No stations yet'}</span>, null, true)
    case 'datetime': return row(<input id={id} type="datetime-local" step={1} value={new Date(v ?? s.simulation.start_utc).toISOString().slice(0, 19)} onChange={(x) => { const d = new Date(x.target.value + 'Z'); if (!Number.isNaN(+d) && d.getUTCFullYear() >= 1990 && d.getUTCFullYear() <= 2060) set(d.toISOString().replace('.000', '')) }} />)
    case 'numbers': return row(<Box wide label={e.label} value={(v as number[]).join(', ')} onChange={(t) => { const xs = t.split(/[,;]\s*|\s+/).filter(Boolean).map(num); if (!xs.length || xs.length > 50 || !xs.every(Number.isFinite)) return false; set(xs) }} />)
    case 'axis': {
      const at = sideOf(v), free: Vec3 | null = v && !at ? v : null
      return row(<><select id={id} value={!v ? '' : at?.id ?? 'other'} onChange={(x) => { const t = x.target.value; set(t === '' ? null : t === 'other' ? [0, 0.5, 1] : SIDES.find((q) => q.id === t)!.v) }}>{e.nullable && <option value="">{BLANK[e.path] ?? 'Not set'}</option>}{SIDES.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}<option value="other">Another direction</option></select>
        {free && <Numbers value={free} labels={['To the front', 'To the left', 'To the top']} onChange={(x) => { if (x.some((y) => y !== 0)) set(x) }} />}</>, null, !!free)
    }
    case 'vec3': {
      const usual = e.path.endsWith('dimensions_m') && !v, spin = e.path.includes('tumble_rate') || e.path.includes('mrp')
      return row(<><Numbers value={usual ? bodyDims(s.spacecraft) : v} unit={e.unit} labels={spin ? ['About front', 'About left', 'About top'] : e.path.endsWith('dimensions_m') ? ['Front to back', 'Side to side', 'Top to bottom'] : ['X', 'Y', 'Z']} onChange={set} />{e.nullable && v && s.spacecraft.form_factor !== 'custom' && <button type="button" className="link" onClick={() => set(null)}>Use the usual size</button>}</>, null, true)
    }
    case 'inertia': {
      const m = v as Vec3[], auto = inertiaIsAuto(s), cross = m.some((r, i) => r.some((x, j) => i !== j && x !== 0))
      return row(<><Numbers value={[0, 1, 2].map((i) => m[i][i])} unit={e.unit} labels={['About front', 'About left', 'About top']} onChange={(x) => set(m.map((r, i) => r.map((y, j) => (i === j ? x[i] : y))))} />{auto && !cross ? <span className="value dim">From size and mass</span> : <button type="button" className="link" onClick={() => onChange(autoInertia(s))}>Work it out</button>}</>, cross && 'Cross terms are kept.', true)
    }
  }
  // ---- numbers
  const pct = e.kind === 'percent' ? 100 : 1, scale = pct / k, lo = e.min === undefined ? undefined : e.min * scale, hi = e.max === undefined ? undefined : e.max * scale, u = e.kind === 'percent' ? '%' : unit
  const write = (x: number) => set(e.kind === 'integer' ? Math.round(x) : Number((x / scale).toPrecision(12)))
  const off = v !== null && v !== undefined && lo !== undefined && hi !== undefined && (v * scale < lo - 1e-9 || v * scale > hi + 1e-9) ? `The usual range is ${sig(lo)} to ${sig(hi)}${u ? ` ${u}` : ''}.` : null
  if (e.path.endsWith('ltan_hours')) return <div data-path={e.path}><Quantity label={e.label} eng={eng} tip={e.help} value={v} min={0} max={24} step={0.25} show={clock} parse={readClock} onChange={(x) => set(x >= 24 ? 0 : x)} /></div>
  const blank = e.nullable && !(e.path === 'orbit<keplerian>.altitude_km' && (s.orbit as any).semi_major_axis_km === null)
  if (!e.fine && !blank && lo !== undefined && hi !== undefined && v !== null) {
    const log = lo >= 0 && hi / Math.max(lo, hi / 1e6) > 200
    return <div data-path={e.path}><Quantity label={e.label} eng={eng} tip={e.help} unit={u} value={v * scale} min={lo} max={hi} log={log} step={log ? undefined : (e.step ?? 0) * scale || undefined} floor={lo < 0 ? -Infinity : 0} onChange={write} note={off} /></div>
  }
  return <div className="field" data-path={e.path}><Label eng={eng} tip={e.help}>{e.label}</Label><div className="input"><Box label={e.label} unit={u} placeholder={EMPTY[e.path] ?? 'blank'} value={v === null || v === undefined ? '' : String(Number((v * scale).toPrecision(7)))}
    onChange={(t) => { if (!t.trim()) { if (blank) set(null); return } const x = num(t); if (!Number.isFinite(x) || (x < 0 && (lo ?? -1) >= 0)) return false; write(x) }} /></div>{off && <p className="note">{off}</p>}</div>
}

/** A short list: one line per item, one open at a time. */
function Items({ spec, entries, s, onChange }: { spec: ListSpec; entries: Setting[]; s: Scenario; onChange: Change }) {
  const all = (getPath(s, spec.path) ?? []) as any[], shown = all.map((x, i) => [x, i] as const).filter(([x]) => !spec.has || spec.has(x))
  const [open, setOpen] = useState<number | null>(shown.length === 1 && spec.path !== 'ground_stations' && spec.path !== 'targets' ? shown[0][1] : null)
  const key = (e: Setting) => e.path.split('[].')[1], title = spec.has === isPayload ? undefined : LIST_TITLES[spec.path], full = spec.max !== undefined && all.length >= spec.max
  return (
    <div className="list">
      {title && <h3>{title}</h3>}
      {!shown.length && spec.none && <p className="note plain">{spec.none}</p>}
      {shown.map(([x, i]) => { const fields = entries.filter((e) => itemApplies(spec.path, key(e), x)); return (
        <div key={i} className="item" data-open={open === i || undefined}>
          <button type="button" className="itemhead" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><Chevron /><b>{spec.name(x, s)}</b><span>{spec.what(x, s)}</span></button>
          {open === i && <div className="itembody">
            {fields.filter((e) => !e.fine || spec.path === 'spacecraft.comms.link.modes' || spec.path.startsWith('monte') || spec.path.startsWith('sweep')).map((e) => <Field key={e.path} e={e} path={`${spec.path}.${i}.${key(e)}`} s={s} onChange={onChange} />)}
            {!/link|monte|sweep/.test(spec.path) && fields.filter((e) => e.fine).map((e) => <Field key={e.path} e={e} path={`${spec.path}.${i}.${key(e)}`} s={s} onChange={onChange} />)}
            <p className="itemend">{spec.path === 'spacecraft.attitude.plan' && i > 0 && <button type="button" className="link" onClick={() => { onChange(moveFirst(s, spec, i)); setOpen(0) }}>Put this first</button>}{!(spec.path === 'spacecraft.comms.link.modes' && all.length === 1) && <button type="button" className="link" onClick={() => { onChange(removeFrom(s, spec, i)); setOpen(null) }}>Remove</button>}</p>
          </div>}
        </div>) })}
      {spec.add && !full && <button type="button" className="link add" onClick={() => { onChange(addTo(s, spec)); setOpen(all.length) }}>{spec.add}</button>}
    </div>
  )
}
const Chevron = () => <svg className="chev" viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M3 1l4 4-4 4" /></svg>

function Menu({ id, s, onChange }: { id: string; s: Scenario; onChange: Change }) {
  const mine = SETTINGS.filter((e) => e.group === id && applies(e, s)), single = (e: Setting) => !e.path.includes('[]'), [fine, setFine] = useState(false)
  // power users and payloads are the same list in the design, so both menus show all of an item's settings
  const loads = SETTINGS.filter((e) => e.path.startsWith('spacecraft.loads[].') && (id === 'payload' || e.group === 'power' || e.path.endsWith('data_rate_kbps')))
  const ORDER = ['payload_type', 'mounted_on_body', 'name', 'power_W', 'when', 'data_rate_kbps', 'min_soc']
  const entries = (l: ListSpec) => (l.path === 'spacecraft.loads' ? ORDER.flatMap((k) => loads.filter((e) => e.path.endsWith('.' + k))).filter((e) => id === 'payload' || !e.path.endsWith('payload_type')) : mine.filter((e) => e.path.startsWith(l.path + '[].')))
  const lists = (LISTS[id] ?? []).filter((l) => getPath(s, l.path)), inFine = (l: ListSpec) => /link|monte|sweep/.test(l.path)
  const field = (e: Setting) => <Field key={e.path} e={e} path={realPath(e.path)} s={s} onChange={onChange} />
  const list = (l: ListSpec) => <Items key={l.path} spec={l} entries={entries(l)} s={s} onChange={onChange} />
  const extra = mine.filter((e) => e.fine && single(e)), p = s.spacecraft.loads.find(isPayload)
  return (
    <>
      {mine.filter((e) => !e.fine && single(e)).map(field)}
      {id === 'places' && <PlacePicker stations={s.ground_stations} targets={s.targets} needsSun={!p || p.payload_type === 'camera'} onStations={(v) => onChange(edit(s, 'ground_stations', v))} onTargets={(v) => onChange(edit(s, 'targets', v))} />}
      {id === 'pointing' && s.spacecraft.attitude.mode === 'tumbling' ? null : lists.filter((l) => !inFine(l)).map(list)}
      {(extra.length > 0 || lists.some(inFine)) && <div className="fine">
        <button type="button" className="fineopen" aria-expanded={fine} onClick={() => setFine(!fine)}><Chevron />Fine detail</button>
        {fine && <div>{extra.map(field)}{lists.filter(inFine).map(list)}</div>}
      </div>}
    </>
  )
}

export function AdvancedForm({ design: s, open, setOpen, onChange, onFocus }: { design: Scenario; open: string[]; setOpen: (o: string[]) => void; onChange: Change; onFocus: (g: string | null, sticky?: boolean) => void }) {
  const wrong = new Set(problems(s).map((p) => p.group)), every = open.length === MENUS.length
  useEffect(() => { if (open.length === 1) onFocus(open[0], true) }, [open])
  return (
    <div className="form menus">
      {MENUS.map(({ id, title }) => { const on = open.includes(id); return (
        <section key={id} id={`g-${id}`} className="group" data-open={on || undefined} onPointerEnter={() => onFocus(id)} onPointerLeave={() => onFocus(null)}>
          <h2><button type="button" aria-expanded={on} onClick={() => setOpen(on ? open.filter((o) => o !== id) : [id])}><Chevron /><span>{title}</span><small className={wrong.has(id) ? 'tight' : undefined}>{wrong.has(id) ? 'Needs a change' : summary(id, s)}</small></button></h2>
          {on && <div className="inside">{problems(s).filter((p) => p.group === id).map((p) => <p key={p.text} className="issue">{p.text}</p>)}<Menu key={s.orbit.type} id={id} s={s} onChange={onChange} /></div>}
        </section>) })}
      <button type="button" className="link all" onClick={() => setOpen(every ? [] : MENUS.map((m) => m.id))}>{every ? 'Close all' : 'Open all'}</button>
    </div>
  )
}
