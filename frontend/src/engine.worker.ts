// Flies designs in the visitor's browser: the app's own Python, running in a worker so the page stays smooth.
// One worker (the lead) answers the page's requests: {id, method, path, body, text} -> {id, status, type, body}.
// The hundreds of flights behind a verdict are shared out to more copies of this file (helpers). See armaans_basilisk/browser.py.
/// <reference lib="webworker" />
const me = self as unknown as DedicatedWorkerGlobalScope
const HOME = '/results'
let py: any, browser: any, base = '', wanted = 1

// ------------------------------------------------------------------ getting the files, once: they are kept for the next visit
interface Files { version: string; python: string; files: { name: string; size: number }[] }
const have = new Map<string, Uint8Array>()
async function download(onBytes: (share: number) => void): Promise<Files> {
  const r = await fetch(base + 'files.json', { cache: 'no-cache' })
  if (!r.ok) throw new Error('the simulator’s files could not be reached')
  const list: Files = await r.json(), shelf = await caches.open(`engine-${list.version}`).catch(() => null)
  const all = list.files.filter((f) => !f.name.endsWith('.mjs')), total = all.reduce((n, f) => n + f.size, 0)  // scripts are loaded by the browser itself
  let got = 0
  await Promise.all(all.map(async ({ name }) => {
    const url = `${base}${name}?v=${list.version}`, kept = await shelf?.match(url).catch(() => undefined)
    let r = kept
    for (let again = 0; !r; again++) {
      const x = await fetch(url).catch(() => null)
      if (x?.ok) r = x
      else if (again === 2) throw new Error('the simulator’s files could not be downloaded')
      else await new Promise((f) => setTimeout(f, 1000 * (again + 1)))
    }
    const reader = r.body!.getReader(), parts: Uint8Array[] = []
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes(Math.min(1, got / total)) }
    const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) { data.set(p, at); at += p.length }
    have.set(base + name, data)
    if (!kept) await shelf?.put(url, new Response(data)).catch(() => { /* storage is full or off: it is downloaded again next time */ })
  }))
  caches.keys().then((ks) => ks.forEach((k) => { if (k.startsWith('engine-') && k !== `engine-${list.version}`) caches.delete(k) })).catch(() => {})
  return list
}
const plain = me.fetch.bind(me)
me.fetch = ((u: RequestInfo | URL, o?: RequestInit) => {
  const url = u instanceof Request ? u.url : String(u), d = have.get(url)
  return d ? Promise.resolve(new Response(d as BodyInit, { headers: { 'Content-Type': url.endsWith('.wasm') ? 'application/wasm' : url.endsWith('.json') ? 'application/json' : 'application/octet-stream' } })) : plain(u, o)
}) as typeof fetch

async function boot(onStep: (share: number) => void) {
  const list = await download((x) => onStep(0.85 * x)), at = base + list.python
  const { loadPyodide } = await import(/* @vite-ignore */ `${at}pyodide.mjs`)
  py = await loadPyodide({ indexURL: at })
  onStep(0.9)
  await py.loadPackage(['numpy', 'pydantic', 'pyyaml'], { messageCallback: () => {} })
  onStep(0.95)
  py.unpackArchive(have.get(base + 'engine.zip'), 'zip', { extractDir: '/engine' })
  have.clear()
  py.FS.mkdirTree(HOME)
  await py.runPythonAsync(`
import sys
sys.path.insert(0, "/engine")
from armaans_basilisk import browser
browser.start("/engine/bsk_utilities", "${HOME}")`)
  browser = py.pyimport('armaans_basilisk.browser')
}

// ------------------------------------------------------------------ finished flights, kept in the browser's own database
const KEEP = 24  // runs, what-if cases included: about the last six designs
function store<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    const open = indexedDB.open('armaans-basilisk', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files')
    open.onerror = () => no(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode), r = act(tx.objectStore('files'))
      tx.oncomplete = () => { open.result.close(); ok(r.result) }
      tx.onabort = tx.onerror = () => { open.result.close(); no(tx.error) }
    }
  })
}
const known = new Map<string, string>()
function files(dir = `${HOME}/runs`, out: string[] = []): string[] {
  if (!py.FS.analyzePath(dir).exists) return out
  for (const n of py.FS.readdir(dir)) {
    if (n === '.' || n === '..') continue
    const p = `${dir}/${n}`
    if (py.FS.isDir(py.FS.stat(p).mode)) files(p, out)
    else out.push(p)
  }
  return out
}
const stamp = (p: string) => { const s = py.FS.stat(p); return `${s.size}:${+s.mtime}` }
const write = (p: string, d: Uint8Array) => { py.FS.mkdirTree(p.slice(0, p.lastIndexOf('/'))); py.FS.writeFile(p, d) }
const folder = (rid: string) => IDBKeyRange.bound(`${HOME}/runs/${rid}/`, `${HOME}/runs/${rid}/\uffff`)
/** Bring back a flight from an earlier visit. */
async function fetchRun(rid: string) {
  if (py.FS.analyzePath(`${HOME}/runs/${rid}`).exists) return
  const [names, data] = await Promise.all([store('readonly', (s) => s.getAllKeys(folder(rid))), store('readonly', (s) => s.getAll(folder(rid)))])
  names.forEach((n, i) => { write(String(n), data[i]); known.set(String(n), stamp(String(n))) })
}
async function keep() {
  const now = files()
  for (const p of now) {
    const s = stamp(p)
    if (known.get(p) === s) continue
    const d = py.FS.readFile(p)
    await store('readwrite', (x) => x.put(d, p))
    known.set(p, s)
  }
  for (const p of known.keys()) if (!now.includes(p)) { await store('readwrite', (x) => x.delete(p)); known.delete(p) }
}
/** The names start with the date, so the oldest come first. */
async function tidy() {
  const runs = [...new Set((await store('readonly', (s) => s.getAllKeys())).map((k) => String(k).split('/')[3]))].sort()
  for (const rid of runs.slice(0, -KEEP)) {
    await store('readwrite', (s) => s.delete(folder(rid)))
    for (const p of [...known.keys()]) if (p.startsWith(`${HOME}/runs/${rid}/`)) { known.delete(p); if (py.FS.analyzePath(p).exists) py.FS.unlink(p) }
  }
}

// ------------------------------------------------------------------ helpers: one flight each at a time
const FEW = 30  // random runs on a device with few cores, where 100 would take the best part of an hour
interface Helper { w: Worker; ready: boolean; task: number | null }
let helpers: Helper[] = []
const stopHelpers = () => { helpers.forEach((h) => h.w.terminate()); helpers = [] }
/** Fly them all and give back the results in order, as one JSON list. */
function fly(fn: string, args: string[], tick: (done: number) => void, gone: () => boolean): Promise<string> {
  return new Promise((ok, no) => {
    const out: string[] = new Array(args.length), todo = args.map((_, i) => i)
    let done = 0
    const finish = (i: number, r: string) => { out[i] = r; if (!gone()) tick(++done); if (done === args.length) ok(`[${out.join(',')}]`) }
    const next = (h: Helper) => { if (!h.ready || h.task !== null || !todo.length) return; h.task = todo.shift()!; h.w.postMessage({ task: h.task, fn, args: args[h.task] }) }
    /** No helper could be started, as on a device with little memory: fly them here, letting requests in between. */
    const alone = () => { if (gone() || !todo.length) return; const i = todo.shift()!; try { finish(i, browser.work(fn, args[i])); setTimeout(alone) } catch (e) { no(e) } }
    const lost = (h: Helper) => {
      h.w.terminate(); helpers = helpers.filter((x) => x !== h)
      if (h.task !== null) todo.unshift(h.task)
      if (helpers.length) helpers.forEach(next)
      else if (!gone()) alone()
    }
    const listen = (h: Helper) => {
      h.w.onerror = (e) => { e.preventDefault(); lost(h) }
      h.w.onmessage = ({ data: m }) => {
        if (gone()) return
        if (m.failed) { lost(h); return }
        if (m.ready) h.ready = true
        else if (m.task !== undefined) {
          h.task = null
          if (m.error) { no(new Error(m.error)); return }
          for (const [p, d] of m.files) write(p, d)
          finish(m.task, m.result)
        } else return
        next(h)
      }
    }
    while (helpers.length < Math.min(wanted, args.length)) {
      const h: Helper = { w: new Worker(me.location.href, { type: 'module' }), ready: false, task: null }
      helpers.push(h)
      h.w.postMessage({ boot: base, helper: true })
    }
    helpers.forEach((h) => { listen(h); next(h) })
  })
}

let study: { rid: string } | null = null
/** The verdict, the tested fix and the random runs, one batch of flights after another. */
async function runStudy(rid: string) {
  if (study?.rid === rid) return
  stopHelpers()
  const mine = study = { rid }, gone = () => study !== mine
  let s: any
  try {
    s = browser.Study(rid, wanted < 4 ? FEW : 0)
    for (;;) {
      const job = JSON.parse(s.next())
      await keep().catch(() => {})
      if (gone() || !job.fn) break
      const got = await fly(job.fn, job.args, (n) => s.tick(n, job.args.length), gone)
      if (gone()) break
      s.give(got)
    }
  } catch (e) { if (!gone()) s?.fail(short(e)) }
  if (!gone()) { stopHelpers(); study = null }
}

// ------------------------------------------------------------------ messages
const short = (e: any) => { const lines = String(e?.message ?? e).trim().split('\n'); return lines[lines.length - 1].replace(/^[\w.]*(Error|InBrowser): /, '') }
let started: Promise<void> | null = null, helper = false
me.onmessage = async ({ data: m }: MessageEvent) => {
  if (m.boot) {
    base = m.boot; helper = !!m.helper; wanted = m.helpers ?? 1
    started = boot((x) => { if (!helper) me.postMessage({ loading: x }) })
    try {
      await started
      let last = 0
      browser.report = (json: string) => { if (!helper && Date.now() - last > 100) { last = Date.now(); const p = JSON.parse(json); me.postMessage({ progress: p.done / p.total }) } }
      me.postMessage({ ready: true })
    } catch (e) { me.postMessage({ failed: short(e) }) }
    return
  }
  if (helper) {
    try {
      const result = browser.work(m.fn, m.args), made = files().map((p) => [p, py.FS.readFile(p)] as [string, Uint8Array])
      made.forEach(([p]) => py.FS.unlink(p))
      me.postMessage({ task: m.task, result, files: made }, made.map(([, d]) => d.buffer as ArrayBuffer))
    } catch (e) { me.postMessage({ task: m.task, error: short(e) }) }
    return
  }
  const say = (status: number, body: unknown) => me.postMessage({ id: m.id, status, type: 'application/json', body: JSON.stringify(body) })
  try {
    await started
    const [, rid, what] = m.path.match(/^\/api\/runs\/([\w-]+)(?:\/(\w+))?/) ?? []
    if (rid) await fetchRun(rid).catch(() => { /* private window: flights last until the page closes */ })
    if (m.method === 'POST' && what === 'study') { runStudy(rid); say(200, { ok: true }); return }
    if (m.method === 'POST' && m.path === '/api/runs') { study = null; stopHelpers() }  // the flight asked for now goes first
    const reply = JSON.parse(browser.call(m.method, m.path, m.body ?? undefined, !!m.text))
    if (m.method !== 'GET') await keep().then(tidy).catch(() => {})
    me.postMessage({ id: m.id, ...reply })
  } catch (e) { say(500, { detail: short(e) }) }
}
