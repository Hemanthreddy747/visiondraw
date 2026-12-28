import { useEffect, useState } from 'react'

const NAV_EVENT = 'visiondraw:navigate'

function normalize(path) {
  const clean = path.replace(/^#/, '').replace(/\/+$/, '') || '/'
  return clean.startsWith('/') ? clean : `/${clean}`
}

export function getPath() {
  return normalize(window.location.hash || '/')
}

export function navigate(to) {
  const next = normalize(to)
  if (getPath() === next) return
  window.location.hash = next === '/' ? '#/' : `#${next}`
}

export function usePath() {
  const [path, setPath] = useState(getPath)

  useEffect(() => {
    const update = () => setPath(getPath())
    window.addEventListener('hashchange', update)
    window.addEventListener(NAV_EVENT, update)
    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener(NAV_EVENT, update)
    }
  }, [])

  return path
}
