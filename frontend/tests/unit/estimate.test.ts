// The quick estimate beside the satellite, against the full Basilisk result for every demo. Target: within 10%.
import { describe, expect, it } from 'vitest'
import results from '../fixtures/demo_results.json' with { type: 'json' }
import type { Scenario } from '../../src/types'
import { estimate } from '../../src/model/estimate'
import { upgradeScenario } from '../../src/model/scenario'

const TOL = 0.1
const close = (label: string, got: number, want: number, floor: number) => {
  const err = Math.abs(got - want) / Math.max(Math.abs(want), floor)
  expect(err, `${label}: estimate ${got.toFixed(3)}, Basilisk ${want.toFixed(3)} (${(100 * err).toFixed(1)}%)`).toBeLessThan(TOL)
}
describe.each(Object.entries(results as unknown as Record<string, { scenario: Scenario; summary: Record<string, number> }>))('%s', (_id, { scenario, summary: b }) => {
  const e = estimate(upgradeScenario(scenario))
  const size = b.orbit_avg_generated_W  // small differences between large numbers are judged against the large number
  it('power made', () => close('made', e.madeW, b.orbit_avg_generated_W, 0.01))
  it('power used', () => close('used', e.usedW, b.orbit_avg_consumed_W, 0.01))
  it('power wanted', () => close('wanted', e.wantedW, b.orbit_avg_consumed_W + b.orbit_avg_unserved_W, 0.01))
  it('power left over', () => close('left over', e.marginW, b.orbit_avg_margin_W, size))
  it('longest shadow', () => close('shadow', e.shadowMin, b.max_eclipse_minutes, 1))
  it('data collected', () => close('collected', e.collectedMB, b.data_generated_MB_per_day, 0.01))
  it('data it can send', () => close('sent', e.canSendMB, b.downlink_capacity_MB_per_day, 0.01))
  it('lowest charge', () => expect(Math.abs(e.minSoc - b.min_soc), `estimate ${e.minSoc}, Basilisk ${b.min_soc}`).toBeLessThan(0.05))
})
it('is fast enough to follow a slider', () => {
  const s = upgradeScenario(Object.values(results as any)[0] && (Object.values(results as any)[0] as any).scenario)
  estimate(s)
  const t = performance.now()
  for (let i = 0; i < 5; i++) estimate(s)
  expect((performance.now() - t) / 5).toBeLessThan(60)
})
