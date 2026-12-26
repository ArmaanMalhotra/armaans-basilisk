// The one sentence above each graph, written from the actual result.
import type { Chance, Life, Problem, Row, Study } from '../view/result'
import type { RunMeta } from '../types'
import type { Viz } from './flight'
import { fmtData, fmtPct, fmtPower, fmtTime, plural, sig } from '../format'
import { firstDark } from './verdict'

const s = (r: RunMeta) => r.summary
export function batteryFinding(r: RunMeta, v: Viz): string {
  const x = s(r), alarm = r.scenario.spacecraft.battery.min_soc_alarm, off = firstDark(v)
  if (off !== null) return `No. It is empty after ${fmtTime(Math.max(off, 1 / 60))} and off for ${fmtPct(x.hours_without_power / x.duration_hours)} of the flight.`
  if (x.battery_alarm) return `Not safely. It falls to ${fmtPct(x.min_soc)}, below the ${fmtPct(alarm)} limit.`
  if (x.orbit_avg_margin_W < 0) return `Not for long. It uses more than it gets back.`
  return `Yes. After the first orbits it stays above ${fmtPct(x.settled_min_soc)}. The deepest dip (depth of discharge) is ${fmtPct(x.deepest_dip)}.`
}
/** Average power by user, losses last. */
export function powerParts(r: RunMeta): { name: string; v: number; kind: 'use' | 'lost' }[] {
  const x = s(r), rows = Object.entries(x.per_load as Record<string, { energy_Wh: number }>).map(([name, l]) => ({ name: name === 'transmitter' ? 'radio transmitter' : name === 'radio' ? 'radio payload' : name, v: l.energy_Wh / x.duration_hours, kind: 'use' as const })).filter((l) => l.v > 0)
  // the same losses everywhere: what wiring and charging would take if every watt were used. The rest of what a full battery turns away is spare
  const lost = x.orbit_avg_losses_W as number, rest = [{ name: 'spare, battery full', v: Math.max(0, (x.orbit_avg_unused_W ?? 0) - (lost - (x.orbit_avg_losses_taken_W ?? lost))) }, { name: 'lost in wiring and charging', v: lost }]
  return [...rows.sort((a, b) => b.v - a.v), ...rest.filter((l) => l.v > 0.0005).map((l) => ({ ...l, kind: 'lost' as const }))]
}
export function powerFinding(r: RunMeta): string {
  const x = s(r), top = powerParts(r)[0], m = x.orbit_avg_margin_W
  return `The panels make ${fmtPower(x.orbit_avg_generated_W)} on average, ${m >= 0 ? `${fmtPower(m)} more than needed` : `${fmtPower(-m)} too little`}.${top && top.kind === 'use' ? ` The ${top.name} takes the most, ${fmtPower(top.v)}.` : ''}`
}
export function dataFinding(r: RunMeta): string {
  const x = s(r), cap = r.scenario.spacecraft.comms.storage_capacity_MB, left = x.final_storage_MB as number
  if (x.data_lost_MB > 0) return `No. ${fmtData(x.data_lost_MB)} is lost because the storage fills up.`
  if (x.data_generated_MB_per_day > x.downlink_capacity_MB_per_day) return `Not all of it. ${fmtData(left)} is still on board at the end, ${fmtPct(left / cap)} of the storage.`
  return `Yes. It makes ${fmtData(x.data_generated_MB_per_day)} a day and could send ${fmtData(x.downlink_capacity_MB_per_day)}.`
}
export function contactFinding(r: RunMeta): string {
  const x = s(r), n = r.passes.filter((p) => (p.kind ?? 'station') === 'station' && !p.unavailable).length, days = x.duration_hours / 24
  if (!n) return 'Never.'
  return `About ${plural(Math.max(1, Math.round(n / days)), 'time')} a day, for ${fmtTime(x.usable_contact_minutes / 60 / days)} in total. The longest wait is ${fmtTime(x.longest_gap_hours)}.`
}
export function stationFinding(st: Study['stations'], p: Problem): string | null {
  const b = st?.[0]
  if (!b || b.more_minutes_per_day <= 0) return null
  const data = ['backlog', 'loses_data'].includes(p.id) && b.room ? `, enough to send ${fmtData(b.room)} a day` : ''
  return `One more station helps most at ${b.name}: ${sig(b.more_minutes_per_day, 2)} more minutes a day${data}.`
}
export const INPUT: Record<string, string> = {
  'battery.initial_soc': 'the charge it starts with', 'battery.capacity_Wh': 'battery size', 'panels.efficiency_scale': 'cell quality', 'panels.area_scale': 'panel area',
  'loads.power_scale': 'power use', 'spacecraft.mass_kg': 'mass', 'orbit.raan_deg': 'the orbit’s direction', 'orbit.altitude_km': 'altitude', 'orbit.inclination_deg': 'the orbit’s tilt',
  'orbit.true_anomaly_deg': 'where in the orbit it starts', 'orbit.ltan_hours': 'the local time it passes over', 'simulation.start_offset_days': 'the start date', 'attitude.pointing_error_deg': 'pointing accuracy',
  'payloads.data_rate_scale': 'how much data it makes', 'comms.downlink_rate_kbps': 'download speed', 'comms.storage_capacity_MB': 'storage',
}
export function chanceFinding(c: Chance): string {
  const mid = c.spare[c.spare.length >> 1], short = mid < 0 && c.about !== 'other' ? ` A typical run was ${c.about === 'data' ? `${fmtData(-mid)} a day` : c.about === 'power' ? fmtPower(-mid) : `${fmtPct(-mid)} of charge`} short.` : ''
  const d = c.drivers[0], most = d && c.about !== 'other' && Math.abs(d.rho) > 0.3 ? ` The result depends most on ${INPUT[d.parameter] ?? d.parameter}.` : ''
  if (c.worked === c.runs || c.worked === 0) return `It ${c.worked ? 'worked' : 'failed'} in all ${c.runs} test runs.${short}${c.worked ? '' : most}`
  const [lo, hi] = c.range95
  const sure = `It worked in ${c.worked} of ${c.runs} test runs, so the true rate is likely ${fmtPct(lo)} to ${fmtPct(hi)}.`
  return `${short ? sure.replace(/, so.*/, '.') + short : sure}${most}`
}
/** A design review case in plain words. */
export function plainCase(r: Row, alarm: number): { name: string; what: string } {
  const t = r.name.match(/^LTAN (.+)/), a = r.name.match(/^Altitude ([+-])(\d+) km/), d = r.name.match(/^Start 0?(.+)/), lost = r.name.match(/^(Panel|Station) '(.+)' lost/)
  const name = t ? `Passes over at ${t[1]} instead` : a ? `Orbit ${a[2]} km too ${a[1] === '+' ? 'high' : 'low'}` : d ? `Starts ${d[1]}` : lost ? (lost[1] === 'Panel' ? `Loses ${lost[2]}` : `Loses the ${lost[2]} station`) : r.name === 'Nominal' ? 'As designed' : r.name === 'Safe mode, tumbling' ? 'Tumbles out of control, only the basics on' : r.name.startsWith('End of life') ? `Worn panels and battery${r.name.includes('least power') ? ', worst season for power' : ''}` : r.name
  const WHAT: Record<string, string> = { 'Battery recovers': 'the battery does not recover', 'Battery stays above the alarm': 'the battery falls below its limit', 'Power margin': 'it uses more power than it makes', 'Data gets down': 'data is left behind' }
  const w = r.failed.map((f) => WHAT[f] ?? f), text = w.join(', and ')
  return { name, what: w.length ? text[0].toUpperCase() + text.slice(1) : r.lowest !== null && r.lowest < alarm ? 'Dips low, then recovers' : 'Fine' }
}
export function lifeFinding(l: Life, dispose: boolean): string {
  const y = (k: 'weak' | 'average' | 'strong') => `${l.capped[k] ? 'more than ' : ''}${fmtTime(l.years[k] * 8766)}`, limit = l.mission_years + 5
  const first = `About ${y('average')}, without an engine.`
  if (l.years.average < l.mission_years) return `${first} That is shorter than the planned ${fmtTime(l.mission_years * 8766)}.`
  if (dispose) return `${first} Its engine will bring it down in time for the US rule.`
  const rule = `US rules allow ${sig(limit)} years: ${sig(l.mission_years)} at work and 5 to come down.`
  if (l.years.average > limit) return `${first} That is too long. ${rule}`
  return `${first} ${rule}${l.years.weak > limit || l.capped.weak ? ' If the Sun stays quiet, it stays up too long.' : ''}`
}
