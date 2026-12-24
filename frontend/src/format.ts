// Numbers as people read them: three significant figures, everyday units.
export function sig(x: number, n = 3): string {
  if (!Number.isFinite(x)) return '–'
  if (x === 0) return '0'
  const r = Number(x.toPrecision(n))
  return r.toLocaleString('en-US', { maximumFractionDigits: Math.max(0, Math.min(8, n - 1 - Math.floor(Math.log10(Math.abs(r))))) }).replace('-', '−')
}
type Out = [string, string]
const pick = (x: number, steps: [number, string][]): Out => { const [k, u] = steps.find(([k]) => Math.abs(x) >= k * 0.9995) ?? steps[steps.length - 1]; return [sig(x / k), u] }
export const powerParts = (W: number): Out => pick(W, [[1000, 'kW'], [1, 'W'], [0.001, 'mW']])
export const rateParts = (kbps: number): Out => pick(kbps, [[1e6, 'Gbit/s'], [1000, 'Mbit/s'], [1, 'kbit/s'], [0.001, 'bit/s']])
export const dataParts = (MB: number): Out => pick(MB, [[1e6, 'TB'], [1000, 'GB'], [1, 'MB'], [0.001, 'kB']])
export const energyParts = (Wh: number): Out => pick(Wh, [[1000, 'kWh'], [1, 'Wh']])
export const timeParts = (h: number): Out => {
  if (h >= 365.25 * 24 * 0.9995) return [sig(h / 8766), h / 8766 === 1 ? 'year' : 'years']
  if (h >= 72) return [sig(h / 24), 'days']
  if (h >= 1.5) return [sig(h), 'hours']
  return h * 60 >= 1 ? [sig(h * 60, 2), 'min'] : [sig(h * 3600, 2), 's']
}
export const lengthParts = (m: number): Out => (m >= 1 ? [sig(m), 'm'] : [sig(m * 100, 2), 'cm'])
const j = (p: Out) => p.join('\u00a0')  // a number never parts from its unit
export const fmtPower = (W: number) => (W === 0 ? '0\u00a0W' : j(powerParts(W)))
export const fmtRate = (k: number) => (k === 0 ? '0\u00a0kbit/s' : j(rateParts(k)))
export const fmtData = (m: number) => (m === 0 ? '0\u00a0MB' : j(dataParts(m)))
export const fmtTime = (h: number) => j(timeParts(h))
export const fmtEnergy = (e: number) => j(energyParts(e))
export const fmtPct = (x: number) => `${Math.round(x * 100)}%`
/** 13.5 → 13:30 */
export const clock = (h: number) => { const m = Math.round(((h % 24) + 24) % 24 * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
/** 13:30 or 13.5 → 13.5 */
export const readClock = (t: string) => { const m = t.match(/^\s*(\d{1,2})(?::(\d{1,2}))?\s*$/); const h = m ? Number(m[1]) + Number(m[2] ?? 0) / 60 : t.trim() ? Number(t) : NaN; return h >= 0 && h <= 24 && !(Number(m?.[2] ?? 0) > 59) ? h : NaN }
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
