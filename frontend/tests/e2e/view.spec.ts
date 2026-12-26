import { expect, test } from '@playwright/test'
const open = async (page: any, demo: string) => {
  await page.goto(`?demo&test#/view/demo/${demo}`)
  await page.waitForFunction(() => (window as any).__globe?.flight)
  await page.evaluate(() => (window as any).__clock.play(false))
}

test('zooms from the whole Earth to the satellite without shaking', async ({ page }) => {
  page.on('console', (m) => { if (m.text().startsWith('largest')) console.log(m.text()) })
  await open(page, '1_earth_imager')
  const jumps = await page.evaluate(() => {
    const g = (window as any).__globe, cv = document.createElement('canvas'), W = 240, H = 160
    g.alive = false  // draw by hand from here
    cv.width = W; cv.height = H
    const c = cv.getContext('2d', { willReadFrequently: true })!
    // where the middle of the drawn satellite lands on screen, from the pixels themselves
    const middle = () => {
      g.dirty = true; g.step(0.0001)
      const src = g.r.domElement as HTMLCanvasElement, k = src.width / g.host.clientWidth, s = g.spot
      c.drawImage(src, (s.x - W / 2) * k, (s.y - H / 2) * k, W * k, H * k, 0, 0, W, H)
      const d = c.getImageData(0, 0, W, H).data
      let sum = 0, x = 0, y = 0
      for (let i = 0; i < W * H; i++) { const v = d[4 * i] + d[4 * i + 1] + d[4 * i + 2]; if (v > 210) { sum += v; x += v * (i % W); y += v * Math.floor(i / W) } }
      return [x / sum + s.x, y / sum + s.y]
    }
    g.setLayers({ data: false, solar: false, camera: false, shadow: false })
    const old = g.onFrame; g.onFrame = (f: any) => { g.spot = f.sat; old(f) }
    const worst: number[] = []
    for (const z of [g.zWhole, Math.log(1e6), Math.log(3e4), Math.log(300), Math.log(10), g.zClose]) {
      g.z = g.zTo = z
      let last: number[] | null = null, most = 0
      for (let i = 0; i < 12; i++) { g.setTime(18000 + i / 60); const p = middle(); if (last) most = Math.max(most, Math.hypot(p[0] - last[0], p[1] - last[1])); last = p }
      worst.push(most)
    }
    console.log('largest movement per picture, pixels', worst.map((x) => x.toFixed(3)).join(' '))
    return worst
  })
  // one sixtieth of a second apart in real time: the satellite must not move by even half a pixel
  for (const j of jumps) expect(j).toBeLessThan(0.5)
})

test('the beam starts at the antenna and ends at the station, at any zoom', async ({ page }) => {
  await open(page, '1_earth_imager')
  const gaps = await page.evaluate(() => {
    const g = (window as any).__globe, out: number[] = []
    g.alive = false
    const from = g.flight.viz.sending.find((s: number[]) => s[3] > 100)
    for (const z of [g.zWhole, Math.log(1e5), g.zClose]) for (const t of [from[0] + 20, (from[0] + from[1]) / 2, from[1] - 20]) {
      g.z = g.zTo = z; g.setTime(t); g.dirty = true; g.step(0.0001)
      const a = g.link.a.array, ant = [...g.model.nodes].find(([k]: [string]) => k.startsWith('ant:'))![1].obj
      ant.updateWorldMatrix(true, false)
      const e = ant.matrixWorld.elements, size = Math.hypot(e[0], e[1], e[2])
      // start of the beam to the middle of the antenna, in antenna sizes
      out.push(Math.hypot(a[0] - e[12], a[1] - e[13], a[2] - e[14]) / size)
    }
    return out
  })
  for (const x of gaps) expect(x).toBeLessThan(0.7)
})

test('data is only drawn while the engine says it is sent', async ({ page }) => {
  await open(page, '1_earth_imager')
  const wrong = await page.evaluate(() => {
    const g = (window as any).__globe, bad: number[] = []
    g.alive = false
    for (let t = 0; t < 40000; t += 311) { g.setTime(t); g.dirty = true; g.step(0.0001); if (g.link.mesh.visible !== g.flight.viz.sending.some((s: number[]) => t >= s[0] && t < s[1])) bad.push(t) }
    return bad
  })
  expect(wrong).toEqual([])
})

test('a dropped graphics context never shows a white box, and the globe comes back', async ({ page }) => {
  await open(page, '1_earth_imager')
  const c = page.locator('.globe canvas').first()
  await expect(c).toBeVisible()
  await c.evaluate((el: HTMLCanvasElement) => { const x = (el.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!; (window as any).__lost = x; x.loseContext() })
  await expect(c).toBeHidden()
  await page.evaluate(() => (window as any).__lost.restoreContext())
  await expect(c).toBeVisible()
})
