import { useEffect, useState } from 'react'
import { isBrowser, api } from '../api'
import type { ValidationReport } from '../types'
import { utcShort } from '../util'
import { Empty, ErrorBox } from '../ui'

export default function Validation() {
  const [rep, setRep] = useState<ValidationReport | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { api.validation().then(setRep).catch((e) => setErr(String(e.message))) }, [])
  if (err) return <ErrorBox error={err} />
  if (!rep) return <Empty>Loading validation report…</Empty>
  const passed = rep.checks.filter((c) => c.passed).length
  const cats = [...new Set(rep.checks.map((c) => c.category))]
  return (
    <div className="results">
      <h2>Validation report</h2>
      <p>
        Every physics model in this tool is checked against something independent: Basilisk's own example scripts,
        analytic solutions, or the separate <a href="https://rhodesmill.org/skyfield/" target="_blank" rel="noreferrer">Skyfield</a> astronomy library.
        Re-run it yourself with <code>armaans-basilisk validate</code>.
      </p>
      <div className={`verdict-item ${passed === rep.checks.length ? 'good' : 'bad'}`}>
        {passed}/{rep.checks.length} checks passed{rep.generated ? ` · generated ${utcShort(rep.generated)}` : ''}
        {rep.basilisk_version ? ` · Basilisk ${rep.basilisk_version}` : ''}{rep.tool_version ? ` · app ${rep.tool_version}` : ''}
        {(rep as any).quick ? ' · quick mode' : ''}
      </div>
      {isBrowser() && <p className="muted">These checks ran on the full engine. The version inside this page is a Python copy: the test suite compares whole runs of it with Basilisk (positions within 0.1 km, battery charge within 0.1 % over 12 hours).</p>}
      {rep.note && <p className="muted">{rep.note}</p>}
      {cats.map((cat) => (
        <div key={cat} className="card">
          <h3>{cat}</h3>
          <table className="data validation">
            <thead><tr><th /><th>Check</th><th>Result</th><th>Tolerance</th><th>Method</th></tr></thead>
            <tbody>
              {rep.checks.filter((c) => c.category === cat).map((c) => (
                <tr key={c.id}>
                  <td className={c.passed ? 'good-text' : 'bad-text'}>{c.passed ? '✓' : '✕'}</td>
                  <td><b>{c.title}</b><div className="muted small mono">{c.id}</div></td>
                  <td>{c.result}</td><td className="small">{c.tolerance}</td><td className="small muted">{c.method}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}
