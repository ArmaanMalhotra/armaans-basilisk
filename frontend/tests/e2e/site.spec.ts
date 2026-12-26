import { expect, test, type Page } from '@playwright/test'
// The public website: saved demos, and your own designs flown in the page.
const DEMOS = [['1_earth_imager', '6U Earth imager'], ['2_internet_satellite', ''], ['3_tumbling_after_launch', ''], ['4_radar_satellite', ''], ['5_flat_battery', '']]
const quiet = (page: Page) => { const said: string[] = []; page.on('pageerror', (e) => said.push(e.message)); return said }

for (const [id] of DEMOS) test(`${id} goes from Build to View at once, with a verdict`, async ({ page }) => {
  const errors = quiet(page)
  await page.goto(`?demo&test#/build/${id}`)
  await page.getByRole('button', { name: 'View this satellite' }).click()
  await expect(page).toHaveURL(new RegExp(`#/view/demo/${id}`))
  await expect(page.locator('.say h2')).toHaveText(/\.$/)
  await expect(page.locator('.chance')).toContainText(/Worked in \d+ of 100 runs/)
  await expect(page.locator('.say dl > div').nth(2)).toBeVisible()
  if (!(await page.locator('.say h2').getAttribute('class'))?.includes('good')) await expect(page.locator('.fix')).toContainText(/\d/)
  await page.waitForFunction(() => (window as any).__globe?.flight)
  // everything on the first screen fits
  for (const s of ['.say', '.layers', '.timebar', '.more']) { const b = await page.locator(s).first().boundingBox(); expect(b!.y + b!.height, s).toBeLessThanOrEqual(720) }
  expect(await page.locator('.detail svg[role=img]').count()).toBeLessThanOrEqual(8)
  expect(errors).toEqual([])
})

const area = (page: Page) => page.getByLabel('Total area', { exact: true }).last()
/** Everything the page asks for must come from the site itself. */
const outside = (page: Page) => { const hosts: string[] = []; page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1') hosts.push(u.host) }); return hosts }

test('a changed design flies in the page, gets a tested fix, and is still there after a reload', async ({ page }) => {
  test.setTimeout(240000)
  const errors = quiet(page), hosts = outside(page)
  await page.goto('?demo&test#/build/5_flat_battery')
  await area(page).fill('0.05')
  await page.getByRole('button', { name: 'View this satellite' }).click()
  await expect(page.locator('.go .main')).toContainText(/%/)
  await expect(page).toHaveURL(/#\/view\/run\//, { timeout: 90000 })
  await expect(page.locator('.say h2')).toHaveText(/battery runs flat/, { timeout: 60000 })
  await expect(page.getByText('Flown in your browser')).toBeVisible()
  await expect(page.locator('.fix')).toContainText(/\d/, { timeout: 120000 })
  await page.waitForFunction(() => (window as any).__globe?.flight)
  const said = await page.locator('.say h2').textContent()
  await page.reload()
  await expect(page.locator('.say h2')).toHaveText(said!, { timeout: 60000 })
  await page.getByText('Downloads').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /CCSDS OEM/ }).click()])
  expect(file.suggestedFilename()).toMatch(/\.oem$/)
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await expect(area(page)).toHaveValue('0.05')
  expect(errors).toEqual([]); expect(hosts).toEqual([])
})

test('a design the page cannot fly says why, and keeps the design', async ({ page }) => {
  await page.goto('?demo&test#/build/4_radar_satellite')
  await area(page).fill('9')
  await page.waitForTimeout(500)
  await page.evaluate(() => { const x = JSON.parse(localStorage.getItem('ab.design')!); x.design.spacecraft.attitude.control = 'reaction_wheels'; x.design.simulation.step_s = 1; localStorage.setItem('ab.design', JSON.stringify(x)) })
  await page.goto('about:blank'); await page.goto('?demo&test#/build')
  await page.getByRole('button', { name: 'View this satellite' }).click()
  const box = page.getByRole('dialog', { name: 'This design needs the engine' })
  await expect(box).toContainText('cannot fly reaction wheels')
  await expect(box).toContainText('armaans-basilisk serve')
  await box.getByRole('button', { name: 'Close' }).click()
  await expect(area(page)).toHaveValue('9')
  await page.getByRole('button', { name: 'View this satellite' }).click()
  await page.getByRole('button', { name: /^Watch the original/ }).click()
  await expect(page).toHaveURL(/#\/view\/demo\/4_radar_satellite/)
  await expect(page.locator('.say h1')).toBeVisible()
})

test('a simulator that cannot be fetched says so, and the design is safe', async ({ page }) => {
  await page.route('**/engine/files.json', (r) => r.fulfill({ status: 404 }))
  await page.goto('?demo&test#/build/5_flat_battery')
  await area(page).fill('0.05')
  await page.getByRole('button', { name: 'View this satellite' }).click()
  await expect(page.locator('.notice')).toContainText('The simulator could not start here')
  await expect(area(page)).toHaveValue('0.05')
  await expect(page.getByRole('button', { name: 'View this satellite' })).toBeEnabled()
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
  await expect(page).toHaveURL(/#\/view\/demo\/2_internet_satellite/)
  await page.goto('about:blank'); await page.goto('?demo#/library')
  await expect(page).toHaveURL(/#\/build$/)
})

/** An engine that answers from the saved results, after a delay, so that the page's side of the conversation can be tested. */
async function standIn(page: Page, slow = 0) {
  const at = 'demo/5_flat_battery/', from = (f: string) => async (r: Route) => r.fulfill({ response: await page.request.get(new URL(at + f, page.url() === 'about:blank' ? base : page.url()).href) })
  const base = test.info().project.use.baseURL!
  await page.route('**/api/health', async (r) => { await new Promise((d) => setTimeout(d, slow)); await r.fulfill({ json: { status: 'ok' } }) })
  await page.route('**/api/runs/mine', from('run.json')); await page.route('**/api/runs/mine/viz', from('viz.json')); await page.route('**/api/runs/mine/study', (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { ok: true } }) : from('study.json')(r)))
}
test('a flight of your own opens from its link, even when the engine is slow to answer', async ({ page }) => {
  await standIn(page, 5000)
  await page.goto('./?test#/view/run/mine')
  await expect(page.getByText('Opening the flight…')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /battery runs flat/ })).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('Engine ready')).toBeVisible()
})
test('a flight kept by an engine that is not running says what to do', async ({ page }) => {
  await page.goto('./?test&demo#/build')
  await page.evaluate(() => localStorage.setItem('ab.lastRun', JSON.stringify({ id: 'mine', design: {}, here: false })))
  await page.goto('about:blank'); await page.goto('./?test&demo#/view/run/mine')
  await expect(page.getByText('Start the engine, then reload this page.')).toBeVisible()
  await page.getByRole('link', { name: 'Back to Build' }).click()
  await expect(page.getByRole('button', { name: 'View this satellite' })).toBeVisible()
})
test('a flight that is no longer kept says so', async ({ page }) => {
  await page.goto('./?test&demo#/view/run/20260101-000000-r000000')
  await expect(page.getByText('This flight is no longer kept here.')).toBeVisible({ timeout: 60000 })
})
test('Home and End go to the two ends of the flight', async ({ page }) => {
  await page.goto('./?test&demo#/view/demo/5_flat_battery')
  const line = page.getByRole('slider', { name: 'Time in the mission' })
  await page.getByRole('button', { name: 'Pause' }).click()
  await line.focus(); await line.press('End')
  await expect(line).toHaveAttribute('aria-valuenow', (await line.getAttribute('aria-valuemax'))!)
  await line.press('Home')
  await expect(line).toHaveAttribute('aria-valuenow', '0')
})
