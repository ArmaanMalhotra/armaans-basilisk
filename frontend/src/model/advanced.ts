// The Advanced form: every setting in settings.json, in the same groups as Simple. This file has no drawing in it, so it can be tested.
// Every change goes through `edit`, which keeps the design consistent: names stay linked, worked-out values follow until someone sets them by hand.
import type { Attitude, Dispersion, Failure, Load, Orbit, Scenario, Vec3 } from '../types'
import { fmtData, fmtEnergy, fmtPower, fmtRate, fmtTime, plural, sig, clock } from '../format'
import { BODIES, CELLS, PAYLOADS, RADIOS, SPREADS, TURN_TOLERANCE_DEG } from './defaults'
import { elements, stateAt } from './estimate'
import { INPUT } from './findings'
import { bodyDims, blockInertia, isPayload, payloadSide, sideOf, wingFlags } from './geometry'
import { clone, DEFAULT_LINK, getPath } from './scenario'
import settings from './settings.json' with { type: 'json' }
import { mainPayload, makeAttitude, makePanels, readSimple, withDerived, writeSimple, type Faces } from './simple'

export type Kind = 'text' | 'longtext' | 'readonly' | 'mono' | 'select' | 'bool' | 'number' | 'integer' | 'percent' | 'rate' | 'bytes' | 'vec3' | 'axis' | 'inertia' | 'datetime' | 'station' | 'stations' | 'link' | 'failure_target' | 'param' | 'numbers'
export interface Setting { path: string; group: string; label: string; eng: string; help: string; kind: Kind; unit?: string; min?: number; max?: number; step?: number; default?: unknown; options?: [string, string][]; fine?: boolean; show?: string; nullable?: boolean }
export const SETTINGS = settings as unknown as Setting[]
export const PARAMS = Object.entries(INPUT).map(([k, v]) => [k, v[0].toUpperCase() + v.slice(1)] as [string, string])

export const MENUS: { id: string; title: string }[] = [
  { id: 'orbit', title: 'Orbit' }, { id: 'body', title: 'Body' }, { id: 'panels', title: 'Solar panels' }, { id: 'pointing', title: 'Pointing' }, { id: 'power', title: 'Power' },
  { id: 'payload', title: 'Payload' }, { id: 'radio', title: 'Radio' }, { id: 'places', title: 'Places' }, { id: 'failures', title: 'Things that go wrong' }, { id: 'sim', title: 'Simulation settings' },
]

// ------------------------------------------------------------------ which settings show
/** `orbit<keplerian>.altitude_km` → `orbit.altitude_km` */
export const realPath = (p: string) => p.replace(/<\w+>/, '')
function rule(r: string, s: Scenario): boolean {
  return r.split('&').every((t) => {
    const no = t.startsWith('!'), [path, want] = t.replace('!', '').split('='), v = getPath(s, path)
    return no !== (want ? want.split('|').includes(String(v)) : !!v)
  })
}
export function applies(e: Setting, s: Scenario): boolean {
  const kind = e.path.match(/^orbit<(\w+)>/)?.[1]
  return (!kind || s.orbit.type === kind) && (!e.show || rule(e.show, s))
}
/** Inside one item of a list, some settings only matter for some choices. */
const DAMAGE = ['panel_degradation', 'battery_capacity_loss']
export function itemApplies(list: string, key: string, item: any): boolean {
  if (list === 'failures') return key === 'fraction' ? DAMAGE.includes(item.type) : key === 'target' ? !['battery_capacity_loss', 'transmitter_failure'].includes(item.type) : true
  if (list === 'monte_carlo.dispersions') return key === 'mean' || key === 'sigma' ? item.distribution === 'normal' : key === 'low' || key === 'high' ? item.distribution === 'uniform' : true
  return true
}
/** What a failure can happen to. */
export const failureTargets = (s: Scenario, f: Failure): string[] =>
  (f.type.startsWith('panel') ? s.spacecraft.solar_panels : f.type.startsWith('load') ? s.spacecraft.loads : f.type === 'station_outage' ? s.ground_stations : []).map((x) => x.name)

// ------------------------------------------------------------------ short lists
export interface ListSpec { path: string; add: string | null; max?: number; has?: (x: any) => boolean; name: (x: any, s: Scenario) => string; what: (x: any, s: Scenario) => string; make: (s: Scenario) => unknown; none?: string }
const free = (base: string, taken: string[]) => { let n = base, i = 2; while (taken.includes(n)) n = `${base} ${i++}`; return n }
const option = (path: string, v: unknown) => SETTINGS.find((e) => e.path === path)?.options?.find(([k]) => k === v)?.[1] ?? 'Not set'
const low = (t: string) => t[0].toLowerCase() + t.slice(1)
const sideName = (v: Vec3 | null | undefined) => sideOf(v)?.label ?? (v ? 'Slanted' : 'Not set')
const names = (xs: { name: string }[]) => xs.map((x) => x.name)
const deg = (g: { lat_deg: number; lon_deg: number }) => `${sig(Math.abs(g.lat_deg))}° ${g.lat_deg < 0 ? 'S' : 'N'}, ${sig(Math.abs(g.lon_deg))}° ${g.lon_deg < 0 ? 'W' : 'E'}`
const usual = (s: Scenario): Dispersion => { const p = PARAMS.find(([k]) => !s.monte_carlo.dispersions.some((d) => d.parameter === k) && fits(s, k))?.[0] ?? PARAMS[0][0]; return spread(s, p) }

export const LISTS: Record<string, ListSpec[]> = {
  panels: [{ path: 'spacecraft.solar_panels', add: 'Add a panel', none: 'No panels. It runs on its battery only.', name: (p) => p.name, what: (p) => `${sig(p.area_m2)} m², faces ${low(sideName(p.normal_body))}`,
    make: (s) => ({ ...(s.spacecraft.solar_panels.at(-1) ?? { ...makePanels(s, 'two', 2 * BODIES['1U'].area[0], CELLS.high.efficiency)[0] }), name: free('panel', names(s.spacecraft.solar_panels)) }) }],
  pointing: [{ path: 'spacecraft.attitude.plan', add: 'Add a turn', max: 2, none: 'It never turns away.', name: (r) => option('spacecraft.attitude.plan[].when', r.when), what: (r) => `Aims its ${low(sideName(r.axis_body))} side, within ${sig(r.tolerance_deg)}°`,
    make: (s) => { const when = s.spacecraft.attitude.plan.some((r) => r.when === 'ground_pass') ? 'target_access' : 'ground_pass', p = mainPayload(s); return { when, axis_body: p ? payloadSide(s.spacecraft, p) : [0, 0, -1], tolerance_deg: TURN_TOLERANCE_DEG[when] } } }],
  power: [{ path: 'spacecraft.loads', add: 'Add a power user', has: (l) => !isPayload(l), none: 'Nothing uses power all the time.', name: (l) => l.name, what: (l) => `${fmtPower(l.power_W)}, ${low(option('spacecraft.loads[].when', l.when))}`,
    make: (s) => ({ name: free('equipment', names(s.spacecraft.loads)), power_W: 1, when: 'always', min_soc: 0, data_rate_kbps: 0, payload_type: null, mounted_on_body: null }) }],
  payload: [{ path: 'spacecraft.loads', add: 'Add a payload', has: isPayload, none: 'No payload.', name: (l) => l.name, what: (l) => `${option('spacecraft.loads[].payload_type', l.payload_type)}, ${fmtPower(l.power_W)}${l.data_rate_kbps ? `, ${fmtRate(l.data_rate_kbps)}` : ''}`,
    make: (s): Load => ({ name: free('sensor', names(s.spacecraft.loads)), power_W: PAYLOADS.sensor.power[0], data_rate_kbps: PAYLOADS.sensor.kbps[0], when: 'always', min_soc: 0, payload_type: 'sensor', mounted_on_body: [0, 0, -1] }) }],
  radio: [{ path: 'spacecraft.comms.link.modes', add: 'Add a speed', name: (m) => fmtRate(m.rate_kbps), what: (m) => `Needs ${sig(m.required_ebn0_dB)} dB`, make: (s) => ({ ...(s.spacecraft.comms.link?.modes.at(-1) ?? DEFAULT_LINK.modes[0]) }) }],
  places: [{ path: 'ground_stations', add: null, name: (g) => g.name, what: deg, make: () => null }, { path: 'targets', add: null, name: (g) => g.name, what: deg, make: () => null }],
  failures: [{ path: 'failures', add: 'Add something that goes wrong', none: 'Nothing goes wrong. Add a failure here, then see what it does in View.', name: (f) => option('failures[].type', f.type), what: (f, s) => `${f.target ?? (itemApplies('failures', 'target', f) && failureTargets(s, f).length > 1 ? 'All of them' : '')}${f.target || (itemApplies('failures', 'target', f) && failureTargets(s, f).length > 1) ? ', ' : ''}from ${sig(f.start_hours)} h${f.end_hours === null ? '' : ` to ${sig(f.end_hours)} h`}`.replace(/^f/, 'F'),
    make: (s): Failure => ({ type: s.spacecraft.solar_panels.length ? 'panel_failure' : 'battery_capacity_loss', target: s.spacecraft.solar_panels[0]?.name ?? null, start_hours: 0, end_hours: null, fraction: 0.3 }) }],
  sim: [{ path: 'monte_carlo.dispersions', add: 'Add something that varies', none: 'Usual build and launch errors are used.', name: (d) => PARAMS.find(([k]) => k === d.parameter)?.[1] ?? d.parameter, what: (d) => (d.distribution === 'normal' ? `Typical error ${d.sigma === null ? 'not set' : sig(d.sigma)}` : `From ${d.low ?? '?'} to ${d.high ?? '?'}`), make: usual },
    { path: 'sweep.axes', add: 'Add a setting to step through', max: 2, name: (a) => PARAMS.find(([k]) => k === a.parameter)?.[1] ?? a.parameter, what: (a) => a.values.map((x: number) => sig(x)).join(', '),
      make: (s) => { const p = PARAMS.find(([k]) => !s.sweep.axes.some((a) => a.parameter === k) && fits(s, k))![0], v = nominal(s, p), x = spread(s, p), k = x.sigma === null ? 0 : 2 * x.sigma; return { parameter: p, values: [...new Set([x.low ?? v - k, v, x.high ?? v + k].map((y) => Number(y.toPrecision(4))))] } } }],
}
export const LIST_TITLES: Record<string, string> = {
  'spacecraft.loads': 'What uses power', 'spacecraft.attitude.plan': 'Turns to', 'spacecraft.comms.link.modes': 'Speeds it can use', ground_stations: 'Ground stations', targets: 'Targets',
  'monte_carlo.dispersions': 'What varies between random runs', 'sweep.axes': 'Step through values',
}

// ------------------------------------------------------------------ random runs
const fits = (s: Scenario, p: string) => (p.startsWith('orbit.') ? p.slice(6) in s.orbit && (s.orbit as any)[p.slice(6)] !== null : p.startsWith('comms.') ? s.spacecraft.comms.enabled : true)
/** The design's own value for something that can vary. Scales are 1, offsets are 0. */
export function nominal(s: Scenario, p: string): number {
  if (p.endsWith('_scale')) return 1
  if (p === 'simulation.start_offset_days' || p === 'attitude.pointing_error_deg') return 0
  return getPath(s, p.startsWith('orbit.') || p.startsWith('spacecraft.') ? p : `spacecraft.${p}`) ?? 0
}
export function spread(s: Scenario, p: string): Dispersion {
  const [size, relative] = SPREADS[p], v = nominal(s, p)
  if (p === 'battery.initial_soc') return { parameter: p, distribution: 'uniform', mean: null, sigma: null, low: Number(Math.max(0, v - size).toFixed(3)), high: Number(Math.min(1, v + size).toFixed(3)) }
  return { parameter: p as Dispersion['parameter'], distribution: 'normal', mean: null, sigma: Number((relative ? size * v : size).toPrecision(3)), low: null, high: null }
}

// ------------------------------------------------------------------ changes
function newOrbit(s: Scenario, type: Orbit['type']): Orbit {
  const el = elements(s), D = 180 / Math.PI, turn = (x: number) => Number((((x * D) % 360 + 360) % 360).toFixed(3)), ok = Number.isFinite(el.a)
  const alt = 'altitude_km' in s.orbit && s.orbit.altitude_km ? s.orbit.altitude_km : ok ? Number((el.a / 1000 - 6378.137).toFixed(1)) : 550
  if (type === 'sun_synchronous') return { type, altitude_km: alt, ltan_hours: 10.5, true_anomaly_deg: 0 }
  if (type === 'tle') return { type, line1: '', line2: '', name: null, note: '' }
  if (type === 'state_vector' && ok) { const { r, v } = stateAt(s); return { type, epoch_utc: s.simulation.start_utc, frame: 'EME2000', position_m: r.map((x) => Math.round(x)) as Vec3, velocity_m_s: v.map((x) => Number(x.toFixed(3))) as Vec3 } }
  return { type: 'keplerian', altitude_km: alt, semi_major_axis_km: null, eccentricity: ok && el.e > 0.002 ? Number(el.e.toFixed(5)) : 0, inclination_deg: ok ? turn(el.i) : 51.6, raan_deg: ok ? turn(el.raan) : 0, arg_perigee_deg: ok && el.e > 0.002 ? turn(el.argp) : 0, true_anomaly_deg: 0 }
}
/** Follow a rename everywhere the old name is used. */
function rename(d: Scenario, list: string, was: string, now: string) {
  const c = d.spacecraft.comms, a = d.spacecraft.attitude
  if (list === 'ground_stations') { if (c.stations) c.stations = c.stations.map((n) => (n === was ? now : n)); if (a.target_station === was) a.target_station = now }
  const kinds = { 'spacecraft.solar_panels': 'panel', 'spacecraft.loads': 'load', ground_stations: 'station' }[list]
  for (const f of d.failures) if (kinds && f.type.startsWith(kinds) && f.target === was) f.target = now
}
const put = (d: any, path: string, v: unknown) => { const k = path.split('.'), last = k.pop()!; k.reduce((o, p) => o[p], d)[last] = v }
/** Which worked-out values this change is itself setting by hand. */
const byHand = (path: string) => ({ inertia: path.startsWith('spacecraft.inertia'), drag: path === 'environment.drag_area_m2', faces: path.startsWith('spacecraft.attitude') })

/** The design with one setting changed. `path` has list positions in it, e.g. spacecraft.loads.1.power_W */
export function edit(s: Scenario, path: string, value: any): Scenario {
  if (path === 'spacecraft.form_factor') return value === 'custom' ? withDerived(s, (d) => { d.spacecraft.dimensions_m = [...bodyDims(s.spacecraft)] as Vec3; d.spacecraft.form_factor = 'custom' }) : writeSimple(s, 'size', value)
  if (path === 'orbit.type') return withDerived(s, (d) => { d.orbit = newOrbit(s, value) })
  return withDerived(s, (d) => {
    if (path === 'spacecraft.comms.link') { d.spacecraft.comms.link = value ? clone(DEFAULT_LINK) : null; return }
    if (path === 'spacecraft.attitude.mode') {
      const easy = ({ sun_pointing: 'sun', nadir_pointing: 'earth', tumbling: 'tumbling' } as Record<string, Faces>)[value]
      if (easy && !readSimple(s).faces.custom) Object.assign(d.spacecraft.attitude, makeAttitude(d, easy))
      d.spacecraft.attitude.mode = value as Attitude['mode']
      if (value === 'tumbling') { d.spacecraft.attitude.plan = []; d.spacecraft.attitude.control = 'ideal' }
      return
    }
    const m = path.match(/^(.+)\.(\d+)\.(\w+)$/)
    if (m?.[3] === 'name') rename(d, m[1], getPath(d, path), value)
    put(d, path, value)
    if (path === 'spacecraft.attitude.control' && value === 'reaction_wheels') d.simulation.step_s = Math.min(1, d.simulation.step_s)
    if (m?.[1] === 'failures' && m[3] === 'type') { const f = d.failures[Number(m[2])]; if (f.target && !failureTargets(d, f).includes(f.target)) f.target = null }
    if (m && m[3] === 'parameter' && m[1] === 'monte_carlo.dispersions') d.monte_carlo.dispersions[Number(m[2])] = spread(d, value)
    if (m && m[3] === 'distribution') { const x = d.monte_carlo.dispersions[Number(m[2])], v = x.mean ?? nominal(d, x.parameter), k = x.sigma ?? ((x.high ?? 0) - (x.low ?? 0)) / 2; Object.assign(x, value === 'uniform' ? { mean: null, sigma: null, low: Number((v - k).toPrecision(4)), high: Number((v + k).toPrecision(4)) } : { mean: null, sigma: Number(k.toPrecision(3)), low: null, high: null }) }
  }, byHand(path))
}
export const addTo = (s: Scenario, l: ListSpec): Scenario => withDerived(s, (d) => { getPath(d, l.path).push(l.make(s)) }, byHand(l.path))
export const removeFrom = (s: Scenario, l: ListSpec, i: number): Scenario => withDerived(s, (d) => { getPath(d, l.path).splice(i, 1) }, byHand(l.path))
export const moveFirst = (s: Scenario, l: ListSpec, i: number): Scenario => withDerived(s, (d) => { const xs = getPath(d, l.path); xs.unshift(...xs.splice(i, 1)) }, byHand(l.path))
/** Whether the turning numbers are still the ones worked out from size and mass. */
export const inertiaIsAuto = (s: Scenario) => { const w = blockInertia(s.spacecraft.mass_kg, bodyDims(s.spacecraft)); return s.spacecraft.inertia_kg_m2.every((r, i) => Math.abs(r[i] - w[i][i]) <= 0.03 * w[i][i]) }
export const autoInertia = (s: Scenario): Scenario => { const d = clone(s); d.spacecraft.inertia_kg_m2 = blockInertia(d.spacecraft.mass_kg, bodyDims(d.spacecraft)); return d }

// ------------------------------------------------------------------ one line about what is inside each menu
export function summary(id: string, s: Scenario): string {
  const sp = s.spacecraft, o = s.orbit, c = sp.comms, a = sp.attitude, join = (xs: (string | false | null | undefined)[]) => { const t = xs.filter(Boolean).join(', '); return t[0].toUpperCase() + t.slice(1) }
  switch (id) {
    case 'orbit':
      if (o.type === 'tle') return o.name ? `Copied from ${o.name}` : 'Copied from a real satellite'
      if (o.type === 'state_vector') return 'From a position and a speed'
      return o.type === 'sun_synchronous' ? `${sig(o.altitude_km)} km, passes over at ${clock(o.ltan_hours)} each day` : join([o.semi_major_axis_km ? `${sig(o.semi_major_axis_km, 5)} km from the Earth's centre` : `${sig(o.altitude_km ?? 0)} km`, `${sig(o.inclination_deg)}° to the equator`, o.eccentricity > 0.002 && 'stretched'])
    case 'body': return join([sp.form_factor === 'custom' ? 'custom size' : BODIES[sp.form_factor].label, `${sig(sp.mass_kg)} kg`, bodyDims(sp).map((x) => (Math.max(...bodyDims(sp)) >= 1 ? sig(x) : sig(x * 100))).join(' × ') + (Math.max(...bodyDims(sp)) >= 1 ? ' m' : ' cm')])
    case 'panels': {
      const ps = sp.solar_panels, r = readSimple(s), wings = wingFlags(sp).filter(Boolean).length
      if (!ps.length) return 'None'
      const best = Math.max(...ps.map((q) => ps.reduce((w, p) => w + p.area_m2 * p.efficiency * FLUX * Math.max(0, dotUnit(p.normal_body, q.normal_body)), 0)))
      return join([!r.layout.custom ? { body: 'panels on the body', two: 'two wings', four: 'four wings' }[r.layout.value] : wings ? `${plural(ps.length, 'panel')}, ${wings} of them ${wings === 1 ? 'a wing' : 'wings'}` : plural(ps.length, 'panel'), `${sig(ps.reduce((t, p) => t + p.area_m2, 0))} m²`, `up to ${fmtPower(best)}`])
    }
    case 'pointing': {
      const to = a.plan.map((r) => (r.when === 'ground_pass' ? 'stations' : 'targets'))
      return join([{ sun_pointing: 'faces the Sun', nadir_pointing: 'faces the Earth', ground_station_tracking: `follows ${a.target_station ?? s.ground_stations[0]?.name ?? 'a ground station'}`, inertial: 'fixed against the stars', tumbling: 'tumbles freely' }[a.mode], to.length > 0 && `turns to ${to.join(' and ')}`, a.control === 'reaction_wheels' && 'reaction wheels'])
    }
    case 'power': { const on = sp.loads.filter((l) => !isPayload(l) && l.when === 'always').reduce((t, l) => t + l.power_W, 0), more = sp.loads.filter((l) => !isPayload(l) && l.when !== 'always').length; return join([`${fmtEnergy(sp.battery.capacity_Wh)} battery`, `${fmtPower(on)} always on`, more > 0 && `${more} more at times`]) }
    case 'payload': { const ps = sp.loads.filter(isPayload), p = ps[0]; return !p ? 'None' : ps.length > 1 ? join([plural(ps.length, 'payload'), names(ps).join(' and ')]) : join([PAYLOADS[p.payload_type!].label, `on the ${low(sideName(payloadSide(sp, p)))}`, fmtPower(p.power_W), p.data_rate_kbps > 0 && fmtRate(p.data_rate_kbps)]) }
    case 'radio': return !c.enabled ? 'Not used' : join([c.band ? RADIOS[c.band].label : 'radio', c.link ? 'speed from signal strength' : fmtRate(c.downlink_rate_kbps), `${fmtData(c.storage_capacity_MB)} storage`])
    case 'places': return join([plural(s.ground_stations.length, 'ground station'), plural(s.targets.length, 'target')])
    case 'failures': return !s.failures.length ? 'Nothing' : s.failures.length === 1 ? option('failures[].type', s.failures[0].type) : `${s.failures.length} things`
    default: return join([fmtTime(s.simulation.duration_hours), `from ${new Date(s.simulation.start_utc).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`, s.environment.drag ? 'air drag on' : 'air drag off'])
  }
}
const FLUX = 1361
const dotUnit = (a: Vec3, b: Vec3) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b) || 1)
