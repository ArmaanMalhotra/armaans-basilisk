// Numbers the engine would refuse, found before it is asked. The limits are the schema's own (tests/test_registry.py keeps them in step).
import type { Scenario } from '../types'
import settings from './settings.json' with { type: 'json' }

interface Limited { path: string; group: string; label: string; kind: string; unit?: string; gt?: number; ge?: number; lt?: number; le?: number }
const LIMITED = (settings as Limited[]).filter((e) => e.gt !== undefined || e.ge !== undefined || e.lt !== undefined || e.le !== undefined)
const UNIT: Record<string, string> = { rate: 'kbit/s', bytes: 'MB', percent: '%' }

/** Every number at this path, with the name of the item it belongs to. */
function values(s: Scenario, path: string): { v: unknown; of: string | null }[] {
  const kind = path.match(/^orbit<(\w+)>/)?.[1]
  if (kind && s.orbit.type !== kind) return []
  let at: { v: any; of: string | null }[] = [{ v: s, of: null }]
  for (const k of path.replace(/<\w+>/, '').split('.')) {
    const list = k.endsWith('[]'), key = list ? k.slice(0, -2) : k
    at = at.flatMap(({ v, of }) => { const x = v?.[key]; return list ? (x ?? []).map((y: any) => ({ v: y, of: y.name ?? of })) : [{ v: x, of }] })
  }
  return at
}
export function outOfRange(s: Scenario): { group: string; text: string }[] {
  const out: { group: string; text: string }[] = []
  for (const e of LIMITED) {
    if (/^orbit<\w+>\.(altitude|semi_major)/.test(e.path)) continue  // these have rules of their own
    const k = e.kind === 'percent' ? 100 : 1, u = UNIT[e.kind] ?? e.unit ?? '', say = (x: number) => `${Number((x * k).toPrecision(6)).toLocaleString('en-US')}${u ? (u === '%' || u === '°' ? u : ` ${u}`) : ''}`
    for (const { v, of } of values(s, e.path)) {
      if (v === null || v === undefined) continue
      const x = v as number, name = of ? `${e.label} of ${of}` : e.label
      if (!Number.isFinite(x)) out.push({ group: e.group, text: `${name} is not a number.` })
      else if (e.gt !== undefined && x <= e.gt) out.push({ group: e.group, text: `${name} must be more than ${say(e.gt)}.` })
      else if (e.ge !== undefined && x < e.ge) out.push({ group: e.group, text: `${name} cannot be less than ${say(e.ge)}.` })
      else if (e.lt !== undefined && x >= e.lt) out.push({ group: e.group, text: `${name} must be less than ${say(e.lt)}.` })
      else if (e.le !== undefined && x > e.le) out.push({ group: e.group, text: `${name} cannot be more than ${say(e.le)}.` })
    }
  }
  return out
}
