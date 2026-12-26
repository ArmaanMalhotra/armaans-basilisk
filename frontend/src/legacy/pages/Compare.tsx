import { useEffect, useState } from 'react'
import { go } from '../App'
import { api } from '../api'
import Plot, { COLORS } from '../components/Plot'
import type { RunMeta, SeriesPayload } from '../types'
import { fmt, utcShort } from '../util'
import { Empty } from '../ui'

const ROWS: [string, string, number, 'higher' | 'lower' | null][] = [
  ['min_soc', 'Lowest battery charge', 3, 'higher'],
  ['final_soc', 'Final charge', 3, 'higher'],
  ['hours_below_alarm', 'Hours below alarm', 2, 'lower'],
  ['orbit_avg_generated_W', 'Orbit-avg generated (W)', 2, 'higher'],
  ['orbit_avg_consumed_W', 'Orbit-avg consumed (W)', 2, 'lower'],
  ['orbit_avg_losses_W', 'Orbit-avg losses (W)', 2, 'lower'],
  ['orbit_avg_margin_W', 'Orbit-avg margin (W)', 2, 'higher'],
  ['eclipse_fraction', 'Eclipse fraction', 3, null],
  ['max_eclipse_minutes', 'Longest eclipse (min)', 1, null],
  ['passes_total', 'Ground passes', 0, 'higher'],
  ['usable_contact_minutes', 'Usable contact (min)', 1, 'higher'],
  ['longest_gap_hours', 'Longest contact gap (h)', 2, 'lower'],
  ['target_accesses', 'Target accesses', 0, 'higher'],
  ['data_generated_MB', 'Data generated (MB)', 1, 'higher'],
  ['data_downlinked_MB', 'Data downlinked (MB)', 1, 'higher'],
  ['data_lost_MB', 'Data lost (MB)', 1, 'lower'],
  ['final_storage_MB', 'Backlog at end (MB)', 1, 'lower'],
  ['load_shed_minutes', 'Load shed (min)', 0, 'lower'],
  ['altitude_change_km', 'Altitude change (km)', 3, null],
  ['beta_angle_deg_start', 'β angle at start (°)', 1, null],
  ['duration_hours', 'Duration (h)', 1, null],
]

export default function Compare({ ids }: { ids: string[] }) {
  const [runs, setRuns] = useState<any[]>([])
  const [metas, setMetas] = useState<Record<string, RunMeta>>({})
  const [series, setSeries] = useState<Record<string, SeriesPayload>>({})

  useEffect(() => { api.runs().then(setRuns).catch(() => {}) }, [])
  useEffect(() => {
    for (const id of ids) {
      if (!metas[id]) api.run(id).then((m) => setMetas((x) => ({ ...x, [id]: m }))).catch(() => {})
      if (!series[id]) api.series(id, 1500).then((s) => setSeries((x) => ({ ...x, [id]: s }))).catch(() => {})
    }
  }, [ids.join(',')]) // eslint-disable-line

  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id].slice(-4)
    go(`/compare/${next.join(',')}`)
  }
  const sel = ids.map((id) => metas[id]).filter(Boolean)
  const overlay = (key: string, title: string, unit: string) => {
    const data = ids.filter((id) => series[id]?.[key]).map((id, i) => ({
      x: series[id][key].t_h, y: series[id][key].y, type: 'scatter', mode: 'lines', name: metas[id]?.scenario.name ?? id, line: { color: COLORS[i], width: 1.6 },
    }))
    if (!data.length) return null
    return <div className="card"><h3>{title}</h3><Plot data={data as any} layout={{ xaxis: { title: { text: 'hours' } }, yaxis: { title: { text: unit } }, legend: { orientation: 'h', y: 1.15 } }} /></div>
  }

  return (
    <div className="results">
      <h2>Compare runs</h2>
      <p className="muted">Pick up to four runs. Differences against the first run are coloured: green = better, red = worse.</p>
      <div className="card">
        <div className="table-scroll">
          <table className="data">
            <thead><tr><th /><th>Scenario</th><th>Run</th><th>Lowest charge</th><th>Passes</th><th>Duration</th></tr></thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className={`clickable ${ids.includes(r.id) ? 'selected' : ''}`} onClick={() => toggle(r.id)}>
                  <td><input type="checkbox" readOnly checked={ids.includes(r.id)} /></td>
                  <td>{r.name}</td><td className="muted small">{r.run_utc ? utcShort(r.run_utc) : r.id}</td>
                  <td className={r.battery_alarm ? 'bad-text' : ''}>{fmt(r.min_soc * 100, 1)}%</td><td>{r.passes}</td><td>{fmt(r.duration_hours, 1)} h</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!runs.length && <Empty>No runs yet. Run a scenario first.</Empty>}
        </div>
      </div>

      {sel.length > 0 && (
        <div className="card">
          <table className="data compare">
            <thead><tr><th>Metric</th>{ids.map((id, i) => metas[id] && <th key={id} style={{ color: COLORS[i] }}><a href={`#/run/${id}`}>{metas[id].scenario.name}</a></th>)}</tr></thead>
            <tbody>
              {ROWS.filter(([k]) => sel.some((m) => m.summary[k] !== undefined)).map(([k, label, d, better]) => {
                const base = sel[0].summary[k]
                return (
                  <tr key={k}>
                    <td>{label}</td>
                    {sel.map((m, i) => {
                      const v = m.summary[k]
                      let cls = ''
                      if (i > 0 && better && typeof v === 'number' && typeof base === 'number' && Math.abs(v - base) > 1e-9) {
                        cls = (v > base) === (better === 'higher') ? 'good-text' : 'bad-text'
                      }
                      return <td key={m.id} className={cls}>{v === undefined ? '—' : fmt(v, d)}{i > 0 && typeof v === 'number' && typeof base === 'number' && Math.abs(v - base) > 1e-9 ? <span className="delta"> ({v > base ? '+' : ''}{fmt(v - base, d)})</span> : null}</td>
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {sel.length > 0 && (
        <div className="charts">
          {overlay('soc', 'Battery state of charge', 'fraction')}
          {overlay('net_power_W', 'Net power', 'W')}
          {overlay('storage_MB', 'Onboard data', 'MB')}
          {overlay('altitude_km', 'Altitude', 'km')}
        </div>
      )}
    </div>
  )
}
