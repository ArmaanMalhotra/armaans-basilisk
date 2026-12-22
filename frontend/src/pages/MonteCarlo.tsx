import { useEffect, useMemo, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api } from '../api'
import Plot, { COLORS } from '../components/Plot'
import type { McResult } from '../types'
import { DISPERSION_INFO, deepClone, downloadText, fmt, pct, utcShort } from '../util'
import { Empty, ErrorBox, Stat } from '../ui'

export default function MonteCarloPage({ id, ctx }: { id: string; ctx: AppCtx }) {
  const [m, setM] = useState<McResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [param, setParam] = useState<string>('')
  const [metric, setMetric] = useState<string>('min_soc')

  useEffect(() => {
    api.mc(id).then((r) => { setM(r); setParam(r.scenario.monte_carlo.dispersions[0]?.parameter ?? '') }).catch((e) => setErr(String(e.message)))
  }, [id])

  const ok = useMemo(() => (m ? m.cases.filter((c) => !c.error) : []), [m])
  const metrics = useMemo(() => {
    const keys = new Set<string>()
    ok.forEach((c) => Object.entries(c.metrics ?? {}).forEach(([k, v]) => { if (typeof v === 'number') keys.add(k) }))
    return [...keys]
  }, [ok])

  if (err) return <ErrorBox error={err} />
  if (!m) return <Empty>Loading Monte Carlo results…</Empty>
  const st = m.stats
  const alarm = m.scenario.spacecraft.battery.min_soc_alarm
  const vals = ok.map((c) => Number(c.metrics?.[metric]))

  const openCase = async (idx: number, run: boolean) => {
    try {
      const sc = await api.mcCase(id, idx)
      ctx.setScenario(sc)
      if (run) ctx.runJob('run', sc); else go('/build')
    } catch (e) { setErr(String((e as Error).message)) }
  }
  const csv = () => {
    const params = m.scenario.monte_carlo.dispersions.map((d) => d.parameter)
    const rows = ['index,seed,failed,' + params.join(',') + ',' + metrics.join(',')]
    for (const c of m.cases) rows.push([c.index, c.seed, c.failed ?? '', ...params.map((p) => c.params[p]), ...metrics.map((k) => c.metrics?.[k] ?? '')].join(','))
    downloadText(`montecarlo_${id}.csv`, rows.join('\n'), 'text/csv')
  }

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Monte Carlo · {m.scenario.name}</h2>
          <div className="muted small">Batch {id} · {utcShort(m.created_utc)} · {st.runs_ok} runs ok{st.runs_errored ? `, ${st.runs_errored} errored` : ''} · seed {m.scenario.monte_carlo.seed}</div>
        </div>
        <span className="spacer" />
        <button onClick={() => { ctx.setScenario(deepClone(m.scenario)); go('/build') }}>✎ Edit scenario</button>
        <button onClick={csv}>⬇ All cases (CSV)</button>
      </div>

      <div className="stats">
        <Stat label="Failure rate" value={pct(st.failure_rate)} tone={(st.failure_rate ?? 0) > 0.05 ? 'bad' : (st.failure_rate ?? 0) > 0 ? 'warn' : 'good'}
          sub={`95% CI ${pct(st.failure_rate_ci95[0])} – ${pct(st.failure_rate_ci95[1])} · ${st.failures}/${st.runs_ok}`} />
        <Stat label="Median lowest charge" value={pct(st.min_soc_percentiles?.p50)} sub={`5th pct ${pct(st.min_soc_percentiles?.p5)} · 1st ${pct(st.min_soc_percentiles?.p1)}`} />
        <Stat label="Mean lowest charge" value={pct(st.min_soc_mean)} />
        <Stat label="Most influential input" value={st.sensitivity[0]?.parameter ?? '—'} sub={st.sensitivity[0] ? `Spearman ρ = ${fmt(st.sensitivity[0].spearman_vs_min_soc, 2)}` : ''} />
      </div>
      <p className="muted small">Failure = {st.failure_definition}. The confidence interval is a Wilson score interval: with {st.runs_ok} runs, rare failures below about {pct(3 / Math.max(st.runs_ok, 1), 1)} may not show up at all.</p>

      <div className="two-col">
        <div className="card">
          <h3>Distribution of <select value={metric} onChange={(e) => setMetric(e.target.value)}>{metrics.map((k) => <option key={k}>{k}</option>)}</select></h3>
          <Plot data={[{ x: vals, type: 'histogram', marker: { color: COLORS[0] }, nbinsx: 30, name: metric } as any]}
            layout={{ xaxis: { title: { text: metric } }, yaxis: { title: { text: 'runs' } }, shapes: metric === 'min_soc' ? [{ type: 'line', x0: alarm, x1: alarm, yref: 'paper', y0: 0, y1: 1, line: { color: COLORS[4], dash: 'dash' } }] : [] }} />
        </div>
        <div className="card">
          <h3>Battery charge, every run</h3>
          <Plot data={ok.slice(0, 400).map((c) => ({
            x: c.curve_t_h, y: c.curve_soc, type: 'scattergl', mode: 'lines', showlegend: false, hoverinfo: 'skip',
            line: { width: 1, color: c.failed ? 'rgba(249,65,68,0.6)' : 'rgba(76,201,240,0.25)' },
          })) as any} layout={{ xaxis: { title: { text: 'hours' } }, yaxis: { title: { text: 'state of charge' }, range: [0, 1.02] } }} />
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>What drives the lowest charge (sensitivity)</h3>
          <Plot data={[{ type: 'bar', orientation: 'h', y: st.sensitivity.map((x) => x.parameter), x: st.sensitivity.map((x) => x.spearman_vs_min_soc),
            marker: { color: st.sensitivity.map((x) => (x.spearman_vs_min_soc >= 0 ? COLORS[2] : COLORS[4])) } } as any]}
            layout={{ xaxis: { title: { text: 'Spearman rank correlation with lowest charge' }, range: [-1, 1] }, margin: { l: 200, r: 20, t: 10, b: 50 } }} />
          <p className="muted small">Positive = raising this input raises the lowest charge. Near zero = it doesn't matter here.</p>
        </div>
        <div className="card">
          <h3>Scatter: <select value={param} onChange={(e) => setParam(e.target.value)}>{m.scenario.monte_carlo.dispersions.map((d) => <option key={d.parameter}>{d.parameter}</option>)}</select> vs {metric}</h3>
          <Plot data={[{ x: ok.map((c) => c.params[param]), y: vals, mode: 'markers', type: 'scattergl', marker: { size: 6, color: ok.map((c) => (c.failed ? COLORS[4] : COLORS[0])) }, text: ok.map((c) => `case ${c.index}`) } as any]}
            layout={{ xaxis: { title: { text: param } }, yaxis: { title: { text: metric } } }} />
          <p className="muted small">{DISPERSION_INFO[param as keyof typeof DISPERSION_INFO]}</p>
        </div>
      </div>

      <div className="card">
        <h3>Worst cases</h3>
        <table className="data">
          <thead><tr><th>Case</th><th>Lowest charge</th>{m.scenario.monte_carlo.dispersions.map((d) => <th key={d.parameter}>{d.parameter}</th>)}<th /></tr></thead>
          <tbody>
            {st.worst_cases.map((w) => (
              <tr key={w.index} className={w.min_soc < alarm ? 'bad-row' : ''}>
                <td>#{w.index}</td><td>{pct(w.min_soc)}</td>
                {m.scenario.monte_carlo.dispersions.map((d) => <td key={d.parameter}>{fmt(w.params[d.parameter], 3)}</td>)}
                <td className="row">
                  <button className="small" disabled={ctx.mode !== 'live'} onClick={() => openCase(w.index, true)} title="Re-run this exact case with full 3D and plots">▶ Re-run</button>
                  <button className="small" disabled={ctx.mode !== 'live'} onClick={() => openCase(w.index, false)}>Open</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {st.errors.length > 0 && <details><summary>{st.errors.length} runs errored</summary><pre>{st.errors.map((e) => `#${e.index}: ${e.error}`).join('\n')}</pre></details>}
      </div>
    </div>
  )
}
