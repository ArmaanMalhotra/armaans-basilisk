// A finished run and what was worked out from it, from the engine on this computer or saved with the website.
import type { RunMeta, Scenario } from '../types'
import type { Viz } from '../model/flight'
import { ApiError, engineReady, engineUrl, get, post } from '../api'

export type ProblemId = 'flat' | 'low' | 'draining' | 'loses_data' | 'backlog' | 'idle' | 'no_contact' | 'cannot_aim' | 'long_gap' | 'falls_early' | 'stays_long' | 'ok'
export interface Problem { id: ProblemId; [k: string]: any }
export interface Fix { none?: boolean; lever: 'area' | 'wings' | 'load' | 'battery' | 'speed' | 'station' | 'payload_rate' | 'storage' | 'altitude' | 'aim'; from: number | null; to: number | string; name: string | null; tried: number; summary: Record<string, any>; scenario: Scenario }
export interface Chance { runs: number; worked: number; errors: number; range95: [number, number]; about: 'data' | 'power' | 'battery' | 'other'; drivers: { parameter: string; rho: number }[]; dispersions: { parameter: string; distribution?: string; sigma?: number; low?: number; high?: number }[]; lowest: number[]; spare: number[] }
export interface Case { id: 'fix' | 'panel' | 'station'; what: string | null; start_h?: number; only?: boolean; run_id: string; problem: Problem; lifetime?: Life | null }
export interface Row { name: string; group: string; why: string; ok: boolean; lowest: number | null; margin_W: number | null; made: number | null; room: number | null; failed: string[] }
export interface Life { years: Record<'weak' | 'average' | 'strong', number>; capped: Record<'weak' | 'average' | 'strong', boolean>; mission_years: number; history: any; max_altitude_km: number | null; start_year: number }
export interface Study {
  problem: Problem; lifetime: Life | null; fix: Fix | null; cases: Case[]; chance: Chance | null; chance_fix: Chance | null
  stations: { name: string; lat_deg: number; lon_deg: number; gap_h: number; room: number | null; minutes_per_day: number; more_minutes_per_day: number }[] | null
  review: { rows: Row[]; cases: number; passed: number; fixed?: boolean; error?: string } | null; done: boolean
  progress?: { stage: string; done: number; total: number; error: string | null }
}
/** Flown by the copy of the engine that runs in the browser (VERSION in lite.py), not by Basilisk itself. */
export const inBrowser = (r: RunMeta) => r.provenance.basilisk_version === 'browser stand-in'
export interface Flown { run: RunMeta; viz: Viz }
export interface Source {
  key: string
  first(): Promise<Flown>
  study(on: (s: Study) => void, gone: () => boolean): Promise<void>
  other(c: Case): Promise<Flown>
  series(): Promise<Record<string, { t_h: number[]; y: number[] }>>
  /** Where a download is, or its text when it has to be made first. */
  export(fmt: string): string | (() => Promise<string>)
  /** Saved files on the website have fewer rows. */
  thin: boolean
}
const file = async <T>(p: string): Promise<T> => { const r = await fetch(p); if (!r.ok) throw new Error('This result could not be loaded. Check your connection.'); return r.json() }

export const saved = (demo: string): Source => {
  const at = `demo/${demo}/`
  return {
    key: demo,
    first: async () => { const [run, viz] = await Promise.all([file<RunMeta>(at + 'run.json'), file<Viz>(at + 'viz.json')]); return { run, viz } },
    study: async (on) => on(await file<Study>(at + 'study.json')),
    other: (c) => file<Flown>(`${at}${c.id}.json`),
    series: () => file(at + 'series.json'),
    export: (f) => `${at}export.${f}`,
    thin: true,
  }
}
const flight = async (rid: string): Promise<Flown> => { const [run, viz] = await Promise.all([get<RunMeta>(`/api/runs/${rid}`), get<Viz>(`/api/runs/${rid}/viz`)]); return { run, viz } }
export const flown = (rid: string): Source => ({
  key: rid,
  first: () => flight(rid).catch((e) => { throw e instanceof ApiError && e.status === 404 ? new Error('This flight is no longer kept here. Go back to Build to fly it again.') : e }),
  async study(on, gone) {
    await post(`/api/runs/${rid}/study`, {})
    let was = ''
    while (!gone()) {
      const s = await get<Study>(`/api/runs/${rid}/study`), now = JSON.stringify(s)
      if (now !== was && s.problem) on(s)
      was = now
      if (s.done || s.progress?.error) return
      await new Promise((r) => setTimeout(r, 700))
    }
  },
  other: (c) => flight(c.run_id),
  series: () => get(`/api/runs/${rid}/series?max_points=3000`),
  export: (f) => { const p = `/api/runs/${rid}/export/${f === 'e' ? 'stk' : f}`; return engineReady() ? engineUrl(p) : async () => { const x = await get<unknown>(p); return typeof x === 'string' ? x : JSON.stringify(x) } },
  thin: false,
})
