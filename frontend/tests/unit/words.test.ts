import { describe, expect, it } from 'vitest'
import { fixText, verdict } from '../../src/model/verdict'
import { helperCount } from '../../src/engine'
import { demo } from './helpers'
import { needsComputer } from '../../src/model/scenario'
import { oldLink } from '../../src/oldLinks'
import type { Fix, Problem } from '../../src/view/result'

const viz = { dead: [[7200, 9000]] } as any, calm = { dead: [] } as any
const PROBLEMS: Problem[] = [
  { id: 'flat', short_W: 12 }, { id: 'flat', short_W: -3 }, { id: 'low', lowest: 0.2, alarm: 0.35 }, { id: 'draining', short_W: 2, hours_left: 90 }, { id: 'loses_data', lost_MB_per_day: 400 }, { id: 'backlog', made: 3000, room: 2000 }, { id: 'backlog', made: 1000, room: 2000 },
  { id: 'idle', payload: 'camera', too_dark: 2 }, { id: 'idle', payload: 'camera', too_dark: 0 }, { id: 'no_contact', stations: 0 }, { id: 'long_gap', gap_h: 30 }, { id: 'falls_early', years: 0.5, mission_years: 2 }, { id: 'stays_long', years: 40, capped: true },
  { id: 'ok', tightest: 'power', margin_W: 4, spare: 0.3 }, { id: 'ok', tightest: 'data', made: 10, room: 30 }, { id: 'ok', tightest: 'battery', lowest: 0.6, alarm: 0.3 }, { id: 'ok', tightest: 'contact', gap_h: 9 },
]
const LEVERS: Fix['lever'][] = ['area', 'wings', 'load', 'battery', 'speed', 'station', 'payload_rate', 'storage', 'altitude']
const plain = (t: string) => {
  expect(t).not.toMatch(/undefined|NaN|null|–|—/)
  expect(t.split(/[.!?](?:\s|$)/).filter((x) => x.trim()).length, t).toBeLessThanOrEqual(2)
  for (const x of t.split(/[.!?](?:\s|$)/)) expect(x.split(/\s+/).length, t).toBeLessThanOrEqual(25)
}
describe('the verdict', () => {
  it.each(PROBLEMS)('$id is said in at most two short sentences with a number', (p) => {
    const v = verdict(p, p.id === 'flat' ? viz : calm)
    plain(v.head); plain(v.body)
    if (p.id !== 'idle' && p.id !== 'no_contact') expect(v.head + v.body).toMatch(/\d/)
  })
  it.each(PROBLEMS.filter((p) => p.id !== 'ok').flatMap((p) => LEVERS.map((lever) => [p.id, lever, p] as const)))('%s fixed by %s names the change and its size', (_a, lever, p) => {
    const t = fixText({ lever, from: 2, to: lever === 'station' ? 'Hawaii' : 3, name: 'camera', tried: 3, summary: {}, scenario: {} as any }, p)
    plain(t); expect(t).toMatch(lever === 'station' ? /Hawaii/ : /3/)
  })
})
describe('the simulator in the browser', () => {
  it.each([[1, false, 8, 1], [4, false, 8, 2], [8, false, 8, 6], [32, false, 8, 6], [8, false, 4, 2], [8, true, 8, 2]])('%i cores, phone %s, %i GB: %i helpers', (cores, phone, gb, n) => expect(helperCount(cores, phone, gb)).toBe(n))
  it('sends only what it cannot fly to the engine', () => {
    const s = demo(1)
    expect(needsComputer(s)).toBeNull()
    s.spacecraft.attitude.control = 'reaction_wheels'
    expect(needsComputer(s)).toMatch(/wheels/)
    s.spacecraft.attitude.mode = 'tumbling'
    expect(needsComputer(s)).toBeNull()
    s.environment.gravity = 'spherical_harmonics'
    expect(needsComputer(s)).toMatch(/gravity/)
  })
})
describe('links from the earlier site', () => {
  it.each([
    ['#/library', false, '#/build'], ['#/validation', false, '#/build'], ['#/network/abc', false, '#/build'], ['#/run/01_pulse_a_like', false, '#/view/demo/2_internet_satellite'], ['#/run/06_eo', false, '#/view/demo/1_earth_imager'],
    ['#/mc/mc_04_tumbling', false, '#/view/demo/3_tumbling_after_launch'], ['#/run/r_20260101_ab', true, '#/view/run/r_20260101_ab'], ['#/run/r_20260101_ab', false, '#/view/demo/1_earth_imager'], ['#/build', false, null], ['#/view/demo/4_radar_satellite', false, null], ['', false, null], ['#/anything', false, '#/build'],
  ])('%s with engine %s goes to %s', (from, engine, to) => expect(oldLink(from, engine)).toBe(to))
})
