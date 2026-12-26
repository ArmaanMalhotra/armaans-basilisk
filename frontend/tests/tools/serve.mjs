// A plain file server for the built site: node tests/tools/serve.mjs DIR PORT
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
const [dir, port] = process.argv.slice(2), types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }
createServer(async (q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)), f = join(dir, p.endsWith('/') ? p + 'index.html' : p)
  try { const b = await readFile(f); r.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); r.end(b) } catch { r.writeHead(404); r.end() }
}).listen(Number(port), '127.0.0.1')
