// The page's side of the in-browser engine: starts the worker, sends it requests, reports how it is doing.
export type EngineState = { phase: 'off' | 'loading' | 'ready' | 'failed'; loading: number; what: string; busy: number; done: number; total: number }

let state: EngineState = { phase: 'off', loading: 0, what: '', busy: 0, done: 0, total: 1 }
const listeners = new Set<(s: EngineState) => void>()
const set = (p: Partial<EngineState>) => { state = { ...state, ...p }; listeners.forEach((f) => f(state)) }
export const engineState = () => state
export function onEngine(f: (s: EngineState) => void) { listeners.add(f); return () => { listeners.delete(f) } }

let worker: Worker | null = null
let next = 1
const waiting = new Map<number, (r: Response) => void>()
const reply = (status: number, type: string, body: string) => new Response(body, { status, headers: { 'Content-Type': type } })
const failAll = (status: number, detail: string) => {
  waiting.forEach((f) => f(reply(status, 'application/json', JSON.stringify({ detail }))))
  waiting.clear()
}

export function startEngine() {
  if (worker) return
  set({ phase: 'loading', loading: 0, what: 'Python', busy: 0 })
  const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
  worker = w
  const fail = (why: string) => {
    w.terminate()
    if (worker !== w) return
    worker = null
    set({ phase: 'failed', what: why, busy: 0 })
    failAll(503, `The simulator could not start in this browser (${why}). Reload the page to try again, or run it on your computer (About page).`)
  }
  w.onerror = (e) => fail(e.message || 'the worker did not load')
  w.onmessage = (e: MessageEvent) => {
    const m = e.data
    if (m.failed) fail(m.failed)
    else if (m.ready) set({ phase: 'ready', loading: 1 })
    else if (m.loading !== undefined) set({ loading: m.loading, what: m.what })
    else if (m.progress) set({ done: m.progress.done, total: m.progress.total })
    else if (waiting.has(m.id)) {
      waiting.get(m.id)!(reply(m.status, m.type, m.body))
      waiting.delete(m.id)
      set({ busy: waiting.size, done: 0, total: 1 })
    }
  }
  w.postMessage({ boot: new URL('./engine/engine.zip', document.baseURI).href })
}

export function engineRequest(method: string, path: string, body?: string, text = false): Promise<Response> {
  startEngine()
  return new Promise((ok) => {
    const id = next++
    waiting.set(id, ok)
    set({ busy: waiting.size })
    worker!.postMessage({ id, method, path, body, text })
  })
}

/** Stop whatever is running. Python cannot be interrupted, so the worker is replaced; saved results are kept. */
export function stopEngine() {
  worker?.terminate()
  worker = null
  failAll(499, 'Stopped. Nothing was saved.')
  startEngine()
}
