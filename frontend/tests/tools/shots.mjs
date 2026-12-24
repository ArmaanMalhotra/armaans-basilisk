// node tests/tools/shots.mjs BASE OUTDIR name=hash[@waitms][!js] ...   screenshots at the three sizes, with software 3D
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
const [base, out, ...jobs] = process.argv.slice(2), only = process.env.SIZES?.split(',')
mkdirSync(out, { recursive: true })
const sizes = { 1440: [1440, 900], 1280: [1280, 720], phone: [390, 844], tall: [1280, Number(process.env.TALL ?? 4600)], phonetall: [390, 6800] }  // tall: the whole View page at once
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
await Promise.all(Object.entries(sizes).filter(([k]) => !only || only.includes(k)).filter(([k]) => only || !k.endsWith('tall')).map(async ([k, [width, height]]) => {
  for (const j of jobs) {
    const [name, rest] = [j.slice(0, j.indexOf('=')), j.slice(j.indexOf('=') + 1)], [head, js] = rest.split('!!'), [hash, wait] = head.split('@')
    const p = await (await b.newContext({ viewport: { width, height }, deviceScaleFactor: k.startsWith('phone') ? 2 : 1, hasTouch: k.startsWith('phone') })).newPage()
    p.on('pageerror', (e) => console.log('PAGE ERROR', name, k, e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('console', name, k, m.text()) })
    await p.goto(base + hash); await p.waitForTimeout(Number(wait ?? 2500))
    if (k.endsWith('tall')) await p.addStyleTag({ content: '.hook { height: 720px !important }' })
    if (js) { await p.evaluate(js); await p.waitForTimeout(1500) }
    await p.screenshot({ path: `${out}/${name}-${k}.png` })
    await p.context().close()
  }
}))
await b.close()
