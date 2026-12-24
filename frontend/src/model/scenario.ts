// Opening designs: fill in settings that did not exist when a file was saved.
import type { RfLink, Scenario } from '../types'

/** Same values as RfLink in armaans_basilisk/schema.py. */
export const DEFAULT_LINK: RfLink = {
  frequency_MHz: 2245, tx_power_W: 1, tx_line_loss_dB: 1, tx_gain_dBi: 6, antenna_axis_body: [0, 0, 1], antenna_beamwidth_deg: 80,
  tx_pointing_loss_dB: 0, polarization_loss_dB: 0.5, atmospheric_loss_dB: null, ionospheric_loss_dB: 0.1, rain_loss_dB: 0, other_loss_dB: 0,
  station_g_over_t_dBK: 10, implementation_loss_dB: 1.5, required_margin_dB: 3, protocol_efficiency: 0.9, occupied_bandwidth_kHz: 2000,
  modes: [{ rate_kbps: 1000, required_ebn0_dB: 4.5 }],
}

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

/** Fill in every setting the schema has a default for. Missing values get the schema's default, so a file means the same as before. */
export function upgradeScenario(input: unknown): Scenario {
  const s = input as any
  s.schema_version ??= '1.0.0'
  s.name ??= 'Untitled scenario'
  s.description ??= ''
  s.simulation = { duration_hours: 24, step_s: 10, output_step_s: null, ...s.simulation }
  s.environment = { gravity: 'j2', gravity_degree: 10, sun_gravity: false, moon_gravity: false, drag: false, drag_coefficient: 2.2, drag_area_m2: 0.03, ...s.environment }
  s.ground_stations ??= []
  s.targets ??= []
  s.failures ??= []
  s.sweep ??= { axes: [] }
  s.monte_carlo = { runs: 100, seed: 42, dispersions: [], ...s.monte_carlo }
  s.mission = { primary_mission_years: 2, collision_avoidance: false, propulsive_disposal: false, smallest_dimension_cm: 10,
    satellites_in_application: 1, disposal_drag_area_m2: null, ...s.mission }
  const o = s.orbit
  if (o.type === 'keplerian') s.orbit = { altitude_km: null, semi_major_axis_km: null, eccentricity: 0, inclination_deg: 97.6, raan_deg: 0, arg_perigee_deg: 0, true_anomaly_deg: 0, ...o }
  if (o.type === 'sun_synchronous') s.orbit = { ltan_hours: 10.5, true_anomaly_deg: 0, ...o }
  if (o.type === 'tle') s.orbit = { name: null, ...o }
  const sp = s.spacecraft
  sp.form_factor ??= '3U'
  sp.dimensions_m ??= null
  sp.power_losses = { array_to_bus: 1, battery_charge: 1, battery_discharge: 1, ...sp.power_losses }
  sp.panels_at_end_of_life ??= false
  sp.battery = { initial_soc: 0.8, min_soc_alarm: 0.3, ...sp.battery }
  sp.attitude = { mode: 'sun_pointing', plan: [], slew_rate_deg_s: 1, pointing_axis_body: [0, 0, 1], secondary_axis_body: [1, 0, 0], inertial_mrp: [0, 0, 0], target_station: null,
    tumble_rate_deg_s: [1, 1, 1], tumble_start_mrp: [0.1, 0.2, -0.1], control: 'ideal', wheel_max_torque_Nm: 0.002, wheel_max_momentum_Nms: 0.03, wheel_power_W: 0.5,
    control_gain_K: 0.004, control_gain_P: 0.05, ...sp.attitude }
  sp.comms = { enabled: false, downlink_rate_kbps: 9.6, transmitter_power_W: 4, storage_capacity_MB: 1000, initial_storage_MB: 0,
    housekeeping_kbps: 0.5, min_soc: 0, stations: null, acquisition_s: 0, link: null, band: null, antenna_side_body: null, ...sp.comms }
  if (sp.comms.link) sp.comms.link = { ...DEFAULT_LINK, ...sp.comms.link }
  for (const p of sp.solar_panels ??= []) p.mount ??= 'auto'
  for (const l of sp.loads ??= []) { l.when ??= 'always'; l.min_soc ??= 0; l.data_rate_kbps ??= 0; l.payload_type ??= null; l.mounted_on_body ??= null }
  for (const r of sp.attitude.plan) { r.axis_body ??= [0, 0, 1]; r.tolerance_deg ??= 5 }
  for (const g of s.ground_stations) { g.alt_m ??= 0; g.min_elevation_deg ??= 10; g.g_over_t_dBK ??= null }
  for (const g of s.targets) { g.alt_m ??= 0; g.min_elevation_deg ??= 30; g.min_sun_elevation_deg ??= null }
  for (const f of s.failures) { f.target ??= null; f.start_hours ??= 0; f.end_hours ??= null; f.fraction ??= 1 }
  for (const d of s.monte_carlo.dispersions) { d.distribution ??= 'normal'; for (const k of ['mean', 'sigma', 'low', 'high']) d[k] ??= null }
  return s as Scenario
}

/** Two designs that would fly the same, whatever they are called. */
export function sameDesign(a: Scenario, b: Scenario): boolean {
  const key = (s: Scenario) => { const d = upgradeScenario(clone(s)); return stable({ ...d, name: '', description: '', schema_version: '', spacecraft: { ...d.spacecraft, name: '' } }) }
  return key(a) === key(b)
}
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join()}]`
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${k}:${stable((x as Record<string, unknown>)[k])}`).join()}}`
  return JSON.stringify(x)
}

/** Copy with one setting changed, e.g. setPath(s, 'spacecraft.battery.capacity_Wh', 40). Numbers in the path are list positions. */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const copy: any = clone(obj), parts = path.split('.')
  let cur = copy
  for (const p of parts.slice(0, -1)) cur = cur[p]
  cur[parts[parts.length - 1]] = value
  return copy
}
export const getPath = (obj: unknown, path: string): any => path.split('.').reduce((c: any, p) => (c === null || c === undefined ? undefined : c[p]), obj)
