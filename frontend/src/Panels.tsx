import { useEffect, useState } from 'react'
import { Dialog } from './ui/controls'
import { engineReady, get } from './api'

const REPO = 'https://github.com/ArmaanMalhotra/armaans-basilisk'
const steps = (win: boolean) => [`${win ? 'py' : 'python3'} -m venv basilisk`, win ? 'basilisk\\Scripts\\activate' : 'source basilisk/bin/activate', `pip install ${REPO}/archive/refs/heads/main.zip`, 'armaans-basilisk serve'].join('\n')

export function Install({ changed, original, onFile, onDemo, onClose }: { changed: boolean; original: string | null; onFile: () => void; onDemo: () => void; onClose: () => void }) {
  const [win, setWin] = useState(/win/i.test(navigator.platform)), [copied, setCopied] = useState(false), text = steps(win)
  return (
    <Dialog title={changed ? 'Fly your own design' : 'Install the engine'} onClose={onClose}>
      <p>To fly your own design, run the free engine on your computer. {changed && 'Your design is kept here.'}</p>
      <div className="os" role="radiogroup" aria-label="Your computer">{[false, true].map((w) => <button key={String(w)} type="button" role="radio" aria-checked={win === w} onClick={() => { setWin(w); setCopied(false) }}>{w ? 'Windows' : 'Mac or Linux'}</button>)}</div>
      <pre tabIndex={0}>{text}</pre>
      <div className="row"><button type="button" className="main" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy the commands'}</button>
        <button type="button" className="second" onClick={onFile}>Download the design file</button></div>
      <p className="hint">Paste them into {win ? 'Command Prompt' : 'Terminal'}. You need Python 3.10 to 3.13. The last one opens this page again with the engine connected. Your design stays on your computer. In Safari, use Chrome, Edge or Firefox instead.</p>
      {changed && original && <button type="button" className="link" onClick={onDemo}>Watch the original {original} fly</button>}
    </Dialog>
  )
}

interface Check { name: string; passed: boolean; description?: string }
export function Accuracy({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState<{ generated: string | null; checks: Check[] } | null>(null)
  useEffect(() => { (engineReady() ? get<any>('/api/validation') : fetch('demo/validation.json').then((r) => r.json())).then(setV).catch(() => {}) }, [])
  const ok = v?.checks?.filter((c) => c.passed).length
  return (
    <Dialog title="How accurate is this?" onClose={onClose}>
      <p>Orbits, shadow, pointing, power and contacts come from Basilisk, a simulator from the University of Colorado Boulder.</p>
      {!!v?.checks?.length && <p>{ok} of {v.checks.length} checks against published results, other software and hand calculations pass. <a href={`${REPO}/blob/main/validation/REPORT.md`} target="_blank" rel="noreferrer">Read the full report</a></p>}
      <p>The readouts on Build are quick estimates. For the demos they land within 10% of the full simulation.</p>
      <p>It is a tool for early design. It does not model heat, radiation damage, structure or interference, and real hardware will differ from its data sheet.</p>
    </Dialog>
  )
}
export function About({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="About" onClose={onClose}>
      <p>Armaan’s Basilisk helps small teams test a satellite idea before they buy hardware. It is free and open source.</p>
      <p>It is an independent project built on <a href="https://hanspeterschaub.info/basilisk/" target="_blank" rel="noreferrer">Basilisk</a>. Coastlines are from Natural Earth.</p>
      <p><a href={REPO} target="_blank" rel="noreferrer">See the code on GitHub</a></p>
    </Dialog>
  )
}
