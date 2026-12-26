import { useEffect, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api } from '../api'
import Plot from '../components/Plot'
import type { NetworkCandidate, NetworkOptions, NetworkResult, NetworkSet } from '../types'
import { STATION_PRESETS, deepClone, fmt, pct } from '../util'
import { ErrorBox, Field, Num, Stat, Text } from '../ui'

const KEY = 'ab.network'
const free = { price_per_minute: 0, price_per_pass: 0, price_per_month: 0 }
const site = (name: string, lat_deg: number, lon_deg: number, alt_m = 0, min_elevation_deg = 10): NetworkCandidate => ({ name, lat_deg, lon_deg, alt_m, min_elevation_deg, g_over_t_dBK: null, ...free })
// Cities from the AWS Ground Station user guide (December 2026). AWS does not publish coordinates; Alaska's town is not given at all.
const AWS: NetworkCandidate[] = [
  site('AWS Alaska (Fairbanks assumed)', 64.84, -147.72), site('AWS Bahrain', 26.07, 50.56), site('AWS Cape Town', -33.92, 18.42), site('AWS Dubbo', -32.25, 148.6, 270),
  site('AWS Hawaii', 21.31, -157.86), site('AWS Ireland', 53.35, -6.26), site('AWS Ohio', 39.96, -83.0, 270), site('AWS Oregon', 45.84, -119.7, 90),
  site('AWS Punta Arenas', -53.16, -70.91), site('AWS Singapore', 1.35, 103.82), site('AWS Stockholm', 59.33, 18.07),
]
const OPTS: Omit<NetworkOptions, 'candidates'> = { max_stations: 3, days: 3, min_delivered: 0.99, spare: 0.1, max_age_p90_h: null, skip_below: 0.2, contact_every_h: 12, max_gap_h: null }

export default function Network({ ctx }: { ctx: AppCtx }) {
  const s = ctx.scenario!
  const [cand, setCand] = useState<NetworkCandidate[]>(() => {
    let known: NetworkCandidate[] = []
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null')
      if (v?.design === s.name && v.cand?.length) return v.cand
      known = v?.cand ?? []
    } catch { /* fall through */ }
    // another design: start from its own stations, with the prices already entered for them
    return s.ground_stations.map((g) => {
      const k = known.find((c) => c.name === g.name)
      return { ...deepClone(g), g_over_t_dBK: g.g_over_t_dBK ?? null, ...free, ...(k && { price_per_minute: k.price_per_minute, price_per_pass: k.price_per_pass, price_per_month: k.price_per_month }) }
    })
  })
  const [o, setO] = useState(OPTS)
  const [r, setR] = useState<NetworkResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify({ design: s.name, cand })) }, [cand, s.name])
  const add = (xs: NetworkCandidate[]) => setCand([...cand, ...xs.filter((x) => !cand.some((c) => c.name === x.name))])
  const upd = (i: number, k: keyof NetworkCandidate, v: any) => setCand(cand.map((c, j) => (j === i ? { ...c, [k]: v } : c)))
  const N = (k: keyof typeof OPTS, label: string, hint?: string, blank?: string) => (
    <Field label={label} hint={hint}><Num value={o[k]} nullable={blank !== undefined} placeholder={blank} onChange={(v) => { if (v !== null || blank !== undefined) setO({ ...o, [k]: v }) }} /></Field>
  )
  const run = async () => {
    setBusy(true); setErr(null)
    try {
      const x = await api.network(s, { ...o, candidates: cand })
      if (ctx.mode === 'demo') setCand(x.options.candidates)
      setR(x)
    } catch (e) { setErr(String((e as Error).message)); setR(null) } finally { setBusy(false) }
  }
  const use = (x: NetworkSet) => {
    const d = deepClone(s)
    d.ground_stations = r!.options.candidates.filter((c) => x.stations.includes(c.name)).map(({ price_per_minute, price_per_pass, price_per_month, ...g }) => g)
    d.spacecraft.comms.stations = null
    d.failures = d.failures.filter((f) => f.type !== 'station_outage' || !f.target || x.stations.includes(f.target))
    const a = d.spacecraft.attitude
    if (a.target_station && !x.stations.includes(a.target_station)) a.target_station = x.stations[0]
    ctx.setScenario(d); go('/build')
  }
  const priced = !!r && r.options.candidates.some((c) => c.price_per_minute || c.price_per_pass || c.price_per_month)
  const best = r?.results[0]
  const money = (v: number) => (priced ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—')
  const age = (v: number | null) => (v === null ? 'not landed' : `${fmt(v, 1)} h`)
  const MISS: Record<string, string> = { data: 'data left on board', 'spare room': 'too little spare room', age: 'data too old', gap: 'gap too long',
    'full simulation': 'fails in full simulation', 'not simulated': 'not checked in full simulation' }
  const pts = (ok: boolean) => r!.points.filter((p) => p[3] === ok && p[1] !== null)

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>Ground network · {s.name}</h2>
          <div className="muted small">Which stations are worth paying for? Every set of these candidates is tried against your orbit, pointing, link and data. The best is then checked by a full simulation.</div>
        </div>
        <span className="spacer" />
        <button onClick={() => go('/build')}>✎ Edit design</button>
      </div>
      <div className="card">
        <h3>Candidate stations ({cand.length})</h3>
        <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
          <select value="" onChange={(e) => { const p = STATION_PRESETS[Number(e.target.value)]; if (p) add([{ ...deepClone(p), g_over_t_dBK: null, ...free }]) }}>
            <option value="">add preset…</option>{STATION_PRESETS.map((p, i) => <option key={i} value={i}>{p.name}</option>)}</select>
          <button className="small" onClick={() => add(s.ground_stations.map((g) => ({ ...deepClone(g), g_over_t_dBK: g.g_over_t_dBK ?? null, ...free })))}>+ This design's stations</button>
          <button className="small" title="City-level positions: AWS does not publish coordinates" onClick={() => add(AWS)}>+ AWS Ground Station cities</button>
          <button className="small" onClick={() => add([site(`Station ${cand.length + 1}`, 0, 0)])}>+ Blank</button>
        </div>
        <table className="edit-table">
          <thead><tr><th>Name</th><th>Lat °</th><th>Lon °</th><th>Min elevation °</th>{s.spacecraft.comms.link && <th title="Blank = the link budget's default">G/T dB/K</th>}<th>Price per minute</th><th>per pass</th><th>per month</th><th /></tr></thead>
          <tbody>{cand.map((c, i) => (
            <tr key={i}>
              <td><Text value={c.name} onChange={(v) => upd(i, 'name', v)} /></td>
              <td><Num width={80} value={c.lat_deg} onChange={(v) => upd(i, 'lat_deg', v ?? 0)} /></td>
              <td><Num width={80} value={c.lon_deg} onChange={(v) => upd(i, 'lon_deg', v ?? 0)} /></td>
              <td><Num width={64} value={c.min_elevation_deg} onChange={(v) => upd(i, 'min_elevation_deg', v ?? 10)} /></td>
              {s.spacecraft.comms.link && <td><Num width={64} value={c.g_over_t_dBK} nullable placeholder={String(s.spacecraft.comms.link.station_g_over_t_dBK)} onChange={(v) => upd(i, 'g_over_t_dBK', v)} /></td>}
              {(['price_per_minute', 'price_per_pass', 'price_per_month'] as const).map((k) => <td key={k}><Num width={80} value={c[k]} onChange={(v) => upd(i, k, v ?? 0)} /></td>)}
              <td><button className="icon" title="remove" onClick={() => setCand(cand.filter((_, j) => j !== i))}>✕</button></td>
            </tr>))}</tbody>
        </table>
        <p className="muted small">Enter the prices you were quoted, in any one currency. Providers rarely publish them. Minutes are billed per started minute.</p>
      </div>
      <div className="card">
        <h3>What you need</h3>
        <div className="grid" style={{ paddingTop: 0 }}>
          {N('max_stations', 'Stations at most')}
          {N('min_delivered', 'Share of data delivered (0–1)')}
          {N('spare', 'Spare contact capacity (0.1 = 10 %)', 'For lost passes and stations that are busy when you want them')}
          {N('max_age_p90_h', '90 % of data on the ground within (h)', undefined, 'not checked')}
          {N('max_gap_h', 'Time without a contact at most (h)', undefined, 'not checked')}
          {N('skip_below', 'Skip a pass if data fills less than (0–1)', 'Avoids paying for a whole pass to send a little. Never skipped when the last contact was over 12 hours ago.')}
          {N('days', 'Days to sample')}
        </div>
        <button className="primary big" style={{ maxWidth: 420, marginTop: 10 }} disabled={busy || !cand.length} onClick={run}>{busy ? 'Working… (up to a minute)' : ctx.mode === 'demo' ? 'Show precomputed example' : '▶ Compare every set'}</button>
      </div>
      <ErrorBox error={err} />
      {r && best && (
        <>
          <div className={`verdict-item ${best.meets ? 'good' : 'bad'}`}>
            {best.meets ? `✓ ${priced ? 'Cheapest' : 'Smallest'} set that does the job: ${best.stations.join(' + ')}.${best.simulated ? ` A full simulation delivers ${pct(best.simulated.delivered, 0)} of the data, with the battery never below ${pct(best.simulated.min_soc, 0)}.` : ''} ${r.meeting} of ${r.tried} sets look good on contact time.`
              : `✕ None of the ${r.tried} sets does the job. Closest: ${best.stations.join(' + ')} (${best.misses.map((m) => MISS[m]).join(', ')}). Add stations, raise the data rate, or make less data.`}
          </div>
          <div className="stats">
            <Stat label="Data made" value={fmt(r.made_MB_per_day, 0)} unit="MB/day" />
            <Stat label="Room to send" value={fmt(best.room_MB_per_day, 0)} unit="MB/day" sub={`${best.stations.length} station${best.stations.length > 1 ? 's' : ''}, best set`} />
            <Stat label="Data age when it lands" value={age(best.age_p50_h)} sub={`median · 90 % within ${age(best.age_p90_h)}`} />
            <Stat label="Antenna time" value={fmt(best.billed_min_per_day, 0)} unit="min/day" sub={`${fmt(best.contacts_per_day, 1)} contacts a day`} />
            {priced && <Stat label="Cost" value={money(best.cost_per_month)} unit="a month" sub="at your prices" />}
          </div>
          {r.warnings.concat(r.notes).map((n, i) => <p key={i} className="muted small">{n}</p>)}
          <div className="card">
            <h3>Best sets</h3>
            <div className="table-scroll tall">
              <table className="data">
                <thead><tr><th /><th>Stations</th><th className="num-cell">Cost a month</th><th className="num-cell">Delivered</th><th className="num-cell">Room (MB/day)</th><th className="num-cell">Median age</th><th className="num-cell">90 % within</th><th className="num-cell">Longest gap (h)</th><th className="num-cell">Contacts a day</th><th className="num-cell">Minutes a day</th><th /></tr></thead>
                <tbody>{r.results.map((x, i) => (
                  <tr key={i}>
                    <td><span className={`pill ${x.meets ? 'pass' : 'fail'}`}>{x.meets ? '✓ meets' : '✕ misses'}</span></td>
                    <td>{x.stations.join(' + ')}{x.meets && x.simulated && <div className="muted small">checked by full simulation</div>}{x.misses.length > 0 && <div className="muted small">{x.misses.map((m) => MISS[m]).join(', ')}</div>}</td>
                    <td className="num-cell">{money(x.cost_per_month)}</td><td className="num-cell">{pct(x.delivered, 0)}</td><td className="num-cell">{fmt(x.room_MB_per_day, 0)}</td>
                    <td className="num-cell">{age(x.age_p50_h)}</td><td className="num-cell">{age(x.age_p90_h)}</td><td className="num-cell">{fmt(x.longest_gap_h, 1)}</td>
                    <td className="num-cell">{fmt(x.contacts_per_day, 1)}</td><td className="num-cell">{fmt(x.billed_min_per_day, 0)}</td>
                    <td><button className="small" onClick={() => use(x)}>Use</button></td>
                  </tr>))}</tbody>
              </table>
            </div>
          </div>
          <div className="two-col">
            {priced && <div className="card">
              <h3>Cost against data age</h3>
              <Plot height={320} data={([[true, 'does the job', '#338ced'], [false, 'does not', '#66707c']] as [boolean, string, string][]).map(([ok, name, color]) => ({
                x: pts(ok).map((p) => p[0]), y: pts(ok).map((p) => p[1]), text: pts(ok).map((p) => p[4]), name, mode: 'markers', marker: { size: 9, color, symbol: ok ? 'circle' : 'x' },
                hovertemplate: '%{text}<br>%{x:,.0f} a month, %{y:.1f} h<extra></extra>' })) as any}
                layout={{ hovermode: 'closest', xaxis: { title: { text: 'cost a month' }, rangemode: 'tozero' }, yaxis: { title: { text: 'hours until 90 % has landed' }, rangemode: 'tozero' }, legend: { orientation: 'h', y: 1.12 } }} />
            </div>}
            <div className="card">
              <h3>Each station on its own</h3>
              <table className="data">
                <thead><tr><th>Station</th><th className="num-cell">Passes a day</th><th className="num-cell">Contact (min/day)</th><th className="num-cell">Room (MB/day)</th></tr></thead>
                <tbody>{[...r.offers].sort((a, b) => b.MB_per_day - a.MB_per_day).map((x) => <tr key={x.name}><td>{x.name}</td><td className="num-cell">{fmt(x.passes_per_day, 1)}</td><td className="num-cell">{fmt(x.contact_min_per_day, 0)}</td><td className="num-cell">{fmt(x.MB_per_day, 0)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
