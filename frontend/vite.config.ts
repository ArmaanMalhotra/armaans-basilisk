import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' makes the build relocatable: it works when served by the local engine at '/' and on
// GitHub Pages under '/<repo>/'. Routing is hash-based, so there are no server-side routes to configure.
// OUT_DIR lets the Pages workflow build into a separate folder.
export default defineConfig({
  plugins: [react()],
  base: './',
  worker: { format: 'es' },  // engine.worker.ts loads Pyodide with import()
  build: {
    outDir: process.env.OUT_DIR || '../armaans_basilisk/static',
    emptyOutDir: true,
    chunkSizeWarningLimit: 8000,
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:8765' },
  },
})
