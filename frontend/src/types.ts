// Types mirroring armaans_basilisk/schema.py (scenario) and the API payloads.

export type Vec3 = [number, number, number]

export interface Simulation {
  start_utc: string
  duration_hours: number
  step_s: number
  output_step_s: number | null
}

export interface Environment {
  gravity: 'point_mass' | 'j2' | 'spherical_harmonics'
  gravity_degree: number
  sun_gravity: boolean
  moon_gravity: boolean
  drag: boolean
  drag_coefficient: number
  drag_area_m2: number
}

export interface KeplerianOrbit {
  type: 'keplerian'
  altitude_km: number | null
  semi_major_axis_km: number | null
  eccentricity: number
  inclination_deg: number
  raan_deg: number
  arg_perigee_deg: number
  true_anomaly_deg: number
}
export interface SunSyncOrbit {
  type: 'sun_synchronous'
  altitude_km: number
  ltan_hours: number
  true_anomaly_deg: number
}
export interface TleOrbit {
  type: 'tle'
  line1: string
  line2: string
  name: string | null
  note?: string
}
export type Orbit = KeplerianOrbit | SunSyncOrbit | TleOrbit

export type AttitudeMode = 'sun_pointing' | 'nadir_pointing' | 'inertial' | 'ground_station_tracking' | 'tumbling'
export interface Attitude {
  mode: AttitudeMode
  pointing_axis_body: Vec3
  secondary_axis_body: Vec3
  inertial_mrp: Vec3
  target_station: string | null
  tumble_rate_deg_s: Vec3
  control: 'ideal' | 'reaction_wheels'
  wheel_max_torque_Nm: number
  wheel_max_momentum_Nms: number
  wheel_power_W: number
  control_gain_K: number
  control_gain_P: number
}

export interface SolarPanel { name: string; normal_body: Vec3; area_m2: number; efficiency: number }
export type LoadWhen = 'always' | 'sunlight' | 'eclipse' | 'ground_pass' | 'target_access' | 'never'
export interface Load { name: string; power_W: number; when: LoadWhen; min_soc: number; data_rate_kbps: number }
export interface Battery { capacity_Wh: number; initial_soc: number; min_soc_alarm: number }

export interface Comms {
  enabled: boolean
  downlink_rate_kbps: number
  transmitter_power_W: number
  storage_capacity_MB: number
  initial_storage_MB: number
  housekeeping_kbps: number
  min_soc: number
  stations: string[] | null
}

export interface Spacecraft {
  name: string
  form_factor: '1U' | '3U' | '6U' | '12U' | 'custom'
  mass_kg: number
  inertia_kg_m2: [Vec3, Vec3, Vec3]
  attitude: Attitude
  solar_panels: SolarPanel[]
  loads: Load[]
  battery: Battery
  comms: Comms
}

export interface GroundStation { name: string; lat_deg: number; lon_deg: number; alt_m: number; min_elevation_deg: number }

export type DispersionParam =
  | 'battery.initial_soc' | 'battery.capacity_Wh' | 'panels.efficiency_scale' | 'panels.area_scale'
  | 'loads.power_scale' | 'spacecraft.mass_kg' | 'orbit.raan_deg' | 'orbit.altitude_km'
  | 'orbit.inclination_deg' | 'orbit.true_anomaly_deg' | 'orbit.ltan_hours'
  | 'simulation.start_offset_days' | 'attitude.pointing_error_deg'
  | 'payloads.data_rate_scale' | 'comms.downlink_rate_kbps' | 'comms.storage_capacity_MB'

export interface Dispersion {
  parameter: DispersionParam
  distribution: 'normal' | 'uniform'
  mean: number | null
  sigma: number | null
  low: number | null
  high: number | null
}

export interface MonteCarloCfg { runs: number; seed: number; dispersions: Dispersion[] }

export interface Target { name: string; lat_deg: number; lon_deg: number; alt_m: number; min_elevation_deg: number }
export type FailureType = 'panel_failure' | 'panel_degradation' | 'battery_capacity_loss' | 'load_stuck_on'
  | 'load_failure' | 'station_outage' | 'transmitter_failure'
export interface Failure { type: FailureType; target: string | null; start_hours: number; end_hours: number | null; fraction: number }
export interface SweepAxis { parameter: DispersionParam; values: number[] }

export interface Scenario {
  schema_version: string
  name: string
  description: string
  simulation: Simulation
  environment: Environment
  orbit: Orbit
  spacecraft: Spacecraft
  ground_stations: GroundStation[]
  targets: Target[]
  failures: Failure[]
  monte_carlo: MonteCarloCfg
  sweep: { axes: SweepAxis[] }
}

export interface TrustLabel { component: string; level: 'validated' | 'first_order' | 'app_logic' | 'caution'; detail: string }

export interface Pass {
  station: string; aos_s: number; los_s: number; duration_s: number; aos_utc: string; los_utc: string
  max_elevation_deg: number; max_el_utc: string; aos_azimuth_deg: number; min_range_km: number; truncated: boolean
  kind?: 'station' | 'target'; unavailable?: boolean
}
export interface Eclipse {
  start_s: number; end_s: number; duration_s: number; start_utc: string; end_utc: string
  min_illumination: number; truncated: boolean
}

export interface RunMeta {
  id: string
  scenario: Scenario
  start_utc: string
  summary: Record<string, any>
  passes: Pass[]
  eclipses: Eclipse[]
  meta: Record<string, any>
  provenance: Record<string, any>
  station_info: GroundStation[]
  trust: TrustLabel[]
}

export type SeriesPayload = Record<string, { t_h: number[]; y: number[] }>

export interface VizPayload {
  start_utc: string
  t_s: number[]
  ecef_m: number[][]
  q_xyzw: number[][]
  illumination: number[]
  soc: number[]
  stations: GroundStation[]
  targets?: Target[]
  passes: Pass[]
  eclipses: Eclipse[]
  pointing_axis_body: Vec3
  panels: SolarPanel[]
  form_factor: string
  name: string
  period_s: number
}

export interface McCase {
  index: number
  seed: number
  params: Record<string, number>
  metrics?: Record<string, number | boolean>
  failed?: boolean
  curve_t_h?: number[]
  curve_soc?: number[]
  error?: string
}

export interface McResult {
  id: string
  scenario: Scenario
  created_utc: string
  stats: {
    runs_requested: number; runs_ok: number; runs_errored: number
    errors: { index: number; error: string }[]
    failure_definition: string; failures: number; failure_rate: number | null; failure_rate_ci95: [number, number]
    min_soc_percentiles: Record<string, number>; min_soc_mean: number | null
    sensitivity: { parameter: string; spearman_vs_min_soc: number }[]
    worst_cases: { index: number; min_soc: number; params: Record<string, number> }[]
  }
  cases: McCase[]
}

export interface Job {
  id: string; kind: string; status: 'running' | 'done' | 'error'; progress: number; done: number; total: number
  result_id: string | null; error: string | null; elapsed_s: number
}

export interface ValidationCheck { id: string; title: string; category: string; passed: boolean; result: string; tolerance: string; method: string }
export interface ValidationReport { generated: string | null; basilisk_version?: string; tool_version?: string; checks: ValidationCheck[]; note?: string }

export interface SweepResult {
  id: string
  scenario: Scenario
  created_utc: string
  axes: { parameter: DispersionParam; values: number[] }[]
  metrics: string[]
  cases: (McCase & { grid: number[] })[]
  stats: { runs: number; runs_ok: number; feasible: number; failure_definition: string; best_index: number | null; errors: { index: number; error: string }[] }
}
