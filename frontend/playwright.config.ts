import { defineConfig } from '@playwright/test'
// Runs against the built site with no engine, in headless Chromium with software 3D. Build first: npm run build.
const PORT = Number(process.env.E2E_PORT ?? 8931)
export default defineConfig({
  testDir: 'tests/e2e', fullyParallel: true, workers: 4, timeout: 40000, retries: 0, reporter: 'line',
  use: { baseURL: `http://127.0.0.1:${PORT}/`, viewport: { width: 1280, height: 720 }, launchOptions: { args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] } },
  webServer: { command: `node tests/tools/serve.mjs ${process.env.SITE ?? '../armaans_basilisk/static'} ${PORT}`, port: PORT, reuseExistingServer: false },
})
