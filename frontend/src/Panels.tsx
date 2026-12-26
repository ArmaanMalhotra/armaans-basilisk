import { useEffect, useState } from 'react'
import { Dialog } from './ui/controls'
import { engineReady, get } from './api'

const REPO = 'https://github.com/ArmaanMalhotra/armaans-basilisk'
const steps = (win: boolean) => [`${win ? 'py' : 'python3'} -m venv basilisk`, win ? 'basilisk\\Scripts\\activate' : 'source basilisk/bin/activate', `pip install ${REPO}/archive/refs/heads/main.zip`, 'armaans-basilisk serve'].join('\n')

/** `why`: what this design has that the browser cannot fly, if anything. */
export function Install({ why, original, onFile, onDemo, onClose }: { why: string | null; original: string | null; onFile: () => void; onDemo: () => void; onClose: () => void }) {
  const [win, setWin] = useState(/win/i.test(navigator.platform)), [copied, setCopied] = useState(false), text = steps(win), phone = matchMedia('(pointer: coarse) and (max-width: 860px)').matches
  return (
    <Dialog title={why ? 'This design needs the engine' : 'Install the engine'} onClose={onClose}>
      <p>{why ? `This page cannot fly ${why}. The free engine on your computer can. Your design is kept here.` : 'Your designs fly in this page already. The free engine on your computer uses Basilisk itself, and adds reaction wheels and a full gravity map.'}</p>
      {phone ? <p>Open this page on a computer to install it.</p> : <>
        <div className="os" role="radiogroup" aria-label="Your computer">{[false, true].map((w) => <button key={String(w)} type="button" role="radio" aria-checked={win === w} onClick={() => { setWin(w); setCopied(false) }}>{w ? 'Windows' : 'Mac or Linux'}</button>)}</div>
        <pre tabIndex={0}>{text}</pre>
      </>}
      <div className="row">{!phone && <button type="button" className="main" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy the commands'}</button>}
        <button type="button" className="second" onClick={onFile}>Download the design file</button></div>
      {!phone && <p className="hint">Paste them into {win ? 'Command Prompt' : 'Terminal'}. You need Python 3.10 to 3.13. This page then opens with the engine connected. Safari cannot connect, but Chrome, Edge and Firefox can.</p>}
      {why && original && <button type="button" className="link" onClick={onDemo}>Watch the original {original} fly</button>}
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
      <p>{engineReady() ? 'The numbers in View come from Basilisk' : 'The examples were flown with Basilisk'}, a simulator from the University of Colorado Boulder.</p>
      {!engineReady() && <p>Your own designs fly in your browser, on a copy of Basilisk’s models. On the five examples the two agree within 1%.</p>}
      {!!v?.checks?.length && <p>{ok} of {v.checks.length} checks against published results and other software pass. <a href={`${REPO}/blob/main/validation/REPORT.md`} target="_blank" rel="noreferrer">Read the full report</a></p>}
      <p>The numbers in Build are quick estimates, within 10% on the examples.</p>
      <p>It is for early design. Heat, radiation, structure and interference are left out.</p>
    </Dialog>
  )
}
export function About({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="About" onClose={onClose}>
      <p>Test a satellite idea before you buy hardware. Free and open source.</p>
      <p>It is an independent project built on <a href="https://hanspeterschaub.info/basilisk/" target="_blank" rel="noreferrer">Basilisk</a>. Coastlines are from Natural Earth. Python in the browser is <a href="engine/LICENSES.txt" target="_blank" rel="noreferrer">Pyodide</a>.</p>
      <p><a href={REPO} target="_blank" rel="noreferrer">See the code on GitHub</a></p>
    </Dialog>
  )
}
