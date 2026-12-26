// Opening designs: fill in settings that did not exist when a file was saved.
import type { RfLink, Scenario } from '../types'
import settings from './settings.json' with { type: 'json' }

/** Same values as RfLink in armaans_basilisk/schema.py. */
export const DEFAULT_LINK: RfLink = {
  frequency_MHz: 2245, tx_power_W: 1, tx_line_loss_dB: 1, tx_gain_dBi: 6, antenna_axis_body: [0, 0, 1], antenna_beamwidth_deg: 80,
  tx_pointing_loss_dB: 0, polarization_loss_dB: 0.5, atmospheric_loss_dB: null, ionospheric_loss_dB: 0.1, rain_loss_dB: 0, other_loss_dB: 0,
  station_g_over_t_dBK: 10, implementation_loss_dB: 1.5, required_margin_dB: 3, protocol_efficiency: 0.9, occupied_bandwidth_kHz: 2000,
  modes: [{ rate_kbps: 1000, required_ebn0_dB: 4.5 }],
}

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

interface Entry { path: string; default?: unknown }
/** Lists a file may leave out, with what the engine puts there. Everything else comes from the registry, which is checked against the schema. */
const LISTS: Record<string, unknown[]> = {
  'spacecraft.solar_panels': [{ name: 'panel', area_m2: 0.06 }], 'spacecraft.loads': [{ name: 'bus', power_W: 2 }], 'spacecraft.attitude.plan': [],
  ground_stations: [], targets: [], failures: [], 'monte_carlo.dispersions': [], 'sweep.axes': [],
}
/** Fill in every setting a file leaves out with the engine's own default, so the file means the same as before. */
export function upgradeScenario(input: unknown): Scenario {
  const s = input as any
  s.orbit ??= { type: 'keplerian' }
  if (s.orbit.type === 'keplerian' && s.orbit.semi_major_axis_km && s.orbit.altitude_km === undefined) s.orbit.altitude_km = null
  const parent = (path: string[]) => path.reduce((o, k) => (o[k] ??= {}), s)
  for (const [path, value] of Object.entries(LISTS)) { const k = path.split('.'), last = k.pop()!; parent(k)[last] ??= clone(value) }
  for (const e of settings as Entry[]) {
    if (e.default === undefined) continue
    let where: any[] = [s]
    const parts = e.path.split('.'), last = parts.pop()!
    for (const p of parts) {
      const list = p.endsWith('[]'), [, name, type] = p.match(/^(\w+)(?:<(\w+)>)?/)!
      where = where.flatMap((o) => {
        if (name === 'link' && !o.link) return []
        const next = (o[name] ??= {})
        return type && next.type !== type ? [] : list ? next : [next]
      })
    }
    for (const o of where) if (o[last] === undefined) o[last] = clone(e.default)
  }
  return s as Scenario
}

/** What a design asks for that only the engine on a computer can do. The copy that runs in the browser leaves these out (lite.py). */
export function needsComputer(s: Scenario): string | null {
  if (s.spacecraft.attitude.control === 'reaction_wheels' && s.spacecraft.attitude.mode !== 'tumbling') return 'reaction wheels'
  return s.environment.gravity === 'spherical_harmonics' ? 'a full gravity map' : null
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
