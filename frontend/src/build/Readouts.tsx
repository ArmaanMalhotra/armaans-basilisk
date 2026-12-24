import { useMemo } from 'react'
import type { Scenario } from '../types'
import { estimate, type Tone } from '../model/estimate'
import { fmtData, fmtPct, fmtPower, fmtTime, sig } from '../format'
import { Mark } from '../ui/icons'

const WORD: Record<Tone, string> = { good: 'Good', tight: 'Tight', bad: 'Not enough' }
function Readout({ title, tone, word, value, detail, onClick }: { title: string; tone: Tone | null; word?: string; value: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" className={`readout ${tone ?? ''}`} onClick={onClick}>
      <span className="what">{title}</span>
      <strong>{value}</strong>
      <span className="why">{detail}</span>
      {tone && <span className={`verdict ${tone}`}><Mark tone={tone} />{word ?? WORD[tone]}</span>}
    </button>
  )
}
/** Four quick answers. Clicking one goes to the inputs that change it. */
export function Readouts({ design, wrong, onGo }: { design: Scenario; wrong: boolean; onGo: (group: string) => void }) {
  // an impossible design has no estimate: a rating would only mislead
  if (wrong) return <section className="readouts" aria-label="Quick estimate"><h2>No estimate yet</h2>{['Power', 'Battery', 'Daily data', 'Mass'].map((t) => <Readout key={t} title={t} tone={null} value="–" detail="" onClick={() => {}} />)}</section>
  return <Rated design={design} onGo={onGo} />
}
function Rated({ design, onGo }: { design: Scenario; onGo: (group: string) => void }) {
  const e = useMemo(() => estimate(design), [design])
  const alarm = design.spacecraft.battery.min_soc_alarm, spare = e.madeW - e.lostW - e.wantedW, gap = e.canSendMB - e.collectedMB, down = e.minSoc < alarm
  const kind = e.onlyHealth ? 'of status data made' : 'made'
  return (
    <section className="readouts" aria-label="Quick estimate" aria-live="polite">
      <h2>Quick estimate<span>, first {sig(e.hours)} hours</span>{design.failures.length > 0 && '. It leaves out failures'}</h2>
      <Readout title="Power" tone={e.tones.power} onClick={() => onGo('panels')} value={`${fmtPower(Math.abs(spare))} ${spare < 0 ? 'short' : 'spare'}`}
        detail={`${fmtPower(e.madeW)} made, ${fmtPower(e.wantedW)} used${e.lostW >= 0.005 * e.madeW ? `, ${fmtPower(e.lostW)} lost in wiring and charging` : ''}`} />
      <Readout title="Battery" tone={e.tones.battery} onClick={() => onGo('power')} value={e.minSoc <= 0.001 ? 'Runs flat' : down ? `Falls to ${fmtPct(e.minSoc)}` : e.shadowLastsH === null ? 'Not used' : `Lasts ${fmtTime(e.shadowLastsH)}`}
        detail={down ? (e.minSoc <= 0.001 ? `Within the first ${sig(e.hours)} hours` : `Your limit is ${fmtPct(alarm)}`) : e.shadowYearMin === 0 ? 'No shadow all year' : `in shadow. The longest all year is ${sig(e.shadowYearMin, 2)} min`} />
      {e.hasData ? <Readout title="Daily data" tone={e.tones.data} word={gap < 0 ? 'Falls behind' : undefined} onClick={() => onGo('radio')} value={gap < 0 ? `${fmtData(-gap)} too much` : e.storageFull ? 'Storage fills up' : `${fmtData(gap)} spare`}
        detail={gap >= 0 && e.storageFull ? `${fmtData(e.lostMB)} lost a day between contacts` : `${fmtData(e.collectedMB)} ${kind}, ${fmtData(e.canSendMB)} can be sent`} />
        : <Readout title="Daily data" tone={null} onClick={() => onGo('radio')} value="None" detail="Nothing makes data" />}
      <Readout title="Mass" tone={e.tones.mass} onClick={() => onGo('body')} word={e.tones.mass === 'bad' ? 'Too heavy' : undefined} value={`${sig(e.massKg)} kg`} detail={e.massLimitKg ? `Usual limit: ${sig(e.massLimitKg)} kg` : 'No usual limit'} />
    </section>
  )
}
