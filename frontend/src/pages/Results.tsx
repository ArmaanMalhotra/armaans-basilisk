import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppCtx } from '../App'
import { go } from '../App'
import { api, getMode } from '../api'
import CesiumView, { type CesiumHandle } from '../components/CesiumView'
import Plot, { COLORS } from '../components/Plot'
import type { RunMeta, SeriesPayload, VizPayload } from '../types'
import { deepClone, downloadText, fmt, pct, utcShort } from '../util'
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
            simulated in {fmt(meta.provenance?.wall_time_s, 2)} s with Basilisk {meta.provenance?.basilisk_version}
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
          sub={`${fmt(s.orbit_avg_generated_W, 1)} W in · ${fmt(s.orbit_avg_consumed_W, 1)} W out`} />
        <Stat label="Final charge" value={pct(s.final_soc)} sub={`full ${pct(s.battery_full_fraction, 0)} of the time`} />
        <Stat label="Eclipse" value={pct(s.eclipse_fraction)} sub={`${s.eclipses} eclipses · longest ${fmt(s.max_eclipse_minutes, 1)} min`} />
        <Stat label="Ground contact" value={fmt(s.usable_contact_minutes ?? s.contact_minutes_total, 1)} unit="min"
          sub={`${s.passes_total} passes${s.passes_unavailable ? ` (${s.passes_unavailable} lost to outages)` : ''} · longest gap ${fmt(s.longest_gap_hours, 1)} h`} />
        {hasData && <Stat label="Data downlinked" value={fmt(s.data_downlinked_MB, 1)} unit="MB" tone={s.data_lost_MB > 0 ? 'bad' : s.data_backlog_growing ? 'warn' : 'good'}
          sub={`of ${fmt(s.data_generated_MB, 1)} MB made · ${fmt(s.data_lost_MB, 1)} MB lost · backlog ${fmt(s.final_storage_MB, 1)} MB`} />}
        {s.target_accesses !== undefined && <Stat label="Target accesses" value={s.target_accesses} sub={`${fmt(s.target_access_minutes, 1)} min over targets`} />}
        {s.load_shed_minutes !== undefined && s.load_shed_minutes > 0 && <Stat label="Load shedding" value={fmt(s.load_shed_minutes, 0)} unit="min" tone="warn" sub="loads switched off on low battery" />}
        <Stat label="Altitude" value={`${fmt(s.altitude_km_min, 0)}–${fmt(s.altitude_km_max, 0)}`} unit="km"
          sub={`change ${fmt(s.altitude_change_km * 1000, 0)} m · β ${fmt(s.beta_angle_deg_start, 0)}°→${fmt(s.beta_angle_deg_end, 0)}°`} />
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
              <tr><td>Basilisk modules</td><td>{(meta.meta?.basilisk_modules ?? []).join(', ')}</td></tr>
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
  else items.push({ tone: 'good', text: `Power-positive: the battery never drops below ${pct(s.min_soc)} (alarm ${pct(s.soc_alarm_threshold, 0)}).` })
  if (s.final_soc < s.min_soc + 0.02 && s.final_soc < 0.98 && s.orbit_avg_margin_W < 0) items.push({ tone: 'warn', text: 'Charge is still falling at the end of the run — the energy balance is negative over an orbit; a longer run would go lower.' })
  if (s.data_generated_MB !== undefined) {
    if (s.data_lost_MB > 0) items.push({ tone: 'bad', text: `${fmt(s.data_lost_MB, 1)} MB of data lost to full storage. Increase downlink rate/contacts or storage.` })
    else if (s.data_backlog_growing) items.push({ tone: 'warn', text: `Data backlog is growing (${fmt(s.data_generated_MB_per_day, 0)} MB/day produced vs about ${fmt(s.downlink_capacity_MB_per_day, 0)} MB/day of downlink capacity).` })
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
  return (
    <div className="table-scroll">
      <table className="data">
        <thead><tr><th>{target ? 'Target' : 'Station'}</th><th>Start (UTC)</th><th>Duration</th><th>Max el.</th>{!target && <th>AOS az.</th>}<th>Min range</th></tr></thead>
        <tbody>
          {passes.map((p, i) => (
            <tr key={i} className={`clickable ${p.unavailable ? 'struck' : ''}`} onClick={() => onJump(p.aos_s)} title="Click to jump the 3D view and plots to this pass">
              <td>{p.station}{p.unavailable ? ' (outage)' : ''}</td><td>{utcShort(p.aos_utc)}</td>
              <td>{fmt(p.duration_s / 60, 1)} min{p.truncated ? ' *' : ''}</td><td>{fmt(p.max_elevation_deg, 1)}°</td>
              {!target && <td>{fmt(p.aos_azimuth_deg, 0)}°</td>}<td>{fmt(p.min_range_km, 0)} km</td>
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
      rows.push({ name: `◎ ${t.name}`, spans: meta.passes.filter((p) => p.kind === 'target' && p.station === t.name).map((p) => [p.aos_s / 3600, p.los_s / 3600]), color: '#f8961e' })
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
    series[key] ? { x: series[key].t_h, y: series[key].y, name, type: 'scattergl', mode: 'lines', line: { color, width: 1.6 }, ...extra } : null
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
      {elevKeys.length > 0 && <div className="card"><h3>Elevation seen from stations & targets</h3>
        <Plot onClick={click} data={clean(elevKeys.map((k, i) => line(k, k.slice(10, -4), COLORS[i % COLORS.length])))} layout={L('deg', { yaxis: { title: { text: 'deg' }, range: [0, 90] } })} /></div>}
      <div className="card"><h3>Pointing geometry</h3>
        <Plot onClick={click} data={clean([line('pointing_axis_sun_angle_deg', 'axis–Sun angle', COLORS[1]), line('pointing_axis_nadir_angle_deg', 'axis–nadir angle', COLORS[0]),
          line('pointing_error_deg', 'tracking error', COLORS[4]), line('body_rate_deg_s', 'body rate (deg/s)', COLORS[5])])} layout={L('deg')} /></div>
      <div className="card"><h3>Orbit</h3>
        <Plot onClick={click} data={clean([line('altitude_km', 'altitude (km)', COLORS[0]), line('beta_angle_deg', 'β angle (deg)', COLORS[1], { yaxis: 'y2' })])}
          layout={L('km', { yaxis2: { overlaying: 'y', side: 'right', title: { text: 'deg' }, gridcolor: 'rgba(0,0,0,0)' } })} /></div>
      {series.wheels_W && <div className="card"><h3>Reaction-wheel power</h3><Plot onClick={click} data={clean([line('wheels_W', 'wheels', COLORS[6])])} layout={L('W')} /></div>}
    </div>
  )
}
