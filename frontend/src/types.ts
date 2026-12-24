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
export interface StateVectorOrbit {
  type: 'state_vector'
  epoch_utc: string
  frame: 'ECEF' | 'EME2000'
  position_m: Vec3
  velocity_m_s: Vec3
}
export type Orbit = KeplerianOrbit | SunSyncOrbit | TleOrbit | StateVectorOrbit

export type AttitudeMode = 'sun_pointing' | 'nadir_pointing' | 'inertial' | 'ground_station_tracking' | 'tumbling'
export interface PointingRule { when: 'ground_pass' | 'target_access'; axis_body: Vec3; tolerance_deg: number }
export interface Attitude {
  plan: PointingRule[]
  slew_rate_deg_s: number
  mode: AttitudeMode
  pointing_axis_body: Vec3
  secondary_axis_body: Vec3
  inertial_mrp: Vec3
  target_station: string | null
  tumble_rate_deg_s: Vec3
  tumble_start_mrp?: Vec3
  control: 'ideal' | 'reaction_wheels'
  wheel_max_torque_Nm: number
  wheel_max_momentum_Nms: number
  wheel_power_W: number
  control_gain_K: number
  control_gain_P: number
}

export interface SolarPanel { name: string; normal_body: Vec3; area_m2: number; efficiency: number; mount?: 'auto' | 'body' | 'wing' }
export type PayloadType = 'camera' | 'radar' | 'radio' | 'laser' | 'sensor'
export type Band = 'uhf' | 's_band' | 'x_band'
export type FormFactor = '1U' | '3U' | '6U' | '12U' | '16U' | '50kg' | '100kg' | '200kg' | 'custom'
export type LoadWhen = 'always' | 'sunlight' | 'eclipse' | 'ground_pass' | 'target_access' | 'never'
export interface Load { name: string; power_W: number; when: LoadWhen; min_soc: number; data_rate_kbps: number; payload_type?: PayloadType | null; mounted_on_body?: Vec3 | null }
export interface ImportNote { kind: 'copied' | 'changed' | 'assumed'; text: string }
export interface ImportResult { source: string; scenario: Scenario; notes: ImportNote[] }
export interface PowerLosses { array_to_bus: number; battery_charge: number; battery_discharge: number }
export interface Battery { capacity_Wh: number; initial_soc: number; min_soc_alarm: number }

export interface LinkMode { rate_kbps: number; required_ebn0_dB: number }
export interface RfLink {
  frequency_MHz: number
  tx_power_W: number
  tx_line_loss_dB: number
  tx_gain_dBi: number
  antenna_axis_body: Vec3
  antenna_beamwidth_deg: number | null
  tx_pointing_loss_dB: number
  polarization_loss_dB: number
  atmospheric_loss_dB: number | null
  ionospheric_loss_dB: number
  rain_loss_dB: number
  other_loss_dB: number
  station_g_over_t_dBK: number
  implementation_loss_dB: number
  required_margin_dB: number
  protocol_efficiency: number
  occupied_bandwidth_kHz: number
  modes: LinkMode[]
}
export interface Mission {
  primary_mission_years: number
  collision_avoidance: boolean
  propulsive_disposal: boolean
  smallest_dimension_cm: number
  satellites_in_application: number
  disposal_drag_area_m2: number | null
}

export interface Comms {
  enabled: boolean
  downlink_rate_kbps: number
  transmitter_power_W: number
  storage_capacity_MB: number
  initial_storage_MB: number
  housekeeping_kbps: number
  min_soc: number
  stations: string[] | null
  acquisition_s: number
  band?: Band | null
  antenna_side_body?: Vec3 | null
  link: RfLink | null
}

export interface Spacecraft {
  name: string
  form_factor: FormFactor
  dimensions_m?: Vec3 | null
  mass_kg: number
  inertia_kg_m2: [Vec3, Vec3, Vec3]
  attitude: Attitude
  solar_panels: SolarPanel[]
  loads: Load[]
  battery: Battery
  power_losses?: PowerLosses
  panels_at_end_of_life?: boolean
  comms: Comms
}

export interface GroundStation { name: string; lat_deg: number; lon_deg: number; alt_m: number; min_elevation_deg: number; g_over_t_dBK?: number | null }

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

export interface Target { name: string; lat_deg: number; lon_deg: number; alt_m: number; min_elevation_deg: number; min_sun_elevation_deg?: number | null }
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
  mission: Mission
  monte_carlo: MonteCarloCfg
  sweep: { axes: SweepAxis[] }
}

export interface TrustLabel { component: string; level: 'validated' | 'first_order' | 'app_logic' | 'caution'; detail: string }

export interface Pass {
  station: string; aos_s: number; los_s: number; duration_s: number; aos_utc: string; los_utc: string
  max_elevation_deg: number; max_el_utc: string; aos_azimuth_deg: number; min_range_km: number; truncated: boolean
  kind?: 'station' | 'target'; unavailable?: boolean; sun_elevation_deg?: number; aimed_s?: number; not_pointed?: boolean; usable_s?: number; data_MB?: number; min_link_margin_dB?: number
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
    sensitivity_by_metric?: Record<string, { parameter: string; rho: number | null; cases?: number }[]>
    worst_cases: { index: number; min_soc: number; params: Record<string, number> }[]
  }
  cases: McCase[]
}

export interface Job {
  id: string; kind: string; status: 'running' | 'done' | 'error' | 'cancelled'; progress: number; done: number; total: number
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

export type LicStatus = 'pass' | 'borderline' | 'fail' | 'open' | 'not_applicable'
export interface Licensing {
  warnings?: string[]; tumbling_area_m2?: number | null
  rules_checked: string
  banner: string
  items: { id: string; title: string; status: LicStatus; value: string; limit: string; source: string; note: string }[]
  lifetime_years: Record<string, number>
  years_after_mission: Record<string, number>
  capped: Record<string, boolean>
  start_year: number
  launch_slip: Record<string, number>[]
  history: Record<string, [number, number][]>
  max_circular_altitude_km: Record<string, number>
  pfd: { band: string; margin_dB: number; source: string; rows: { elevation_deg: number; pfd_dBW_m2_4kHz: number; limit: number; margin_dB: number }[] } | null
  das_inputs: Record<string, number>
}

export interface FirstDaysOptions {
  duration_days: number
  sigma_position_rtn_m: Vec3
  sigma_velocity_rtn_m_s: Vec3
  separation_dv_rtn_m_s: Vec3
  sigma_drag: number
  object_name: string | null
  object_id: string | null
  from_gnss: boolean
}
export interface FirstDaysPass {
  station: string; aos_utc: string; los_utc: string; duration_s: number; max_elevation_deg: number; truncated: boolean
  aos_early_s: number | null; aos_late_s: number | null; los_early_s: number | null; los_late_s: number | null; seen_by_fraction?: number
}
export interface FirstDaysResult {
  start_utc: string; passes: FirstDaysPass[]; warnings: string[]; name: string; object_id: string; from_gnss: boolean
  growth: { t_h: number[]; sigma_radial_km: number[]; sigma_along_km: number[]; sigma_cross_km: number[] }
  files: { oem: string; itc: string }
}
export interface SeparationState {
  name: string; epoch_utc: string; position_m: Vec3; velocity_m_s: Vec3; ballistic_coefficient_kg_m2: number | null; note: string
}

export interface ReviewOptions {
  case_hours: number; season_steps: number; altitude_tolerance_km: number; ltan_tolerance_h: number
  eol_panel_factor: number; eol_battery_factor: number; safe_loads: string[] | null; safe_load_W: number | null; safe_tumble_deg_s: Vec3
  safe_start_soc: number | null; max_contact_gap_h: number | null; min_margin_W: number
}
export interface ReviewCase {
  name: string; group: string; why: string; ok: boolean; error?: string; scenario: Scenario
  metrics?: Record<string, any>; curve?: [number, number][]
  checks: { check: string; ok: boolean; value: string; limit: string }[]
}
export interface ReviewResult {
  id: string; scenario: Scenario; created_utc: string; cases: ReviewCase[]; worst_environment: string; limiting_case: number
  notes: string[]; options: ReviewOptions; licensing: Licensing | null; stats: { cases: number; passed: number; limiting: string }
}

export interface NetworkCandidate extends GroundStation { price_per_minute: number; price_per_pass: number; price_per_month: number }
export interface NetworkOptions {
  candidates: NetworkCandidate[]; max_stations: number; days: number; min_delivered: number; spare: number; max_age_p90_h: number | null
  skip_below: number; contact_every_h: number; max_gap_h: number | null
}
export interface NetworkSet {
  stations: string[]; contacts: number[]; delivered: number; MB_per_day: number; room_MB_per_day: number; lost_MB_per_day: number
  age_p50_h: number | null; age_p90_h: number | null; longest_gap_h: number; contacts_per_day: number; billed_min_per_day: number
  cost_per_month: number; meets: boolean; misses: string[]
  simulated?: { delivered: number; MB_per_day: number; room_MB_per_day: number; min_soc: number }
}
export interface NetworkResult {
  results: NetworkSet[]; best_by_size: NetworkSet[]; tried: number; meeting: number; made_MB_per_day: number; days: number
  offers: { name: string; passes_per_day: number; contact_min_per_day: number; MB_per_day: number }[]
  points: [number, number | null, number, boolean, string][]; notes: string[]; warnings: string[]; options: NetworkOptions
}

export interface ConstellationOptions { max_planes: number; max_per_plane: number; days: number; spread_deg: number | null; max_gap_h: number | null }
export interface ConstellationLayout {
  planes: number; per_plane: number; satellites: number; phasing: number; longest_gap_h: number; average_wait_h: number; accesses_per_day: number; meets: boolean | null
  targets: { target: string; accesses: number; longest_gap_h: number; average_gap_h: number | null; average_wait_h: number }[]
}
export interface ConstellationResult { layouts: ConstellationLayout[]; pick: ConstellationLayout | null; spread_deg: number; period_min: number; notes: string[]; options: ConstellationOptions; targets: string[] }
