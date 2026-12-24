import { useEffect, useRef, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api } from '../api'
import Plot from '../components/Plot'
import type { LicStatus, Licensing, Mission } from '../types'
import { deepClone, downloadText, fmt } from '../util'
import { Check, Empty, ErrorBox, Field, Num, Stat } from '../ui'

// one colour per future solar-cycle case, kept the same in every chart (checked for colour-blind separation)
const CASES = [['strong', 'strong solar cycles', '#e76624'], ['average', 'average solar cycles', '#338ced'], ['weak', 'weak solar cycles', '#00a888']] as const
const STATUS: Record<LicStatus, string> = { pass: '✓ pass', borderline: '! borderline', fail: '✕ fail', open: '○ to do', not_applicable: '– not applicable' }

export default function LicensingPage({ ctx }: { ctx: AppCtx }) {
  const s = ctx.scenario!
  const [r, setR] = useState<Licensing | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const my = ++seq.current
    setBusy(true)
    const t = setTimeout(() => {
      api.licensing(s).then((x) => { if (my === seq.current) { setR(x); setErr(null) } })
        .catch((e) => { if (my === seq.current) { setErr(String(e.message)); setR(null) } })
        .finally(() => { if (my === seq.current) setBusy(false) })
    }, 500)
    return () => clearTimeout(t)
  }, [s, ctx.mode])

  const M = (fn: (m: Mission) => void) => { const d = deepClone(s); fn(d.mission); ctx.setScenario(d) }
  const m = s.mission
  const range = (v: Record<string, number>, capped?: Record<string, boolean>) => `${fmt(v.strong, 1)}–${capped?.weak ? 'over ' : ''}${fmt(v.weak, 1)}`
  const tone = (st?: LicStatus) => (st === 'pass' ? 'good' : st === 'fail' ? 'bad' : st === 'borderline' ? 'warn' : undefined)
  const item = (id: string) => r?.items.find((i) => i.id === id)

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Licensing pre-check · {s.name}</h2>
          <div className="muted small">How long the satellite stays in orbit, and how it compares with the US rules, from the design on the Build page.</div>
        </div>
        <span className="spacer" />
        {r && <button onClick={() => downloadText('licensing_precheck.md', report(s.name, r), 'text/markdown')}>⬇ Report</button>}
        <button onClick={() => go('/build')}>✎ Edit design</button>
      </div>
      <div className="card">
        <div className="grid" style={{ paddingTop: 0 }}>
          <Field label="Mission length (years)"><Num value={m.primary_mission_years} onChange={(v) => M((x) => { x.primary_mission_years = v ?? 0 })} /></Field>
          <Field label="Drag area while decaying (m²)" hint="Average cross-section once the mission is over. Tumbling: about a quarter of the total surface area."><Num value={m.disposal_drag_area_m2} nullable placeholder={`${s.environment.drag_area_m2} (from Build)`} onChange={(v) => M((x) => { x.disposal_drag_area_m2 = v })} /></Field>
          <Field label="Smallest dimension, stowed (cm)"><Num value={m.smallest_dimension_cm} onChange={(v) => M((x) => { x.smallest_dimension_cm = v ?? 10 })} /></Field>
          <Field label="Satellites in the application"><Num value={m.satellites_in_application} onChange={(v) => M((x) => { x.satellites_in_application = Math.max(1, Math.round(v ?? 1)) })} /></Field>
          <Check label="Can avoid collisions" checked={m.collision_avoidance} onChange={(v) => M((x) => { x.collision_avoidance = v })} />
          <Check label="Uses propulsion to de-orbit" checked={m.propulsive_disposal} onChange={(v) => M((x) => { x.propulsive_disposal = v })} />
        </div>
      </div>
      <ErrorBox error={err} />
      {!r && !err && <Empty>Working out the orbital lifetime…</Empty>}
      {r && (
        <div style={{ opacity: busy ? 0.6 : 1 }}>
          <div className="warn">⚠ {r.banner}</div>
          {(r.warnings ?? []).map((w, i) => <div key={i} className="warn row wrap">⚠ {w} {r.tumbling_area_m2 && <button className="small" onClick={() => M((x) => { x.disposal_drag_area_m2 = r.tumbling_area_m2! })}>Use {r.tumbling_area_m2} m²</button>}</div>)}
          <div className="stats">
            <Stat label="In orbit after the mission ends" value={range(r.years_after_mission, r.capped)} unit="years" tone={tone(item('disposal_5yr')?.status)} sub="strong to weak solar cycles · limit 5 years" />
            <Stat label="Total time in orbit" value={range(r.lifetime_years, r.capped)} unit="years" sub="by drag alone" />
            <Stat label="Highest circular orbit that complies" value={`${fmt(r.max_circular_altitude_km.weak, 0)}–${fmt(r.max_circular_altitude_km.strong, 0)}${r.max_circular_altitude_km.strong >= 1499 ? ' or higher' : ''}`} unit="km" sub="weak to strong solar cycles, no margin" />
            {r.pfd && <Stat label="Power flux density margin" value={fmt(r.pfd.margin_dB, 1)} unit="dB" tone={r.pfd.margin_dB >= 0 ? 'good' : 'bad'} sub={r.pfd.band} />}
          </div>
          <div className="card">
            <h3>Checks <span className="muted small">rules read on {r.rules_checked}</span></h3>
            <div className="table-scroll wide"><table className="data">
              <thead><tr><th>Status</th><th>Check</th><th>Your design</th><th>Limit</th><th>Rule</th></tr></thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.id}>
                    <td><span className={`pill ${i.status}`}>{STATUS[i.status]}</span></td>
                    <td>{i.title}{i.note && <div className="muted small">{i.note}</div>}</td>
                    <td>{i.value}</td><td>{i.limit}</td><td className="muted small">{i.source}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
          <div className="charts">
            <div className="card">
              <h3>Altitude over time</h3>
              <Plot data={CASES.map(([k, name, color]) => ({ x: r.history[k].map((h) => r.start_year + h[0]), y: r.history[k].map((h) => h[1]), name, mode: 'lines', line: { color, width: 2 }, hovertemplate: '%{y:.0f} km' })) as any}
                layout={{ yaxis: { title: { text: 'mean altitude (km)' } }, xaxis: { title: { text: 'year' }, tickformat: 'd', hoverformat: '.1f' }, legend: { orientation: 'h', y: 1.12 } }} />
            </div>
            {r.launch_slip.length > 0 && (
              <div className="card">
                <h3>If the launch slips <span className="muted small">years in orbit after the mission ends</span></h3>
                <Plot data={CASES.map(([k, name, color]) => ({ x: r.launch_slip.map((h) => h.start_year), y: r.launch_slip.map((h) => h[k]), name, mode: 'lines+markers', marker: { size: 8, color }, line: { color, width: 2 }, hovertemplate: '%{y:.1f} years' })) as any}
                  layout={{ yaxis: { title: { text: 'years' }, rangemode: 'tozero' }, xaxis: { title: { text: 'launch year' }, tickformat: 'd', dtick: 1, hoverformat: '.1f' }, legend: { orientation: 'h', y: 1.12 },
                    shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: 5, y1: 5, line: { color: '#8396ad', dash: 'dash', width: 1 } }],
                    annotations: [{ xref: 'paper', x: 1, y: 5, text: '5-year limit', showarrow: false, yanchor: 'bottom', xanchor: 'right', font: { color: '#8396ad', size: 11 } }] }} />
              </div>
            )}
          </div>
          <div className="two-col">
            <div className="card">
              <h3>If the launch slips, as numbers</h3>
              <div className="table-scroll wide"><table className="data">
                <thead><tr><th>Launch</th>{CASES.map(([k, n]) => <th key={k} className="num-cell">{n}</th>)}</tr></thead>
                <tbody>{r.launch_slip.map((h) => <tr key={h.start_year}><td>{h.start_year.toFixed(1)}</td>{CASES.map(([k]) => <td key={k} className="num-cell">{fmt(h[k], 1)}</td>)}</tr>)}</tbody>
              </table></div>
            </div>
            <div className="card">
              <h3>Values to enter in NASA DAS</h3>
              <p className="muted small">NASA's free Debris Assessment Software gives the collision and casualty numbers a filing needs. This tool does not estimate them.</p>
              <table className="kv"><tbody>{Object.entries(r.das_inputs).map(([k, v]) => <tr key={k}><td>{dasLabel(k)}</td><td>{v}</td></tr>)}</tbody></table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const DAS_UNITS: [RegExp, string][] = [[/_m2_kg$/, ' (m²/kg)'], [/_m2$/, ' (m²)'], [/_kg$/, ' (kg)'], [/_km$/, ' (km)'], [/_deg$/, ' (°)'], [/_years$/, ' (years)']]
const dasLabel = (k: string) => {
  const u = DAS_UNITS.find(([re]) => re.test(k))
  return (u ? k.replace(u[0], '') : k).replace(/_/g, ' ') + (u ? u[1] : '')
}

function report(name: string, r: Licensing): string {
  const cell = (x: unknown) => String(x).replace(/\|/g, '/').replace(/\n/g, ' ')
  return [
    `# Licensing pre-check: ${name}`, '', `Rules read on ${r.rules_checked}. ${r.banner}`, '',
    '| Status | Check | Design | Limit | Rule |', '|---|---|---|---|---|',
    ...r.items.map((i) => `| ${i.status.replace('_', ' ')} | ${cell(i.title)}${i.note ? `. ${cell(i.note)}` : ''} | ${cell(i.value)} | ${cell(i.limit)} | ${cell(i.source)} |`), '',
    '## Years in orbit after the mission ends, by launch date', '', '| Launch | Strong solar cycles | Average | Weak |', '|---|---|---|---|',
    ...r.launch_slip.map((h) => `| ${h.start_year.toFixed(1)} | ${h.strong} | ${h.average} | ${h.weak} |`), '',
    '## Inputs for NASA DAS', '', ...Object.entries(r.das_inputs).map(([k, v]) => `- ${dasLabel(k)}: ${v}`), '',
  ].join('\n')
}
