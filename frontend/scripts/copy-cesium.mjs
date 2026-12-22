// Copy Cesium's static runtime files next to the built app (served at ./cesium/).
import { cpSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '..', 'node_modules', 'cesium', 'Build', 'Cesium')
const out = process.env.OUT_DIR ? resolve(join(here, '..'), process.env.OUT_DIR) : join(here, '..', '..', 'armaans_basilisk', 'static')
const dest = join(out, 'cesium')
if (!existsSync(src)) throw new Error('Cesium build not found at ' + src)
mkdirSync(dest, { recursive: true })
for (const d of ['Workers', 'Assets', 'Widgets', 'ThirdParty']) cpSync(join(src, d), join(dest, d), { recursive: true })
console.log('Copied Cesium assets to', dest)
