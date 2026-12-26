import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { demo } from '../unit/helpers'
import { edit } from '../../src/model/advanced'
import type { Scenario } from '../../src/types'
const PATHS = (JSON.parse(readFileSync(new URL('../../src/model/settings.json', import.meta.url), 'utf8')) as { path: string }[]).map((e) => e.path)
const kept = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('ab.design')!).design)
const open = async (p: Page, s: Scenario) => { await p.addInitScript(([d]) => { if (!sessionStorage.getItem('put')) { localStorage.setItem('ab.design', JSON.stringify({ design: d, from: null })); localStorage.setItem('ab.mode', 'advanced'); sessionStorage.setItem('put', '1') } }, [s]); await p.goto('?demo&test#/build') }

test('Advanced reaches every setting of the design', async ({ page }) => {
  test.setTimeout(120_000)
  const base = edit(demo(1), 'simulation.duration_hours', 24)
  base.failures = [{ type: 'panel_degradation', target: null, start_hours: 0, end_hours: null, fraction: 0.3 }]
  base.monte_carlo.dispersions = [{ parameter: 'battery.capacity_Wh', distribution: 'normal', mean: null, sigma: 2, low: null, high: null }, { parameter: 'battery.initial_soc', distribution: 'uniform', mean: null, sigma: null, low: 0.8, high: 1 }]
  base.sweep.axes = [{ parameter: 'battery.capacity_Wh', values: [40, 80] }]
  const designs = [
    base, edit(edit(edit(base, 'orbit.type', 'keplerian'), 'spacecraft.attitude.mode', 'nadir_pointing'), 'spacecraft.comms.link', true),
    edit(edit(edit(base, 'orbit.type', 'tle'), 'spacecraft.attitude.mode', 'ground_station_tracking'), 'environment.gravity', 'spherical_harmonics'),
    edit(edit(base, 'orbit.type', 'state_vector'), 'spacecraft.attitude.mode', 'tumbling'), edit(edit(base, 'spacecraft.attitude.mode', 'inertial'), 'spacecraft.attitude.control', 'reaction_wheels'),
  ]
  const seen = new Set<string>()
  for (const d of designs) {
    await page.addInitScript(([x]) => { localStorage.setItem('ab.design', JSON.stringify({ design: x, from: null })); localStorage.setItem('ab.mode', 'advanced') }, [d])
    await page.goto('about:blank'); await page.goto('?demo#/build')
    await page.getByRole('button', { name: 'Open all' }).click()
    for (const b of await page.locator('.fineopen').all()) await b.click()
    const look = async () => { for (const x of await page.locator('[data-path]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.path!))) seen.add(x) }
    await look()
    const n = await page.locator('.itemhead').count()
    for (let i = 0; i < n; i++) { const h = page.locator('.itemhead').nth(i); if (await h.getAttribute('aria-expanded') === 'false') { await h.click(); await look() } }
  }
  expect(PATHS.filter((p) => !seen.has(p))).toEqual([])
})

test('Simple to Advanced and back loses nothing, on every demo', async ({ page }) => {
  for (let n = 1; n <= 5; n++) {
    const s = demo(n), ids = ['1_earth_imager', '2_internet_satellite', '3_tumbling_after_launch', '4_radar_satellite', '5_flat_battery']
    await page.goto('about:blank'); await page.goto(`?demo#/build/${ids[n - 1]}`)
    await expect(page.locator('.title')).toHaveValue(s.name)
    await page.waitForTimeout(400)
    const was = await kept(page)
    await page.getByRole('radio', { name: 'Advanced' }).click()
    for (const h of await page.locator('.menus h2 button').all()) await h.click()
    await page.getByRole('radio', { name: 'Simple' }).click()
    await page.waitForTimeout(400)
    expect(await kept(page)).toEqual(was)
    expect(was).toEqual(JSON.parse(JSON.stringify(s)))
  }
})

test('what Simple cannot show stays as set, and its link opens the right menu', async ({ page }) => {
  await open(page, demo(1))
  await page.locator('#g-panels h2 button').click()
  await page.locator('#g-panels .itemhead').first().click()
  await page.locator('#g-panels').getByLabel('Area', { exact: true }).last().fill('0.2')
  await page.getByRole('radio', { name: 'Simple' }).click()
  const link = page.locator('#g-panels').getByRole('button', { name: 'Custom, set in Advanced' }).first()
  await expect(link).toBeVisible()
  await page.getByLabel('Battery size').last().fill('90')
  await page.waitForTimeout(400)
  expect((await kept(page)).spacecraft.solar_panels[0].area_m2).toBe(0.2)
  await link.click()
  await expect(page.locator('#g-panels .itemhead').first()).toBeVisible()
  await expect(page.locator('.menus [data-open].group')).toHaveCount(1)
})
