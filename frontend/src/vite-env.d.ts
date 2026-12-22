/// <reference types="vite/client" />
declare module 'plotly.js-dist-min' {
  import Plotly from 'plotly.js'
  export = Plotly
}
declare const CESIUM_BASE_URL: string
interface Window { CESIUM_BASE_URL: string }
