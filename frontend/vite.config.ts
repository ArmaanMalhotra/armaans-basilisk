import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { load } from 'js-yaml'

/** Lets the app import the demo designs from the Python package, so there is one copy. */
const yaml: Plugin = { name: 'yaml', transform: (code, id) => (id.endsWith('.yaml') ? { code: `export default ${JSON.stringify(load(code))}`, map: null } : null) }

// base './' makes the build relocatable: it works when served by the local engine at '/' and on
// GitHub Pages under '/<repo>/'. Routing is hash-based, so there are no server-side routes to configure.
// OUT_DIR lets the Pages workflow build into a separate folder.
export default defineConfig({
  plugins: [yaml, react()],
  base: './',
  worker: { format: 'es' },  // engine.worker.ts loads Python with import()
  build: { outDir: process.env.OUT_DIR || '../armaans_basilisk/static', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { proxy: { '/api': 'http://127.0.0.1:8765' }, fs: { allow: ['..'] } },
})
