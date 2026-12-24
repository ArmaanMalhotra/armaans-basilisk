import { useMemo } from 'react'
import type { Scenario } from '../types'
import { estimate, type Tone } from '../model/estimate'
import { fmtData, fmtPct, fmtPower, fmtTime, sig } from '../format'
import { Mark } from '../ui/icons'

const WORD: Record<Tone, string> = { good: 'Good', tight: 'Tight', bad: 'Not enough' }
function Readout({ title, tone, word, value, detail }: { title: string; tone: Tone | null; word?: string; value: string; detail: string }) {
  return (
    <div className="readout">
      <span className="what">{title}</span>
      <strong>{value}</strong>
      <span className="why">{detail}</span>
      {tone && <span className={`verdict ${tone}`}><Mark tone={tone} />{word ?? WORD[tone]}</span>}
    </div>
  )
}
export function Readouts({ design }: { design: Scenario }) {
  const e = useMemo(() => estimate(design), [design])
  const alarm = design.spacecraft.battery.min_soc_alarm, spare = e.madeW - e.lostW - e.wantedW
  const lasts = e.shadowLastsH
  return (
    <section className="readouts" aria-label="Quick estimate" aria-live="polite">
      <h2>Quick estimate</h2>
      <Readout title="Power" tone={e.tones.power} value={`${fmtPower(Math.abs(spare))} ${spare < 0 ? 'short' : 'spare'}`}
        detail={`${fmtPower(e.madeW)} made, ${fmtPower(e.wantedW)} used${e.lostW >= 0.005 * e.madeW ? `, ${fmtPower(e.lostW)} lost` : ''}`} />
      <Readout title="Battery in shadow" tone={e.tones.battery} word={e.tones.battery === 'bad' && e.minSoc < alarm ? 'Runs down' : undefined} value={lasts === null ? 'No shadow' : `Lasts ${fmtTime(lasts)}`}
        detail={e.minSoc < alarm ? `But it falls to ${fmtPct(e.minSoc)} within ${sig(e.hours)} hours` : lasts === null ? 'The Sun never sets on this orbit' : `Longest shadow: ${sig(e.shadowMin, 2)} min`} />
      {e.hasData ? <Readout title="Data made per day" tone={e.tones.data} value={fmtData(e.collectedMB)} detail={`${fmtData(e.canSendMB)} can be sent down`} />
        : <Readout title="Data made per day" tone={null} value="None" detail="Nothing on board makes data" />}
      <Readout title="Mass" tone={e.tones.mass} word={e.tones.mass === 'bad' ? 'Too heavy' : undefined} value={`${sig(e.massKg)} kg`} detail={e.massLimitKg ? `Usual limit: ${sig(e.massLimitKg)} kg` : 'No usual limit for this size'} />
    </section>
  )
}
