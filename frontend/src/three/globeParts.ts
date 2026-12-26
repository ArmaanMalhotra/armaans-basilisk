// Pieces of the globe. Everything is placed relative to the camera, in double precision, so nothing shakes at any zoom.
import * as THREE from 'three'
import type { Vec3 } from '../types'
import { RE, RP } from '../model/flight'
import coast from './coastlines.json' with { type: 'json' }
import { COLOR } from './palette'

const SQUASH = RE / RP
/** Is this fragment behind the Earth? `rel` is camera to fragment, `uEye` the camera from Earth's centre, both in Earth radii. */
const HIDDEN = /* glsl */`
uniform vec3 uEye;
float hidden(vec3 rel) {
  vec3 S = vec3(1.0, 1.0, ${SQUASH.toFixed(6)}), o = uEye * S, d = rel * S;
  float L = length(d); d /= L;
  float b = dot(o, d), c = dot(o, o) - 1.0, q = b * b - c;
  if (q <= 0.0 || b >= 0.0) return 0.0;
  float t = -b - sqrt(q);
  return smoothstep(0.0, 0.004, L - t - 0.0005);
}`
export const eye = { value: new THREE.Vector3() }  // shared by every material here

// ------------------------------------------------------------------ Earth
export class Earth {
  readonly solid: THREE.Mesh
  readonly coast: THREE.LineSegments
  private m: THREE.ShaderMaterial
  private c: THREE.ShaderMaterial
  constructor() {
    this.m = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true,
      uniforms: { uEye: eye, uInv: { value: new THREE.Matrix4() }, uRot: { value: new THREE.Matrix3() }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uAlpha: { value: 1 }, uGlow: { value: 1 } },
      vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec2 p; uniform vec3 uEye, uSun; uniform mat4 uInv; uniform mat3 uRot; uniform float uAlpha, uGlow;
        float noise(vec2 v) { return fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec4 h = uInv * vec4(p, 0.5, 1.0);
          vec3 S = vec3(1.0, 1.0, ${SQUASH.toFixed(6)}), d = normalize(uRot * (h.xyz / h.w) * S), o = uEye * S;
          float b = dot(o, d), c = dot(o, o), near = sqrt(max(0.0, c - b * b)), q = 1.0 - near * near;
          vec3 foot = normalize(o - b * d);
          float side = b < 0.0 ? 1.0 : 0.0, sunny = smoothstep(-0.35, 0.45, dot(foot, uSun));
          float px = max(fwidth(near), 1e-5), cover = side * (1.0 - smoothstep(1.0 - px, 1.0 + px, near));
          vec3 rim = vec3(0.16, 0.30, 0.72);
          vec3 glow = side * rim * uGlow * (0.34 * exp(-max(0.0, near - 1.0) / 0.006) + 0.07 * exp(-max(0.0, near - 1.0) / 0.03)) * (0.12 + 0.88 * sunny);
          vec3 n = normalize(o + (-b - sqrt(max(q, 0.0))) * d);
          float day = smoothstep(-0.10, 0.16, dot(n, uSun)), high = max(0.0, dot(n, uSun)), graze = pow(1.0 - max(0.0, -dot(n, d)), 3.5);
          vec3 ground = mix(vec3(0.0016, 0.0022, 0.0034), vec3(0.0095, 0.0175, 0.0340) + vec3(0.0150, 0.0260, 0.0480) * high, day) + rim * graze * (0.02 + 0.20 * day);
          vec3 col = mix(vec3(0.0018, 0.0024, 0.0033) + glow, ground, cover);
          gl_FragColor = vec4(col, uAlpha * max(cover, uGlow));
          #include <colorspace_fragment>
          gl_FragColor.rgb += (noise(gl_FragCoord.xy) - 0.5) / 255.0;
        }`,
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    this.solid = new THREE.Mesh(g, this.m); this.solid.frustumCulled = false
    const pts: number[] = [], up: number[] = [], RAD = Math.PI / 180
    for (const l of coast as number[][]) for (let i = 0; i + 3 < l.length; i += 2) for (const j of [i, i + 2]) {
      const lo = l[j] * RAD, la = l[j + 1] * RAD, n = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]
      const k = 1 / Math.sqrt(n[0] ** 2 + n[1] ** 2 + (n[2] * RP / RE) ** 2)
      pts.push(n[0] * k, n[1] * k, n[2] * k * (RP / RE) ** 2); up.push(...n)
    }
    this.c = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uEye: eye, uSun: this.m.uniforms.uSun, uAlpha: { value: 1 }, uTurn: { value: new THREE.Matrix3() }, uColor: { value: new THREE.Color(COLOR.coast) } },
      vertexShader: /* glsl */`
        attribute vec3 up; uniform vec3 uEye, uSun; uniform mat3 uTurn; varying float a;
        void main() {
          vec3 w = uTurn * position, n = uTurn * up, rel = w - uEye;
          float f = dot(n, -normalize(rel));
          a = smoothstep(0.0, 0.12, f) * (0.42 + 0.58 * smoothstep(-0.12, 0.2, dot(n, uSun)));
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rel * ${RE.toFixed(1)}, 1.0);
        }`,
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying float a; void main() { if (a < 0.01) discard; gl_FragColor = vec4(uColor, a * uAlpha);\n#include <colorspace_fragment>\n}',
    })
    const cg = new THREE.BufferGeometry()
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); cg.setAttribute('up', new THREE.Float32BufferAttribute(up, 3))
    this.coast = new THREE.LineSegments(cg, this.c); this.coast.frustumCulled = false
  }
  /** glow = false draws only the globe itself, to lay it over something behind it. */
  place(cam: THREE.PerspectiveCamera, sun: Vec3, turn: number, alpha = 1, glow = true, coast = 1) {
    const u = this.m.uniforms, c = Math.cos(turn), s = Math.sin(turn)
    u.uInv.value.copy(cam.projectionMatrixInverse); u.uRot.value.setFromMatrix4(cam.matrixWorld)
    u.uSun.value.set(...sun); u.uAlpha.value = alpha; u.uGlow.value = glow ? 1 : 0
    this.c.uniforms.uTurn.value.set(c, -s, 0, s, c, 0, 0, 0, 1); this.c.uniforms.uAlpha.value = alpha * coast
  }
  dispose() { this.solid.geometry.dispose(); this.coast.geometry.dispose(); this.m.dispose(); this.c.dispose() }
}

// ------------------------------------------------------------------ lines with a width in pixels
export type Stop = { at: Vec3; color: THREE.Color; alpha: number; s?: number }  // at: metres from the camera
export class Ribbon {
  readonly mesh: THREE.Mesh
  private g = new THREE.InstancedBufferGeometry()
  private a: THREE.InstancedInterleavedBuffer
  private m: THREE.ShaderMaterial
  constructor(private max: number, opts: { width: number; pulses?: number; behind?: number; depth?: boolean; add?: boolean; soft?: boolean }) {
    this.g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0], 3))
    this.a = new THREE.InstancedInterleavedBuffer(new Float32Array(max * 16), 16)
    this.a.setUsage(THREE.DynamicDrawUsage)
    for (const [n, size, off] of [['a', 3, 0], ['b', 3, 3], ['ca', 4, 6], ['cb', 4, 10], ['sab', 2, 14]] as const) this.g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.a, size, off))
    this.m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: !!opts.depth, blending: opts.add ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uEye: eye, uRes: { value: new THREE.Vector2(1, 1) }, uWidth: { value: opts.width }, uPulses: { value: opts.pulses ?? 0 }, uPhase: { value: 0 }, uBehind: { value: opts.behind ?? 0 }, uNear: { value: 1 }, uSoft: { value: opts.soft ? 1 : 0 } },
      vertexShader: /* glsl */`
        attribute vec3 a, b; attribute vec4 ca, cb; attribute vec2 sab;
        uniform vec2 uRes; uniform float uWidth, uNear; varying vec4 c; varying vec3 rel; varying float s, across, len;
        void main() {
          vec4 A = vec4(mat3(viewMatrix) * a, 1.0), B = vec4(mat3(viewMatrix) * b, 1.0);
          float f0 = 0.0, f1 = 1.0, n = -uNear * 1.01;
          if (A.z > n && B.z > n) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          if (A.z > n) f0 = (n - A.z) / (B.z - A.z); else if (B.z > n) f1 = (n - A.z) / (B.z - A.z);
          vec4 P = projectionMatrix * mix(A, B, f0), Q = projectionMatrix * mix(A, B, f1);
          vec2 p = P.xy / P.w * uRes, q = Q.xy / Q.w * uRes, d = q - p; d = length(d) < 1e-4 ? vec2(1.0, 0.0) : normalize(d);
          float f = mix(f0, f1, position.x);
          gl_Position = mix(P, Q, position.x);
          gl_Position.xy += (vec2(-d.y, d.x) * position.y * (uWidth + 1.0) + d * (position.x * 2.0 - 1.0) * 0.5) / uRes * gl_Position.w;
          c = mix(ca, cb, f); rel = mix(a, b, f) / ${RE.toFixed(1)}; s = mix(sab.x, sab.y, f); across = position.y * (uWidth + 1.0);
        }`,
      fragmentShader: HIDDEN + /* glsl */`
        uniform float uWidth, uPulses, uPhase, uBehind, uSoft; varying vec4 c; varying vec3 rel; varying float s, across;
        void main() {
          float e = uSoft > 0.5 ? exp(-4.5 * across * across / (uWidth * uWidth)) : clamp(uWidth + 0.5 - abs(across), 0.0, 1.0);
          float al = c.a * e * mix(1.0, uBehind, hidden(rel));
          vec3 col = c.rgb;
          if (uPulses > 0.0) { float x = fract(s * uPulses - uPhase) - 0.5, k = exp(-x * x * 60.0); al *= 0.30 + 0.70 * k; col = mix(col, vec3(1.0), 0.65 * k); }
          if (al < 0.003) discard;
          gl_FragColor = vec4(col, al);
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(this.g, this.m); this.mesh.frustumCulled = false
  }
  /** One or more runs of points. */
  draw(runs: Stop[][]) {
    const d = this.a.array as Float32Array
    let n = 0
    for (const r of runs) for (let i = 0; i + 1 < r.length && n < this.max; i++, n++) {
      const p = r[i], q = r[i + 1]
      d.set([...p.at, ...q.at, p.color.r, p.color.g, p.color.b, p.alpha, q.color.r, q.color.g, q.color.b, q.alpha, p.s ?? 0, q.s ?? 0], n * 16)
    }
    this.a.needsUpdate = true; this.g.instanceCount = n; this.mesh.visible = n > 0
  }
  view(w: number, h: number, near: number, phase = 0, pulses?: number, width?: number) {
    const u = this.m.uniforms
    u.uRes.value.set(w, h); u.uNear.value = near; u.uPhase.value = phase
    if (pulses !== undefined) u.uPulses.value = pulses
    if (width !== undefined) u.uWidth.value = width
  }
  dispose() { this.g.dispose(); this.m.dispose() }
}

// ------------------------------------------------------------------ see-through cones and tubes
/** A shape along +y from 0 to 1: r0 wide at the start, r1 at the end. Fades along its length and is brighter at its edges. */
export function veil(r0: number, r1: number, color: string, opts: { from: number; to: number; edge?: number; depth?: boolean }): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r1, r0, 1, 96, 24, true)
  g.translate(0, 0.5, 0)
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: !!opts.depth, side: THREE.DoubleSide,
    uniforms: { uEye: eye, uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 }, uFrom: { value: opts.from }, uTo: { value: opts.to }, uEdge: { value: opts.edge ?? 0.6 } },
    vertexShader: 'varying vec3 rel, vn, vp; varying float h; void main() { vec4 m = modelViewMatrix * vec4(position, 1.0); h = position.y; vp = m.xyz; vn = normalMatrix * normal; rel = (modelMatrix * vec4(position, 1.0)).xyz / ' + RE.toFixed(1) + '; gl_Position = projectionMatrix * m; }',
    fragmentShader: HIDDEN + /* glsl */`
      uniform vec3 uColor; uniform float uAlpha, uFrom, uTo, uEdge; varying vec3 rel, vn, vp; varying float h;
      void main() {
        float f = abs(dot(normalize(vn), normalize(vp))), a = uAlpha * mix(uFrom, uTo, h) * mix(1.0, pow(1.0 - f, 2.0) * 2.0, uEdge) * (1.0 - hidden(rel));
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  }))
}
