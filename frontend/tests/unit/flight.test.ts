// Is the globe drawn in the right place? Compared with the file the old Cesium view drew, and with Basilisk's own contact times.
import { describe, expect, it } from 'vitest'
import ref from '../fixtures/flight_reference.json' with { type: 'json' }
import { Flight, elevation, ground, type Quat, type Viz } from '../../src/model/flight'
import type { Vec3 } from '../../src/types'

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** Angle between two attitudes, degrees. */
const apart = (a: number[], b: number[]) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI
/** Undo the turn from Earth-fixed to the globe's axes. */
const earthFixed = (q: Quat, turn: number): Quat => { const z = -Math.sin(turn / 2), w = Math.cos(turn / 2); return [w * q[0] - z * q[1], w * q[1] + z * q[0], w * q[2] + z * q[3], w * q[3] - z * q[2]] }

describe.each(Object.entries(ref))('%s', (_, r) => {
  const f = new Flight(r.viz as unknown as Viz)
  it('flies where the old view drew it, within 100 m', () => {
    for (const x of r.truth) {
      expect(dist(f.ecef(x.t), x.r_m), `t = ${x.t}`).toBeLessThan(100)
      expect(dist(f.position(x.t), f.still(x.r_m as Vec3, x.t))).toBeLessThan(100)
    }
  })
  it('is turned the way the old view drew it, within 3 degrees', () => {
    for (const x of r.truth) expect(apart(earthFixed(f.attitude(x.t), f.viz.omega_earth * x.t), x.q), `t = ${x.t}`).toBeLessThan(3)
  })
  it('rises and sets at each station when Basilisk says so', () => {
    expect(r.passes.length).toBeGreaterThan(1)
    for (const p of r.passes) {
      const g = r.stations.find((s) => s.name === p.station)!
      const at = (t: number) => elevation(g, f.ecef(t)) - g.min_elevation_deg
      // the moment the drawn satellite crosses the station's lowest angle, found by halving
      const cross = (a: number, b: number) => { const up = at(b) > at(a); for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (at(m) > 0 === up) b = m; else a = m } return (a + b) / 2 }
      const mid = (p.aos_s + p.los_s) / 2
      if (p.aos_s > 60) expect(Math.abs(cross(p.aos_s - 60, mid) - p.aos_s), `${p.station} rise`).toBeLessThan(3)
      if (!p.truncated && p.los_s < f.end - 60) expect(Math.abs(cross(mid, p.los_s + 60) - p.los_s), `${p.station} set`).toBeLessThan(3)
    }
  })
})
it('puts places where the standard Earth shape puts them', () => {
  // WGS84: 45 N 0 E at 0 m, from the defining formulas (EPSG guidance note 7-2)
  expect(dist(ground(0, 90), [0, 6378137, 0])).toBeLessThan(0.01)
  expect(dist(ground(90, 0), [0, 0, 6356752.314])).toBeLessThan(0.01)
  expect(dist(ground(45, 0), [4517590.879, 0, 4487348.409])).toBeLessThan(0.01)
})
