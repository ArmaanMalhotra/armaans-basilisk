import { describe, expect, it } from 'vitest'
import { shape, bodyDims, tumblingArea } from '../../src/model/geometry'
import { BODIES } from '../../src/model/defaults'
import { bodyAreaLimit, problems, readSimple, writeSimple, type SimpleKey } from '../../src/model/simple'
import { sameDesign, clone, upgradeScenario } from '../../src/model/scenario'
import { getPath } from '../../src/model/scenario'
import decayRef from '../fixtures/decay_reference.json' with { type: 'json' }
import settings from '../../src/model/settings.json' with { type: 'json' }
import results from '../fixtures/demo_results.json' with { type: 'json' }
import { demo, demos, olds, rawDemos, rawOld } from './helpers'

const all = [...demos(), ...olds()]
const KEYS = Object.keys(readSimple(demo(1))) as SimpleKey[]

describe('old files', () => {
  it.each(Object.entries({ ...rawOld(), ...rawDemos() }))('%s opens without losing a setting', (_n, raw) => {
    const up = upgradeScenario(clone(raw)) as any
    const check = (a: any, b: any, path: string) => {
      if (Array.isArray(a)) { expect(b.length, path).toBe(a.length); a.forEach((x, i) => check(x, b[i], `${path}[${i}]`)) }
      else if (a && typeof a === 'object') for (const k of Object.keys(a)) check(a[k], b[k], `${path}.${k}`)
      else expect(b, path).toEqual(a)
    }
    check(raw, up, '')
  })
})

describe('Simple', () => {
  it.each(demos())('%s fits the Simple form completely', (n, s) => {
    const r = readSimple(s)
    expect(KEYS.filter((k) => r[k].custom)).toEqual(n === '2_internet_satellite' ? ['size'] : [])  // larger than any size on the list
    expect(problems(s)).toEqual([])
  })
  it.each(all)('%s: writing back what is shown changes nothing', (_n, s) => {
    const r = readSimple(s)
    const OWN_PRESETS: SimpleKey[] = ['size', 'payload', 'band']  // choosing one of these fills in its usual numbers
    for (const k of KEYS) if (!r[k].custom && !OWN_PRESETS.includes(k)) expect(sameDesign(writeSimple(s, k, r[k].value as never), s), k).toBe(true)
  })
  it.each(all)('%s: each input reads back what was written', (_n, s) => {
    const tryOne = <K extends SimpleKey>(k: K, v: any) => expect(readSimple(writeSimple(s, k, v))[k].value, k).toEqual(v)
    const r = readSimple(s)
    if (!r.altitude.custom) tryOne('altitude', 612)
    for (const v of ['same_time', 'station', 'poles', 'custom']) tryOne('orbit', v)
    for (const v of ['body', 'two', 'four']) tryOne('layout', v)
    for (const v of ['sun', 'earth', 'tumbling']) tryOne('faces', v)
    for (const v of ['1U', '6U', '100kg']) tryOne('size', v)
    for (const v of ['uhf', 's_band', 'x_band']) tryOne('band', v)
    for (const v of ['camera', 'radar', 'none']) tryOne('payload', v)
    tryOne('battery', 123); tryOne('mass', 7.5); tryOne('cell', 'best')
  })
  it('leaves settings alone that it does not show', () => {
    const s = clone(demo(1))
    s.spacecraft.inertia_kg_m2 = [[1, 0.1, 0], [0.1, 2, 0], [0, 0, 3]]
    s.environment.drag_area_m2 = 0.77
    s.spacecraft.attitude.plan[0].tolerance_deg = 9
    expect(readSimple(s).faces.custom).toBe(true)
    const t = writeSimple(writeSimple(s, 'mass', 11), 'battery', 90)
    expect(t.spacecraft.inertia_kg_m2).toEqual(s.spacecraft.inertia_kg_m2)
    expect(t.environment.drag_area_m2).toBe(0.77)
    expect(t.spacecraft.attitude.plan).toEqual(s.spacecraft.attitude.plan)
  })
})

describe('shape', () => {
  const radar = demo(4)
  it('6 to 9 m² makes the radar satellite’s wings half as long again', () => {
    const a = shape(radar), b = shape(writeSimple(radar, 'area', 9))
    expect(a.wings).toHaveLength(2)
    expect(b.wings[0].length / a.wings[0].length).toBeCloseTo(1.5, 5)
    expect(b.wings.reduce((n, w) => n + w.width * w.length, 0)).toBeCloseTo(9, 3)
  })
  it.each(all)('%s: wings add up to the area typed', (_n, s) => {
    for (const w of shape(s).wings) expect(w.width * w.length).toBeCloseTo(s.spacecraft.solar_panels[w.panel].area_m2, 4)
  })
  it('radio type changes the antenna and payload side moves the payload', () => {
    expect(shape(writeSimple(demo(1), 'band', 'x_band')).antenna!.band).toBe('x_band')
    expect(shape(writeSimple(demo(1), 'payloadSide', [1, 0, 0])).payloads[0].side).toEqual([1, 0, 0])
  })
  it('a bigger battery is a bigger block', () => {
    const v = (wh: number) => shape(writeSimple(demo(1), 'battery', wh)).battery.reduce((a, b) => a * b, 1)
    expect(v(150)).toBeGreaterThan(v(77) * 1.5)
  })
  it('body panels fit on the body', () => {
    const s = writeSimple(demo(5), 'layout', 'body')
    expect(readSimple(s).area.value).toBeLessThanOrEqual(bodyAreaLimit(s) + 1e-6)
  })
  it('every size has a drawing and a cross-section', () => {
    for (const k of Object.keys(BODIES)) { const s = writeSimple(demo(1), 'size', k as never); expect(bodyDims(s.spacecraft)[2]).toBeGreaterThan(0); expect(tumblingArea(s.spacecraft)).toBeGreaterThan(0) }
  })
})

describe('defaults', () => {
  it.each(Object.entries(results as any))('%s: the browser fills in exactly what the engine would', (id, r: any) => {
    const norm = (s: any) => { const d = clone(s); d.simulation.start_utc = new Date(d.simulation.start_utc).toISOString(); return d }
    expect(norm(upgradeScenario(clone(rawDemos()[id])))).toEqual(norm(r.scenario))
  })
  it.each(Object.entries(settings as any[]).map(([, e]) => [e.path, e]))('%s', (path: string, e: any) => {
    // every registry default (checked against the schema in Python) is what upgradeScenario fills in
    if (path.includes('[]') || path.includes('<') || path.includes('.link') || e.default === undefined) return
    const bare: any = { orbit: { type: 'sun_synchronous', altitude_km: 550 }, simulation: { start_utc: '2027-01-01T00:00:00Z' }, spacecraft: { mass_kg: 4, inertia_kg_m2: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], battery: { capacity_Wh: 40 } } }
    const got = getPath(upgradeScenario(bare), path)
    if (got === undefined || ['orbit.type', 'simulation.start_utc', 'spacecraft.mass_kg', 'spacecraft.inertia_kg_m2', 'spacecraft.battery.capacity_Wh', 'spacecraft.name'].includes(path)) return
    expect(got).toEqual(e.default)
  })
})

import { hoursToFall } from '../../src/model/decay'
describe('time to fall', () => {
  // armaans_basilisk.lifetime.decay at level "moderate", years; written by tests/tools/decay_reference.py
  it.each(decayRef as { altitude_km: number; mass_kg: number; area_m2: number; years: number }[])('$altitude_km km', (r) => {
    const s = clone(demo(1))
    s.orbit = { type: 'sun_synchronous', altitude_km: r.altitude_km, ltan_hours: 10.5, true_anomaly_deg: 0 }
    s.spacecraft.mass_kg = r.mass_kg; s.environment.drag_area_m2 = r.area_m2
    expect(Math.abs(hoursToFall(s)! / 8766 / r.years - 1)).toBeLessThan(0.05)
  })
})
