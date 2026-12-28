import App from './App.jsx'
import Draw from './Draw.jsx'
import { usePath } from './router.js'

export default function Routes() {
  const path = usePath()
  return path === '/draw' ? <Draw /> : <App />
}
