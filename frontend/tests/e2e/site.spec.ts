import { expect, test, type Page } from '@playwright/test'
// The public website: saved demos, no engine.
const DEMOS = [['1_earth_imager', '6U Earth imager'], ['2_laser_link', '3U laser link'], ['3_tumbling_after_launch', ''], ['4_radar_satellite', ''], ['5_flat_battery', '']]
const quiet = (page: Page) => { const said: string[] = []; page.on('pageerror', (e) => said.push(e.message)); return said }

for (const [id] of DEMOS) test(`${id} goes from Build to View at once, with a verdict`, async ({ page }) => {
  const errors = quiet(page)
  await page.goto(`?demo&test#/build/${id}`)
  await page.getByRole('button', { name: 'View this satellite' }).click()
  await expect(page).toHaveURL(new RegExp(`#/view/demo/${id}`))
  await expect(page.locator('.say h2')).toHaveText(/\.$/)
  await expect(page.locator('.chance')).toContainText(/Worked in \d+ of 100 test runs/)
  await expect(page.locator('.say dl > div').nth(2)).toBeVisible()
  if (!(await page.locator('.say h2').getAttribute('class'))?.includes('good')) await expect(page.locator('.fix')).toContainText(/\d/)
  await page.waitForFunction(() => (window as any).__globe?.flight)
  // everything on the first screen fits
  for (const s of ['.say', '.layers', '.timebar', '.more']) { const b = await page.locator(s).first().boundingBox(); expect(b!.y + b!.height, s).toBeLessThanOrEqual(720) }
  expect(await page.locator('.detail svg[role=img]').count()).toBeLessThanOrEqual(8)
  expect(errors).toEqual([])
})

test('a changed design shows the install panel, keeps the design and offers the original', async ({ page }) => {
  await page.goto('?demo&test#/build/4_radar_satellite')
  await page.getByLabel('Total area', { exact: true }).last().fill('9')
  await page.getByRole('button', { name: 'View this satellite' }).click()
  const box = page.getByRole('dialog', { name: 'Fly your own design' })
  await expect(box).toContainText('armaans-basilisk serve')
  await expect(box).toContainText('Your design is kept here')
  await box.getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(400); await page.reload()
  await expect(page.getByLabel('Total area', { exact: true }).last()).toHaveValue('9')
  await page.getByRole('button', { name: 'View this satellite' }).click()
  await page.getByRole('button', { name: /^Watch the original/ }).click()
  await expect(page).toHaveURL(/#\/view\/demo\/4_radar_satellite/)
  await expect(page.locator('.say h1')).toBeVisible()
})

test('View works without 3D graphics', async ({ page }) => {
  const errors = quiet(page)
  await page.addInitScript(() => { const f = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, t: string, ...a: any[]) { return t.startsWith('webgl') ? null : (f as any).call(this, t, ...a) } as any })
  await page.goto('?demo#/view/demo/1_earth_imager')
  await expect(page.locator('.say h2')).toHaveText(/\.$/)
  await expect(page.getByText('cannot show 3D graphics')).toBeVisible()
  await expect(page.locator('.detail .q')).toHaveCount(7)
  expect(errors).toEqual([])
})

test('clicking a graph moves the satellite to that moment', async ({ page }) => {
  await page.goto('?demo&test#/view/demo/1_earth_imager')
  await page.waitForFunction(() => (window as any).__globe?.flight)
  await page.evaluate(() => (window as any).__clock.play(false))
  const g = page.locator('.detail .chart svg').first()
  await g.scrollIntoViewIfNeeded()
  const time = () => page.evaluate(() => (window as any).__clock.t as number), was = await time(), b = (await g.boundingBox())!
  await g.click({ position: { x: b.width * 0.7, y: b.height / 2 } })
  expect(Math.abs(await time() - was)).toBeGreaterThan(600)
  await expect.poll(() => page.evaluate(() => Math.abs((window as any).__globe.t - (window as any).__clock.t))).toBeLessThan(1)
})

test('What if shows the tested fix flying', async ({ page }) => {
  await page.goto('?demo&test#/view/demo/1_earth_imager')
  const head = page.locator('.say h2')
  await expect(head).toHaveClass('bad')
  await page.getByLabel('What if').selectOption('fix')
  await expect(head).toHaveClass('good', { timeout: 20000 })  // the flight is a separate file
})

test('links from the earlier site still lead somewhere', async ({ page }) => {
  await page.goto('?demo#/run/01_pulse_a_like_3u_sso')
  await expect(page).toHaveURL(/#\/view\/demo\/2_laser_link/)
  await page.goto('about:blank'); await page.goto('?demo#/library')
  await expect(page).toHaveURL(/#\/build$/)
})
