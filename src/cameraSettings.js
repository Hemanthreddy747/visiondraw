const STORAGE_KEY = 'visiondraw.cameraSettings.v1'

export const DEFAULT_CAMERA_SETTINGS = {
  deviceId: '', // '' = browser default (rear/environment camera)
  resolution: 'auto', // 'auto' | '480' | '720' | '1080'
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
    if (RESOLUTION_OPTIONS.some((o) => o.value === saved.resolution)) out.resolution = saved.resolution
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

// Build getUserMedia video constraints for the selected camera + resolution.
export function cameraVideoConstraints(camera, detection, autoSize = { width: 1280, height: 720 }) {
  let width = autoSize.width
  let height = autoSize.height
  if (camera.resolution === '480') { width = 640; height = 480 }
  else if (camera.resolution === '720') { width = 1280; height = 720 }
  else if (camera.resolution === '1080') { width = 1920; height = 1080 }
  else if (detection.lowerCameraRes) { width = 640; height = 480 }

  const video = { width: { ideal: width }, height: { ideal: height } }
  if (camera.deviceId) video.deviceId = { exact: camera.deviceId }
  else video.facingMode = { ideal: 'environment' }
  return video
}
