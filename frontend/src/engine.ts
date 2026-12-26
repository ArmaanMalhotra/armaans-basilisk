// The page's side of the simulator that runs in the browser: starts the worker, sends it requests, reports how it is doing.
export interface EngineState { phase: 'off' | 'loading' | 'ready' | 'failed'; loading: number; flying: number }
let state: EngineState = { phase: 'off', loading: 0, flying: 0 }
const listeners = new Set<(s: EngineState) => void>()
const set = (p: Partial<EngineState>) => { state = { ...state, ...p }; listeners.forEach((f) => f(state)) }
export function onEngine(f: (s: EngineState) => void) { listeners.add(f); f(state); return () => { listeners.delete(f) } }

let worker: Worker | null = null, next = 1
const waiting = new Map<number, (r: Response) => void>()
const reply = (status: number, type: string, body: string) => new Response(body, { status, headers: { 'Content-Type': type } })
/** One helper per processor core, leaving some for the page and the rest of the computer. Each needs about 150 MB, so fewer on phones. */
export function helperCount(cores: number, phone: boolean, memoryGB = 8) { return phone || memoryGB <= 4 ? Math.min(2, Math.max(1, cores - 2)) : Math.min(6, Math.max(1, cores - 2)) }

export function startEngine() {
  if (worker) return
  set({ phase: 'loading', loading: 0, flying: 0 })
  const w = worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
  const fail = (why: string) => {
    w.terminate()
    if (worker !== w) return
    worker = null
    set({ phase: 'failed' })
    waiting.forEach((f) => f(reply(503, 'application/json', JSON.stringify({ detail: `The simulator could not start here: ${why}. Reload the page to try again.` }))))
    waiting.clear()
  }
  w.onerror = (e) => fail(e.message || 'this browser may be too old')
  w.onmessage = ({ data: m }) => {
    if (m.failed) fail(m.failed)
    else if (m.ready) set({ phase: 'ready', loading: 1 })
    else if (m.loading !== undefined) set({ loading: m.loading })
    else if (m.progress !== undefined) set({ flying: m.progress })
    else { waiting.get(m.id)?.(reply(m.status, m.type, m.body)); waiting.delete(m.id) }
  }
  w.postMessage({ boot: new URL('./engine/', document.baseURI).href, helpers: helperCount(navigator.hardwareConcurrency || 2, matchMedia('(pointer: coarse)').matches, (navigator as any).deviceMemory) })
}
export function engineRequest(path: string, o: RequestInit = {}): Promise<Response> {
  startEngine()
  return new Promise((ok) => {
    const id = next++
    waiting.set(id, ok)
    if (path === '/api/runs') set({ flying: 0 })
    worker!.postMessage({ id, method: o.method ?? 'GET', path, body: o.body, text: (o.headers as Record<string, string> | undefined)?.['Content-Type'] === 'text/plain' })
  })
}
