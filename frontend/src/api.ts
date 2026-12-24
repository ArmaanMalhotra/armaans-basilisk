// Talks to the engine on this computer when there is one. Without one, only the saved demo results can be shown.
import { load } from 'js-yaml'
import { dump } from 'js-yaml'
import { upgradeScenario } from './model/scenario'
import type { Job, Scenario } from './types'
import settings from './model/settings.json' with { type: 'json' }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
let BASE: string | null = null
export const engineReady = () => BASE !== null
const KEY = 'ab.engineUrl'

/** An engine that is still starting, or busy, may take a few seconds to answer. A server that is not an engine says so at once. */
async function probe(base: string): Promise<boolean> {
  for (const wait of [4000, 8000, 16000]) {
    let r: Response
    const began = Date.now()
    try { r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(wait) }) } catch { if (Date.now() - began >= wait * 0.9) continue; return false }  // Safari names a timeout differently, so go by the time
    return r.ok && r.json().then((x) => x.status === 'ok', () => false)
  }
  return false
}
/** Look for an engine: the server this page came from, then ?engine=…, then one used before.
 *  Nothing else is tried, so visitors to the public site never see a "look for devices" question. */
export async function findEngine(): Promise<boolean> {
  const q = new URLSearchParams(location.search)
  if (q.has('demo')) return false
  const asked = q.get('engine') ?? localStorage.getItem(KEY)
  for (const b of [...(location.hostname.endsWith('github.io') ? [] : ['']), ...(asked ? [asked.replace(/\/+$/, '')] : [])])
    if (await probe(b)) { BASE = b; if (b) localStorage.setItem(KEY, b); return true }
  return false
}

/** "Mass: Input should be greater than 0" from where the engine found the problem. */
function placed(x: { msg: string; loc?: (string | number)[] }): string {
  const at = (x.loc ?? []).filter((k) => typeof k === 'string' && k !== 'body').join('.'), e = settings.find((s) => s.path.replace(/<(\w+)>/, '.$1').replace(/\[\]/g, '') === at)
  return (e ? `${e.label}: ` : '') + x.msg.replace(/^Value error, /, '').replace(/^Input should be/, 'should be')
}
async function read<T>(r: Response): Promise<T> {
  if (r.ok) return (r.headers.get('content-type')?.includes('json') ? r.json() : r.text()) as Promise<T>
  const d = await r.json().catch(() => null)
  throw new ApiError(r.status, Array.isArray(d?.detail) ? d.detail.map(placed).join('. ') : typeof d?.detail === 'string' ? d.detail : `The engine answered with error ${r.status}`)
}
const ask = async (p: string, o?: RequestInit) => {
  if (BASE === null) throw new ApiError(0, 'This needs the engine on your computer.')
  return fetch(BASE + p, o).catch(() => { throw new ApiError(0, 'The engine did not answer. Is it still running?') })
}
export const get = async <T>(p: string) => read<T>(await ask(p))
export const post = async <T>(p: string, body: unknown) => read<T>(await ask(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
export const engineUrl = (p: string) => BASE + p

export async function waitFor(job: string, onProgress: (j: Job) => void): Promise<string> {
  for (;;) {
    const j = await get<Job>(`/api/jobs/${job}`)
    onProgress(j)
    if (j.status === 'done') return j.result_id!
    if (j.status !== 'running') throw new ApiError(500, j.error ?? 'The simulation stopped')
    await new Promise((r) => setTimeout(r, 300))
  }
}

// ------------------------------------------------------------------ designs: opened from files, saved in the browser or with the engine
export async function openFile(text: string): Promise<{ design: Scenario; notes: string[] }> {
  let data: any
  try { data = load(text) } catch { throw new Error('This file could not be read. It should be a saved design, as YAML or JSON.') }
  const satsheet = data?.marginPolicy && data?.components || String(data?.format ?? '').startsWith('satsheet')
  if (BASE !== null) {
    const r = await read<{ scenario: Scenario; notes: { text: string }[] }>(await fetch(`${BASE}/api/import`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text }))
    return { design: upgradeScenario(r.scenario), notes: r.notes.map((n) => n.text) }
  }
  if (satsheet) throw new Error('Opening a Satsheet project needs the engine on your computer.')
  if (!data?.spacecraft || !data?.orbit) throw new Error('This file is not a satellite design.')
  return { design: upgradeScenario(data), notes: [] }
}
export const designFile = (s: Scenario) => dump(s, { noRefs: true, lineWidth: 120 })
export const fileName = (s: Scenario, ext: string) => `${s.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'satellite'}.${ext}`

export interface Saved { id: string; name: string }
const STORE = 'ab.scenarios'
type Local = Saved & { description: string; modified: string; scenario: Scenario }
const local = (): Local[] => { try { return JSON.parse(localStorage.getItem(STORE) ?? '[]') } catch { return [] } }
export const savedDesigns = async (): Promise<Saved[]> => (BASE !== null ? get<Saved[]>('/api/scenarios') : local().map(({ id, name }) => ({ id, name })))
export async function openSaved(id: string): Promise<Scenario> {
  const s = BASE !== null ? await get<Scenario>(`/api/scenarios/${encodeURIComponent(id)}`) : local().find((x) => x.id === id)?.scenario
  if (!s) throw new Error('That design is no longer saved here.')
  return upgradeScenario(s)
}
export async function saveDesign(s: Scenario): Promise<void> {
  if (BASE !== null) { await post('/api/scenarios', s); return }
  const id = fileName(s, 'x').slice(0, -2)
  localStorage.setItem(STORE, JSON.stringify([{ id, name: s.name, description: s.description, modified: new Date().toISOString(), scenario: s }, ...local().filter((x) => x.id !== id)]))
}
export async function deleteDesign(id: string): Promise<void> {
  if (BASE !== null) { await read(await fetch(`${BASE}/api/scenarios/${encodeURIComponent(id)}`, { method: 'DELETE' })); return }
  localStorage.setItem(STORE, JSON.stringify(local().filter((x) => x.id !== id)))
}
export function download(name: string, data: string | Blob, type = 'text/plain') {
  const a = document.createElement('a'), url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
