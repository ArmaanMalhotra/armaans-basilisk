import { expect, test, type Page } from '@playwright/test'
const wings = (p: Page) => p.evaluate(() => (window as any).__scene.model.shape.wings.map((w: any) => w.length) as number[])
const drawn = (p: Page) => p.evaluate(() => { const m = (window as any).__scene.model; return [...m.nodes].find(([k]: any) => k.startsWith('wing:0'))[1].obj.scale.y as number })
const readout = (p: Page, t: string) => p.locator('.readout', { hasText: t }).locator('strong').innerText()

test('panel area from 6 to 9 m² lengthens the radar satellite’s wings and changes the power', async ({ page }) => {
  await page.goto('?demo&test#/build/4_radar_satellite')
  await page.waitForFunction(() => (window as any).__scene)
  const before = await wings(page), power = await readout(page, 'Power')
  expect(before).toHaveLength(2)
  await page.getByLabel('Total area', { exact: true }).last().fill('9')
  await expect.poll(async () => (await wings(page))[0] / before[0]).toBeCloseTo(1.5, 3)
  await expect.poll(async () => (await drawn(page)) / before[0]).toBeGreaterThan(1.45)
  expect(await readout(page, 'Power')).not.toBe(power)
})

test('readouts and drawing answer a slider within 100 ms', async ({ page }) => {
  await page.goto('?demo&test#/build')
  await page.waitForFunction(() => (window as any).__scene)
  const ms = await page.evaluate(async () => {
    const el = document.querySelector<HTMLInputElement>('#g-panels input[type=range]')!, set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!, out: number[] = []
    for (const v of [300, 520, 610, 700, 820]) {
      const was = (window as any).__scene.model.shape.wings[0].length, t = performance.now()
      set.call(el, String(v)); el.dispatchEvent(new Event('input', { bubbles: true }))
      while ((window as any).__scene.model.shape.wings[0].length === was) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) })
      out.push(performance.now() - t)
    }
    return out.sort((a, b) => a - b)[2]
  })
  expect(ms).toBeLessThan(100)
})

test('every input that shapes the satellite changes the drawing', async ({ page }) => {
  await page.goto('?demo&test#/build')
  await page.waitForFunction(() => (window as any).__scene)
  const state = () => page.evaluate(() => { const s = (window as any).__scene; return JSON.stringify([s.model.shape, [...s.model.nodes.keys()], s.want.toArray().map((x: number) => +x.toFixed(4)), !!s.spin]) })
  let was = await state()
  const changes = async (what: string, act: () => Promise<unknown>) => { await act(); await expect.poll(state, { message: what }).not.toBe(was); was = await state() }
  for (const [g, name] of [['body', '12U'], ['panels', 'Four wings'], ['panels', 'On the body'], ['pointing', 'The Earth'], ['pointing', 'Nothing: it tumbles'], ['payload', 'Radar'], ['payload', 'Front'], ['radio', 'X-band'], ['radio', 'UHF']])
    await changes(name, () => page.locator(`#g-${g}`).getByRole('radio', { name, exact: true }).click())
  await changes('battery', () => page.getByLabel('Battery size').last().fill('400'))
})

test('clicking a part goes to its inputs', async ({ page }) => {
  await page.goto('?demo&test#/build')
  await page.waitForFunction(() => (window as any).__scene)
  await page.evaluate(() => (window as any).__scene.onPick('radio'))
  await expect(page.locator('#g-radio h2')).toBeInViewport()
})

test('without 3D graphics the form and estimates still work', async ({ page }) => {
  await page.addInitScript(() => { const f = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, t: string, ...a: any[]) { return t.startsWith('webgl') ? null : (f as any).call(this, t, ...a) } as any })
  await page.goto('?demo#/build')
  await expect(page.getByText('cannot show 3D graphics')).toBeVisible()
  await expect(page.locator('.readout').first()).toBeVisible()
})
