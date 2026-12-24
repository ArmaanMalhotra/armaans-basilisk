import { useEffect, useMemo, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api } from '../api'
import Plot, { COLORS } from '../components/Plot'
import type { SweepResult } from '../types'
import { deepClone, downloadText, fmt, utcShort } from '../util'
import { Empty, ErrorBox, Stat } from '../ui'

export const NICE: Record<string, string> = {
  min_soc: 'lowest battery charge', final_soc: 'final charge', orbit_avg_margin_W: 'orbit-average power margin (W)',
  data_downlinked_MB: 'data downlinked (MB)', data_lost_MB: 'data lost (MB)', final_storage_MB: 'backlog at end (MB)',
  max_storage_fraction: 'peak storage use', downlink_fraction: 'fraction of data downlinked', contact_minutes_total: 'contact (min)',
  usable_contact_minutes: 'usable contact (min)', hours_below_alarm: 'hours below alarm', target_accesses: 'target accesses',
  load_shed_minutes: 'load shed (min)', energy_generated_Wh: 'energy generated (Wh)', eclipse_fraction: 'eclipse fraction',
  data_latency_hours_p50: 'median data age at landing (h)', data_latency_hours_p90: '90 % data age at landing (h)', target_longest_gap_hours: 'longest target gap (h)',
  hours_without_power: 'hours without power', link_closed_fraction_of_contact: 'share of contact with a closed link', max_wheel_momentum_fraction: 'peak wheel momentum (of limit)',
  passes_total: 'passes', longest_gap_hours: 'longest contact gap (h)', altitude_change_km: 'altitude change (km)',
}

export default function SweepPage({ id, ctx }: { id: string; ctx: AppCtx }) {
  const [r, setR] = useState<SweepResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [metric, setMetric] = useState('min_soc')

  useEffect(() => { api.sweep(id).then((x) => {
    setR(x)
    // open on something that changes: the lowest charge is often just the starting charge
    const lows = x.cases.filter((c) => !c.error).map((c) => c.metrics?.min_soc)
    if (lows.length > 1 && lows.every((v) => v === lows[0])) setMetric('orbit_avg_margin_W')
  }).catch((e) => setErr(String(e.message))) }, [id])
  const ok = useMemo(() => (r ? r.cases.filter((c) => !c.error) : []), [r])

  if (err) return <ErrorBox error={err} />
  if (!r) return <Empty>Loading sweep…</Empty>
  const [ax0, ax1] = r.axes
  const alarm = r.scenario.spacecraft.battery.min_soc_alarm
  const val = (c: any, k = metric) => (c?.metrics?.[k] ?? null) as number | null
  const best = r.cases.find((c) => c.index === r.stats.best_index)

  const openCase = async (idx: number, run: boolean) => {
    try {
      const sc = await api.sweepCase(id, idx)
      ctx.setScenario(sc)
      if (run) ctx.runJob('run', sc); else go('/build')
    } catch (e) { setErr(String((e as Error).message)) }
  }
  const csv = () => {
    const rows = [r.axes.map((a) => a.parameter).join(',') + ',failed,' + r.metrics.join(',')]
    for (const c of r.cases) rows.push([...r.axes.map((a) => c.params[a.parameter]), c.failed ?? '', ...r.metrics.map((k) => c.metrics?.[k] ?? '')].join(','))
    downloadText(`sweep_${id}.csv`, rows.join('\n'), 'text/csv')
  }

  let plot: any
  if (!ax1) {
    const sorted = [...ok].sort((a, b) => a.params[ax0.parameter] - b.params[ax0.parameter])
    plot = (
      <Plot height={420} data={[{ x: sorted.map((c) => c.params[ax0.parameter]), y: sorted.map((c) => val(c)), mode: 'lines+markers', type: 'scatter',
        marker: { size: 9, color: sorted.map((c) => (c.failed ? COLORS[4] : COLORS[0])) }, line: { color: COLORS[0] } } as any]}
        layout={{ xaxis: { title: { text: ax0.parameter } }, yaxis: { title: { text: NICE[metric] ?? metric } },
          shapes: metric === 'min_soc' ? [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: alarm, y1: alarm, line: { color: COLORS[4], dash: 'dash' } }] : [] }} />
    )
  } else {
    const z = ax1.values.map((_, j) => ax0.values.map((_, i) => val(r.cases.find((c) => c.grid[0] === i && c.grid[1] === j))))
    const failed = ax1.values.map((_, j) => ax0.values.map((_, i) => r.cases.find((c) => c.grid[0] === i && c.grid[1] === j)?.failed))
    plot = (
      <Plot height={460} data={[
        { type: 'heatmap', x: ax0.values.map(String), y: ax1.values.map(String), z, colorscale: 'Viridis', colorbar: { title: { text: '' } },
          hovertemplate: `${ax0.parameter}=%{x}<br>${ax1.parameter}=%{y}<br>${metric}=%{z:.4g}<extra></extra>` },
        { type: 'scatter', mode: 'text', x: ax1.values.flatMap(() => ax0.values.map(String)), y: ax1.values.flatMap((v) => ax0.values.map(() => String(v))),
          text: z.flatMap((row, j) => row.map((v, i) => `${v === null ? '' : fmt(v, 3)}${failed[j][i] ? ' ✕' : ''}`)), textfont: { color: '#fff', size: 11 }, hoverinfo: 'skip', showlegend: false },
      ] as any} layout={{ xaxis: { title: { text: ax0.parameter }, type: 'category' }, yaxis: { title: { text: ax1.parameter }, type: 'category' } }} />
    )
  }

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Parameter sweep · {r.scenario.name}</h2>
          <div className="muted small">Sweep {id} · {utcShort(r.created_utc)} · {r.stats.runs} runs · {r.axes.map((a) => `${a.parameter} (${a.values.length})`).join(' × ')}</div>
        </div>
        <span className="spacer" />
        <button onClick={() => { ctx.setScenario(deepClone(r.scenario)); go('/build') }}>✎ Edit scenario</button>
        <button onClick={csv}>⬇ CSV</button>
      </div>
      <div className="stats">
        <Stat label="Feasible designs" value={`${r.stats.feasible}/${r.stats.runs_ok}`} tone={r.stats.feasible === 0 ? 'bad' : 'good'} sub={`infeasible = ${r.stats.failure_definition}`} />
        {best && <Stat label="Best feasible case" value={`#${best.index}`} sub={r.axes.map((a) => `${a.parameter} = ${fmt(best.params[a.parameter], 4)}`).join(' · ')} />}
        {best && <Stat label="Its lowest charge" value={fmt((val(best, 'min_soc') ?? 0) * 100, 1)} unit="%" />}
        {best && val(best, 'data_downlinked_MB') !== null && <Stat label="Its data downlinked" value={fmt(val(best, 'data_downlinked_MB'), 1)} unit="MB" />}
      </div>
      <div className="card">
        <h3>Show <select value={metric} onChange={(e) => setMetric(e.target.value)}>{r.metrics.map((k) => <option key={k} value={k}>{NICE[k] ?? k}</option>)}</select>
          <span className="muted small"> ✕ / red = battery drops below the {Math.round(alarm * 100)}% alarm</span></h3>
        {plot}
      </div>
      <div className="card">
        <h3>All cases</h3>
        <div className="table-scroll tall">
          <table className="data">
            <thead><tr><th>#</th>{r.axes.map((a) => <th key={a.parameter}>{a.parameter}</th>)}<th>lowest charge</th><th>margin W</th><th>downlinked MB</th><th>lost MB</th><th /></tr></thead>
            <tbody>
              {r.cases.map((c) => (
                <tr key={c.index} className={c.failed ? 'bad-row' : c.index === r.stats.best_index ? 'best-row' : ''}>
                  <td>{c.index}</td>{r.axes.map((a) => <td key={a.parameter}>{fmt(c.params[a.parameter], 4)}</td>)}
                  <td>{c.error ? <span title={c.error}>error</span> : fmt((val(c, 'min_soc') ?? 0) * 100, 1) + '%'}</td>
                  <td>{fmt(val(c, 'orbit_avg_margin_W'), 2)}</td><td>{fmt(val(c, 'data_downlinked_MB'), 1)}</td><td>{fmt(val(c, 'data_lost_MB'), 1)}</td>
                  <td><button className="small" disabled={ctx.mode !== 'live'} onClick={() => openCase(c.index, true)}>▶ Run</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
