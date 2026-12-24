import { useEffect, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { isBrowser, api } from '../api'
import { fmt, pct, utcShort } from '../util'
import { Empty, ErrorBox } from '../ui'

export default function Library({ ctx }: { ctx: AppCtx }) {
  const [examples, setExamples] = useState<any[]>([])
  const [saved, setSaved] = useState<any[]>([])
  const [runs, setRuns] = useState<any[]>([])
  const [mcs, setMcs] = useState<any[]>([])
  const [sweeps, setSweeps] = useState<any[]>([])
  const [err, setErr] = useState<string | null>(null)

  const load = () => {
    api.examples().then(setExamples).catch(() => {})
    api.scenarios().then(setSaved).catch(() => {})
    api.runs().then(setRuns).catch(() => {})
    api.mcs().then(setMcs).catch(() => {})
    api.sweeps().then(setSweeps).catch(() => {})
  }
  useEffect(load, [])

  const openExample = async (id: string, run: boolean) => {
    try {
      const s = await api.example(id)
      ctx.setScenario(s)
      if (run) await ctx.runJob('run', s); else go('/build')
    } catch (e) { setErr(String((e as Error).message)) }
  }
  const demoRunFor = (name: string) => runs.find((r) => r.name === name)

  return (
    <div className="library">
      <ErrorBox error={err} onClose={() => setErr(null)} />
      <h2>Example missions</h2>
      <p className="muted">Ready-made scenarios. Open one to edit it, or look at its precomputed results.</p>
      <div className="example-grid">
        {examples.map((e) => {
          const r = demoRunFor(e.name)
          return (
            <div key={e.id} className="card example">
              <h3>{e.name}</h3>
              <p className="muted small">{e.description}</p>
              <div className="row wrap">
                <button className="small" onClick={() => openExample(e.id, false)}>✎ Open in editor</button>
                {ctx.mode === 'live' && <button className="small primary" onClick={() => openExample(e.id, true)}>▶ Run</button>}
                {r && <button className="small" onClick={() => go(`/run/${r.id}`)}>📊 Results</button>}
              </div>
            </div>
          )
        })}
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Saved scenarios {(ctx.mode === 'demo' || isBrowser()) && <span className="muted small">(stored in this browser)</span>}</h3>
          {saved.length ? (
            <table className="data">
              <tbody>
                {saved.map((s) => (
                  <tr key={s.id}>
                    <td className="clickable" onClick={async () => { ctx.setScenario(await api.scenario(s.id)); go('/build') }}><b>{s.name}</b><div className="muted small">{s.description?.slice(0, 120)}</div></td>
                    <td className="muted small">{s.modified ? utcShort(s.modified) : ''}</td>
                    <td><button className="icon" title="delete" onClick={async () => { if (confirm(`Delete ${s.name}?`)) { await api.deleteScenario(s.id); load() } }}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>Nothing saved yet. Use "Save" in the editor.</Empty>}
        </div>
        <div className="card">
          <h3>Runs ({runs.length})</h3>
          {runs.length ? (
            <div className="table-scroll">
              <table className="data">
                <thead><tr><th>Scenario</th><th>Lowest charge</th><th>Passes</th><th /></tr></thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td className="clickable" onClick={() => go(`/run/${r.id}`)}><b>{r.name}</b><div className="muted small">{r.run_utc ? utcShort(r.run_utc) : r.id} · {fmt(r.duration_hours, 0)} h</div></td>
                      <td className={r.battery_alarm ? 'bad-text' : ''}>{pct(r.min_soc)}</td><td>{r.passes}</td>
                      <td>{api.canDelete(r.id) && <button className="icon" onClick={async () => { await api.deleteRun(r.id); load() }}>✕</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No runs yet.</Empty>}
        </div>
      </div>
      <div className="two-col">
        <div className="card">
          <h3>Monte Carlo batches ({mcs.length})</h3>
          {mcs.length ? (
            <table className="data">
              <thead><tr><th>Scenario</th><th>Runs</th><th>Failure rate</th><th /></tr></thead>
              <tbody>
                {mcs.map((m) => (
                  <tr key={m.id}>
                    <td className="clickable" onClick={() => go(`/mc/${m.id}`)}><b>{m.name}</b><div className="muted small">{utcShort(m.created_utc)}</div></td>
                    <td>{m.runs}</td><td>{pct(m.failure_rate)} <span className="muted small">[{pct(m.ci95?.[0])}–{pct(m.ci95?.[1])}]</span></td>
                    <td>{api.canDelete(m.id) && <button className="icon" onClick={async () => { await api.deleteMc(m.id); load() }}>✕</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No Monte Carlo batches yet.</Empty>}
        </div>
        <div className="card">
          <h3>Parameter sweeps ({sweeps.length})</h3>
          {sweeps.length ? (
            <table className="data">
              <thead><tr><th>Scenario</th><th>Axes</th><th>Feasible</th><th /></tr></thead>
              <tbody>
                {sweeps.map((m) => (
                  <tr key={m.id}>
                    <td className="clickable" onClick={() => go(`/sweep/${m.id}`)}><b>{m.name}</b><div className="muted small">{utcShort(m.created_utc)}</div></td>
                    <td className="small">{m.axes.join(' × ')}</td><td>{m.feasible}/{m.runs}</td>
                    <td>{api.canDelete(m.id) && <button className="icon" onClick={async () => { await api.deleteSweep(m.id); load() }}>✕</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No sweeps yet.</Empty>}
        </div>
      </div>
    </div>
  )
}
