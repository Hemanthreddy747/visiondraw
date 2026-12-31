import { Suspense, lazy } from 'react'
import ErrorBoundary from './ErrorBoundary.jsx'
import { usePath } from './router.js'

// Lazy-load each page so an import/evaluation error is caught by the ErrorBoundary
// and shown on screen instead of producing a blank white page.
const App = lazy(() => import('./App.jsx'))
const Draw = lazy(() => import('./Draw.jsx'))
const EspCam = lazy(() => import('./EspCam.jsx'))

export default function Routes() {
  const path = usePath()
  return (
    <ErrorBoundary>
      <Suspense fallback={<div style={{ padding: 32, color: '#55556b' }}>Loading...</div>}>
        {path === '/draw' ? <Draw /> : path === '/esp-cam' ? <EspCam /> : <App />}
      </Suspense>
    </ErrorBoundary>
  )
}
