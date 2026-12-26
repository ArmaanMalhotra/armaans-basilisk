import { useEffect, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api, isBrowser } from '../api'
import Plot from '../components/Plot'
import type { ReviewCase, ReviewOptions, ReviewResult } from '../types'
import { deepClone, downloadBlob, fmt, pct, utcShort } from '../util'
import { Empty, ErrorBox, Field, Num, Stat } from '../ui'

const DEFAULTS: ReviewOptions = {
  case_hours: 72, season_steps: 8, altitude_tolerance_km: 25, ltan_tolerance_h: 0.5, eol_panel_factor: 0.85, eol_battery_factor: 0.8,
  safe_loads: null, safe_load_W: null, safe_tumble_deg_s: [1, -0.7, 0.5], safe_start_soc: null, max_contact_gap_h: null, min_margin_W: 0,
}

export default function Review({ id, ctx }: { id?: string; ctx: AppCtx }) {
  return id ? <Report key={id} id={id} ctx={ctx} /> : <Setup ctx={ctx} />
}

function Setup({ ctx }: { ctx: AppCtx }) {
  const s = ctx.scenario!
  const [o, setO] = useState<ReviewOptions>(isBrowser() ? { ...DEFAULTS, case_hours: 24 } : DEFAULTS)
  const [past, setPast] = useState<any[]>([])
  useEffect(() => { api.reviews().then(setPast).catch(() => setPast([])) }, [])
  const U = (k: keyof ReviewOptions, v: any) => setO({ ...o, [k]: v })
  const N = (k: keyof ReviewOptions, label: string, hint?: string, blank?: string) => (
    <Field label={label} hint={hint}><Num value={o[k] as number | null} nullable={blank !== undefined} placeholder={blank} onChange={(v) => { if (v !== null || blank !== undefined) U(k, v) }} /></Field>
  )
  const loads = s.spacecraft.loads.map((l) => l.name)
  const safe = o.safe_loads ?? s.spacecraft.loads.filter((l) => l.when === 'always').map((l) => l.name)
  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Design review · {s.name}</h2>
          <div className="muted small">Runs your design through every season, the orbit errors a launch can deliver, end-of-life hardware, a lost panel or station, and safe mode. You get the limiting case and a printable report.</div>
        </div>
      </div>
      <div className="two-col">
        <div className="card">
          <h3>What to vary</h3>
          <div className="grid" style={{ paddingTop: 0 }}>
            {N('season_steps', 'Start dates over a year')}
            {N('altitude_tolerance_km', 'Altitude error (± km)')}
            {s.orbit.type === 'sun_synchronous' && N('ltan_tolerance_h', 'LTAN error (± hours)', '12 = any local time, for a rideshare not yet chosen')}
            {s.spacecraft.panels_at_end_of_life ? <Field label="Panel power left at end of life"><span className="muted small">already in the efficiencies</span></Field> : N('eol_panel_factor', 'Panel power left at end of life (0–1)')}
            {N('eol_battery_factor', 'Battery capacity left at end of life (0–1)')}
            {N('case_hours', 'Length of each case (hours)')}
          </div>
        </div>
        <div className="card">
          <h3>What to require</h3>
          <div className="grid" style={{ paddingTop: 0 }}>
            {N('min_margin_W', 'Power margin at least (W)')}
            {N('max_contact_gap_h', 'Contact gap at most (hours)', undefined, 'not checked')}
            {N('safe_load_W', 'Power used in safe mode (W)', 'Replaces the loads chosen below', 'loads below')}
            {N('safe_start_soc', 'Charge when safe mode starts (0–1)', undefined, `${s.spacecraft.battery.min_soc_alarm} (alarm)`)}
          </div>
          <div className="field" style={{ marginTop: 10 }}>
            <span className="field-label">Loads that stay on in safe mode</span>
            <div className="chips">{loads.map((n) => <button key={n} className={`chip ${safe.includes(n) ? 'on' : ''}`} onClick={() => U('safe_loads', safe.includes(n) ? safe.filter((x) => x !== n) : [...safe, n])}>{n}</button>)}</div>
          </div>
        </div>
      </div>
      <button className="primary big" style={{ maxWidth: 420 }} disabled={ctx.mode !== 'live' || ctx.busy} onClick={() => ctx.runJob('review', s, o)}>▶ Run the review</button>
      {isBrowser() && <p className="muted small">In the browser this takes a few minutes. Cases are 24 hours here instead of 72 to save time; contacts vary from day to day, so use 72 before you trust the data results.</p>}
      {ctx.mode === 'demo' && <p className="muted small">Running a review needs the engine (top right). The examples below were computed in advance.</p>}
      {past.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Earlier reviews</h3>
          <div className="table-scroll wide"><table className="data">
            <thead><tr><th>Scenario</th><th>Date</th><th>Cases met</th><th>Limiting case</th><th /></tr></thead>
            <tbody>{past.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => go(`/review/${p.id}`)}>
                <td>{p.name}</td><td>{utcShort(p.created_utc)}</td><td>{p.passed} of {p.cases}</td><td>{p.limiting}</td>
                <td>{api.canDelete(p.id) && <button className="icon" title="delete" onClick={(e) => { e.stopPropagation(); api.deleteReview(p.id).then(() => setPast(past.filter((x) => x.id !== p.id))) }}>✕</button>}</td>
              </tr>))}</tbody>
          </table></div>
        </div>
      )}
    </div>
  )
}

function Report({ id, ctx }: { id: string; ctx: AppCtx }) {
  const [r, setR] = useState<ReviewResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { api.review(id).then(setR).catch((e) => setErr(String(e.message))) }, [id])
  if (err) return <ErrorBox error={err} />
  if (!r) return <Empty>Loading review…</Empty>
  const lim = r.cases[r.limiting_case]
  const eol = r.cases.find((c) => c.group === 'end of life')
  const safe = r.cases.find((c) => c.group === 'safe mode')
  const flight = r.cases.filter((c) => c.group !== 'safe mode' && c.metrics)
  const low = flight.reduce((a, c) => (c.metrics!.min_soc < a.metrics!.min_soc ? c : a), flight[0])
  const thin = flight.reduce((a, c) => (c.metrics!.orbit_avg_margin_W < a.metrics!.orbit_avg_margin_W ? c : a), flight[0])
  // fixed colour per role: nominal, worst orbit and season, end of life
  const shown = ([[r.cases[0], '#338ced'], [r.cases.find((c) => c.name === r.worst_environment), '#e76624'], [eol, '#00a888']] as [ReviewCase | undefined, string][])
    .filter(([c], i, all) => c?.curve && all.findIndex(([x]) => x === c) === i)
  const alarm = r.scenario.spacecraft.battery.min_soc_alarm
  const open = (c: ReviewCase, run: boolean) => { const s = deepClone(c.scenario); if (run) return ctx.runJob('run', s); ctx.setScenario(s); go('/build') }
  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Design review · {r.scenario.name}</h2>
          <div className="muted small">{utcShort(r.created_utc)} · {r.cases.length} cases of {fmt(r.options.case_hours, 0)} h</div>
        </div>
        <span className="spacer" />
        <button onClick={() => { ctx.setScenario(deepClone(r.scenario)); go('/build') }}>✎ Edit design</button>
        <a className="export" style={{ padding: '6px 12px' }} href={api.reviewReportUrl(id)} download={`${id}.html`}
          onClick={async (e) => { if (api.isInPage(id)) { e.preventDefault(); downloadBlob(`${id}.html`, await api.reviewReportFile(id)) } }}>⬇ Printable report</a>
      </div>
      <div className={`verdict-item ${lim.ok ? 'good' : 'bad'}`}>
        {lim.ok ? `✓ All ${r.cases.length} cases meet the requirements. Closest to a limit: ${lim.name}.` : `✕ ${r.stats.cases - r.stats.passed} of ${r.stats.cases} cases miss a requirement. Most limiting: ${lim.name}. ${lim.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.value}`).join('; ')}.`}
      </div>
      <div className="stats">
        {low && <Stat label="Lowest battery charge" value={pct(low.metrics!.min_soc, 0)} tone={low.metrics!.battery_alarm ? 'bad' : 'good'} sub={`${low.name} · alarm ${pct(alarm, 0)}`} />}
        {thin && <Stat label="Smallest power margin" value={fmt(thin.metrics!.orbit_avg_margin_W, 2)} unit="W" tone={thin.metrics!.orbit_avg_margin_W < r.options.min_margin_W ? 'bad' : 'good'} sub={thin.name} />}
        {safe?.metrics && <Stat label="Safe mode" value={safe.ok ? 'recovers' : 'does not recover'} tone={safe.ok ? 'good' : 'bad'} sub={`charge after ${fmt(r.options.case_hours, 0)} h tumbling: ${pct(safe.metrics.final_soc, 0)}`} />}
      </div>
      {r.notes.map((n, i) => <p key={i} className="muted small">{n}</p>)}
      <div className="card">
        <h3>Cases <span className="muted small">faults, end of life and safe mode each use the orbit and season that is worst for them. Safe mode must recover from 95 % of tumbles.</span></h3>
        <div className="table-scroll" style={{ maxHeight: 'none' }}>
          <table className="data">
            <thead><tr><th /><th>Case</th><th className="num-cell">Lowest charge</th><th className="num-cell">Power margin (W)</th><th className="num-cell">Longest eclipse (min)</th><th className="num-cell">Contact gap (h)</th><th>Misses</th><th /></tr></thead>
            <tbody>{r.cases.map((c, i) => (
              <tr key={i} className={c.ok ? '' : 'bad-row'}>
                <td><span className={`pill ${c.ok ? 'pass' : 'fail'}`}>{c.ok ? '✓ meets' : '✕ misses'}</span></td>
                <td>{c.name}<div className="muted small">{c.why}</div></td>
                <td className="num-cell">{pct(c.metrics?.min_soc, 0)}</td><td className="num-cell">{fmt(c.metrics?.orbit_avg_margin_W, 2)}</td>
                <td className="num-cell">{fmt(c.metrics?.max_eclipse_minutes, 0)}</td><td className="num-cell">{fmt(c.metrics?.longest_gap_hours, 1)}</td>
                <td>{c.checks.filter((k) => !k.ok).map((k) => <div key={k.check}>{k.check}: {k.value}</div>)}</td>
                <td><div className="row"><button className="small" disabled={ctx.mode !== 'live' || ctx.busy} onClick={() => open(c, true)}>▶ Run</button><button className="small" title="Puts this case in the Build page in place of your design. Edit design, above, brings your design back." onClick={() => open(c, false)}>Open</button></div></td>
              </tr>))}</tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3>Battery charge</h3>
        <Plot height={320} data={shown.map(([c, color]) => ({ x: c!.curve!.map((p) => p[0]), y: c!.curve!.map((p) => p[1]), name: c!.name, mode: 'lines', line: { color, width: 2 }, hovertemplate: '%{y:.0%}' })) as any}
          layout={{ yaxis: { range: [0, 1.02], tickformat: '.0%' }, xaxis: { title: { text: 'hours' } }, legend: { orientation: 'h', y: 1.12 },
            shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: alarm, y1: alarm, line: { color: '#8396ad', dash: 'dash', width: 1 } }],
            annotations: [{ xref: 'paper', x: 1, y: alarm, text: 'alarm', showarrow: false, yanchor: 'bottom', xanchor: 'right', font: { color: '#8396ad', size: 11 } }] }} />
      </div>
    </div>
  )
}
