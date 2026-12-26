import { useId, useState } from 'react'
import coast from '../model/coast-small.json' with { type: 'json' }
import { makeStation, makeTarget, STATIONS, TARGETS } from '../model/places'
import type { GroundStation, Target } from '../types'
import { Label } from './controls'

const W = 360, H = 156, TOP = 82  // latitude at the top edge; the map stops at 74° south
const X = (lon: number) => (lon + 180) / 360 * W, Y = (lat: number) => (TOP - lat) / (TOP + 74) * H
const LAND = (coast as number[][]).map((l) => { let d = ''; for (let i = 0; i < l.length; i += 2) d += `${i ? 'L' : 'M'}${X(l[i]).toFixed(1)} ${Y(l[i + 1]).toFixed(1)}`; return d }).join('')
const place = (lat: number, lon: number) => `${Math.abs(lat).toFixed(0)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(0)}°${lon < 0 ? 'W' : 'E'}`

type Kind = 'stations' | 'targets'
/** Stations and targets on one small map. Click a dot to add or remove it, or an empty spot to add a new place. */
export function PlacePicker({ stations, targets, needsSun, onStations, onTargets }: { stations: GroundStation[]; targets: Target[]; needsSun: boolean; onStations: (v: GroundStation[]) => void; onTargets: (v: Target[]) => void }) {
  const [kind, setKind] = useState<Kind>('stations'), [near, setNear] = useState<string | null>(null), id = useId()
  const mine: (GroundStation | Target)[] = kind === 'stations' ? stations : targets, all: (GroundStation | Target)[] = kind === 'stations' ? STATIONS : TARGETS
  const taken = new Set([...stations, ...targets].map((p) => p.name))
  const set = (v: (GroundStation | Target)[]) => (kind === 'stations' ? onStations(v as GroundStation[]) : onTargets(v as Target[]))
  const free = (n: string) => { let k = n, i = 2; while (taken.has(k)) k = `${n} ${i++}`; return k }
  const add = (p: GroundStation | Target) => set([...mine, { ...p, name: free(p.name), ...(kind === 'targets' && !needsSun ? { min_sun_elevation_deg: null } : {}) }])
  const drop = (n: string) => set(mine.filter((p) => p.name !== n))
  const here = (p: GroundStation | Target) => mine.some((m) => Math.abs(m.lat_deg - p.lat_deg) < 0.5 && Math.abs(m.lon_deg - p.lon_deg) < 0.5)
  const offered = all.filter((p) => !here(p))
  return (
    <div className="field places">
      <div className="options compact two" role="radiogroup" aria-label="What to place on the map">
        {([['stations', `Ground stations (${stations.length})`], ['targets', `Targets (${targets.length})`]] as [Kind, string][]).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}><span>{l}</span></button>)}
      </div>
      <svg className={`map ${kind}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Map of ${kind === 'stations' ? 'ground stations' : 'targets'}`}
        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(), lon = Math.round((e.clientX - b.left) / b.width * 360 - 180), lat = Math.round(TOP - (e.clientY - b.top) / b.height * (TOP + 74)); if (Math.abs(lat) <= 90) add(kind === 'stations' ? makeStation(place(lat, lon), lat, lon) : makeTarget(place(lat, lon), lat, lon, needsSun)) }}>
        <path d={LAND} />
        {(kind === 'stations' ? targets : stations).map((p) => <circle key={'o' + p.name} className="other" cx={X(p.lon_deg)} cy={Y(p.lat_deg)} r={1.8} />)}
        {offered.map((p) => <g key={'f' + p.name} className="offer" onPointerEnter={() => setNear(p.name)} onPointerLeave={() => setNear(null)} onClick={(e) => { e.stopPropagation(); add(p) }}><circle cx={X(p.lon_deg)} cy={Y(p.lat_deg)} r={6} className="reach" /><circle cx={X(p.lon_deg)} cy={Y(p.lat_deg)} r={2.4} /></g>)}
        {mine.map((p) => <g key={'m' + p.name} className="mine" onPointerEnter={() => setNear(p.name)} onPointerLeave={() => setNear(null)} onClick={(e) => { e.stopPropagation(); drop(p.name) }}><circle cx={X(p.lon_deg)} cy={Y(p.lat_deg)} r={6} className="reach" /><circle cx={X(p.lon_deg)} cy={Y(p.lat_deg)} r={3} /></g>)}
        {near && [...mine, ...offered].filter((p) => p.name === near).slice(0, 1).map((p) => <text key={near} x={Math.max(30, Math.min(W - 30, X(p.lon_deg)))} y={Y(p.lat_deg) < 16 ? Y(p.lat_deg) + 13 : Y(p.lat_deg) - 7} textAnchor="middle">{p.name}</text>)}
      </svg>
      <div className="chips">
        {mine.map((p) => <span key={p.name} className="chip">{p.name}<button type="button" aria-label={`Remove ${p.name}`} onClick={() => drop(p.name)}>×</button></span>)}
        <span className="add"><Label htmlFor={id}><span className="sr">{kind === 'stations' ? 'Add a ground station' : 'Add a target'}</span></Label>
          <select id={id} value="" onChange={(e) => { const p = offered.find((q) => q.name === e.target.value); if (p) add(p) }}><option value="">{kind === 'stations' ? 'Add a station' : 'Add a target'}</option>{offered.map((p) => <option key={p.name}>{p.name}</option>)}</select></span>
      </div>
    </div>
  )
}
