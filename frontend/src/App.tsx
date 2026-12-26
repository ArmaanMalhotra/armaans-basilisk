import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Scenario } from './types'
import { DEMOS, demoDesign, matchingDemo } from './model/demos'
import { clone, needsComputer, sameDesign, upgradeScenario } from './model/scenario'
import { problems } from './model/simple'
import { designFile, download, engineReady, fileName, findEngine, openFile, post, saveDesign, waitFor } from './api'
import { onEngine, startEngine } from './engine'
import { BuildPage, type Busy } from './build/BuildPage'
import { About, Accuracy, Install } from './Panels'
import { OpenMenu } from './OpenMenu'
import { Menu } from './ui/controls'
import { oldLink, sharedDesign } from './oldLinks'
import { ViewPage } from './view/ViewPage'
import { flown, saved, type Source } from './view/result'

const KEY = 'ab.design', RUN = 'ab.lastRun'
type Current = { design: Scenario; from: string | null }
function first(): Current {
  try { const x = JSON.parse(localStorage.getItem(KEY)!); if (x?.design) return { design: upgradeScenario(x.design), from: x.from ?? null } } catch { /* try the next */ }
  try { const x = JSON.parse(localStorage.getItem('ab.current')!); if (x?.spacecraft) return { design: upgradeScenario(x), from: null } } catch { /* start with the first demo */ }  // left by the earlier version of this site
  return { design: demoDesign(DEMOS[0].id)!, from: DEMOS[0].id }
}
const lastRun = (): { id: string; design: Scenario; here?: boolean } | null => { try { return JSON.parse(localStorage.getItem(RUN)!) } catch { return null } }
type Panel = 'install' | 'accuracy' | 'about' | null

export default function App() {
  const [cur, setCur] = useState(first), [engine, setEngine] = useState<boolean | null>(null), [panel, setPanel] = useState<Panel>(null)
  const [note, setNote] = useState<{ text: string; more?: string[]; undo?: Current } | null>(null), [busy, setBusy] = useState<Busy | null>(null)
  const [route, setRoute] = useState(location.hash), now = useRef(cur)
  now.current = cur
  const looking = useRef<Promise<boolean> | null>(null)
  useEffect(() => { looking.current ??= findEngine(); looking.current.then(setEngine) }, [])
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(cur)) } catch { /* storage is full or off */ } }, 300); return () => clearTimeout(t) }, [cur])
  useEffect(() => { const f = () => setRoute(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => { if (note && !note.undo && !note.more?.length) { const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t) } }, [note])

  /** Put another design on the table. One that would be lost can be brought back. */
  const load = useCallback((design: Scenario, from: string | null, more: string[] = []) => {
    const old = now.current, lost = !matchingDemo(old.design) && !sameDesign(old.design, design)
    setCur({ design, from })
    setNote(lost || more.length ? { text: `Opened ${design.name}.`, more, undo: lost ? old : undefined } : null)
  }, [])
  // ---- links: #/build/<demo>, #/view/demo/<demo>, #/view/run/<run>, and every link from the earlier version
  useEffect(() => {
    const shared = sharedDesign(route)
    if (shared) { shared.then((d) => { load(upgradeScenario(d), null); location.replace('#/build') }, () => { setNote({ text: 'That link could not be read.' }); location.replace('#/build') }); return }
    const old = oldLink(route, engineReady())
    if (old) { location.replace(old); return }
    const [, page, id] = route.match(/^#\/(build|view\/demo)\/([\w-]+)/) ?? [], d = id && demoDesign(id)
    if (d && !sameDesign(d, now.current.design)) load(d, id)
    if (page === 'build') location.replace('#/build')
  }, [route, engine])
  const showing = useMemo<Source | null>(() => { const m = route.match(/^#\/view\/(run|demo)\/([\w-]+)/); return !m ? null : m[1] === 'run' ? flown(m[2]) : saved(m[2]) }, [route])

  const flyDemo = (id: string) => { setPanel(null); if (engine) { const d = demoDesign(id)!; load(d, id); view(d) } else location.hash = `#/view/demo/${id}` }
  const view = async (design = now.current.design) => {
    if (busy !== null) return
    const d = clone(design)
    let ready = engine ?? await looking.current
    if (!ready && (ready = await findEngine())) setEngine(true)  // it may have been started since the page opened
    if (!ready) {  // on the website: a demo has saved results, and anything else flies in this browser
      const m = matchingDemo(d)
      if (m) { setPanel(null); location.hash = `#/view/demo/${m.id}`; return }
      if (needsComputer(d)) { setPanel('install'); return }
    }
    const was = lastRun()
    if (was && !!was.here === !ready && sameDesign(was.design, d) && was.design.name === d.name) { location.hash = `#/view/run/${was.id}`; return }
    if (problems(d).length) { location.hash = '#/build'; return }
    location.hash = '#/build'; setBusy({ getting: false, share: 0 }); setNote((n) => (n?.undo ? n : null))
    const stop = ready ? () => {} : onEngine((e) => setBusy({ getting: e.phase !== 'ready', share: e.phase === 'ready' ? e.flying : e.loading }))
    try {
      const id = await waitFor((await post<{ job_id: string }>('/api/runs', d)).job_id, (j) => { if (ready) setBusy({ getting: false, share: j.progress }) })
      try { localStorage.setItem(RUN, JSON.stringify({ id, design: d, here: !ready })) } catch { /* it will simply be flown again */ }
      location.hash = `#/view/run/${id}`
    } catch (e: any) { localStorage.removeItem(RUN); setNote({ text: `It could not be flown. ${e.message}` }) }
    stop(); setBusy(null)
  }
  useEffect(() => { if (route === '#/view') { location.replace('#/build'); view() } }, [route, engine])

  const change = useCallback((design: Scenario) => setCur((c) => ({ ...c, design })), [])
  // someone who changes a design will want to fly it, so fetch the simulator meanwhile
  const own = engine === false && !matchingDemo(cur.design) && !(navigator as any).connection?.saveData
  useEffect(() => { if (own) { const t = setTimeout(startEngine, 1500); return () => clearTimeout(t) } }, [own])
  const pickFile = async (f: File) => { setNote({ text: 'Opening the file…' }); try { const { design, notes } = await openFile(await f.text()); load(design, null, notes); location.hash = '#/build' } catch (e: any) { setNote({ text: e.message }) } }
  const save = async () => { try { await saveDesign(cur.design); setNote({ text: engine ? 'Saved. It is under Open.' : 'Saved in this browser, under Open.' }) } catch { setNote({ text: 'It could not be saved. Download the design file instead.' }) } }
  const getFile = () => download(fileName(cur.design, 'yaml'), designFile(cur.design), 'text/yaml')
  const elsewhere = route.startsWith('#/view/run') && (engine === null || !engine && lastRun()?.here === false && route.endsWith(lastRun()!.id))  // kept by an engine that is not answering
  return (
    <>
      <header className="top">
        <a className="brand" href="#/build">Armaan’s Basilisk</a>
        <nav><a href="#/build" aria-current={showing ? undefined : 'page'}>Build</a><a href="#/view" aria-current={showing ? 'page' : undefined} onClick={(e) => { e.preventDefault(); if (!showing) view() }}>View</a></nav>
        {engine && <span className="engine"><i />Engine ready</span>}
        <OpenMenu onDemo={(id) => { if (showing) flyDemo(id); else load(demoDesign(id)!, id) }} onDesign={(d) => { load(d, null); location.hash = '#/build' }} onFile={pickFile} />
        <Menu label={<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden><circle cx="4" cy="10" r="1.700" /><circle cx="10" cy="10" r="1.700" /><circle cx="16" cy="10" r="1.700" /></svg>} title="More">
          {(close) => <ul className="items">{([['Save', save], ['Download the design file', getFile], ['Install the engine', () => setPanel('install')], ['How accurate is this?', () => setPanel('accuracy')], ['About', () => setPanel('about')]] as const).map(([t, f]) => <li key={t}><button type="button" onClick={() => { close(); f() }}>{t}</button></li>)}</ul>}
        </Menu>
      </header>
      {note && <div className="notice" role="status"><span>{note.text}</span>{!!note.more?.length && <details><summary>{note.more.length === 1 ? '1 thing changed' : `${note.more.length} things changed`}</summary><ul>{note.more.map((x) => <li key={x}>{x}</li>)}</ul></details>}
        {note.undo && <button type="button" className="link" onClick={() => { setCur(note.undo!); setNote(null); location.hash = '#/build' }}>Go back to {note.undo.design.name}</button>}
        <button type="button" className="close" aria-label="Dismiss" onClick={() => setNote(null)}>×</button></div>}
      {showing && elsewhere ? <main className="blank" aria-busy={engine === null}><p>{engine === null ? 'Opening the flight…' : 'This flight is saved with the engine on your computer. Start the engine, then reload this page.'}</p>{engine === false && <a className="second" href="#/build">Back to Build</a>}</main>
        : showing ? <ViewPage source={showing} onBack={() => { location.hash = '#/build' }} onDesign={(d) => { if (!sameDesign(d, now.current.design)) load(d, matchingDemo(d)?.id ?? null) }} />
        : <BuildPage design={cur.design} onChange={change} onView={() => view()} busy={busy} changed={!!cur.from && !matchingDemo(cur.design)} original={cur.from ? demoDesign(cur.from)?.name ?? null : null} demo={!!matchingDemo(cur.design)} onReset={() => setCur({ design: demoDesign(cur.from!)!, from: cur.from })} />}
      {panel === 'install' && <Install why={needsComputer(cur.design)} original={cur.from ? demoDesign(cur.from)?.name ?? null : null} onFile={getFile} onDemo={() => flyDemo(cur.from!)} onClose={() => setPanel(null)} />}
      {panel === 'accuracy' && <Accuracy onClose={() => setPanel(null)} />}
      {panel === 'about' && <About onClose={() => setPanel(null)} />}
    </>
  )
}
