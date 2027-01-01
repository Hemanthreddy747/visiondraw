const STORAGE_KEY = 'visiondraw.detectionSettings.v3'

export const DEFAULT_DETECTION_SETTINGS = {
  // Speed / sampling
  roiEnabled: true,
  roiScale: 0.35, // fraction of the shorter frame side used as the search window
  fullScanOnLostMs: 1500, // switch to whole-screen scan after pen QR is missing this long
  sampleWidth: 640, // max width of the frame handed to the detector
  detectIntervalMs: 0, // minimum gap between detections (0 = as fast as possible)
  lowerCameraRes: false, // request higher camera resolution for small markers
  reuseCanvas: true, // only resize the sample canvas when its size changes
  // Detector shortcuts
  stopOnPen: true, // return as soon as the pen QR is decoded
  fixedThreshold: true, // skip Otsu histogram + threshold search
  threshold: 110, // fixed luminance cutoff
  skipDilation: true, // skip the full-frame dilation pass
  fastOrientation: true, // PCA + narrow refinement instead of 115-angle sweep
  skipSubpixel: false, // refine corners for accurate center position
  maxCandidates: 16, // cap ring candidates processed per frame
  // Small / distant QR markers
  minMarkerPx: 4, // minimum marker border width in sample pixels
  smallQrZoom: 2, // multiplies sample resolution for extra detail on tiny markers
  // LED trigger latency (ESP32-CAM page)
  ledGlowMs: 80,
  rescanDelayMs: 40,
}

const LIMITS = {
  roiScale: [0.2, 1],
  fullScanOnLostMs: [0, 3000],
  sampleWidth: [160, 1280],
  detectIntervalMs: [0, 120],
  threshold: [60, 180],
  maxCandidates: [4, 80],
  minMarkerPx: [3, 20],
  smallQrZoom: [1, 4],
  ledGlowMs: [40, 400],
  rescanDelayMs: [20, 300],
}

function clampNumber(key, value) {
  const [min, max] = LIMITS[key]
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_DETECTION_SETTINGS[key]
  return Math.min(max, Math.max(min, n))
}

export function loadDetectionSettings() {
  const out = { ...DEFAULT_DETECTION_SETTINGS }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return out
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== 'object') return out
    for (const key of Object.keys(DEFAULT_DETECTION_SETTINGS)) {
      const def = DEFAULT_DETECTION_SETTINGS[key]
      if (typeof def === 'boolean') {
        if (typeof saved[key] === 'boolean') out[key] = saved[key]
      } else if (LIMITS[key]) {
        out[key] = clampNumber(key, saved[key])
      }
    }
  } catch {
    // Corrupt or unavailable storage: use defaults.
  }
  return out
}

export function saveDetectionSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage errors (private mode, quota, etc.).
  }
}

export function detectorOptions(settings) {
  return {
    useFixedThreshold: settings.fixedThreshold,
    thresholdValue: settings.threshold,
    dilate: !settings.skipDilation,
    fastOrientation: settings.fastOrientation,
    refineCorners: !settings.skipSubpixel,
    maxCandidates: settings.maxCandidates,
    stopOnPen: settings.stopOnPen,
    minMarkerPx: settings.minMarkerPx,
  }
}

// Compute a square/rectangular ROI in native video coordinates.
export function clampRoi(center, size, videoWidth, videoHeight) {
  const w = Math.min(videoWidth, Math.max(40, Math.round(size)))
  const h = Math.min(videoHeight, Math.max(40, Math.round(size)))
  const x = Math.max(0, Math.min(videoWidth - w, Math.round(center.x - w / 2)))
  const y = Math.max(0, Math.min(videoHeight - h, Math.round(center.y - h / 2)))
  return { x, y, w, h }
}
