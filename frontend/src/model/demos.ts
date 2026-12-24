import type { Scenario } from '../types'
import { clone, sameDesign, upgradeScenario } from './scenario'
const files = import.meta.glob('../../../armaans_basilisk/demos/*.yaml', { eager: true, import: 'default' }) as Record<string, unknown>
export interface Demo { id: string; design: Scenario }
export const DEMOS: Demo[] = Object.keys(files).sort().map((f) => ({ id: f.split('/').pop()!.replace('.yaml', ''), design: upgradeScenario(clone(files[f])) }))
export const demoDesign = (id: string) => { const d = DEMOS.find((x) => x.id === id); return d ? clone(d.design) : null }
/** The demo this design still is, if nothing that matters was changed. */
export const matchingDemo = (s: Scenario) => DEMOS.find((d) => sameDesign(d.design, s)) ?? null
