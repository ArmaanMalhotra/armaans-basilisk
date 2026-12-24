import { useEffect, useState } from 'react'
import type { RunMeta } from '../types'
import { fmtData, fmtPower, fmtRate, sig } from '../format'
import { TimeChart, type Line } from './Chart'
import type { Clock } from './clock'
import { missionTime } from './TimeBar'
import type { Source } from './result'

type Series = Record<string, { t_h: number[]; y: number[] }>
const deg = (x: number) => `${sig(x)}°`
/** The rest of the data, one graph per question an engineer might ask. */
const GRAPHS: { title: string; keys: (string | RegExp)[]; unit: (x: number) => string; names?: Record<string, string> }[] = [
  { title: 'Battery power, in and out', keys: ['net_power_W'], unit: (x) => (x < 0 ? `−${fmtPower(-x)}` : fmtPower(x)), names: { net_power_W: 'net power' } },
  { title: 'Power from each panel', keys: [/^panel:/], unit: fmtPower },
  { title: 'Power lost, and power not given', keys: ['losses_W', 'unserved_W'], unit: fmtPower, names: { losses_W: 'lost', unserved_W: 'not given' } },
  { title: 'Aimed side: angle to Sun and Earth', keys: ['pointing_axis_sun_angle_deg', 'pointing_axis_nadir_angle_deg'], unit: deg, names: { pointing_axis_sun_angle_deg: 'to the Sun', pointing_axis_nadir_angle_deg: 'to Earth' } },
  { title: 'Turn rate', keys: ['body_rate_deg_s'], unit: (x) => `${sig(x)}°/s`, names: { body_rate_deg_s: 'turn rate' } },
  { title: 'Altitude', keys: ['altitude_km'], unit: (x) => `${sig(x, 4)} km`, names: { altitude_km: 'altitude' } },
  { title: 'Sun angle to the orbit (beta angle)', keys: ['beta_angle_deg'], unit: deg, names: { beta_angle_deg: 'beta angle' } },
  { title: 'Download speed', keys: ['link_rate_kbps'], unit: fmtRate, names: { link_rate_kbps: 'speed' } },
  { title: 'Radio link margin', keys: ['link_margin_dB'], unit: (x) => `${sig(x)} dB`, names: { link_margin_dB: 'margin' } },
  { title: 'Data lost', keys: ['data_lost_MB'], unit: fmtData, names: { data_lost_MB: 'lost' } },
  { title: 'Wheel speed', keys: [/^rw.*(rpm|RPM)/], unit: (x) => `${sig(x)} rpm` },
]
const COLORS = ['var(--accent)', 'var(--power)', 'var(--data)', 'var(--ink)', 'var(--dim)']

export function Engineering({ run, source, clock, from, to, dark, alt }: { run: RunMeta; source: Source; clock: Clock; from: number; to: number; dark: [number, number][]; alt: string | null }) {
  const [open, setOpen] = useState(false), [s, setS] = useState<Series | null>(null), [bad, setBad] = useState(false)
  useEffect(() => { if (open && !s) source.series().then((x) => setS(x as unknown as Series), () => setBad(true)) }, [open])
  const graphs = s ? GRAPHS.map((g) => ({ ...g, keys: Object.keys(s).filter((k) => g.keys.some((q) => (typeof q === 'string' ? q === k : q.test(k)))) })).filter((g) => g.keys.some((k) => s[k].y.some((v) => Math.abs(v) > 1e-9))) : []
  return (
    <details className="fold" onToggle={(e) => setOpen(e.currentTarget.open)}><summary>All engineering data</summary>
      {open && <>
        {alt && <p className="hint">The graphs show the original design.</p>}
        {bad ? <p>The data could not be loaded.</p> : !s ? <p className="hint">Loading…</p> : <div className="many">{graphs.map((g) => {
          // panels that do exactly the same are drawn once
          const uniq: Line[] = []
          for (const k of g.keys) { const same = uniq.find((u) => (u.y as number[]).length === s[k].y.length && (u.y as number[]).every((v, i) => v === s[k].y[i])), name = g.names?.[k] ?? k.replace(/^panel:/, '').replace(/_W$/, ''); if (same) same.name += `, ${name}`; else if (uniq.length < 5) uniq.push({ name, color: COLORS[uniq.length], t: s[k].t_h.map((h) => h * 3600), y: s[k].y }) }
          return <div key={g.title}><h3>{g.title}</h3><TimeChart label={g.title} lines={uniq} from={from} to={to} dark={dark} unit={g.unit} clock={clock} height={150} /></div>
        })}</div>}
        <Passes run={run} clock={clock} />
        <Table title="Time in shadow" head={['Starts', 'Lasts, min']} rows={run.eclipses.map((e) => ({ t: e.start_s, cells: [missionTime(e.start_s), sig(e.duration_s / 60)] }))} clock={clock} />
        <Table title="Summary" head={['Value', 'Result']} rows={Object.entries(run.summary).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean').map(([k, v]) => ({ cells: [words(k), typeof v === 'boolean' ? (v ? 'yes' : 'no') : sig(v as number, 4)] }))} clock={clock} />
      </>}
    </details>
  )
}
const UNITS: [RegExp, string][] = [[/_MB_per_day$/, 'MB a day'], [/_Wh$/, 'Wh'], [/_W$/, 'W'], [/_MB$/, 'MB'], [/_kbps$/, 'kbit/s'], [/_km$/, 'km'], [/_dB$/, 'dB'], [/_deg(_\w+)?$/, '°'], [/_hours(_p\d+)?$/, 'h'], [/_min(utes)?(_total)?$/, 'min'], [/_utc_s$|_s$/, 's'], [/_fraction(_\w+)?$/, 'as a share of 1']]
/** min_soc_utc_s → Min charge at, s */
function words(k: string): string {
  const u = UNITS.find(([r]) => r.test(k) && k !== 'min_soc'), t = (/_utc_s$/.test(k) || k.endsWith('soc_s') || k.endsWith('dip_s') ? k.replace(/(_utc)?_s$/, '_happens_at') : u ? k.replace(/_(MB_per_day|Wh|W|MB|kbps|km|dB|hours|min|minutes|fraction|s)$/, '').replace(/_deg(?=_|$)|_hours(?=_)|_minutes(?=_)|_fraction(?=_)/, '') : k)
    .replace(/_/g, ' ').replace(/\bsoc\b/g, 'charge').replace(/\bavg\b/g, 'average').replace(/\bmin\b/g, 'lowest').replace(/\bmax\b/g, 'highest').replace(/\bp(\d\d)\b/g, '($1% are below this)')
  return `${t[0].toUpperCase()}${t.slice(1)}${u ? `, ${u[1]}` : ''}`
}
function Passes({ run, clock }: { run: RunMeta; clock: Clock }) {
  const all = run.passes.filter((p) => !p.unavailable), row = (p: (typeof all)[number]) => ({ t: p.aos_s, cells: [p.station, missionTime(p.aos_s), sig(p.duration_s / 60), `${Math.round(p.max_elevation_deg)}°`, p.data_MB ? fmtData(p.data_MB) : '–'] }), kind = (k: string) => all.filter((p) => (p.kind ?? 'station') === k)
  return <><Table title="Contacts" head={['Station', 'Starts', 'Lasts, min', 'Highest', 'Data sent']} rows={kind('station').map(row)} clock={clock} />{kind('target').length > 0 && <Table title="Passes over targets" head={['Target', 'Starts', 'Lasts, min', 'Highest']} rows={kind('target').map((p) => ({ ...row(p), cells: row(p).cells.slice(0, 4) }))} clock={clock} />}</>
}
function Table({ title, head, rows, clock }: { title: string; head: string[]; rows: { t?: number; cells: string[] }[]; clock: Clock }) {
  if (!rows.length) return null
  return (
    <details className="tab"><summary>{title}<em>{rows.length}</em></summary><div className="scroll tall"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.cells.map((c, k) => <td key={k}>{k === (head[0] === 'Starts' ? 0 : 1) && r.t !== undefined ? <button type="button" className="link" onClick={() => clock.set(r.t!)}>{c}</button> : c}</td>)}</tr>)}</tbody></table></div></details>
  )
}
