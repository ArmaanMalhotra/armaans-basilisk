// Runs the app's Python code in the visitor's browser (Pyodide), so the online demo can simulate edited designs.
// The page sends {id, method, path, body, text}; this answers {id, status, type, body}. See armaans_basilisk/browser.py.
/// <reference lib="webworker" />
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/'
const HOME = '/results'
const post = (m: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m)
let py: any
let call: any

// Results are kept in the browser's own database, one entry per file, so they survive a reload or a cancelled job.
function store<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    const open = indexedDB.open('armaans-basilisk', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files')
    open.onerror = () => no(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode)
      const r = act(tx.objectStore('files'))
      tx.oncomplete = () => { open.result.close(); ok(r.result) }
      tx.onabort = tx.onerror = () => { open.result.close(); no(tx.error) }
    }
  })
}
const known = new Map<string, string>()
function files(dir = HOME, out: string[] = []): string[] {
  for (const n of py.FS.readdir(dir)) {
    if (n === '.' || n === '..') continue
    const p = `${dir}/${n}`
    if (py.FS.isDir(py.FS.stat(p).mode)) files(p, out)
    else out.push(p)
  }
  return out
}
const stamp = (p: string) => { const s = py.FS.stat(p); return `${s.size}:${+s.mtime}` }
async function restore() {
  const [names, data] = await Promise.all([store('readonly', (s) => s.getAllKeys()), store('readonly', (s) => s.getAll())])
  names.forEach((n, i) => {
    const p = String(n)
    py.FS.mkdirTree(p.slice(0, p.lastIndexOf('/')))
    py.FS.writeFile(p, data[i])
    known.set(p, stamp(p))
  })
}
async function keep() {
  const now = new Set(files())
  for (const p of now) {
    if (known.get(p) === stamp(p)) continue
    await store('readwrite', (s) => s.put(py.FS.readFile(p), p))
    known.set(p, stamp(p))
  }
  for (const p of [...known.keys()]) if (!now.has(p)) { await store('readwrite', (s) => s.delete(p)); known.delete(p) }
}

async function boot(engineUrl: string) {
  const step = (done: number, what: string) => post({ loading: done, what })
  step(0.05, 'Python')
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`)
  py = await loadPyodide({ indexURL: PYODIDE })
  step(0.5, 'numerical libraries')
  await py.loadPackage(['numpy', 'pydantic', 'pyyaml'], { messageCallback: () => {} })
  step(0.8, 'the simulator')
  const r = await fetch(engineUrl)
  if (!r.ok) throw new Error(`engine.zip: ${r.status}`)
  py.unpackArchive(await r.arrayBuffer(), 'zip', { extractDir: '/engine' })
  py.FS.mkdirTree(HOME)
  await restore().catch(() => { /* private window: results last until the page closes */ })
  await py.runPythonAsync(`
import sys
sys.path.insert(0, "/engine")
from armaans_basilisk import browser
browser.start("/engine/bsk_utilities", "${HOME}")`)
  const browser = py.pyimport('armaans_basilisk.browser')
  call = browser.call
  let last = 0
  browser.report = (json: string) => {
    if (Date.now() - last > 120) { last = Date.now(); post({ progress: JSON.parse(json) }) }
  }
  post({ ready: true })
}

let started: Promise<void> | null = null
self.onmessage = async (e: MessageEvent) => {
  const m = e.data
  if (m.boot) {
    started = boot(m.boot)
    started.catch((err) => post({ failed: String(err?.message ?? err) }))
    return
  }
  try {
    await started
    const reply = JSON.parse(call(m.method, m.path, m.body ?? undefined, !!m.text))
    if (m.method !== 'GET') await keep().catch(() => {})
    post({ id: m.id, ...reply })
  } catch (err: any) {
    const lines = String(err?.message ?? err).trim().split('\n')
    post({ id: m.id, status: 500, type: 'application/json', body: JSON.stringify({ detail: lines[lines.length - 1] }) })
  }
}
