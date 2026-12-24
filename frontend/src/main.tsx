import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

/** A fault in the page should never leave a blank screen. The design is kept in the browser. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() { return this.state.broken ? <main className="blank"><p>Something went wrong on this page. Your design is safe.</p><a className="second" href="#/build" onClick={() => setTimeout(() => location.reload())}>Back to Build</a></main> : this.props.children }
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safe><App /></Safe>
  </StrictMode>,
)
