import { useEffect, useMemo, useRef, useState } from 'react'
import type { Flight } from '../model/flight'
import type { Pass, RunMeta } from '../types'
import type { Frame, GlobeScene, ViewName } from '../three/globeScene'
import { fmtData, fmtRate, fmtTime, sig } from '../format'
import type { Clock } from './clock'
import type { LayerId } from './Layers'

const times = (k: number) => (k >= 1e6 ? `${sig(k / 1e6, 2)} million` : sig(k, 2))
const wait = (s: number) => fmtTime(Math.max(0, s) / 3600)
/** What a place on the ground has to say at time t. */
function news(name: string, kind: 'station' | 'target', passes: Pass[], f: Flight, station: number, t: number): string[] {
  const mine = passes.filter((p) => p.station === name && (p.kind ?? 'station') === kind && !p.unavailable), now = mine.find((p) => t >= p.aos_s && t < p.los_s), next = mine.find((p) => p.aos_s > t)
  const out: string[] = []
  if (kind === 'station') {
    const s = f.sending(t)
    if (s?.station === station) out.push(`Receiving ${fmtRate(s.kbps)}`)
    else if (now) out.push('The satellite is in view')
    out.push(next ? `Next pass in ${wait(next.aos_s - t)}` : 'No more passes')
    const got = f.viz.sending.reduce((a, [t0, t1, who, k]) => a + (who === station ? Math.max(0, Math.min(t1, t) - t0) * k / 8000 : 0), 0)
    out.push(`${fmtData(got)} received so far`)
  } else {
    out.push(now ? 'In view now' : next ? `Next in view in ${wait(next.aos_s - t)}` : 'Not in view again')
    if (next?.sun_elevation_deg !== undefined && next.unavailable) out.push('Too dark then')
  }
  return out
}

export function Globe({ run, flight, clock, layers, inset, onView, view, fresh }: { run: RunMeta; flight: Flight; clock: Clock; layers: Record<LayerId, boolean>; inset: number; view: ViewName; onView: (v: ViewName) => void; fresh: string }) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<GlobeScene | null>(null), pins = useRef<HTMLDivElement>(null), size = useRef<HTMLParagraphElement>(null), face = useRef<HTMLSpanElement>(null)
  const [state, setState] = useState<'loading' | 'on' | 'off'>('loading'), [tip, setTip] = useState<number | null>(null), loaded = useRef('')
  const places = useMemo(() => [...run.scenario.ground_stations.map((p) => ({ name: p.name, kind: 'station' as const })), ...run.scenario.targets.map((p) => ({ name: p.name, kind: 'target' as const }))], [run])
  const now = useRef({ run, flight, layers, inset, onView, fresh })
  now.current = { run, flight, layers, inset, onView, fresh }

  useEffect(() => {
    let gone = false, off = () => {}
    Promise.all([import('../three/globeScene'), import('../three/buildScene')]).then(([{ GlobeScene }, { canDraw3d }]) => {
      if (gone || !host.current) return
      if (!canDraw3d()) return setState('off')
      try {
        const g = new GlobeScene(host.current)
        scene.current = g
        g.inset = now.current.inset; g.aside = g.inset ? 190 : 0; g.onView = (v) => now.current.onView(v)
        g.onFrame = (f) => paint(f)
        g.load(now.current.run.scenario, now.current.flight); loaded.current = now.current.fresh
        g.setLayers(now.current.layers)
        clock.set(g.t)
        off = clock.subscribe(() => g.setTime(clock.t))
        if (import.meta.env.DEV || location.search.includes('test')) Object.assign(window, { __globe: g, __clock: clock })
        setState('on')
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) clock.play(true)
      } catch (e) { console.error(e); setState('off') }
    })
    return () => { gone = true; off(); scene.current?.dispose(); scene.current = null }
  }, [])
  useEffect(() => { const g = scene.current; if (!g || loaded.current === fresh) return; loaded.current = fresh; g.load(run.scenario, flight, true) }, [fresh, run, flight])
  useEffect(() => { scene.current?.setLayers(layers) }, [layers])
  useEffect(() => { const g = scene.current; if (g && g.view !== view) g.setView(view) }, [view])
  useEffect(() => { if (scene.current) { scene.current.inset = inset; scene.current.aside = inset ? 190 : 0; scene.current.setView(scene.current.view) } }, [inset])

  /** Move the labels without going through React: this runs on every picture. */
  function paint(f: Frame) {
    const el = pins.current
    if (!el) return
    const taken: [number, number, number][] = []
    f.pins.forEach((p, i) => {
      const e = el.children[i] as HTMLElement | undefined
      if (!e) return
      e.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`
      const w = p.name.length * 7 + 22, on = p.seen && (p.kind === 'station' ? now.current.layers.data : true), r = f.sat.size
      // a label the satellite or the switches would cover goes to the other side of its dot
      const under = (x: number) => (x < f.sat.x + r && x + w > f.sat.x - r && Math.abs(p.y - f.sat.y) < r) || (now.current.inset > 0 && x + w > el.clientWidth - 250 && p.y < 330)
      const left = under(p.x) && !under(p.x - w), x0 = left ? p.x - w : p.x, clash = taken.some(([x, y, v]) => x0 < x + v && x0 + w > x && Math.abs(p.y - y) < 15)
      if (on && !clash) taken.push([x0, p.y, w])
      e.className = `pin ${p.kind}${on ? '' : ' gone'}${p.live ? ' live' : ''}${left ? ' left' : ''}${clash && !p.live ? ' bare' : ''}`
    })
    if (size.current) size.current.textContent = f.grown > 1.5 ? `Satellite drawn ${times(f.grown)} times larger than life` : 'Satellite at its true size'
    if (face.current) face.current.textContent = f.facing === null ? '' : f.aimed ? 'Its antenna faces the station' : `Its antenna points ${Math.round(f.facing)}° away from the station`
  }
  return (
    <div className="globe" aria-label={`${run.scenario.spacecraft.name} flying around the Earth`} role="img">
      <div className="canvas" ref={host} />
      {state === 'off' && <p className="no3d">This browser cannot show 3D graphics. The full result is in the text and graphs.</p>}
      {state === 'on' && <>
        <div className="pins" ref={pins}>
          {places.map((p, i) => <button key={p.kind + p.name} type="button" className="pin gone" onPointerEnter={() => setTip(i)} onPointerLeave={() => setTip(null)} onFocus={() => setTip(i)} onBlur={() => setTip(null)}>
            <i /><span>{p.name}</span>{tip === i && <Tip lines={() => news(p.name, p.kind, run.passes, flight, i, clock.t)} clock={clock} />}
          </button>)}
        </div>
        <p className="scale"><span ref={size} /><span ref={face} hidden={!layers.data} /></p>
      </>}
    </div>
  )
}
function Tip({ lines, clock }: { lines: () => string[]; clock: Clock }) {
  const [x, set] = useState(lines)
  useEffect(() => { const f = () => set(lines()), k = setInterval(f, 250); return () => clearInterval(k) }, [clock])
  return <span className="tipbox">{x.map((l) => <span key={l}>{l}</span>)}</span>
}
