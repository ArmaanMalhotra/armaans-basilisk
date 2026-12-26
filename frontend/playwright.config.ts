import { defineConfig } from '@playwright/test'
// Runs against the built site with no engine, in headless Chromium with software 3D. Build first: npm run build.
// BROWSER=webkit or BROWSER=firefox runs the same tests in the engines of Safari and Firefox (npx playwright install webkit firefox).
const BROWSER = (process.env.BROWSER ?? 'chromium') as 'chromium' | 'webkit' | 'firefox'
const PORT = Number(process.env.E2E_PORT ?? 8931)
export default defineConfig({
  testDir: 'tests/e2e', fullyParallel: true, workers: Number(process.env.E2E_WORKERS ?? 4), timeout: 90000, expect: { timeout: 20000 }, retries: 0, reporter: 'line',
  use: { baseURL: `http://127.0.0.1:${PORT}/`, viewport: { width: 1280, height: 720 }, browserName: BROWSER, launchOptions: { args: BROWSER !== 'chromium' ? [] : ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] } },
  webServer: { command: `node tests/tools/serve.mjs ${process.env.SITE ?? '../armaans_basilisk/static'} ${PORT}`, port: PORT, reuseExistingServer: false },
})
