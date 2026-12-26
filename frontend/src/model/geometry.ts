// What the satellite looks like, worked out from the design. No drawing here, so it can be tested.
import type { Band, Load, PayloadType, Scenario, Spacecraft, Vec3 } from '../types'
import { BODIES, RADIOS } from './defaults'

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const len = (a: Vec3) => Math.sqrt(dot(a, a))
export const unit = (a: Vec3): Vec3 => { const n = len(a) || 1; return [a[0] / n || 0, a[1] / n || 0, a[2] / n || 0] }
export const same = (a: Vec3, b: Vec3) => dot(unit(a), unit(b)) > 0.9999
/** The body side a direction is closest to, as [axis number, +1 or -1]. */
export const side = (v: Vec3): [number, number] => {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(v[i]) > Math.abs(v[m]) + 1e-9 ? i : m), 0)
  return [k, v[k] < 0 ? -1 : 1]
}
export const axisVec = (k: number, s: number): Vec3 => [k === 0 ? s : 0, k === 1 ? s : 0, k === 2 ? s : 0]

export const SIDES: { id: string; label: string; v: Vec3 }[] = [
  { id: 'top', label: 'Top', v: [0, 0, 1] }, { id: 'bottom', label: 'Bottom', v: [0, 0, -1] },
  { id: 'front', label: 'Front', v: [1, 0, 0] }, { id: 'back', label: 'Back', v: [-1, 0, 0] },
  { id: 'left', label: 'Left', v: [0, 1, 0] }, { id: 'right', label: 'Right', v: [0, -1, 0] },
]
export const sideOf = (v: Vec3 | null | undefined) => (v ? SIDES.find((s) => same(s.v, v)) : undefined)

export function bodyDims(sp: Spacecraft): Vec3 {
  if (sp.dimensions_m) return sp.dimensions_m
  if (sp.form_factor !== 'custom') return BODIES[sp.form_factor].dims
  const a = Math.cbrt(sp.mass_kg / 300)  // no size given: a cube of 300 kg/m³, as the Satsheet import assumes
  return [a, a, a]
}
export const faceArea = (d: Vec3, k: number) => d[(k + 1) % 3] * d[(k + 2) % 3]

/** Uniform solid block, about the centre. */
export function blockInertia(mass: number, d: Vec3): [Vec3, Vec3, Vec3] {
  const r = (x: number) => Number(x.toPrecision(3))
  return [[r(mass / 12 * (d[1] ** 2 + d[2] ** 2)), 0, 0], [0, r(mass / 12 * (d[0] ** 2 + d[2] ** 2)), 0], [0, 0, r(mass / 12 * (d[0] ** 2 + d[1] ** 2))]]
}

/** Average cross-section of a tumbling body: a quarter of its surface, wings counted on both sides. Same as licensing.py. */
export function tumblingArea(sp: Spacecraft): number {
  const d = bodyDims(sp), sides: Record<string, number> = {}, wings = [0, 0, 0]
  for (const p of sp.solar_panels) {
    const [k, s] = side(p.normal_body), key = `${k}${s}`
    sides[key] = (sides[key] ?? 0) + p.area_m2
    wings[k] = Math.max(wings[k], sides[key] - faceArea(d, k))
  }
  return Number(((2 * (faceArea(d, 0) + faceArea(d, 1) + faceArea(d, 2)) + 2 * (wings[0] + wings[1] + wings[2])) / 4).toPrecision(2))
}

export function wingFlags(sp: Spacecraft): boolean[] {
  const d = bodyDims(sp), sum: Record<string, number> = {}
  const key = (v: Vec3) => unit(v).map((x) => x.toFixed(3)).join()
  for (const p of sp.solar_panels) sum[key(p.normal_body)] = (sum[key(p.normal_body)] ?? 0) + p.area_m2
  return sp.solar_panels.map((p) => p.mount === 'wing' || (p.mount !== 'body' && sum[key(p.normal_body)] > faceArea(d, side(p.normal_body)[0]) * 1.001))
}

/** root = middle of the hinge, dir = the way it folds out, across = along the hinge. */
export interface Wing { panel: number; name: string; root: Vec3; dir: Vec3; normal: Vec3; across: Vec3; width: number; length: number; segments: number }
export interface Patch { panel: number; name: string; normal: Vec3; up: Vec3; centre: Vec3; width: number; height: number }
/** long and short = the room it has on its side, along = direction of the longer edge. size = the smaller of the two. */
export interface PayloadPart { load: number; name: string; type: PayloadType; side: Vec3; centre: Vec3; size: number; long: number; short: number; along: Vec3 }
export interface AntennaPart { band: Band; side: Vec3; centre: Vec3; beam_deg: number; size: number }
export interface Shape { dims: Vec3; wings: Wing[]; patches: Patch[]; payloads: PayloadPart[]; antenna: AntennaPart | null; battery: Vec3; radius: number }

export function bandOf(sp: Spacecraft): Band {
  const c = sp.comms
  if (c.band) return c.band
  if (c.link) return c.link.frequency_MHz < 1000 ? 'uhf' : c.link.frequency_MHz < 6000 ? 's_band' : 'x_band'
  return c.downlink_rate_kbps < 300 ? 'uhf' : c.downlink_rate_kbps < 15000 ? 's_band' : 'x_band'
}
/** The way the antenna looks: the signal calculation knows, then the turn to a station, then the chosen side. */
export function antennaAxis(sp: Spacecraft): Vec3 {
  const rule = sp.attitude.plan.find((r) => r.when === 'ground_pass')
  if (sp.comms.link) return unit(sp.comms.link.antenna_axis_body)
  if (sp.comms.antenna_side_body) return unit(sp.comms.antenna_side_body)
  if (rule) return unit(rule.axis_body)
  if (sp.attitude.mode === 'nadir_pointing' || sp.attitude.mode === 'ground_station_tracking') return unit(sp.attitude.pointing_axis_body)
  return [0, 0, -1]
}
export const beamWidth = (sp: Spacecraft) => sp.comms.link?.antenna_beamwidth_deg ?? RADIOS[bandOf(sp)].beam_deg

export const isPayload = (l: Load) => !!l.payload_type
export function payloadSide(sp: Spacecraft, l: Load): Vec3 {
  if (l.mounted_on_body) return unit(l.mounted_on_body)
  const rule = sp.attitude.plan.find((r) => r.when === l.when)
  if (rule) return unit(rule.axis_body)
  return sp.attitude.mode === 'nadir_pointing' ? unit(sp.attitude.pointing_axis_body) : [0, 0, -1]
}

const BATTERY_WH_PER_L = 250  // lithium-ion pack with its housing

export function shape(s: Pick<Scenario, 'spacecraft'>): Shape {
  const sp = s.spacecraft, d = bodyDims(sp), flags = wingFlags(sp)
  const wings: Wing[] = [], patches: Patch[] = []
  // ---- wings, grouped by the way they face: 1 = one side, 2 = opposite sides, 3 or 4 = all round
  const groups = new Map<string, number[]>()
  sp.solar_panels.forEach((p, i) => { if (flags[i]) { const k = side(p.normal_body).join(); groups.set(k, [...(groups.get(k) ?? []), i]) } })
  for (const ids of groups.values()) {
    const [n, sgn] = side(sp.solar_panels[ids[0]].normal_body)
    let [a, b] = [(n + 1) % 3, (n + 2) % 3]  // a = the way wings fold out, b = along the hinge; the longer edge carries the hinge
    if (d[a] > d[b]) [a, b] = [b, a]
    const spots: [number, number][] = ids.length <= 2 ? [[a, 1], [a, -1]] : [[a, 1], [a, -1], [b, 1], [b, -1]]
    ids.forEach((id, j) => {
      const p = sp.solar_panels[id], [ax, sg] = spots[j % spots.length], hinge = ax === a ? b : a
      const share = p.area_m2 / Math.ceil((ids.length - (j % spots.length)) / spots.length), row = Math.floor(j / spots.length)
      const width = d[hinge] * (Math.max(...d) > 0.5 && d[hinge] < 1 ? 1.6 : 1), length = share / width  // satellites of 50 to 200 kg carry panels wider than the body edge
      const root = add(axisVec(ax, sg * (d[ax] / 2 + d[ax] * 0.06 + row * length)), axisVec(n, sgn * (d[n] / 2 - 0.02 * d[n])))
      wings.push({ panel: id, name: p.name, root, dir: axisVec(ax, sg), normal: unit(p.normal_body), across: axisVec(hinge, 1), width, length, segments: Math.max(1, Math.round(length / width)) })
    })
  }
  // ---- cells on the body
  const used: Record<string, number> = {}
  sp.solar_panels.forEach((p, i) => {
    if (flags[i]) return
    const [k, sg] = side(p.normal_body), u = (k + 1) % 3, v = (k + 2) % 3, room = d[u] * d[v]
    const f = Math.min(1, Math.sqrt(p.area_m2 / room)), key = `${k}${sg}`, off = used[key] ?? 0
    used[key] = off + 1
    patches.push({ panel: i, name: p.name, normal: axisVec(k, sg), up: axisVec(v, 1), centre: add(axisVec(k, sg * (d[k] / 2 + 0.002 * (1 + off))), [0, 0, 0]), width: d[u] * f * 0.98, height: d[v] * f * 0.98 })
  })
  // ---- payloads and antenna: sharing a side, they sit next to each other. A radar panel takes most of the room.
  const antennaSide = sp.comms.enabled ? axisVec(...side(antennaAxis(sp))) : null
  const mounted = sp.loads.flatMap((l, i) => (l.payload_type ? [{ i, type: l.payload_type as PayloadType, v: axisVec(...side(payloadSide(sp, l))) }] : []))
  const place = (v: Vec3, me: number) => {  // me = position in the row; the antenna comes last
    const row = mounted.filter((m) => same(m.v, v)).map((m) => (m.type === 'radar' ? 3 : 1))
    if (antennaSide && same(antennaSide, v)) row.push(1)
    const [k, sg] = side(v), u = (k + 1) % 3, w = (k + 2) % 3, [L, W] = d[u] >= d[w] * 0.999 ? [u, w] : [w, u]
    const total = row.reduce((a, b) => a + b, 0), before = row.slice(0, me).reduce((a, b) => a + b, 0), room = d[L] * row[me] / total
    return { centre: add(axisVec(k, sg * d[k] / 2), axisVec(L, -d[L] / 2 + d[L] * before / total + room / 2)), size: Math.min(room, d[W]) * 0.8, long: room * 0.94, short: d[W] * 0.94, along: axisVec(L, 1) }
  }
  const payloads: PayloadPart[] = mounted.map((m) => ({ load: m.i, name: sp.loads[m.i].name, type: m.type, side: m.v, ...place(m.v, mounted.filter((q) => same(q.v, m.v)).indexOf(m)) }))
  const spot = antennaSide && place(antennaSide, mounted.filter((m) => same(m.v, antennaSide)).length)
  const antenna = antennaSide && spot ? { band: bandOf(sp), side: antennaSide, beam_deg: beamWidth(sp), centre: spot.centre, size: spot.size } : null
  // ---- battery: a block with the right volume, at most 60% of the body
  const vol = Math.min(sp.battery.capacity_Wh / BATTERY_WH_PER_L / 1000, 0.6 * d[0] * d[1] * d[2])
  const w = Math.min(d[0], d[1]) * 0.8, base = Math.min(w * w, d[0] * d[1] * 0.64)
  const tall = vol / base > 0.8 * d[2] ? (0.8 * d[2]) : vol / base
  const grow = vol / base > 0.8 * d[2] ? Math.min(1.2, Math.sqrt(vol / (base * 0.8 * d[2]))) : 1
  const battery: Vec3 = [Math.min(d[0] * 0.95, w * grow), Math.min(d[1] * 0.95, w * grow), tall]
  const rods = antenna?.band === 'uhf' ? len(antenna.centre) + Math.max(0.17, d[0] * 0.45) * 0.75 : 0
  const reach = Math.max(len(d) / 2, rods, ...wings.map((x) => len(add(x.root, mul(x.dir, x.length)))))
  return { dims: d, wings, patches, payloads, antenna, battery, radius: reach }
}
