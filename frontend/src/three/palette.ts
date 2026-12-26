/** If the graphics card drops the picture, browsers show a white box. Hide it until the picture is back. */
export function hideWhenLost(c: HTMLCanvasElement) {
  c.addEventListener('webglcontextlost', () => { c.style.visibility = 'hidden' })
  c.addEventListener('webglcontextrestored', () => { c.style.visibility = '' })
}
// One place for colour. The same values are in styles.css.
export const COLOR = {
  bg: '#06080b', ink: '#e9edf3', dim: '#8d97a6', line: '#232a35',
  accent: '#7f9bff', power: '#ffd34d', data: '#38d6e6', good: '#58d68d', tight: '#ff9f45', bad: '#ff5f62',
  coast: '#8496b3', earth: '#0a0e14',
} as const
