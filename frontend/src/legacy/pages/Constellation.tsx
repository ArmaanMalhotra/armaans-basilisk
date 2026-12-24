import { useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api } from '../api'
import Plot from '../components/Plot'
import type { ConstellationLayout, ConstellationOptions, ConstellationResult } from '../types'
import { fmt } from '../util'
import { Empty, ErrorBox, Field, Num, Select, Stat } from '../ui'

const DEFAULTS: ConstellationOptions = { max_planes: 3, max_per_plane: 6, days: 5, spread_deg: null, max_gap_h: null }
// fixed colour per number of planes
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23']
type Metric = 'longest_gap_h' | 'average_wait_h'

export default function Constellation({ ctx }: { ctx: AppCtx }) {
  const s = ctx.scenario!
  const [o, setO] = useState(DEFAULTS)
  const [r, setR] = useState<ConstellationResult | null>(null)
  const [sel, setSel] = useState<ConstellationLayout | null>(null)
  const [metric, setMetric] = useState<Metric>('longest_gap_h')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const N = (k: keyof ConstellationOptions, label: string, hint?: string, blank?: string) => (
    <Field label={label} hint={hint}><Num value={o[k]} nullable={blank !== undefined} placeholder={blank} onChange={(v) => { if (v !== null || blank !== undefined) setO({ ...o, [k]: v }) }} /></Field>
  )
  const run = async () => {
    setBusy(true); setErr(null)
    try { const x = await api.constellation(s, o); setR(x); setSel(x.pick ?? x.layouts[0]) } catch (e) { setErr(String((e as Error).message)); setR(null) } finally { setBusy(false) }
  }
  const at = (p: number, k: number) => r!.layouts.find((x) => x.planes === p && x.per_plane === k)!
  const planes = r ? Array.from({ length: r.options.max_planes }, (_, i) => i + 1) : []
  const pers = r ? Array.from({ length: r.options.max_per_plane }, (_, i) => i + 1) : []
  const need = r?.options.max_gap_h ?? null
  const label = metric === 'longest_gap_h' ? 'longest wait at any target (h)' : 'average wait for a new request (h)'
  const never = (x: ConstellationLayout) => x.targets.some((t) => t.accesses === 0)

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Constellation · {s.name}</h2>
          <div className="muted small">How many satellites, in how many planes, for the revisit your customers want? Uses this design's orbit and imaging targets.</div>
        </div>
        <span className="spacer" />
        <button onClick={() => go('/build')}>✎ Orbit and targets</button>
      </div>
      {!s.targets.length ? <Empty>Add at least one imaging target on the Build page first.</Empty> : (
        <div className="card">
          <div className="grid" style={{ paddingTop: 0 }}>
            {N('max_planes', 'Planes at most')}
            {N('max_per_plane', 'Satellites per plane at most')}
            {N('max_gap_h', 'Longest wait allowed (h)', 'At every target', 'show all')}
            {N('spread_deg', 'Planes spread over (°)', 'Near-polar orbits: 180, because a wider spread repeats the same local times. Others: 360.', 'automatic')}
            {N('days', 'Days to sample')}
          </div>
          <p className="muted small">{s.targets.length} target{s.targets.length > 1 ? 's' : ''}: {s.targets.map((t) => `${t.name} (above ${t.min_elevation_deg}°${t.min_sun_elevation_deg == null ? '' : `, Sun above ${t.min_sun_elevation_deg}°`})`).join(', ')}</p>
          <button className="primary big" style={{ maxWidth: 420 }} disabled={busy} onClick={run}>{busy ? 'Working… (a few seconds)' : ctx.mode === 'demo' ? 'Show precomputed example' : '▶ Compare layouts'}</button>
        </div>
      )}
      <ErrorBox error={err} />
      {r && sel && (
        <>
          {need !== null && <div className={`verdict-item ${r.pick ? 'good' : 'bad'}`}>
            {r.pick ? `✓ Smallest layout that never waits over ${fmt(need, 1)} h: ${r.pick.satellites} satellite${r.pick.satellites > 1 ? 's' : ''} in ${r.pick.planes} plane${r.pick.planes > 1 ? 's' : ''}.`
              : `✕ No layout up to ${r.options.max_planes} planes of ${r.options.max_per_plane} keeps every wait under ${fmt(need, 1)} h. Allow lower elevations or a lower Sun, or add planes.`}</div>}
          <div className="two-col">
            <div className="card">
              <h3>Show <Select value={metric} onChange={setMetric} options={[{ value: 'longest_gap_h', label: 'longest wait at any target' }, { value: 'average_wait_h', label: 'average wait for a new request' }]} /></h3>
              <table className="data">
                <thead><tr><th>Hours</th>{pers.map((k) => <th key={k} className="num-cell">{k} per plane</th>)}</tr></thead>
                <tbody>{planes.map((p) => (
                  <tr key={p}><td>{p} plane{p > 1 ? 's' : ''}</td>{pers.map((k) => {
                    const x = at(p, k)
                    return <td key={k} className="num-cell"><button className={`chip ${x === sel ? 'on' : ''}`} title={`${x.satellites} satellites`} onClick={() => setSel(x)}>{x.meets ? '✓ ' : ''}{fmt(x[metric], 1)}{never(x) && metric === 'longest_gap_h' ? ' *' : ''}</button></td>
                  })}</tr>))}</tbody>
              </table>
              <p className="muted small">Pick a cell for its targets. {need !== null && '✓ meets your limit. '}{r.layouts.some(never) && '* at least one target was never reached in the sample.'}</p>
            </div>
            <div className="card">
              <h3>What each extra satellite buys</h3>
              <Plot height={300} data={planes.map((p, i) => ({ x: pers.map((k) => p * k), y: pers.map((k) => at(p, k)[metric]), name: `${p} plane${p > 1 ? 's' : ''}`, mode: 'lines+markers', line: { color: SERIES[i], width: 2 }, marker: { size: 8, color: SERIES[i] }, hovertemplate: '%{y:.1f} h' })) as any}
                layout={{ xaxis: { title: { text: 'satellites in total' }, dtick: Math.max(1, Math.ceil(r.options.max_planes * r.options.max_per_plane / 12)) }, yaxis: { title: { text: label }, rangemode: 'tozero' }, legend: { orientation: 'h', y: 1.14 },
                  shapes: need !== null && metric === 'longest_gap_h' ? [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: need, y1: need, line: { color: '#8396ad', dash: 'dash', width: 1 } }] : [] }} />
            </div>
          </div>
          <div className="stats">
            <Stat label="Selected layout" value={sel.satellites} unit={sel.satellites > 1 ? 'satellites' : 'satellite'} sub={`${sel.planes} × ${sel.per_plane}, planes over ${fmt(r.spread_deg, 0)}°, offset step ${sel.phasing}`} />
            <Stat label="Longest wait" value={fmt(sel.longest_gap_h, 1)} unit="h" sub="worst target, worst moment" />
            <Stat label="Average wait" value={fmt(sel.average_wait_h, 1)} unit="h" sub="from a request at a random time to the next look" />
            <Stat label="Accesses" value={fmt(sel.accesses_per_day, 0)} unit="a day" sub="all targets, all satellites" />
          </div>
          <div className="card">
            <h3>Targets with {sel.planes} × {sel.per_plane}</h3>
            <table className="data">
              <thead><tr><th>Target</th><th className="num-cell">Accesses in {fmt(r.options.days, 0)} days</th><th className="num-cell">Average gap (h)</th><th className="num-cell">Longest gap (h)</th><th className="num-cell">Average wait (h)</th></tr></thead>
              <tbody>{sel.targets.map((t) => <tr key={t.target}><td>{t.target}</td><td className="num-cell">{t.accesses}</td><td className="num-cell">{fmt(t.average_gap_h, 1)}</td><td className="num-cell">{fmt(t.longest_gap_h, 1)}</td><td className="num-cell">{fmt(t.average_wait_h, 1)}</td></tr>)}</tbody>
            </table>
          </div>
          {r.notes.map((n, i) => <p key={i} className="muted small">{n}</p>)}
        </>
      )}
    </div>
  )
}
