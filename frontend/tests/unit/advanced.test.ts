import { describe, expect, it } from 'vitest'
import { addTo, applies, edit, itemApplies, LISTS, MENUS, realPath, removeFrom, SETTINGS, summary } from '../../src/model/advanced'
import { clone, getPath, sameDesign } from '../../src/model/scenario'
import { problems, readSimple, writeSimple, type SimpleKey } from '../../src/model/simple'
import { readClock } from '../../src/format'
import { writeFileSync } from 'node:fs'
import type { Scenario, Vec3 } from '../../src/types'
import { demo, demos, olds } from './helpers'

const all = [...demos(), ...olds()]
/** Every setting this design has, with list positions filled in. */
function places(s: Scenario) {
  return SETTINGS.filter((e) => applies(e, s)).flatMap((e) => {
    const [list, key] = realPath(e.path).split('[].')
    if (!key) return [{ e, path: list }]
    return ((getPath(s, list) ?? []) as any[]).map((x, i) => ({ e, path: `${list}.${i}.${key}`, item: x })).filter(({ item }) => itemApplies(list, key, item))
  })
}
/** Some other value this setting can have. */
function other(e: (typeof SETTINGS)[number], v: any, s: Scenario): unknown {
  switch (e.kind) {
    case 'text': case 'longtext': case 'mono': return `${v ?? ''} x`
    case 'select': return e.options!.map(([k]) => k).find((k) => k !== v)
    case 'bool': return !v
    case 'axis': return v?.[0] === 1 ? [0, 1, 0] : [1, 0, 0]
    case 'vec3': return v ? (v as Vec3).map((x) => x * 1.1 + 0.05) : [0.2, 0.3, 0.4]
    case 'inertia': return (v as Vec3[]).map((r) => r.map((x) => x * 1.3))
    case 'numbers': return [...v, 1]
    case 'number': case 'integer': case 'percent': case 'rate': case 'bytes': { if (e.max === undefined) return (v ?? 1) * 0.99 + 0.001; const a = v ?? e.min!, b = e.kind === 'integer' ? a + 1 : a + (e.max! - e.min!) / 7; return b > e.max! ? e.min! : b }
    case 'datetime': return '2028-01-01T00:00:00Z'
    case 'stations': return s.ground_stations.length > 1 ? [s.ground_stations[0].name] : undefined
    default: return undefined
  }
}

describe('Advanced', () => {
  it('has a menu for every setting', () => { expect([...new Set(SETTINGS.map((e) => e.group))].filter((g) => !MENUS.some((m) => m.id === g))).toEqual([]) })
  it.each(all)('%s: has a readable line for every menu', (_n, s) => { for (const m of MENUS) { const t = summary(m.id, s); expect(t.length, m.id).toBeGreaterThan(3); expect(t).not.toMatch(/undefined|NaN|null|–/) } })
  it.each(all)('%s: putting back what is shown changes nothing', (_n, s) => {
    for (const { e, path } of places(s)) if (!['spacecraft.form_factor', 'orbit.type', 'spacecraft.comms.link'].includes(e.path) && e.kind !== 'param' && !path.endsWith('distribution')) expect(sameDesign(edit(s, path, getPath(s, path)), s), path).toBe(true)
  })
  it.each(all)('%s: Simple never overwrites a setting made in Advanced', (_n, s) => {
    const SKIP = ['orbit.type', 'spacecraft.form_factor', 'spacecraft.comms.link', 'spacecraft.attitude.mode'], P = 'spacecraft.solar_panels'
    /** Each Simple input, another value for it, and the settings it stands for. */
    const TRY: [SimpleKey, (r: ReturnType<typeof readSimple>) => unknown, RegExp][] = [
      ['altitude', () => 611, /^orbit/], ['orbit', (r) => (r.orbit.value === 'poles' ? 'station' : 'poles'), /^orbit|dispersions|axes/], ['ltan', () => 7.25, /ltan/], ['inclination', () => 33, /inclination/],
      ['mass', () => s.spacecraft.mass_kg * 1.2, /mass_kg/], ['layout', (r) => (r.layout.value === 'four' ? 'two' : 'four'), /solar_panels/], ['area', (r) => r.area.value * 0.8, /area_m2/], ['cell', (r) => (r.cell.value === 'best' ? 'high' : 'best'), /efficiency$/],
      ['faces', (r) => (r.faces.value === 'earth' ? 'sun' : 'earth'), /attitude/], ['battery', () => 77.7, /capacity_Wh/], ['always', () => 3.3, /power_W$/], ['payloadSide', (r) => (r.payloadSide.value[0] === -1 ? [0, -1, 0] : [-1, 0, 0]), /mounted|area_m2/],
      ['payloadPower', () => 4.4, /power_W$/], ['payloadRate', () => 123, /data_rate/], ['payloadWhen', (r) => (r.payloadWhen.value === 'sunlight' ? 'always' : 'sunlight'), /when$/], ['speed', () => 1234, /downlink_rate/], ['txPower', () => 5.5, /transmitter_power/], ['storage', () => 4321, /storage_cap/],
      
    ]
    let tried = 0
    for (const { e, path } of places(s)) {
      const v = other(e, getPath(s, path), s)
      if (v === undefined || SKIP.includes(e.path) || path.endsWith('parameter') || path.endsWith('distribution') || (v === 'target_access' && !s.targets.length) || (v === 'ground_pass' && !s.ground_stations.length)) continue
      const t = edit(s, path, v), was = JSON.stringify(getPath(t, path)), r = readSimple(t)
      expect(was, path).toBe(JSON.stringify(v))
      for (const [k, to, owns] of TRY) {
        const x = to(r)
        if (r[k].custom || owns.test(path)) continue  // Simple shows "Custom, set in Advanced", or this is the very thing it changes
        const u = writeSimple(t, k, x as never), gone = path.startsWith(P) && k === 'payloadSide' && r.layout.value === 'body'  // the panel under the payload moves
        if (!gone) expect(JSON.stringify(getPath(u, path)), `${path}, then ${k} in Simple`).toBe(was)
      }
      tried++
    }
    expect(tried).toBeGreaterThan(50)
  })
  it('keeps names linked', () => {
    let s = clone(demo(1))
    const at = s.ground_stations[0].name, load = s.spacecraft.loads[0].name, panel = s.spacecraft.solar_panels[0].name
    s.spacecraft.comms.stations = [at]
    s.failures = [{ type: 'station_outage', target: at, start_hours: 0, end_hours: null, fraction: 0.3 }, { type: 'load_failure', target: load, start_hours: 0, end_hours: null, fraction: 0.3 }, { type: 'panel_failure', target: panel, start_hours: 0, end_hours: null, fraction: 0.3 }]
    s = edit(edit(edit(s, 'ground_stations.0.name', 'Home'), 'spacecraft.loads.0.name', 'brain'), 'spacecraft.solar_panels.0.name', 'big wing')
    expect(s.failures.map((f) => f.target)).toEqual(['Home', 'brain', 'big wing'])
    expect(s.spacecraft.comms.stations).toEqual(['Home'])
  })
  it('worked-out values follow until they are set by hand', () => {
    const s = demo(1), heavy = edit(s, 'spacecraft.mass_kg', s.spacecraft.mass_kg * 2)
    expect(heavy.spacecraft.inertia_kg_m2[0][0] / s.spacecraft.inertia_kg_m2[0][0]).toBeCloseTo(2, 1)
    const own = edit(s, 'spacecraft.inertia_kg_m2', [[1, 0, 0], [0, 1, 0], [0, 0, 1]])
    expect(edit(own, 'spacecraft.mass_kg', 9).spacecraft.inertia_kg_m2[0][0]).toBe(1)
  })
  it('an orbit described another way is the same orbit', () => {
    const s = demo(4), v = edit(s, 'orbit.type', 'state_vector'), k = edit(v, 'orbit.type', 'keplerian')
    expect(v.orbit.type).toBe('state_vector')
    expect((k.orbit as any).altitude_km).toBeCloseTo((s.orbit as any).altitude_km, 0)
    expect((k.orbit as any).inclination_deg).toBeGreaterThan(96)
  })
  it.each(all)('%s: something can be added to and taken from every list', (_n, s0) => {
    const s = edit(s0, 'spacecraft.comms.link', true)
    for (const l of Object.values(LISTS).flat()) {
      if (!l.add || (l.max && getPath(s, l.path).length >= l.max) || (l.path.endsWith('plan') && (s.spacecraft.attitude.mode === 'tumbling' || !s.ground_stations.length || !s.targets.length))) continue
      const n = getPath(s, l.path).length, more = addTo(s, l)
      expect(getPath(more, l.path), l.path).toHaveLength(n + 1)
      expect(problems(more), l.path).toEqual([])
      expect(l.name(getPath(more, l.path)[n], more)).not.toMatch(/undefined|NaN/)
      expect(l.what(getPath(more, l.path)[n], more)).not.toMatch(/undefined|NaN/)
      expect(getPath(removeFrom(more, l, n), l.path), l.path).toHaveLength(n)
    }
  })
  // WRITE_EDITS=file saves one design for every change that can be made, for the engine to check
  it.runIf(process.env.WRITE_EDITS)('writes its designs down', () => {
    const out: [string, Scenario][] = []
    for (const [n, s] of all) {
      for (const { e, path } of places(s)) for (const v of e.kind === 'select' ? e.options!.map(([k]) => k) : [other(e, getPath(s, path), s)]) if (v !== undefined) { const t = edit(s, path, v); if (!problems(t).length) out.push([`${n}: ${path} = ${JSON.stringify(v)}`, t]) }
      for (const l of Object.values(LISTS).flat()) if (l.add && getPath(s, l.path) && !(l.path.endsWith('plan') && s.spacecraft.attitude.mode === 'tumbling') && getPath(s, l.path).length < (l.max ?? 99)) { const t = addTo(s, l); if (!problems(t).length) out.push([`${n}: + ${l.path}`, t]) }
    }
    writeFileSync(process.env.WRITE_EDITS!, JSON.stringify(out))
  })
})

describe('Impossible numbers', () => {
  const LIMITS = SETTINGS as unknown as { path: string; gt?: number; ge?: number; le?: number; lt?: number }[]
  it.each(all)('%s: every number outside the engine’s limits is caught before flying', (_n, s) => {
    let tried = 0
    for (const { e, path } of places(s)) {
      const l = LIMITS.find((x) => x.path === e.path)!, v = getPath(s, path)
      if (typeof v !== 'number') continue
      for (const bad of [l.gt, l.ge === undefined ? undefined : l.ge - 1, l.lt, l.le === undefined ? undefined : l.le * 2 + 1, NaN]) if (bad !== undefined) { const t = edit(s, path, bad); if (Object.is(getPath(t, path), bad)) { expect(problems(t).length, `${path} = ${bad}`).toBeGreaterThan(0); tried++ } }
    }
    expect(tried).toBeGreaterThan(50)
  })
  it('the four a visitor is most likely to try', () => {
    const s = demo(1), say = (path: string, v: number) => problems(edit(s, path, v)).map((p) => p.text).join(' ')
    expect(say('spacecraft.battery.capacity_Wh', 0)).toBe('Battery size must be more than 0 Wh.')
    expect(say('spacecraft.mass_kg', 0)).toContain('Mass must be more than 0 kg.')
    expect(say('simulation.duration_hours', 0)).toContain('must be more than 0 h.')
    expect(say('orbit.altitude_km', 50)).toContain('Below 150 km')
  })
  it('clock times that do not exist are refused', () => { expect(readClock('10:30')).toBe(10.5); expect(readClock('24:00')).toBe(24); for (const t of ['25:00', '10:75', 'noon', '', '-3']) expect(readClock(t), t).toBeNaN() })
})
