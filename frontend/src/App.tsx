import { useCallback, useEffect, useState } from 'react'
import type { Scenario } from './types'
import { DEMOS, demoDesign, matchingDemo } from './model/demos'
import { upgradeScenario } from './model/scenario'
import { findEngine } from './api'
import { BuildPage } from './build/BuildPage'

const KEY = 'ab.design'
type Current = { design: Scenario; from: string | null }
function first(): Current {
  try { const x = JSON.parse(localStorage.getItem(KEY)!); if (x?.design) return { design: upgradeScenario(x.design), from: x.from ?? null } } catch { /* start with the first demo */ }
  return { design: demoDesign(DEMOS[0].id)!, from: DEMOS[0].id }
}
export default function App() {
  const [cur, setCur] = useState(first), [engine, setEngine] = useState(false)
  useEffect(() => { findEngine().then(setEngine) }, [])
  useEffect(() => { const t = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(cur)), 300); return () => clearTimeout(t) }, [cur])
  const [route, setRoute] = useState(location.hash)
  useEffect(() => { const f = () => setRoute(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => { const id = route.match(/^#\/build\/(.+)/)?.[1], d = id && demoDesign(id); if (id && d) { setCur({ design: d, from: id }); location.replace('#/build') } }, [route])
  const change = useCallback((design: Scenario) => setCur((c) => ({ ...c, design })), [])
  return (
    <>
      <header className="top">
        <span className="brand">Armaan’s Basilisk</span>
        <nav><a href="#/build" aria-current="page">Build</a><a href="#/view">View</a></nav>
        {engine && <span className="engine"><i />Engine ready</span>}
      </header>
      <BuildPage design={cur.design} onChange={change} onView={() => {}} busy={null} changed={!!cur.from && !matchingDemo(cur.design)} onReset={() => setCur({ design: demoDesign(cur.from!)!, from: cur.from })} />
    </>
  )
}
