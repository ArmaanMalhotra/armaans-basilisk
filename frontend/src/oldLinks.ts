// Links from the earlier version of this site, and where they lead now.
const DEMO: Record<string, string> = { '01': '2_internet_satellite', '02': '1_earth_imager', '03': '2_internet_satellite', '04': '3_tumbling_after_launch', '05': '1_earth_imager', '06': '1_earth_imager', '07': '1_earth_imager', '08': '3_tumbling_after_launch' }
const VIEW = ['run', 'mc', 'sweep', 'compare', 'review'], BUILD = ['', 'home', 'library', 'validation', 'about', 'network', 'constellation', 'licensing', 'firstdays']

/** The new address for an old link, or null if it is not one. */
export function oldLink(hash: string, engine: boolean): string | null {
  const [page, id = ''] = hash.replace(/^#\/?/, '').split('?')[0].split('/')
  if (BUILD.includes(page)) return hash.replace(/^#\/?/, '') === '' && !hash ? null : '#/build'
  if (!VIEW.includes(page)) return page === 'build' || page === 'view' ? null : '#/build'
  const demo = DEMO[decodeURIComponent(id).replace(/^(mc|sweep|review)_/, '').slice(0, 2)]
  if (demo) return `#/view/demo/${demo}`
  return page === 'run' && id && engine ? `#/view/run/${id}` : id ? '#/view/demo/1_earth_imager' : '#/build'
}
/** A design carried inside an old share link: #/build?s=… */
export function sharedDesign(hash: string): Promise<unknown> | null {
  const s = new URLSearchParams(hash.split('?')[1] ?? '').get('s')
  if (!s) return null
  return (async () => {
    const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text())
  })()
}
