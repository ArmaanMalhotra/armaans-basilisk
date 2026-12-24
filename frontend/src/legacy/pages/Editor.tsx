import { useEffect, useRef, useState } from 'react'
import type { AppCtx } from '../App'
import { isBrowser, api, ApiError } from '../api'
import type {
  Attitude, PointingRule, Dispersion, DispersionParam, Failure, FailureType, GroundStation, Load, LoadWhen, Orbit, Scenario,
  ImportNote, ImportResult, RfLink, PowerLosses, SeparationState, SolarPanel, Target, TrustLabel, Vec3,
} from '../types'
import {
  DEFAULT_LINK, DISPERSION_INFO, DISPERSION_PARAMS, DVB_S2, FORM_FACTORS, PANEL_PRESETS, STATION_PRESETS, deepClone, downloadText, encodeShare, pct, tumblingArea,
} from '../util'
import { AxisPicker, Check, ErrorBox, Field, Num, Section, Select, Text, TrustBadges } from '../ui'

const WHEN: { value: LoadWhen; label: string }[] = [
  { value: 'always', label: 'always on' },
  { value: 'sunlight', label: 'in sunlight' },
  { value: 'eclipse', label: 'in eclipse' },
  { value: 'ground_pass', label: 'during ground passes' },
  { value: 'target_access', label: 'over imaging targets' },
  { value: 'never', label: 'off (disabled)' },
]

const IMPORT_GROUPS: [ImportNote['kind'], string][] = [
  ['assumed', 'Check these: assumed by the import'],
  ['changed', 'Works differently here'],
  ['copied', 'Copied'],
]
// Wertz & Larson, SMAD 3rd ed. section 11.4, direct energy transfer: 0.85 by day, 0.65 through the battery
const TEXTBOOK_LOSSES: PowerLosses = { array_to_bus: 0.85, battery_charge: 0.875, battery_discharge: 0.875 }
const LOSSES: [keyof PowerLosses, string, string][] = [
  ['array_to_bus', 'Efficiency, panels to loads (0–1)', 'Array regulator, distribution and converters. 1 = no loss'],
  ['battery_charge', 'Efficiency, charging (0–1)', 'Charge regulator and energy lost in the battery. 1 = no loss'],
  ['battery_discharge', 'Efficiency, discharging (0–1)', 'Battery and discharge regulator. 1 = no loss'],
]
const FAILURES: { value: FailureType; label: string; pool: 'panel' | 'load' | 'station' | null; frac?: boolean }[] = [
  { value: 'panel_failure', label: 'Solar panel fails (no power)', pool: 'panel' },
  { value: 'panel_degradation', label: 'Solar panel degraded', pool: 'panel', frac: true },
  { value: 'battery_capacity_loss', label: 'Battery capacity loss', pool: null, frac: true },
  { value: 'load_stuck_on', label: 'Load stuck ON', pool: 'load' },
  { value: 'load_failure', label: 'Load fails (OFF)', pool: 'load' },
  { value: 'station_outage', label: 'Ground station outage', pool: 'station' },
  { value: 'transmitter_failure', label: 'Transmitter failure', pool: null },
]

const TARGET_PRESETS: Target[] = [
  { name: 'Chicago', lat_deg: 41.88, lon_deg: -87.63, alt_m: 180, min_elevation_deg: 45 },
  { name: 'Los Angeles', lat_deg: 34.05, lon_deg: -118.24, alt_m: 90, min_elevation_deg: 45 },
  { name: 'Amazon basin', lat_deg: -3.47, lon_deg: -62.37, alt_m: 50, min_elevation_deg: 45 },
  { name: 'Sahel', lat_deg: 14.5, lon_deg: 0.0, alt_m: 300, min_elevation_deg: 45 },
  { name: 'Ukraine wheat belt', lat_deg: 48.5, lon_deg: 34.0, alt_m: 150, min_elevation_deg: 45 },
  { name: 'Great Barrier Reef', lat_deg: -18.29, lon_deg: 147.7, alt_m: 0, min_elevation_deg: 45 },
  { name: 'Greenland ice sheet', lat_deg: 72.0, lon_deg: -40.0, alt_m: 2500, min_elevation_deg: 30 },
  { name: 'Port of Singapore', lat_deg: 1.26, lon_deg: 103.84, alt_m: 0, min_elevation_deg: 45 },
]

const ORBIT_DEFAULTS: Record<Orbit['type'], Orbit> = {
  keplerian: { type: 'keplerian', altitude_km: 500, semi_major_axis_km: null, eccentricity: 0, inclination_deg: 51.6, raan_deg: 0, arg_perigee_deg: 0, true_anomaly_deg: 0 },
  sun_synchronous: { type: 'sun_synchronous', altitude_km: 525, ltan_hours: 10.5, true_anomaly_deg: 0 },
  tle: {
    type: 'tle', name: 'ISS (ZARYA)',
    line1: '1 25544U 98067A   24001.50000000  .00016717  00000-0  10270-3 0  9002',
    line2: '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49815325432145',
  },
  state_vector: {
    type: 'state_vector', frame: 'ECEF', epoch_utc: '2027-03-21T00:00:00Z',
    position_m: [6903136.6, 0, 0], velocity_m_s: [0, -1510, 7530],
  },
}

export default function Editor({ ctx, busy }: { ctx: AppCtx; busy: boolean }) {
  const s = ctx.scenario!
  const set = (fn: (d: Scenario) => void) => { const d = deepClone(s); fn(d); ctx.setScenario(d) }
  const [check, setCheck] = useState<{ ok: boolean; orbit?: any; trust?: TrustLabel[]; errors?: { loc: string; msg: string }[] } | null>(null)
  const [tab, setTab] = useState<'form' | 'yaml'>('form')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [imported, setImported] = useState<ImportResult | null>(null)
  const seq = useRef(0)

  // live validation against the engine (debounced)
  useEffect(() => {
    if (ctx.mode !== 'live') { setCheck(null); return }
    const my = ++seq.current
    const t = setTimeout(async () => {
      try {
        const r = await api.validate(s)
        if (my === seq.current && r) setCheck({ ok: true, orbit: r.orbit, trust: r.trust })
      } catch (e) {
        if (my === seq.current) setCheck({ ok: false, errors: e instanceof ApiError && e.details.length ? e.details : [{ loc: '', msg: String((e as Error).message) }] })
      }
    }, 450)
    return () => clearTimeout(t)
  }, [s, ctx.mode])

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 3500) }
  const stations = s.ground_stations.map((g) => g.name)
  const att = s.spacecraft.attitude
  const area = tumblingArea(s.spacecraft)
  const losses = s.spacecraft.power_losses ?? { array_to_bus: 1, battery_charge: 1, battery_discharge: 1 }
  const sc = s.spacecraft
  const errFor = (prefix: string) => check?.errors?.filter((e) => e.loc.startsWith(prefix)) ?? []
  const canRun = ctx.mode === 'live' && !busy && (check?.ok ?? false)

  const share = async () => {
    const code = await encodeShare(s)
    const url = `${location.origin}${location.pathname}#/build?s=${code}`
    try { await navigator.clipboard.writeText(url); flash('Share link copied to clipboard') } catch { prompt('Copy this link', url) }
  }
  const openFile = () => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = '.yaml,.yml,.json'
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return
      try {
        const text = await f.text()
        const r = await api.importFile(text)
        ctx.setScenario(r.scenario)
        setErr(null)
        setImported(r.notes.length ? r : null)
        flash(`Loaded ${f.name}`)
      } catch (e) { setErr(String((e as Error).message)) }
    }
    inp.click()
  }
  const saveFile = async () => {
    const y = await api.yaml(s)
    downloadText(`${s.name.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 50) || 'scenario'}.yaml`, y, 'text/yaml')
  }

  return (
    <div className="editor">
      <div className="editor-main">
        <div className="editor-head">
          <input className="title-input" value={s.name} onChange={(e) => set((d) => { d.name = e.target.value })} />
          <div className="tabs">
            <button className={tab === 'form' ? 'active' : ''} onClick={() => setTab('form')}>Form</button>
            <button className={tab === 'yaml' ? 'active' : ''} onClick={() => setTab('yaml')}>YAML</button>
          </div>
        </div>
        <textarea className="desc" rows={2} value={s.description} placeholder="What is this scenario for?"
          onChange={(e) => set((d) => { d.description = e.target.value })} />

        {imported && (
          <div className="card import-notes">
            <h3>Imported from {imported.source}</h3>
            {IMPORT_GROUPS.map(([kind, title]) => {
              const list = imported.notes.filter((n) => n.kind === kind)
              return list.length ? <div key={kind}><b>{title}</b><ul>{list.map((n) => <li key={n.text}>{n.text}</li>)}</ul></div> : null
            })}
            <button className="small" onClick={() => setImported(null)}>Close these notes</button>
          </div>
        )}

        {tab === 'yaml' ? <YamlTab s={s} onChange={ctx.setScenario} /> : (
          <>
            <Section title="Mission timing" help="when and how long to simulate">
              <div className="grid">
                <Field label="Start (UTC)" hint="Epoch of the simulation (ignored for TLE orbits, which start at the TLE epoch)">
                  <input type="datetime-local" step={1} value={s.simulation.start_utc.replace('Z', '').slice(0, 19)}
                    onChange={(e) => set((d) => { d.simulation.start_utc = e.target.value + 'Z' })} />
                </Field>
                <Field label="Duration (hours)"><Num value={s.simulation.duration_hours} min={0.1} max={720} onChange={(v) => set((d) => { d.simulation.duration_hours = v ?? 24 })} /></Field>
                <Field label="Integration step (s)" hint="Smaller = more accurate and slower. 10 s is fine for power/passes; reaction-wheel control needs ≤ 1 s.">
                  <Num value={s.simulation.step_s} min={0.01} max={600} onChange={(v) => set((d) => { d.simulation.step_s = v ?? 10 })} />
                </Field>
                <Field label="Output every (s)" hint="Sampling of saved results. Blank = automatic.">
                  <Num value={s.simulation.output_step_s} nullable placeholder="auto" onChange={(v) => set((d) => { d.simulation.output_step_s = v })} />
                </Field>
              </div>
              <Errors list={errFor('simulation')} />
            </Section>

            <OrbitSection s={s} set={set} ctx={ctx} errs={errFor('orbit')} info={check?.orbit} />

            <Section title="Environment" defaultOpen={false} help="gravity, third bodies, drag">
              <div className="grid">
                <Field label="Earth gravity">
                  <Select value={s.environment.gravity} onChange={(v) => set((d) => { d.environment.gravity = v })}
                    options={[{ value: 'point_mass', label: 'point mass (two-body)' }, { value: 'j2', label: 'J2 (oblateness)' }, { value: 'spherical_harmonics', label: 'spherical harmonics (GGM03S)' }]} />
                </Field>
                {s.environment.gravity === 'spherical_harmonics' && (
                  <Field label="Degree"><Num value={s.environment.gravity_degree} min={2} max={60} onChange={(v) => set((d) => { d.environment.gravity_degree = Math.round(v ?? 8) })} /></Field>
                )}
                <Check label="Sun gravity" checked={s.environment.sun_gravity} onChange={(v) => set((d) => { d.environment.sun_gravity = v })} />
                <Check label="Moon gravity" checked={s.environment.moon_gravity} onChange={(v) => set((d) => { d.environment.moon_gravity = v })} />
                <Check label="Atmospheric drag" checked={s.environment.drag} onChange={(v) => set((d) => { d.environment.drag = v })} />
                {s.environment.drag && (
                  <>
                    <Field label="Drag coefficient"><Num value={s.environment.drag_coefficient} onChange={(v) => set((d) => { d.environment.drag_coefficient = v ?? 2.2 })} /></Field>
                    <Field label="Drag area (m²)"><Num value={s.environment.drag_area_m2} onChange={(v) => set((d) => { d.environment.drag_area_m2 = v ?? 0.03 })} /></Field>
                    {area && Math.abs(area / s.environment.drag_area_m2 - 1) > 0.05 && <p className="small wide">
                      <button className="small" onClick={() => set((d) => { d.environment.drag_area_m2 = area })}>Use {area} m²</button> <span className="muted">average of a tumbling {sc.form_factor} with these panels</span></p>}
                    <p className="muted small wide">Density is the NRLMSIS 2.1 average for the solar activity expected on the start date.</p>
                  </>
                )}
              </div>
            </Section>

            <Section title="Spacecraft" help="size, mass, inertia">
              <div className="grid">
                <Field label="Name"><Text value={sc.name} onChange={(v) => set((d) => { d.spacecraft.name = v })} /></Field>
                <Field label="Form factor" hint="Choosing a CubeSat size fills typical mass, inertia and drag area">
                  <Select value={sc.form_factor} onChange={(v) => set((d) => {
                    d.spacecraft.form_factor = v
                    const ff = FORM_FACTORS[v]
                    if (ff) {
                      d.spacecraft.mass_kg = ff.mass
                      d.spacecraft.inertia_kg_m2 = [[ff.inertia[0], 0, 0], [0, ff.inertia[1], 0], [0, 0, ff.inertia[2]]]
                      d.environment.drag_area_m2 = tumblingArea(d.spacecraft) ?? d.environment.drag_area_m2
                    }
                  })} options={['1U', '3U', '6U', '12U', 'custom'] as const} />
                </Field>
                <Field label="Mass (kg)"><Num value={sc.mass_kg} onChange={(v) => set((d) => { d.spacecraft.mass_kg = v ?? 1 })} /></Field>
                {[0, 1, 2].map((i) => (
                  <Field key={i} label={`I${'xyz'[i]}${'xyz'[i]} (kg·m²)`}>
                    <Num value={sc.inertia_kg_m2[i][i]} onChange={(v) => set((d) => { d.spacecraft.inertia_kg_m2[i][i] = v ?? 0.01 })} />
                  </Field>
                ))}
              </div>
              <Errors list={errFor('spacecraft.mass').concat(errFor('spacecraft.inertia'))} />
            </Section>

            <AttitudeSection sc={s} att={att} stations={stations} set={set} errs={errFor('spacecraft.attitude')} />

            <Section title={`Solar panels (${sc.solar_panels.length})`} help="area × efficiency × cos(sun angle)"
              right={<select value="" onChange={(e) => {
                const p = PANEL_PRESETS[Number(e.target.value)]
                if (p) set((d) => { d.spacecraft.solar_panels = deepClone(p.panels) })
              }}><option value="">preset…</option>{PANEL_PRESETS.map((p, i) => <option key={i} value={i}>{p.label}</option>)}</select>}>
              <table className="edit-table">
                <thead><tr><th>Name</th><th>Faces (body axis)</th><th>Area m²</th><th>Efficiency</th><th>Peak W</th><th /></tr></thead>
                <tbody>
                  {sc.solar_panels.map((p, i) => (
                    <tr key={i}>
                      <td><Text value={p.name} onChange={(v) => set((d) => { d.spacecraft.solar_panels[i].name = v })} /></td>
                      <td><AxisPicker value={p.normal_body} onChange={(v) => set((d) => { d.spacecraft.solar_panels[i].normal_body = v })} /></td>
                      <td><Num width={80} value={p.area_m2} onChange={(v) => set((d) => { d.spacecraft.solar_panels[i].area_m2 = v ?? 0 })} /></td>
                      <td><Num width={70} value={p.efficiency} onChange={(v) => set((d) => { d.spacecraft.solar_panels[i].efficiency = v ?? 0.28 })} /></td>
                      <td className="muted">{(1361 * p.area_m2 * p.efficiency).toFixed(1)}</td>
                      <td><button className="icon" title="remove" onClick={() => set((d) => { d.spacecraft.solar_panels.splice(i, 1) })}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="small" onClick={() => set((d) => { d.spacecraft.solar_panels.push({ name: `panel_${d.spacecraft.solar_panels.length + 1}`, normal_body: [0, 0, 1], area_m2: 0.03, efficiency: 0.28 } as SolarPanel) })}>+ Add panel</button>
              <Errors list={errFor('spacecraft.solar_panels')} />
            </Section>

            <Section title={`Loads & payloads (${sc.loads.length})`} help="power draw, when it runs, data produced">
              <table className="edit-table">
                <thead><tr><th>Name</th><th>Power W</th><th>Runs</th><th title="Shed (switch off) below this state of charge; 0 = never">Shed below SOC</th><th title="Data produced while on (kbit/s)">Data kbit/s</th><th /></tr></thead>
                <tbody>
                  {sc.loads.map((l, i) => (
                    <tr key={i}>
                      <td><Text value={l.name} onChange={(v) => set((d) => { d.spacecraft.loads[i].name = v })} /></td>
                      <td><Num width={70} value={l.power_W} onChange={(v) => set((d) => { d.spacecraft.loads[i].power_W = v ?? 0 })} /></td>
                      <td><Select value={l.when} onChange={(v) => set((d) => { d.spacecraft.loads[i].when = v })} options={WHEN} /></td>
                      <td><Num width={64} value={l.min_soc} min={0} max={1} step={0.05} onChange={(v) => set((d) => { d.spacecraft.loads[i].min_soc = v ?? 0 })} /></td>
                      <td><Num width={84} value={l.data_rate_kbps} min={0} onChange={(v) => set((d) => { d.spacecraft.loads[i].data_rate_kbps = v ?? 0 })} /></td>
                      <td><button className="icon" onClick={() => set((d) => { d.spacecraft.loads.splice(i, 1) })}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="small" onClick={() => set((d) => { d.spacecraft.loads.push({ name: `load_${d.spacecraft.loads.length + 1}`, power_W: 1, when: 'always', min_soc: 0, data_rate_kbps: 0 } as Load) })}>+ Add load</button>
              <span className="muted small"> Always-on total: {sc.loads.filter((l) => l.when === 'always').reduce((a, l) => a + l.power_W, 0).toFixed(2)} W</span>
              <Errors list={errFor('spacecraft.loads')} />
            </Section>

            <Section title="Battery & power losses">
              <div className="grid">
                <Field label="Capacity (Wh)"><Num value={sc.battery.capacity_Wh} onChange={(v) => set((d) => { d.spacecraft.battery.capacity_Wh = v ?? 20 })} /></Field>
                <Field label="Initial charge (0–1)"><Num value={sc.battery.initial_soc} step={0.05} min={0} max={1} onChange={(v) => set((d) => { d.spacecraft.battery.initial_soc = v ?? 0.9 })} /></Field>
                <Field label="Alarm below (0–1)" hint="Runs where the charge drops below this count as failures in Monte Carlo"><Num value={sc.battery.min_soc_alarm} step={0.05} min={0} max={1} onChange={(v) => set((d) => { d.spacecraft.battery.min_soc_alarm = v ?? 0.3 })} /></Field>
              </div>
              <div className="grid">
                {LOSSES.map(([k, label, hint]) => (
                  <Field key={k} label={label} hint={hint}><Num value={losses[k]} step={0.01} min={0.11} max={1} onChange={(v) => set((d) => { d.spacecraft.power_losses = { ...losses, [k]: v ?? 1 } })} /></Field>
                ))}
              </div>
              <p className="muted small">
                {losses.array_to_bus === 1 && losses.battery_charge === 1 && losses.battery_discharge === 1
                  ? 'No conversion losses are set, so power margins will be optimistic. '
                  : `By day ${pct(losses.array_to_bus, 0)} of the panel output reaches the loads; through the battery, ${pct(losses.array_to_bus * losses.battery_charge * losses.battery_discharge, 0)}. `}
                Take these from your power system’s datasheet.{' '}
                <button className="small" onClick={() => set((d) => { d.spacecraft.power_losses = { ...TEXTBOOK_LOSSES } })}>Use textbook values</button>
              </p>
              <Check label="Panel efficiencies already include ageing" checked={!!sc.panels_at_end_of_life} onChange={(v) => set((d) => { d.spacecraft.panels_at_end_of_life = v })} />
              <Errors list={errFor('spacecraft.power_losses')} />
            </Section>

            <Section title="Data storage & downlink" defaultOpen={sc.comms.enabled} help="onboard storage, radio, data budget"
              right={<Check label="model it" checked={sc.comms.enabled} onChange={(v) => set((d) => { d.spacecraft.comms.enabled = v })} />}>
              {!sc.comms.enabled ? <p className="muted small">Off. Turn on to track data produced by payloads, onboard storage, and downlink during ground passes.</p> : (
                <div className="grid">
                  <div className="field wide">
                    <span className="field-label">Data rate comes from</span>
                    <div className="seg" style={{ alignSelf: 'flex-start', marginBottom: 0 }}>
                      <button className={!sc.comms.link ? 'active' : ''} onClick={() => set((d) => { d.spacecraft.comms.link = null })}>a fixed rate</button>
                      <button className={sc.comms.link ? 'active' : ''} onClick={() => set((d) => {
                        const a = d.spacecraft.attitude
                        const axis = a.plan.find((r) => r.when === 'ground_pass')?.axis_body ?? (a.mode === 'nadir_pointing' ? a.pointing_axis_body : DEFAULT_LINK.antenna_axis_body)
                        d.spacecraft.comms.link ??= { ...deepClone(DEFAULT_LINK), antenna_axis_body: deepClone(axis) }
                      })}>an RF link budget</button>
                    </div>
                  </div>
                  {!sc.comms.link && <Field label="Downlink rate (kbit/s)" hint="Effective (net) rate during a pass"><Num value={sc.comms.downlink_rate_kbps} onChange={(v) => set((d) => { d.spacecraft.comms.downlink_rate_kbps = v ?? 9.6 })} /></Field>}
                  <Field label="Acquisition time (s)" hint="Lost at the start of each contact: lock, handshake"><Num value={sc.comms.acquisition_s} onChange={(v) => set((d) => { d.spacecraft.comms.acquisition_s = v ?? 0 })} /></Field>
                  <Field label="Transmitter power (W)"><Num value={sc.comms.transmitter_power_W} onChange={(v) => set((d) => { d.spacecraft.comms.transmitter_power_W = v ?? 0 })} /></Field>
                  <Field label="Storage (MB)"><Num value={sc.comms.storage_capacity_MB} onChange={(v) => set((d) => { d.spacecraft.comms.storage_capacity_MB = v ?? 1000 })} /></Field>
                  <Field label="Stored at start (MB)"><Num value={sc.comms.initial_storage_MB} onChange={(v) => set((d) => { d.spacecraft.comms.initial_storage_MB = v ?? 0 })} /></Field>
                  <Field label="Housekeeping (kbit/s)" hint="Telemetry produced all the time"><Num value={sc.comms.housekeeping_kbps} onChange={(v) => set((d) => { d.spacecraft.comms.housekeeping_kbps = v ?? 0 })} /></Field>
                  <Field label="No TX below SOC"><Num value={sc.comms.min_soc} step={0.05} min={0} max={1} onChange={(v) => set((d) => { d.spacecraft.comms.min_soc = v ?? 0 })} /></Field>
                  <Field label="Downlink stations" wide>
                    <div className="chips">
                      {stations.map((n) => {
                        const on = !sc.comms.stations || sc.comms.stations.includes(n)
                        return <button key={n} className={`chip ${on ? 'on' : ''}`} onClick={() => set((d) => {
                          const cur = d.spacecraft.comms.stations ?? [...stations]
                          const next = on ? cur.filter((x) => x !== n) : [...cur, n]
                          d.spacecraft.comms.stations = next.length === stations.length ? null : next
                        })}>{n}</button>
                      })}
                    </div>
                  </Field>
                </div>
              )}
              {sc.comms.enabled && sc.comms.link && <LinkForm lk={sc.comms.link} change={(fn) => set((d) => fn(d.spacecraft.comms.link!))} />}
              <Errors list={errFor('spacecraft.comms')} />
            </Section>

            <PlacesSection title="Ground stations" items={s.ground_stations} presets={STATION_PRESETS} defMinEl={10} gt={sc.comms.enabled && sc.comms.link ? sc.comms.link.station_g_over_t_dBK : undefined}
              onChange={(items) => set((d) => { d.ground_stations = items as GroundStation[] })} errs={errFor('ground_stations')} />
            <PlacesSection title="Imaging targets" items={s.targets} presets={TARGET_PRESETS} defMinEl={45}
              help="loads set to 'over imaging targets' run here"
              onChange={(items) => set((d) => { d.targets = items as Target[] })} errs={errFor('targets')} />

            <FailuresSection s={s} set={set} errs={errFor('failures')} />
            <McSection s={s} set={set} errs={errFor('monte_carlo')} />
            <SweepSection s={s} set={set} errs={errFor('sweep')} />
          </>
        )}
      </div>

      <aside className="editor-side">
        <div className="card actions">
          <button className="primary big" disabled={!canRun} onClick={() => ctx.runJob('run', s)}>▶ Run simulation</button>
          {isBrowser() && !check && <p className="muted small">Loading the simulator into this page. The first visit takes a little longer.</p>}
          <div className="row">
            <button disabled={!canRun || !s.monte_carlo.dispersions.length} onClick={() => ctx.runJob('montecarlo', s)}
              title={s.monte_carlo.dispersions.length ? '' : 'Add dispersions in the Monte Carlo section'}>🎲 Monte Carlo ({s.monte_carlo.runs})</button>
            <button disabled={!canRun || !s.sweep.axes.length} onClick={() => ctx.runJob('sweep', s)}
              title={s.sweep.axes.length ? '' : 'Add sweep axes in the Parameter sweep section'}>
              ▦ Sweep ({s.sweep.axes.reduce((a, x) => a * x.values.length, s.sweep.axes.length ? 1 : 0)})</button>
          </div>
          {ctx.mode === 'demo' && <p className="muted small">Online demo: editing works, running needs the engine (top right). Precomputed example results are in the Library.</p>}
          <div className="row wrap">
            <button className="small" onClick={async () => { try { await api.saveScenario(s); flash('Saved to library') } catch (e) { setErr(String((e as Error).message)) } }}>Save</button>
            <button className="small" onClick={saveFile}>Download YAML</button>
            <button className="small" title="Start from an empty design" onClick={async () => { if (!window.confirm(`Start a new design? Save "${s.name}" first if you want to keep it.`)) return; try { ctx.setScenario(await api.defaults()) } catch (e) { setErr(String((e as Error).message)) } }}>New</button>
            <button className="small" onClick={openFile} title="A scenario (YAML or JSON) or a Satsheet project (.satsheet.json)">Open file…</button>
            <button className="small" onClick={share}>Share link</button>
          </div>
          {msg && <div className="flash">{msg}</div>}
          <ErrorBox error={err} onClose={() => setErr(null)} />
        </div>

        {check && (
          <div className={`card check ${check.ok ? 'ok' : 'bad'}`}>
            {check.ok ? (
              <>
                <h4>✓ Scenario is valid</h4>
                {check.orbit && (
                  <table className="kv small">
                    <tbody>
                      <tr><td>Period</td><td>{check.orbit.period_min?.toFixed(1)} min</td></tr>
                      <tr><td>Perigee / apogee</td><td>{check.orbit.perigee_km?.toFixed(0)} / {check.orbit.apogee_km?.toFixed(0)} km</td></tr>
                      <tr><td>Inclination</td><td>{check.orbit.i_deg?.toFixed(2)}°</td></tr>
                      <tr><td>RAAN</td><td>{check.orbit.raan_deg?.toFixed(2)}°</td></tr>
                      <tr><td colSpan={2} className="muted">{check.orbit.source}</td></tr>
                    </tbody>
                  </table>
                )}
              </>
            ) : (
              <>
                <h4>✕ Fix before running</h4>
                <ul className="errs">{check.errors?.map((e, i) => <li key={i}><code>{e.loc || 'scenario'}</code> {e.msg}</li>)}</ul>
              </>
            )}
          </div>
        )}
        <BudgetCard s={s} />
        {check?.trust && (
          <div className="card">
            <h4>How much to trust each model</h4>
            <TrustBadges trust={check.trust} />
          </div>
        )}
      </aside>
    </div>
  )
}

function Errors({ list }: { list: { loc: string; msg: string }[] }) {
  if (!list.length) return null
  return <ul className="errs inline">{list.map((e, i) => <li key={i}><code>{e.loc}</code> {e.msg}</li>)}</ul>
}

/** Quick back-of-envelope budget so users see the effect of edits before running. */
function BudgetCard({ s }: { s: Scenario }) {
  const sc = s.spacecraft
  const peak = sc.solar_panels.reduce((a, p) => a + 1361 * p.area_m2 * p.efficiency, 0)
  const always = sc.loads.filter((l) => l.when === 'always').reduce((a, l) => a + l.power_W, 0)
  const dataDay = sc.loads.reduce((a, l) => a + (l.when === 'always' ? l.data_rate_kbps : 0), 0) * 86400 / 8000 +
    (sc.comms.enabled ? sc.comms.housekeeping_kbps * 86400 / 8000 : 0)
  return (
    <div className="card budget">
      <h4>Quick budget (before simulating)</h4>
      <table className="kv small">
        <tbody>
          <tr><td>Panel peak (all panels face the Sun)</td><td>{peak.toFixed(1)} W</td></tr>
          <tr><td>Always-on loads</td><td>{always.toFixed(1)} W</td></tr>
          <tr><td>Battery</td><td>{sc.battery.capacity_Wh} Wh = {(sc.battery.capacity_Wh / Math.max(always, 0.01)).toFixed(1)} h of always-on loads</td></tr>
          {sc.comms.enabled && <tr><td>Continuous data / day</td><td>{dataDay.toFixed(1)} MB</td></tr>}
        </tbody>
      </table>
      <p className="muted small">The simulation accounts for orientation, eclipses, passes, switching and failures.</p>
    </div>
  )
}

function OrbitSection({ s, set, ctx, errs, info }: { s: Scenario; set: (fn: (d: Scenario) => void) => void; ctx: AppCtx; errs: any[]; info: any }) {
  const o = s.orbit
  const [norad, setNorad] = useState('')
  const [tleMsg, setTleMsg] = useState('')
  return (
    <Section title="Orbit" help={info ? `${info.period_min?.toFixed(1)} min period` : undefined}>
      <div className="seg">
        {(['sun_synchronous', 'keplerian', 'tle', 'state_vector'] as const).map((t) => (
          <button key={t} className={o.type === t ? 'active' : ''} onClick={() => set((d) => {
            if (d.orbit.type === t) return
            d.orbit = deepClone(ORBIT_DEFAULTS[t])
            const fits = (p: string) => !p.startsWith('orbit.') || p.slice(6) in d.orbit  // e.g. LTAN exists only for sun-synchronous orbits
            d.monte_carlo.dispersions = d.monte_carlo.dispersions.filter((x) => fits(x.parameter))
            d.sweep.axes = d.sweep.axes.filter((x) => fits(x.parameter))
          })}>
            {t === 'sun_synchronous' ? 'Sun-synchronous' : t === 'keplerian' ? 'Keplerian elements' : t === 'tle' ? 'TLE (real satellite)' : 'State vector / separation state'}
          </button>
        ))}
      </div>
      {o.type === 'sun_synchronous' && (
        <div className="grid">
          <Field label="Altitude (km)"><Num value={o.altitude_km} onChange={(v) => set((d) => { (d.orbit as any).altitude_km = v ?? 500 })} /></Field>
          <Field label="LTAN (hours)" hint="Mean local time of the ascending node, e.g. 10.5 = 10:30 (dawn-dusk = 6 or 18)"><Num value={o.ltan_hours} step={0.25} onChange={(v) => set((d) => { (d.orbit as any).ltan_hours = v ?? 10.5 })} /></Field>
          <Field label="Start position (true anomaly °)"><Num value={o.true_anomaly_deg} onChange={(v) => set((d) => { (d.orbit as any).true_anomaly_deg = v ?? 0 })} /></Field>
          <p className="muted small wide">Inclination and RAAN are computed for you from the altitude, J2 and the start date.</p>
        </div>
      )}
      {o.type === 'keplerian' && (
        <div className="grid">
          <Field label="Altitude (km)" hint="Circular-orbit altitude; or set semi-major axis instead"><Num value={o.altitude_km} nullable onChange={(v) => set((d) => { (d.orbit as any).altitude_km = v; if (v !== null) (d.orbit as any).semi_major_axis_km = null })} /></Field>
          <Field label="Semi-major axis (km)"><Num value={o.semi_major_axis_km} nullable placeholder="from altitude" onChange={(v) => set((d) => { (d.orbit as any).semi_major_axis_km = v; if (v !== null) (d.orbit as any).altitude_km = null })} /></Field>
          <Field label="Eccentricity"><Num value={o.eccentricity} step={0.001} min={0} max={0.99} onChange={(v) => set((d) => { (d.orbit as any).eccentricity = v ?? 0 })} /></Field>
          <Field label="Inclination (°)"><Num value={o.inclination_deg} onChange={(v) => set((d) => { (d.orbit as any).inclination_deg = v ?? 0 })} /></Field>
          <Field label="RAAN (°)"><Num value={o.raan_deg} onChange={(v) => set((d) => { (d.orbit as any).raan_deg = v ?? 0 })} /></Field>
          <Field label="Arg. of perigee (°)"><Num value={o.arg_perigee_deg} onChange={(v) => set((d) => { (d.orbit as any).arg_perigee_deg = v ?? 0 })} /></Field>
          <Field label="True anomaly (°)"><Num value={o.true_anomaly_deg} onChange={(v) => set((d) => { (d.orbit as any).true_anomaly_deg = v ?? 0 })} /></Field>
        </div>
      )}
      {o.type === 'tle' && (
        <div>
          <div className="row">
            <input type="text" placeholder="NORAD ID, e.g. 25544" value={norad} onChange={(e) => setNorad(e.target.value)} style={{ width: 180 }} />
            <button className="small" disabled={ctx.mode !== 'live'} onClick={async () => {
              setTleMsg('Fetching from CelesTrak…')
              try {
                const t = await api.celestrak(Number(norad))
                set((d) => { d.orbit = { type: 'tle', name: t.name, line1: t.line1, line2: t.line2, note: `${t.source}, retrieved ${t.retrieved_utc}` } as any })
                setTleMsg(`Loaded ${t.name}`)
              } catch (e) { setTleMsg(String((e as Error).message)) }
            }}>Fetch latest TLE</button>
            <span className="muted small">{tleMsg}</span>
          </div>
          <Field label="Name" wide><Text value={o.name ?? ''} onChange={(v) => set((d) => { (d.orbit as any).name = v })} /></Field>
          <Field label="Line 1" wide><Text mono value={o.line1} onChange={(v) => set((d) => { (d.orbit as any).line1 = v })} /></Field>
          <Field label="Line 2" wide><Text mono value={o.line2} onChange={(v) => set((d) => { (d.orbit as any).line2 = v })} /></Field>
          <p className="muted small">The simulation starts at the TLE epoch. Mean elements are converted once to a state vector, then Basilisk propagates numerically.</p>
        </div>
      )}
      {o.type === 'state_vector' && <StateVectorForm o={o} set={set} ctx={ctx} />}
      <Errors list={errs} />
    </Section>
  )
}

/** Type a state in, or paste the launch provider's separation-state report and pick your payload. */
function StateVectorForm({ o, set, ctx }: { o: Extract<Orbit, { type: 'state_vector' }>; set: (fn: (d: Scenario) => void) => void; ctx: AppCtx }) {
  const [text, setText] = useState('')
  const [year, setYear] = useState<number | null>(null)
  const [found, setFound] = useState<SeparationState[]>([])
  const [msg, setMsg] = useState('')
  const S = (fn: (x: any) => void) => set((d) => fn(d.orbit))
  const use = (st: SeparationState) => {
    S((x) => { x.frame = 'ECEF'; x.epoch_utc = st.epoch_utc; x.position_m = st.position_m; x.velocity_m_s = st.velocity_m_s })
    setMsg(`Using ${st.name}. ${st.note}`)
  }
  return (
    <div>
      <div className="grid">
        <Field label="Time of the state (UTC)" hint="The simulation starts here">
          <input type="datetime-local" step={0.001} value={o.epoch_utc.replace(/(Z|\+00:00)$/, '').slice(0, 23)} onChange={(e) => { if (e.target.value) S((x) => { x.epoch_utc = e.target.value + 'Z' }) }} />
        </Field>
        <Field label="Frame">
          <Select value={o.frame} onChange={(v) => S((x) => { x.frame = v })} options={[{ value: 'ECEF', label: 'ECEF (WGS84, rotating)' }, { value: 'EME2000', label: 'EME2000 / J2000 (inertial)' }]} />
        </Field>
      </div>
      <div className="grid">
        {[0, 1, 2].map((i) => <Field key={i} label={`Position ${'XYZ'[i]} (m)`}><Num value={o.position_m[i]} onChange={(v) => S((x) => { x.position_m[i] = v ?? 0 })} /></Field>)}
        {[0, 1, 2].map((i) => <Field key={i} label={`Velocity ${'XYZ'[i]} (m/s)`}><Num value={o.velocity_m_s[i]} onChange={(v) => S((x) => { x.velocity_m_s[i] = v ?? 0 })} /></Field>)}
      </div>
      <details style={{ marginTop: 10 }}>
        <summary>Paste a SpaceX rideshare separation-state report</summary>
        <textarea className="report" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="deployments: … (post-launch YAML) or the pre-launch text report" />
        <div className="row wrap">
          <button className="small" disabled={ctx.mode !== 'live' || !text.trim()} onClick={async () => {
            try { const r = await api.separationState(text, year); setFound(r); if (r.length === 1) use(r[0]); else setMsg(`${r.length} payloads found. Pick yours:`) } catch (e) { setFound([]); setMsg(String((e as Error).message)) }
          }}>Read report</button>
          <span className="muted small">Launch year, if the report gives only a day number:</span><Num value={year} nullable width={80} onChange={setYear} />
          {found.length > 1 && <select defaultValue="" onChange={(e) => { const st = found[Number(e.target.value)]; if (e.target.value && st) use(st) }}><option value="">payload…</option>{found.map((f, i) => <option key={i} value={i}>{f.name}</option>)}</select>}
        </div>
        {msg && <p className="muted small">{msg}</p>}
      </details>
    </div>
  )
}

/** RF link budget: the data rate then follows range, antenna direction and margin at every step. */
function LinkForm({ lk, change }: { lk: RfLink; change: (fn: (l: RfLink) => void) => void }) {
  const N = (k: keyof RfLink, label: string, hint?: string, blank?: string) => (
    <Field label={label} hint={hint}><Num value={lk[k] as number | null} nullable={blank !== undefined} placeholder={blank}
      onChange={(v) => change((l) => { if (v !== null || blank !== undefined) (l as any)[k] = v })} /></Field>
  )
  const [sym, setSym] = useState(2)
  return (
    <div className="sub-block">
      <h4>RF link budget</h4>
      <div className="grid">
        {N('frequency_MHz', 'Frequency (MHz)')}
        {N('tx_power_W', 'RF output power (W)', 'Power into the antenna line, not the DC draw')}
        {N('tx_line_loss_dB', 'Line loss (dB)')}
        {N('tx_gain_dBi', 'Antenna peak gain (dBi)')}
        <Field label="Antenna points along"><AxisPicker value={lk.antenna_axis_body} onChange={(v) => change((l) => { l.antenna_axis_body = v })} /></Field>
        {N('antenna_beamwidth_deg', 'Antenna beamwidth (°)', 'Full width at half power. Blank = ignore attitude and use the fixed pointing loss.', 'ignore attitude')}
        {lk.antenna_beamwidth_deg === null && N('tx_pointing_loss_dB', 'Pointing loss (dB)')}
        {N('station_g_over_t_dBK', 'Station G/T (dB/K)', 'Default for all stations; each station can override it in the Ground stations table')}
        {N('required_margin_dB', 'Required margin (dB)', 'The radio transmits only when the margin is at least this')}
      </div>
      <details>
        <summary className="muted small">Losses, framing and bandwidth</summary>
        <div className="grid">
          {N('polarization_loss_dB', 'Polarisation loss (dB)')}
          {N('atmospheric_loss_dB', 'Atmospheric loss (dB)', 'Blank = estimated from elevation and frequency', 'automatic')}
          {N('ionospheric_loss_dB', 'Ionospheric loss (dB)')}
          {N('rain_loss_dB', 'Rain loss (dB)')}
          {N('other_loss_dB', 'Other losses (dB)', 'Ground antenna pointing and anything else')}
          {N('implementation_loss_dB', 'Implementation loss (dB)', 'Modem losses against theory')}
          {N('protocol_efficiency', 'Protocol efficiency (0–1)', 'Payload bits / information bits')}
          {N('occupied_bandwidth_kHz', 'Occupied bandwidth (kHz)', 'Used only for the power-flux-density check on the Licensing page')}
        </div>
      </details>
      <table className="edit-table">
        <thead><tr><th>Bit rate (kbit/s)</th><th title="At your target error rate, after coding">Required Eb/N0 (dB)</th><th /></tr></thead>
        <tbody>
          {lk.modes.map((m, i) => (
            <tr key={i}>
              <td><Num width={110} value={m.rate_kbps} onChange={(v) => change((l) => { l.modes[i].rate_kbps = v ?? 1 })} /></td>
              <td><Num width={90} value={m.required_ebn0_dB} onChange={(v) => change((l) => { l.modes[i].required_ebn0_dB = v ?? 0 })} /></td>
              <td>{lk.modes.length > 1 && <button className="icon" onClick={() => change((l) => { l.modes.splice(i, 1) })}>✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row wrap">
        <button className="small" onClick={() => change((l) => { l.modes.push({ rate_kbps: l.modes[l.modes.length - 1].rate_kbps * 2, required_ebn0_dB: l.modes[l.modes.length - 1].required_ebn0_dB + 2 }) })}>+ Add mode</button>
        <button className="small" title="Six modes from QPSK 1/4 to 32APSK 3/4; ideal Es/N0 from ETSI EN 302 307-1 table 13. Also sets the occupied bandwidth to the symbol rate."
          onClick={() => change((l) => { l.occupied_bandwidth_kHz = sym * 1000; l.modes = DVB_S2.map(([eff, esn0]) => ({ rate_kbps: Math.round(eff * sym * 1000), required_ebn0_dB: Number((esn0 - 10 * Math.log10(eff)).toFixed(2)) })) })}>Fill with DVB-S2 modes</button>
        <span className="muted small">at</span><Num width={60} value={sym} onChange={(v) => setSym(v ?? 2)} /><span className="muted small">Msymbol/s</span>
      </div>
      <p className="muted small">One mode is a fixed rate. With several, the fastest one that keeps the margin is used at each moment.</p>
    </div>
  )
}

function AttitudeSection({ sc, att, stations, set, errs }: { sc: Scenario; att: Attitude; stations: string[]; set: (fn: (d: Scenario) => void) => void; errs: any[] }) {
  const A = (fn: (a: Attitude) => void) => set((d) => fn(d.spacecraft.attitude))
  const EVENTS = [
    { when: 'target_access', label: 'an imaging target', what: 'camera', have: sc.targets.length > 0, need: 'Add an imaging target first' },
    { when: 'ground_pass', label: 'a ground station', what: 'antenna', have: stations.length > 0, need: 'Add a ground station first' },
  ] as const
  const addRule = (when: PointingRule['when']) => set((d) => {
    const a = d.spacecraft.attitude
    const axis: Vec3 = when === 'ground_pass' && d.spacecraft.comms.link ? d.spacecraft.comms.link.antenna_axis_body
      : a.mode === 'nadir_pointing' ? a.pointing_axis_body : a.plan[0]?.axis_body ?? (a.pointing_axis_body.map((x) => -x || 0) as Vec3)
    a.plan.push({ when, axis_body: deepClone(axis), tolerance_deg: 5 })
    if (when === 'ground_pass' && d.spacecraft.comms.link) d.spacecraft.comms.link.antenna_axis_body = deepClone(axis)
  })
  // critically damped response with a natural frequency of 0.15 rad/s about the stiffest axis
  const Imax = Math.max(...sc.spacecraft.inertia_kg_m2.map((r, i) => r[i]))
  const gains = { K: Number((4 * Imax * 0.15 ** 2).toPrecision(2)), P: Number((2 * Imax * 0.15).toPrecision(2)) }
  return (
    <Section title="Attitude (pointing)" help={att.mode.replace(/_/g, ' ')}>
      <div className="grid">
        <Field label="Mode">
          <Select value={att.mode} onChange={(v) => A((a) => {
            a.mode = v
            if (v === 'ground_station_tracking' && !a.target_station && stations[0]) a.target_station = stations[0]
            if (v === 'tumbling') { a.control = 'ideal'; a.plan = [] }
          })} options={[
            { value: 'sun_pointing', label: 'Sun pointing (max power)' },
            { value: 'nadir_pointing', label: 'Nadir pointing (Earth-facing)' },
            { value: 'ground_station_tracking', label: 'Track a ground station' },
            { value: 'inertial', label: 'Inertial hold' },
            { value: 'tumbling', label: 'Tumbling (safe mode / no control)' },
          ]} />
        </Field>
        {att.mode !== 'tumbling' && <Field label="Pointing axis (body)" hint="The body axis aimed at the target (Sun, Earth or station)"><AxisPicker value={att.pointing_axis_body} onChange={(v) => A((a) => { a.pointing_axis_body = v })} /></Field>}
        {att.mode === 'nadir_pointing' && <Field label="Axis along velocity"><AxisPicker value={att.secondary_axis_body} onChange={(v) => A((a) => { a.secondary_axis_body = v })} /></Field>}
        {att.mode === 'ground_station_tracking' && (
          <Field label="Station"><Select value={att.target_station ?? ''} onChange={(v) => A((a) => { a.target_station = v })} options={stations.map((n) => ({ value: n, label: n }))} /></Field>
        )}
        {att.mode === 'inertial' && [0, 1, 2].map((i) => (
          <Field key={i} label={`MRP σ${i + 1}`}><Num value={att.inertial_mrp[i]} onChange={(v) => A((a) => { a.inertial_mrp[i] = v ?? 0 })} /></Field>
        ))}
        {att.mode === 'tumbling' && [0, 1, 2].map((i) => (
          <Field key={i} label={`Rate ${'xyz'[i]} (°/s)`}><Num value={att.tumble_rate_deg_s[i]} onChange={(v) => A((a) => { a.tumble_rate_deg_s[i] = v ?? 0 })} /></Field>
        ))}
        {att.mode !== 'tumbling' && (
          <Field label="Control">
            <Select value={att.control} onChange={(v) => set((d) => {
              d.spacecraft.attitude.control = v
              if (v === 'reaction_wheels' && d.simulation.step_s > 1) d.simulation.step_s = 0.5
            })} options={[{ value: 'ideal', label: 'Ideal (perfect pointing)' }, { value: 'reaction_wheels', label: 'Reaction wheels + MRP feedback' }]} />
          </Field>
        )}
      </div>
      {att.mode !== 'tumbling' && (
        <div className="sub" style={{ marginTop: 10 }}>
          <div className="field-label">Turns away from this for</div>
          {att.plan.map((r, i) => {
            const ev = EVENTS.find((x) => x.when === r.when)!
            return (
              <div className="grid" key={r.when}>
                <Field label={`${i + 1}. ${ev.label}: aim the ${ev.what} along`}><AxisPicker value={r.axis_body} onChange={(v) => set((d) => {
                  d.spacecraft.attitude.plan[i].axis_body = v
                  if (r.when === 'ground_pass' && d.spacecraft.comms.link) d.spacecraft.comms.link.antenna_axis_body = v
                })} /></Field>
                <Field label="On target within (°)" hint={r.when === 'target_access' ? 'Loads that run over a target stay off outside this angle.' : 'With a fixed data rate, the downlink stops outside this angle. A link budget uses the antenna pattern instead.'}>
                  <Num value={r.tolerance_deg} onChange={(v) => A((a) => { a.plan[i].tolerance_deg = v ?? 5 })} /></Field>
                <Field label=" "><div className="row">
                  {i > 0 && <button className="small" title="The first rule wins when both are in reach" onClick={() => A((a) => { a.plan.reverse() })}>↑ First</button>}
                  <button className="small" onClick={() => A((a) => { a.plan.splice(i, 1) })}>Remove</button></div></Field>
              </div>
            )
          })}
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {EVENTS.filter((x) => !att.plan.some((r) => r.when === x.when)).map((x) => (
              <button key={x.when} className="small" disabled={!x.have} title={x.have ? undefined : x.need} onClick={() => addRule(x.when)}>+ Turn to {x.label}</button>
            ))}
            {att.plan.length > 0 && <Field label="Fastest turn (°/s)"><Num value={att.slew_rate_deg_s} onChange={(v) => A((a) => { a.slew_rate_deg_s = v ?? 1 })} /></Field>}
          </div>
          <p className="muted small" style={{ margin: '6px 0 0' }}>{att.plan.length
            ? 'The satellite starts turning early enough to be on target when the site comes into reach, keeps the panels as near the Sun as it can, then goes back.'
            : 'With no turns, cameras and antennas are used wherever they happen to point.'}</p>
        </div>
      )}
      {att.control === 'reaction_wheels' && att.mode !== 'tumbling' && (
        <div className="grid sub">
          <Field label="Wheel max torque (N·m)"><Num value={att.wheel_max_torque_Nm} onChange={(v) => A((a) => { a.wheel_max_torque_Nm = v ?? 0.002 })} /></Field>
          <Field label="Wheel max momentum (N·m·s)"><Num value={att.wheel_max_momentum_Nms} onChange={(v) => A((a) => { a.wheel_max_momentum_Nms = v ?? 0.05 })} /></Field>
          <Field label="Power per wheel (W)"><Num value={att.wheel_power_W} onChange={(v) => A((a) => { a.wheel_power_W = v ?? 0.3 })} /></Field>
          <Field label="Gain K"><Num value={att.control_gain_K} onChange={(v) => A((a) => { a.control_gain_K = v ?? 0.0005 })} /></Field>
          <Field label="Gain P"><Num value={att.control_gain_P} onChange={(v) => A((a) => { a.control_gain_P = v ?? 0.01 })} /></Field>
          <Field label=" " hint="For this satellite's inertia: critically damped, settles in about 40 s if the wheels have the torque."><button className="small" onClick={() => A((a) => { a.control_gain_K = gains.K; a.control_gain_P = gains.P })}>Suggest gains (K {gains.K}, P {gains.P})</button></Field>
        </div>
      )}
      <Errors list={errs} />
    </Section>
  )
}

function PlacesSection({ title, items, presets, defMinEl, onChange, errs, help, gt }: {
  title: string; items: (GroundStation | Target)[]; presets: (GroundStation | Target)[]; defMinEl: number
  onChange: (items: (GroundStation | Target)[]) => void; errs: any[]; help?: string; gt?: number
}) {
  const upd = (i: number, k: string, v: any) => { const c = deepClone(items); (c[i] as any)[k] = v; onChange(c) }
  return (
    <Section title={`${title} (${items.length})`} defaultOpen={items.length > 0 || title.startsWith('Ground')} help={help}
      right={<select value="" onChange={(e) => {
        const p = presets[Number(e.target.value)]
        if (p && !items.some((x) => x.name === p.name)) onChange([...items, deepClone(p)])
      }}><option value="">add preset…</option>{presets.map((p, i) => <option key={i} value={i}>{p.name}</option>)}</select>}>
      <table className="edit-table">
        <thead><tr><th>Name</th><th>Lat °</th><th>Lon °</th><th>Alt m</th><th>Min elevation °</th>{!title.startsWith('Ground') && <th title="An access counts only when the Sun is at least this high at the target. Blank = day or night.">Min sun elevation °</th>}{gt !== undefined && <th title="Receive gain over noise temperature. Blank = the link budget's default.">G/T dB/K</th>}<th /></tr></thead>
        <tbody>
          {items.map((g, i) => (
            <tr key={i}>
              <td><Text value={g.name} onChange={(v) => upd(i, 'name', v)} /></td>
              <td><Num width={80} value={g.lat_deg} onChange={(v) => upd(i, 'lat_deg', v ?? 0)} /></td>
              <td><Num width={80} value={g.lon_deg} onChange={(v) => upd(i, 'lon_deg', v ?? 0)} /></td>
              <td><Num width={70} value={g.alt_m} onChange={(v) => upd(i, 'alt_m', v ?? 0)} /></td>
              <td><Num width={60} value={g.min_elevation_deg} onChange={(v) => upd(i, 'min_elevation_deg', v ?? 0)} /></td>
              {!title.startsWith('Ground') && <td><Num width={64} value={(g as Target).min_sun_elevation_deg} nullable placeholder="any" onChange={(v) => upd(i, 'min_sun_elevation_deg', v)} /></td>}
              {gt !== undefined && <td><Num width={64} value={(g as GroundStation).g_over_t_dBK} nullable placeholder={String(gt)} onChange={(v) => upd(i, 'g_over_t_dBK', v)} /></td>}
              <td><button className="icon" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="small" onClick={() => onChange([...items, { name: `${title.startsWith('Ground') ? 'Station' : 'Target'} ${items.length + 1}`, lat_deg: 0, lon_deg: 0, alt_m: 0, min_elevation_deg: defMinEl }])}>+ Add</button>
      <Errors list={errs} />
    </Section>
  )
}

function FailuresSection({ s, set, errs }: { s: Scenario; set: (fn: (d: Scenario) => void) => void; errs: any[] }) {
  const pools = {
    panel: s.spacecraft.solar_panels.map((p) => p.name),
    load: s.spacecraft.loads.map((l) => l.name),
    station: s.ground_stations.map((g) => g.name),
  }
  return (
    <Section title={`Failure injection (${s.failures.length})`} defaultOpen={s.failures.length > 0} help="what if something breaks?">
      <table className="edit-table">
        <thead><tr><th>Failure</th><th>Which</th><th>From h</th><th>To h</th><th>Fraction</th><th /></tr></thead>
        <tbody>
          {s.failures.map((f, i) => {
            const meta = FAILURES.find((x) => x.value === f.type)!
            return (
              <tr key={i}>
                <td><Select value={f.type} onChange={(v) => set((d) => { d.failures[i].type = v; d.failures[i].target = null })} options={FAILURES.map((x) => ({ value: x.value, label: x.label }))} /></td>
                <td>{meta.pool ? (
                  <Select value={f.target ?? ''} onChange={(v) => set((d) => { d.failures[i].target = v || null })}
                    options={[{ value: '', label: 'all' }, ...pools[meta.pool].map((n) => ({ value: n, label: n }))]} />
                ) : <span className="muted">—</span>}</td>
                <td><Num width={64} value={f.start_hours} onChange={(v) => set((d) => { d.failures[i].start_hours = v ?? 0 })} /></td>
                <td><Num width={64} value={f.end_hours} nullable placeholder="end" onChange={(v) => set((d) => { d.failures[i].end_hours = v })} /></td>
                <td>{meta.frac ? <Num width={60} value={f.fraction} step={0.05} min={0} max={1} onChange={(v) => set((d) => { d.failures[i].fraction = v ?? 0.3 })} /> : <span className="muted">—</span>}</td>
                <td><button className="icon" onClick={() => set((d) => { d.failures.splice(i, 1) })}>✕</button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <button className="small" onClick={() => set((d) => { d.failures.push({ type: 'panel_failure', target: null, start_hours: 0, end_hours: null, fraction: 0.3 } as Failure) })}>+ Add failure</button>
      <Errors list={errs} />
    </Section>
  )
}

function McSection({ s, set, errs }: { s: Scenario; set: (fn: (d: Scenario) => void) => void; errs: any[] }) {
  const mc = s.monte_carlo
  return (
    <Section title={`Monte Carlo (${mc.dispersions.length} uncertain inputs)`} defaultOpen={false} help="how often does the mission fail?">
      <div className="grid">
        <Field label="Runs"><Num value={mc.runs} min={2} max={5000} onChange={(v) => set((d) => { d.monte_carlo.runs = Math.round(v ?? 100) })} /></Field>
        <Field label="Random seed"><Num value={mc.seed} onChange={(v) => set((d) => { d.monte_carlo.seed = Math.round(v ?? 1) })} /></Field>
      </div>
      <table className="edit-table">
        <thead><tr><th>Uncertain input</th><th>Distribution</th><th>Mean / low</th><th>σ / high</th><th /></tr></thead>
        <tbody>
          {mc.dispersions.map((d0, i) => (
            <tr key={i}>
              <td title={DISPERSION_INFO[d0.parameter]}>
                <Select value={d0.parameter} onChange={(v) => set((d) => { d.monte_carlo.dispersions[i].parameter = v })} options={DISPERSION_PARAMS.map((p) => ({ value: p, label: p }))} />
              </td>
              <td><Select value={d0.distribution} onChange={(v) => set((d) => {
                const x = d.monte_carlo.dispersions[i]
                x.distribution = v
                if (v === 'uniform') { x.low ??= 0; x.high ??= 1 } else { x.sigma ??= 0.05 }
              })} options={['normal', 'uniform'] as const} /></td>
              {d0.distribution === 'normal' ? (
                <>
                  <td><Num width={80} value={d0.mean} nullable placeholder="nominal" onChange={(v) => set((d) => { d.monte_carlo.dispersions[i].mean = v })} /></td>
                  <td><Num width={80} value={d0.sigma} onChange={(v) => set((d) => { d.monte_carlo.dispersions[i].sigma = v ?? 0 })} /></td>
                </>
              ) : (
                <>
                  <td><Num width={80} value={d0.low} onChange={(v) => set((d) => { d.monte_carlo.dispersions[i].low = v ?? 0 })} /></td>
                  <td><Num width={80} value={d0.high} onChange={(v) => set((d) => { d.monte_carlo.dispersions[i].high = v ?? 0 })} /></td>
                </>
              )}
              <td><button className="icon" onClick={() => set((d) => { d.monte_carlo.dispersions.splice(i, 1) })}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="small" onClick={() => set((d) => { d.monte_carlo.dispersions.push({ parameter: 'panels.efficiency_scale', distribution: 'normal', mean: null, sigma: 0.05, low: null, high: null } as Dispersion) })}>+ Add uncertain input</button>
      <p className="muted small">A run "fails" if the battery charge drops below the alarm level. Results give the failure rate with a 95 % confidence interval and which inputs matter most.</p>
      <Errors list={errs} />
    </Section>
  )
}

function SweepSection({ s, set, errs }: { s: Scenario; set: (fn: (d: Scenario) => void) => void; errs: any[] }) {
  const axes = s.sweep.axes
  const [texts, setTexts] = useState<string[]>(axes.map((a) => a.values.join(', ')))
  useEffect(() => { setTexts(axes.map((a) => a.values.join(', '))) }, [axes.length]) // eslint-disable-line
  return (
    <Section title={`Parameter sweep (${axes.length ? axes.map((a) => a.values.length).join(' × ') + ' cases' : 'off'})`} defaultOpen={false} help="design trade studies">
      <table className="edit-table">
        <thead><tr><th>Parameter</th><th>Values (comma-separated)</th><th /></tr></thead>
        <tbody>
          {axes.map((a, i) => (
            <tr key={i}>
              <td title={DISPERSION_INFO[a.parameter]}><Select value={a.parameter} onChange={(v) => set((d) => { d.sweep.axes[i].parameter = v as DispersionParam })} options={DISPERSION_PARAMS.map((p) => ({ value: p, label: p }))} /></td>
              <td><input type="text" value={texts[i] ?? ''} style={{ width: '100%' }} onChange={(e) => {
                const t = [...texts]; t[i] = e.target.value; setTexts(t)
                const vals = e.target.value.split(/[ ,;]+/).map(Number).filter((x) => e.target.value.trim() !== '' && Number.isFinite(x))
                if (vals.length) set((d) => { d.sweep.axes[i].values = vals })
              }} /></td>
              <td><button className="icon" onClick={() => set((d) => { d.sweep.axes.splice(i, 1) })}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {axes.length < 2 && <button className="small" onClick={() => set((d) => { d.sweep.axes.push({ parameter: axes.length ? 'panels.area_scale' : 'battery.capacity_Wh', values: axes.length ? [0.6, 0.8, 1, 1.2] : [10, 20, 30, 40] }) })}>+ Add axis</button>}
      <p className="muted small">One axis gives line plots, two give a heat map of every metric (min charge, data downlinked, contact time…). Uses the same parameter names as Monte Carlo; scale parameters multiply the nominal value.</p>
      <Errors list={errs} />
    </Section>
  )
}

function YamlTab({ s, onChange }: { s: Scenario; onChange: (s: Scenario) => void }) {
  const [text, setText] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { if (!dirty) api.yaml(s).then(setText).catch((e) => setErr(String(e.message))) }, [s, dirty])
  return (
    <div className="card">
      <textarea className="yaml" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setDirty(true) }} />
      <div className="row">
        <button className="primary" disabled={!dirty} onClick={async () => {
          try { onChange(await api.parse(text)); setDirty(false); setErr(null) } catch (e) { setErr(String((e as Error).message)) }
        }}>Apply YAML</button>
        <button disabled={!dirty} onClick={() => setDirty(false)}>Revert</button>
        <span className="muted small">The YAML file is the scenario: commit it to git, diff it, share it.</span>
      </div>
      <ErrorBox error={err} />
    </div>
  )
}

export type { Vec3 }
