// Quick estimate in the browser: the same bookkeeping as the full simulation, on a simplified orbit.
// Simplified: circular-or-Kepler orbit with the average pull of the equator's bulge, a formula for the Sun, a cylindrical shadow.
// tests/estimate.test.ts compares it with the full Basilisk result for every demo.
import type { RfLink, Scenario, Vec3 } from '../types'
import { BODIES, MARGINS } from './defaults'
import { add, cross, dot, len, mul, unit } from './geometry'

const MU = 3.98600436e14, RE = 6378136.6, J2 = 1.0826267e-3, FLUX = 1361, RAD = Math.PI / 180
const WGS_A = 6378137, WGS_E2 = 6.69437999014e-3, OMEGA_SUN = 2 * Math.PI / (365.2421897 * 86400)

export type Tone = 'good' | 'tight' | 'bad'
export interface Estimate {
  madeW: number; usedW: number; lostW: number; wantedW: number; marginW: number
  shadowMin: number; shadowYearMin: number; shadowUse: number; shadowLastsH: number | null; dip: number; minSoc: number
  collectedMB: number; canSendMB: number; lostMB: number; onlyHealth: boolean; storageFull: boolean; hasData: boolean
  massKg: number; massLimitKg: number | null
  hours: number
  tones: { power: Tone; battery: Tone; data: Tone | null; mass: Tone | null }
}

const julian = (iso: string) => Date.parse(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z') / 86400000 + 2440587.5
/** Earth rotation angle, measured in the J2000 frame. */
const era = (jd: number) => 2 * Math.PI * ((0.779057273264 + 1.00273781191135448 * (jd - 2451545)) % 1)
/** Unit vector to the Sun (J2000) and the sunlight strength at that distance. */
export function sun(jd: number): { dir: Vec3; flux: number } {
  const n = jd - 2451545, g = (357.528 + 0.9856003 * n) * RAD, L = 280.46 + 0.9856474 * n - 3.82e-5 * n
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, eps = 23.439 * RAD, r = 1.00014 - 0.01671 * Math.cos(g)
  return { dir: [Math.cos(lam), Math.sin(lam) * Math.cos(eps), Math.sin(lam) * Math.sin(eps)], flux: FLUX / (r * r) }
}

interface Elements { a: number; e: number; i: number; raan: number; argp: number; M0: number; jd0: number; mean?: boolean }
const trueToMean = (f: number, e: number) => { const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(f / 2), Math.sqrt(1 + e) * Math.cos(f / 2)); return E - e * Math.sin(E) }
const eccentric = (M: number, e: number) => { let E = M; for (let j = 0; j < 12; j++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); return E }
const meanToTrue = (M: number, e: number) => { const E = eccentric(M, e); return 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)) }

export function elements(s: Scenario): Elements {
  const o = s.orbit, jd0 = julian(s.simulation.start_utc)
  if (o.type === 'sun_synchronous') {
    const a = RE + o.altitude_km * 1e3, n = Math.sqrt(MU / a ** 3)
    const i = Math.acos(Math.max(-1, -OMEGA_SUN / (1.5 * n * J2 * (RE / a) ** 2)))
    const meanSun = 280.46 + 0.9856474 * (jd0 - 2451545)
    return { a, e: 0, i, raan: (meanSun + 15 * (o.ltan_hours - 12)) * RAD, argp: 0, M0: o.true_anomaly_deg * RAD, jd0 }
  }
  if (o.type === 'keplerian') {
    const a = o.semi_major_axis_km ? o.semi_major_axis_km * 1e3 : RE + (o.altitude_km ?? 550) * 1e3
    return { a, e: o.eccentricity, i: o.inclination_deg * RAD, raan: o.raan_deg * RAD, argp: o.arg_perigee_deg * RAD, M0: trueToMean(o.true_anomaly_deg * RAD, o.eccentricity), jd0 }
  }
  if (o.type === 'tle') {
    const l1 = o.line1.trim(), l2 = o.line2.trim(), yy = Number(l1.slice(18, 20)), day = Number(l1.slice(20, 32))
    const n = Number(l2.slice(52, 63)) * 2 * Math.PI / 86400, e = Number('0.' + l2.slice(26, 33).trim())
    return { a: Math.cbrt(MU / (n * n)), e, i: Number(l2.slice(8, 16)) * RAD, raan: Number(l2.slice(17, 25)) * RAD, argp: Number(l2.slice(34, 42)) * RAD, M0: Number(l2.slice(43, 51)) * RAD,
      jd0: Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) / 86400000 + 2440587.5 + day - 1, mean: true }
  }
  const jd = julian(o.epoch_utc)
  let r = o.position_m, v = o.velocity_m_s
  if (o.frame === 'ECEF') {
    const th = era(jd), c = Math.cos(th), sn = Math.sin(th), w = 7.292115e-5
    const rot = (x: Vec3): Vec3 => [c * x[0] - sn * x[1], sn * x[0] + c * x[1], x[2]]
    v = rot(add(v, cross([0, 0, w], r))); r = rot(r)
  }
  const R = len(r), h = cross(r, v), node: Vec3 = [-h[1], h[0], 0]
  const ev = add(mul(cross(v, h), 1 / MU), mul(r, -1 / R)), e = len(ev), a = 1 / (2 / R - dot(v, v) / MU)
  const i = Math.acos(h[2] / len(h)), raan = Math.atan2(node[1], node[0]), nh = unit(node)
  const round = e < 1e-6, ref = round ? nh : unit(ev)
  const argp = round ? 0 : Math.atan2(dot(cross(nh, ref), unit(h)), dot(nh, ref))
  const f = Math.atan2(dot(cross(ref, unit(r)), unit(h)), dot(ref, unit(r)))
  return { a, e, i, raan, argp, M0: trueToMean(f, e), jd0: jd }
}

/** The size of the orbit averaged over a turn, from its size at one moment (Brouwer's first-order term). The bulge of the Earth
 * makes the momentary size swing by about 9 km in low orbit. Left in, the satellite would be minutes out of place after three days. */
function averaged(el: Elements): Elements {
  if (el.mean) return el
  const f = el.e > 0 ? meanToTrue(el.M0, el.e) : el.M0, q = (1 + el.e * Math.cos(f)) / (1 - el.e ** 2), si2 = Math.sin(el.i) ** 2
  const swing = J2 / 2 * (RE / el.a) ** 2 * ((2 - 3 * si2) * (q ** 3 - (1 - el.e ** 2) ** -1.5) + 3 * si2 * q ** 3 * Math.cos(2 * (el.argp + f)))
  return { ...el, a: el.a / (1 + swing) }
}
function propagator(el: Elements): (t: number) => { r: Vec3; v: Vec3 } {
  const n0 = Math.sqrt(MU / el.a ** 3), p = el.a * (1 - el.e ** 2), k = 1.5 * J2 * (RE / p) ** 2 * n0, ci = Math.cos(el.i), si = Math.sin(el.i)
  const dRaan = -k * ci, dArgp = k * (2 - 2.5 * si * si), n = n0 + k * Math.sqrt(1 - el.e ** 2) * (1 - 1.5 * si * si)
  return (t) => {
    const M = el.M0 + n * t
    const E = el.e > 0 ? eccentric(M, el.e) : M
    const f = el.e > 0 ? 2 * Math.atan2(Math.sqrt(1 + el.e) * Math.sin(E / 2), Math.sqrt(1 - el.e) * Math.cos(E / 2)) : M
    const R = el.a * (1 - el.e * Math.cos(E)), W = el.raan + dRaan * t, u = el.argp + dArgp * t + f
    const cW = Math.cos(W), sW = Math.sin(W), cu = Math.cos(u), su = Math.sin(u)
    return { r: [R * (cW * cu - sW * su * ci), R * (sW * cu + cW * su * ci), R * su * si], v: [-(cW * su + sW * cu * ci), -(sW * su - cW * cu * ci), cu * si] }
  }
}

/** Position (m) and velocity (m/s) at the first moment, on axes fixed to the stars. */
export function stateAt(s: Scenario): { r: Vec3; v: Vec3 } {
  const el = elements(s), { r } = propagator(el)(0), h = Math.sqrt(MU * el.a * (1 - el.e ** 2))
  const n: Vec3 = [Math.sin(el.i) * Math.sin(el.raan), -Math.sin(el.i) * Math.cos(el.raan), Math.cos(el.i)], peri: Vec3 = [Math.cos(el.raan) * Math.cos(el.argp) - Math.sin(el.raan) * Math.sin(el.argp) * Math.cos(el.i), Math.sin(el.raan) * Math.cos(el.argp) + Math.cos(el.raan) * Math.sin(el.argp) * Math.cos(el.i), Math.sin(el.argp) * Math.sin(el.i)]
  return { r, v: mul(cross(n, add(unit(r), mul(peri, el.e))), MU / h) }
}

interface Site { r: Vec3; up: Vec3; sinMin: number; minSun: number | null }
function site(g: { lat_deg: number; lon_deg: number; alt_m: number; min_elevation_deg: number; min_sun_elevation_deg?: number | null }): Site {
  const la = g.lat_deg * RAD, lo = g.lon_deg * RAD, N = WGS_A / Math.sqrt(1 - WGS_E2 * Math.sin(la) ** 2), h = g.alt_m ?? 0
  const up: Vec3 = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]
  return { r: [(N + h) * up[0], (N + h) * up[1], (N * (1 - WGS_E2) + h) * up[2]], up, sinMin: Math.sin(g.min_elevation_deg * RAD), minSun: g.min_sun_elevation_deg ?? null }
}

const ATM_LOSS = [[0, 10.2], [2.5, 4.6], [5, 2.1], [10, 1.1], [30, 0.4], [45, 0.3], [90, 0]]
const ATM_FREQ = [[2, 1], [4, 1.1], [8, 1.3], [12, 1.6], [18, 2.2], [22, 3.5], [30, 3], [40, 4]]
function interp(tab: number[][], x: number): number {
  if (x <= tab[0][0]) return tab[0][1]
  for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) return tab[i - 1][1] + (tab[i][1] - tab[i - 1][1]) * (x - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0])
  return tab[tab.length - 1][1]
}
/** Speed the radio link supports, kbit/s. Same method as armaans_basilisk/link.py. */
export function linkRate(k: RfLink, range_m: number, elevation_deg: number, off_deg: number, gt: number | null | undefined): number {
  const f = k.frequency_MHz, fspl = 20 * Math.log10(range_m / 1000) + 20 * Math.log10(f) + 32.44778
  const atm = k.atmospheric_loss_dB ?? interp(ATM_LOSS, elevation_deg) * interp(ATM_FREQ, f / 1000)
  const point = k.antenna_beamwidth_deg ? Math.min(25, 12 * (off_deg / k.antenna_beamwidth_deg) ** 2) : k.tx_pointing_loss_dB
  const cn0 = 10 * Math.log10(k.tx_power_W) - k.tx_line_loss_dB + k.tx_gain_dBi - point - fspl - k.polarization_loss_dB - atm - k.ionospheric_loss_dB - k.rain_loss_dB - k.other_loss_dB + (gt ?? k.station_g_over_t_dBK) + 228.6
  let best = 0
  for (const m of k.modes) if (cn0 - 10 * Math.log10(m.rate_kbps * 1000) - k.implementation_loss_dB - m.required_ebn0_dB >= k.required_margin_dB) best = Math.max(best, m.rate_kbps * k.protocol_efficiency)
  return best
}

/** Average over a free tumble of each panel's share of full sun, starting from the given spin. */
function tumbleShares(s: Scenario, sunN: Vec3): number[] {
  const a = s.spacecraft.attitude, I = [0, 1, 2].map((i) => s.spacecraft.inertia_kg_m2[i][i])
  const normals = s.spacecraft.solar_panels.map((p) => unit(p.normal_body)), out = normals.map(() => 0)
  let w = a.tumble_rate_deg_s.map((x) => x * RAD) as Vec3, sB = rotateMrp(a.tumble_start_mrp ?? [0, 0, 0], sunN)
  const speed = len(w)
  if (speed < 1e-6) return normals.map((n) => Math.max(0, dot(n, sB)))
  const h = 6 * RAD / speed, N = Math.min(4000, Math.ceil(6 * 3600 / h))
  const wd = (x: Vec3): Vec3 => [(I[1] - I[2]) * x[1] * x[2] / I[0], (I[2] - I[0]) * x[2] * x[0] / I[1], (I[0] - I[1]) * x[0] * x[1] / I[2]]
  for (let k = 0; k < N; k++) {
    normals.forEach((n, i) => { out[i] += Math.max(0, dot(n, sB)) / N })
    const m = add(w, mul(wd(w), h / 2)), sm = add(sB, mul(cross(sB, w), h / 2))
    sB = unit(add(sB, mul(cross(sm, m), h))); w = add(w, mul(wd(m), h))
  }
  return out
}
/** [BN] v for an MRP attitude. */
function rotateMrp(q: Vec3, v: Vec3): Vec3 {
  const s2 = dot(q, q), a = cross(q, v), b = cross(q, a), k = (1 + s2) ** 2
  return [0, 1, 2].map((i) => v[i] + (8 * b[i] - 4 * (1 - s2) * a[i]) / k) as Vec3
}

/** The longest time in shadow on any orbit in the coming year, minutes. The season turns the orbit against the Sun. */
function yearShadow(el: Elements): number {
  const n = Math.sqrt(MU / el.a ** 3), p = el.a * (1 - el.e ** 2), dRaan = -1.5 * J2 * (RE / p) ** 2 * n * Math.cos(el.i), R = el.a * (1 + el.e)
  let worst = 0
  for (let day = 0; day < 366; day += 3) {
    const W = el.raan + dRaan * day * 86400, h: Vec3 = [Math.sin(el.i) * Math.sin(W), -Math.sin(el.i) * Math.cos(W), Math.cos(el.i)]
    const sinB = dot(h, sun(el.jd0 + day).dir), cosB = Math.sqrt(1 - sinB * sinB), c = Math.sqrt(Math.max(0, 1 - (RE / R) ** 2)) / Math.max(1e-9, cosB)
    if (c < 1) worst = Math.max(worst, Math.acos(c) / n * 2 / 60)
  }
  return worst
}

const RESTART = 0.05
export function estimate(s: Scenario, stepS = 30): Estimate {
  const el = averaged(elements(s)), at = propagator(el), sp = s.spacecraft, c = sp.comms, a = sp.attitude, ls = sp.power_losses ?? { array_to_bus: 1, battery_charge: 1, battery_discharge: 1 }
  const T = 2 * Math.PI * Math.sqrt(el.a ** 3 / MU), hours = Math.min(s.simulation.duration_hours, 72), n = Math.max(2, Math.ceil(hours * 3600 / stepS))
  const stations = s.ground_stations.map(site), targets = s.targets.map(site), used = s.ground_stations.map((g) => !c.stations || c.stations.includes(g.name))
  const panels = sp.solar_panels.map((p) => ({ n: unit(p.normal_body), W: p.area_m2 * p.efficiency }))
  const s0 = sun(el.jd0), tumble = a.mode === 'tumbling' ? tumbleShares(s, s0.dir) : null
  const p = unit(a.pointing_axis_body), rules = a.plan.map((r) => ({ when: r.when, axis: unit(r.axis_body) }))
  const dt = stepS, sec: Vec3 = unit(a.secondary_axis_body)
  // the direction that counts for sunlight when the body can still roll about the aimed side
  const sunSide = panels.reduce((m, q) => add(m, mul(q.n, q.W)), [0, 0, 0] as Vec3)

  // ---- 1. geometry at every step
  const act = new Int16Array(n), site_ = new Int16Array(n), lit = new Uint8Array(n), over = new Uint8Array(n), pass = new Uint8Array(n)
  const watts = new Float64Array(n), base = new Float64Array(n), rate = new Float64Array(n), aim: number[] = new Array(n).fill(0), seen: number[][] = []
  const full = (u: Vec3, k: number, sunDir: Vec3, flux: number) => {  // side k aimed along u, rolled to face the panels to the Sun
    const cu = dot(u, sunDir), su = Math.sqrt(Math.max(0, 1 - cu * cu)), ax = k < 0 ? p : rules[k].axis
    const side = add(sunSide, mul(ax, -dot(sunSide, ax))), q = len(side) > 1e-9 ? unit(side) : null
    return panels.reduce((w, x) => w + x.W * flux * Math.max(0, dot(x.n, ax) * cu + (q ? dot(x.n, q) : 0) * su), 0)
  }
  for (let j = 0; j < n; j++) {
    const t = j * dt, jd = el.jd0 + t / 86400, { r, v } = at(t), S = sun(jd), th = era(jd), ct = Math.cos(th), st = Math.sin(th)
    const rE: Vec3 = [ct * r[0] + st * r[1], -st * r[0] + ct * r[1], r[2]], sE: Vec3 = [ct * S.dir[0] + st * S.dir[1], -st * S.dir[0] + ct * S.dir[1], S.dir[2]]
    const along = dot(r, S.dir), off2 = dot(r, r) - along * along
    lit[j] = along < 0 && off2 < RE * RE ? 0 : 1
    const look = (g: Site) => { const d = add(rE, mul(g.r, -1)), R = len(d); return { d, R, sinEl: dot(d, g.up) / R } }
    const vis: number[] = []
    stations.forEach((g, i) => { const q = look(g); if (q.sinEl >= g.sinMin) vis.push(i) })
    seen.push(vis)
    pass[j] = vis.length ? 1 : 0
    const tg = targets.findIndex((g) => (g.minSun === null || dot(g.up, sE) >= Math.sin(g.minSun * RAD)) && look(g).sinEl >= g.sinMin)
    over[j] = tg >= 0 ? 1 : 0
    let k = -1, spot = -1
    for (let i = 0; i < rules.length && k < 0; i++) {
      if (rules[i].when === 'target_access' && tg >= 0) { k = i; spot = tg }
      if (rules[i].when === 'ground_pass' && vis.length) { k = i; spot = vis[0] }
    }
    act[j] = k; site_[j] = spot
    // power the panels would make
    const rh = unit(r), back = (x: Vec3): Vec3 => [ct * x[0] - st * x[1], st * x[0] + ct * x[1], x[2]]
    if (tumble) base[j] = panels.reduce((w, x, i) => w + x.W * S.flux * tumble[i], 0)
    else if (a.mode === 'sun_pointing') base[j] = panels.reduce((w, x) => w + x.W * S.flux * Math.max(0, dot(x.n, p)), 0)
    else if (a.mode === 'nadir_pointing') {
      const xb = mul(p, -1), yb = unit(add(sec, mul(xb, -dot(sec, xb)))), zb = cross(xb, yb), h = unit(cross(r, v)), al = cross(h, rh)
      const sB = add(add(mul(xb, dot(S.dir, rh)), mul(yb, dot(S.dir, al))), mul(zb, dot(S.dir, h)))
      base[j] = panels.reduce((w, x) => w + x.W * S.flux * Math.max(0, dot(x.n, sB)), 0)
    } else if (a.mode === 'inertial') { const sB = rotateMrp(a.inertial_mrp, S.dir); base[j] = panels.reduce((w, x) => w + x.W * S.flux * Math.max(0, dot(x.n, sB)), 0) }
    else { const g = stations[Math.max(0, s.ground_stations.findIndex((x) => x.name === a.target_station))]; base[j] = g ? full(unit(back(add(g.r, mul(rE, -1)))), -1, S.dir, S.flux) : 0 }
    watts[j] = base[j]
    if (k >= 0) {
      const u = unit(back(add((rules[k].when === 'target_access' ? targets : stations)[spot].r, mul(rE, -1))))
      watts[j] = full(u, k, S.dir, S.flux)
      const rest = a.mode === 'nadir_pointing' ? mul(rh, -1) : S.dir  // where the resting side points
      aim[j] = Math.acos(Math.max(-1, Math.min(1, dot(rules[k].axis, p) * dot(rest, u)))) / RAD
    }
    // what a station could take now
    if (c.enabled) {
      const steer = rules.some((q) => q.when === 'ground_pass')
      for (const i of vis) {
        if (!used[i]) continue
        if (c.link) {
          const q = look(stations[i]), u = unit(back(mul(q.d, -1))), ant = unit(c.link.antenna_axis_body)
          let off = 0
          if (k >= 0 && rules[k].when === 'ground_pass') off = Math.acos(Math.max(-1, Math.min(1, dot(ant, rules[k].axis)))) / RAD
          else if (a.mode === 'nadir_pointing') { const xb = mul(p, -1), yb = unit(add(sec, mul(xb, -dot(sec, xb)))), zb = cross(xb, yb), h = unit(cross(r, v)), al = cross(h, rh); off = Math.acos(Math.max(-1, Math.min(1, dot(ant, add(add(mul(xb, dot(u, rh)), mul(yb, dot(u, al))), mul(zb, dot(u, h))))))) / RAD }
          else if (a.mode === 'sun_pointing') off = Math.acos(Math.max(-1, Math.min(1, dot(ant, p) * dot(u, S.dir)))) / RAD
          rate[j] = Math.max(rate[j], linkRate(c.link, q.R, Math.asin(q.sinEl) / RAD, off, s.ground_stations[i].g_over_t_dBK))
        } else if (!steer || (k >= 0 && rules[k].when === 'ground_pass' && i === spot)) rate[j] = c.downlink_rate_kbps
      }
    }
  }
  // turning takes time: on the way out and back the panels make about the average of the two
  if (rules.length) for (let j = 0; j < n; j++) {
    const edge = act[j] >= 0 && (j === 0 || act[j - 1] < 0) ? -1 : act[j] >= 0 && (j === n - 1 || act[j + 1] < 0) ? 1 : 0
    if (!edge) continue
    const m = Math.round(aim[j] / a.slew_rate_deg_s / dt)
    for (let q = 1; q <= m; q++) { const i = j + edge * q; if (i < 0 || i >= n || act[i] >= 0) break; watts[i] = Math.min(watts[i], (base[i] + watts[j]) / 2) }
  }

  // ---- 2. switches, battery and data
  const cap = sp.battery.capacity_Wh * 3600
  let E = cap * sp.battery.initial_soc, dead = false, store = c.initial_storage_MB * 8000, made = 0, room = 0, filled = false, since = -1, spilt = 0
  let gen = 0, use = 0, lost = 0, want = 0, peak = 0, dip = 0, low = 1, shadowJ = 0, shadowS = 0
  const shed = sp.loads.map(() => false), whole = Math.floor(hours * 3600 / T) * T || hours * 3600
  let counted = 0
  for (let j = 0; j < n; j++) {
    const soc = E / cap, t = j * dt
    if (soc <= 1e-6) dead = true; else if (soc >= RESTART) dead = false
    let W = 0, unserved = 0, kbps = c.enabled && !dead ? c.housekeeping_kbps : 0
    sp.loads.forEach((l, i) => {
      const isTarget = l.when === 'target_access', aimed = !isTarget || !rules.some((r) => r.when === 'target_access') || (act[j] >= 0 && rules[act[j]].when === 'target_access')
      let on = l.when === 'always' || (l.when === 'sunlight' && lit[j]) || (l.when === 'eclipse' && !lit[j]) || (l.when === 'ground_pass' && pass[j]) || (isTarget && over[j] && aimed)
      if (l.min_soc > 0) { if (soc < l.min_soc) shed[i] = true; else if (soc > l.min_soc + 0.05) shed[i] = false; if (shed[i]) on = false }
      if (on && dead) { unserved += l.power_W; on = false }
      if (on) { W += l.power_W; kbps += l.data_rate_kbps }
    })
    if (a.control === 'reaction_wheels' && a.mode !== 'tumbling') W += 3 * a.wheel_power_W
    if (c.enabled) {
      since = rate[j] > 0 ? (since < 0 ? t : since) : -1
      const R = rate[j] > 0 && t - since >= c.acquisition_s && !dead ? rate[j] : 0
      room += R * dt; made += kbps * dt; store += kbps * dt
      if (R > 0 && soc >= c.min_soc && store > 0) { store -= Math.min(store, R * dt); W += c.transmitter_power_W }
      const capKb = c.storage_capacity_MB * 8000
      if (store > capKb) { spilt += store - capKb; store = capKb; filled = true }
    }
    const G = lit[j] ? watts[j] : 0, net = ls.array_to_bus * G - W, stored = net > 0 ? net * ls.battery_charge : net / ls.battery_discharge
    if (!lit[j]) { shadowJ += (W + unserved) / ls.battery_discharge * dt; shadowS += dt }
    if (t < whole) {
      const need = W + unserved, nn = ls.array_to_bus * G - need, ns = nn > 0 ? nn * ls.battery_charge : nn / ls.battery_discharge
      gen += G * dt; use += W * dt; want += need * dt; lost += (G - need - ns) * dt; counted += dt
    }
    E = Math.max(0, Math.min(cap, E + stored * dt))
    const q = E / cap
    peak = Math.max(peak, q); dip = Math.max(dip, peak - q); low = Math.min(low, q)
  }
  let run = 0, longest = 0
  for (let j = 0; j < n; j++) { run = lit[j] ? 0 : run + dt; longest = Math.max(longest, run) }
  const days = hours / 24, madeW = gen / counted, usedW = use / counted, wantedW = want / counted, lostW = lost / counted, marginW = madeW - wantedW - lostW
  const collectedMB = made / 8000 / days, canSendMB = room / 8000 / days, hasData = c.enabled && made > 0
  const shadowLastsH = shadowS > 0 && shadowJ > 0 ? cap / (shadowJ / shadowS) / 3600 : null
  const yearMin = yearShadow(el), shadowW = shadowS > 0 ? shadowJ / shadowS : wantedW / ls.battery_discharge
  const massLimitKg = sp.form_factor === 'custom' ? null : BODIES[sp.form_factor].massLimit
  const inW = madeW - lostW
  return {
    madeW, usedW, lostW, wantedW, marginW, shadowMin: longest / 60, shadowYearMin: Math.max(yearMin, longest / 60), shadowUse: shadowW * yearMin * 60 / cap, shadowLastsH: shadowLastsH ?? (shadowW > 0 ? cap / shadowW / 3600 : null), dip, minSoc: low, collectedMB, canSendMB, lostMB: spilt / 8000 / days, onlyHealth: !sp.loads.some((l) => l.data_rate_kbps > 0), storageFull: filled, hasData, massKg: sp.mass_kg, massLimitKg, hours,
    tones: {
      power: inW >= wantedW * MARGINS.power ? 'good' : inW >= wantedW ? 'tight' : 'bad',
      battery: low < sp.battery.min_soc_alarm || dip > MARGINS.dipTight ? 'bad' : dip > MARGINS.dipGood ? 'tight' : 'good',
      data: !hasData ? null : canSendMB >= collectedMB * MARGINS.data && !filled ? 'good' : canSendMB >= collectedMB && !filled ? 'tight' : 'bad',
      mass: massLimitKg === null ? null : sp.mass_kg <= massLimitKg * MARGINS.mass ? 'good' : sp.mass_kg <= massLimitKg ? 'tight' : 'bad',
    },
  }
}
