// The satellite, drawn from a Shape in its own axes, in metres. Build and View both use this.
// Every part eases to its new size and place, so a change in an input is a movement on screen.
import * as THREE from 'three'
import type { Shape } from '../model/geometry'
import { cross, dot } from '../model/geometry'
import type { Vec3 } from '../types'
import { COLOR } from './palette'

export type PartGroup = 'body' | 'panels' | 'payload' | 'radio' | 'power'
const EASE_S = 0.09  // time constant: 95% of the way in 0.27 s

const v3 = (v: Vec3) => new THREE.Vector3(v[0], v[1], v[2])
/** Rotation that takes local x, y, z to the given right-handed axes. */
const basis = (x: Vec3, y: Vec3, z: Vec3) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(x), v3(y), v3(z)))
function facing(z: Vec3, along: Vec3): THREE.Quaternion {
  const y = cross(z, along)
  return basis(along, y, z)
}

let cellsCache: THREE.Texture | null = null
/** Solar cells: one tile holds two cells, with cut corners and thin silver lines. */
function cellTexture(): THREE.Texture {
  if (!cellsCache) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, W = 128
    c.width = c.height = W
    g.fillStyle = '#39455c'; g.fillRect(0, 0, W, W)
    for (const x of [0, W / 2]) {
      const a = x + 2.5, b = 2.5, w = W / 2 - 5, h = W - 5, k = 9
      const grad = g.createLinearGradient(a, b, a + w, b + h)
      grad.addColorStop(0, '#16306b'); grad.addColorStop(1, '#0d1d45')
      g.fillStyle = grad
      g.beginPath(); g.moveTo(a + k, b); g.lineTo(a + w - k, b); g.lineTo(a + w, b + k); g.lineTo(a + w, b + h - k); g.lineTo(a + w - k, b + h); g.lineTo(a + k, b + h); g.lineTo(a, b + h - k); g.lineTo(a, b + k); g.closePath(); g.fill()
      g.strokeStyle = 'rgba(150,175,225,0.28)'; g.lineWidth = 1
      for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(a, b + h * i / 4); g.lineTo(a + w, b + h * i / 4); g.stroke() }
    }
    cellsCache = new THREE.CanvasTexture(c)
    cellsCache.colorSpace = THREE.SRGBColorSpace
    cellsCache.wrapS = cellsCache.wrapT = THREE.RepeatWrapping
    cellsCache.anisotropy = 8
  }
  return cellsCache
}

let glowCache: THREE.Texture | null = null
/** The same tile, white where there are cells: a panel at work glows through its cells and keeps its pattern. */
function glowTexture(): THREE.Texture {
  if (!glowCache) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, W = 128
    c.width = c.height = W
    g.fillStyle = '#000'; g.fillRect(0, 0, W, W)
    for (const x of [0, W / 2]) { g.fillStyle = '#fff'; g.fillRect(x + 4, 4, W / 2 - 8, W - 8); g.fillStyle = '#555'; for (let i = 1; i < 4; i++) g.fillRect(x + 4, W * i / 4, W / 2 - 8, 2) }
    glowCache = new THREE.CanvasTexture(c)
    glowCache.wrapS = glowCache.wrapT = THREE.RepeatWrapping; glowCache.anisotropy = 8
  }
  return glowCache
}

const BOX = new THREE.BoxGeometry(1, 1, 1), BOX_EDGES = new THREE.EdgesGeometry(BOX)
const std = (color: string, metalness = 0.5, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, metalness, roughness })
const line = (color = '#a9b8cf', opacity = 0.75) => new THREE.LineBasicMaterial({ color, transparent: true, opacity })
const mesh = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], pos: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) => {
  const o = new THREE.Mesh(g, m)
  o.position.set(...pos); o.scale.set(...scale)
  return o
}
const boxed = (m: THREE.Material | THREE.Material[], pos: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) => {
  const o = mesh(BOX, m, pos, scale)
  o.add(new THREE.LineSegments(BOX_EDGES, line()))
  return o
}
/** A cylinder standing on the surface, axis outwards (+z). */
const tube = (r0: number, r1: number, h: number, m: THREE.Material, z = h / 2, seg = 40, open = false) => {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1, open)
  g.rotateX(Math.PI / 2)
  return mesh(g, m, [0, 0, z])
}
const ring = (r: number, t: number, z: number, m: THREE.Material) => mesh(new THREE.TorusGeometry(r, t, 10, 48), m, [0, 0, z])
const glass = () => new THREE.MeshStandardMaterial({ color: '#0b2036', metalness: 0.9, roughness: 0.08, emissive: '#0a3350', emissiveIntensity: 0.35 })

// ------------------------------------------------------------------ parts, built 1 unit wide with +z outwards
function camera(): THREE.Object3D {
  const g = new THREE.Group(), dark = std('#1b2028', 0.6, 0.5), rim = std('#aeb9c9', 0.9, 0.3)
  g.add(boxed(std('#333b48'), [0, 0, 0.03], [0.92, 0.92, 0.06]), tube(0.4, 0.4, 0.5, dark, 0.3), ring(0.4, 0.022, 0.55, rim), ring(0.4, 0.015, 0.2, rim), tube(0.36, 0.36, 0.02, std('#05070a', 0.2, 0.9), 0.551))
  const lens = mesh(new THREE.SphereGeometry(0.42, 40, 16, 0, Math.PI * 2, 0, 0.82), glass(), [0, 0, 0.27])
  lens.rotation.x = Math.PI / 2
  g.add(lens)
  return g
}
function laser(): THREE.Object3D {
  const g = new THREE.Group(), pale = std('#c3ccd9', 0.7, 0.35), dark = std('#1b2028', 0.6, 0.5)
  g.add(tube(0.42, 0.42, 0.1, std('#333b48'), 0.05), ring(0.42, 0.014, 0.1, pale), boxed(pale, [-0.27, 0, 0.32], [0.07, 0.24, 0.46]), boxed(pale, [0.27, 0, 0.32], [0.07, 0.24, 0.46]))
  const t = new THREE.Group()
  t.position.set(0, 0, 0.42)
  t.add(tube(0.2, 0.2, 0.62, dark, 0.09), ring(0.2, 0.02, 0.4, pale), tube(0.17, 0.17, 0.01, glass(), 0.402), tube(0.055, 0.055, 0.012, pale, 0.41))
  g.add(t)
  return g
}
function horn(): THREE.Object3D {
  const g = new THREE.Group(), pale = std('#c3ccd9', 0.8, 0.35)
  pale.side = THREE.DoubleSide
  g.add(boxed(std('#333b48'), [0, 0, 0.07], [0.7, 0.7, 0.14]), tube(0.09, 0.36, 0.5, pale, 0.39, 40, true), ring(0.36, 0.016, 0.64, pale), tube(0.09, 0.09, 0.02, std('#05070a', 0.2, 0.9), 0.17))
  return g
}
function sensor(): THREE.Object3D {
  const g = new THREE.Group()
  g.add(boxed(std('#4a5464', 0.6, 0.45), [0, 0, 0.16], [0.8, 0.62, 0.32]), boxed(std('#05070a', 0.2, 0.9), [-0.14, 0, 0.325], [0.34, 0.34, 0.02]), tube(0.09, 0.09, 0.12, glass(), 0.36))
  g.children[2].position.x = 0.24
  return g
}
/** Flat radar panel, 1 by 1, with a grid of transmit tiles. */
function radar(nx: number, ny: number): THREE.Object3D {
  const g = new THREE.Group()
  g.add(boxed(std('#8d97a6', 0.55, 0.5), [0, 0, 0.5], [1, 1, 1]))
  const tile = std('#d9b36a', 0.55, 0.4), im = new THREE.InstancedMesh(BOX, tile, nx * ny), m = new THREE.Matrix4()
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) im.setMatrixAt(i * ny + j, m.makeScale(0.82 / nx, 0.82 / ny, 0.16).setPosition(((i + 0.5) / nx - 0.5) * 0.96, ((j + 0.5) / ny - 0.5) * 0.96, 1.04))
  im.frustumCulled = false
  g.add(im)
  return g
}
function rods(): THREE.Object3D {  // four tape rods, real length outside this function
  const g = new THREE.Group(), m = std('#e2c56f', 0.9, 0.35)
  g.add(boxed(std('#333b48'), [0, 0, 0.05], [0.42, 0.42, 0.1]))
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group()
    arm.rotation.z = i * Math.PI / 2 + Math.PI / 4
    const r = mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 8), m)
    r.rotation.z = -Math.PI / 2; r.position.x = 0.5 + 0.12
    const tilt = new THREE.Group()
    tilt.rotation.y = -0.5; tilt.position.z = 0.07
    tilt.add(r); arm.add(tilt); g.add(arm)
  }
  return g
}
function patch(n: number): THREE.Object3D {
  const g = new THREE.Group(), gold = std('#e2b85c', 0.9, 0.3)
  g.add(boxed(std('#e6e9ee', 0.1, 0.6), [0, 0, 0.05], [1, 1, 0.1]))
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.add(mesh(BOX, gold, [((i + 0.5) / n - 0.5) * 0.9, ((j + 0.5) / n - 0.5) * 0.9, 0.11], [0.66 / n, 0.66 / n, 0.03]))
  return g
}
function dish(): THREE.Object3D {
  const g = new THREE.Group(), pale = std('#dfe5ee', 0.35, 0.45), pts: THREE.Vector2[] = []
  pale.side = THREE.DoubleSide
  for (let i = 0; i <= 20; i++) { const r = 0.5 * i / 20; pts.push(new THREE.Vector2(r, 0.72 * r * r)) }
  const bowl = mesh(new THREE.LatheGeometry(pts, 48), pale, [0, 0, 0.2])
  bowl.rotation.x = Math.PI / 2
  g.add(tube(0.12, 0.08, 0.2, std('#333b48'), 0.1), bowl, ring(0.5, 0.012, 0.38, pale), tube(0.045, 0.045, 0.09, std('#e2b85c', 0.9, 0.3), 0.55))
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3, A = new THREE.Vector3(0.44 * Math.cos(a), 0.44 * Math.sin(a), 0.34), B = new THREE.Vector3(0, 0, 0.55)
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([A, B]), line('#dfe5ee', 0.9)))
  }
  return g
}

interface Node { obj: THREE.Object3D; group: PartGroup; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3; onScale?: () => void; panel?: number; cells?: THREE.MeshStandardMaterial[]; load?: number }

export class SatelliteModel {
  readonly root = new THREE.Group()
  shape: Shape | null = null
  /** 0 = solid body, 1 = see through it to the battery. */
  xray = 0
  /** In sunlight as harsh as space, glossy cells would show as plain white. */
  matte = false
  private nodes = new Map<string, Node>()
  private lit: PartGroup | null = null
  private glow = new Map<PartGroup, number>()
  private power: number[] = []
  private charge: number | null = null
  private busy: Set<number> = new Set()
  private sending = false
  private moving = true

  /** Is anything still easing? */
  get settled() { return !this.moving }

  update(s: Shape, instant = false) {
    this.shape = s
    const seen = new Set<string>(), first = this.nodes.size === 0 || instant
    const put = (key: string, group: PartGroup, make: () => THREE.Object3D, pos: Vec3, quat: THREE.Quaternion, scale: Vec3, extra: Partial<Node> = {}) => {
      let n = this.nodes.get(key)
      const P = v3(pos), S = v3(scale)
      if (!n) {
        const obj = make()
        obj.position.copy(P); obj.quaternion.copy(quat); obj.scale.copy(first ? S : S.clone().multiplyScalar(0.02))
        obj.traverse((o) => { o.userData.group = group })
        n = { obj, group, pos: P, quat, scale: S, ...extra }
        this.nodes.set(key, n); this.root.add(obj)
      } else Object.assign(n, { pos: P, quat, scale: S })
      if (first) { n.obj.position.copy(P); n.obj.quaternion.copy(quat); n.obj.scale.copy(S) }
      seen.add(key)
      return n
    }
    const d = s.dims, I = new THREE.Quaternion(), small = Math.max(...d) < 0.5
    // ---- body: a box with seams; CubeSats have four rails
    const cuts = small ? Math.max(0, Math.round(d[2] / 0.1135) - 1) : 2
    put(`body:${cuts}`, 'body', () => {
      const g = new THREE.Group(), box = boxed(std(small ? '#5b6676' : '#6a7484', 0.45, 0.5)), pts: THREE.Vector3[] = []
      for (let i = 1; i <= cuts; i++) { const z = i / (cuts + 1) - 0.5, e = 0.5015; const c = [[-e, -e], [e, -e], [e, e], [-e, e]].map(([x, y]) => new THREE.Vector3(x, y, z)); c.forEach((p, k) => pts.push(p, c[(k + 1) % 4])) }
      g.add(box)
      if (pts.length) g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), line('#0c1015', 0.8)))
      return g
    }, [0, 0, 0], I, d)
    if (small) for (const [i, [x, y]] of [[-1, -1], [1, -1], [1, 1], [-1, 1]].entries())
      put(`rail:${i}`, 'body', () => boxed(std('#c9d2df', 0.85, 0.35)), [x * (d[0] / 2 - 0.0035), y * (d[1] / 2 - 0.0035), 0], I, [0.0095, 0.0095, d[2] + 0.013])
    // ---- wings
    const tile = Math.max(0.08, s.radius / 14)
    const cellFace = (key: string, w: number, h: number) => () => {
      const n = this.nodes.get(key)
      if (!n?.cells) return
      for (const m of n.cells) m.map!.repeat.set(Math.max(1, Math.round(n.obj.scale.x * w / tile)), Math.max(1, Math.round(n.obj.scale.y * h / tile)))
      for (const m of n.cells) m.emissiveMap?.repeat.copy(m.map!.repeat)
    }
    const cellMat = () => {
      const t = cellTexture().clone()
      return new THREE.MeshStandardMaterial({ map: t, metalness: 0.35, roughness: 0.28, emissive: new THREE.Color(COLOR.power), emissiveIntensity: 0, emissiveMap: this.matte ? glowTexture().clone() : null, ...(this.matte && { roughness: 0.62, metalness: 0.2 }) })
    }
    s.wings.forEach((w, i) => {
      const key = `wing:${i}:${w.segments}`, flip = dot(cross(w.across, w.dir), w.normal) < 0, x: Vec3 = flip ? [-w.across[0], -w.across[1], -w.across[2]] : w.across
      const face = cellMat(), n = put(key, 'panels', () => {
        const g = new THREE.Group(), back = std('#8a94a3', 0.4, 0.6), side = std('#aeb9c9', 0.8, 0.4)
        for (let k = 0; k < w.segments; k++) {
          const L = 1 / w.segments
          g.add(boxed([side, side, side, side, face, back], [0, (k + 0.5) * L, 0], [0.985, L * 0.965, 1]))
        }
        return g
      }, w.root, basis(x, w.dir, w.normal), [w.width, w.length, Math.max(0.003, s.radius * 0.004)])
      if (!n.cells) { n.cells = [face]; n.onScale = cellFace(key, 1, 1 / w.segments) } else face.dispose()
      n.panel = w.panel
      // the hinge that holds it
      const k = [0, 1, 2].findIndex((q) => Math.abs(w.dir[q]) > 0.5), gap = Math.abs(w.root[k]) - d[k] / 2
      if (gap > 0 && gap < d[k] * 0.1) for (const t of [-0.32, 0.32])
        put(`hinge:${i}:${t}`, 'panels', () => mesh(BOX, std('#c9d2df', 0.85, 0.35)), [0, 1, 2].map((q) => w.root[q] - w.dir[q] * gap / 2 + w.across[q] * t * w.width) as Vec3, basis(x, w.dir, w.normal), [w.width * 0.05, gap * 1.3, Math.max(0.004, s.radius * 0.006)])
    })
    // ---- cells on the body
    s.patches.forEach((p, i) => {
      const key = `patch:${i}`, u = cross(p.up, p.normal), face = cellMat()
      const n = put(key, 'panels', () => boxed([std('#39455c'), std('#39455c'), std('#39455c'), std('#39455c'), face, std('#39455c')]), p.centre, basis(u, p.up, p.normal), [Math.min(p.width, p.width), p.height, 0.004])
      if (!n.cells) { n.cells = [face]; n.onScale = cellFace(key, 1, 1) } else face.dispose()
      n.panel = p.panel
    })
    // ---- payloads
    for (const p of s.payloads) {
      const q = facing(p.side, p.along)
      if (p.type === 'radar') {
        const ny = Math.max(2, Math.min(8, Math.round(p.short / Math.max(0.03, s.radius * 0.05)))), nx = Math.max(2, Math.min(12, Math.round(ny * p.long / p.short)))
        put(`pay:${p.load}:radar:${nx}:${ny}`, 'payload', () => radar(nx, ny), p.centre, q, [p.long, p.short, Math.max(0.012, p.short * 0.06)]).load = p.load
      } else {
        const make = { camera, laser, radio: horn, sensor }[p.type]
        put(`pay:${p.load}:${p.type}`, 'payload', make, p.centre, q, [p.size, p.size, p.size]).load = p.load
      }
    }
    // ---- antenna
    if (s.antenna) {
      const a = s.antenna, big = Math.max(...d) > 0.5, along: Vec3 = Math.abs(a.side[0]) > 0.5 ? [0, 1, 0] : [1, 0, 0], q = facing(a.side, along)
      const size = a.band === 'uhf' ? Math.max(0.17, d[0] * 0.45) : Math.min(a.size, a.band === 's_band' ? Math.max(0.085, d[0] * 0.25) : big ? 0.4 : 0.09)
      const kind = a.band === 'x_band' ? (big ? 'dish' : 'array') : a.band
      put(`ant:${kind}`, 'radio', () => (kind === 'uhf' ? rods() : kind === 's_band' ? patch(1) : kind === 'array' ? patch(4) : dish()), a.centre, q, [size, size, size])
    }
    // ---- battery, inside
    const b = s.battery
    put('battery', 'power', () => {
      const g = new THREE.Group(), m = std(COLOR.power, 0.3, 0.5)
      m.emissive = new THREE.Color(COLOR.power); m.emissiveIntensity = 0.45
      g.add(boxed(m, [0, 0, 0], [1, 1, 1]))
      const pts: THREE.Vector3[] = []
      for (const t of [-0.25, 0, 0.25]) { const e = 0.503, c = [[-e, -e], [e, -e], [e, e], [-e, e]].map(([x, y]) => new THREE.Vector3(x, y, t)); c.forEach((p, k) => pts.push(p, c[(k + 1) % 4])) }
      g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), line('#3b2f05', 0.9)))
      return g
    }, [0, 0, 0], I, b)
    for (const [k, n] of this.nodes) if (!seen.has(k)) { this.root.remove(n.obj); free(n.obj); this.nodes.delete(k) }
    this.moving = true
    if (first) this.tick(10)
  }

  /** Where the signal leaves the antenna, in body axes. */
  antennaPoint(): Vec3 | null {
    const a = this.shape?.antenna
    if (!a) return null
    const n = [...this.nodes].find(([k]) => k.startsWith('ant:')), h = (n?.[0] === 'ant:dish' ? 0.55 : n?.[0] === 'ant:uhf' ? 0.25 : 0.12) * (n?.[1].scale.x ?? 0)
    return [a.centre[0] + a.side[0] * h, a.centre[1] + a.side[1] * h, a.centre[2] + a.side[2] * h]
  }
  highlight(g: PartGroup | null) { if (g !== this.lit) { this.lit = g; this.moving = true } }
  /** Live state in View: each panel's share of its best power, which power users are on, sending or not, battery charge. */
  setLive(power: number[], on: Set<number>, sending: boolean, charge: number | null) { this.power = power; this.busy = on; this.sending = sending; this.charge = charge; this.moving = true }

  tick(dt: number) {
    if (!this.moving) return
    const k = 1 - Math.exp(-dt / EASE_S)
    let far = 0
    for (const n of this.nodes.values()) {
      far = Math.max(far, n.obj.position.distanceTo(n.pos), n.obj.scale.distanceTo(n.scale), n.obj.quaternion.angleTo(n.quat))
      n.obj.position.lerp(n.pos, k); n.obj.scale.lerp(n.scale, k); n.obj.quaternion.slerp(n.quat, k)
      n.onScale?.()
      const g = this.glow.get(n.group) ?? 0
      n.obj.traverse((o) => {
        const m = (o as THREE.Mesh).material
        if (!m) return
        for (const x of Array.isArray(m) ? m : [m]) this.paint(x, n, g)
      })
    }
    for (const g of ['body', 'panels', 'payload', 'radio', 'power'] as PartGroup[]) {
      const now = this.glow.get(g) ?? 0, to = this.lit === g ? 1 : 0
      far = Math.max(far, Math.abs(to - now))
      this.glow.set(g, now + (to - now) * k)
    }
    this.moving = far > 1e-4
  }

  private paint(m: THREE.Material, n: Node, glow: number) {
    const base = (m.userData.base ??= m instanceof THREE.LineBasicMaterial ? { color: m.color.clone(), opacity: m.opacity } : { emissive: (m as THREE.MeshStandardMaterial).emissive?.clone(), k: (m as THREE.MeshStandardMaterial).emissiveIntensity, opacity: 1 })
    const see = n.group === 'body' ? 1 - 0.86 * this.xray : n.group === 'panels' && n.obj.userData.group && n.cells && n.scale.z === 0.004 ? 1 - 0.75 * this.xray : 1
    if (m instanceof THREE.LineBasicMaterial) { m.color.copy(base.color).lerp(ACCENT, glow); m.opacity = Math.min(1, base.opacity * (n.group === 'body' ? 1 - 0.3 * this.xray : see) + glow * 0.3) }
    else if (m instanceof THREE.MeshStandardMaterial) {
      const cells = n.cells?.includes(m), live = cells ? (this.power[n.panel!] ?? 0) : n.group === 'radio' && this.sending ? 0.5 : n.load !== undefined && this.busy.has(n.load) ? 0.25 : 0
      if (cells && live > glow * 0.4) { m.emissive.set(COLOR.power); m.emissiveIntensity = live * 0.42 }
      else if (live > glow * 0.4) { m.emissive.set(COLOR.data); m.emissiveIntensity = live }
      else if (n.group === 'body' || n.group === 'power') { m.emissive.copy(base.emissive); m.emissiveIntensity = base.k }  // the edges light up; the battery keeps its colour
      else { m.emissive.copy(base.emissive).lerp(ACCENT, glow); m.emissiveIntensity = base.k * (1 - glow) + glow * 0.3 }
      if (m.transparent !== see < 0.999) { m.transparent = see < 0.999; m.needsUpdate = true }
      m.opacity = see; m.depthWrite = see > 0.6
    }
    if (n.group === 'power') { n.obj.visible = this.xray > 0.02; if (m instanceof THREE.MeshStandardMaterial && this.charge !== null) m.emissiveIntensity = 0.1 + 0.8 * this.charge }
  }
  setXray(x: number) { if (Math.abs(x - this.xray) > 1e-4) { this.xray = x; this.moving = true } }
  dispose() { for (const n of this.nodes.values()) free(n.obj); this.nodes.clear() }
}
const ACCENT = new THREE.Color(COLOR.accent)
function free(o: THREE.Object3D) {
  o.traverse((x) => {
    const m = x as THREE.Mesh
    if (m.geometry && m.geometry !== BOX && (m.geometry as unknown) !== BOX_EDGES) m.geometry.dispose()
    for (const y of m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : []) { (y as THREE.MeshStandardMaterial).map?.dispose(); (y as THREE.MeshStandardMaterial).emissiveMap?.dispose(); y.dispose() }
  })
}
