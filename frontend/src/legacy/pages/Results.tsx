import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api, getMode } from '../api'
import CesiumView, { type CesiumHandle } from '../components/CesiumView'
import Plot, { COLORS } from '../components/Plot'
import type { RunMeta, SeriesPayload, VizPayload } from '../types'
import { deepClone, downloadBlob, downloadText, fmt, pct, utcShort } from '../util'
import { Empty, ErrorBox, Stat, TrustBadges } from '../ui'

export default function Results({ id, ctx }: { id: string; ctx: AppCtx }) {
  const [meta, setMeta] = useState<RunMeta | null>(null)
  const [series, setSeries] = useState<SeriesPayload | null>(null)
  const [viz, setViz] = useState<VizPayload | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const cesium = useRef<CesiumHandle>(null)

  useEffect(() => {
    setMeta(null); setSeries(null); setViz(null); setErr(null)
    api.run(id).then(setMeta).catch((e) => setErr(String(e.message)))
    api.series(id).then(setSeries).catch((e) => setErr(String(e.message)))
    api.viz(id).then(setViz).catch(() => { /* 3D optional */ })
  }, [id])

  const jump = (seconds: number) => { setCursor(seconds / 3600); cesium.current?.jumpTo(seconds) }

  if (err) return <ErrorBox error={err} />
  if (!meta) return <Empty>Loading results…</Empty>
  const s = meta.summary
  const sc = meta.scenario
  const stPasses = meta.passes.filter((p) => p.kind !== 'target')
  const tgPasses = meta.passes.filter((p) => p.kind === 'target')
  const warnings: string[] = meta.meta?.warnings ?? []
  const hasData = s.data_generated_MB !== undefined

  return (
    <div className="results">
      <div className="results-head">
        <div>
          <h2>{sc.name}</h2>
          <div className="muted small">
            Run {id} · {utcShort(meta.start_utc)} · {fmt(s.duration_hours, 1)} h · {fmt(s.orbits_simulated, 1)} orbits ·
            simulated in {fmt(meta.provenance?.wall_time_s, 2)} s with {meta.provenance?.basilisk_version?.includes('browser') ? 'the browser version of the engine (a Python copy, checked against Basilisk)' : `Basilisk ${meta.provenance?.basilisk_version}`}
          </div>
        </div>
        <span className="spacer" />
        <div className="row wrap">
          <button onClick={() => { ctx.setScenario(deepClone(sc)); go('/build') }}>✎ Edit this scenario</button>
          <button onClick={() => go(`/compare/${id}`)}>⇆ Compare…</button>
        </div>
      </div>
      {warnings.map((w, i) => <div key={i} className="warn">⚠ {w}</div>)}

      <div className="stats">
        <Stat label="Lowest battery charge" value={pct(s.min_soc)} tone={s.battery_alarm ? 'bad' : s.min_soc < s.soc_alarm_threshold + 0.1 ? 'warn' : 'good'}
          sub={`alarm below ${pct(s.soc_alarm_threshold, 0)}${s.battery_alarm ? ` · ${fmt(s.hours_below_alarm, 2)} h below` : ''}`} />
        <Stat label="Orbit-average power margin" value={fmt(s.orbit_avg_margin_W, 2)} unit="W" tone={s.orbit_avg_margin_W < 0 ? 'bad' : 'good'}
          sub={`${fmt(s.orbit_avg_generated_W, 1)} W in · ${fmt(s.orbit_avg_consumed_W, 1)} W used${s.orbit_avg_losses_W ? ` · ${fmt(s.orbit_avg_losses_W, 1)} W lost` : ''}`} />
        <Stat label="Final charge" value={pct(s.final_soc)} sub={`full ${pct(s.battery_full_fraction, 0)} of the time`} />
        <Stat label="Eclipse" value={pct(s.eclipse_fraction)} sub={`${s.eclipses} eclipses · longest ${fmt(s.max_eclipse_minutes, 1)} min`} />
        <Stat label="Ground contact" value={fmt(s.usable_contact_minutes ?? s.contact_minutes_total, 1)} unit="min"
          sub={`${s.passes_total} passes${s.passes_unavailable ? ` (${s.passes_unavailable} lost to outages)` : ''}${s.passes_not_pointed ? ` (${s.passes_not_pointed} not pointed at)` : ''} · longest gap ${fmt(s.longest_gap_hours, 1)} h`} />
        {hasData && <Stat label="Data downlinked" value={fmt(s.data_downlinked_MB, 1)} unit="MB" tone={s.data_lost_MB > 0 ? 'bad' : s.data_backlog_growing ? 'warn' : 'good'}
          sub={`of ${fmt(s.data_generated_MB, 1)} MB made · ${fmt(s.data_lost_MB, 1)} MB lost · backlog ${fmt(s.final_storage_MB, 1)} MB`} />}
        {s.data_latency_hours_p50 !== undefined && <Stat label="Data age when it lands" value={s.data_latency_hours_p50 === null ? 'not landed' : fmt(s.data_latency_hours_p50, 1)} unit={s.data_latency_hours_p50 === null ? undefined : 'h, median'}
          sub={`${s.data_latency_hours_p90 === null ? 'over 10 % did not land in this run' : `90 % within ${fmt(s.data_latency_hours_p90, 1)} h`}${s.data_undelivered_fraction > 0.0005 ? ` · ${pct(s.data_undelivered_fraction)} still on board` : ''}`} />}
        {s.worst_link_margin_dB !== undefined && s.worst_link_margin_dB !== null && <Stat label="Link closes" value={pct(s.link_closed_fraction_of_contact, 0)} unit="of contact" tone={s.link_closed_fraction_of_contact > 0.95 ? 'good' : s.link_closed_fraction_of_contact > 0.5 ? 'warn' : 'bad'}
          sub={`average ${fmt(s.mean_link_rate_kbps, 0)} kbit/s · worst margin ${fmt(s.worst_link_margin_dB, 1)} dB`} />}
        {s.target_accesses !== undefined && <Stat label="Target accesses" value={s.target_accesses} sub={`${fmt(s.target_access_minutes, 1)} min · longest gap ${fmt(s.target_longest_gap_hours, 1)} h${s.target_accesses_too_dark ? ` · ${s.target_accesses_too_dark} more too dark` : ''}${s.target_accesses_not_pointed ? ` · ${s.target_accesses_not_pointed} not pointed in time` : ''}`} />}
        {s.pointing_hours && <Stat label="Away from base pointing" value={pct(1 - s.pointing_hours.base / s.duration_hours, 0)} unit="of the time"
          sub={`stations ${fmt(s.pointing_hours.ground_pass, 1)} h · targets ${fmt(s.pointing_hours.target_access, 1)} h · turning ${fmt(s.pointing_hours.turning, 1)} h`} />}
        {s.hours_without_power > 0 && <Stat label="Without power" value={fmt(s.hours_without_power, 1)} unit="h" tone="bad" sub="battery empty, loads off" />}
        {s.max_wheel_momentum_fraction !== undefined && <Stat label="Peak wheel momentum" value={pct(s.max_wheel_momentum_fraction, 0)} unit="of limit" tone={s.max_wheel_momentum_fraction > 0.99 ? 'bad' : s.max_wheel_momentum_fraction > 0.7 ? 'warn' : 'good'} />}
        {s.load_shed_minutes !== undefined && s.load_shed_minutes > 0 && <Stat label="Load shedding" value={fmt(s.load_shed_minutes, 0)} unit="min" tone="warn" sub="loads switched off on low battery" />}
        <Stat label="Altitude" value={`${fmt(s.altitude_km_min, 0)}–${fmt(s.altitude_km_max, 0)}`} unit="km"
          sub={`average ${s.altitude_change_km < 0 ? 'falls' : 'rises'} ${fmt(Math.abs(s.altitude_change_km) * 1000, 0)} m · β ${fmt(s.beta_angle_deg_start, 0)}°→${fmt(s.beta_angle_deg_end, 0)}°`} />
        {s.max_pointing_error_deg_after_settle !== undefined && <Stat label="Pointing error (settled)" value={fmt(s.max_pointing_error_deg_after_settle, 3)} unit="°" />}
      </div>

      <Verdict meta={meta} />

      <div className="card">
        <h3>3D playback</h3>
        {viz ? <CesiumView ref={cesium} viz={viz} /> : <Empty>3D data not available for this run.</Empty>}
      </div>

      {series && <Timeline meta={meta} series={series} onJump={jump} cursor={cursor} />}
      {series && <Charts series={series} meta={meta} onJump={jump} cursor={cursor} />}

      <div className="two-col">
        <div className="card">
          <h3>Ground passes ({stPasses.length})</h3>
          <PassTable passes={stPasses} onJump={jump} />
        </div>
        <div className="card">
          <h3>Eclipses ({meta.eclipses.length})</h3>
          <div className="table-scroll">
            <table className="data">
              <thead><tr><th>Start (UTC)</th><th>Duration</th><th>Min light</th></tr></thead>
              <tbody>
                {meta.eclipses.map((e, i) => (
                  <tr key={i} className="clickable" onClick={() => jump(e.start_s)}>
                    <td>{utcShort(e.start_utc)}</td><td>{fmt(e.duration_s / 60, 1)} min{e.truncated ? ' *' : ''}</td><td>{pct(e.min_illumination, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {tgPasses.length > 0 && (
        <div className="card">
          <h3>Imaging-target accesses ({tgPasses.length})</h3>
          {s.target_revisit && (
            <table className="data" style={{ marginBottom: 12 }}>
              <thead><tr><th>Target</th><th>Accesses</th><th>Average revisit</th><th>Longest gap</th></tr></thead>
              <tbody>{Object.entries(s.target_revisit as Record<string, { accesses: number; mean_revisit_hours: number | null; longest_gap_hours: number }>).map(([k, v]) => (
                <tr key={k}><td>{k}</td><td>{v.accesses}</td><td>{v.mean_revisit_hours === null ? '—' : `${fmt(v.mean_revisit_hours, 1)} h`}</td><td>{fmt(v.longest_gap_hours, 1)} h</td></tr>))}</tbody>
            </table>
          )}
          <PassTable passes={tgPasses} onJump={jump} target />
        </div>
      )}

      {s.per_load && (
        <div className="card">
          <h3>Energy by load</h3>
          <table className="data">
            <thead><tr><th>Load</th><th>On</th><th>Energy (Wh)</th><th>Share</th></tr></thead>
            <tbody>
              {Object.entries(s.per_load as Record<string, { on_fraction: number; energy_Wh: number }>).map(([k, v]) => (
                <tr key={k}><td>{k}</td><td>{pct(v.on_fraction)}</td><td>{fmt(v.energy_Wh, 2)}</td><td>{pct(v.energy_Wh / Math.max(s.energy_consumed_Wh, 1e-9))}</td></tr>
              ))}
              <tr className="total"><td>Total consumed</td><td /><td>{fmt(s.energy_consumed_Wh, 2)}</td><td /></tr>
              {s.energy_losses_Wh ? <tr><td>Lost in regulators and battery</td><td /><td>{fmt(s.energy_losses_Wh, 2)}</td><td /></tr> : null}
              <tr><td>Generated</td><td /><td>{fmt(s.energy_generated_Wh, 2)}</td><td /></tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="two-col">
        <div className="card">
          <h3>Export</h3>
          <p className="muted small">Engineering data for spreadsheets, reports and other tools.</p>
          <div className="exports">
            {[
              ['csv', 'Time series (CSV)', 'All channels; open in Excel / Python'],
              ['czml', 'CZML', 'Cesium-compatible 3D scene'],
              ['oem', 'CCSDS OEM', 'Orbit ephemeris (EME2000, km)'],
              ['aem', 'CCSDS AEM', 'Attitude ephemeris (quaternions)'],
              ['stk', 'STK .e ephemeris', 'Load into STK / other tools'],
              ['yaml', 'Scenario YAML', 'Re-run exactly this scenario'],
              ['json', 'Summary JSON', 'All metrics, passes, eclipses, provenance'],
            ].map(([f, label, help]) => (
              <ExportLink key={f} id={id} fmt={f} label={label} help={help} meta={meta} series={series} />
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Provenance</h3>
          <table className="kv small">
            <tbody>
              {Object.entries(meta.provenance ?? {}).map(([k, v]) => <tr key={k}><td>{k}</td><td className="mono">{String(v)}</td></tr>)}
              <tr><td>attitude model</td><td>{meta.meta?.attitude_model}</td></tr>
              <tr><td>{meta.provenance?.basilisk_version?.includes('browser') ? 'Python copies of' : 'Basilisk modules'}</td><td>{(meta.meta?.basilisk_modules ?? []).join(', ')}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>How much to trust these results</h3>
        <TrustBadges trust={meta.trust ?? []} />
      </div>
    </div>
  )
}

function ExportLink({ id, fmt: f, label, help, meta, series }: { id: string; fmt: string; label: string; help: string; meta: RunMeta; series: SeriesPayload | null }) {
  const demo = getMode() === 'demo'
  if (demo && (f === 'yaml' || f === 'json' || f === 'csv')) {
    return (
      <button className="export" onClick={async () => {
        if (f === 'json') downloadText(`${id}.json`, JSON.stringify(meta, null, 2), 'application/json')
        else if (f === 'yaml') downloadText(`${id}.yaml`, await api.yaml(meta.scenario), 'text/yaml')
        else if (series) downloadText(`${id}.csv`, seriesCsv(series), 'text/csv')
      }}><b>{label}</b><span className="muted small">{help}{f === 'csv' ? ' (decimated in the demo)' : ''}</span></button>
    )
  }
  if (api.isInPage(id)) {
    return <button className="export" onClick={async () => downloadBlob(`${id}.${f}`, await api.exportFile(id, f))}><b>{label}</b><span className="muted small">{help}</span></button>
  }
  return <a className="export" href={api.exportUrl(id, f)} download><b>{label}</b><span className="muted small">{help}</span></a>
}


function seriesCsv(series: SeriesPayload): string {
  const keys = Object.keys(series)
  const t = series[keys[0]].t_h
  const rows = ['t_hours,' + keys.join(',')]
  for (let i = 0; i < t.length; i++) rows.push([t[i], ...keys.map((k) => series[k].y[i] ?? '')].join(','))
  return rows.join('\n')
}

function Verdict({ meta }: { meta: RunMeta }) {
  const s = meta.summary
  const items: { tone: 'good' | 'bad' | 'warn'; text: string }[] = []
  if (s.battery_alarm) items.push({ tone: 'bad', text: `Battery drops to ${pct(s.min_soc)} — below the ${pct(s.soc_alarm_threshold, 0)} alarm for ${fmt(s.hours_below_alarm, 2)} h. Add panel area, cut load, or raise the battery capacity.` })
  else items.push({ tone: 'good', text: `Power-positive: the battery never drops below ${s.min_soc_utc_s === 0 ? `its starting charge of ${pct(s.min_soc)}` : pct(s.min_soc)} (alarm ${pct(s.soc_alarm_threshold, 0)}).` })
  if (s.orbit_avg_unserved_W > 0) items.push({ tone: 'bad', text: `The battery emptied, so loads that want ${fmt(s.orbit_avg_unserved_W, 1)} W on average were off. The design is short of ${fmt(-s.orbit_avg_margin_W, 1)} W.` })
  if (s.final_soc < s.min_soc + 0.02 && s.final_soc < 0.98 && s.orbit_avg_margin_W < 0) items.push({ tone: 'warn', text: 'Charge is still falling at the end of the run — the energy balance is negative over an orbit; a longer run would go lower.' })
  const link = meta.scenario.spacecraft.comms.link
  const noLink = !!link && s.link_closed_fraction_of_contact === 0 && s.best_link_margin_dB !== undefined && s.best_link_margin_dB !== null
  const plan = meta.scenario.spacecraft.attitude.plan ?? []
  const wide = link?.antenna_beamwidth_deg
  if (link && wide && s.mean_antenna_off_axis_deg > wide / 2) items.push({ tone: 'warn', text: `The antenna is ${fmt(s.mean_antenna_off_axis_deg, 0)}° off the station on average during contacts, outside its ${fmt(wide, 0)}° beam. ${plan.some((r) => r.when === 'ground_pass') ? 'Check the antenna axis and the turn rate.' : 'Check the antenna axis, or let the satellite turn to ground stations (Attitude section).'}` })
  if (noLink) items.push({ tone: 'bad', text: `The radio link never closes: the best margin is ${fmt(s.best_link_margin_dB, 1)} dB and you ask for ${fmt(link!.required_margin_dB, 1)} dB. Find ${fmt(link!.required_margin_dB - s.best_link_margin_dB, 1)} dB more in power, antenna gain or station G/T, or use a slower data rate.` })
  if (s.data_generated_MB !== undefined && !(noLink && !s.data_lost_MB)) {
    if (s.data_lost_MB > 0) items.push({ tone: 'bad', text: `${fmt(s.data_lost_MB, 1)} MB of data lost to full storage. Increase downlink rate/contacts or storage.` })
    else if (s.data_backlog_growing) items.push({ tone: 'warn', text: `Data backlog is growing (${fmt(s.data_generated_MB_per_day, 0)} MB/day produced vs about ${fmt(s.downlink_capacity_MB_per_day, 0)} MB/day of downlink capacity).` })
    else if (s.downlink_fraction !== null && s.downlink_fraction < 0.8) items.push({ tone: 'warn', text: `Only ${pct(s.downlink_fraction)} of the data reached the ground; the rest is still on board. Try a longer run.` })
    else items.push({ tone: 'good', text: `Downlink keeps up: ${pct(s.downlink_fraction)} of the data reached the ground.` })
  }
  if (s.passes_total === 0 && meta.scenario.ground_stations.length) items.push({ tone: 'warn', text: 'No ground passes in this window — check station latitude vs orbit inclination, or run longer.' })
  return (
    <div className="verdict">
      {items.map((it, i) => <div key={i} className={`verdict-item ${it.tone}`}>{it.tone === 'good' ? '✓' : it.tone === 'bad' ? '✕' : '!'} {it.text}</div>)}
    </div>
  )
}

function PassTable({ passes, onJump, target }: { passes: RunMeta['passes']; onJump: (s: number) => void; target?: boolean }) {
  const hasAim = passes.some((p) => p.aimed_s !== undefined)
  const hasMB = passes.some((p) => p.data_MB !== undefined), hasMg = passes.some((p) => p.min_link_margin_dB !== undefined)
  return (
    <div className="table-scroll">
      <table className="data">
        <thead><tr><th>{target ? 'Target' : 'Station'}</th><th>Start (UTC)</th><th>Duration</th><th>Max el.</th>{!target && <th>AOS az.</th>}<th>Min range</th>{hasAim && <th>On target</th>}{target && <th>Sun elevation</th>}{hasMB && <th>Data</th>}{hasMg && <th>Min margin</th>}</tr></thead>
        <tbody>
          {passes.map((p, i) => (
            <tr key={i} className={`clickable ${p.unavailable ? 'struck' : ''}`} onClick={() => onJump(p.aos_s)} title="Click to jump the 3D view and plots to this pass">
              <td>{p.station}{p.unavailable ? (p.not_pointed ? ' (not pointed)' : target ? ' (too dark)' : ' (outage)') : ''}</td><td>{utcShort(p.aos_utc)}</td>
              <td>{fmt(p.duration_s / 60, 1)} min{p.truncated ? ' *' : ''}</td><td>{fmt(p.max_elevation_deg, 1)}°</td>
              {!target && <td>{fmt(p.aos_azimuth_deg, 0)}°</td>}<td>{fmt(p.min_range_km, 0)} km</td>
              {hasAim && <td>{fmt((p.aimed_s ?? 0) / 60, 1)} min</td>}
              {target && <td>{p.sun_elevation_deg === undefined ? '—' : `${fmt(p.sun_elevation_deg, 0)}°`}</td>}
              {hasMB && <td>{fmt(p.data_MB, 1)} MB</td>}{hasMg && <td>{p.min_link_margin_dB === undefined ? '—' : `${fmt(p.min_link_margin_dB, 1)} dB`}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {passes.some((p) => p.truncated) && <p className="muted small">* cut off by the start or end of the run</p>}
    </div>
  )
}

/** Mission timeline (Gantt): sunlight/eclipse, each station's passes, targets, transmitting, shedding. */
function Timeline({ meta, series, onJump, cursor }: { meta: RunMeta; series: SeriesPayload; onJump: (s: number) => void; cursor: number | null }) {
  const data = useMemo(() => {
    const rows: { name: string; spans: [number, number][]; color: string }[] = []
    rows.push({ name: 'Eclipse', spans: meta.eclipses.map((e) => [e.start_s / 3600, e.end_s / 3600]), color: '#3a7bff' })
    for (const g of meta.scenario.ground_stations) {
      rows.push({ name: `📡 ${g.name}`, spans: meta.passes.filter((p) => p.kind !== 'target' && p.station === g.name && !p.unavailable).map((p) => [p.aos_s / 3600, p.los_s / 3600]), color: '#5dff8a' })
      const lost = meta.passes.filter((p) => p.station === g.name && p.unavailable)
      if (lost.length) rows.push({ name: `📡 ${g.name} (outage)`, spans: lost.map((p) => [p.aos_s / 3600, p.los_s / 3600]), color: '#f94144' })
    }
    for (const t of meta.scenario.targets ?? []) {
      rows.push({ name: `◎ ${t.name}`, spans: meta.passes.filter((p) => p.kind === 'target' && p.station === t.name && !p.unavailable).map((p) => [p.aos_s / 3600, p.los_s / 3600]), color: '#f8961e' })
    }
    const mask = (key: string, name: string, color: string) => {
      const sr = series[key]
      if (!sr) return
      const spans: [number, number][] = []
      let st: number | null = null
      sr.y.forEach((v, i) => {
        if (v > 0.5 && st === null) st = sr.t_h[i]
        if (v <= 0.5 && st !== null) { spans.push([st, sr.t_h[i]]); st = null }
      })
      if (st !== null) spans.push([st, sr.t_h[sr.t_h.length - 1]])
      if (spans.length) rows.push({ name, spans, color })
    }
    mask('plan_turning', '↻ Turning', '#8396ad')
    mask('tx_on', 'Transmitting', '#b388ff')
    mask('loads_shed', 'Load shed', '#f94144')
    for (const f of meta.scenario.failures ?? []) {
      rows.push({ name: `⚡ ${f.type.replace(/_/g, ' ')}${f.target ? ` (${f.target})` : ''}`, spans: [[f.start_hours, f.end_hours ?? meta.summary.duration_hours]], color: '#ff70a6' })
    }
    return rows.reverse().map((r) => ({
      type: 'bar', orientation: 'h', name: r.name, y: r.spans.map(() => r.name), x: r.spans.map(([a, b]) => Math.max(b - a, 0.004)),
      base: r.spans.map(([a]) => a), marker: { color: r.color }, hovertemplate: '%{base:.2f} h, %{x:.2f} h long<extra>' + r.name + '</extra>',
      showlegend: false,
    }))
  }, [meta, series])
  const height = 60 + data.length * 26
  return (
    <div className="card">
      <h3>Mission timeline <span className="muted small">click a bar to jump there</span></h3>
      <Plot data={data as any} height={height} onClick={(ev) => { const p: any = ev.points[0]; if (p) onJump((p.base ?? p.x) * 3600) }}
        layout={{ barmode: 'overlay', bargap: 0.25, xaxis: { title: { text: 'hours from start' } }, margin: { l: 190, r: 20, t: 10, b: 40 }, shapes: cursorShape(cursor) }} />
    </div>
  )
}

const cursorShape = (cursor: number | null): any[] =>
  cursor === null ? [] : [{ type: 'line', x0: cursor, x1: cursor, yref: 'paper', y0: 0, y1: 1, line: { color: '#fff', width: 1, dash: 'dot' } }]

function Charts({ series, meta, onJump, cursor }: { series: SeriesPayload; meta: RunMeta; onJump: (s: number) => void; cursor: number | null }) {
  const line = (key: string, name: string, color: string, extra: any = {}) =>
    series[key] ? { x: series[key].t_h, y: series[key].y, name, type: 'scatter', mode: 'lines', line: { color, width: 1.6 }, ...extra } : null
  const eclipseShapes = meta.eclipses.map((e) => ({ type: 'rect', xref: 'x', yref: 'paper', x0: e.start_s / 3600, x1: e.end_s / 3600, y0: 0, y1: 1, fillcolor: 'rgba(58,123,255,0.09)', line: { width: 0 }, layer: 'below' }))
  const shapes = [...eclipseShapes, ...cursorShape(cursor)]
  const click = (ev: any) => { const p = ev.points?.[0]; if (p) onJump(Number(p.x) * 3600) }
  const L = (title: string, extra: any = {}) => ({ shapes, yaxis: { title: { text: title } }, xaxis: { title: { text: 'hours' } }, legend: { orientation: 'h', y: 1.12 }, ...extra })
  const panelKeys = Object.keys(series).filter((k) => k.startsWith('panel:'))
  const loadKeys = Object.keys(series).filter((k) => k.startsWith('load:'))
  const elevKeys = Object.keys(series).filter((k) => k.startsWith('elevation:'))
  const alarm = meta.summary.soc_alarm_threshold
  const clean = (arr: any[]) => arr.filter(Boolean)
  const hasData = !!series.storage_MB

  return (
    <div className="charts">
      <div className="card"><h3>Battery state of charge</h3>
        <Plot onClick={click} data={clean([line('soc', 'state of charge', COLORS[2], { fill: 'tozeroy', fillcolor: 'rgba(144,190,109,0.12)' }),
          series.soc && { x: [series.soc.t_h[0], series.soc.t_h[series.soc.t_h.length - 1]], y: [alarm, alarm], name: 'alarm', mode: 'lines', line: { color: COLORS[4], dash: 'dash', width: 1 } }])}
          layout={L('fraction', { yaxis: { title: { text: 'fraction' }, range: [0, 1.02] } })} /></div>
      <div className="card"><h3>Power</h3>
        <Plot onClick={click} data={clean([line('generated_W', 'generated', COLORS[1]), line('consumed_W', 'consumed', COLORS[4]), line('net_power_W', 'net', COLORS[0], { line: { color: COLORS[0], width: 1 } })])} layout={L('W')} /></div>
      {panelKeys.length > 1 && <div className="card"><h3>Power per panel</h3>
        <Plot onClick={click} data={clean(panelKeys.map((k, i) => line(k, k.slice(6, -2), COLORS[i % COLORS.length])))} layout={L('W')} /></div>}
      {loadKeys.length > 0 && <div className="card"><h3>Power per load</h3>
        <Plot onClick={click} data={clean(loadKeys.map((k, i) => line(k, k.slice(5, -2), COLORS[(i + 3) % COLORS.length], { type: 'scatter', stackgroup: 'loads', line: { width: 0.5 } })))} layout={L('W')} /></div>}
      {hasData && <div className="card"><h3>Onboard data</h3>
        <Plot onClick={click} data={clean([line('storage_MB', 'stored', COLORS[5], { fill: 'tozeroy', fillcolor: 'rgba(179,136,255,0.12)' }),
          line('data_generated_MB', 'generated (cumulative)', COLORS[1]), line('data_downlinked_MB', 'downlinked (cumulative)', COLORS[2]),
          line('data_lost_MB', 'lost (cumulative)', COLORS[4])])} layout={L('MB')} /></div>}
      {series.link_margin_dB && series.link_margin_dB.y.length > 0 && <div className="card"><h3>Link margin during contacts</h3>
        <Plot onClick={click} data={clean([line('link_margin_dB', 'margin', COLORS[0], { mode: 'markers', marker: { size: 4, color: COLORS[0] } })])}
          layout={L('dB', { shapes: [...shapes, { type: 'line', xref: 'paper', x0: 0, x1: 1, y0: meta.scenario.spacecraft.comms.link?.required_margin_dB ?? 0, y1: meta.scenario.spacecraft.comms.link?.required_margin_dB ?? 0, line: { color: '#8396ad', dash: 'dash', width: 1 } }] })} /></div>}
      {series.link_rate_kbps && meta.scenario.spacecraft.comms.link && <div className="card"><h3>Data rate the link supports</h3>
        <Plot onClick={click} data={clean([line('link_rate_kbps', 'net rate', COLORS[5])])} layout={L('kbit/s')} /></div>}
      {elevKeys.length > 0 && <div className="card"><h3>Elevation seen from stations & targets</h3>
        <Plot onClick={click} data={clean(elevKeys.map((k, i) => line(k, k.slice(10, -4), COLORS[i % COLORS.length])))} layout={L('deg', { yaxis: { title: { text: 'deg' }, range: [0, 90] } })} /></div>}
      <div className="card"><h3>Pointing geometry</h3>
        <Plot onClick={click} data={clean([line('pointing_axis_sun_angle_deg', 'axis–Sun angle', COLORS[1]), line('pointing_axis_nadir_angle_deg', 'axis–nadir angle', COLORS[0]),
          line('pointing_error_deg', 'tracking error', COLORS[4]), line('antenna_off_axis_deg', 'antenna–station angle', COLORS[2]), line('body_rate_deg_s', 'body rate (deg/s)', COLORS[5])])} layout={L('deg')} /></div>
      <div className="card"><h3>Orbit</h3>
        <Plot onClick={click} data={clean([line('altitude_km', 'altitude (km)', COLORS[0]), line('beta_angle_deg', 'β angle (deg)', COLORS[1], { yaxis: 'y2' })])}
          layout={L('km', { yaxis2: { overlaying: 'y', side: 'right', title: { text: 'deg' }, gridcolor: 'rgba(0,0,0,0)' } })} /></div>
      {series.wheel_momentum_fraction && <div className="card"><h3>Highest reaction-wheel momentum</h3><Plot onClick={click} data={clean([line('wheel_momentum_fraction', 'share of limit', COLORS[6])])} layout={L('fraction of limit', { yaxis: { title: { text: 'fraction of limit' }, range: [0, 1.05] } })} /></div>}
      {series.wheels_W && <div className="card"><h3>Reaction-wheel power</h3><Plot onClick={click} data={clean([line('wheels_W', 'wheels', COLORS[6])])} layout={L('W')} /></div>}
    </div>
  )
}
