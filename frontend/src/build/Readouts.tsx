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
export function Readouts({ design, onGo }: { design: Scenario; onGo: (group: string) => void }) {
  const e = useMemo(() => estimate(design), [design])
  const alarm = design.spacecraft.battery.min_soc_alarm, spare = e.madeW - e.lostW - e.wantedW, gap = e.canSendMB - e.collectedMB, down = e.minSoc < alarm
  const kind = e.onlyHealth ? 'of health data made' : 'made'
  return (
    <section className="readouts" aria-label="Quick estimate" aria-live="polite">
      <h2>Quick estimate, averaged over the first {sig(e.hours)} hours</h2>
      <Readout title="Power" tone={e.tones.power} onClick={() => onGo('panels')} value={`${fmtPower(Math.abs(spare))} ${spare < 0 ? 'short' : 'spare'}`}
        detail={`${fmtPower(e.madeW)} made, ${fmtPower(e.wantedW)} used${e.lostW >= 0.005 * e.madeW ? `, ${fmtPower(e.lostW)} lost in wiring and charging` : ''}`} />
      <Readout title="Battery in shadow" tone={e.tones.battery} word={down ? 'Runs down' : undefined} onClick={() => onGo('power')} value={e.shadowLastsH === null ? 'Not used' : `Lasts ${fmtTime(e.shadowLastsH)}`}
        detail={down ? `But it falls to ${fmtPct(e.minSoc)} in the first ${sig(e.hours)} hours` : e.shadowYearMin === 0 ? 'No shadow at any time of year' : `Longest shadow of the year: ${sig(e.shadowYearMin, 2)} min, ${fmtPct(e.shadowUse)} of the battery`} />
      {e.hasData ? <Readout title="Data per day" tone={e.tones.data} word={gap < 0 ? 'Falls behind' : undefined} onClick={() => onGo('radio')} value={gap < 0 ? `${fmtData(-gap)} too much` : e.storageFull ? 'Storage fills up' : `${fmtData(gap)} spare`}
        detail={gap >= 0 && e.storageFull ? `${fmtData(e.lostMB)} lost a day between contacts` : `${fmtData(e.collectedMB)} ${kind}, ${fmtData(e.canSendMB)} can be sent`} />
        : <Readout title="Data per day" tone={null} onClick={() => onGo('radio')} value="None" detail="Nothing on board makes data" />}
      <Readout title="Mass" tone={e.tones.mass} onClick={() => onGo('body')} word={e.tones.mass === 'bad' ? 'Too heavy' : undefined} value={`${sig(e.massKg)} kg`} detail={e.massLimitKg ? `Usual limit: ${sig(e.massLimitKg)} kg` : 'No usual limit for this size'} />
    </section>
  )
}
