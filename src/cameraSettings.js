const STORAGE_KEY = 'visiondraw.cameraSettings.v1'

export const DEFAULT_CAMERA_SETTINGS = {
  deviceId: '', // '' = use facingMode (default back camera)
  facing: 'environment', // 'environment' | 'user'
  resolution: 'auto', // 'auto' | '480' | '720' | '1080'
  zoom: null, // null = camera default; number = applied via track.applyConstraints
}

export const RESOLUTION_OPTIONS = [
  { value: 'auto', label: 'Auto (fast)' },
  { value: '480', label: '480p' },
  { value: '720', label: '720p' },
  { value: '1080', label: '1080p' },
]

export function loadCameraSettings() {
  const out = { ...DEFAULT_CAMERA_SETTINGS }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return out
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== 'object') return out
    if (typeof saved.deviceId === 'string') out.deviceId = saved.deviceId
    if (saved.facing === 'environment' || saved.facing === 'user') out.facing = saved.facing
    if (RESOLUTION_OPTIONS.some((o) => o.value === saved.resolution)) out.resolution = saved.resolution
    if (saved.zoom === null || (typeof saved.zoom === 'number' && Number.isFinite(saved.zoom) && saved.zoom > 0)) {
      out.zoom = saved.zoom
    }
  } catch {
    // Corrupt or unavailable storage: use defaults.
  }
  return out
}

export function saveCameraSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage errors (private mode, quota, etc.).
  }
}

export function cameraVideoConstraints(camera, detection, autoSize = { width: 1280, height: 720 }) {
  let width = autoSize.width
  let height = autoSize.height
  if (camera.resolution === '480') { width = 640; height = 480 }
  else if (camera.resolution === '720') { width = 1280; height = 720 }
  else if (camera.resolution === '1080') { width = 1920; height = 1080 }
  else if (detection.lowerCameraRes) { width = 640; height = 480 }

  const video = { width: { ideal: width }, height: { ideal: height } }
  if (camera.deviceId) video.deviceId = { exact: camera.deviceId }
  else video.facingMode = { ideal: camera.facing || 'environment' }
  return video
}

export function cameraRestartKey(camera) {
  return JSON.stringify({
    deviceId: camera.deviceId,
    facing: camera.facing,
    resolution: camera.resolution,
  })
}

// Attempt zoom even on browsers that don't advertise zoom in getCapabilities().
// Returns the effective zoom from getSettings(), or null when unsupported.
export async function applyCameraZoom(track, zoom) {
  if (!track || zoom == null) return null
  try {
    const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {}
    let value = zoom
    if (caps.zoom) value = Math.min(caps.zoom.max, Math.max(caps.zoom.min, zoom))
    await track.applyConstraints({ advanced: [{ zoom: value }] })
    const settings = typeof track.getSettings === 'function' ? track.getSettings() : {}
    return typeof settings.zoom === 'number' ? settings.zoom : null
  } catch {
    return null
  }
}

export function readCameraCapabilities(track) {
  if (!track) return null
  const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {}
  const settings = typeof track.getSettings === 'function' ? track.getSettings() : {}
  return {
    label: track.label || '',
    deviceId: settings.deviceId || '',
    facingMode: settings.facingMode || caps.facingMode?.[0] || '',
    zoom: caps.zoom || null,
    currentZoom: settings.zoom ?? null,
  }
}
