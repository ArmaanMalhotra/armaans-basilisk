// What a result means, in plain words. The engine picks the problem and tests the fix (armaans_basilisk/insight.py); this only writes it down.
import type { Case, Chance, Fix, Problem } from '../view/result'
import type { RunMeta } from '../types'
import type { Viz } from './flight'
import { fmtData, fmtEnergy, fmtPct, fmtPower, fmtRate, fmtTime, sig } from '../format'

export type Tone = 'good' | 'tight' | 'bad'
export const firstDark = (v: Viz) => (v.dead.length ? v.dead[0][0] / 3600 : null)

/** One or two short sentences: the biggest problem or, if there is none, the tightest margin. */
export function verdict(p: Problem, v: Viz): { head: string; body: string; tone: Tone } {
  const flat = firstDark(v)
  switch (p.id) {
    case 'flat': return { tone: 'bad', head: flat !== null ? `The battery runs flat after ${fmtTime(Math.max(flat, 1 / 60))}.` : 'The battery runs flat.', body: p.short_W > 0 ? `It needs ${fmtPower(p.short_W)} more than the panels deliver.` : 'The panels make enough on average, but the battery is too small for the dark.' }
    case 'low': return { tone: 'bad', head: `The battery falls to ${fmtPct(p.lowest)}.`, body: `Your limit is ${fmtPct(p.alarm)}.` }
    case 'draining': return { tone: 'bad', head: 'The battery is slowly draining.', body: `It needs ${fmtPower(p.short_W)} more than the panels deliver, and runs flat in about ${fmtTime(p.hours_left)}.` }
    case 'loses_data': return { tone: 'bad', head: 'Data is being thrown away.', body: `The storage fills up and ${fmtData(p.lost_MB_per_day)} a day is lost.` }
    case 'backlog': return { tone: 'bad', head: 'Your data is piling up.', body: `It collects ${fmtData(p.made)} a day but can only send down ${fmtData(p.room)}.` }
    case 'cannot_aim': return { tone: 'bad', head: `The ${p.what} cannot be aimed.`, body: 'The satellite tumbles freely, so this result counts on luck.' }
    case 'idle': return { tone: 'bad', head: `The ${p.payload} never runs.`, body: p.over === 'station' ? 'It runs over ground stations, but never while one is in reach.' : p.over !== 'target' ? 'Its conditions are never met.' : p.too_dark > 0 ? 'It only passes its targets in the dark.' : 'It never passes close enough to a target.' }
    case 'no_contact': return { tone: 'bad', head: 'It can never talk to the ground.', body: p.stations ? 'No station ever sees it well enough.' : 'There is no ground station.' }
    case 'long_gap': return { tone: 'tight', head: `It goes ${fmtTime(p.gap_h)} without contact.`, body: 'That is long if something breaks.' }
    case 'falls_early': return { tone: 'bad', head: `It falls back to Earth after ${fmtTime(p.years * 8766)}.`, body: `The mission is planned for ${fmtTime(p.mission_years * 8766)}.` }
    case 'stays_long': return { tone: 'tight', head: `It stays up ${p.capped ? 'for more than ' : 'about '}${fmtTime(p.years * 8766)}.`, body: 'US rules want it down within five years of its last day.' }
    default: {
      const k = p.spare === null || p.spare === undefined ? null : p.spare
      if (p.tightest === 'data') return { tone: 'good', head: 'This design works.', body: `Data is the tightest part. It makes ${fmtData(p.made)} a day and can send down ${fmtData(p.room)}.` }
      if (p.tightest === 'battery') return { tone: 'good', head: 'This design works.', body: `The battery is the tightest part. It never falls below ${fmtPct(p.lowest)}, and the limit is ${fmtPct(p.alarm)}.` }
      if (p.tightest === 'contact') return { tone: 'good', head: 'This design works.', body: `Contact is the tightest part. The longest wait is ${fmtTime(p.gap_h)}.` }
      return { tone: 'good', head: 'This design works.', body: `Power is the tightest part, with ${fmtPower(p.margin_W)} to spare${k !== null ? `, ${fmtPct(k)} of what it uses` : ''}.` }
    }
  }
}

/** The tested fix, with its number. */
export function fixText(f: Fix, p: Problem, sure?: Chance | null): string {
  if (f.none) return 'No single change was enough.'
  return change(f, p) + (sure ? ` It did so in ${sure.worked} of ${sure.runs} test runs.` : '')
}
function change(f: Fix, p: Problem): string {
  const to = f.to as number, from = f.from as number
  const end = p.id === 'flat' || p.id === 'low' || p.id === 'draining' ? 'would keep it running' : p.id === 'falls_early' ? 'would keep it up' : p.id === 'stays_long' ? 'would bring it down' : p.id === 'no_contact' || p.id === 'cannot_aim' ? 'would fix that' : 'would clear it'
  switch (f.lever) {
    case 'area': return `About ${sig(to, 2)} m² of panels, up from ${sig(from)} m², ${end}.`
    case 'wings': return `Two panel wings with ${sig(to, 2)} m² of cells ${end}.`
    case 'load': return `Cutting the ${f.name} from ${fmtPower(from)} to ${fmtPower(to)} ${end}.`
    case 'battery': return `${/^(8|11 |18 |11\.|18\.)/.test(fmtEnergy(to)) ? 'An' : 'A'} ${fmtEnergy(to)} battery, up from ${fmtEnergy(from)}, ${end}.`
    case 'speed': return `A download speed of about ${fmtRate(to)}, up from ${fmtRate(from)}, ${end}.`
    case 'station': return `One more ground station at ${f.to} ${end}.`
    case 'payload_rate': return `Cutting the ${f.name}’s data from ${fmtRate(from)} to ${fmtRate(to)} ${end}.`
    case 'storage': return `${fmtData(to)} of storage, up from ${fmtData(from)}, ${end}.`
    case 'aim': return `${f.to === 'earth' ? 'Keeping one side towards Earth' : 'Facing the Sun and turning when needed'} ${end}.`
    case 'altitude': return `Flying at ${sig(to)} km instead of ${sig(from)} km ${end}.`
  }
}
/** What is different in a failure case. */
export const eventText = (c: Case) => (c.id === 'panel' ? `Flying without ${c.what}.` : `Flying without the ${c.what} station.`)
export const fixShort = (f: Fix): string => ({ area: 'Bigger panels', wings: 'Panel wings', load: 'Less power use', battery: 'Bigger battery', speed: 'Faster radio', station: 'Extra station', payload_rate: 'Less data', storage: 'More storage', altitude: 'New altitude', aim: 'Controlled turning' })[f.lever]
export const caseName = (c: Case, f: Fix | null) => (c.id === 'fix' ? (f && !f.none ? fixShort(f) : 'With the fix') : c.id === 'panel' ? 'A panel fails' : 'A station fails')

/** Three or four numbers that matter for this design, leaving out what the verdict already says. */
export function keyNumbers(p: Problem, r: RunMeta): { label: string; value: string; tone?: Tone }[] {
  const s = r.summary, d = r.scenario, out: { label: string; value: string; tone?: Tone }[] = [], bat = d.spacecraft.battery.min_soc_alarm
  const m = s.orbit_avg_margin_W as number, need = (s.orbit_avg_consumed_W + s.orbit_avg_unserved_W) as number
  if (p.id === 'flat') {
    out.push({ label: 'Time without power', value: fmtPct(s.hours_without_power / s.duration_hours), tone: 'bad' }, { label: 'Panels deliver', value: fmtPower(s.orbit_avg_delivered_W ?? s.orbit_avg_generated_W - s.orbit_avg_losses_W) }, { label: 'It needs', value: fmtPower(need) })
  } else {
    if (s.per_target && d.spacecraft.loads.some((l) => l.when === 'target_access')) { const seen = Object.values(s.per_target as Record<string, number>); out.push({ label: 'Targets reached', value: `${seen.filter((n) => n > 0).length} of ${seen.length}` }) }
    if (!(p.id === 'ok' && p.tightest === 'power') && p.id !== 'draining') out.push({ label: 'Power to spare', value: fmtPower(m), tone: m < 0 ? 'bad' : m < 0.05 * need ? 'tight' : 'good' })
    if (!(p.id === 'ok' && p.tightest === 'battery') && p.id !== 'low') out.push({ label: 'Usual lowest charge', value: fmtPct(s.settled_min_soc), tone: s.settled_min_soc < bat ? 'bad' : s.settled_min_soc < bat + 0.1 ? 'tight' : 'good' })
  }
  const only = d.spacecraft.loads.find((l) => l.payload_type && l.when === 'ground_pass' && !l.data_rate_kbps)  // what it is for, when that is not data
  if (only && s.per_load?.[only.name] && p.id !== 'idle') out.push({ label: `${only.name[0].toUpperCase()}${only.name.slice(1)} a day`, value: fmtTime(s.per_load[only.name].on_fraction * 24) })
  if (d.spacecraft.comms.enabled) {
    if (!only && !['backlog', 'loses_data'].includes(p.id) && !(p.id === 'ok' && p.tightest === 'data') && s.data_generated_MB_per_day > 0) out.push({ label: 'Data sent down a day', value: fmtData(s.data_downlinked_MB / s.duration_hours * 24) })
    if (p.id !== 'no_contact') out.push({ label: 'Contact a day', value: fmtTime(s.usable_contact_minutes / 60 / s.duration_hours * 24) })
    if (p.id !== 'no_contact' && p.id !== 'long_gap' && !(p.id === 'ok' && p.tightest === 'contact')) out.push({ label: 'Longest wait for contact', value: fmtTime(s.longest_gap_hours) })
  }
  return out.slice(0, 4)
}
export const chanceText = (c: Chance) => `Worked in ${c.worked} of ${c.runs} runs with small changes.`
