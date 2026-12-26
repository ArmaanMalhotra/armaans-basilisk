import { useEffect, useMemo, useRef } from 'react'
import type { Flight } from '../model/flight'
import type { RunMeta } from '../types'
import { useTime, type Clock } from './clock'

export const missionTime = (t: number) => { const m = Math.floor(t / 60 + 1e-6), d = Math.floor(m / 1440), p = (x: number) => String(x).padStart(2, '0'); return `Day ${d + 1}, ${p(Math.floor(m / 60) % 24)}:${p(m % 60)}` }
const SPEEDS = [1, 10, 60, 300, 1000]

/** Play, pause, speed, and the whole mission on one line: dark = shadow, blue = contact, red = trouble. */
export function TimeBar({ run, flight, clock }: { run: RunMeta; flight: Flight; clock: Clock }) {
  const t = useTime(clock, 10), line = useRef<HTMLDivElement>(null), head = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const passes = useMemo(() => run.passes.filter((p) => (p.kind ?? 'station') === 'station' && !p.unavailable), [run]), fails = run.scenario.failures ?? []
  useEffect(() => { const f = () => { if (head.current) head.current.style.left = `${clock.t / clock.end * 100}%` }; f(); return clock.subscribe(f) }, [clock, flight])
  useEffect(() => {
    const c = canvas.current!, draw = () => {
      const w = c.clientWidth, h = c.clientHeight, k = Math.min(2, devicePixelRatio), g = c.getContext('2d')!, css = getComputedStyle(document.documentElement), col = (n: string) => css.getPropertyValue(n)
      if (!w) return
      c.width = w * k; c.height = h * k; g.scale(k, k)
      const x = (s: number) => s / flight.end * w, box = (a: number, b: number, y: number, hh: number, color: string) => { g.fillStyle = color; g.fillRect(x(a), y, Math.max(1, x(b) - x(a)), hh) }
      box(0, flight.end, h / 2 - 3, 6, '#3a4354')
      for (const [a, b] of flight.viz.dark) box(a, b, h / 2 - 3, 6, '#141a24')
      for (const p of passes) box(p.aos_s, p.los_s, h / 2 - 9, 4, col('--data'))
      for (const [a, b] of flight.viz.dead) box(a, b, h / 2 + 5, 4, col('--bad'))
      for (const f of fails) box(f.start_hours * 3600, f.end_hours ? f.end_hours * 3600 : flight.end, h / 2 + 5, 4, col('--bad'))
    }
    draw(); const o = new ResizeObserver(draw); o.observe(c)
    return () => o.disconnect()
  }, [flight, passes, fails])
  const go = (e: React.PointerEvent) => { const b = line.current!.getBoundingClientRect(); clock.set((e.clientX - b.left) / b.width * clock.end) }
  const key = (e: React.KeyboardEvent) => { const by = { ArrowRight: 60, ArrowLeft: -60, PageUp: 3600, PageDown: -3600, Home: -clock.t, End: clock.end - clock.t }[e.key]; if (by !== undefined) { e.preventDefault(); clock.set(clock.t + by) } }
  return (
    <div className="timebar">
      <button type="button" className="play" aria-label={clock.playing ? 'Pause' : 'Play'} onClick={() => clock.play(!clock.playing)}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden>{clock.playing ? <path d="M3 2h3.500v12H3zM9.500 2H13v12H9.500z" /> : <path d="M3.500 1.500 14 8 3.500 14.500z" />}</svg>
      </button>
      <span className="when">{missionTime(t)}</span>
      <div className="line" ref={line} role="slider" tabIndex={0} aria-label="Time in the mission" aria-valuemin={0} aria-valuemax={Math.round(clock.end)} aria-valuenow={Math.round(t)} aria-valuetext={missionTime(t)} onKeyDown={key}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e) }} onPointerMove={(e) => { if (e.buttons) go(e) }}>
        <canvas ref={canvas} /><i ref={head} />
      </div>
      <span className="key"><i className="k-shadow" />shadow <i className="k-pass" />contact{(fails.length > 0 || flight.viz.dead.length > 0) && <> <i className="k-bad" />{fails.length ? 'failure' : 'no power'}</>}</span>
      <select aria-label="Speed" value={clock.speed} onChange={(e) => clock.setSpeed(Number(e.target.value))}>{SPEEDS.map((s) => <option key={s} value={s}>{s === 1 ? 'Real time' : `${s}× speed`}</option>)}</select>
    </div>
  )
}
