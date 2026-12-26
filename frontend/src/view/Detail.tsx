import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Flight } from '../model/flight'
import type { RunMeta } from '../types'
import { batteryFinding, chanceFinding, contactFinding, dataFinding, lifeFinding, plainCase, powerFinding, powerParts, stationFinding } from '../model/findings'
import { caseName } from '../model/verdict'
import { fmtData, fmtPct, fmtPower, fmtTime, sig } from '../format'
import { designFile, download, fileName } from '../api'
import { Bars, Contacts, Legend, Spread, TimeChart, Tip, ticks, useWidth } from './Chart'
import { useTime, type Clock } from './clock'
import { missionTime } from './TimeBar'
import { inBrowser, type Case, type Life, type Source, type Study } from './result'
import { Engineering } from './Engineering'

const Section = ({ title, find, children }: { title: string; find: ReactNode; children?: ReactNode }) => <section className="q"><h2>{title}</h2><p className="find">{find}</p>{children}</section>
type Span = 'all' | 'day' | 'orbits'
export const Spans = ({ span, set, hours }: { span: Span; set: (s: Span) => void; hours: number }) => <div role="radiogroup" aria-label="Time shown">{([['all', 'Whole flight'], ...(hours > 30 ? [['day', 'One day']] : []), ['orbits', 'Three orbits']] as [Span, string][]).map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={span === k} onClick={() => set(k)}>{n}</button>)}</div>

export function Detail({ run, flight: f, clock, study, first, source, now }: { run: RunMeta; flight: Flight; clock: Clock; study: Study | null; first: RunMeta; source: Source; now: Case | null }) {
  const [span, setSpan] = useState<Span>('all'), t = useTime(clock, 2), v = f.viz, sp = run.scenario.spacecraft, P = v.period_s, hours = f.end / 3600
  // a day or three orbits: the page of time that holds the moment on the globe, so the graph does not slide about
  const page = (len: number): [number, number] => { if (len >= f.end) return [0, f.end]; const k = Math.min(Math.floor(t / len), Math.ceil(f.end / len) - 1); return [k * len, Math.min(f.end, (k + 1) * len)] }
  const [fine, setFine] = useState<Span>('orbits'), of = (s: Span) => page(s === 'all' ? f.end : s === 'day' ? 86400 : 3 * P), [a, b] = of(span), [ea, eb] = of(fine)
  const both = { clock, dark: v.dark }, hasData = !!v.storage_MB && run.summary.data_generated_MB_per_day > 0
  const parts = powerParts(run), stationRows = useMemo(() => run.scenario.ground_stations.map((g) => ({ name: g.name, spans: run.passes.filter((p) => p.station === g.name && (p.kind ?? 'station') === 'station' && !p.unavailable).map((p) => ({ a: p.aos_s, b: p.los_s, text: `${missionTime(p.aos_s)}, ${sig(p.duration_s / 60, 2)} min, up to ${Math.round(p.max_elevation_deg)}° high${p.data_MB ? `, ${fmtData(p.data_MB)} sent` : ''}` })) })), [run])
  const lines = useMemo(() => ({
    soc: [{ name: 'charge', color: 'var(--power)', t: v.t, y: v.soc.map((x) => x * 100), fill: true }],
    power: [{ name: 'made', color: 'var(--power)', t: v.t, y: v.made_W }, { name: 'used', color: 'var(--accent)', t: v.t, y: v.used_W }],
    data: v.generated_MB && v.downlinked_MB ? [{ name: 'collected', color: 'var(--ink)', t: v.t, y: v.generated_MB }, { name: 'sent down', color: 'var(--data)', t: v.t, y: v.downlinked_MB }] : [],
    store: v.storage_MB ? [{ name: 'waiting on board', color: 'var(--data)', t: v.t, y: v.storage_MB, fill: true }] : [],
  }), [v])
  const s = run.summary, alarm = sp.battery.min_soc_alarm, alt = now && study ? caseName(now, study.fix) : null, chance = now?.id === 'fix' ? study?.chance_fix : study?.chance, life = now?.lifetime ?? study?.lifetime, more = study && stationFinding(study.stations, study.problem), wait = study && !study.done ? 'Still working…' : 'Not available.'
  const low = s.battery_alarm || v.dead.length ? { t: s.min_soc_utc_s, y: s.min_soc * 100, text: `Lowest: ${fmtPct(s.min_soc)}` } : { t: s.settled_min_soc_s, y: s.settled_min_soc * 100, text: `Usual lowest: ${fmtPct(s.settled_min_soc)}` }
  return (
    <div id="detail" className="detail">
      <div className="timed">
      <div className="spanbar">
        {alt && <span className="alt">Showing: {alt}</span>}
        <Spans span={span} set={setSpan} hours={hours} />
      </div>
      <Section title="Will the battery last?" find={batteryFinding(run, v)}>
        <TimeChart label="Battery charge over time" lines={lines.soc} from={a} to={b} {...both} min={0} max={105} refs={[{ y: alarm * 100, name: `Your limit, ${fmtPct(alarm)}` }]} mark={low} unit={(x) => `${Math.round(x)}%`} />
        <p className="hint">Shaded bands: in Earth’s shadow.</p>
      </Section>
      <Section title="Where does the power go?" find={powerFinding(run)}>
        <div className="pair">
          <div><h3>Average use</h3><Bars label="Average power" rows={parts.map((p) => ({ name: p.name, v: p.v, color: p.kind === 'lost' ? 'var(--faint)' : 'var(--accent)' }))} unit={fmtPower} /></div>
          <div><h3>Made and used</h3><TimeChart label="Power made and used" lines={lines.power} from={a} to={b} {...both} min={0} unit={(x) => fmtPower(x)} height={170} /></div>
        </div>
      </Section>
      {sp.comms.enabled && hasData && <Section title="Does the data get down?" find={dataFinding(run)}>
        <div className="pair">
          <div><h3>Collected and sent</h3><TimeChart label="Data collected and sent" lines={lines.data} from={a} to={b} {...both} min={0} unit={fmtData} height={170} /></div>
          <div><h3>Waiting on board</h3><TimeChart label="Data in storage" lines={lines.store} from={a} to={b} {...both} min={0} refs={s.max_storage_fraction > 0.5 ? [{ y: sp.comms.storage_capacity_MB, name: `Full at ${fmtData(sp.comms.storage_capacity_MB)}` }] : []} unit={fmtData} height={193} /></div>
        </div>
      </Section>}
      {run.scenario.ground_stations.length > 0 && <Section title="When can we talk to it?" find={<>{contactFinding(run)} {!alt && more}</>}>
        <Contacts rows={stationRows} from={a} to={b} clock={clock} />
      </Section>}
      </div>
      <Section title="What could go wrong?" find={chance ? `${now && now.id !== 'fix' ? 'As designed: ' : ''}${chanceFinding(chance).replace(/^I/, now && now.id !== 'fix' ? 'i' : 'I')}` : wait}>
        {chance && chance.about !== 'other' && chance.spare.length > 1 && <><h3>{{ data: 'Room left for data a day, every test run', power: 'Power to spare, every test run', battery: 'Lowest charge above the limit, every test run' }[chance.about]}</h3><Spread label="Outcome of every test run" values={chance.spare} unit={chance.about === 'data' ? (x) => (x < 0 ? `−${fmtData(-x)}` : fmtData(x)) : chance.about === 'battery' ? fmtPct : fmtPower} zero={{ data: 'just enough', power: 'breaks even', battery: 'the limit' }[chance.about]} />
          <p className="hint">Each run changes the parts a little and starts elsewhere in the orbit.</p></>}
        {study?.review && study.review.rows.length > 0 && <Review rows={study.review.rows} passed={study.review.passed} fixed={!!study.review.fixed} alarm={first.scenario.spacecraft.battery.min_soc_alarm} />}
      </Section>
      {life ? <Section title="How long will it stay up?" find={lifeFinding(life, first.scenario.mission.propulsive_disposal)}><Decay life={life} /></Section>
        : study?.done && <Section title="How long will it stay up?" find="Air drag is too weak here to tell." />}
      <Trust run={run} />
      <Engineering run={run} source={source} clock={clock} from={ea} to={eb} dark={v.dark} alt={alt} spans={<Spans span={fine} set={setFine} hours={hours} />} />
      <Downloads run={first} source={source} />
    </div>
  )
}

function Review({ rows, passed, fixed, alarm }: { rows: NonNullable<Study['review']>['rows']; passed: number; fixed: boolean; alarm: number }) {
  const [all, setAll] = useState(false), shown = all ? rows : rows.slice(0, 5)
  return (
    <>
      <h3>{passed === rows.length ? `${fixed ? 'With the fix, all' : 'All'} ${rows.length} harder cases are fine` : `${fixed ? 'With the fix, ' : ''}${rows.length - passed} of ${rows.length} harder cases go wrong`}</h3>
      <div className="scroll"><table><thead><tr><th>Case</th><th>What happens</th><th className="n">Lowest charge</th><th className="n">Power to spare</th></tr></thead>
        <tbody>{shown.map((r) => { const p = plainCase(r, alarm); return <tr key={r.name} title={r.why}><td>{p.name}</td><td className={r.ok ? '' : 'bad'}>{p.what}</td><td className="n">{r.lowest === null ? '–' : fmtPct(r.lowest)}</td><td className="n">{r.margin_W === null ? '–' : r.margin_W < 0 ? `−${fmtPower(-r.margin_W)}` : fmtPower(r.margin_W)}</td></tr> })}</tbody></table></div>
      {rows.length > 5 && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  )
}

function Decay({ life }: { life: Life }) {
  const [box, w] = useWidth<HTMLDivElement>(), [at, setAt] = useState<number | null>(null), h = life.history as Record<'weak' | 'average' | 'strong', [number, number][]>, H = 206, L = 58, limit = life.mission_years + 5
  const end = Math.min(26, Math.max(limit * 1.08, ...(['weak', 'average', 'strong'] as const).map((k) => h[k][h[k].length - 1][0]))), top = Math.max(...h.weak.map((p) => p[1])) * 1.04, X = (y: number) => L + y / end * (w - L - 14), Y = (k: number) => 28 + (1 - k / top) * (H - 52)
  const path = (p: [number, number][]) => p.filter((q) => q[0] <= end).map((q, i) => `${i ? 'L' : 'M'}${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`).join('')
  const alt = (p: [number, number][], y: number) => { const i = p.findIndex((q) => q[0] >= y); return i < 0 ? 0 : i === 0 ? p[0][1] : p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (y - p[i - 1][0]) / (p[i][0] - p[i - 1][0]) }
  const kinds = [{ k: 'weak', name: 'quiet Sun', color: 'var(--ink)', dash: '7 5' }, { k: 'average', name: 'average Sun', color: 'var(--accent)', dash: undefined }, { k: 'strong', name: 'active Sun', color: 'var(--power)', dash: '2 4' }] as const
  return (
    <figure className="chart"><Legend items={[...kinds]} /><div className="plot" ref={box} style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`Altitude over ${sig(life.years.average)} years`} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(end, (e.clientX - b.left - L) / (w - L - 14) * end))) }} onPointerLeave={() => setAt(null)}>
        {ticks(0, top, 3).map((v) => <g key={v}><line className="grid" x1={L} x2={w - 14} y1={Y(v)} y2={Y(v)} /><text x={L - 8} y={Y(v) + 4} textAnchor="end">{v} km</text></g>)}
        {ticks(0, end, 6).map((v) => <text key={v} x={X(v)} y={H - 6} textAnchor={v === 0 ? 'start' : 'middle'}>{v === 0 ? 'launch' : `${sig(v)} y`}</text>)}
        <line className="ref" x1={X(limit)} x2={X(limit)} y1={20} y2={H - 24} /><text className="reftext" x={X(limit) + (X(limit) > w * 0.7 ? 14 : X(limit) < w * 0.3 ? -14 : 0)} y={13} textAnchor={X(limit) > w * 0.7 ? 'end' : X(limit) < w * 0.3 ? 'start' : 'middle'}>US limit, {sig(limit)} years</text>
        {kinds.map((k) => <path key={k.k} d={path(h[k.k])} fill="none" stroke={k.color} strokeWidth={k.k === 'average' ? 2 : 1.6} strokeDasharray={k.dash} />)}
        {at !== null && <line className="cross" x1={X(at)} x2={X(at)} y1={12} y2={H - 24} />}
      </svg>}
      {at !== null && <Tip x={X(at)} w={w}><em>After {sig(at, 2)} years</em>{kinds.map((k) => { const a = alt(h[k.k], at); return <span key={k.k}><i style={{ background: k.color }} /><b>{a > 0 ? `${Math.round(a)} km` : 'down'}</b> {k.name}</span> })}</Tip>}
    </div></figure>
  )
}

function Trust({ run }: { run: RunMeta }) {
  const n = (l: string) => run.trust.filter((t) => t.level === l)
  return (
    <Section title="Can I trust this?" find="For early design, yes. Check real hardware before you buy.">
      <div className="trust">
        <div><h3>Checked</h3><p>Orbits, shadow, contacts and pointing match published results and other software.</p></div>
        <div><h3>Simplified</h3><p>The battery is a plain store of energy. Panels only age if you ask. Air density can be off by a factor of two.</p></div>
        <div><h3>Left out</h3><p>Heat, radiation, parts shading each other, radio interference and station booking.</p></div>
      </div>
      {inBrowser(run) && <p>Your browser flew this on a copy of Basilisk’s models. On the five examples the two agree within 1%.</p>}
      <details><summary>Every model</summary><dl className="models">{[...n('validated'), ...n('first_order'), ...n('app_logic'), ...n('caution')].map((t) => <div key={t.component}><dt>{t.component}<em>{{ validated: 'checked', first_order: 'simplified', app_logic: 'this app’s own rules', caution: 'take care' }[t.level]}</em></dt><dd>{t.detail}</dd></div>)}</dl></details>
      <p><a href="https://github.com/ArmaanMalhotra/armaans-basilisk/blob/main/validation/REPORT.md" target="_blank" rel="noreferrer">Validation report</a></p>
    </Section>
  )
}

const FILES: [string, string, string][] = [['csv', 'Every number over time', 'CSV'], ['czml', 'For Cesium', 'CZML'], ['oem', 'Orbit', 'CCSDS OEM'], ['aem', 'Pointing', 'CCSDS AEM'], ['e', 'For STK', '.e']]
function Downloads({ run, source }: { run: RunMeta; source: Source }) {
  return (
    <details className="fold"><summary>Downloads</summary>
      <ul className="files">
        {FILES.map(([f, what, name]) => {
          const x = source.export(f), as = fileName(run.scenario, f)
          return <li key={f}>{typeof x === 'string' ? <a href={x} download={as}>{what}<em>{name}</em></a> : <button type="button" className="link" onClick={() => x().then((t) => download(as, t)).catch(() => {})}>{what}<em>{name}</em></button>}</li>
        })}
        <li><button type="button" className="link" onClick={() => download(fileName(run.scenario, 'yaml'), designFile(run.scenario), 'text/yaml')}>The design<em>YAML</em></button></li>
        <li><button type="button" className="link" onClick={() => download(fileName(run.scenario, 'summary.json'), JSON.stringify(run.summary, null, 2), 'application/json')}>Summary<em>JSON</em></button></li>
      </ul>
      {source.thin && <p className="hint">These saved files have one row every {run.scenario.spacecraft.attitude.mode === 'tumbling' ? 10 : 30} seconds. The engine writes every step.</p>}
    </details>
  )
}
