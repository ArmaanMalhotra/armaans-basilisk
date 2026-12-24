import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, connectEngine, detectBackend, getMode, savedEngineUrl, waitForJob } from './api'
import type { Job, Scenario } from './types'
import { decodeShare, upgradeScenario } from './util'
import { ErrorBox, Progress } from './ui'
import Editor from './pages/Editor'
import Results from './pages/Results'
import MonteCarloPage from './pages/MonteCarlo'
import SweepPage from './pages/Sweep'
import Compare from './pages/Compare'
import Constellation from './pages/Constellation'
import Network from './pages/Network'
import Review from './pages/Review'
import Licensing from './pages/Licensing'
import FirstDays from './pages/FirstDays'
import Library from './pages/Library'
import Validation from './pages/Validation'
import About from './pages/About'

export type Route = { page: string; id?: string; query: URLSearchParams }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '')
  const [path, qs] = h.split('?')
  const [page, id] = path.split('/')
  return { page: page || 'home', id: id ? decodeURIComponent(id) : undefined, query: new URLSearchParams(qs || '') }
}

export const go = (hash: string) => { location.hash = hash }

const CURRENT_KEY = 'ab.current'

export type JobKind = 'run' | 'montecarlo' | 'sweep' | 'review'

export interface AppCtx {
  scenario: Scenario | null
  setScenario: (s: Scenario) => void
  runJob: (kind: JobKind, s: Scenario, options?: unknown) => Promise<void>
  busy: boolean
  mode: 'live' | 'demo'
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash())
  const [mode, setMode] = useState<'live' | 'demo' | 'detecting'>('detecting')
  const [version, setVersion] = useState<any>(null)
  const [scenario, setScenarioState] = useState<Scenario | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [jobErr, setJobErr] = useState<string | null>(null)
  const [engineUrl, setEngineUrl] = useState(savedEngineUrl())
  const [showConnect, setShowConnect] = useState(false)
  const [connectMsg, setConnectMsg] = useState('')

  useEffect(() => {
    const on = () => setRoute(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const setScenario = useCallback((s: Scenario) => {
    setScenarioState(s)
    try { localStorage.setItem(CURRENT_KEY, JSON.stringify(s)) } catch { /* quota */ }
  }, [])

  // boot: find engine, load the working scenario (share link > last session > default example)
  useEffect(() => {
    (async () => {
      const m = await detectBackend()
      setMode(m)
      api.health().then(setVersion).catch(() => {})
      const r = parseHash()
      const shared = r.query.get('s')
      if (shared) {
        try { setScenario(upgradeScenario(await decodeShare(shared))); return } catch { /* fall through */ }
      }
      const saved = localStorage.getItem(CURRENT_KEY)
      if (saved) {
        try {
          const s = JSON.parse(saved)
          if (s && s.spacecraft && s.orbit) { setScenario(upgradeScenario(s)); return }
        } catch { /* ignore */ }
      }
      try {
        const ex = await api.examples()
        setScenario(await api.example(ex[0].id))
      } catch {
        setScenario(await api.defaults())
      }
    })()
  }, [setScenario])

  const runJob = useCallback(async (kind: JobKind, s: Scenario, options?: unknown) => {
    setJobErr(null)
    try {
      const { job_id } = await (kind === 'review' ? api.startReview(s, options) : kind === 'run' ? api.startRun(s) : kind === 'montecarlo' ? api.startMc(s) : api.startSweep(s))
      const done = await waitForJob(job_id, setJob)
      setJob(null)
      if (done.result_id) go(`/${{ run: 'run', montecarlo: 'mc', sweep: 'sweep', review: 'review' }[kind]}/${done.result_id}`)
    } catch (e) {
      setJob(null)
      setJobErr(e instanceof ApiError ? e.message : String(e))
    }
  }, [])

  const doConnect = async () => {
    setConnectMsg('Connecting…')
    if (await connectEngine(engineUrl)) {
      setMode('live')
      api.health().then(setVersion).catch(() => {})
      setConnectMsg('')
      setShowConnect(false)
    } else {
      setConnectMsg(`No engine answered at ${engineUrl}. Start it with "armaans-basilisk serve" and try again.`)
    }
  }

  if (mode === 'detecting' || !scenario) {
    return <div className="boot"><div className="logo big">🛰️</div><p>Starting Armaan's Basilisk…</p></div>
  }

  const ctx: AppCtx = { scenario, setScenario, runJob, mode: getMode(), busy: !!job }
  const nav = [
    ['build', 'Build'], ['review', 'Review'], ['network', 'Stations'], ['constellation', 'Constellation'], ['licensing', 'Licensing'], ['firstdays', 'First days'], ['library', 'Library'], ['compare', 'Compare'], ['validation', 'Validation'], ['about', 'About'],
  ]
  const page = route.page === 'home' ? 'build' : route.page

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/build"><span className="logo">🛰️</span> Armaan's Basilisk</a>
        <nav>
          {nav.map(([k, label]) => (
            <a key={k} href={`#/${k}`} className={page === k ? 'active' : ''}>{label}</a>
          ))}
        </nav>
        <span className="spacer" />
        <div className={`engine ${mode}`}>
          {mode === 'live' ? (
            <span title={version ? `Basilisk ${version.basilisk_version} · app ${version.version}` : ''}>
              ● Engine connected
            </span>
          ) : (
            <>
              <span title="No simulation engine reachable: showing precomputed example results">● Online demo (read-only)</span>
              <button className="small" onClick={() => setShowConnect(!showConnect)}>Connect engine</button>
            </>
          )}
        </div>
      </header>

      {mode === 'demo' && page === 'build' && (
        <aside className="mission-tour" aria-label="Sample mission">
          <div><strong>What if a solar panel fails?</strong>
            <div className="small">Explore 48 simulated hours on a 6U satellite. The panel goes offline at hour 12.</div>
          </div>
          <a href="#/run/06_eo_6u_imaging_downlink">View mission →</a>
          <a href="#/mc/mc_06_eo_6u_imaging_downlink">Compare 100 runs</a>
        </aside>
      )}

      {showConnect && mode === 'demo' && (
        <div className="connect card">
          <h3>Run your own simulations</h3>
          <p>
            This page is the online demo. To simulate your own spacecraft, run the open-source engine on your computer
            (Python 3.10+; it installs NASA/CU Boulder's Basilisk):
          </p>
          <pre className="code">{`git clone https://github.com/ArmaanMalhotra/armaans-basilisk && cd armaans-basilisk
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\\Scripts\\activate
pip install -e .
armaans-basilisk serve --no-browser                    # engine on http://127.0.0.1:8765`}</pre>
          <p className="muted small">
            Then click Connect below (no Node.js needed). This page reconnects automatically next time the engine is running.
            Your scenarios and results stay on your computer, under ~/ArmaansBasilisk.
          </p>
          <div className="row">
            <input type="text" value={engineUrl} onChange={(e) => setEngineUrl(e.target.value)} style={{ width: 260 }} />
            <button className="primary" onClick={doConnect}>Connect</button>
            <span className="muted small">{connectMsg}</span>
          </div>
        </div>
      )}

      {job && (
        <div className="job-banner">
          <span>{job.kind === 'run' ? 'Running Basilisk…' : job.kind === 'montecarlo' ? 'Monte Carlo' : job.kind === 'review' ? 'Design review' : 'Parameter sweep'}{' '}
            {job.total > 1 ? `${job.done}/${job.total} runs` : ''} · {job.elapsed_s.toFixed(1)} s</span>
          {job.kind !== 'run' && <button className="small" onClick={() => api.cancelJob(job.id).catch(() => {})}>Cancel</button>}
          <Progress value={job.total > 1 ? job.progress : Math.min(0.95, job.elapsed_s / 4)} />
        </div>
      )}
      <ErrorBox error={jobErr} onClose={() => setJobErr(null)} />

      <main>
        {page === 'build' && <Editor ctx={ctx} busy={!!job} />}
        {page === 'run' && route.id && <Results id={route.id} ctx={ctx} />}
        {page === 'mc' && route.id && <MonteCarloPage id={route.id} ctx={ctx} />}
        {page === 'sweep' && route.id && <SweepPage id={route.id} ctx={ctx} />}
        {page === 'compare' && <Compare ids={route.id ? route.id.split(',') : []} />}
        {page === 'review' && <Review id={route.id} ctx={ctx} />}
        {page === 'network' && <Network ctx={ctx} />}
        {page === 'constellation' && <Constellation ctx={ctx} />}
        {page === 'licensing' && <Licensing ctx={ctx} />}
        {page === 'firstdays' && <FirstDays ctx={ctx} />}
        {page === 'library' && <Library ctx={ctx} />}
        {page === 'validation' && <Validation />}
        {page === 'about' && <About />}
      </main>
      <footer className="footer muted small">
        Armaan's Basilisk · open source (Apache-2.0) · physics by{' '}
        <a href="https://hanspeterschaub.info/basilisk/" target="_blank" rel="noreferrer">Basilisk</a> (AVS Lab, CU Boulder & LASP, ISC licence) ·
        3D by <a href="https://cesium.com/platform/cesiumjs/" target="_blank" rel="noreferrer">CesiumJS</a> · not a flight-qualified tool
      </footer>
    </div>
  )
}
