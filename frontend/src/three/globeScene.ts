// The flying satellite over the Earth. Positions come from the engine; only the size of the satellite is changed, and the page says so.
import * as THREE from 'three'
import type { Scenario, Vec3 } from '../types'
import { shape, type Shape } from '../model/geometry'
import { Flight, RE, elevation, ground, upAt } from '../model/flight'
import { studio } from './buildScene'
import { Earth, Ribbon, eye, veil, type Stop } from './globeParts'
import { COLOR, hideWhenLost } from './palette'
import { SatelliteModel } from './satellite'

export interface Layers { data: boolean; solar: boolean; camera: boolean; shadow: boolean }
export interface Pin { name: string; kind: 'station' | 'target'; x: number; y: number; seen: boolean; live: boolean }
export interface Frame { pins: Pin[]; sat: { x: number; y: number; size: number }; grown: number; facing: number | null; aimed: boolean }
export type ViewName = 'whole' | 'close'

const FOV = 32, HALF = Math.tan(FOV / 2 * Math.PI / 180), RAD = Math.PI / 180
const V = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2])
const A = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z]
const C = (c: string) => new THREE.Color(c)
const smooth = (x: number) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k) }
const Y = new THREE.Vector3(0, 1, 0)

export class GlobeScene {
  t = 0
  onFrame: (f: Frame) => void = () => {}
  onView: (v: ViewName) => void = () => {}
  /** Share of the window kept clear on the left, for text. */
  inset = 0
  /** Pixels kept clear on the right, for the switches. */
  aside = 0
  readonly model = new SatelliteModel()
  private r: THREE.WebGLRenderer
  private cam = new THREE.PerspectiveCamera(FOV, 1, 1, 10)
  private back = new THREE.Scene(); private over = new THREE.Scene(); private front = new THREE.Scene(); private lines = new THREE.Scene(); private craft = new THREE.Scene()
  private earth = new Earth(); private veilEarth = new Earth()
  private body = new THREE.Group()
  private key = new THREE.DirectionalLight('#fff3da', 3.4); private shine = new THREE.HemisphereLight('#7f9bd0', '#101622', 0.5)
  private orbit = new Ribbon(700, { width: 1.8, behind: 0.16 })
  private link = new Ribbon(4, { width: 2.4, pulses: 1, behind: 0, depth: true }); private halo = new Ribbon(4, { width: 11, soft: true, depth: true })
  private rays = new Ribbon(16, { width: 1.6, pulses: 3, depth: true }); private rings = new Ribbon(600, { width: 1.5, behind: 0 }); private look = new Ribbon(4, { width: 1.5, depth: true })
  private beam = veil(0.02, 1, COLOR.data, { from: 0.3, to: 0.015, edge: 0.45, depth: true })
  private sight = veil(0.02, 1, '#ffffff', { from: 0.22, to: 0.05, edge: 0.5, depth: true })
  private umbra = veil(1, 1, '#6d7686', { from: 0.2, to: 0, edge: 0.97 })
  private flight: Flight | null = null
  private design: Scenario | null = null
  private sh: Shape | null = null
  private best: number[] = []
  private layers: Layers = { data: true, solar: true, camera: false, shadow: false }
  // camera: z is the natural log of the distance to what we look at
  private z = 0; private zTo = 0; private far = { az: 0, el: 0.35 }; private near = { az: 3.75, el: 0.3 }
  private zWhole = 0; private zClose = 0; private zMin = 0; private zMax = 0
  private raf = 0; private dirty = true; private alive = true; private clock = 0; private last = 0
  private ro: ResizeObserver
  private touches = new Map<number, [number, number]>()
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private host: HTMLElement) {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    this.r.setPixelRatio(Math.min(2, devicePixelRatio)); this.r.setClearColor(COLOR.bg); this.r.autoClear = false
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.15
    host.appendChild(this.r.domElement)
    this.r.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab'
    this.back.add(this.earth.solid, this.earth.coast); this.earth.coast.renderOrder = 1
    this.over.add(this.veilEarth.solid, this.veilEarth.coast); this.veilEarth.coast.renderOrder = 1
    this.craft.environment = studio(this.r)
    this.craft.add(this.body, this.key, this.key.target, this.shine); this.body.add(this.model.root)
    this.lines.add(this.umbra, this.rings.mesh, this.orbit.mesh)
    this.front.add(this.beam, this.sight, this.halo.mesh, this.link.mesh, this.rays.mesh, this.look.mesh)
    this.model.matte = true
    hideWhenLost(this.r.domElement)
    this.controls(this.r.domElement)
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(host); this.size()
    const loop = (now: number) => {
      if (!this.alive) return
      this.raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016); this.last = now
      if (host.offsetParent !== null) this.step(dt)
    }
    this.raf = requestAnimationFrame(loop)
  }

  load(design: Scenario, flight: Flight, keepView = false) {
    this.design = design; this.flight = flight; this.sh = shape(design)
    this.model.update(this.sh, true)
    this.best = flight.viz.panel_series.map((i) => Math.max(1e-6, ...flight.viz.panel_W[i]))
    const R = this.sh.radius
    this.zMin = Math.log(R * 2.2); this.zClose = Math.log(R * 4.6); this.size()
    if (!keepView) { this.t = this.opening(); this.far = this.bestSide(); this.z = this.zTo = this.zWhole }
    this.dirty = true
  }
  /** Start just before the first contact that moves real data, so the beam is seen early. */
  private opening(): number {
    const s = this.flight!.viz.sending, top = Math.max(0, ...s.map((x) => x[3])), first = s.find((x) => x[3] > 0.5 * top)
    return first ? Math.max(0, first[0] - 150) : 0
  }
  /** Look from where the orbit is an open curve, day and night both show, and the satellite starts in front. */
  private bestSide() {
    const f = this.flight!, p = V(f.position(this.t)), q = V(f.position(this.t + 300)), n = p.clone().cross(q).normalize(), sun = V(f.sun(this.t)), later = q.normalize()
    let best = { az: 0, el: 0.36 }, top = -Infinity
    for (const el of [0.36, 0.15]) for (let a = 0; a < 72; a++) {
      const az = a * 5 * RAD, d = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el))
      const open = Math.acos(Math.min(1, Math.abs(d.dot(n)))) / RAD, day = d.dot(sun), at = later.dot(d)
      const score = -Math.abs(open - 52) / 40 - Math.abs(day - 0.35) * 0.9 - Math.max(0, 0.45 - at) * 2.5
      if (score > top) { top = score; best = { az, el } }
    }
    return best
  }
  setTime(t: number) { if (t !== this.t) { this.t = t; this.dirty = true } }
  setLayers(l: Layers) { this.layers = l; this.dirty = true }
  setView(v: ViewName) { this.zTo = v === 'whole' ? this.zWhole : this.zClose; if (this.still) this.z = this.zTo; this.dirty = true; this.onView(v) }
  get view(): ViewName { return this.zTo > (this.zWhole + this.zClose) / 2 ? 'whole' : 'close' }

  // ------------------------------------------------------------------ hands
  private zoom(by: number) { const v = this.view; this.zTo = Math.max(this.zMin, Math.min(this.zMax, this.zTo + by)); this.dirty = true; if (v !== this.view) this.onView(this.view) }
  private controls(el: HTMLElement) {
    const spread = () => { const p = [...this.touches.values()]; return p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 }
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); this.touches.set(e.pointerId, [e.clientX, e.clientY]); el.style.cursor = 'grabbing' })
    el.addEventListener('pointermove', (e) => {
      const p = this.touches.get(e.pointerId)
      if (!p) return
      const wide = spread(), dx = e.clientX - p[0], dy = e.clientY - p[1]
      this.touches.set(e.pointerId, [e.clientX, e.clientY])
      if (this.touches.size > 1) { if (wide) this.zoom(-Math.log(spread() / wide) * 2.2 * (this.z > this.zWhole - 2 ? 1 : 1.6)); return }
      const w = this.blend(this.z), g = 0.0052, a = w < 0.5 ? this.far : this.near
      a.az -= dx * g * (w < 0.5 ? 0.8 : 1); a.el = Math.max(-1.35, Math.min(1.35, a.el + dy * g * (w < 0.5 ? 0.8 : 1)))
      this.dirty = true
    })
    const up = (e: PointerEvent) => { this.touches.delete(e.pointerId); el.style.cursor = 'grab' }
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.addEventListener('dblclick', () => this.setView(this.view === 'whole' ? 'close' : 'whole'))
    // with Ctrl or a trackpad pinch, or once zoomed in, the wheel zooms; a plain wheel scrolls the page down to the detail
    el.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && this.view === 'whole') return; e.preventDefault(); this.zoom((e.deltaY || e.deltaX) * (e.ctrlKey ? 0.03 : 0.006)) }, { passive: false })
  }
  nudge(by: number) { this.zoom(by) }

  private size() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    this.r.setSize(w, h, false); this.cam.aspect = w / h
    const clear = w * (1 - this.inset) - this.aside, orbit = this.flight ? Math.max(...[0, 0.25, 0.5, 0.75].map((k) => V(this.flight!.ecef(k * Math.min(this.flight!.end, this.flight!.viz.period_s))).length())) : RE * 1.1
    if (this.inset) this.cam.setViewOffset(w, h, (this.aside - w * this.inset) / 2, 0, w, h); else this.cam.clearViewOffset()
    const was = this.zWhole, fill = Math.min(1, clear / h)
    this.zWhole = Math.log(orbit * 1.17 / Math.sin(Math.atan(HALF * fill))); this.zMax = this.zWhole + 0.5
    if (this.z === was || !this.z) this.z = this.zWhole
    if (this.zTo === was || !this.zTo) this.zTo = this.zWhole
    this.dirty = true
  }
  /** 0 = looking at the Earth, 1 = looking at the satellite. */
  private blend(z: number) { return smooth((this.zWhole - z) / (this.zWhole - Math.log(RE * 0.35))) }

  // ------------------------------------------------------------------ one picture
  private step(dt: number) {
    const f = this.flight, sh = this.sh, d = this.design
    if (!f || !sh || !d) return
    const moving = Math.abs(this.zTo - this.z) > 1e-4, live = this.layers.data && f.sending(this.t) || this.layers.solar && !f.dark(this.t)
    if (!moving && !this.dirty && !live && this.model.settled) return
    this.dirty = false
    if (!this.still) this.clock += dt
    this.z = moving ? this.z + (this.zTo - this.z) * (1 - Math.exp(-dt / 0.32)) : this.zTo
    const t = this.t, sat = V(f.position(t)), vel = V(f.position(Math.min(f.end, t + 5))).sub(V(f.position(Math.max(0, t - 5)))), sun = V(f.sun(t)), lit = f.dark(t) ? 0 : 1
    // ---- camera
    const w = this.blend(this.z), up = sat.clone().normalize(), cross = up.clone().cross(vel).normalize(), along = cross.clone().cross(up), dist = Math.exp(this.z)
    const ball = (az: number, el: number, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) => x.clone().multiplyScalar(Math.cos(el) * Math.cos(az)).addScaledVector(y, Math.cos(el) * Math.sin(az)).addScaledVector(z, Math.sin(el))
    const dFar = ball(this.far.az, this.far.el, new THREE.Vector3(1, 0, 0), Y, new THREE.Vector3(0, 0, 1)), dNear = ball(this.near.az, this.near.el, along, cross, up)
    const dir = turnTo(dFar, dNear, w), look = sat.clone().multiplyScalar(w), at = look.clone().addScaledVector(dir, dist)
    const floor = RE * 1.02
    if (at.length() < floor) at.setLength(floor)
    const roll = new THREE.Vector3(0, 0, 1).lerp(up, w).normalize(), gaze = look.clone().sub(at)
    this.cam.up.copy(roll); this.cam.position.set(0, 0, 0); this.cam.lookAt(gaze)
    eye.value.copy(at).divideScalar(RE)
    // ---- satellite, drawn larger than life when far away
    const rel = sat.clone().sub(at), D = rel.length(), W = this.host.clientWidth, H = this.host.clientHeight, short = Math.min(W * (1 - this.inset), H)
    const want = short * 0.068 * D * HALF * 2 / H, k = Math.max(1, want / sh.radius), R = k * sh.radius
    const q = f.attitude(t), Q = new THREE.Quaternion(q[0], q[1], q[2], q[3])
    this.body.position.copy(rel); this.body.quaternion.copy(Q); this.body.scale.setScalar(k)
    const dead = f.dead(t), send = this.layers.data ? f.sending(t) : null
    this.model.setLive(this.layers.solar ? this.best.map((b, i) => f.panel(i, t) / b) : [], new Set(d.spacecraft.loads.flatMap((l, i) => (l.payload_type && f.on(i, t) && !dead ? [i] : []))), !!send, null)
    this.model.tick(dt)
    this.key.position.copy(rel).addScaledVector(sun, R * 10); this.key.target.position.copy(rel); this.key.target.updateMatrixWorld()
    this.key.intensity = 3.4 * lit; this.craft.environmentIntensity = 0.24 + 0.2 * lit
    this.shine.position.copy(up)
    // ---- how far is it behind the Earth?
    const o = at.clone().divideScalar(RE), ray = rel.clone().normalize(), b = o.dot(ray), miss = Math.sqrt(Math.max(0, o.lengthSq() - b * b)), hid = b < 0 && D / RE > -b ? smooth((1 - miss) / 0.05) : 0
    const turn = f.viz.omega_earth * t
    // ---- orbit: one turn, half behind and half ahead
    const P = f.viz.period_s, stops: Stop[] = [], bright = C('#dfe7f5')
    const t0 = Math.max(0, Math.min(f.end - P, t - P / 2)), times = [...Array.from({ length: 181 }, (_, i) => t0 + i * P / 180), ...[1, 3, 8, 20].flatMap((x) => [t - x, t + x])].sort((x, y) => x - y)
    for (const x of times) { if (x < 0 || x > f.end) continue; stops.push({ at: A(V(f.position(x)).sub(at)), color: bright, alpha: (f.dark(x) ? 0.2 : 0.8) * (1 - 0.6 * w) }) }
    this.orbit.draw([stops])
    // ---- data
    let facing: number | null = null
    this.beam.visible = false; const beam: Stop[][] = [], halo: Stop[][] = [], cy = C(COLOR.data)
    const from = this.model.antennaPoint(), side = sh.antenna?.side
    if (send && from && side) {
      const s = d.ground_stations[send.station], g = V(f.still(ground(s.lat_deg, s.lon_deg, s.alt_m), t)).sub(at), a = V(from).multiplyScalar(k).applyQuaternion(Q).add(rel), bore = V(side).applyQuaternion(Q), reach = g.distanceTo(a)
      facing = bore.angleTo(g.clone().sub(rel)) / RAD  // from where the satellite really is, not from the enlarged antenna
      const half = sh.antenna!.beam_deg / 2, ok = facing <= half + 1
      beam.push([{ at: A(a), color: cy, alpha: 1, s: 0 }, { at: A(g), color: cy, alpha: 1, s: 1 }])
      if (half < 15) halo.push([{ at: A(a), color: cy, alpha: ok ? 0.5 : 0.15 }, { at: A(g), color: cy, alpha: ok ? 0.3 : 0.1 }])
      this.beam.visible = true
      const len = half < 15 ? reach : Math.min(reach * 0.8, R * 9), wide = Math.tan(Math.min(half, 60) * RAD) * len
      this.beam.position.copy(a); this.beam.quaternion.setFromUnitVectors(Y, bore); this.beam.scale.set(wide, len, wide)
      ;(this.beam.material as THREE.ShaderMaterial).uniforms.uAlpha.value = half < 15 ? 1.2 - w : 0.8 - 0.3 * w  // close up, the eye is inside a narrow beam
    }
    this.link.draw(beam); this.halo.draw(halo)
    const rate = send ? Math.max(0, Math.log10(send.kbps * 1000)) : 0  // 1 kbit/s = 3, 1 Mbit/s = 6, 1 Gbit/s = 9
    // ---- sunlight on the panels
    const rays: Stop[][] = []
    if (this.layers.solar && lit) {
      const x = new THREE.Vector3().crossVectors(sun, Math.abs(sun.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : Y).normalize(), y = sun.clone().cross(x), sy = C(COLOR.power)
      const made = f.value('made_W', t) > 0
      for (const [i, j] of [[0, 0], [0.75, 0.3], [-0.75, -0.3], [0.32, -0.75], [-0.32, 0.75]]) {
        const foot = rel.clone().addScaledVector(x, i * R * 0.62).addScaledVector(y, j * R * 0.62)
        rays.push([{ at: A(foot.clone().addScaledVector(sun, R * 3.4)), color: sy, alpha: 0, s: 0 }, { at: A(foot.clone().addScaledVector(sun, R * 1.9)), color: sy, alpha: made ? 0.75 : 0.25, s: 0.5 }, { at: A(foot.clone().addScaledVector(sun, R * 0.25)), color: sy, alpha: made ? 0.55 : 0.15, s: 1 }])
      }
    }
    this.rays.draw(rays)
    // ---- what the payload can see
    const rings: Stop[][] = [], see: Stop[][] = [], pay = sh.payloads[0]
    this.sight.visible = false
    if (this.layers.camera && pay) {
      const on = f.on(pay.load, t) && !dead, white = C('#ffffff'), from = V(pay.centre).addScaledVector(V(pay.side), pay.size * 0.5).multiplyScalar(k).applyQuaternion(Q).add(rel), bore = V(pay.side).applyQuaternion(Q)
      const low = Math.min(...d.targets.map((x) => x.min_elevation_deg))
      if (Number.isFinite(low)) rings.push(this.circle(up, at, Math.acos(RE * Math.cos(low * RAD) / sat.length()) - low * RAD, white, on ? 0.85 : 0.4))
      const hit = onEarth(from.clone().add(at), bore)
      if (hit) {
        const g = hit.sub(at), len = g.distanceTo(from)
        see.push([{ at: A(from), color: white, alpha: on ? 0.9 : 0.35 }, { at: A(g), color: white, alpha: on ? 0.9 : 0.2 }])
        if (on) { this.sight.visible = true; this.sight.position.copy(from); this.sight.quaternion.setFromUnitVectors(Y, bore); this.sight.scale.set(len * 0.09, len, len * 0.09) }
      } else see.push([{ at: A(from), color: white, alpha: 0.35 }, { at: A(from.clone().addScaledVector(bore, R * 4)), color: white, alpha: 0 }])
    }
    this.rings.draw(rings); this.look.draw(see)
    this.umbra.visible = this.layers.shadow
    if (this.layers.shadow) { this.umbra.position.copy(at).negate(); this.umbra.quaternion.setFromUnitVectors(Y, sun.clone().negate()); this.umbra.scale.set(RE, RE * 3.2, RE) }
    // ---- draw
    const n0 = Math.max(0.01, Math.min(D * 0.05, Math.max(D - R * 1.6, D * 0.02)))
    this.cam.near = n0; this.cam.far = Math.max(1e8, D * 10); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld()
    this.earth.place(this.cam, A(sun), turn, 1, true, 1 - 0.75 * w); this.veilEarth.place(this.cam, A(sun), turn, 0.82 * hid, false)
    for (const l of [this.orbit, this.halo, this.rings, this.look]) l.view(W, H, n0)
    this.link.view(W, H, n0, this.clock * (0.25 + 0.12 * rate), 1 + rate * 1.5)
    this.rays.view(W, H, n0, this.clock * 0.9)
    this.r.clear()
    this.r.render(this.back, this.cam); this.r.render(this.lines, this.cam)
    this.r.clearDepth(); this.r.render(this.craft, this.cam)
    if (hid > 0.001) this.r.render(this.over, this.cam)
    this.r.render(this.front, this.cam)
    // ---- labels
    const px = (v: THREE.Vector3) => { const p = v.clone().project(this.cam); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, front: p.z < 1 } }
    const pin = (p: { name: string; lat_deg: number; lon_deg: number; alt_m?: number }, kind: Pin['kind'], isOn: boolean): Pin => {
      const g = V(f.still(ground(p.lat_deg, p.lon_deg, p.alt_m ?? 0), t)), n = V(f.still(upAt(p.lat_deg, p.lon_deg), t)), v = g.clone().sub(at), s = px(v)
      return { name: p.name, kind, x: s.x, y: s.y, seen: s.front && n.dot(v) < -v.length() * 0.04, live: isOn }
    }
    const shooting = this.layers.camera && pay !== undefined && f.on(pay.load, t) && !dead, spot = f.ecef(t)
    const targets = d.targets.length ? d.targets.map((p) => pin(p, 'target', shooting && elevation({ ...p, alt_m: p.alt_m ?? 0 }, spot) >= p.min_elevation_deg)) : []
    const sp = px(rel)
    this.onFrame({ pins: [...d.ground_stations.map((p, i) => pin(p, 'station', send?.station === i)), ...targets], sat: { x: sp.x, y: sp.y, size: R / D / HALF / 2 * H }, grown: k, facing, aimed: facing !== null && facing <= sh.antenna!.beam_deg / 2 + 1 })
  }
  private circle(up: THREE.Vector3, at: THREE.Vector3, angle: number, color: THREE.Color, alpha: number): Stop[] {
    const x = new THREE.Vector3().crossVectors(up, Math.abs(up.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : Y).normalize(), y = up.clone().cross(x)
    return Array.from({ length: 97 }, (_, i) => { const a = i / 96 * 2 * Math.PI; return { at: A(up.clone().multiplyScalar(Math.cos(angle)).addScaledVector(x, Math.sin(angle) * Math.cos(a)).addScaledVector(y, Math.sin(angle) * Math.sin(a)).multiplyScalar(RE * 1.001).sub(at)), color, alpha } })
  }
  dispose() {
    this.alive = false; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.model.dispose(); this.earth.dispose(); this.veilEarth.dispose()
    for (const l of [this.orbit, this.link, this.halo, this.rays, this.rings, this.look]) l.dispose()
    for (const m of [this.beam, this.sight, this.umbra]) { m.geometry.dispose(); (m.material as THREE.Material).dispose() }
    this.craft.environment?.dispose(); this.r.dispose(); this.r.forceContextLoss(); this.host.replaceChildren()
  }
}
/** Swing from one direction to another by a share w. */
function turnTo(a: THREE.Vector3, b: THREE.Vector3, w: number): THREE.Vector3 {
  return a.clone().applyQuaternion(new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(a, b), w))
}
/** Where a line of sight first meets the ground. */
function onEarth(p: THREE.Vector3, d: THREE.Vector3): THREE.Vector3 | null {
  const b = p.dot(d), q = b * b - p.lengthSq() + RE * RE
  return q > 0 && b < 0 ? p.clone().addScaledVector(d, -b - Math.sqrt(q)) : null
}
