// Small graphs drawn as SVG. Moving over one reads its values; clicking one moves the globe to that moment.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Clock } from './clock'
import { missionTime } from './TimeBar'

export interface Line { name: string; color: string; t: ArrayLike<number>; y: ArrayLike<number>; fill?: boolean }  // t in seconds
export interface Ref { y: number; name: string }
const L = 58, R = 14, T = 12, B = 24

export function useWidth<E extends HTMLElement>(): [React.RefObject<E>, number] {
  const ref = useRef<E>(null), [w, set] = useState(0)
  useEffect(() => { const o = new ResizeObserver((e) => set(Math.round(e[0].contentRect.width))); o.observe(ref.current!); return () => o.disconnect() }, [])
  return [ref as React.RefObject<E>, w]
}
/** Round numbers that cover a range. */
export function ticks(lo: number, hi: number, n = 4): number[] {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw || 1)), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw * 0.999)!
  const out: number[] = []
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v)
  return out
}
function hours(a: number, b: number, w: number): { s: number; text: string }[] {
  const span = (b - a) / 3600, step = [1 / 12, 0.25, 0.5, 1, 2, 3, 6, 12, 24, 48, 96, 168].find((h) => span / h <= Math.max(3, w / 90)) ?? 336, out = []
  for (let h = Math.ceil(a / 3600 / step - 1e-9) * step; h <= b / 3600 + 1e-9; h += step) out.push({ s: h * 3600, text: step >= 1 ? `${Math.round(h)} h` : missionTime(h * 3600).split(', ')[1] })
  return out
}
/** Keep the highest and lowest point in every pixel, so nothing is smoothed away. */
function trace(l: Line, a: number, b: number, X: (t: number) => number, Y: (v: number) => number): string {
  const n = l.t.length
  let i = 0, s = '', px = NaN, lo = 0, hi = 0, last = 0, open = false
  while (i < n - 1 && l.t[i + 1] < a) i++
  const put = (x: number, y: number) => { s += `${s ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}` }
  const flush = () => { if (!open) return; if (hi - lo > 1) { put(px, lo); put(px, hi) } put(px, last) }
  for (; i < n; i++) {
    const x = Math.round(X(l.t[i])), y = Y(l.y[i])
    if (x !== px) { flush(); px = x; lo = hi = y; open = true; if (hi === lo) put(x, y) } else { lo = Math.min(lo, y); hi = Math.max(hi, y) }
    last = y
    if (l.t[i] > b) break
  }
  flush()
  return s
}
const near = (t: ArrayLike<number>, x: number) => { let lo = 0, hi = t.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m; else hi = m } return x - t[lo] < t[hi] - x ? lo : hi }

export function TimeChart({ label, lines, from, to, dark, refs = [], mark, unit, clock, min, max, height = 190 }: {
  label: string; lines: Line[]; from: number; to: number; dark?: [number, number][]; refs?: Ref[]; mark?: { t: number; y: number; text: string }; unit: (v: number) => string; clock: Clock; min?: number; max?: number; height?: number
}) {
  const [box, w] = useWidth<HTMLDivElement>(), [at, setAt] = useState<number | null>(null), head = useRef<SVGLineElement>(null), clip = useId()
  const [lo, hi] = useMemo(() => {
    let a = min ?? Infinity, b = max ?? -Infinity
    for (const l of lines) for (let i = near(l.t, from); i < l.t.length && l.t[i] <= to; i++) { a = Math.min(a, l.y[i]); b = Math.max(b, l.y[i]) }
    for (const r of refs) if (max === undefined) b = Math.max(b, r.y)
    if (!(b > a)) b = a + 1
    const least = 0.02 * Math.max(Math.abs(a), Math.abs(b)) - (b - a)  // a value that hardly moves is drawn as nearly flat
    if (least > 0 && min === undefined && max === undefined) { a -= least / 2; b += least / 2 }
    const pad = (b - a) * 0.06
    return [min ?? a - pad, max ?? b + pad]
  }, [lines, from, to, min, max])
  const W = w - L - R, H = height - T - B, X = (t: number) => L + (t - from) / (to - from) * W, Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * H
  const paths = useMemo(() => (w ? lines.map((l) => trace(l, from, to, X, Y)) : []), [w, lines, from, to, lo, hi])
  useEffect(() => { const f = () => { const h = head.current; if (!h) return; const x = X(clock.t), on = clock.t >= from && clock.t <= to; h.setAttribute('x1', String(x)); h.setAttribute('x2', String(x)); h.style.display = on ? '' : 'none' }; f(); return clock.subscribe(f) }, [clock, w, from, to])
  const time = (e: { clientX: number; currentTarget: Element }) => { const b = e.currentTarget.getBoundingClientRect(); return Math.max(from, Math.min(to, from + (e.clientX - b.left - L) / W * (to - from))) }
  const key = (e: React.KeyboardEvent) => { const by = (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * (to - from) / 100; if (by) { e.preventDefault(); const t = Math.max(from, Math.min(to, (at ?? clock.t) + by)); setAt(t); clock.set(t) } }
  const yt = ticks(lo, hi, 3)
  return (
    <figure className="chart">
      {lines.length > 1 && <Legend items={lines} />}
      <div ref={box} className="plot" style={{ height }}>
        {w > 0 && <svg width={w} height={height} role="img" aria-label={label} tabIndex={0} onPointerMove={(e) => setAt(time(e))} onPointerLeave={() => setAt(null)} onClick={(e) => clock.set(time(e))} onKeyDown={key} onBlur={() => setAt(null)}>
          {dark?.filter(([a, b]) => b > from && a < to).map(([a, b]) => <rect key={a} className="night" x={X(Math.max(a, from))} width={Math.max(0.5, X(Math.min(b, to)) - X(Math.max(a, from)))} y={T} height={H} />)}
          {yt.map((v) => <g key={v}><line className="grid" x1={L} x2={w - R} y1={Y(v)} y2={Y(v)} /><text x={L - 8} y={Y(v) + 4} textAnchor="end">{unit(v)}</text></g>)}
          {hours(from, to, W).map((h) => <text key={h.s} x={X(h.s)} y={height - 6} textAnchor={X(h.s) > w - 30 ? 'end' : 'middle'}>{h.text}</text>)}
          {refs.filter((r) => r.y >= lo && r.y <= hi).map((r) => <g key={r.name}><line className="ref" x1={L} x2={w - R} y1={Y(r.y)} y2={Y(r.y)} /><text className="reftext" x={w - R} y={Y(r.y) - 5} textAnchor="end">{r.name}</text></g>)}
          <clipPath id={clip}><rect x={L} y={0} width={Math.max(0, W)} height={height} /></clipPath>
          <g clipPath={`url(#${clip})`}>{lines.map((l, i) => l.fill && <path key={'f' + l.name} d={`${paths[i]}V${Y(Math.max(lo, 0))}H${L}Z`} fill={l.color} opacity={0.12} />)}
          {lines.map((l, i) => <path key={l.name} d={paths[i]} fill="none" stroke={l.color} strokeWidth={to - from > 90000 && lines.length > 1 ? 1.3 : 1.8} strokeLinejoin="round" />)}</g>
          {mark && mark.t >= from && mark.t <= to && <g><circle className="dot" cx={X(mark.t)} cy={Y(mark.y)} r={4.5} /><text className="marktext" x={X(mark.t) + (X(mark.t) > w * 0.7 ? -10 : 10)} y={Y(mark.y) + (Y(mark.y) > T + H - 16 ? -10 : 18)} textAnchor={X(mark.t) > w * 0.7 ? 'end' : 'start'}>{mark.text}</text></g>}
          <line ref={head} className="now" y1={T} y2={T + H} />
          {at !== null && <line className="cross" x1={X(at)} x2={X(at)} y1={T} y2={T + H} />}
        </svg>}
        {at !== null && w > 0 && <Tip x={X(at)} w={w}><em>{missionTime(at)}</em>{lines.map((l) => <span key={l.name}><i style={{ background: l.color }} /><b>{unit(l.y[near(l.t, at)])}</b> {l.name}</span>)}</Tip>}
      </div>
    </figure>
  )
}
export const Tip = ({ x, w, children }: { x: number; w: number; children: ReactNode }) => <div className="charttip" style={x > w / 2 ? { right: w - x + 12 } : { left: x + 12 }}>{children}</div>
export const Legend = ({ items }: { items: { name: string; color: string; dash?: string }[] }) => <figcaption className="legend">{items.map((l) => <span key={l.name}><i style={{ background: l.dash ? `repeating-linear-gradient(90deg, ${l.color} 0 ${l.dash.split(' ')[0]}px, transparent 0 ${l.dash.split(' ').reduce((a, x) => a + +x, 0)}px)` : l.color }} />{l.name}</span>)}</figcaption>

/** Bars for amounts that belong together, longest first. */
export function Bars({ label, rows, unit }: { label: string; rows: { name: string; v: number; color?: string }[]; unit: (v: number) => string }) {
  const top = Math.max(...rows.map((r) => r.v), 1e-9)
  return <ul className="bars" aria-label={label}>{rows.map((r) => <li key={r.name} title={`${r.name}: ${unit(r.v)}`}><span>{r.name}</span><span className="track"><i style={{ width: `${r.v / top * 100}%`, background: r.color ?? 'var(--power)' }} /><b>{unit(r.v)}</b></span></li>)}</ul>
}

/** How often each outcome came up. */
export function Spread({ label, values, unit, zero }: { label: string; values: number[]; unit: (v: number) => string; zero: string }) {
  const [box, w] = useWidth<HTMLDivElement>(), [on, setOn] = useState<number | null>(null), H = 150
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values), marks = ticks(lo, hi, 24), step = marks[1] - marks[0] || 1, a = Math.floor(lo / step), n = Math.max(1, Math.ceil(hi / step + 1e-9) - a), bins = Array(n).fill(0)
  for (const v of values) bins[Math.min(n - 1, Math.max(0, Math.floor(v / step) - a))]++
  const top = Math.max(...bins), X = (v: number) => 10 + (v / step - a) / n * (w - 20), Y = (c: number) => 22 + (1 - c / top) * (H - 48), bw = (w - 20) / n
  return (
    <figure className="chart"><div ref={box} className="plot" style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={label}>
        <line className="grid" x1={10} x2={w - 10} y1={H - 26} y2={H - 26} />
        {bins.map((c, i) => <g key={i} onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(null)}><rect x={10 + i * bw} y={0} width={bw} height={H - 26} fill="transparent" />
          {c > 0 && <path d={`M${10 + i * bw + 1} ${H - 26}V${Y(c) + 3}q0 -3 3 -3h${Math.max(0, bw - 8)}q3 0 3 3V${H - 26}Z`} fill="var(--accent)" opacity={on === null || on === i ? 1 : 0.55} />}</g>)}
        <line className="ref" x1={X(0)} x2={X(0)} y1={6} y2={H - 26} /><text className="reftext" x={X(0) + (X(0) > w * 0.6 ? -6 : 6)} y={14} textAnchor={X(0) > w * 0.6 ? 'end' : 'start'}>{zero}</text>
        {ticks(lo, hi, 5).map((v) => <text key={v} x={X(v)} y={H - 8} textAnchor={X(v) < 40 ? 'start' : X(v) > w - 40 ? 'end' : 'middle'}>{unit(v)}</text>)}
      </svg>}
      {on !== null && bins[on] > 0 && <Tip x={10 + (on + 0.5) * bw} w={w}><span><b>{bins[on]} {bins[on] === 1 ? 'run' : 'runs'}</b></span><em>{unit((on + a) * step)} to {unit((on + a + 1) * step)}</em></Tip>}
    </div></figure>
  )
}

/** One row per place, one block per contact. */
export function Contacts({ rows, from, to, clock, dark }: { rows: { name: string; spans: { a: number; b: number; text: string }[] }[]; from: number; to: number; clock: Clock; dark?: [number, number][] }) {
  const [box, w] = useWidth<HTMLDivElement>(), [on, setOn] = useState<{ x: number; y: number; name: string; text: string } | null>(null), head = useRef<SVGLineElement>(null)
  const M = w < 560 ? 92 : 130, X = (t: number) => M + (t - from) / (to - from) * (w - M - 14), h = 30, H = rows.length * h + 26
  useEffect(() => { const f = () => { const x = X(clock.t), l = head.current; if (l) { l.setAttribute('x1', String(x)); l.setAttribute('x2', String(x)); l.style.display = clock.t >= from && clock.t <= to ? '' : 'none' } }; f(); return clock.subscribe(f) }, [clock, w, from, to])
  return (
    <figure className="chart"><div ref={box} className="plot" style={{ height: H }}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`Contacts: ${rows.map((r) => `${r.name} ${r.spans.length}`).join(', ')}`} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(), t = from + (e.clientX - b.left - M) / (w - M - 14) * (to - from); if (t >= from) clock.set(t) }}>
        {rows.map((r, i) => <g key={r.name}><text x={M - 12} y={i * h + 19} textAnchor="end" className="row">{r.name}</text><line className="grid" x1={M} x2={w - 14} y1={i * h + 15} y2={i * h + 15} />
          {r.spans.filter((s) => s.b > from && s.a < to).map((s) => <g key={s.a} onPointerEnter={() => setOn({ x: X((s.a + s.b) / 2), y: i * h, name: r.name, text: s.text })} onPointerLeave={() => setOn(null)}>
            <rect x={X(s.a) - 4} width={X(s.b) - X(s.a) + 8} y={i * h} height={h} fill="transparent" /><rect x={X(s.a)} width={Math.max(2, X(s.b) - X(s.a))} y={i * h + 7} height={16} rx={2} fill="var(--data)" /></g>)}</g>)}
        {hours(from, to, w - M).map((q) => <text key={q.s} x={X(q.s)} y={H - 6} textAnchor={X(q.s) > w - 30 ? 'end' : 'middle'}>{q.text}</text>)}
        <line ref={head} className="now" y1={0} y2={H - 26} />
      </svg>}
      {on && <Tip x={on.x} w={w}><span><b>{on.name}</b></span><em>{on.text}</em></Tip>}
    </div></figure>
  )
}
