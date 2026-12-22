// Fetch wrapper around the FastAPI engine, with a static "demo" fallback for GitHub Pages.
//
// live mode: the Basilisk engine (armaans-basilisk serve) answers /api/* - either on the same origin
//            or at a URL the user enters (default http://127.0.0.1:8765).
// demo mode: no engine reachable; precomputed example results are read from ./demo/*.json and
//            scenarios are kept in the browser's localStorage.
import * as yaml from 'js-yaml'
import type { Job, McResult, RunMeta, Scenario, SeriesPayload, SweepResult, ValidationReport, VizPayload } from './types'

export class ApiError extends Error {
  details: { loc: string; msg: string }[]
  status: number
  constructor(status: number, message: string, details: { loc: string; msg: string }[] = []) {
    super(message)
    this.status = status
    this.details = details
  }
}

let BASE = ''
let MODE: 'live' | 'demo' = 'live'
export const getMode = () => MODE
export const getBase = () => BASE
const ENGINE_KEY = 'ab.engineUrl'
export const savedEngineUrl = () => localStorage.getItem(ENGINE_KEY) || 'http://127.0.0.1:8765'

async function probe(base: string): Promise<boolean> {
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 2000)
    const r = await fetch(`${base}/api/health`, { signal: ctl.signal })
    clearTimeout(timer)
    if (!r.ok) return false
    const j = await r.json()
    return !!j && j.status === 'ok'
  } catch {
    return false
  }
}

/** Find an engine: same origin first, then the saved/local URL. Falls back to demo mode. */
export async function detectBackend(): Promise<'live' | 'demo'> {
  const params = new URLSearchParams(location.search)
  if (params.get('demo') === null) {
    // Only probe a local engine if asked to (?engine=URL, as opened by `armaans-basilisk serve`) or if this
    // browser connected before - so ordinary demo visitors don't get a local-network permission prompt.
    const requested = params.get('engine')
    const sameOrigin = location.hostname.endsWith('github.io') ? [] : ['']
    const candidates = sameOrigin.concat(requested ? [requested] : localStorage.getItem(ENGINE_KEY) ? [savedEngineUrl()] : [])
    for (const c of candidates) {
      if (await probe(c)) {
        BASE = c.replace(/\/+$/, '')
        MODE = 'live'
        if (c) localStorage.setItem(ENGINE_KEY, BASE)
        return MODE
      }
    }
  }
  MODE = 'demo'
  return MODE
}

/** Connect to an engine URL chosen by the user. */
export async function connectEngine(url: string): Promise<boolean> {
  const u = url.replace(/\/+$/, '')
  if (await probe(u)) {
    BASE = u
    MODE = 'live'
    localStorage.setItem(ENGINE_KEY, u)
    return true
  }
  return false
}

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) {
    const ct = res.headers.get('content-type') || ''
    return (ct.includes('application/json') ? res.json() : res.text()) as Promise<T>
  }
  let body: any = null
  try { body = await res.json() } catch { /* not json */ }
  const detail = body?.detail
  if (Array.isArray(detail)) {
    const msg = detail.map((d: any) => `${d.loc}: ${d.msg}`).join('\n')
    throw new ApiError(res.status, msg, detail)
  }
  throw new ApiError(res.status, typeof detail === 'string' ? detail : `${res.status} ${res.statusText}`)
}

const u = (p: string) => `${BASE}${p}`
export async function get<T>(url: string): Promise<T> {
  return handle<T>(await fetch(u(url)))
}
export async function post<T>(url: string, body: unknown): Promise<T> {
  return handle<T>(await fetch(u(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
}
export async function postText<T>(url: string, text: string): Promise<T> {
  return handle<T>(await fetch(u(url), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text }))
}
export async function del(url: string): Promise<void> {
  await handle(await fetch(u(url), { method: 'DELETE' }))
}

// ------------------------------------------------------------------ demo-mode helpers
async function demo<T>(path: string): Promise<T> {
  const r = await fetch(`./demo/${path}`)
  if (!r.ok) throw new ApiError(r.status, `Not available in the online demo (${path})`)
  return r.json()
}
const NEED_ENGINE = 'Running new simulations needs the Basilisk engine on your computer. ' +
  'Install it (pip install -e . then armaans-basilisk serve) and click "Connect engine" at the top. ' +
  'The online demo only shows precomputed example results.'
const needEngine = (): never => { throw new ApiError(503, NEED_ENGINE) }

const LOCAL_KEY = 'ab.scenarios'
type LocalItem = { id: string; name: string; description: string; modified: string; scenario: Scenario }
const localAll = (): LocalItem[] => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]') } catch { return [] } }
const localSet = (v: LocalItem[]) => localStorage.setItem(LOCAL_KEY, JSON.stringify(v))

type Summary = { id: string; name: string; description: string; modified: string }
const live = () => MODE === 'live'

export const api = {
  health: () => (live() ? get<any>('/api/health') : Promise.resolve({ status: 'demo' })),
  defaults: () => (live() ? get<Scenario>('/api/defaults') : demo<Scenario>('defaults.json')),
  examples: () => (live() ? get<{ id: string; name: string; description: string }[]>('/api/examples') : demo<any[]>('examples.json')),
  example: (id: string) => (live() ? get<Scenario>(`/api/examples/${encodeURIComponent(id)}`) : demo<Scenario>(`examples/${id}.json`)),
  validate: (s: Scenario) => (live() ? post<{ ok: boolean; orbit: any; trust: any[] }>('/api/validate', s) : Promise.resolve(null)),
  yaml: async (s: Scenario) => (live() ? post<string>('/api/yaml', s) : yaml.dump(s, { noRefs: true, lineWidth: 120 })),
  parse: async (text: string) => (live() ? postText<Scenario>('/api/parse', text) : (yaml.load(text) as Scenario)),
  scenarios: async (): Promise<Summary[]> => {
    if (live()) return get<Summary[]>('/api/scenarios')
    return localAll().map(({ scenario: _s, ...rest }) => rest)
  },
  scenario: async (id: string): Promise<Scenario> => {
    if (live()) return get<Scenario>(`/api/scenarios/${encodeURIComponent(id)}`)
    const it = localAll().find((x) => x.id === id)
    if (!it) throw new ApiError(404, 'Scenario not found')
    return it.scenario
  },
  saveScenario: async (s: Scenario): Promise<{ id: string }> => {
    if (live()) return post<{ id: string }>('/api/scenarios', s)
    const id = s.name.replace(/[^A-Za-z0-9_-]+/g, '-').toLowerCase().slice(0, 60) || 'scenario'
    const items = localAll().filter((x) => x.id !== id)
    items.unshift({ id, name: s.name, description: s.description, modified: new Date().toISOString(), scenario: s })
    localSet(items)
    return { id }
  },
  deleteScenario: async (id: string) => {
    if (live()) return del(`/api/scenarios/${encodeURIComponent(id)}`)
    localSet(localAll().filter((x) => x.id !== id))
  },
  startRun: (s: Scenario) => (live() ? post<{ job_id: string }>('/api/runs', s) : needEngine()),
  startMc: (s: Scenario) => (live() ? post<{ job_id: string }>('/api/montecarlo', s) : needEngine()),
  startSweep: (s: Scenario) => (live() ? post<{ job_id: string }>('/api/sweep', s) : needEngine()),
  job: (id: string) => get<Job>(`/api/jobs/${id}`),
  runs: () => (live() ? get<any[]>('/api/runs') : demo<any[]>('runs.json')),
  run: (id: string) => (live() ? get<RunMeta>(`/api/runs/${id}`) : demo<RunMeta>(`runs/${id}/meta.json`)),
  series: (id: string, maxPoints = 3000) =>
    live() ? get<SeriesPayload>(`/api/runs/${id}/series?max_points=${maxPoints}`) : demo<SeriesPayload>(`runs/${id}/series.json`),
  viz: (id: string) => (live() ? get<VizPayload>(`/api/runs/${id}/viz`) : demo<VizPayload>(`runs/${id}/viz.json`)),
  deleteRun: (id: string) => (live() ? del(`/api/runs/${id}`) : needEngine()),
  mcs: () => (live() ? get<any[]>('/api/montecarlo') : demo<any[]>('mc.json')),
  mc: (id: string) => (live() ? get<McResult>(`/api/montecarlo/${id}`) : demo<McResult>(`mc/${id}.json`)),
  mcCase: (id: string, idx: number) => (live() ? get<Scenario>(`/api/montecarlo/${id}/case/${idx}`) : needEngine()),
  deleteMc: (id: string) => (live() ? del(`/api/montecarlo/${id}`) : needEngine()),
  sweeps: () => (live() ? get<any[]>('/api/sweep') : demo<any[]>('sweeps.json')),
  sweep: (id: string) => (live() ? get<SweepResult>(`/api/sweep/${id}`) : demo<SweepResult>(`sweep/${id}.json`)),
  sweepCase: (id: string, idx: number) => (live() ? get<Scenario>(`/api/sweep/${id}/case/${idx}`) : needEngine()),
  deleteSweep: (id: string) => (live() ? del(`/api/sweep/${id}`) : needEngine()),
  celestrak: (norad: number) =>
    live() ? get<{ name: string; line1: string; line2: string; source: string; retrieved_utc: string }>(`/api/celestrak/${norad}`) : needEngine(),
  validation: () => (live() ? get<ValidationReport>('/api/validation') : demo<ValidationReport>('validation.json')),
  exportUrl: (id: string, fmt: string) => (live() ? u(`/api/runs/${id}/export/${fmt}`) : `./demo/runs/${id}/export.${fmt}`),
}

/** Poll a job until it finishes. Calls onProgress on every poll. */
export async function waitForJob(jobId: string, onProgress?: (j: Job) => void, intervalMs = 400): Promise<Job> {
  for (;;) {
    const j = await api.job(jobId)
    onProgress?.(j)
    if (j.status === 'done') return j
    if (j.status === 'error') throw new ApiError(500, j.error || 'Simulation failed')
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}
