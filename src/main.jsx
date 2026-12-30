import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Routes from './Routes.jsx'

// Last-resort fallback if something crashes before React mounts.
window.addEventListener('error', (event) => {
  const root = document.getElementById('root')
  if (!root || root.children.length) return
  const container = document.createElement('div')
  const heading = document.createElement('h1')
  heading.textContent = 'VisionDraw hit an error'
  const detail = document.createElement('pre')
  detail.textContent = String(event.error?.stack || event.message || 'Unknown error')
  const button = document.createElement('button')
  button.textContent = 'Reload page'
  button.onclick = () => window.location.reload()
  container.append(heading, detail, button)
  root.replaceChildren(container)
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Routes />
  </StrictMode>,
)
