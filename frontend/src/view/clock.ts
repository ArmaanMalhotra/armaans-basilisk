import { useEffect, useState } from 'react'
/** The moment being shown. The globe, the time bar and every graph follow it. */
export class Clock {
  t = 0; playing = false; speed = 60; end = 1
  private subs = new Set<() => void>()
  private raf = 0; private last = 0
  constructor() { const f = (n: number) => { this.raf = requestAnimationFrame(f); const dt = Math.min(0.25, (n - this.last) / 1000); this.last = n; if (this.playing) this.set(this.t + dt * this.speed) }; this.raf = requestAnimationFrame(f) }
  set(t: number) { this.t = Math.max(0, Math.min(this.end, t)); if (this.playing && this.t >= this.end) this.playing = false; this.tell() }
  play(on: boolean) { if (on && this.t >= this.end) this.t = 0; this.playing = on; this.tell() }
  setSpeed(s: number) { this.speed = s; this.tell() }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f) } }
  private tell() { this.subs.forEach((f) => f()) }
  stop() { cancelAnimationFrame(this.raf) }
}
/** Re-render as time moves, a few times a second. */
export function useTime(c: Clock, hz = 8): number {
  const [t, set] = useState(c.t)
  useEffect(() => {
    let last = 0, late = 0
    const go = () => { last = performance.now(); set(c.t) }
    const f = () => { clearTimeout(late); if (performance.now() - last > 1000 / hz) go(); else late = window.setTimeout(go, 1000 / hz) }
    f(); const off = c.subscribe(f)
    return () => { off(); clearTimeout(late) }
  }, [c, hz])
  return t
}
