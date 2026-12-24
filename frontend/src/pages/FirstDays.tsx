import { useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api } from '../api'
import Plot from '../components/Plot'
import type { FirstDaysOptions, FirstDaysResult, Vec3 } from '../types'
import { downloadText, fmt, utcShort } from '../util'
import { Check, ErrorBox, Field, Num, Stat, Text } from '../ui'

const DEFAULTS: FirstDaysOptions = {
  duration_days: 3, sigma_position_rtn_m: [200, 500, 200], sigma_velocity_rtn_m_s: [0.2, 0.2, 0.2], separation_dv_rtn_m_s: [0, 0, 0],
  sigma_drag: 0.3, object_name: null, object_id: null, from_gnss: false,
}
const AXES = ['radial', 'along-track', 'cross-track']

export default function FirstDays({ ctx }: { ctx: AppCtx }) {
  const s = ctx.scenario!
  const [o, setO] = useState<FirstDaysOptions>(DEFAULTS)
  const [r, setR] = useState<FirstDaysResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const upd = (k: keyof FirstDaysOptions, v: any) => setO({ ...o, [k]: v })
  const vec = (k: 'sigma_position_rtn_m' | 'sigma_velocity_rtn_m_s' | 'separation_dv_rtn_m_s', title: string, unit: string, hint?: string) => (
    <tr><td title={hint}>{title} <span className="muted small">({unit})</span></td>
      {[0, 1, 2].map((i) => <td key={i}><Num width={90} value={o[k][i]} onChange={(v) => { const x = [...o[k]] as Vec3; x[i] = v ?? 0; upd(k, x) }} /></td>)}</tr>
  )
  const run = async () => {
    setBusy(true); setErr(null)
    try { setR(await api.firstDays(s, o)) } catch (e) { setErr(String((e as Error).message)); setR(null) } finally { setBusy(false) }
  }
  const file = (r?.name ?? 'sat').replace(/[^A-Za-z0-9_-]+/g, '_')
  const at = (h: number) => { if (!r) return null; const i = r.growth.t_h.findIndex((t) => t >= h); return i < 0 ? null : r.growth.sigma_along_km[i] }
  const pm = (a: number | null, b: number | null) => (a === null || b === null ? '—' : `${a < 0 ? '−' : '+'}${fmtS(Math.abs(a))} / +${fmtS(Math.abs(b))}`)

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>First days after separation · {s.name}</h2>
          <div className="muted small">When to listen, how far off the predictions could be, and the ephemeris-with-covariance files launch providers ask for.</div>
        </div>
        <span className="spacer" />
        <button onClick={() => go('/build')}>✎ Orbit and stations</button>
      </div>
      <div className="two-col">
        <div className="card">
          <h3>How well do you know the starting state? <span className="muted small">1-sigma</span></h3>
          <table className="edit-table">
            <thead><tr><th />{AXES.map((a) => <th key={a}>{a}</th>)}</tr></thead>
            <tbody>
              {vec('sigma_position_rtn_m', 'Position', 'm')}
              {vec('sigma_velocity_rtn_m_s', 'Velocity', 'm/s', 'Include the uncertainty of your separation springs')}
              {vec('separation_dv_rtn_m_s', 'Separation push to add', 'm/s', "Only if the state is the launch vehicle's, not yours")}
            </tbody>
          </table>
          <p className="muted small">Starting orbit: {s.orbit.type.replace(/_/g, ' ')}. To use a separation-state report, paste it under Orbit on the Build page.</p>
        </div>
        <div className="card">
          <div className="grid" style={{ paddingTop: 0 }}>
            <Field label="Days to predict"><Num value={o.duration_days} onChange={(v) => upd('duration_days', v ?? 3)} /></Field>
            <Field label="Drag uncertainty (0–2)" hint="Relative 1-sigma of density × drag coefficient × area"><Num value={o.sigma_drag} onChange={(v) => upd('sigma_drag', v ?? 0.3)} /></Field>
            <Field label="Object name in the files"><Text value={o.object_name ?? ''} placeholder={s.spacecraft.name} onChange={(v) => upd('object_name', v || null)} /></Field>
            <Field label="Object ID" hint="International designator or catalogue number, once assigned"><Text value={o.object_id ?? ''} placeholder="UNKNOWN" onChange={(v) => upd('object_id', v || null)} /></Field>
          </div>
          <Check label="The state and sigmas come from a GNSS orbit solution" checked={o.from_gnss} onChange={(v) => upd('from_gnss', v)} />
          <p className="muted small">Leave this off before launch. The files are then labelled as a rehearsal.</p>
          <button className="primary big" disabled={busy} onClick={run}>{busy ? 'Working… (about 10 seconds)' : ctx.mode === 'demo' ? 'Show precomputed example' : '▶ Predict'}</button>
        </div>
      </div>
      <ErrorBox error={err} onClose={() => setErr(null)} />
      {r && (
        <>
          {r.warnings.map((w, i) => <div key={i} className="warn">⚠ {w}</div>)}
          <div className="stats">
            <Stat label="First pass" value={r.passes[0] ? fmt((Date.parse(r.passes[0].aos_utc) - Date.parse(r.start_utc)) / 3.6e6, 1) : '—'} unit="h after separation" sub={r.passes[0] ? `${r.passes[0].station}, ${utcShort(r.passes[0].aos_utc)}` : 'none in this window'} />
            <Stat label="Passes" value={r.passes.length} sub={`over ${fmt(r.growth.t_h[r.growth.t_h.length - 1] / 24, 1)} days`} />
            {[24, 72].map((h) => { const v = at(h); return v === null ? null : <Stat key={h} label={`Along-track uncertainty after ${h} h`} value={fmt(v, 1)} unit="km" sub={`1-sigma, about ${fmtS(v / 7.6)} early or late`} /> })}
          </div>
          <div className="card">
            <h3>Files</h3>
            <div className="exports">
              <button className="export" onClick={() => downloadText(`${file}.oem`, r.files.oem)}><b>CCSDS OEM</b><span className="muted small">states and covariance, EME2000</span></button>
              <button className="export" onClick={() => downloadText(`${file}_mod_itc.txt`, r.files.itc)}><b>Modified ITC</b><span className="muted small">for ephemeris uploads that ask for this format</span></button>
              <button className="export" onClick={() => downloadText(`${file}_passes.csv`, passCsv(r), 'text/csv')}><b>Passes (CSV)</b><span className="muted small">for the ground stations</span></button>
            </div>
            <p className="muted small">{r.from_gnss ? 'Labelled as based on your GNSS orbit solution.' : 'Labelled REHEARSAL. Real uploads need a GNSS-based orbit solution.'} Check your provider's upload guide for the file name it expects.</p>
          </div>
          <div className="card">
            <h3>How uncertainty grows</h3>
            <Plot height={300} data={[['sigma_along_km', 'along-track', '#338ced'], ['sigma_radial_km', 'radial', '#e76624'], ['sigma_cross_km', 'cross-track', '#00a888']].map(([k, name, color]) => (
              { x: r.growth.t_h, y: (r.growth as any)[k], name, mode: 'lines', line: { color, width: 2 }, hovertemplate: '%{y:.3g} km' })) as any}
              layout={{ yaxis: { title: { text: '1-sigma (km)' }, type: 'log', exponentformat: 'none' }, xaxis: { title: { text: 'hours after separation' } }, legend: { orientation: 'h', y: 1.14 } }} />
          </div>
          <div className="card">
            <h3>Passes ({r.passes.length}) <span className="muted small">early / late = 95 % range of the prediction</span></h3>
            <div className="table-scroll tall">
              <table className="data">
                <thead><tr><th>Station</th><th>Rise (UTC)</th><th>early / late</th><th>Set (UTC)</th><th>early / late</th><th>Max elevation</th><th title="Share of the dispersed cases in which this pass happens">Likely</th></tr></thead>
                <tbody>
                  {r.passes.map((p, i) => (
                    <tr key={i}><td>{p.station}</td><td>{utcShort(p.aos_utc)}</td><td>{pm(p.aos_early_s, p.aos_late_s)}</td><td>{utcShort(p.los_utc)}</td><td>{pm(p.los_early_s, p.los_late_s)}</td>
                      <td>{fmt(p.max_elevation_deg, 0)}°</td><td>{p.seen_by_fraction === undefined ? '—' : `${Math.round(p.seen_by_fraction * 100)}%`}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

const fmtS = (s: number) => (s >= 90 ? `${fmt(s / 60, 1)} min` : `${fmt(s, s < 10 ? 1 : 0)} s`)
const passCsv = (r: FirstDaysResult) => ['station,aos_utc,aos_early_s,aos_late_s,los_utc,los_early_s,los_late_s,max_elevation_deg',
  ...r.passes.map((p) => [`"${p.station.replace(/"/g, '""')}"`, p.aos_utc, p.aos_early_s ?? '', p.aos_late_s ?? '', p.los_utc, p.los_early_s ?? '', p.los_late_s ?? '', p.max_elevation_deg.toFixed(1)].join(','))].join('\n')
