import type { ReactNode } from 'react'
import type { FormFactor, LoadWhen, PayloadType, Scenario, Vec3 } from '../types'
import { AREA_WARN_RATIO, BODIES, FAST_KBPS, LIGHT_RATIO, CELLS, isLarge, ORBITS, PAYLOADS, RADIOS, type Cell, type OrbitChoice } from '../model/defaults'
import { bodyDims, faceArea, same, SIDES } from '../model/geometry'
import { bodyAreaLimit, otherLoads, readSimple, writeSimple, type Faces, type Layout, type SimpleKey, type SimpleValues } from '../model/simple'
import { Choice, Label, Quantity, Select } from '../ui/controls'
import { icon, sizeIcon } from '../ui/icons'
import { PlacePicker } from '../ui/PlacePicker'
import { clock, fmtRate, fmtTime, readClock, sig } from '../format'
import { hoursToFall } from '../model/decay'

export const GROUPS: { id: string; title: string }[] = [
  { id: 'orbit', title: 'Orbit' }, { id: 'body', title: 'Body' }, { id: 'panels', title: 'Solar panels' }, { id: 'pointing', title: 'Pointing' },
  { id: 'power', title: 'Power' }, { id: 'payload', title: 'Payload' }, { id: 'radio', title: 'Radio' }, { id: 'places', title: 'Places' },
]
const SIZES = Object.keys(BODIES) as Exclude<FormFactor, 'custom'>[]
const RATE_RANGE: Record<PayloadType, [number, number]> = { camera: [0, 1e6], radar: [0, 2e6], radio: [0, 10000], laser: [0, 1e6], sensor: [0, 10000] }
const SPEED_RANGE = { uhf: [1, 100], s_band: [100, 20000], x_band: [5000, 1e6] } as const

/** The mass slider for a body of your own size ends here: as dense as the heaviest CubeSats allowed, 2 kg a litre. */
const SOLID_KG_M3 = 2000

export function SimpleForm({ design: s, onChange, onFocus, toAdvanced }: { design: Scenario; onChange: (s: Scenario) => void; onFocus: (g: string | null, sticky?: boolean) => void; toAdvanced: (group: string) => void }) {
  const r = readSimple(s), sp = s.spacecraft, big = isLarge(sp), body = sp.form_factor === 'custom' ? null : BODIES[sp.form_factor]
  const set = <K extends SimpleKey>(k: K) => (v: SimpleValues[K]) => onChange(writeSimple(s, k, v))
  const group = (id: string, children: ReactNode) => (
    <section key={id} id={`g-${id}`} className="group" onPointerEnter={() => onFocus(id)} onPointerLeave={() => onFocus(null)} onFocusCapture={() => onFocus(id, true)}>
      <h2>{GROUPS.find((g) => g.id === id)!.title}</h2>{children}
    </section>
  )
  const custom = (label: string, g: string) => <div className="field"><Label>{label}</Label><button type="button" className="link custom" onClick={() => toAdvanced(g)}>Custom, set in Advanced</button></div>
  /** The input, or a note that Advanced holds something this form cannot show. */
  const or = (k: SimpleKey, label: string, g: string, input: ReactNode) => (r[k].custom ? custom(label, g) : input)

  const d = bodyDims(sp), skin = 2 * (faceArea(d, 0) + faceArea(d, 1) + faceArea(d, 2)), area = r.area.value, onBody = r.layout.value === 'body'
  const areaMax = onBody ? bodyAreaLimit(s) : body?.area[2] ?? Math.max(area, Math.min(200, AREA_WARN_RATIO * skin))
  const areaNote = onBody && area > areaMax * 1.001 ? `The sides only fit about ${sig(areaMax)} m². Choose wings for more.` : area > AREA_WARN_RATIO * skin ? 'Large for this body, and hard to fold for launch.' : null
  const pay = r.payload.value, hasPay = pay !== 'none', mbit = pay !== 'sensor' && pay !== 'radio', fast = r.band.value !== 'uhf'
  const whens: [LoadWhen, string][] = [['always', 'All the time'], ['sunlight', 'In sunlight'], ['ground_pass', 'Over a ground station'], ...(s.targets.length ? [['target_access', 'Over a target']] as [LoadWhen, string][] : [])]
  const rest = otherLoads(s), falls = hoursToFall(s), usual = body && r.mass.value < body.massLimit * LIGHT_RATIO
  return (
    <div className="form">
      {group('orbit', <>
        {or('altitude', 'Altitude', 'orbit', <Quantity label="Altitude" tip="Higher means longer contacts and more years up." unit="km" value={r.altitude.value} min={350} max={800} step={5} onChange={set('altitude')} note={falls !== null && falls < 8766 ? `Air drag would bring it down after about ${fmtTime(falls)}.` : null} />)}
        {or('orbit', 'Orbit type', 'orbit', <Choice<OrbitChoice> label="Orbit type" eng="Inclination." tip="Decides where it passes, and when." value={r.orbit.value} onChange={set('orbit')} options={(Object.keys(ORBITS) as OrbitChoice[]).map((k) => ({ value: k, label: ORBITS[k].label, icon: icon[k] }))} />)}
        {!r.orbit.custom && r.orbit.value === 'same_time' && <Quantity label="Local time it passes over" eng="LTAN." tip="At 6:00 or 18:00 it hardly sees shadow." value={r.ltan.value} min={0} max={24} step={0.25} show={clock} parse={readClock} onChange={(v) => set('ltan')(v >= 24 ? 0 : v)} />}
        {!r.orbit.custom && r.orbit.value === 'custom' && <Quantity label="Angle to the equator" eng="Inclination." tip="It passes over latitudes up to this." unit="°" value={r.inclination.value} min={0} max={120} step={0.5} onChange={set('inclination')} />}
      </>)}
      {group('body', <>
        {or('size', 'Size', 'body', <Choice<FormFactor> label="Size" tip="1U is a 10 cm cube. Brings its usual mass, panels and battery." value={r.size.value} onChange={set('size')} options={SIZES.map((k) => ({ value: k, label: BODIES[k].label, icon: sizeIcon(BODIES[k].dims) }))} />)}
        <Quantity label="Mass" tip="With everything on board." unit="kg" value={r.mass.value} min={body ? Math.max(0.5, body.massLimit * 0.2) : 0.5} max={body ? body.massLimit * 1.25 : Math.max(5, r.mass.value, Math.round(d[0] * d[1] * d[2] * SOLID_KG_M3))} step={body && body.massLimit > 50 ? 1 : 0.1} onChange={set('mass')} note={usual ? 'Very light for this size.' : null} />
        {!r.size.custom && <p className="note plain">{d.map((x) => sig(x * 100)).join(' × ')} cm with the panels folded</p>}
      </>)}
      {group('panels', <>
        {or('layout', 'Layout', 'panels', <Choice<Layout> label="Layout" value={r.layout.value} onChange={set('layout')} options={[{ value: 'body', label: 'On the body', icon: icon.body }, { value: 'one', label: 'One wing', icon: icon.one }, { value: 'two', label: 'Two wings', icon: icon.two }, { value: 'four', label: 'Four wings', icon: icon.four }]} />)}
        {or('area', 'Total area', 'panels', <Quantity label="Total area" tip="All panels together." unit="m²" value={area} min={onBody ? areaMax * 0.1 : body?.area[0] ?? areaMax / 50} max={areaMax} onChange={set('area')} note={areaNote} />)}
        {or('cell', 'Cell type', 'panels', <Choice<Cell> compact label="Cell type" eng="Panel efficiency." tip="They turn 18%, 28% or 30% of sunlight into power." value={r.cell.value} onChange={set('cell')} options={(Object.keys(CELLS) as Cell[]).map((k) => ({ value: k, label: { standard: 'Silicon', high: 'High efficiency', best: 'Best available' }[k] }))} />)}
      </>)}
      {group('pointing', or('faces', 'Normally faces', 'pointing',
        <Choice<Faces> label="Normally faces" eng="Attitude mode." tip="The Sun gives the most power. It still turns to targets and stations." value={r.faces.value} onChange={set('faces')} options={[{ value: 'sun', label: 'The Sun', icon: icon.sun }, { value: 'earth', label: 'The Earth', icon: icon.earth }, { value: 'tumbling', label: 'Nothing: it tumbles', icon: icon.tumbling }]} />))}
      {group('power', <>
        <Quantity label="Battery size" unit="Wh" tip="Runs the satellite in shadow." value={r.battery.value} min={body?.battery[0] ?? 5} max={body?.battery[2] ?? 5000} log onChange={set('battery')} />
        {or('always', 'Always-on power', 'power', <Quantity label="Always-on power" tip="Computer, receiver, heaters." unit="W" value={r.always.value} min={big ? 10 : 0.5} max={big ? 500 : 50} log onChange={set('always')} />)}
        {rest.length > 0 && <p className="note plain">Also on board: {rest.map((l) => l.name).join(', ')}. <button type="button" className="link" onClick={() => toAdvanced('power')}>Change in Advanced</button></p>}
      </>)}
      {group('payload', r.payload.custom ? custom('Payloads', 'payload') : <>
        <Choice<PayloadType | 'none'> label="Payload type" tip="What it is for. Brings typical power and data." value={pay} onChange={set('payload')} options={[...(Object.keys(PAYLOADS) as PayloadType[]).map((k) => ({ value: k, label: PAYLOADS[k].label, icon: icon[k] })), { value: 'none' as const, label: 'None', icon: icon.none }]} />
        {hasPay && <>
          {or('payloadSide', 'Mounted on', 'payload', <Choice<Vec3> compact label="Mounted on" value={r.payloadSide.value} eq={same} onChange={set('payloadSide')} options={SIDES.map((x) => ({ value: x.v, label: x.label }))} />)}
          {pay === 'laser' && <p className="note plain">Only the laser’s power and aim are simulated.</p>}
          <Quantity label="Power while running" unit="W" value={r.payloadPower.value} min={big ? 5 : 0.5} max={big ? 2000 : 150} log onChange={set('payloadPower')} />
          <Quantity label="Data it makes" tip="While it is running." unit={mbit ? 'Mbit/s' : 'kbit/s'} value={r.payloadRate.value / (mbit ? 1000 : 1)} min={0} max={RATE_RANGE[pay][1] / (mbit ? 1000 : 1)} log onChange={(v) => set('payloadRate')(v * (mbit ? 1000 : 1))} />
          {or('payloadWhen', 'Runs', 'payload', <Select<LoadWhen> label="Runs" value={r.payloadWhen.value} options={whens} onChange={set('payloadWhen')} />)}
        </>}
      </>)}
      {group('radio', <>
        {or('band', 'Radio type', 'radio', <Choice label="Radio type" eng="Frequency band." tip="Higher bands are faster but need better aim." value={r.band.value} onChange={set('band')} options={(Object.keys(RADIOS) as (keyof typeof RADIOS)[]).map((k) => ({ value: k, label: RADIOS[k].label, icon: icon[k] }))} />)}
        {or('speed', 'Download speed', 'radio', <Quantity label="Download speed" tip="While a station is in view." unit={fast ? 'Mbit/s' : 'kbit/s'} value={r.speed.value / (fast ? 1000 : 1)} min={SPEED_RANGE[r.band.value][0] / (fast ? 1000 : 1)} max={SPEED_RANGE[r.band.value][1] / (fast ? 1000 : 1)} log onChange={(v) => { if (v > 0) set('speed')(v * (fast ? 1000 : 1)) }}
          note={r.speed.value > FAST_KBPS[r.band.value] * 1.001 ? `Fast for ${RADIOS[r.band.value].label}. Few small satellites pass ${fmtRate(FAST_KBPS[r.band.value])}.` : null} />)}
        {or('txPower', 'Power while sending', 'radio', <Quantity label="Power while sending" unit="W" value={r.txPower.value} min={0.5} max={big ? 300 : 50} log onChange={set('txPower')} />)}
        {or('storage', 'Storage', 'radio', <Quantity label="Storage" tip="Holds data until the next contact." unit="GB" value={r.storage.value / 1000} min={0.01} max={big ? 4000 : 512} log onChange={(v) => { if (v > 0) set('storage')(v * 1000) }} />)}
      </>)}
      {group('places', <PlacePicker stations={s.ground_stations} targets={s.targets} needsSun={pay === 'camera' || pay === 'none'} onStations={set('stations')} onTargets={set('targets')} />)}
    </div>
  )
}
