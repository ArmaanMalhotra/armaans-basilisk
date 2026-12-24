// The live satellite beside the inputs.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Attitude, Vec3 } from '../types'
import { shape, unit, type Shape } from '../model/geometry'
import type { Scenario } from '../types'
import { COLOR, hideWhenLost } from './palette'
import { SatelliteModel, type PartGroup } from './satellite'

export const SUN: Vec3 = unit([-0.78, 0.5, 0.36])
export const EARTH: Vec3 = [0, -1, 0]
const V = (v: Vec3) => new THREE.Vector3(...v)

/** Rotation that puts body axis a on world direction w, and body axis b as near as it can to world direction x. */
export function aim(a: Vec3, w: Vec3, b: Vec3, x: Vec3): THREE.Quaternion {
  const frame = (z: THREE.Vector3, s: THREE.Vector3) => {
    const y = new THREE.Vector3().crossVectors(z, s)
    if (y.lengthSq() < 1e-6) y.crossVectors(z, Math.abs(z.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0))
    y.normalize()
    return new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z)
  }
  const body = frame(V(unit(a)), V(unit(b))), world = frame(V(unit(w)), V(unit(x)))
  return new THREE.Quaternion().setFromRotationMatrix(world.multiply(body.transpose()))
}
function pose(a: Attitude, s: Shape): THREE.Quaternion {
  const across: Vec3 = s.wings[0]?.dir ?? [1, 0, 0]
  if (a.mode === 'sun_pointing') return aim(a.pointing_axis_body, SUN, across, [1, 0.15, 0.3])
  if (a.mode === 'nadir_pointing') return aim(a.pointing_axis_body, EARTH, a.secondary_axis_body, [1, 0, 0])
  if (a.mode === 'ground_station_tracking') return aim(a.pointing_axis_body, unit([0.4, -1, 0.2]), across, [1, 0, 0])
  return aim([0, 0, 1], [0, 1, 0], [1, 0, 0], [1, 0, 0])
}

export const canDraw3d = (() => { let ok: boolean | null = null; return () => { if (ok === null) { try { ok = !!document.createElement('canvas').getContext('webgl2') } catch { ok = false } } return ok } })()

/** Soft studio light, made once per renderer. */
export function studio(r: THREE.WebGLRenderer): THREE.Texture {
  const p = new THREE.PMREMGenerator(r), t = p.fromScene(new RoomEnvironment(), 0.04).texture
  p.dispose()
  return t
}
const FOV = 32
const reach = (w: Shape['wings'][number]) => Math.hypot(...w.root.map((r, i) => r + w.dir[i] * w.length))

export class BuildScene {
  readonly model = new SatelliteModel()
  onPick: (g: PartGroup) => void = () => {}
  onHover: (g: PartGroup | null) => void = () => {}
  private r: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private cam = new THREE.PerspectiveCamera(FOV, 1, 0.01, 200)
  private ctl: OrbitControls
  private body = new THREE.Group()
  private want = new THREE.Quaternion()
  private spin: THREE.Vector3 | null = null
  private frame = 0
  private frameNow = 0
  private bodyKey = ''
  private see = 0
  private showArrows = 0
  private arrows = 0.55
  private sun: THREE.Group
  private earth: THREE.Group
  private span: THREE.LineSegments
  private raf = 0
  private last = 0
  private dirty = true
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches
  private ro: ResizeObserver
  private labels: { sun: HTMLElement; earth: HTMLElement; size: HTMLElement }
  private look: THREE.Vector3 | null = null  // body direction to bring into view
  private down: [number, number] | null = null
  private visible = true
  private io: IntersectionObserver

  constructor(private host: HTMLElement) {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.r.setPixelRatio(Math.min(2, devicePixelRatio))
    this.r.toneMapping = THREE.ACESFilmicToneMapping
    this.r.toneMappingExposure = 1.15
    const el = this.r.domElement
    hideWhenLost(el)
    el.style.display = 'block'; el.setAttribute('role', 'img'); el.tabIndex = -1
    host.append(el)
    this.scene.environment = studio(this.r)
    this.scene.environmentIntensity = 0.95
    const key = new THREE.DirectionalLight('#fff3da', 3.2)
    key.position.copy(V(SUN)).multiplyScalar(10)
    const rim = new THREE.DirectionalLight('#9fb8ff', 1.1)
    rim.position.set(5, -2, 4)
    this.scene.add(key, rim, this.body)
    this.body.add(this.model.root)
    this.sun = arrow(COLOR.power); this.earth = arrow('#8fb4e8')
    this.span = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3)), new THREE.LineBasicMaterial({ color: COLOR.dim, transparent: true, opacity: 0.8 }))
    this.span.frustumCulled = false
    this.body.add(this.span)
    this.scene.add(this.sun, this.earth)
    const tag = (cls: string, text: string) => { const e = document.createElement('div'); e.className = `tag ${cls}`; e.textContent = text; host.append(e); return e }
    this.labels = { sun: tag('sun', 'Sun'), earth: tag('earth', 'Earth'), size: tag('size', '') }
    this.ctl = new OrbitControls(this.cam, el)
    this.ctl.enablePan = false; this.ctl.enableDamping = true; this.ctl.dampingFactor = 0.08
    this.ctl.autoRotate = !this.still; this.ctl.autoRotateSpeed = 0.7
    this.ctl.addEventListener('start', () => { this.ctl.autoRotate = false; this.look = null })
    this.ctl.addEventListener('change', () => { this.dirty = true })
    this.cam.position.set(0.3, 0.42, 1)
    el.addEventListener('pointermove', (e) => { if (e.buttons) return; const g = this.hit(e); el.style.cursor = g ? 'pointer' : 'grab'; this.onHover(g) })
    el.addEventListener('pointerleave', () => this.onHover(null))
    el.addEventListener('pointerdown', (e) => { this.down = [e.clientX, e.clientY] })
    el.addEventListener('pointerup', (e) => { if (this.down && Math.hypot(e.clientX - this.down[0], e.clientY - this.down[1]) < 5) { const g = this.hit(e); if (g) this.onPick(g) } this.down = null })
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(host)
    this.io = new IntersectionObserver((x) => { this.visible = x[0].isIntersecting; this.dirty = true }); this.io.observe(host)
    this.size()
    const loop = (t: number) => { this.raf = requestAnimationFrame(loop); if (this.visible) this.step(Math.min(0.1, (t - this.last) / 1000 || 0.016)); this.last = t }
    this.raf = requestAnimationFrame(loop)
  }

  set(s: Scenario) {
    const sh = shape(s), key = sh.dims.join(), a = s.spacecraft.attitude
    this.model.update(sh)
    // keep the view still while a wing grows, and step back only when it would not fit
    if (key !== this.bodyKey) this.frame = sh.radius / 0.78
    else if (sh.radius > this.frame * 0.95) this.frame = sh.radius / 0.9
    else if (sh.radius < this.frame * 0.45) this.frame = sh.radius / 0.78
    if (!this.bodyKey) this.frameNow = this.frame
    this.bodyKey = key
    this.want.copy(pose(a, sh))
    this.spin = a.mode === 'tumbling' ? new THREE.Vector3(...a.tumble_rate_deg_s).multiplyScalar(Math.PI / 180 * 8) : null  // drawn 8 times faster than life
    if (this.frameNow === this.frame && !this.spin) this.body.quaternion.copy(this.want)
    this.measure(sh)
    this.dirty = true
  }
  /** Look at a group. With turn, swing round until the part is in sight. */
  focus(g: string | null, turn = false) {
    if (turn && !this.still) {
      const s = this.model.shape, n = g === 'payload' ? s?.payloads[0]?.side : g === 'radio' ? s?.antenna?.side : g === 'panels' ? s?.wings[0]?.normal ?? s?.patches[0]?.normal : null
      this.look = n ? V(n) : null
    }
    this.model.highlight(g === 'power' || g === 'body' || g === 'panels' || g === 'payload' || g === 'radio' ? g : null)
    this.see = g === 'power' ? 1 : 0
    this.showArrows = g === 'pointing' || g === 'orbit' ? 1 : 0
    this.dirty = true
  }

  /** A measuring line along the longest side of the satellite, with its real length. */
  private measure(s: Shape) {
    const off = s.radius * 0.09, wing = [...s.wings].sort((p, q) => reach(q) - reach(p))[0], mid = (v: Vec3) => V(v)
    let a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3
    if (wing) {  // along the wingspan, just beyond their edge
      const row = s.wings.filter((w) => Math.abs(w.dir[0] * wing.dir[0] + w.dir[1] * wing.dir[1] + w.dir[2] * wing.dir[2]) > 0.5), tip = (w: typeof wing) => mid(w.root).addScaledVector(V(w.dir), w.length)
      out = V(wing.across)
      const edge = Math.max(...row.map((w) => w.width)) / 2 + off, ends = row.map(tip).sort((p, q) => p.dot(V(wing.dir)) - q.dot(V(wing.dir)))
      a = (row.length > 1 ? ends[0] : mid(wing.root)).clone().addScaledVector(out, edge); b = ends[ends.length - 1].clone().addScaledVector(out, edge)
    } else {
      const k = s.dims[0] >= s.dims[1] && s.dims[0] >= s.dims[2] ? 0 : s.dims[1] >= s.dims[2] ? 1 : 2, o = k === 0 ? 1 : 0
      out = new THREE.Vector3().setComponent(o, 1)
      a = new THREE.Vector3().setComponent(o, s.dims[o] / 2 + off).setComponent(k, -s.dims[k] / 2); b = a.clone().setComponent(k, s.dims[k] / 2)
      const other = 3 - k - o; a.setComponent(other, s.dims[other] / 2); b.setComponent(other, s.dims[other] / 2)
    }
    const L = a.distanceTo(b), t = out.clone().multiplyScalar(off * 0.4)
    const pts = [a, b, a.clone().sub(t), a.clone().add(t), b.clone().sub(t), b.clone().add(t)], arr = this.span.geometry.attributes.position as THREE.BufferAttribute
    pts.forEach((p, i) => arr.setXYZ(i, p.x, p.y, p.z)); arr.needsUpdate = true
    this.span.userData.mid = a.clone().add(b).multiplyScalar(0.5).addScaledVector(out, off * 1.5)
    this.labels.size.textContent = L >= 1 ? `${L.toPrecision(3)} m` : `${Math.round(L * 100)} cm`
  }

  private hit(e: PointerEvent): PartGroup | null {
    const b = this.r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), this.cam)
    ray.params.Line.threshold = 0
    return (ray.intersectObject(this.model.root, true).find((x) => (x.object as THREE.Mesh).isMesh && x.object.visible)?.object.userData.group as PartGroup) ?? null
  }
  private size() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    this.r.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true
  }

  private step(dt: number) {
    const ease = 1 - Math.exp(-dt / 0.12), auto = this.ctl.autoRotate
    if (this.spin) { const w = this.spin, a = w.length() * dt; if (a > 0 && !this.still) this.body.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(w.clone().normalize(), a)) }
    const turning = !this.spin && this.body.quaternion.angleTo(this.want) > 1e-3, zooming = Math.abs(this.frameNow - this.frame) > this.frame * 1e-3
    const fading = Math.abs(this.model.xray - this.see) > 1e-3 || Math.abs(this.arrows - (0.55 + 0.45 * this.showArrows)) > 1e-3
    if (!(auto || turning || zooming || fading || this.spin || this.look || !this.model.settled || this.dirty)) return
    this.dirty = false
    if (turning) this.body.quaternion.slerp(this.want, ease)
    this.model.setXray(this.model.xray + (this.see - this.model.xray) * ease)
    this.arrows += (0.55 + 0.45 * this.showArrows - this.arrows) * ease
    this.model.tick(dt)
    // distance: the frame radius fills the shorter side of the window
    const fit = (R: number) => 1.02 * R / Math.sin(FOV / 2 * Math.PI / 180) / Math.min(1, this.cam.aspect)
    const before = this.frameNow || this.frame
    this.frameNow += (this.frame - this.frameNow) * ease
    const dist = this.cam.position.length(), ratio = this.ctl.minDistance ? dist / fit(before) : 1
    this.cam.position.setLength(fit(this.frameNow) * ratio)
    this.ctl.minDistance = fit(this.frameNow) * 0.25; this.ctl.maxDistance = fit(this.frameNow) * 2.5
    this.cam.near = this.frameNow * 0.05; this.cam.far = this.frameNow * 40; this.cam.updateProjectionMatrix()
    if (this.look) {
      const n = this.look.clone().applyQuaternion(this.want), c = this.cam.position.clone().normalize(), goal = 0.62
      if (this.spin || n.dot(c) >= goal - 0.01) this.look = null
      else {
        const L = this.cam.position.length()
        c.lerp(n, Math.min(1, dt * 2.2)); c.y = Math.max(-0.8, Math.min(0.8, c.y))
        if (c.clone().normalize().distanceTo(this.cam.position.clone().normalize()) < 1e-4) this.look = null
        this.cam.position.copy(c.setLength(L)); this.dirty = true
      }
    }
    this.ctl.update(dt)
    const R = this.frameNow
    for (const [g, dir, at, l] of [[this.sun, V(SUN), 0.86, 0.22], [this.earth, V(EARTH), 0.76, 0.14]] as const) {
      g.position.copy(dir).multiplyScalar(R * at); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.scale.setScalar(R * l)
      g.children.forEach((c) => { ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = this.arrows })
    }
    this.r.render(this.scene, this.cam)
    this.label(this.labels.sun, V(SUN).multiplyScalar(R * 1.15)); this.label(this.labels.earth, V(EARTH).multiplyScalar(R * 0.96))
    this.label(this.labels.size, this.body.localToWorld((this.span.userData.mid as THREE.Vector3 ?? new THREE.Vector3()).clone()))
  }
  private label(e: HTMLElement, p: THREE.Vector3, dy = 0) {
    p.project(this.cam)
    e.style.transform = `translate(-50%,-50%) translate(${((p.x + 1) / 2 * this.host.clientWidth).toFixed(1)}px,${((1 - p.y) / 2 * this.host.clientHeight + dy).toFixed(1)}px)`
  }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.io.disconnect(); this.ctl.dispose(); this.model.dispose(); this.r.dispose(); this.host.replaceChildren() }
}

function arrow(color: string): THREE.Group {
  const g = new THREE.Group(), m = () => new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false })
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.8, 8), m()), head = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 20), m())
  shaft.position.y = 0.4; head.position.y = 0.9
  g.add(shaft, head)
  return g
}

/** Small still pictures of satellites, for the Open menu. */
export function portraits(designs: Scenario[], w = 320, h = 200): string[] {
  if (!canDraw3d()) return designs.map(() => '')
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  r.setSize(w, h); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15
  const env = studio(r), out = designs.map((s) => {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(FOV, w / h, 0.01, 200), model = new SatelliteModel(), sh = shape(s)
    scene.environment = env; scene.environmentIntensity = 0.6
    const key = new THREE.DirectionalLight('#fff3da', 3.2)
    key.position.copy(V(SUN)); scene.add(key, model.root)
    model.update(sh, true)
    model.root.quaternion.copy(s.spacecraft.attitude.mode === 'tumbling' ? aim([0, 0, 1], unit([0.6, 0.7, 0.4]), [1, 0, 0], [0.3, 0, 1]) : aim([0, 0, 1], unit([-0.25, 0.55, 0.8]), sh.wings[0]?.dir ?? [1, 0, 0], [1, 0.2, 0]))
    cam.position.copy(new THREE.Vector3(0.35, 0.25, 1).normalize().multiplyScalar(sh.radius / Math.sin(FOV / 2 * Math.PI / 180) * 0.98)); cam.lookAt(0, 0, 0)
    r.render(scene, cam)
    const url = r.domElement.toDataURL('image/png')
    model.dispose()
    return url
  })
  env.dispose(); r.dispose(); r.forceContextLoss()
  return out
}
