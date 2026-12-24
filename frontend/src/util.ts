import type { DispersionParam, GroundStation, RfLink, Scenario, SolarPanel, Vec3 } from './types'

// ------------------------------------------------------------------ share links
function b64urlEncode(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64urlDecode(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}
async function streamBytes(input: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([input as BlobPart]).stream().pipeThrough(stream as any))
  return new Uint8Array(await res.arrayBuffer())
}
export async function encodeShare(obj: unknown): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(obj))
  return b64urlEncode(await streamBytes(raw, new CompressionStream('deflate-raw')))
}
export async function decodeShare(s: string): Promise<any> {
  const raw = await streamBytes(b64urlDecode(s), new DecompressionStream('deflate-raw'))
  return JSON.parse(new TextDecoder().decode(raw))
}

// ------------------------------------------------------------------ downloads
export function downloadText(filename: string, text: string, mime = 'text/plain') {
  downloadBlob(filename, new Blob([text], { type: mime }))
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// ------------------------------------------------------------------ formatting
export const fmt = (v: unknown, digits = 2): string => {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'number') {
    if (!isFinite(v)) return String(v)
    if (Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0)) return v.toExponential(digits)
    return Number(v.toFixed(digits)).toString()
  }
  return String(v)
}
export const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(digits)}%`)
export const utcShort = (iso: string) => iso.replace('T', ' ').replace(/(\.\d+)?(Z|\+00:00)?$/, '') + ' UTC'

// ------------------------------------------------------------------ flatten for diffs
export function flatten(obj: any, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (Array.isArray(obj)) {
    if (obj.every((x) => typeof x !== 'object' || x === null)) {
      out[prefix] = JSON.stringify(obj)
    } else {
      obj.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out))
      if (obj.length === 0) out[prefix] = '[]'
    }
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  } else {
    out[prefix] = obj === null || obj === undefined ? '—' : String(obj)
  }
  return out
}

// ------------------------------------------------------------------ presets
export const FORM_FACTORS: Record<string, { mass: number; inertia: Vec3 }> = {
  '1U': { mass: 1.33, inertia: [0.0022, 0.0022, 0.0022] },
  '3U': { mass: 4, inertia: [0.0335, 0.0335, 0.0067] },
  '6U': { mass: 10, inertia: [0.13, 0.1, 0.05] },
  '12U': { mass: 20, inertia: [0.33, 0.27, 0.17] },
}

// box dimensions in metres for the 3D model
export const FORM_DIMS: Record<string, Vec3> = {
  '1U': [0.1, 0.1, 0.1],
  '3U': [0.1, 0.1, 0.34],
  '6U': [0.2, 0.1, 0.34],
  '12U': [0.2, 0.2, 0.34],
  custom: [0.3, 0.3, 0.3],
}

/** Average cross-section of a tumbling body: a quarter of its surface, panels larger than their face taken as deployed. Same as licensing.py. */
export function tumblingArea(sc: Scenario['spacecraft']): number | null {
  const d = { '1U': [0.1, 0.1, 0.1135], '3U': [0.1, 0.1, 0.3405], '6U': [0.2263, 0.1, 0.366], '12U': [0.2263, 0.2263, 0.366] }[sc.form_factor as string]
  if (!d) return null
  const [x, y, z] = d, face = [y * z, x * z, x * y], sides: Record<string, number> = {}, wings = [0, 0, 0]
  for (const p of sc.solar_panels) {
    const n = p.normal_body.map(Math.abs), k = n.indexOf(Math.max(...n)), key = `${k}${p.normal_body[k] > 0}`
    sides[key] = (sides[key] ?? 0) + p.area_m2
    wings[k] = Math.max(wings[k], sides[key] - face[k])
  }
  return Number(((2 * (face[0] + face[1] + face[2]) + 2 * (wings[0] + wings[1] + wings[2])) / 4).toPrecision(2))
}

export const AXES: { label: string; v: Vec3 }[] = [
  { label: '+X', v: [1, 0, 0] }, { label: '−X', v: [-1, 0, 0] },
  { label: '+Y', v: [0, 1, 0] }, { label: '−Y', v: [0, -1, 0] },
  { label: '+Z', v: [0, 0, 1] }, { label: '−Z', v: [0, 0, -1] },
]
export const axisLabel = (v: Vec3) => AXES.find((a) => a.v.every((x, i) => x === v[i]))?.label ?? 'custom'

export const PANEL_PRESETS: { label: string; panels: SolarPanel[] }[] = [
  {
    label: 'Deployable wings (2 × 0.06 m² on +Z)',
    panels: [
      { name: 'wing_1', normal_body: [0, 0, 1], area_m2: 0.06, efficiency: 0.28 },
      { name: 'wing_2', normal_body: [0, 0, 1], area_m2: 0.06, efficiency: 0.28 },
    ],
  },
  {
    label: '3U body-mounted (4 long faces, 0.03 m²)',
    panels: [
      { name: '+X', normal_body: [1, 0, 0], area_m2: 0.03, efficiency: 0.28 },
      { name: '−X', normal_body: [-1, 0, 0], area_m2: 0.03, efficiency: 0.28 },
      { name: '+Y', normal_body: [0, 1, 0], area_m2: 0.03, efficiency: 0.28 },
      { name: '−Y', normal_body: [0, -1, 0], area_m2: 0.03, efficiency: 0.28 },
    ],
  },
  {
    label: '6U body-mounted (2 × 0.066 + 2 × 0.033 m²)',
    panels: [
      { name: '+X', normal_body: [1, 0, 0], area_m2: 0.066, efficiency: 0.29 },
      { name: '−X', normal_body: [-1, 0, 0], area_m2: 0.066, efficiency: 0.29 },
      { name: '+Y', normal_body: [0, 1, 0], area_m2: 0.033, efficiency: 0.29 },
      { name: '−Y', normal_body: [0, -1, 0], area_m2: 0.033, efficiency: 0.29 },
    ],
  },
]

export const STATION_PRESETS: GroundStation[] = [
  { name: 'Chicago (UChicago)', lat_deg: 41.789, lon_deg: -87.6, alt_m: 180, min_elevation_deg: 10 },
  { name: 'Boulder', lat_deg: 40.015, lon_deg: -105.2705, alt_m: 1655, min_elevation_deg: 10 },
  { name: 'Wallops', lat_deg: 37.94, lon_deg: -75.46, alt_m: 10, min_elevation_deg: 10 },
  { name: 'Svalbard', lat_deg: 78.23, lon_deg: 15.39, alt_m: 450, min_elevation_deg: 5 },
  { name: 'Fairbanks', lat_deg: 64.86, lon_deg: -147.85, alt_m: 150, min_elevation_deg: 5 },
  { name: 'Kiruna', lat_deg: 67.86, lon_deg: 20.96, alt_m: 400, min_elevation_deg: 5 },
  { name: 'Hartebeesthoek', lat_deg: -25.89, lon_deg: 27.69, alt_m: 1540, min_elevation_deg: 10 },
  { name: 'Tokyo', lat_deg: 35.68, lon_deg: 139.77, alt_m: 40, min_elevation_deg: 10 },
  { name: 'Santiago', lat_deg: -33.45, lon_deg: -70.67, alt_m: 570, min_elevation_deg: 10 },
  { name: 'McMurdo', lat_deg: -77.85, lon_deg: 166.67, alt_m: 10, min_elevation_deg: 5 },
]

// Same defaults as armaans_basilisk/schema.py (RfLink)
export const DEFAULT_LINK: RfLink = {
  frequency_MHz: 2245, tx_power_W: 1, tx_line_loss_dB: 1, tx_gain_dBi: 6, antenna_axis_body: [0, 0, 1], antenna_beamwidth_deg: 80,
  tx_pointing_loss_dB: 0, polarization_loss_dB: 0.5, atmospheric_loss_dB: null, ionospheric_loss_dB: 0.1, rain_loss_dB: 0, other_loss_dB: 0,
  station_g_over_t_dBK: 10, implementation_loss_dB: 1.5, required_margin_dB: 3, protocol_efficiency: 0.9, occupied_bandwidth_kHz: 2000,
  modes: [{ rate_kbps: 1000, required_ebn0_dB: 4.5 }],
}
// [information bits per symbol, ideal Es/N0 dB], ETSI EN 302 307-1 V1.4.1 table 13 (PER 1e-7, long frames, no pilots):
// QPSK 1/4, 1/2, 3/4; 8PSK 3/4; 16APSK 3/4; 32APSK 3/4
export const DVB_S2: [number, number][] = [
  [0.490243, -2.35], [0.988858, 1.0], [1.487473, 4.03], [2.228124, 7.91], [2.966728, 10.21], [3.703295, 12.73],
]

/** Fill in fields added after a scenario was saved in the browser or shared as a link. */
export function upgradeScenario(s: any) {
  s.targets ??= []
  s.failures ??= []
  s.sweep ??= { axes: [] }
  s.mission ??= {}
  s.spacecraft.attitude.plan ??= []
  s.spacecraft.attitude.slew_rate_deg_s ??= 1
  s.mission = { primary_mission_years: 2, collision_avoidance: false, propulsive_disposal: false, smallest_dimension_cm: 10,
    satellites_in_application: 1, disposal_drag_area_m2: null, ...s.mission }
  s.spacecraft.comms = { enabled: false, downlink_rate_kbps: 9.6, transmitter_power_W: 4, storage_capacity_MB: 1000, initial_storage_MB: 0,
    housekeeping_kbps: 0.5, min_soc: 0, stations: null, acquisition_s: 0, link: null, ...s.spacecraft.comms }
  if (s.spacecraft.comms.link) s.spacecraft.comms.link = { ...DEFAULT_LINK, ...s.spacecraft.comms.link }
  for (const l of s.spacecraft.loads ?? []) { l.min_soc ??= 0; l.data_rate_kbps ??= 0 }
  return s
}

export const DISPERSION_INFO: Record<DispersionParam, string> = {
  'battery.initial_soc': 'Battery charge at the start (0–1).',
  'battery.capacity_Wh': 'Usable battery capacity (Wh) — e.g. cell ageing or tolerance.',
  'panels.efficiency_scale': 'Multiplier on every panel efficiency (1 = nominal).',
  'panels.area_scale': 'Multiplier on every panel area (1 = nominal), e.g. partial deployment.',
  'loads.power_scale': 'Multiplier on every load power (1 = nominal) — power-budget uncertainty.',
  'spacecraft.mass_kg': 'Spacecraft mass (inertia scales with it).',
  'orbit.raan_deg': 'Orbit plane orientation (RAAN), e.g. unknown launch slot. Keplerian orbits only.',
  'orbit.altitude_km': 'Orbit altitude (km), e.g. launch insertion error.',
  'orbit.inclination_deg': 'Inclination (deg). Keplerian orbits only.',
  'orbit.true_anomaly_deg': 'Starting position along the orbit (deg).',
  'orbit.ltan_hours': 'Local time of ascending node (h). Sun-synchronous orbits only.',
  'simulation.start_offset_days': 'Shift the start date by this many days (season / launch date).',
  'attitude.pointing_error_deg': 'A fixed pointing-axis tilt (deg) — attitude knowledge/control error.',
  'payloads.data_rate_scale': 'Multiplier on every payload data rate (1 = nominal).',
  'comms.downlink_rate_kbps': 'Downlink data rate (kbit/s) — radio choice or link margin.',
  'comms.storage_capacity_MB': 'Onboard storage size (MB).',
}

export const DISPERSION_PARAMS = Object.keys(DISPERSION_INFO) as DispersionParam[]

export const deepClone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

/** Immutable update by dotted path, e.g. setPath(s, 'spacecraft.battery.capacity_Wh', 40). */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const copy: any = deepClone(obj)
  const parts = path.split('.')
  let cur = copy
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]]
  cur[parts[parts.length - 1]] = value
  return copy
}
