// Fetch wrapper around the FastAPI engine, with a static "demo" fallback for GitHub Pages.
//
// live mode: the Basilisk engine (armaans-basilisk serve) answers /api/* - either on the same origin
//            or at a URL the user enters (default http://127.0.0.1:8765).
// browser mode: no engine on a server or this computer, so the same Python code runs inside the page (engine.ts) for
//            the visitor's own designs. Example results are still read from ./demo/*.json.
// demo mode (?demo, or if the page cannot run the engine): no engine reachable; precomputed example results are read from ./demo/*.json and
//            scenarios are kept in the browser's localStorage.
import * as yaml from 'js-yaml'
import { upgradeScenario } from './util'
import { engineRequest, startEngine, stopEngine } from './engine'
import type { ConstellationOptions, ImportResult, ConstellationResult, FirstDaysOptions, FirstDaysResult, Job, Licensing, McResult, NetworkOptions, NetworkResult, ReviewResult, SeparationState, RunMeta, Scenario, SeriesPayload, SweepResult, ValidationReport, VizPayload } from './types'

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
let MODE: 'live' | 'demo' | 'browser' = 'live'
/** What the pages may do: 'live' means designs can be simulated, whether by a server or inside this page. */
export const getMode = (): 'live' | 'demo' => (MODE === 'demo' ? 'demo' : 'live')
export const isBrowser = () => MODE === 'browser'
/** The page could not run the simulator: show the precomputed examples only. */
export const useDemoOnly = () => { if (isBrowser()) MODE = 'demo' }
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
        return 'live'
      }
    }
    if (typeof WebAssembly === 'object' && typeof Worker === 'function') {
      MODE = 'browser'
      startEngine()
      return 'live'
    }
  }
  MODE = 'demo'
  return 'demo'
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
  return handle<T>(await (isBrowser() ? engineRequest('GET', url) : fetch(u(url))))
}
export async function post<T>(url: string, body: unknown): Promise<T> {
  return handle<T>(await (isBrowser() ? engineRequest('POST', url, JSON.stringify(body))
    : fetch(u(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })))
}
export async function postText<T>(url: string, text: string): Promise<T> {
  return handle<T>(await (isBrowser() ? engineRequest('POST', url, text, true)
    : fetch(u(url), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text })))
}
export async function del(url: string): Promise<void> {
  await handle(await (isBrowser() ? engineRequest('DELETE', url) : fetch(u(url), { method: 'DELETE' })))
}

// ------------------------------------------------------------------ demo-mode helpers
async function demo<T>(path: string): Promise<T> {
  const r = await fetch(`./demo/${path}`)
  if (!r.ok) throw new ApiError(r.status, `Not available in the online demo (${path})`)
  return r.json()
}
/** Precomputed answers exist for the unedited examples only, matched by name. */
async function demoFor<T>(path: string, s: Scenario): Promise<T> {
  const all = await demo<Record<string, T>>(path)
  if (!all[s.name]) throw new ApiError(503, `The online demo has this page only for the example missions (${Object.keys(all).join('; ')}). For your own spacecraft, connect the engine at the top right.`)
  const id = (await demo<{ id: string; name: string }[]>('examples.json')).find((e) => e.name === s.name)?.id
  const same = id && JSON.stringify(upgradeScenario(await demo<Scenario>(`examples/${id}.json`))) === JSON.stringify(upgradeScenario(JSON.parse(JSON.stringify(s))))
  if (!same) throw new ApiError(503, 'You have edited this example, and the online demo can only show the original. Connect the engine at the top right to calculate your version.')
  return all[s.name]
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
const live = () => MODE !== 'demo'  // can calculate
const server = () => MODE === 'live'  // has a server with its own examples and saved designs
/** Results the visitor made have dated names; example results do not, and come from the precomputed files. */
const own = (id: string) => server() || (isBrowser() && /^\d{8}-/.test(id))
/** Own results first, then the examples. Does not wait for the engine to load when only examples are needed. */
async function both(url: string, file: string): Promise<any[]> {
  if (server()) return get<any[]>(url)
  const examples = await demo<any[]>(file)
  return isBrowser() ? [...await get<any[]>(url).catch(() => []), ...examples] : examples
}
async function fileOf(url: string): Promise<Blob> {
  const r = isBrowser() ? await engineRequest('GET', url) : await fetch(u(url))
  if (!r.ok) await handle(r)
  return r.blob()
}

export const api = {
  health: () => (server() ? get<any>('/api/health') : Promise.resolve({ status: 'demo' })),
  defaults: () => (server() ? get<Scenario>('/api/defaults') : demo<Scenario>('defaults.json')),
  examples: () => (server() ? get<{ id: string; name: string; description: string }[]>('/api/examples') : demo<any[]>('examples.json')),
  example: (id: string) => (server() ? get<Scenario>(`/api/examples/${encodeURIComponent(id)}`) : demo<Scenario>(`examples/${id}.json`)),
  validate: (s: Scenario) => (live() ? post<{ ok: boolean; orbit: any; trust: any[] }>('/api/validate', s) : Promise.resolve(null)),
  yaml: async (s: Scenario) => (live() ? post<string>('/api/yaml', s) : yaml.dump(s, { noRefs: true, lineWidth: 120 })),
  importFile: async (text: string): Promise<ImportResult> => {
    if (live()) return postText<ImportResult>('/api/import', text)
    const data = yaml.load(text) as any
    if (data?.marginPolicy && data?.components) throw new Error('Opening a Satsheet project needs a running engine')
    if (!data?.spacecraft || !data?.orbit) throw new Error('This file is not a scenario')
    return { source: 'scenario', scenario: data as Scenario, notes: [] }
  },
  parse: async (text: string) => (live() ? postText<Scenario>('/api/parse', text) : (yaml.load(text) as Scenario)),
  scenarios: async (): Promise<Summary[]> => {
    if (server()) return get<Summary[]>('/api/scenarios')
    return localAll().map(({ scenario: _s, ...rest }) => rest)
  },
  scenario: async (id: string): Promise<Scenario> => {
    if (server()) return get<Scenario>(`/api/scenarios/${encodeURIComponent(id)}`)
    const it = localAll().find((x) => x.id === id)
    if (!it) throw new ApiError(404, 'Scenario not found')
    return it.scenario
  },
  saveScenario: async (s: Scenario): Promise<{ id: string }> => {
    if (server()) return post<{ id: string }>('/api/scenarios', s)
    const id = s.name.replace(/[^A-Za-z0-9_-]+/g, '-').toLowerCase().slice(0, 60) || 'scenario'
    const items = localAll().filter((x) => x.id !== id)
    items.unshift({ id, name: s.name, description: s.description, modified: new Date().toISOString(), scenario: s })
    localSet(items)
    return { id }
  },
  deleteScenario: async (id: string) => {
    if (server()) return del(`/api/scenarios/${encodeURIComponent(id)}`)
    localSet(localAll().filter((x) => x.id !== id))
  },
  startRun: (s: Scenario) => (live() ? post<{ job_id: string }>('/api/runs', s) : needEngine()),
  startMc: (s: Scenario) => (live() ? post<{ job_id: string }>('/api/montecarlo', s) : needEngine()),
  startSweep: (s: Scenario) => (live() ? post<{ job_id: string }>('/api/sweep', s) : needEngine()),
  job: (id: string) => get<Job>(`/api/jobs/${id}`),
  runs: () => both('/api/runs', 'runs.json'),
  run: (id: string) => (own(id) ? get<RunMeta>(`/api/runs/${id}`) : demo<RunMeta>(`runs/${id}/meta.json`)),
  series: (id: string, maxPoints = 3000) =>
    own(id) ? get<SeriesPayload>(`/api/runs/${id}/series?max_points=${maxPoints}`) : demo<SeriesPayload>(`runs/${id}/series.json`),
  viz: (id: string) => (own(id) ? get<VizPayload>(`/api/runs/${id}/viz`) : demo<VizPayload>(`runs/${id}/viz.json`)),
  deleteRun: (id: string) => (own(id) ? del(`/api/runs/${id}`) : needEngine()),
  mcs: () => both('/api/montecarlo', 'mc.json'),
  mc: (id: string) => (own(id) ? get<McResult>(`/api/montecarlo/${id}`) : demo<McResult>(`mc/${id}.json`)),
  mcCase: async (id: string, idx: number) => (own(id) ? get<Scenario>(`/api/montecarlo/${id}/case/${idx}`)
    : isBrowser() ? post<Scenario>('/api/example_case', { kind: 'mc', index: idx, result: await demo<unknown>(`mc/${id}.json`) }) : needEngine()),
  deleteMc: (id: string) => (own(id) ? del(`/api/montecarlo/${id}`) : needEngine()),
  sweeps: () => both('/api/sweep', 'sweeps.json'),
  sweep: (id: string) => (own(id) ? get<SweepResult>(`/api/sweep/${id}`) : demo<SweepResult>(`sweep/${id}.json`)),
  sweepCase: async (id: string, idx: number) => (own(id) ? get<Scenario>(`/api/sweep/${id}/case/${idx}`)
    : isBrowser() ? post<Scenario>('/api/example_case', { kind: 'sweep', index: idx, result: await demo<unknown>(`sweep/${id}.json`) }) : needEngine()),
  deleteSweep: (id: string) => (own(id) ? del(`/api/sweep/${id}`) : needEngine()),
  startReview: (s: Scenario, options: unknown) => (live() ? post<{ job_id: string }>('/api/review', { scenario: s, options }) : needEngine()),
  reviews: () => both('/api/review', 'reviews.json'),
  review: (id: string) => (own(id) ? get<ReviewResult>(`/api/review/${id}`) : demo<ReviewResult>(`review/${id}.json`)),
  reviewReportUrl: (id: string) => (server() ? u(`/api/review/${id}/report`) : `./demo/review/${id}.html`),
  deleteReview: (id: string) => (own(id) ? del(`/api/review/${id}`) : needEngine()),
  cancelJob: async (id: string) => (isBrowser() ? stopEngine() : del(`/api/jobs/${id}`)),
  separationState: (text: string, year: number | null) => (live() ? post<SeparationState[]>('/api/separation_state', { text, year }) : needEngine()),
  licensing: (s: Scenario) => (live() ? post<Licensing>('/api/licensing', s) : demoFor<Licensing>('licensing.json', s)),
  firstDays: (s: Scenario, options: FirstDaysOptions) =>
    live() ? post<FirstDaysResult>('/api/firstdays', { scenario: s, options }) : demoFor<FirstDaysResult>('firstdays.json', s),
  network: (s: Scenario, options: NetworkOptions) => (live() ? post<NetworkResult>('/api/network', { scenario: s, options }) : demoFor<NetworkResult>('network.json', s)),
  constellation: (s: Scenario, options: ConstellationOptions) => (live() ? post<ConstellationResult>('/api/constellation', { scenario: s, options }) : demoFor<ConstellationResult>('constellation.json', s)),
  celestrak: (norad: number) =>
    isBrowser() ? celestrakDirect(norad) : live() ? get<{ name: string; line1: string; line2: string; source: string; retrieved_utc: string }>(`/api/celestrak/${norad}`) : needEngine(),
  validation: () => (server() ? get<ValidationReport>('/api/validation') : demo<ValidationReport>('validation.json')),
  exportUrl: (id: string, fmt: string) => (server() ? u(`/api/runs/${id}/export/${fmt}`) : `./demo/runs/${id}/export.${fmt}`),
  canDelete: own,
  /** Results made in this page have no address to link to: fetch the file, then save it. */
  isInPage: (id: string) => isBrowser() && own(id),
  exportFile: (id: string, fmt: string) => fileOf(`/api/runs/${id}/export/${fmt}`),
  reviewReportFile: (id: string) => fileOf(`/api/review/${id}/report`),
}

async function celestrakDirect(norad: number) {
  const source = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${Math.trunc(norad) || 0}&FORMAT=TLE`
  const lines = (await (await fetch(source)).text()).split('\n').map((l) => l.trimEnd()).filter(Boolean)
  if (lines.length < 3 || !lines[1].startsWith('1 ')) throw new ApiError(404, 'No TLE found for that catalogue number')
  return { name: lines[0], line1: lines[1], line2: lines[2], source, retrieved_utc: new Date().toISOString().slice(0, 19) + 'Z' }
}

/** Poll a job until it finishes. Calls onProgress on every poll. */
export async function waitForJob(jobId: string, onProgress?: (j: Job) => void, intervalMs = 400): Promise<Job> {
  for (;;) {
    const j = await api.job(jobId)
    onProgress?.(j)
    if (j.status === 'done') return j
    if (j.status === 'cancelled') throw new ApiError(499, 'Stopped. Nothing was saved.')
    if (j.status === 'error') throw new ApiError(500, j.error || 'Simulation failed')
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}
