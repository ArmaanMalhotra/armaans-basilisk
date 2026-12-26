// Small line drawings for the picture buttons.
import type { ReactNode } from 'react'
const I = ({ children, w = 40 }: { children: ReactNode; w?: number }) => <svg viewBox={`0 0 ${w} 28`} width={w} height={28} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden>{children}</svg>
const cells = (x: number, y: number, w: number, h: number, n: number, v = false) => <><rect x={x} y={y} width={w} height={h} />{Array.from({ length: n - 1 }, (_, i) => (v ? <path key={i} d={`M${x} ${y + h * (i + 1) / n}h${w}`} /> : <path key={i} d={`M${x + w * (i + 1) / n} ${y}v${h}`} />))}</>
export const icon = {
  body: <I><rect x="14" y="4" width="12" height="20" /><path d="M14 10.7h12M14 17.3h12M20 4v20" /></I>,
  one: <I><rect x="8" y="7" width="8" height="14" />{cells(18, 9, 17, 10, 4)}</I>,
  two: <I><rect x="16" y="7" width="8" height="14" />{cells(3, 9, 11, 10, 3)}{cells(26, 9, 11, 10, 3)}</I>,
  four: <I><rect x="16.5" y="10.5" width="7" height="7" />{cells(5, 11, 10, 6, 3)}{cells(25, 11, 10, 6, 3)}{cells(17, 1.5, 6, 7.5, 2, true)}{cells(17, 19, 6, 7.5, 2, true)}</I>,
  same_time: <I><circle cx="20" cy="14" r="8" /><ellipse cx="20" cy="14" rx="3.4" ry="12.5" transform="rotate(8 20 14)" /><path d="M3 14h4M5 8l3 2M5 20l3-2" /></I>,
  station: <I><circle cx="20" cy="14" r="8" /><ellipse cx="20" cy="14" rx="3.4" ry="13" transform="rotate(38 20 14)" /></I>,
  poles: <I><circle cx="20" cy="14" r="8" /><ellipse cx="20" cy="14" rx="3" ry="13" /></I>,
  custom: <I><circle cx="20" cy="14" r="8" /><ellipse cx="20" cy="14" rx="3" ry="13" transform="rotate(68 20 14)" strokeDasharray="3 3" /></I>,
  sun: <I><circle cx="7" cy="6" r="3.2" /><path d="M7 12v1.6M12.8 6h1.6M11 10l1.2 1.2" /><rect x="22" y="13" width="8" height="8" transform="rotate(-52 26 17)" /><path d="M18.4 9.4 28 25" strokeWidth="2.4" /></I>,
  earth: <I><rect x="16" y="3" width="8" height="8" /><path d="M6 7h8M26 7h8M20 13v4M18 15.4l2 2 2-2" /><path d="M6 27c4-6 24-6 28 0" /></I>,
  tumbling: <I><rect x="15" y="9" width="10" height="10" transform="rotate(24 20 14)" /><path d="M9 20a12.5 12.5 0 0 1-1-10M8 10l-2.4 2M8 10l2 2.4M31 8a12.5 12.5 0 0 1 1 10M32 18l2.4-2M32 18l-2-2.4" /></I>,
  camera: <I><rect x="9" y="8" width="13" height="13" /><path d="M22 10.5h6l2-1.5v11l-2-1.5h-6" /></I>,
  radar: <I>{cells(6, 6, 28, 7, 5)}<path d="M13 18l-3 6M20 18v6M27 18l3 6" strokeDasharray="2 2.5" /></I>,
  radio: <I><path d="M13 5v18M13 14l9-7v14zM27 9c2.6 3 2.6 7 0 10M31 6c4.4 5 4.4 11 0 16" /></I>,
  laser: <I><rect x="7" y="9.5" width="13" height="9" /><path d="M20 11.5h3v5h-3M26 14h9" /></I>,
  sensor: <I><rect x="11" y="7" width="18" height="14" /><rect x="15" y="11" width="6" height="6" /><circle cx="25" cy="14" r="1.4" /></I>,
  none: <I><path d="M14 8l12 12M26 8 14 20" /></I>,
  uhf: <I><rect x="16" y="15" width="8" height="8" /><path d="M16 15 7 5M24 15l9-10" /></I>,
  s_band: <I><rect x="11" y="5" width="18" height="18" /><rect x="15" y="9" width="10" height="10" /></I>,
  x_band: <I><path d="M9 6c0 9 7 14 16 14M9 6l16 14M17 12.6l6-6M22 20l-2 5h8" /><circle cx="24" cy="5.6" r="1.4" /></I>,
}
/** A box, bigger for bigger bodies. */
export const sizeIcon = (d: readonly number[]) => {
  const grow = (v: number) => v ** 0.5 * 19, z = grow(d[2]), x = grow(Math.min(d[0], d[1])), y = grow(Math.max(d[0], d[1])), a = x * 0.45, W = y
  const X = 20 - (W + a) / 2, Y = 14 + (z - a * 0.6) / 2 + 1
  return <I><path d={`M${X} ${Y}v${-z}h${W}v${z}zM${X} ${Y - z}l${a} ${-a * 0.7}h${W}l${-a} ${a * 0.7}M${X + W} ${Y}l${a} ${-a * 0.7}v${-z}`} /></I>
}
export const Mark = ({ tone }: { tone: 'good' | 'tight' | 'bad' }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" className={`mark ${tone}`} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {tone === 'good' ? <path d="M3 8.5 6.5 12 13 4.5" /> : tone === 'tight' ? <path d="M3 10c2-4 4 2 6-2 1-2 2.500-3 4-2" /> : <path d="M4 4l8 8M12 4l-8 8" />}
  </svg>
)
