import { useEffect, useRef, useState } from 'react'
import type { Scenario } from '../types'
import type { PartGroup } from '../three/satellite'
import type { BuildScene } from '../three/buildScene'

const describe = (s: Scenario) => `Drawing of ${s.spacecraft.name}`
/** The live 3D satellite. Without 3D graphics it says so, and the form still works. */
export function SatelliteView({ design, focus, turnTo, onPick, onHover }: { design: Scenario; focus: string | null; turnTo: string | null; onPick: (g: PartGroup) => void; onHover: (g: PartGroup | null) => void }) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<BuildScene | null>(null), [state, setState] = useState<'loading' | 'on' | 'off'>('loading')
  const latest = useRef({ design, focus, onPick, onHover })
  latest.current = { design, focus, onPick, onHover }
  useEffect(() => {
    let gone = false
    import('../three/buildScene').then(({ BuildScene, canDraw3d }) => {
      if (gone || !host.current) return
      if (!canDraw3d()) return setState('off')
      try {
        const s = new BuildScene(host.current)
        s.onPick = (g) => latest.current.onPick(g); s.onHover = (g) => latest.current.onHover(g)
        s.set(latest.current.design); s.focus(latest.current.focus)
        scene.current = s
        if (import.meta.env.DEV || location.search.includes('test')) (window as any).__scene = s
        setState('on')
      } catch { setState('off') }
    })
    return () => { gone = true; scene.current?.dispose(); scene.current = null }
  }, [])
  useEffect(() => { scene.current?.set(design) }, [design])
  useEffect(() => { scene.current?.focus(focus) }, [focus])
  useEffect(() => { if (turnTo) scene.current?.focus(turnTo, true) }, [turnTo])
  return (
    <div className="scene" aria-label={describe(design)}>
      <div className="canvas" ref={host} />
      {state === 'off' && <p className="no3d">This browser cannot show 3D graphics, so there is no picture. Everything else works.</p>}
    </div>
  )
}
