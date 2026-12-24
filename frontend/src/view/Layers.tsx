import type { Flight } from '../model/flight'
import type { RunMeta } from '../types'
import { fmtData, fmtPct, fmtPower, fmtRate, fmtTime } from '../format'
import { useTime, type Clock } from './clock'

export type LayerId = 'data' | 'solar' | 'battery' | 'camera' | 'shadow'
const wait = (s: number) => fmtTime(Math.max(0, s) / 3600)
const Bar = ({ x, tone }: { x: number; tone: string }) => <span className="gauge"><i style={{ width: `${Math.max(0, Math.min(1, x)) * 100}%`, background: `var(--${tone})` }} /></span>

/** The switches over the globe. Each one that is on says what is happening at this moment. */
export function Layers({ run, flight: f, clock, on, set, children }: { run: RunMeta; flight: Flight; clock: Clock; on: Record<LayerId, boolean>; set: React.Dispatch<React.SetStateAction<Record<LayerId, boolean>>>; children?: React.ReactNode }) {
  const t = useTime(clock, 6), sp = run.scenario.spacecraft, pay = sp.loads.findIndex((l) => l.payload_type), cap = sp.comms.storage_capacity_MB, dead = f.dead(t)
  const send = f.sending(t), stored = f.value('storage_MB', t), soc = f.value('soc', t), dark = f.dark(t), next = f.viz.dark.find((x) => x[0] > t), cur = f.viz.dark.find((x) => t >= x[0] && t < x[1])
  const turn = (id: LayerId) => set((x) => ({ ...x, [id]: !x[id] }))
  const row = (id: LayerId, name: string, body: React.ReactNode) => (
    <li className={on[id] ? 'on' : ''}>
      <button type="button" role="switch" aria-checked={on[id]} onClick={() => turn(id)}><i />{name}</button>
      {on[id] && <div className="live">{body}</div>}
    </li>
  )
  return (
    <ul className="layers">
      {sp.comms.enabled && row('data', 'Data', <>
        <span className={send ? 'data' : ''}>{send ? `${fmtRate(send.kbps)} to ${run.scenario.ground_stations[send.station]?.name}` : 'Not sending'}</span>
        <span>{fmtData(stored)} stored of {fmtData(cap)}</span><Bar x={stored / cap} tone="data" />
      </>)}
      {row('solar', 'Solar power', <span className={dark ? '' : 'power'}>{dark ? 'In shadow, 0 W' : `Panels make ${fmtPower(f.value('made_W', t))}`}</span>)}
      {row('battery', 'Battery', <>
        <span>{fmtPct(soc)} charged</span><Bar x={soc} tone={soc < sp.battery.min_soc_alarm ? 'bad' : 'power'} />
        {dead ? <span className="bad">Everything is switched off</span> : <span className="parts">{sp.loads.map((l, i) => <span key={l.name} className={f.on(i, t) ? 'lit' : ''}>{l.name}<em>{f.on(i, t) ? fmtPower(l.power_W) : 'off'}</em></span>)}{sp.comms.enabled && <span className={send ? 'lit' : ''}>radio transmitter<em>{send ? fmtPower(sp.comms.transmitter_power_W) : 'off'}</em></span>}</span>}
      </>)}
      {pay >= 0 && row('camera', sp.loads[pay].payload_type === 'camera' ? 'Camera view' : 'Payload view', <span>{!dead && f.on(pay, t) ? `The ${sp.loads[pay].name} is on` : `The ${sp.loads[pay].name} is off`}</span>)}
      {row('shadow', 'Earth’s shadow', <span>{cur ? `In shadow for ${wait(cur[1] - t)} more` : next ? `Next shadow in ${wait(next[0] - t)}` : 'No more shadow in this run'}</span>)}
      {children}
    </ul>
  )
}
