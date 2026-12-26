// The Simple form: about 20 inputs that read from and write to the full design.
// Reading: each input gives its value, or `custom` when Advanced holds something Simple cannot show.
// Writing: changes only what that input stands for, plus settings that were still at their worked-out value.
import type { Attitude, Band, FormFactor, GroundStation, KeplerianOrbit, Load, LoadWhen, PayloadType, Scenario, SolarPanel, Target, Vec3 } from '../types'
import { BODIES, CELLS, HOUSEKEEPING_KBPS, ORBITS, PAYLOADS, RADIOS, STORAGE_MB, TURN_TOLERANCE_DEG, isLarge, type Cell, type OrbitChoice } from './defaults'
import { outOfRange } from './limits'
import { axisVec, blockInertia, bodyDims, faceArea, isPayload, payloadSide, same, side, tumblingArea, wingFlags } from './geometry'

export type Layout = 'body' | 'one' | 'two' | 'four'
const WINGS: Record<Exclude<Layout, 'body'>, number> = { one: 1, two: 2, four: 4 }
export type Faces = 'sun' | 'earth' | 'tumbling'
export interface SimpleValues {
  altitude: number; orbit: OrbitChoice; ltan: number; inclination: number
  size: FormFactor; mass: number
  layout: Layout; area: number; cell: Cell
  faces: Faces
  battery: number; always: number
  payload: PayloadType | 'none'; payloadSide: Vec3; payloadPower: number; payloadRate: number; payloadWhen: LoadWhen
  band: Band; speed: number; txPower: number; storage: number
  stations: GroundStation[]; targets: Target[]
}
export type SimpleKey = keyof SimpleValues
export type SimpleRead = { [K in SimpleKey]: { value: SimpleValues[K]; custom: boolean } }

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1e-9, Math.abs(a), Math.abs(b))
const AREA_PLACES = 1e5
const round = (x: number) => Math.round(x * AREA_PLACES) / AREA_PLACES
const fine = (x: number) => Math.round(x * AREA_PLACES * 10) / (AREA_PLACES * 10)  // one place more for each panel, so the panels add up to the total that was typed

// ------------------------------------------------------------------ worked-out values
const sidesForBody = (s: Scenario): Vec3[] => {
  const taken = mainPayload(s) ? payloadSide(s.spacecraft, mainPayload(s)!) : null
  return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]].filter((v) => !taken || !same(v as Vec3, axisVec(...side(taken)))) as Vec3[]
}
/** The most cells that fit on the body itself: 85% of each free side. */
export const bodyAreaLimit = (s: Scenario) => { const d = bodyDims(s.spacecraft); return round(0.85 * sidesForBody(s).reduce((a, v) => a + faceArea(d, side(v)[0]), 0)) }

export function makePanels(s: Scenario, layout: Layout, area: number, efficiency: number): SolarPanel[] {
  if (layout !== 'body') {
    const n = WINGS[layout]
    return Array.from({ length: n }, (_, i) => ({ name: n === 1 ? 'wing' : `wing ${i + 1}`, normal_body: [0, 0, 1] as Vec3, area_m2: fine(area / n), efficiency, mount: 'wing' as const }))
  }
  const d = bodyDims(s.spacecraft), sides = sidesForBody(s), total = sides.reduce((a, v) => a + faceArea(d, side(v)[0]), 0)
  const NAMES: Record<string, string> = { '1,0,0': 'front', '-1,0,0': 'back', '0,1,0': 'left', '0,-1,0': 'right', '0,0,1': 'top' }
  return sides.map((v) => ({ name: `${NAMES[v.join()]} panel`, normal_body: v, area_m2: fine(area * faceArea(d, side(v)[0]) / total), efficiency, mount: 'body' as const }))
}
const keepNames = (s: Scenario, made: SolarPanel[]) => made.map((p) => { const q = s.spacecraft.solar_panels.find((x) => same(x.normal_body, p.normal_body)); return q ? { ...p, name: q.name, mount: q.mount } : p })
/** The same, keeping the name and drawing of every panel that is still there. */
function remakePanels(s: Scenario, layout: Layout, area: number, efficiency: number): SolarPanel[] {
  const old = s.spacecraft.solar_panels, was = readLayout(s)
  if (was.custom || was.layout !== layout) return makePanels(s, layout, area, efficiency)
  const made = makePanels(s, layout, area, efficiency)
  return layout === 'body' ? keepNames(s, made) : made.map((p, i) => { const q = old[i]; return q ? { ...p, name: q.name, mount: q.mount } : p })
}
const totalArea = (s: Scenario) => round(s.spacecraft.solar_panels.reduce((a, p) => a + p.area_m2, 0))

function readLayout(s: Scenario): { layout: Layout; custom: boolean } {
  const ps = s.spacecraft.solar_panels
  if (!ps.length) return { layout: 'two', custom: true }
  const wings = wingFlags(s.spacecraft), all = wings.every(Boolean), none = !wings.some(Boolean)
  if (!ps.every((p) => near(p.efficiency, ps[0].efficiency, 1e-4))) return { layout: all ? 'two' : 'body', custom: true }  // each panel has its own cells
  const oneWay = ps.every((p) => same(p.normal_body, ps[0].normal_body) && near(p.area_m2, ps[0].area_m2))
  const wingLayout = (Object.keys(WINGS) as (keyof typeof WINGS)[]).find((k) => WINGS[k] === ps.length)
  if (all && oneWay && wingLayout) return { layout: wingLayout, custom: !same(ps[0].normal_body, [0, 0, 1]) }
  if (none) {
    const want = makePanels(s, 'body', totalArea(s), ps[0].efficiency)
    const fits = want.length === ps.length && want.every((w) => ps.some((p) => same(p.normal_body, w.normal_body) && near(p.area_m2, w.area_m2, 0.02)))
    return { layout: 'body', custom: !fits }
  }
  return { layout: 'two', custom: true }
}

/** Facing the Sun: the wings' side, or the largest side with cells on it. */
function sunAxis(s: Scenario): Vec3 {
  const ps = s.spacecraft.solar_panels
  if (!ps.length) return [0, 0, 1]
  const best = ps.reduce((m, p) => (p.area_m2 > m.area_m2 * 1.001 ? p : m), ps[0])
  return best.normal_body
}
export const mainPayload = (s: Scenario): Load | undefined => s.spacecraft.loads.find(isPayload)

/** The pointing that goes with "faces the Sun / the Earth / nothing" for this design. */
export function makeAttitude(s: Scenario, faces: Faces): Partial<Attitude> {
  const p = mainPayload(s), look: Vec3 = p ? axisVec(...side(payloadSide(s.spacecraft, p))) : [0, 0, -1]
  if (faces === 'tumbling') return { mode: 'tumbling', plan: [], control: 'ideal' }
  if (faces === 'earth') return { mode: 'nadir_pointing', pointing_axis_body: look, secondary_axis_body: Math.abs(look[0]) > 0.5 ? [0, 1, 0] : [1, 0, 0], plan: [], control: 'ideal' }
  const plan: Attitude['plan'] = []
  if (p?.when === 'target_access' && s.targets.length) plan.push({ when: 'target_access', axis_body: look, tolerance_deg: TURN_TOLERANCE_DEG.target_access })
  if (s.ground_stations.length && (s.spacecraft.comms.enabled || p?.when === 'ground_pass')) plan.push({ when: 'ground_pass', axis_body: look, tolerance_deg: TURN_TOLERANCE_DEG.ground_pass })
  return { mode: 'sun_pointing', pointing_axis_body: sunAxis(s), plan, control: 'ideal' }
}
const FACES: Partial<Record<Attitude['mode'], Faces>> = { sun_pointing: 'sun', nadir_pointing: 'earth', tumbling: 'tumbling' }
function readFaces(s: Scenario): { faces: Faces; custom: boolean } {
  const a = s.spacecraft.attitude, faces = FACES[a.mode]
  if (!faces) return { faces: 'sun', custom: true }
  const want = makeAttitude(s, faces)
  const ok = a.control === 'ideal' && a.plan.length === want.plan!.length && a.plan.every((r, i) => r.when === want.plan![i].when && same(r.axis_body, want.plan![i].axis_body) && r.tolerance_deg === want.plan![i].tolerance_deg)
    && (faces === 'tumbling' || same(a.pointing_axis_body, want.pointing_axis_body!)) && (faces !== 'earth' || same(a.secondary_axis_body, want.secondary_axis_body!))
  return { faces, custom: !ok }
}

/** Above this the Earth's bulge is too weak to turn the orbit once a year. */
const SUN_SYNC_TOP_KM = 5900

const steady = (s: Scenario) => s.spacecraft.loads.filter((l) => !isPayload(l) && l.when === 'always')
/** Power users that Simple does not list, so it can say they exist. */
export const otherLoads = (s: Scenario) => s.spacecraft.loads.filter((l) => !isPayload(l) && l.when !== 'always')

// ------------------------------------------------------------------ read
export function readSimple(s: Scenario): SimpleRead {
  const o = s.orbit, sp = s.spacecraft, c = sp.comms, r = <T,>(value: T, custom = false) => ({ value, custom })
  const k = o.type === 'keplerian' ? o : null, odd = o.type === 'tle' || o.type === 'state_vector'
  const stretched = !!k && (k.eccentricity > 0.002 || k.semi_major_axis_km !== null)
  const inc = k?.inclination_deg ?? 97.6
  const { layout, custom: oddLayout } = readLayout(s), { faces, custom: oddFaces } = readFaces(s)
  const eff = sp.solar_panels[0]?.efficiency ?? CELLS.high.efficiency
  const cell = (Object.keys(CELLS) as Cell[]).find((x) => sp.solar_panels.every((p) => near(p.efficiency, CELLS[x].efficiency, 1e-4)))
  const loads = steady(s), pays = sp.loads.filter(isPayload), p = pays[0], many = pays.length > 1
  return {
    altitude: r(k?.altitude_km ?? (o.type === 'sun_synchronous' ? o.altitude_km : 550), odd || stretched),
    orbit: r<OrbitChoice>(o.type === 'sun_synchronous' ? 'same_time' : near(inc, 51.6, 1e-4) ? 'station' : near(inc, 90, 1e-4) ? 'poles' : 'custom', odd),
    ltan: r(o.type === 'sun_synchronous' ? o.ltan_hours : 10.5), inclination: r(inc, odd),
    size: r(sp.form_factor, sp.form_factor === 'custom' || !!sp.dimensions_m), mass: r(sp.mass_kg),
    layout: r(layout, oddLayout), area: r(totalArea(s), oddLayout), cell: r<Cell>(cell ?? (eff < 0.23 ? 'standard' : 'high'), !cell),
    faces: r(faces, oddFaces),
    battery: r(sp.battery.capacity_Wh), always: r(Number(loads.reduce((a, l) => a + l.power_W, 0).toFixed(3)), loads.length > 1),
    payload: r<PayloadType | 'none'>(p?.payload_type ?? 'none', many), payloadSide: r<Vec3>(p ? payloadSide(sp, p) : [0, 0, -1], many || (!!p && !same(payloadSide(sp, p), axisVec(...side(payloadSide(sp, p)))))),
    payloadPower: r(p?.power_W ?? 0, many), payloadRate: r(p?.data_rate_kbps ?? 0, many), payloadWhen: r<LoadWhen>(p?.when ?? 'always', many || p?.when === 'never' || p?.when === 'eclipse'),
    band: r<Band>(c.band ?? 'uhf', !c.enabled || !c.band), speed: r(c.downlink_rate_kbps, !c.enabled || !!c.link), txPower: r(c.transmitter_power_W, !c.enabled), storage: r(c.storage_capacity_MB, !c.enabled),
    stations: r(s.ground_stations), targets: r(s.targets),
  }
}

// ------------------------------------------------------------------ write
const pay = (d: Scenario) => mainPayload(d)!
const big = (d: Scenario) => (isLarge(d.spacecraft) ? 1 : 0)

const WRITE: { [K in SimpleKey]: (d: Scenario, v: SimpleValues[K]) => void } = {
  altitude: (d, v) => { if (d.orbit.type === 'sun_synchronous' || d.orbit.type === 'keplerian') d.orbit.altitude_km = v },
  orbit: (d, v) => {
    const alt = 'altitude_km' in d.orbit && d.orbit.altitude_km ? d.orbit.altitude_km : 550
    if (v === 'same_time') { if (d.orbit.type !== 'sun_synchronous') d.orbit = { type: 'sun_synchronous', altitude_km: alt, ltan_hours: 10.5, true_anomaly_deg: 0 }; return }
    const old = d.orbit.type === 'keplerian' ? d.orbit : null
    const k: KeplerianOrbit = old ?? { type: 'keplerian', altitude_km: alt, semi_major_axis_km: null, eccentricity: 0, inclination_deg: 97.6, raan_deg: 0, arg_perigee_deg: 0, true_anomaly_deg: 0 }
    k.inclination_deg = ORBITS[v].inclination ?? (old && !near(old.inclination_deg, 51.6, 1e-4) && !near(old.inclination_deg, 90, 1e-4) ? old.inclination_deg : 45)
    d.orbit = k
  },
  ltan: (d, v) => { if (d.orbit.type === 'sun_synchronous') d.orbit.ltan_hours = v },
  inclination: (d, v) => { if (d.orbit.type === 'keplerian') d.orbit.inclination_deg = v },
  size: (d, v) => {
    const sp = d.spacecraft, { layout, custom } = readLayout(d), eff = sp.solar_panels[0]?.efficiency ?? CELLS.high.efficiency
    sp.form_factor = v
    if (v === 'custom') return
    const b = BODIES[v]
    sp.dimensions_m = null
    sp.mass_kg = b.mass
    if (!custom) sp.solar_panels = remakePanels(d, layout, layout === 'body' ? Math.min(bodyAreaLimit(d), b.area[1]) : b.area[1], eff)
    sp.battery.capacity_Wh = b.battery[1]
  },
  mass: (d, v) => { d.spacecraft.mass_kg = v },
  layout: (d, v) => {
    const ps = d.spacecraft.solar_panels, eff = ps[0]?.efficiency ?? CELLS.high.efficiency
    d.spacecraft.solar_panels = makePanels(d, v, v === 'body' ? Math.min(totalArea(d), bodyAreaLimit(d)) : totalArea(d), eff)
  },
  area: (d, v) => { const { layout } = readLayout(d); d.spacecraft.solar_panels = remakePanels(d, layout, v, d.spacecraft.solar_panels[0]?.efficiency ?? CELLS.high.efficiency) },
  cell: (d, v) => { for (const p of d.spacecraft.solar_panels) p.efficiency = CELLS[v].efficiency },
  faces: (d, v) => { Object.assign(d.spacecraft.attitude, makeAttitude(d, v)) },
  battery: (d, v) => { d.spacecraft.battery.capacity_Wh = v },
  always: (d, v) => {
    const l = steady(d)[0]
    if (l) l.power_W = v
    else d.spacecraft.loads.push({ name: 'computer and radio receiver', power_W: v, when: 'always', min_soc: 0, data_rate_kbps: 0, payload_type: null, mounted_on_body: null })
  },
  payload: (d, v) => {
    const sp = d.spacecraft, p = mainPayload(d)
    if (v === 'none') { sp.loads = sp.loads.filter((l) => l !== p); return }
    const preset = PAYLOADS[v], k = big(d), when = preset.when === 'target_access' && !d.targets.length ? 'sunlight' : preset.when === 'ground_pass' && !d.ground_stations.length ? 'always' : preset.when
    const base: Load = p ?? { name: '', power_W: 0, when: 'always', min_soc: 0, data_rate_kbps: 0, mounted_on_body: [0, 0, -1] }
    const taken = new Set(sp.loads.filter((l) => l !== p).map((l) => l.name))
    let name = preset.label.toLowerCase(), n = 2
    while (taken.has(name)) name = `${preset.label.toLowerCase()} ${n++}`
    Object.assign(base, { name, payload_type: v, power_W: preset.power[k], data_rate_kbps: preset.kbps[k], when })
    for (const f of d.failures) if (p && f.target && !sp.loads.some((l) => l.name === f.target)) f.target = null
    if (!p) sp.loads.push(base)
  },
  payloadSide: (d, v) => { if (mainPayload(d)) pay(d).mounted_on_body = v },
  payloadPower: (d, v) => { if (mainPayload(d)) pay(d).power_W = v },
  payloadRate: (d, v) => { if (mainPayload(d)) pay(d).data_rate_kbps = v },
  payloadWhen: (d, v) => { if (mainPayload(d)) pay(d).when = v },
  band: (d, v) => { const c = d.spacecraft.comms; c.enabled = true; c.band = v; c.downlink_rate_kbps = RADIOS[v].kbps; c.transmitter_power_W = RADIOS[v].power; c.housekeeping_kbps ??= HOUSEKEEPING_KBPS },
  speed: (d, v) => { d.spacecraft.comms.downlink_rate_kbps = v },
  txPower: (d, v) => { d.spacecraft.comms.transmitter_power_W = v },
  storage: (d, v) => { d.spacecraft.comms.storage_capacity_MB = v },
  stations: (d, v) => { d.ground_stations = v },
  targets: (d, v) => { d.targets = v },
}

/** Drop references to things that no longer exist, so an edit never leaves a design that will not open. */
export function tidy(d: Scenario): Scenario {
  const names = d.ground_stations.map((g) => g.name), c = d.spacecraft.comms, a = d.spacecraft.attitude
  if (c.stations) { c.stations = c.stations.filter((n) => names.includes(n)); if (!c.stations.length || c.stations.length === names.length) c.stations = null }
  if (a.target_station && !names.includes(a.target_station)) a.target_station = null
  a.plan = a.plan.filter((r) => (r.when === 'ground_pass' ? names.length : d.targets.length))
  const pools: Record<string, string[]> = {
    panel_failure: d.spacecraft.solar_panels.map((p) => p.name), panel_degradation: d.spacecraft.solar_panels.map((p) => p.name),
    load_stuck_on: d.spacecraft.loads.map((l) => l.name), load_failure: d.spacecraft.loads.map((l) => l.name), station_outage: names,
  }
  d.failures = d.failures.filter((f) => !f.target || !pools[f.type] || pools[f.type].includes(f.target))
  const fits = (p: string) => !p.startsWith('orbit.') || (p.slice(6) in d.orbit && !(d.orbit.type === 'sun_synchronous' && (p === 'orbit.raan_deg' || p === 'orbit.inclination_deg')))
  d.monte_carlo.dispersions = d.monte_carlo.dispersions.filter((x) => fits(x.parameter))
  d.sweep.axes = d.sweep.axes.filter((x) => fits(x.parameter))
  return d
}

/** Settings that are worked out from others follow along, but only if nobody has changed them by hand. */
export function withDerived(before: Scenario, edit: (d: Scenario) => void, byHand: { inertia?: boolean; drag?: boolean; faces?: boolean } = {}): Scenario {
  const sp = before.spacecraft, auto = {
    inertia: sp.inertia_kg_m2.every((row, i) => near(row[i], blockInertia(sp.mass_kg, bodyDims(sp))[i][i], 0.03)),
    drag: near(before.environment.drag_area_m2, tumblingArea(sp), 0.03),
    faces: readFaces(before),
  }
  const d = clone(before)
  edit(d)
  if (auto.inertia && !byHand.inertia) d.spacecraft.inertia_kg_m2 = blockInertia(d.spacecraft.mass_kg, bodyDims(d.spacecraft))
  if (auto.drag && !byHand.drag) d.environment.drag_area_m2 = tumblingArea(d.spacecraft)
  if (!auto.faces.custom && !byHand.faces && FACES[d.spacecraft.attitude.mode] === auto.faces.faces) Object.assign(d.spacecraft.attitude, makeAttitude(d, auto.faces.faces))
  return tidy(d)
}

const PRESETS: SimpleKey[] = ['size', 'payload', 'band']  // choosing one again fills its usual numbers back in
export function writeSimple<K extends SimpleKey>(s: Scenario, key: K, value: SimpleValues[K]): Scenario {
  const now = readSimple(s)[key]
  if (!PRESETS.includes(key) && !now.custom && JSON.stringify(now.value) === JSON.stringify(value)) return s
  const relayout = (key === 'payloadSide' || key === 'payload') && readLayout(s).layout === 'body' && !readLayout(s).custom
  return withDerived(s, (d) => {
    WRITE[key](d, value)
    if (key === 'size' && d.spacecraft.form_factor !== 'custom') { d.spacecraft.inertia_kg_m2 = blockInertia(d.spacecraft.mass_kg, bodyDims(d.spacecraft)); d.environment.drag_area_m2 = tumblingArea(d.spacecraft) }
    if (relayout) d.spacecraft.solar_panels = keepNames(s, makePanels(d, 'body', Math.min(totalArea(s), bodyAreaLimit(d)), s.spacecraft.solar_panels[0].efficiency))
  })
}

const EARTH_KM = 6378.137
/** What is wrong with the two lines of a TLE, if anything. */
export function tleProblem(a: string, b: string): string | null {
  if (!a.trim() || !b.trim()) return 'Paste both lines.'
  for (const [l, n] of [[a.trim(), 1], [b.trim(), 2]] as const) {
    if (l[0] !== String(n) || l.length !== 69) return `Line ${n} should start with ${n} and have 69 characters. It has ${l.length}.`
    if ([...l.slice(0, 68)].reduce((t, c) => t + (c === '-' ? 1 : c >= '0' && c <= '9' ? Number(c) : 0), 0) % 10 !== Number(l[68])) return `Line ${n} has a typing error (check digit).`
  }
  return a.trim().slice(2, 7) === b.trim().slice(2, 7) ? null : 'The two lines are about different satellites.'
}
/** Things that stop a design from flying, in plain words. */
export function problems(s: Scenario): { group: string; text: string }[] {
  const out = outOfRange(s), p = s.spacecraft.loads
  if (p.some((l) => l.when === 'target_access') && !s.targets.length) out.push({ group: 'places', text: 'Something runs over targets. Add one.' })
  const o = s.orbit, h = o.type === 'sun_synchronous' || o.type === 'keplerian' ? o.altitude_km : null
  if (o.type === 'sun_synchronous' && o.altitude_km >= SUN_SYNC_TOP_KM) out.push({ group: 'orbit', text: `This orbit type only works below about ${SUN_SYNC_TOP_KM.toLocaleString('en-US')} km.` })
  if (h !== null && !(h > 150)) out.push({ group: 'orbit', text: 'Below 150 km the air is too thick to stay in orbit.' })
  const dup = (names: string[]) => names.find((n, i) => names.indexOf(n) !== i)
  const d1 = dup(p.map((l) => l.name)), d2 = dup([...s.ground_stations, ...s.targets].map((g) => g.name)), d3 = dup(s.spacecraft.solar_panels.map((x) => x.name))
  if (d1) out.push({ group: 'power', text: `Two power users are called "${d1}". Rename one.` })
  if (d2) out.push({ group: 'places', text: `Two places are called "${d2}". Rename one.` })
  if (d3) out.push({ group: 'panels', text: `Two panels are called "${d3}". Rename one.` })
  const say = (group: string, wrong: unknown, text: string) => { if (wrong) out.push({ group, text }) }
  const sp = s.spacecraft, a = sp.attitude, sim = s.simulation
  if (o.type === 'tle') { const t = tleProblem(o.line1, o.line2); say('orbit', t, t ?? '') }
  if (o.type === 'keplerian') {
    say('orbit', h === null && !o.semi_major_axis_km, 'The orbit needs an altitude.')
    const low = (o.semi_major_axis_km ?? EARTH_KM + (h ?? 0)) * (1 - o.eccentricity) - EARTH_KM
    say('orbit', (h === null || h > 150) && low <= 150, `Its lowest point is ${low <= 0 ? 'inside the Earth' : `only ${Math.round(low)} km up`}. Make the orbit higher or less stretched.`)
  }
  if (o.type === 'state_vector') { const R = Math.hypot(...o.position_m) / 1000; say('orbit', R < EARTH_KM + 100, `That position is ${Math.round(R).toLocaleString('en-US')} km from the centre of the Earth, which is not in space. Is it in metres?`) }
  say('power', sp.comms.enabled && p.some((l) => l.name === 'transmitter'), 'The name "transmitter" belongs to the radio.')
  say('pointing', a.plan.length === 2 && a.plan[0].when === a.plan[1].when, 'It turns to the same thing twice.')
  say('pointing', a.plan.some((r) => r.when === 'target_access') && !s.targets.length, 'It turns to targets. Add one.')
  say('pointing', a.plan.some((r) => r.when === 'ground_pass') && !s.ground_stations.length, 'It turns to ground stations. Add one.')
  say('sim', a.control === 'reaction_wheels' && sim.step_s > 1, 'Reaction wheels need a time step of 1 s or less.')
  say('sim', sim.duration_hours * 3600 / sim.step_s > 3e6, 'Too many time steps. Fly shorter, or use longer steps.')
  const m = sp.inertia_kg_m2, I = [0, 1, 2].map((i) => m[i][i]).sort((x, y) => x - y)
  say('body', I[0] <= 0 || (m.every((r, i) => r.every((x, j) => i === j || x === 0)) && I[0] + I[1] < I[2] * (1 - 1e-6)), 'No real object turns like this. The two smaller numbers must add up to the largest or more.')
  say('failures', s.failures.some((f) => f.end_hours !== null && f.end_hours < f.start_hours), 'One of these ends before it starts.')
  say('sim', s.monte_carlo.dispersions.some((x) => (x.distribution === 'normal' ? !Number.isFinite(x.sigma) : !Number.isFinite(x.low) || !Number.isFinite(x.high) || x.low! > x.high!)), 'A random run setting is not filled in.')
  say('sim', s.sweep.axes.length === 2 && s.sweep.axes[0].parameter === s.sweep.axes[1].parameter, 'The two settings to step through must be different.')
  if (s.spacecraft.attitude.mode === 'ground_station_tracking' && !s.ground_stations.length) out.push({ group: 'places', text: 'It follows a ground station. Add one.' })
  return out
}
export { STORAGE_MB }
