import { readFileSync, readdirSync } from 'node:fs'
import { load } from 'js-yaml'
import type { Scenario } from '../../src/types'
import { upgradeScenario } from '../../src/model/scenario'
const root = new URL('../../../', import.meta.url).pathname
const open = (dir: string) => Object.fromEntries(readdirSync(root + dir).filter((f) => f.endsWith('.yaml')).map((f) => [f.replace('.yaml', ''), load(readFileSync(root + dir + '/' + f, 'utf8'))])) as Record<string, any>
export const rawDemos = () => open('armaans_basilisk/demos')
export const rawOld = () => open('tests/data/old_examples')
export const demos = (): [string, Scenario][] => Object.entries(rawDemos()).map(([k, v]) => [k, upgradeScenario(v)])
export const olds = (): [string, Scenario][] => Object.entries(rawOld()).map(([k, v]) => [k, upgradeScenario(v)])
export const demo = (n: number) => demos()[n - 1][1]
