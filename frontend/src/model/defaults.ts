// Every value the Simple form fills in for you, with where it comes from. Nothing else in the app invents a number.
import type { Band, FormFactor, LoadWhen, PayloadType, PowerLosses, Vec3 } from '../types'

export interface BodySize { label: string; dims: Vec3; mass: number; massLimit: number; area: [number, number, number]; battery: [number, number, number]; source: string }

const CDS = 'CubeSat Design Specification rev. 14.1 (Cal Poly, 2022): size, and 2 kg per unit as the usual limit'
/** dims in m along x, y, z. mass = usual mass, massLimit = usual launch limit, kg. area (m²) and battery (Wh) = [slider start, typical, slider end]. */
export const BODIES: Record<Exclude<FormFactor, 'custom'>, BodySize> = {
  '1U': { label: '1U', dims: [0.1, 0.1, 0.1135], mass: 1.3, massLimit: 2, area: [0.01, 0.04, 0.12], battery: [5, 10, 40], source: CDS },
  '3U': { label: '3U', dims: [0.1, 0.1, 0.3405], mass: 4, massLimit: 6, area: [0.02, 0.12, 0.3], battery: [10, 40, 120], source: CDS },
  '6U': { label: '6U', dims: [0.2263, 0.1, 0.366], mass: 10, massLimit: 12, area: [0.05, 0.2, 0.5], battery: [20, 77, 250], source: CDS },
  '12U': { label: '12U', dims: [0.2263, 0.2263, 0.366], mass: 20, massLimit: 24, area: [0.05, 0.36, 1], battery: [40, 150, 500], source: CDS },
  '16U': { label: '16U', dims: [0.2263, 0.2263, 0.454], mass: 27, massLimit: 40, area: [0.1, 0.5, 1.4], battery: [40, 200, 700], source: '454 mm rails and 40 kg limit: KosmoLab 16U deployer' },
  '50kg': { label: 'About 50 kg', dims: [0.55, 0.67, 0.86], mass: 50, massLimit: 60, area: [0.2, 1, 5], battery: [100, 400, 1500], source: 'BlackSky Global-1 to 4: 55 × 67 × 86 cm (FCC filing SAT-MOD-20190314-00015), 56 kg (eoPortal)' },
  '100kg': { label: 'About 100 kg', dims: [0.6, 0.6, 0.95], mass: 100, massLimit: 120, area: [0.5, 2, 12], battery: [200, 1000, 3000], source: 'SkySat-C: 60 × 60 × 95 cm, 110 to 120 kg (ESA Earth Online, eoPortal)' },
  '200kg': { label: 'About 200 kg', dims: [0.61, 0.71, 0.965], mass: 180, massLimit: 200, area: [0.5, 3, 16], battery: [300, 1500, 5000], source: 'ESPA secondary-payload envelope: 24 × 28 × 38 in, 181 kg' },
}
// Slider ranges are design choices. So is the warning: above 3 times the body's own surface, folded wings are hard to fit for launch.
export const AREA_WARN_RATIO = 3

export const CELLS = {
  standard: { label: 'Standard silicon', efficiency: 0.18, source: 'About 20% cells (NASA State-of-the-Art Small Spacecraft 2024, ch. 3), 90% of the panel covered' },
  high: { label: 'High efficiency', efficiency: 0.28, source: '30% triple-junction cells (AzurSpace 3G30), 93% covered' },
  best: { label: 'Best available', efficiency: 0.3, source: 'Over 32% multi-junction cells (NASA State-of-the-Art 2024, ch. 3), 93% covered' },
} as const
export type Cell = keyof typeof CELLS

// Wertz & Larson, Space Mission Analysis and Design, 3rd ed., section 11.4: 0.85 of panel power reaches the equipment by day, 0.65 through the battery.
export const TEXTBOOK_LOSSES: PowerLosses = { array_to_bus: 0.85, battery_charge: 0.875, battery_discharge: 0.875 }

export interface PayloadPreset { label: string; power: [number, number]; kbps: [number, number]; when: LoadWhen; source: string }
/** power (W) and kbps are [up to 16U, larger bodies]. */
export const PAYLOADS: Record<PayloadType, PayloadPreset> = {
  camera: { label: 'Camera', power: [6, 40], kbps: [80000, 400000], when: 'target_access', source: 'Power: Simera Sense MultiScape100, 5.8 W imaging. Data rate: design choice for a compressed multispectral line scanner' },
  radar: { label: 'Radar', power: [100, 1200], kbps: [100000, 400000], when: 'target_access', source: 'Power: X-band radars for 100 kg satellites give off 700 to 1000 W of heat at 30 to 40% efficiency (Open Source Satellite SAR CONOPs, 2021). Data rate: design choice' },
  radio: { label: 'Radio', power: [5, 60], kbps: [50, 1000], when: 'always', source: 'Design choice: a small receiver or relay' },
  laser: { label: 'Laser link', power: [8.5, 60], kbps: [0, 0], when: 'ground_pass', source: 'Power: TESAT CubeLCT 8.5 W; TBIRD 60 to 100 W' },
  sensor: { label: 'Sensor', power: [2, 20], kbps: [5, 50], when: 'always', source: 'Design choice: a small always-on instrument' },
}

export interface RadioPreset { label: string; kbps: number; power: number; beam_deg: number; source: string }
/** beam_deg = width of the beam drawn when there is no signal calculation. */
export const RADIOS: Record<Band, RadioPreset> = {
  uhf: { label: 'UHF', kbps: 9.6, power: 3, beam_deg: 150, source: 'GomSpace AX100: 9.6 kbit/s common rate, about 2.6 to 2.8 W while sending. A rod antenna sends almost everywhere' },
  s_band: { label: 'S-band', kbps: 4000, power: 13, beam_deg: 80, source: 'ISISPACE S-band transmitter: up to 4.3 Mbit/s, 13 W. One patch antenna' },
  x_band: { label: 'X-band', kbps: 100000, power: 12, beam_deg: 20, source: 'Syrlinks EWC27: up to 140 Mbit/s, 12 W. A small patch array or dish' },
}

/** Faster than this is unusual for a small satellite's radio in that band, kbit/s. The fix finder in insight.py stops at the same speeds. */
export const FAST_KBPS: Record<Band, number> = { uhf: 100, s_band: 20000, x_band: 1e6 }
export const LIGHT_RATIO = 0.25  // under a quarter of the usual launch limit is lighter than anything flown at that size

export const ORBITS = {
  same_time: { label: 'Same time each day', eng: 'sun-synchronous', inclination: null },
  station: { label: 'Like the space station', eng: '51.6°', inclination: 51.6 },
  poles: { label: 'Over the poles', eng: '90°', inclination: 90 },
  custom: { label: 'Custom angle', eng: 'inclination', inclination: null },
} as const
export type OrbitChoice = keyof typeof ORBITS

export const STORAGE_MB = { small: 16000, large: 256000 }  // design choice: 16 GB flash on a CubeSat, 256 GB on a larger satellite
export const HOUSEKEEPING_KBPS = 1  // design choice: about 10 MB a day of temperatures, voltages and logs
export const TARGET_SUN_DEG = 15  // cameras need daylight; 15° is a common lower limit for optical imaging
export const TARGET_ELEVATION_DEG = 45  // looking up to about 40° away from straight down
export const TURN_TOLERANCE_DEG = { target_access: 2, ground_pass: 5 } as const
export const MARGINS = {
  power: 1.15,        // good: 15% more power than used. Tight: any surplus
  data: 1.2,          // good: contacts could carry 20% more than is made. Tight: any surplus
  dipGood: 0.4,       // good: the battery loses under 40% in shadow, a usual limit for years of low-orbit cycles (SMAD section 11.4)
  dipTight: 0.6,
  mass: 0.9,          // good: under 90% of the usual launch limit
}
/** Bigger than a CubeSat: half a metre or more on its longest side. */
export const isLarge = (s: { form_factor: FormFactor; dimensions_m?: number[] | null }) => (s.form_factor === 'custom' ? Math.max(0, ...(s.dimensions_m ?? [])) >= 0.5 : ['50kg', '100kg', '200kg'].includes(s.form_factor))

/** [size, whether it is a share of the design's own value] of the usual error in each setting. The ones insight.py uses by itself are the same there. Design choices: what a first build usually misses its data sheet by. */
export const SPREADS: Record<string, [number, boolean]> = {
  'battery.initial_soc': [0.1, false], 'battery.capacity_Wh': [0.03, true], 'panels.efficiency_scale': [0.03, false], 'panels.area_scale': [0.02, false], 'loads.power_scale': [0.05, false], 'spacecraft.mass_kg': [0.03, true],
  'orbit.raan_deg': [1, false], 'orbit.altitude_km': [5, false], 'orbit.inclination_deg': [0.1, false], 'orbit.true_anomaly_deg': [10, false], 'orbit.ltan_hours': [0.25, false], 'simulation.start_offset_days': [30, false],
  'attitude.pointing_error_deg': [1, false], 'payloads.data_rate_scale': [0.05, false], 'comms.downlink_rate_kbps': [0.05, true], 'comms.storage_capacity_MB': [0.05, true],
}
