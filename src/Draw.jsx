import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import jsQR from 'jsqr'
import AR from './vendor-aruco.js'
import { navigate } from './router'
import {
  MARKERS,
  MARKER_BY_VALUE,
  MARKER_BY_TAG_ID,
  applyHomography,
  quadCenter,
  quadRotationDeg,
  refineCorners,
  smoothAngle,
  smoothPoint,
  solveHomography,
} from './qrTracking'

const DEFAULT_SETTINGS = {
  scanFps: 20,
  accuracy: 'high', // high | balanced | fast
  smoothing: 0.45,
  showTrail: true,
  showLabels: true,
  markerType: 'auto', // auto | aruco | qr
  arucoDict: 'ARUCO_MIP_36h12',
}
const TRACK_TIMEOUT_MS = 1500
const TRAIL_LENGTH = 24

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function shortLabel(value) {
  return MARKER_BY_VALUE.get(value)?.id ?? value.slice(0, 14)
}

export default function Draw() {
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [samples, setSamples] = useState(0)
  const [detections, setDetections] = useState([])
  const [liveCode, setLiveCode] = useState('')
  const [copiedId, setCopiedId] = useState(null)
  const [tracked, setTracked] = useState([])
  const [calibration, setCalibration] = useState(null)
  const [focusedMarker, setFocusedMarker] = useState(null)
  const [motion, setMotion] = useState({ moving: false, speed: 0 })
  const [trailView, setTrailView] = useState([])
  const [pose, setPose] = useState(null)
  const [wall, setWall] = useState({ widthMm: 4000, heightMm: 2500 })
  const [refPoints, setRefPoints] = useState([])
  const [calibMode, setCalibMode] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const qrImages = useMemo(() => {
    try {
      const dictName = settings.arucoDict || 'ARUCO_MIP_36h12'
      const dict = new AR.Dictionary(dictName)
      const n = Math.round(Math.sqrt(dict.nBits))
      const code = dict.codeList[0]
      const dim = dict.markSize
      const size = 420
      const canvas = document.createElement('canvas')
      canvas.width = size; canvas.height = size
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size)
      const cell = size / (dim + 2)
      const off = cell
      // js-aruco2 convention: black border and black '0' bits, white '1' bits.
      ctx.fillStyle = '#000'
      ctx.fillRect(off, off, dim * cell, dim * cell)
      ctx.fillStyle = '#fff'
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          if (code[y * n + x] === '1') {
            ctx.fillRect(off + (x + 1) * cell, off + (y + 1) * cell, Math.ceil(cell), Math.ceil(cell))
          }
        }
      }
      const url = canvas.toDataURL('image/png')
      return { M0: url, TAG0: url }
    } catch {
      const fallback = new AR.Dictionary('ARUCO_MIP_36h12').generateSVG(0)
      const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fallback)}`
      return { M0: url, TAG0: url }
    }
  }, [settings.arucoDict])
  const wallHRef = useRef(null)
  const wallRef = useRef(wall)
  const settingsRef = useRef(settings)

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    wallRef.current = wall
  }, [wall])

  const videoRef = useRef(null)
  const overlayRef = useRef(null)
  const sampleCanvasRef = useRef(null)
  const streamRef = useRef(null)
  const timerRef = useRef(null)
  const detectorRef = useRef(null)
  const arucoRef = useRef(null)
  const scanningRef = useRef(false)
  const inFlightRef = useRef(false)
  const lastCodeRef = useRef({ value: '', at: 0 })
  const trackedRef = useRef(new Map())
  const calibrationRef = useRef(null)
  const rafRef = useRef(null)
  const lastSampleRef = useRef(0)
  const trailRef = useRef([])

  const clearOverlay = useCallback(() => {
    const overlay = overlayRef.current
    if (!overlay) return
    const ctx = overlay.getContext('2d')
    ctx.clearRect(0, 0, overlay.width, overlay.height)
  }, [])

  const stopCamera = useCallback(() => {
    scanningRef.current = false
    inFlightRef.current = false
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    clearOverlay()
    trackedRef.current.clear()
    trailRef.current = []
    calibrationRef.current = null
    setCalibration(null)
    setTracked([])
    setLiveCode('')
    setSamples(0)
    setMotion({ moving: false, speed: 0 })
    setTrailView([])
    setPose(null)
    setStatus('idle')
  }, [clearOverlay])

  useEffect(() => () => stopCamera(), [stopCamera])

  const recordDetection = useCallback((value) => {
    const now = Date.now()
    const last = lastCodeRef.current
    if (last.value === value && now - last.at < 3000) return
    lastCodeRef.current = { value, at: now }
    setLiveCode(value)
    setDetections((prev) => [
      {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        value,
        time: formatTime(new Date()),
      },
      ...prev,
    ].slice(0, 12))
  }, [])

  const drawOverlay = useCallback((video, result, trackedItems, isCalibrated, trail) => {
    const overlay = overlayRef.current
    if (!overlay) return

    const rect = video.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dpr = window.devicePixelRatio || 1
    const width = Math.round(rect.width * dpr)
    const height = Math.round(rect.height * dpr)
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width
      overlay.height = height
    }
    overlay.style.width = `${rect.width}px`
    overlay.style.height = `${rect.height}px`

    const ctx = overlay.getContext('2d')
    ctx.clearRect(0, 0, width, height)

    const sx = width / (video.videoWidth || 1)
    const sy = height / (video.videoHeight || 1)

    // Motion trail shows where the object moved.
    if (trail && trail.length > 1) {
      ctx.beginPath()
      trail.forEach((p, index) => {
        const x = p.x * sx
        const y = p.y * sy
        if (index === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.9)'
      ctx.lineWidth = 3 * dpr
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.stroke()

      trail.forEach((p, index) => {
        const alpha = 0.15 + (0.75 * index) / Math.max(1, trail.length - 1)
        ctx.beginPath()
        ctx.arc(p.x * sx, p.y * sy, (2.2 + index * 0.08) * dpr, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(34, 197, 94, ${alpha.toFixed(2)})`
        ctx.fill()
      })
    }

    if (!result?.corners?.length) return
    const corners = result.corners.map((p) => ({ x: p.x * sx, y: p.y * sy }))

    ctx.beginPath()
    corners.forEach((p, index) => {
      if (index === 0) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    })
    ctx.closePath()
    ctx.fillStyle = 'rgba(34, 197, 94, 0.14)'
    ctx.fill()
    ctx.strokeStyle = '#22c55e'
    ctx.lineWidth = 2 * dpr
    ctx.stroke()

    const point = result.point
    if (!point) return
    const cx = point.x * sx
    const cy = point.y * sy
    const arm = 18 * dpr
    const gap = 6 * dpr

    // Rotation direction line (shows object orientation).
    if (typeof result.angle === 'number') {
      const rad = (result.angle * Math.PI) / 180
      const dirLen = 34 * dpr
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.95)'
      ctx.lineWidth = 2.5 * dpr
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + Math.cos(rad) * dirLen, cy + Math.sin(rad) * dirLen)
      ctx.stroke()
    }

    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 4 * dpr
    ctx.beginPath()
    ctx.moveTo(cx - arm, cy)
    ctx.lineTo(cx - gap, cy)
    ctx.moveTo(cx + gap, cy)
    ctx.lineTo(cx + arm, cy)
    ctx.moveTo(cx, cy - arm)
    ctx.lineTo(cx, cy - gap)
    ctx.moveTo(cx, cy + gap)
    ctx.lineTo(cx, cy + arm)
    ctx.stroke()

    ctx.strokeStyle = '#ef4444'
    ctx.lineWidth = 1.8 * dpr
    ctx.stroke()

    // Precise red dot at the tracked center.
    ctx.beginPath()
    ctx.arc(cx, cy, 4.5 * dpr, 0, Math.PI * 2)
    ctx.fillStyle = '#ef4444'
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.5 * dpr
    ctx.stroke()

    if (settingsRef.current.showLabels) {
      const coords = isCalibrated && result.mmX != null
        ? `X ${result.mmX.toFixed(1)}mm  Y ${result.mmY.toFixed(1)}mm`
        : `X ${point.x.toFixed(1)}px  Y ${point.y.toFixed(1)}px`;
      const angleText = typeof result.angle === 'number' ? `  θ ${result.angle.toFixed(1)}°` : '';
      const label = `${shortLabel(result.value)} · ${coords}${angleText}`;
      const topLeft = corners.reduce((best, p) => (p.x + p.y < best.x + best.y ? p : best), corners[0]);
      ctx.font = `600 ${12 * dpr}px Inter, system-ui, sans-serif`;
      const textWidth = ctx.measureText(label).width;
      const boxX = Math.max(4 * dpr, Math.min(width - textWidth - 18 * dpr, topLeft.x));
      const boxY = Math.max(4 * dpr, topLeft.y - 30 * dpr);
      ctx.fillStyle = 'rgba(17, 17, 27, 0.86)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, textWidth + 16 * dpr, 24 * dpr, 6 * dpr);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, boxX + 8 * dpr, boxY + 16 * dpr);
    }

    for (const item of trackedItems) {
      if (item.value === result.value || !item.point) continue
      const ox = item.point.x * sx
      const oy = item.point.y * sy
      ctx.beginPath()
      ctx.arc(ox, oy, 6 * dpr, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.95)'
      ctx.lineWidth = 2 * dpr
      ctx.stroke()
    }
  }, [])

  const publishTracking = useCallback((now, isCalibrated) => {
    const trackedMap = trackedRef.current
    for (const [key, entry] of trackedMap) {
      if (now - entry.lastSeen > TRACK_TIMEOUT_MS) trackedMap.delete(key)
    }

    const items = [...trackedMap.entries()].map(([key, entry]) => {
      const marker = MARKERS.find((m) => m.id === key) ?? null
      const nx = entry.point.x / (videoRef.current?.videoWidth || 1)
      const ny = entry.point.y / (videoRef.current?.videoHeight || 1)
      const spacePoint =
        isCalibrated && calibrationRef.current
          ? applyHomography(calibrationRef.current.matrix, { x: nx, y: ny })
          : { x: nx, y: ny }
      return {
        key,
        id: marker?.id ?? 'QR',
        value: entry.value,
        point: entry.point,
        normalized: { x: nx, y: ny },
        spacePoint,
        isKnown: Boolean(marker),
        ideal: marker ? { x: marker.u, y: marker.v } : null,
      }
    })
    setTracked(items)
    return items
  }, [])

  const scanSample = useCallback(async () => {
    if (!scanningRef.current || inFlightRef.current) return
    const video = videoRef.current
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return

    inFlightRef.current = true
    try {
      setSamples((count) => count + 1)

      if (!sampleCanvasRef.current) sampleCanvasRef.current = document.createElement('canvas')
      const canvas = sampleCanvasRef.current
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)

      let result = null

      // ArUco marker detection (js-aruco2) - fast, precise corners.
      const s = settingsRef.current
      const arucoEnabled = s.markerType === 'aruco' || s.markerType === 'auto'
      if (arucoEnabled) {
        try {
          const dictName = s.arucoDict || 'ARUCO_MIP_36h12'
          if (!arucoRef.current || arucoRef.current._dictName !== dictName) {
            arucoRef.current = new AR.Detector({ dictionaryName: dictName })
            arucoRef.current._dictName = dictName
          }
          const markers = arucoRef.current.detect(imageData)
          if (markers && markers.length > 0) {
            const valid = markers.filter((m) => {
              if (!m.corners || m.corners.length !== 4) return false
              if (m.id === undefined || m.id === null || m.id < 0) return false
              const c = m.corners
              const sides = [0, 1, 2, 3].map((i) => Math.hypot(c[(i + 1) % 4].x - c[i].x, c[(i + 1) % 4].y - c[i].y))
              const perim = sides[0] + sides[1] + sides[2] + sides[3]
              const area = Math.abs(
                (c[0].x * c[1].y - c[1].x * c[0].y) +
                (c[1].x * c[2].y - c[2].x * c[1].y) +
                (c[2].x * c[3].y - c[3].x * c[2].y) +
                (c[3].x * c[0].y - c[0].x * c[3].y)
              ) / 2
              if (perim < 30 || area < 60) return false
              const minSide = Math.min(...sides)
              const maxSide = Math.max(...sides)
              if (maxSide > minSide * 4) return false
              let sign = 0
              for (let i = 0; i < 4; i++) {
                const a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4]
                const cross = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x)
                if (cross !== 0) { const sgn = cross > 0 ? 1 : -1; if (sign === 0) sign = sgn; else if (sign !== sgn) return false }
              }
              return true
            })

            if (valid.length > 0) {
              // Best bit-code match first (lowest hamming distance), then dedupe overlapping detections.
              const centerOf = (v) => ({
                cx: (v.corners[0].x + v.corners[1].x + v.corners[2].x + v.corners[3].x) / 4,
                cy: (v.corners[0].y + v.corners[1].y + v.corners[2].y + v.corners[3].y) / 4,
              })
              const ranked = valid
                .slice()
                .sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999))
              const unique = []
              for (const cand of ranked) {
                const p = centerOf(cand)
                if (!unique.some((u) => Math.hypot(u.cx - p.cx, u.cy - p.cy) < 12)) {
                  unique.push({ ...p, v: cand })
                }
              }
              let m = unique[0].v
              if (unique.length > 1 && trackedRef.current.size > 0) {
                let last = null
                for (const e of trackedRef.current.values()) if (!last || e.lastSeen > last.lastSeen) last = e
                if (last?.point) {
                  m = unique
                    .sort((a, b) => Math.hypot(a.cx - last.point.x, a.cy - last.point.y) - Math.hypot(b.cx - last.point.x, b.cy - last.point.y))[0].v
                }
              }
              const corners = m.corners.map((c) => ({ x: c.x, y: c.y }))
              const known = MARKER_BY_TAG_ID.get(m.id)
              result = { value: known?.value ?? `${dictName}:${m.id}`, corners, tagId: m.id }
            }
          }
        } catch {
          // no detection
        }
      }

      // QR fallback (enabled in qr/auto modes).
      const allowQr = settingsRef.current.markerType === 'qr' || settingsRef.current.markerType === 'auto'
      if (!result && allowQr && detectorRef.current) {
        try {
          const codes = await detectorRef.current.detect(canvas)
          const code = codes?.[0]
          if (code?.cornerPoints?.length === 4) result = { value: code.rawValue, corners: code.cornerPoints }
        } catch {
          detectorRef.current = null
        }
      }

      if (!result && allowQr) {
        const decoded = jsQR(imageData.data, imageData.width, imageData.height)
        if (decoded?.location?.cornerPoints?.length === 4) {
          result = { value: decoded.data, corners: decoded.location.cornerPoints }
        }
      }

      let refinedResult = null
      if (result?.corners?.length === 4) {
        const s = settingsRef.current
        const corners = s.accuracy === 'fast' ? result.corners : refineCorners(imageData, result.corners)
        const point = quadCenter(corners)
        if (point) {
          const now = Date.now()
          const marker = MARKER_BY_VALUE.get(result.value) ?? null
          const key = marker ? marker.id : `OTHER:${result.value}`
          const previous = trackedRef.current.get(key)
          const alpha = s.accuracy === 'fast' ? 0.7 : (s.smoothing ?? 0.45)
          const smoothed = s.accuracy === 'fast' ? point : smoothPoint(previous?.point, point, alpha)
          const rawAngle = quadRotationDeg(corners)
          const angle = s.accuracy === 'fast' ? rawAngle : smoothAngle(previous?.angle, rawAngle, Math.max(0.2, alpha - 0.1))
          trackedRef.current.set(key, { point: smoothed, angle, value: result.value, lastSeen: now })

          // If wall calibration (4 reference points) exists, use it.
          // Otherwise try marker-based calibration when enough known markers are visible.
          if (!wallHRef.current) {
            const correspondences = []
            for (const [trackedKey, entry] of trackedRef.current) {
              const known = MARKERS.find((m) => m.id === trackedKey)
              if (known && now - entry.lastSeen <= TRACK_TIMEOUT_MS) {
                correspondences.push({
                  x: entry.point.x / video.videoWidth,
                  y: entry.point.y / video.videoHeight,
                  u: known.u,
                  v: known.v,
                })
              }
            }
            if (correspondences.length >= 4) {
              calibrationRef.current = solveHomography(correspondences) ?? calibrationRef.current
            }
          }

          const activeCalibration = calibrationRef.current
          setCalibration(
            activeCalibration
              ? { calibrated: true, error: activeCalibration.error, points: wallHRef.current ? 4 : 0, source: wallHRef.current ? 'wall' : 'markers' }
              : { calibrated: false, error: 0, points: 0, source: null },
          )

          const normalized = {
            x: smoothed.x / video.videoWidth,
            y: smoothed.y / video.videoHeight,
          }

          let spacePoint = normalized
          let angleOut = angle
          let mmX = smoothed.x
          let mmY = smoothed.y

          if (activeCalibration) {
            // Transform all 4 corners into calibrated space, then compute center/rotation there.
            // This matches the reference process and is more accurate for rotated cameras.
            const wall = wallRef.current
            const transformed = corners
              .map((c) => applyHomography(activeCalibration.matrix, { x: c.x / video.videoWidth, y: c.y / video.videoHeight }))
              .filter(Boolean)

            if (transformed.length === 4) {
              const mmCorners = transformed.map((p) => ({ x: p.x * wall.widthMm, y: p.y * wall.heightMm }))
              mmX = (mmCorners[0].x + mmCorners[1].x + mmCorners[2].x + mmCorners[3].x) / 4
              mmY = (mmCorners[0].y + mmCorners[1].y + mmCorners[2].y + mmCorners[3].y) / 4
              angleOut = smoothAngle(previous?.angle, quadRotationDeg(mmCorners))
              spacePoint = { x: mmX / wall.widthMm, y: mmY / wall.heightMm }
            } else {
              const p = applyHomography(activeCalibration.matrix, normalized)
              if (p) {
                spacePoint = p
                mmX = p.x * wall.widthMm
                mmY = p.y * wall.heightMm
              }
            }
          }

          // Store smoothed angle back (may have been recomputed in wall space).
          trackedRef.current.set(key, { point: smoothed, angle: angleOut, value: result.value, lastSeen: now })

          refinedResult = {
            value: result.value,
            corners,
            point: smoothed,
            angle: angleOut,
            spacePoint,
            mmX: activeCalibration ? mmX : null,
            mmY: activeCalibration ? mmY : null,
          }
          setPose({
            id: marker?.id ?? 'QR',
            x: smoothed.x,
            y: smoothed.y,
            angle: angleOut,
            spaceX: activeCalibration ? mmX : smoothed.x,
            spaceY: activeCalibration ? mmY : smoothed.y,
            calibrated: Boolean(activeCalibration),
            unit: activeCalibration ? 'mm' : 'px',
          })
          recordDetection(result.value)
        }
      }

      const now = Date.now()
      if (refinedResult?.point) {
        const trail = trailRef.current
        const last = trail[trail.length - 1]
        // Record trail point when it moved enough (keeps trail clean when still).
        if (!last || Math.hypot(refinedResult.point.x - last.x, refinedResult.point.y - last.y) > 2) {
          trail.push({ x: refinedResult.point.x, y: refinedResult.point.y, t: now })
          if (trail.length > TRAIL_LENGTH) trail.shift()
        } else {
          last.t = now
        }

        // Estimate movement speed from recent trail (pixels/sec in camera space).
        if (trail.length >= 2) {
          const a = trail[Math.max(0, trail.length - 6)]
          const b = trail[trail.length - 1]
          const dt = Math.max(1, b.t - a.t) / 1000
          const dist = Math.hypot(b.x - a.x, b.y - a.y)
          const speed = dist / dt
          setMotion({ moving: speed > 18, speed })
        }
        const activeCalibration = calibrationRef.current
        setTrailView(
          trail.map((p) => {
            const nx = p.x / video.videoWidth
            const ny = p.y / video.videoHeight
            return activeCalibration ? applyHomography(activeCalibration.matrix, { x: nx, y: ny }) : { x: nx, y: ny }
          }).filter(Boolean),
        )
      } else if (trailRef.current.length && now - trailRef.current[trailRef.current.length - 1].t > TRACK_TIMEOUT_MS) {
        trailRef.current = []
        setTrailView([])
        setMotion({ moving: false, speed: 0 })
      } else if (!refinedResult) {
        setMotion((m) => (m.moving || m.speed ? { moving: false, speed: 0 } : m))
      }

      const items = publishTracking(now, Boolean(calibrationRef.current))
      drawOverlay(video, refinedResult, items, Boolean(calibrationRef.current), settingsRef.current.showTrail ? trailRef.current : [])
      if (!refinedResult) {
        setLiveCode('')
        if (items.length === 0) setPose(null)
      }
    } catch {
      // A single bad frame should not stop the scanner.
    } finally {
      inFlightRef.current = false
    }
  }, [drawOverlay, publishTracking, recordDetection])

  const startCamera = useCallback(async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      const origin = window.location.origin
      setError(
        `Camera access needs a secure context (HTTPS or localhost). You are on "${origin}". Open http://localhost:5173/draw on this computer, or use HTTPS for network/LAN access.`,
      )
      setStatus('error')
      return
    }

    setError('')
    setCalibration(null)
    calibrationRef.current = null
    setStatus('starting')

    try {
      if ('BarcodeDetector' in window) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats()
          if (formats.includes('qr_code')) {
            detectorRef.current = new window.BarcodeDetector({ formats: ['qr_code'] })
          }
        } catch {
          detectorRef.current = null
        }
      }

      let stream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        })
      } catch (err) {
        if (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError') throw err
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      }

      streamRef.current = stream
      const video = videoRef.current
      video.srcObject = stream
      await video.play()

      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', stopCamera, { once: true })
      })

      lastCodeRef.current = { value: '', at: 0 }
      trackedRef.current.clear()
      trailRef.current = []
      lastSampleRef.current = 0
      scanningRef.current = true
      setStatus('scanning')



      const loop = async (time) => {
        if (!scanningRef.current) return
        const interval = 1000 / (settingsRef.current.scanFps || 20)
        if (time - lastSampleRef.current >= interval) {
          lastSampleRef.current = time
          await scanSample()
        }
        if (scanningRef.current) rafRef.current = requestAnimationFrame(loop)
      }
      rafRef.current = requestAnimationFrame(loop)
    } catch (err) {
      stopCamera()
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setError('Camera permission was denied. Allow camera access in your browser settings and try again.')
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setError('No camera was found on this device.')
      } else {
        setError('Could not start the camera. Please try again.')
      }
      setStatus('error')
    }
  }, [scanSample, stopCamera])

  const handleCalibClick = (event) => {
    if (!calibMode) return
    const video = videoRef.current
    if (!video?.videoWidth) return
    const rect = video.getBoundingClientRect()
    const nx = (event.clientX - rect.left) / rect.width
    const ny = (event.clientY - rect.top) / rect.height
    const x = nx * video.videoWidth
    const y = ny * video.videoHeight
    setRefPoints((pts) => {
      const next = pts.length >= 4 ? [{ x, y, nx, ny }] : [...pts, { x, y, nx, ny }]
      if (next.length === 4) {
        const correspondences = [
          { x: next[0].nx, y: next[0].ny, u: 0, v: 0 },
          { x: next[1].nx, y: next[1].ny, u: 1, v: 0 },
          { x: next[2].nx, y: next[2].ny, u: 1, v: 1 },
          { x: next[3].nx, y: next[3].ny, u: 0, v: 1 },
        ]
        const H = solveHomography(correspondences)
        if (H) {
          wallHRef.current = H
          calibrationRef.current = H
          setCalibration({ calibrated: true, error: H.error, points: 4, source: 'wall' })
          setCalibMode(false)
        }
      }
      return next
    })
  }

  const copyValue = async (item) => {
    try {
      await navigator.clipboard.writeText(item.value)
      setCopiedId(item.id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch {
      // Clipboard may be blocked in some contexts.
    }
  }

  const resetCalibration = () => {
    calibrationRef.current = null
    wallHRef.current = null
    setCalibration(null)
  }

  const clearWallCalibration = () => {
    wallHRef.current = null
    calibrationRef.current = null
    setRefPoints([])
    setCalibration(null)
    setCalibMode(false)
  }

  const isActive = status === 'scanning' || status === 'starting'
  const primary = tracked.find((item) => item.isKnown) ?? tracked[0] ?? null
  const isCalibrated = Boolean(calibration?.calibrated)

  const mapPoint = (point) => ({
    left: `${Math.max(2, Math.min(98, point.x * 100))}%`,
    top: `${Math.max(3, Math.min(97, point.y * 100))}%`,
  })

  return (
    <div className="draw-page">
      <header className="header">
        <div className="container">
          <nav className="nav" aria-label="Main navigation">
            <a
              className="brand"
              href="#/"
              onClick={(event) => {
                event.preventDefault()
                navigate('/')
              }}
            >
              <span className="brand-mark" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M6 17.5C8 10.5 11.5 6.5 19 4.5C16.8 12.5 13.2 16.5 6 17.5Z"
                    fill="white"
                  />
                  <circle cx="17" cy="6.5" r="1.8" fill="white" />
                </svg>
              </span>
              VisionDraw
            </a>
            <div className="nav-links">
              <a href="#/" onClick={(event) => { event.preventDefault(); navigate('/') }}>
                Home
              </a>
              <a href="#/draw" className="nav-active" aria-current="page">
                Draw
              </a>
            </div>
            <div className="nav-actions">
              <a
                className="btn btn-primary"
                href="#/"
                onClick={(event) => { event.preventDefault(); navigate('/') }}
              >
                Back to home
              </a>
            </div>
          </nav>
        </div>
      </header>

      <main className="container draw-main">
        <div className="draw-head">
          <div>
            <p className="section-label">Draw · moving object tracking</p>
            <h1 className="draw-title">Track a moving object with a marker</h1>
            <p className="draw-subtitle">
              Stick one ArUco marker (ID 0) on the top surface of the
              object, start the fixed camera, and track its exact X, Y position and rotation in real time.
            </p>
          </div>
          <div className="draw-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={startCamera}
              disabled={isActive}
            >
              {status === 'starting' ? 'Starting…' : 'Start'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={stopCamera}
              disabled={!isActive}
            >
              Stop
            </button>
            <button type="button" className="btn btn-secondary btn-lg settings-btn" onClick={() => setSettingsOpen(true)} aria-label="Open settings" title="Settings">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1 1 0 0 0 .2 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1 1 0 0 0-1.8.2 1 1 0 0 0-.2.6V21a2 2 0 0 1-4 0v-.1a1 1 0 0 0-1.8-.2 1 1 0 0 0-1.8.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1 1 0 0 0-.2-1.8 1 1 0 0 0-.6-.2H3a2 2 0 0 1 0-4h.1a1 1 0 0 0 .2-1.8 1 1 0 0 0-.2-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1 1 0 0 0 1.8-.2 1 1 0 0 0 .2-.6V3a2 2 0 0 1 4 0v.1a1 1 0 0 0 1.8.2 1 1 0 0 0 1.8-.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1 1 0 0 0 .2 1.8 1 1 0 0 0 .6.2H21a2 2 0 0 1 0 4h-.1a1 1 0 0 0-.2 1.8Z"/></svg>
            </button>
          </div>
        </div>

        <div className="draw-status-row">
          <span className={`status-pill status-${status}`}>
            <span className="status-dot" />
            {status === 'idle' && 'Camera off'}
            {status === 'starting' && 'Requesting camera…'}
            {status === 'scanning' && `Tracking · ${samples} samples`}
            {status === 'error' && 'Camera error'}
          </span>
          <span className={`status-pill ${isCalibrated ? 'status-scanning' : ''}`}>
            {isCalibrated
              ? `Calibrated ${calibration?.source === 'wall' ? `${wall.widthMm}×${wall.heightMm}mm` : '2D'}`
              : 'Not calibrated (px)'}
          </span>
          <span className={`status-pill ${motion.moving ? 'status-scanning' : ''}`}>
            {motion.moving ? `Moving · ${motion.speed.toFixed(0)} px/s` : 'Object still'}
          </span>
          {isCalibrated && (
            <button type="button" className="btn btn-ghost" onClick={resetCalibration}>
              Reset calibration
            </button>
          )}
          {liveCode && <span className="live-code">Locked: {shortLabel(liveCode)}</span>}
        </div>

        {error && (
          <p className="draw-error" role="alert">
            {error}
          </p>
        )}

        <section className="calib-panel">
          <div className="calib-head">
            <div>
              <h2>Fixed camera calibration (real-world mm)</h2>
              <p>For a fixed camera: enter wall size, press Calibrate, then click 4 wall corners on the video in order: TL, TR, BR, BL.</p>
            </div>
            <div className="calib-actions">
              <button
                type="button"
                className={`btn ${calibMode ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => { setCalibMode((v) => !v); setRefPoints([]); }}
              >
                {calibMode ? 'Calibrating… (click video)' : calibration?.source === 'wall' ? 'Recalibrate' : 'Calibrate 4 points'}
              </button>
              {(refPoints.length > 0 || calibration?.source === 'wall') && (
                <button type="button" className="btn btn-ghost" onClick={clearWallCalibration}>
                  Clear
                </button>
              )}
            </div>
          </div>
          <div className="calib-fields">
            <label className="calib-field">
              <span>Wall width (mm)</span>
              <input
                type="number"
                min="1"
                value={wall.widthMm}
                onChange={(e) => setWall((w) => ({ ...w, widthMm: Number(e.target.value) || 0 }))}
              />
            </label>
            <label className="calib-field">
              <span>Wall height (mm)</span>
              <input
                type="number"
                min="1"
                value={wall.heightMm}
                onChange={(e) => setWall((w) => ({ ...w, heightMm: Number(e.target.value) || 0 }))}
              />
            </label>
            <div className="calib-status">
              {calibMode ? (
                <strong>
                  Click corner {Math.min(refPoints.length + 1, 4)} / 4:{' '}
                  {['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'][Math.min(refPoints.length, 3)]}
                </strong>
              ) : calibration?.source === 'wall' ? (
                <span>Calibrated to {wall.widthMm} × {wall.heightMm} mm</span>
              ) : (
                <span>Not calibrated (showing pixels). Use 4-point calibration for mm accuracy.</span>
              )}
            </div>
          </div>
        </section>

        <div className="draw-workspace">
          <div
            className={`viewfinder${isActive ? ' active' : ''}${calibMode ? ' calib-mode' : ''}`}
            onClick={handleCalibClick}
          >
            <video
              ref={videoRef}
              className="camera-feed"
              playsInline
              muted
              autoPlay
              aria-label="Live camera footage"
            />
            <canvas ref={overlayRef} className="scan-overlay" aria-hidden="true" />

            {refPoints.length > 0 && (
              <div className="ref-points" aria-hidden="true">
                {refPoints.map((p, i) => (
                  <span
                    key={i}
                    className="ref-point"
                    style={{ left: `${p.nx * 100}%`, top: `${p.ny * 100}%` }}
                  >
                    {['TL', 'TR', 'BR', 'BL'][i] || i + 1}
                  </span>
                ))}
              </div>
            )}

            {isActive && (
              <div className="viewfinder-ui" aria-hidden="true">
                <span className="corner tl" />
                <span className="corner tr" />
                <span className="corner bl" />
                <span className="corner br" />
                <span className="scan-line" />
              </div>
            )}

            {!isActive && (
              <div className="viewfinder-empty">
                <svg
                  width="44"
                  height="44"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
                <p>Press <strong>Start</strong> to open your camera</p>
                <span>Allow camera access when your browser asks</span>
              </div>
            )}
          </div>

          <aside className="tracking-panel">
            <div className="tracking-head">
              <h2>2D space</h2>
              <span className="tracking-mode">
                {isCalibrated ? 'Calibrated' : 'Normalized frame'}
              </span>
            </div>

            <div className="space-map" aria-label="2D marker position map">
              <div className="space-grid" />
              {MARKERS.map((marker) => (
                <span
                  key={marker.id}
                  className="space-anchor"
                  style={mapPoint({ x: marker.u, y: marker.v })}
                >
                  {marker.id}
                </span>
              ))}
              {trailView.map((p, index) => (
                <span
                  key={`t-${index}`}
                  className="space-trail"
                  style={{
                    ...mapPoint(p),
                    opacity: 0.2 + (0.7 * index) / Math.max(1, trailView.length - 1),
                  }}
                />
              ))}
              {tracked.map((item) => {
                const p = item.spacePoint
                if (!p) return null
                return (
                  <span
                    key={item.key}
                    className={`space-point${item.key === primary?.key ? ' primary' : ''}`}
                    style={mapPoint(p)}
                    title={`${item.id} X ${p.x.toFixed(3)} Y ${p.y.toFixed(3)} θ ${pose?.angle?.toFixed(1) ?? 0}°`}
                  />
                )
              })}
            </div>

            <div className="precision-readout">
              {pose ? (
                <>
                  <div className="precision-title">
                    <strong>Pinned: {pose.id}</strong>
                    <span>{pose.calibrated ? '2D calibrated' : 'Camera frame'}</span>
                  </div>
                  <div className="precision-grid precision-grid-3">
                    <div>
                      <span>{pose.calibrated ? 'X (mm)' : 'X (px)'}</span>
                      <code>{(pose.calibrated ? pose.spaceX : pose.x).toFixed(1)}</code>
                    </div>
                    <div>
                      <span>{pose.calibrated ? 'Y (mm)' : 'Y (px)'}</span>
                      <code>{(pose.calibrated ? pose.spaceY : pose.y).toFixed(1)}</code>
                    </div>
                    <div>
                      <span>Rotation (θ)</span>
                      <code>{pose.angle.toFixed(2)}°</code>
                    </div>
                  </div>
                  <p className="precision-note">
                    <span className="red-dot-note" aria-hidden="true" /> Red dot = precise tracked center.
                    X/Y and rotation update in real time (fixed camera, moving object).
                  </p>
                </>
              ) : (
                <p className="precision-note">
                  Stick the marker on the object and point the fixed camera at it. The red dot will
                  show its precise X, Y position and rotation angle.
                </p>
              )}
            </div>

            {tracked.length > 0 && (
              <ul className="tracked-list">
                {tracked.map((item) => (
                  <li key={item.key}>
                    <span className="tracked-id">{item.id}</span>
                    <span className="tracked-coords">
                      {item.spacePoint.x.toFixed(3)}, {item.spacePoint.y.toFixed(3)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>

        <section className="results-panel" aria-live="polite">
          <div className="results-head">
            <h2>Detected markers</h2>
            {detections.length > 0 && (
              <button type="button" className="btn btn-ghost" onClick={() => setDetections([])}>
                Clear
              </button>
            )}
          </div>

          {detections.length === 0 ? (
            <p className="results-empty">
              No markers yet. Point your camera at the marker to see its position here.
            </p>
          ) : (
            <ul className="detection-list">
              {detections.map((item) => (
                <li className="detection-item" key={item.id}>
                  <div className="detection-body">
                    <code>{item.value}</code>
                    <span>{item.time}</span>
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => copyValue(item)}>
                    {copiedId === item.id ? 'Copied' : 'Copy'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="marker-sheet" aria-labelledby="marker-sheet-title">
          <div className="marker-sheet-head">
            <div>
              <p className="section-label">Marker</p>
              <h2 id="marker-sheet-title">{settings.arucoDict} (ID 0)</h2>
              <p>
                36-bit low-density marker (8×8 modules incl. border) for fast, precise tracking.
                Print it, keep the white border, and stick it flat on the top surface of the object.
              </p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
              Print
            </button>
          </div>

          <div className="marker-simple-layout">
            <div className="marker-grid marker-grid-3">
              {MARKERS.map((marker) => (
                <div className="marker-card marker-card-minimal" key={marker.id}>
                  <div className="marker-card-top">
                    <strong>{settings.arucoDict}</strong>
                    <span>ID: 0</span>
                  </div>
                  {qrImages[marker.id] ? (
                    <button
                      type="button"
                      className="marker-zoom"
                      onClick={() => setFocusedMarker(marker.id)}
                      aria-label={`Enlarge ${marker.id}`}
                    >
                      <img
                        src={qrImages[marker.id]}
                        alt={`QR code ${marker.value}`}
                        width="220"
                        height="220"
                      />
                    </button>
                  ) : (
                    <div className="marker-placeholder" />
                  )}
                  <div className="marker-card-foot">
                    <code>{settings.arucoDict} id=0</code>
                    {qrImages[marker.id] && (
                      <a
                        className="btn btn-secondary"
                        href={qrImages[marker.id]}
                        download={`ArUco-${settings.arucoDict}-id0.png`}
                      >
                        Save
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="object-demo" aria-label="Example: marker sticker on top of an object">
              <p className="object-demo-label">Stick on top surface</p>
              <svg viewBox="0 0 260 230" className="object-demo-svg" role="img" aria-label="Object with QR code sticker on top surface">
                <defs>
                  <linearGradient id="boxTop" x1="0" y1="0" x2="1" y2="1">
                    <stop stopColor="#f8fafc" />
                    <stop offset="1" stopColor="#dbe1ea" />
                  </linearGradient>
                  <linearGradient id="boxSide" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#e5e7eb" />
                    <stop offset="1" stopColor="#9ca3af" />
                  </linearGradient>
                </defs>
                {/* fixed camera hint */}
                <rect x="112" y="8" width="36" height="22" rx="4" fill="#111827" />
                <polygon points="118,30 142,30 148,42 112,42" fill="#374151" />
                <text x="130" y="56" fontSize="9" fill="#6b7280" fontFamily="Inter, system-ui, sans-serif" textAnchor="middle">fixed camera</text>
                <path d="M130 58 L130 78" fill="none" stroke="#9ca3af" strokeWidth="1.5" strokeDasharray="3 3" />

                {/* object (box) */}
                <polygon points="130,78 225,120 130,162 35,120" fill="url(#boxTop)" stroke="#94a3b8" />
                <polygon points="35,120 130,162 130,214 35,172" fill="url(#boxSide)" stroke="#94a3b8" />
                <polygon points="130,162 225,120 225,172 130,214" fill="#cbd5e1" stroke="#94a3b8" />

                {/* QR sticker on TOP surface */}
                <g transform="translate(130,120)">
                  <g transform="matrix(0.55,-0.24,0.55,0.24,0,0)">
                    <rect x="-34" y="-34" width="68" height="68" rx="3" fill="#ffffff" stroke="#e5e7eb" />
                    {qrImages.TAG0 && <image href={qrImages.TAG0} x="-30" y="-30" width="60" height="60" />}
                    {/* rotation indicator */}
                    <path d="M42 -10 A18 18 0 0 1 30 18" fill="none" stroke="#ef4444" strokeWidth="1.8" />
                    <polygon points="30,18 35,10 24,12" fill="#ef4444" />
                  </g>
                </g>

                {/* red center dot */}
                <circle cx="130" cy="120" r="4" fill="#ef4444" />
                <circle cx="130" cy="120" r="7" fill="none" stroke="#ffffff" strokeWidth="2" />

                {/* labels */}
                <path d="M176 98 C200 88, 214 90, 222 102" fill="none" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" />
                <polygon points="176,98 184,94 182,103" fill="#ef4444" />
                <text x="214" y="116" fontSize="11" fill="#ef4444" fontFamily="Inter, system-ui, sans-serif" fontWeight="700">Marker on top</text>
                <text x="214" y="129" fontSize="9" fill="#6b7280" fontFamily="Inter, system-ui, sans-serif">{settings.arucoDict} · id 0</text>

                {/* XY axes */}
                <path d="M48 196 L78 196" stroke="#3b82f6" strokeWidth="1.5" />
                <polygon points="78,196 73,193 73,199" fill="#3b82f6" />
                <path d="M48 196 L48 170" stroke="#3b82f6" strokeWidth="1.5" />
                <polygon points="48,170 45,175 51,175" fill="#3b82f6" />
                <text x="80" y="199" fontSize="9" fill="#3b82f6" fontFamily="Inter, system-ui, sans-serif" fontWeight="700">X</text>
                <text x="40" y="168" fontSize="9" fill="#3b82f6" fontFamily="Inter, system-ui, sans-serif" fontWeight="700">Y</text>
              </svg>
              <p className="object-demo-note">Stick the marker on the top surface. Fixed camera reads X, Y, and rotation (θ).</p>
            </div>
          </div>
        </section>

        {settingsOpen && (
          <div className="marker-modal" role="dialog" aria-modal="true" aria-label="Settings">
            <button type="button" className="marker-modal-backdrop" aria-label="Close" onClick={() => setSettingsOpen(false)} />
            <div className="settings-card">
              <div className="marker-modal-head">
                <strong>Settings</strong>
                <button type="button" className="btn btn-secondary" onClick={() => setSettingsOpen(false)}>Close</button>
              </div>

              <label className="setting-row">
                <span>Scan speed (samples/sec)</span>
                <div className="setting-control">
                  <input type="range" min="5" max="30" step="1" value={settings.scanFps}
                    onChange={(e) => setSettings((s) => ({ ...s, scanFps: Number(e.target.value) }))} />
                  <strong>{settings.scanFps} fps</strong>
                </div>
              </label>

              <label className="setting-row">
                <span>Marker type</span>
                <select value={settings.markerType} onChange={(e) => setSettings((s) => ({ ...s, markerType: e.target.value }))}>
                  <option value="auto">Auto (ArUco + QR)</option>
                  <option value="aruco">ArUco marker only</option>
                  <option value="qr">QR code only</option>
                </select>
              </label>

              <label className="setting-row">
                <span>ArUco dictionary</span>
                <select value={settings.arucoDict} onChange={(e) => setSettings((s) => ({ ...s, arucoDict: e.target.value }))}>
                  <option value="ARUCO_MIP_36h12">ARUCO_MIP_36h12 (36-bit, recommended)</option>
                  <option value="ARUCO">ARUCO (original)</option>
                </select>
              </label>

              <label className="setting-row">
                <span>Accuracy</span>
                <select value={settings.accuracy} onChange={(e) => setSettings((s) => ({ ...s, accuracy: e.target.value }))}>
                  <option value="high">High (sub-pixel + smoothing)</option>
                  <option value="balanced">Balanced</option>
                  <option value="fast">Fast (less smoothing)</option>
                </select>
              </label>

              <label className="setting-row">
                <span>Smoothing</span>
                <div className="setting-control">
                  <input type="range" min="0" max="0.8" step="0.05" value={settings.smoothing}
                    onChange={(e) => setSettings((s) => ({ ...s, smoothing: Number(e.target.value) }))} />
                  <strong>{settings.smoothing.toFixed(2)}</strong>
                </div>
              </label>

              <label className="setting-row setting-toggle">
                <span>Show trail</span>
                <input type="checkbox" checked={settings.showTrail}
                  onChange={(e) => setSettings((s) => ({ ...s, showTrail: e.target.checked }))} />
              </label>

              <label className="setting-row setting-toggle">
                <span>Show labels on video</span>
                <input type="checkbox" checked={settings.showLabels}
                  onChange={(e) => setSettings((s) => ({ ...s, showLabels: e.target.checked }))} />
              </label>

              <p className="settings-note">Higher fps = faster tracking but more CPU. High accuracy uses sub-pixel corner refinement for precise X/Y/rotation.</p>
            </div>
          </div>
        )}

        {focusedMarker && qrImages[focusedMarker] && (
          <div className="marker-modal" role="dialog" aria-modal="true" aria-label={`Marker ${focusedMarker}`}>
            <button
              type="button"
              className="marker-modal-backdrop"
              aria-label="Close"
              onClick={() => setFocusedMarker(null)}
            />
            <div className="marker-modal-card">
              <div className="marker-modal-head">
                <strong>{focusedMarker}</strong>
                <button type="button" className="btn btn-secondary" onClick={() => setFocusedMarker(null)}>
                  Close
                </button>
              </div>
              <img
                src={qrImages[focusedMarker]}
                alt={`QR code ${focusedMarker} enlarged`}
                className="marker-modal-img"
              />
              <p>ArUco MIP 36h12 marker (ID 0) · 8×8 modules · show this full-screen for far-distance scanning.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}






