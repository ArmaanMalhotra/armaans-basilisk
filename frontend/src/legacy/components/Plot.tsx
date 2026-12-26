import { useEffect, useRef } from 'react'
import Plotly from 'plotly.js-dist-min'

export const COLORS = ['#4cc9f0', '#f9c74f', '#90be6d', '#f8961e', '#f94144', '#b388ff', '#43aa8b', '#ff70a6', '#577590', '#e9ff70']

export const darkLayout = (extra: Partial<Plotly.Layout> = {}): Partial<Plotly.Layout> => ({
  paper_bgcolor: 'rgba(0,0,0,0)',
  plot_bgcolor: 'rgba(0,0,0,0)',
  font: { color: '#cfd8e3', family: 'Inter, system-ui, sans-serif', size: 12 },
  margin: { l: 56, r: 16, t: 34, b: 44 },
  colorway: COLORS,
  xaxis: { gridcolor: '#26303d', zerolinecolor: '#2f3a49', linecolor: '#2f3a49' },
  yaxis: { gridcolor: '#26303d', zerolinecolor: '#2f3a49', linecolor: '#2f3a49' },
  legend: { orientation: 'h', y: -0.22, font: { size: 11 } },
  hovermode: 'x unified',
  ...extra,
})

interface Props {
  data: Partial<Plotly.Data>[]
  layout?: Partial<Plotly.Layout>
  height?: number
  onClick?: (ev: Plotly.PlotMouseEvent) => void
}

/** Minimal React wrapper around Plotly.react. */
export default function Plot({ data, layout, height = 320, onClick }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const clickRef = useRef(onClick)
  const bound = useRef(false)
  clickRef.current = onClick

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const base = darkLayout()
    const merged = {
      height, ...base, ...layout,
      xaxis: { ...(base.xaxis as object), ...((layout?.xaxis as object) || {}) },
      yaxis: { ...(base.yaxis as object), ...((layout?.yaxis as object) || {}) },
    }
    Promise.resolve(Plotly.react(el, data as Plotly.Data[], merged as Plotly.Layout, {
      responsive: true,
      displaylogo: false,
      modeBarButtonsToRemove: ['lasso2d', 'select2d'],
      toImageButtonOptions: { format: 'png', scale: 2 },
    })).then(() => {
      if (!bound.current) {
        bound.current = true
        ;(el as any).on('plotly_click', (ev: Plotly.PlotMouseEvent) => clickRef.current?.(ev))
      }
    })
  }, [data, layout, height])

  useEffect(() => {
    const el = ref.current
    return () => { if (el) Plotly.purge(el) }
  }, [])

  return <div ref={ref} className="plot" style={{ minHeight: height }} />
}
