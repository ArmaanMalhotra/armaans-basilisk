import { useEffect, useRef, useState } from 'react'
import type { Scenario } from './types'
import { DEMOS } from './model/demos'
import { deleteDesign, openSaved, savedDesigns, type Saved } from './api'
import { Menu } from './ui/controls'

let pictures: string[] | null = null
function Sheet({ close, onDemo, onDesign, onFile }: { close: () => void; onDemo: (id: string) => void; onDesign: (d: Scenario) => void; onFile: (f: File) => void }) {
  const [pics, setPics] = useState(pictures), [mine, setMine] = useState<Saved[] | null>(null), file = useRef<HTMLInputElement>(null)
  useEffect(() => { savedDesigns().then(setMine, () => setMine([])) }, [])
  useEffect(() => { if (!pics) import('./three/buildScene').then((m) => { pictures = m.portraits(DEMOS.map((d) => d.design)); setPics(pictures) }).catch(() => {}) }, [])
  return (
    <>
      <h2>Demos</h2>
      <ul className="cards">{DEMOS.map((d, i) => <li key={d.id}><button type="button" onClick={() => { close(); onDemo(d.id) }}>
        <span className="pic">{pics?.[i] && <img src={pics[i]} alt="" />}</span><b>{d.design.name}</b><span>{d.design.description.replace(' Illustrative numbers.', '')}</span></button></li>)}</ul>
      <p className="hint">All five use illustrative numbers.</p>
      <h2>My saved designs</h2>
      {mine?.length ? <ul className="items">{mine.map((s) => <li key={s.id}><button type="button" onClick={async () => { close(); onDesign(await openSaved(s.id)) }}>{s.name}</button>
        <button type="button" className="close" aria-label={`Delete ${s.name}`} onClick={async () => { if (!confirm(`Delete ${s.name}? This cannot be undone.`)) return; await deleteDesign(s.id); setMine(await savedDesigns()) }}>×</button></li>)}</ul> : <p className="hint">{mine ? 'None yet. Save one from the ⋯ menu.' : 'Looking…'}</p>}
      <input ref={file} type="file" hidden accept=".yaml,.yml,.json,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) { close(); onFile(f) } }} />
      <button type="button" className="second" onClick={() => file.current?.click()}>Open a file</button>
      <p className="hint">YAML, JSON or a Satsheet project.</p>
    </>
  )
}
export function OpenMenu(p: { onDemo: (id: string) => void; onDesign: (d: Scenario) => void; onFile: (f: File) => void }) {
  return <Menu label="Open" title="Open a design" wide>{(close) => <Sheet close={close} {...p} />}</Menu>
}
