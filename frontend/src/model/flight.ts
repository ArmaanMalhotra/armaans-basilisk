// A flown mission: where the satellite is, how it is turned and what it is doing at any moment. All from the engine's output.
import type { Vec3 } from '../types'

export interface Viz {
  start_utc: string; duration_s: number; period_s: number; omega_earth: number
  t: number[]; r: number[]; tq: number[]; q: number[]; sun: [Vec3, Vec3]
  soc: number[]; made_W: number[]; used_W: number[]; lost_W: number[]; panel_W: number[][]; panel_series: number[]
  storage_MB: number[] | null; generated_MB: number[] | null; downlinked_MB: number[] | null; lost_MB: number[] | null
  dark: [number, number][]; dead: [number, number][]; sending: [number, number, number, number][]; loads: [number, number][][]
}
export type Series = 'soc' | 'made_W' | 'used_W' | 'lost_W' | 'storage_MB' | 'generated_MB' | 'downlinked_MB' | 'lost_MB'
export type Quat = [number, number, number, number]

export const RE = 6378137, RP = 6356752.314245
const RAD = Math.PI / 180
/** A place on the ground, Earth-fixed axes, metres. */
export function ground(lat: number, lon: number, alt = 0): Vec3 {
  const la = lat * RAD, lo = lon * RAD, e2 = 1 - (RP / RE) ** 2, N = RE / Math.sqrt(1 - e2 * Math.sin(la) ** 2)
  return [(N + alt) * Math.cos(la) * Math.cos(lo), (N + alt) * Math.cos(la) * Math.sin(lo), (N * (1 - e2) + alt) * Math.sin(la)]
}
/** Straight up at a place. */
export const upAt = (lat: number, lon: number): Vec3 => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)]
/** Last index with a[i] <= t. */
export function before(a: ArrayLike<number>, t: number): number {
  let lo = 0, hi = a.length - 1
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m] <= t) lo = m; else hi = m - 1 }
  return lo
}
const within = <T extends [number, number, ...number[]]>(spans: T[], t: number): T | null => {
  let lo = 0, hi = spans.length - 1
  while (lo <= hi) { const m = (lo + hi) >> 1; if (t < spans[m][0]) hi = m - 1; else if (t >= spans[m][1]) lo = m + 1; else return spans[m] }
  return null
}

export class Flight {
  readonly end: number
  readonly start: number
  constructor(readonly viz: Viz) { this.end = viz.duration_s; this.start = Date.parse(viz.start_utc) }

  /** Earth-fixed position in metres, through the four nearest samples. */
  ecef(t: number): Vec3 {
    const { t: T, r } = this.viz, n = T.length, i = Math.max(0, Math.min(n - 4, before(T, t) - 1)), out: Vec3 = [0, 0, 0]
    for (let a = i; a < Math.min(n, i + 4); a++) {
      let w = 1000
      for (let b = i; b < Math.min(n, i + 4); b++) if (b !== a) w *= (t - T[b]) / (T[a] - T[b])
      out[0] += w * r[3 * a]; out[1] += w * r[3 * a + 1]; out[2] += w * r[3 * a + 2]
    }
    return out
  }
  /** Earth-fixed to the axes the globe is drawn in. Those match Earth at the start and do not turn with it. */
  still(v: Vec3, t: number): Vec3 {
    const a = this.viz.omega_earth * t, c = Math.cos(a), s = Math.sin(a)
    return [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]]
  }
  position(t: number): Vec3 { return this.still(this.ecef(t), t) }
  /** Body axes to the globe's axes. */
  attitude(t: number): Quat {
    const { tq, q } = this.viz, i = Math.max(0, Math.min(tq.length - 2, before(tq, t))), j = 4 * i, f = Math.max(0, Math.min(1, (t - tq[i]) / (tq[i + 1] - tq[i])))
    const d = q[j] * q[j + 4] + q[j + 1] * q[j + 5] + q[j + 2] * q[j + 6] + q[j + 3] * q[j + 7], th = Math.acos(Math.min(1, Math.abs(d))), s = Math.sin(th)
    const a = s > 1e-4 ? Math.sin((1 - f) * th) / s : 1 - f, b = (s > 1e-4 ? Math.sin(f * th) / s : f) * Math.sign(d || 1)
    const e = [0, 1, 2, 3].map((k) => a * q[j + k] + b * q[j + 4 + k]), h = this.viz.omega_earth * t / 2, z = Math.sin(h), w = Math.cos(h), L = Math.hypot(...e)
    return [(w * e[0] - z * e[1]) / L, (w * e[1] + z * e[0]) / L, (w * e[2] + z * e[3]) / L, (w * e[3] - z * e[2]) / L]
  }
  sun(t: number): Vec3 {
    const [a, b] = this.viz.sun, f = t / this.end, v = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f), L = Math.hypot(...v)
    return [v[0] / L, v[1] / L, v[2] / L]
  }
  private at(y: number[], t: number): number {
    const T = this.viz.t, i = Math.min(T.length - 2, before(T, t)), f = Math.max(0, Math.min(1, (t - T[i]) / (T[i + 1] - T[i])))
    return y[i] + (y[i + 1] - y[i]) * f
  }
  value(s: Series, t: number): number { const y = this.viz[s]; return y ? this.at(y, t) : 0 }
  panel(i: number, t: number): number { return this.at(this.viz.panel_W[this.viz.panel_series[i]], t) }
  dark(t: number) { return within(this.viz.dark, t) !== null }
  dead(t: number) { return within(this.viz.dead, t) !== null }
  on(load: number, t: number) { return within(this.viz.loads[load] ?? [], t) !== null }
  /** The station receiving now, and the rate in kbit/s. */
  sending(t: number): { station: number; kbps: number } | null { const s = within(this.viz.sending, t); return s ? { station: s[2], kbps: s[3] } : null }
}
/** How high the satellite stands above the horizon, degrees. Both Earth-fixed. */
export function elevation(place: { lat_deg: number; lon_deg: number; alt_m: number }, sat: Vec3): number {
  const p = ground(place.lat_deg, place.lon_deg, place.alt_m), u = upAt(place.lat_deg, place.lon_deg), d = [sat[0] - p[0], sat[1] - p[1], sat[2] - p[2]]
  return Math.asin((d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / Math.hypot(...d)) / RAD
}
