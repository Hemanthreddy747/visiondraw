import { useCallback, useEffect, useRef, useState } from 'react'
import { navigate } from './router'
import { detectMiniQrMarkers } from './miniQrDetect'
import DetectionSettings from './DetectionSettingsModal'
import CameraPicker from './CameraPicker'
import { applyCameraZoom, cameraRestartKey, cameraVideoConstraints, loadCameraSettings, readCameraCapabilities, saveCameraSettings } from './cameraSettings'
import { clampRoi, detectorOptions, loadDetectionSettings, saveDetectionSettings } from './detectionSettings'

const LOST_GRACE_MS = 90

function markerAngleDegFromCorners(corners, rotationK) {
  const [tl, tr, , bl] = corners
  let a
  let b
  switch (rotationK) {
    case 0: a = tl; b = tr; break
    case 1: a = bl; b = tl; break
    case 2: a = tr; b = tl; break
    default: a = tl; b = bl; break
  }
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
}

function smoothAngleDeg(prev, next, alpha) {
  if (prev == null || !Number.isFinite(prev)) return next
  let delta = ((next - prev + 540) % 360) - 180
  return prev + delta * (1 - alpha)
}

function CameraIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  )
}

function cameraErrorMessage(err) {
  if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in your browser settings and try again.'
  }
  if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
    return 'No camera was found on this device.'
  }
  if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
    return 'The camera is already in use by another app or tab.'
  }
  if (err?.name === 'OverconstrainedError' || err?.name === 'ConstraintNotSatisfiedError') {
    return 'That camera or resolution could not be opened by this browser. Choose another camera or a lower resolution.'
  }
  return 'Could not start the camera. Please try again.'
}

function normalizeBaseUrl(value) {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  return withScheme.replace(/\/+$/, '')
}

async function postLed(baseUrl, on) {
  const base = normalizeBaseUrl(baseUrl)
  if (!base) throw new Error('Set the ESP32-CAM address first.')
  const url = `${base}/led?on=${on ? 1 : 0}`
  const res = await fetch(url, { method: 'GET', mode: 'cors', cache: 'no-store' })
  if (!res.ok) throw new Error(`ESP32 responded with ${res.status}`)
  return res
}

export default function EspCam() {
  const videoRef = useRef(null)
  const overlayRef = useRef(null)
  const streamRef = useRef(null)
  const sampleCanvasRef = useRef(null)
  const rafRef = useRef(null)
  const startSeqRef = useRef(0)
  const inFlightRef = useRef(false)
  const lastSampleRef = useRef(0)
  const lastSeenPenRef = useRef(0)
  const penDetectedRef = useRef(false)
  const lastUiUpdateRef = useRef(0)
  const inTargetRef = useRef(false)
  const pulsingRef = useRef(false)
  const scanPausedRef = useRef(false)
  const pulseTimersRef = useRef([])
  const ledWantedRef = useRef(false)
  const ledSentRef = useRef(null)
  const ledBusyRef = useRef(false)
  const espBaseRef = useRef('http://192.168.4.1')
  const autoLedRef = useRef(true)
  const syncLedRef = useRef(null)

  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [espBase, setEspBase] = useState('http://192.168.4.1')
  const [espStatus, setEspStatus] = useState('disconnected') // disconnected | sending | on | off | error
  const [espNote, setEspNote] = useState('Not connected. Connect your laptop to the ESP32-CAM WiFi, then use its IP (default 192.168.4.1).')
  const [penDetected, setPenDetected] = useState(false)
  const [lastSeenAt, setLastSeenAt] = useState(null)
  const [autoLed, setAutoLed] = useState(true)
  const [ledWanted, setLedWantedState] = useState(false)
  const [debug, setDebug] = useState({ candidateCount: 0, detections: 0, pen: false, inTarget: false, w: 0, h: 0, decodedValues: '', angleDeg: null, x: null, y: null })
  const [videoAspect, setVideoAspect] = useState(null)
  const [settings, setSettings] = useState(loadDetectionSettings)
  const settingsRef = useRef(settings)
  const [cameraSettings, setCameraSettings] = useState(loadCameraSettings)
  const cameraSettingsRef = useRef(cameraSettings)
  const [cameraCaps, setCameraCaps] = useState(null)
  const statusRef = useRef(status)

  useEffect(() => { espBaseRef.current = espBase }, [espBase])
  useEffect(() => { autoLedRef.current = autoLed }, [autoLed])
  useEffect(() => { statusRef.current = status }, [status])
  useEffect(() => {
    settingsRef.current = settings
    saveDetectionSettings(settings)
  }, [settings])

  const handleSettingsChange = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])
  const handleSettingsReset = useCallback((next) => {
    setSettings(next)
  }, [])
  const handleCameraChange = useCallback((patch) => {
    setCameraSettings((prev) => ({ ...prev, ...patch }))
  }, [])

  const syncLed = useCallback(async (wanted, reason = '') => {
    const base = espBaseRef.current
    if (!normalizeBaseUrl(base)) {
      setEspStatus('error')
      setEspNote('Enter the ESP32-CAM base URL (for example http://192.168.4.1).')
      return
    }
    if (ledBusyRef.current) return
    if (ledSentRef.current === wanted) return
    ledBusyRef.current = true
    setEspStatus('sending')
    try {
      await postLed(base, wanted)
      ledSentRef.current = wanted
      setEspStatus(wanted ? 'on' : 'off')
      setEspNote(wanted ? `LED ON (GPIO 4)${reason ? ` - ${reason}` : ''}` : `LED OFF${reason ? ` - ${reason}` : ''}`)
    } catch (err) {
      ledSentRef.current = null
      setEspStatus('error')
      const msg = err instanceof Error ? err.message : 'Could not reach ESP32-CAM.'
      setEspNote(
        `${msg}. Make sure the laptop is connected to the ESP32-CAM WiFi and the address is correct. ` +
        `If this page is served over HTTPS, the browser may block HTTP requests to the ESP32 (use local http://localhost).`,
      )
    } finally {
      ledBusyRef.current = false
      // If desired state changed while request was in flight, follow up immediately.
      if (ledWantedRef.current !== wanted) {
        const next = ledWantedRef.current
        void syncLedRef.current?.(next, 'sync')
      }
    }
  }, [])

  useEffect(() => { syncLedRef.current = syncLed }, [syncLed])

  const setLedWanted = useCallback((wanted, reason) => {
    if (ledWantedRef.current !== wanted) {
      ledWantedRef.current = wanted
      setLedWantedState(wanted)
    }
    void syncLed(wanted, reason)
  }, [syncLed])

  const clearPulse = useCallback(() => {
    pulseTimersRef.current.forEach((id) => clearTimeout(id))
    pulseTimersRef.current = []
    pulsingRef.current = false
    scanPausedRef.current = false
  }, [])

  // LED on for ledGlowMs; scanning resumes rescanDelayMs after LED glow starts.
  const startPulse = useCallback(() => {
    clearPulse()
    const { ledGlowMs, rescanDelayMs } = settingsRef.current
    pulsingRef.current = true
    scanPausedRef.current = true
    if (ledWantedRef.current !== true) {
      ledWantedRef.current = true
      setLedWantedState(true)
    }
    void syncLed(true, 'pen QR in circle')

    const resumeTimer = setTimeout(() => {
      scanPausedRef.current = false
      pulseTimersRef.current = pulseTimersRef.current.filter((id) => id !== resumeTimer)
    }, rescanDelayMs)

    const offTimer = setTimeout(() => {
      pulseTimersRef.current = []
      if (autoLedRef.current) {
        if (ledWantedRef.current !== false) {
          ledWantedRef.current = false
          setLedWantedState(false)
        }
        void syncLed(false, 'pulse complete')
      }
      pulsingRef.current = false
    }, ledGlowMs)

    pulseTimersRef.current = [resumeTimer, offTimer]
  }, [clearPulse, syncLed])

  const stopCamera = useCallback(() => {
    startSeqRef.current += 1
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
    if (overlayRef.current) {
      overlayRef.current._penBox = null
      overlayRef.current._penCenterVideo = null
      overlayRef.current._penVelocityVideo = null
    }
    inFlightRef.current = false
    lastSeenPenRef.current = 0
    penDetectedRef.current = false
    inTargetRef.current = false
    clearPulse()
    setPenDetected(false)
    setVideoAspect(null)
    setCameraCaps(null)
    setStatus('idle')
  }, [clearPulse])

  const startCamera = useCallback(async () => {
    const seq = ++startSeqRef.current
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError(
        `Camera access needs a secure context (HTTPS or localhost). You are on "${window.location.origin}". Open this page on localhost or over HTTPS.`,
      )
      setStatus('error')
      return
    }
    setError('')
    setStatus('starting')
    try {
      let stream
      try {
        const video = cameraVideoConstraints(cameraSettingsRef.current, settingsRef.current)
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false })
      } catch (err) {
        // Only relax resolution constraints for the default camera; never silently
        // switch a user-chosen camera back to the default rear camera.
        if (err?.name === 'OverconstrainedError' && !cameraSettingsRef.current.deviceId) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: cameraSettingsRef.current.facing } },
            audio: false,
          })
        } else {
          throw err
        }
      }
      if (seq !== startSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const video = videoRef.current
      if (!video) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      video.srcObject = stream
      await video.play()
      if (seq !== startSeqRef.current) return
      const track = stream.getVideoTracks()[0]
      const wantedZoom = cameraSettingsRef.current.zoom
      void applyCameraZoom(track, wantedZoom).then((applied) => {
        const next = readCameraCapabilities(track)
        next.zoomFailed = wantedZoom != null && applied == null
        setCameraCaps(next)
      })
      if (video.videoWidth && video.videoHeight) {
        setVideoAspect(video.videoWidth / video.videoHeight)
      }
      setStatus('live')

      const render = () => {
        const overlay = overlayRef.current
        const v = videoRef.current
        if (overlay && v && v.videoWidth && v.videoHeight) {
          const videoRect = v.getBoundingClientRect()
          const overlayRect = overlay.getBoundingClientRect()
          const dpr = window.devicePixelRatio || 1
          const w = Math.round(overlayRect.width * dpr)
          const h = Math.round(overlayRect.height * dpr)
          if (!w || !h || !videoRect.width || !videoRect.height) return
          if (overlay.width !== w || overlay.height !== h) {
            overlay.width = w
            overlay.height = h
          }
          const ctx = overlay.getContext('2d')
          ctx.clearRect(0, 0, w, h)

          // Uniform (true-scale) mapping from native video pixels to overlay pixels.
          // Handles any letterbox offset and never mirrors or stretches the footage.
          const scale = Math.min(
            (videoRect.width * dpr) / v.videoWidth,
            (videoRect.height * dpr) / v.videoHeight,
          )
          const offsetX = (videoRect.left - overlayRect.left) * dpr + (videoRect.width * dpr - v.videoWidth * scale) / 2
          const offsetY = (videoRect.top - overlayRect.top) * dpr + (videoRect.height * dpr - v.videoHeight * scale) / 2
          const toX = (x) => offsetX + x * scale
          const toY = (y) => offsetY + y * scale

          // Target circle: LED glows only when pen QR center is inside this circle.
          // Derived in video coordinates to match the detection target exactly.
          const target = {
            x: toX(v.videoWidth * 0.5),
            y: toY(v.videoHeight * 0.5),
            r: Math.min(v.videoWidth, v.videoHeight) * 0.16 * scale,
          }
          overlay._targetCircle = target
          const det = overlay._penBox
          const inside = Boolean(det && det.inTarget)

          ctx.save()
          ctx.strokeStyle = inside ? '#22c55e' : 'rgba(255,255,255,0.92)'
          ctx.lineWidth = 3 * dpr
          ctx.setLineDash([10 * dpr, 8 * dpr])
          ctx.beginPath()
          ctx.arc(target.x, target.y, target.r, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.fillStyle = inside ? 'rgba(34,197,94,0.12)' : 'rgba(255,255,255,0.05)'
          ctx.fill()
          ctx.strokeStyle = inside ? '#22c55e' : 'rgba(255,255,255,0.85)'
          ctx.lineWidth = 2 * dpr
          ctx.beginPath()
          ctx.moveTo(target.x - 10 * dpr, target.y)
          ctx.lineTo(target.x + 10 * dpr, target.y)
          ctx.moveTo(target.x, target.y - 10 * dpr)
          ctx.lineTo(target.x, target.y + 10 * dpr)
          ctx.stroke()
          ctx.restore()

          if (det) {
            ctx.save()
            ctx.strokeStyle = inside ? '#22c55e' : '#f59e0b'
            ctx.lineWidth = 3 * dpr
            ctx.shadowColor = inside ? '#22c55e' : '#f59e0b'
            ctx.shadowBlur = 18 * dpr
            ctx.beginPath()
            det.corners.forEach((p, i) => {
              const x = toX(p.x)
              const y = toY(p.y)
              if (i === 0) ctx.moveTo(x, y)
              else ctx.lineTo(x, y)
            })
            ctx.closePath()
            ctx.stroke()
            // Center point
            ctx.fillStyle = inside ? '#22c55e' : '#f59e0b'
            ctx.beginPath()
            ctx.arc(toX(det.center.x), toY(det.center.y), 4 * dpr, 0, Math.PI * 2)
            ctx.fill()
            // Rotation arrow (shows QR orientation)
            if (Number.isFinite(det.angleDeg)) {
              const a = (det.angleDeg * Math.PI) / 180
              const len = Math.max(18 * dpr, det.borderPx * scale * 0.55)
              const cx = toX(det.center.x)
              const cy = toY(det.center.y)
              const ex = cx + Math.cos(a) * len
              const ey = cy + Math.sin(a) * len
              ctx.strokeStyle = '#38bdf8'
              ctx.fillStyle = '#38bdf8'
              ctx.lineWidth = 2.5 * dpr
              ctx.beginPath()
              ctx.moveTo(cx, cy)
              ctx.lineTo(ex, ey)
              ctx.stroke()
              const ah = 8 * dpr
              ctx.beginPath()
              ctx.moveTo(ex, ey)
              ctx.lineTo(ex - Math.cos(a - 0.45) * ah, ey - Math.sin(a - 0.45) * ah)
              ctx.lineTo(ex - Math.cos(a + 0.45) * ah, ey - Math.sin(a + 0.45) * ah)
              ctx.closePath()
              ctx.fill()
            }
            ctx.restore()
          }
        }
      }

      const detect = async () => {
        if (inFlightRef.current || scanPausedRef.current) return
        const v = videoRef.current
        if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return
        inFlightRef.current = true
        try {
          const s = settingsRef.current
          const overlay = overlayRef.current
          const nowMs = performance.now()
          const target = { x: v.videoWidth * 0.5, y: v.videoHeight * 0.5, r: Math.min(v.videoWidth, v.videoHeight) * 0.16 }

          // Fast ROI: keep scanning around the last known pen area (next scans stay local).
          // Only fall back to a full-frame scan after the pen has been missing long enough.
          let roi = null
          const lastCenter = overlay?._penCenterVideo
          const lastVel = overlay?._penVelocityVideo || { x: 0, y: 0 }
          const seenAgo = lastSeenPenRef.current > 0 ? nowMs - lastSeenPenRef.current : Infinity
          if (
            s.roiEnabled &&
            s.roiScale < 1 &&
            lastCenter &&
            seenAgo < s.fullScanOnLostMs
          ) {
            const predicted = {
              x: lastCenter.x + lastVel.x * Math.min(seenAgo, 120),
              y: lastCenter.y + lastVel.y * Math.min(seenAgo, 120),
            }
            const ageBoost = Math.min(1, seenAgo / Math.max(1, s.fullScanOnLostMs))
            const baseRoi = Math.max(s.roiScale * Math.min(v.videoWidth, v.videoHeight), Math.min(v.videoWidth, v.videoHeight) * 0.3)
            const roiSize = Math.min(Math.max(v.videoWidth, v.videoHeight), baseRoi * (1 + ageBoost * 0.8))
            roi = clampRoi(predicted, roiSize, v.videoWidth, v.videoHeight)
          }
          const src = roi || { x: 0, y: 0, w: v.videoWidth, h: v.videoHeight }

          if (!sampleCanvasRef.current) sampleCanvasRef.current = document.createElement('canvas')
          const canvas = sampleCanvasRef.current
          const effWidth = Math.min(1600, Math.round(s.sampleWidth * s.smallQrZoom))
          const scale = Math.min(1, effWidth / src.w)
          const cw = Math.max(1, Math.round(src.w * scale))
          const ch = Math.max(1, Math.round(src.h * scale))
          if (s.reuseCanvas) {
            if (canvas.width !== cw) canvas.width = cw
            if (canvas.height !== ch) canvas.height = ch
          } else {
            canvas.width = cw
            canvas.height = ch
          }
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          ctx.drawImage(v, src.x, src.y, src.w, src.h, 0, 0, cw, ch)
          const imageData = ctx.getImageData(0, 0, cw, ch)
          const { detections, candidateCount } = detectMiniQrMarkers(imageData, {
            ...detectorOptions(s),
            minContrast: 25,
          })
          const invScale = 1 / scale
          const toVideo = (p) => ({ x: src.x + p.x * invScale, y: src.y + p.y * invScale })
          const pen = detections.find((d) => d.isPen || d.value === 'P')

          // Target circle in VIDEO coordinates (same proportions as render circle).
          const penCenterVideo = pen ? toVideo(pen.centerPx) : null
          const inTarget = Boolean(penCenterVideo && Math.hypot(penCenterVideo.x - target.x, penCenterVideo.y - target.y) <= target.r)
          inTargetRef.current = inTarget

          // Throttle React UI updates; keep detection + LED loop fast.
          if (nowMs - lastUiUpdateRef.current > 200) {
            lastUiUpdateRef.current = nowMs
            const decodedValues = detections.map((d) => d.value).join(',')
            const angleDeg = overlay?._penBox?.angleDeg ?? null
            const center = penCenterVideo || overlay?._penCenterVideo || null
            const dbg = {
              candidateCount,
              detections: detections.length,
              pen: Boolean(pen),
              inTarget,
              w: canvas.width,
              h: canvas.height,
              decodedValues,
              angleDeg,
              x: center ? Math.round(center.x) : null,
              y: center ? Math.round(center.y) : null,
            }
            if (overlay) overlay._debug = dbg
            setDebug(dbg)
            if (pen) setLastSeenAt(new Date())
          } else if (overlay) {
            const dbg = overlay._debug || (overlay._debug = { candidateCount: 0, detections: 0, pen: false, inTarget: false, w: canvas.width, h: canvas.height, decodedValues: '', angleDeg: null, x: null, y: null })
            dbg.candidateCount = candidateCount
            dbg.detections = detections.length
            dbg.pen = Boolean(pen)
            dbg.inTarget = inTarget
            dbg.w = canvas.width
            dbg.h = canvas.height
            dbg.angleDeg = overlay._penBox?.angleDeg ?? null
            const c = penCenterVideo || overlay._penCenterVideo
            dbg.x = c ? Math.round(c.x) : null
            dbg.y = c ? Math.round(c.y) : null
          }

          if (pen) {
            if (overlay) {
              const prevCenter = overlay._penCenterVideo
              const dt = Math.max(1, nowMs - lastSeenPenRef.current)
              if (prevCenter && lastSeenPenRef.current > 0) {
                const vx = (penCenterVideo.x - prevCenter.x) / dt
                const vy = (penCenterVideo.y - prevCenter.y) / dt
                const prevV = overlay._penVelocityVideo || { x: 0, y: 0 }
                overlay._penVelocityVideo = { x: prevV.x * 0.6 + vx * 0.4, y: prevV.y * 0.6 + vy * 0.4 }
              } else {
                overlay._penVelocityVideo = { x: 0, y: 0 }
              }
              const rawCorners = pen.corners.map(toVideo)
              const prevBox = overlay._penBox
              const smooth = prevBox && prevBox.corners?.length === 4 ? 0.35 : 0
              const corners = smooth
                ? rawCorners.map((p, i) => ({
                    x: prevBox.corners[i].x * smooth + p.x * (1 - smooth),
                    y: prevBox.corners[i].y * smooth + p.y * (1 - smooth),
                  }))
                : rawCorners
              const rawAngle = markerAngleDegFromCorners(corners, pen.rotationK)
              const angleDeg = smoothAngleDeg(prevBox?.angleDeg, rawAngle, smooth)
              const borderPx =
                corners.reduce((sum, c, i) => {
                  const n = corners[(i + 1) % 4]
                  return sum + Math.hypot(n.x - c.x, n.y - c.y)
                }, 0) / 4
              overlay._penBox = { corners, inTarget, center: penCenterVideo, angleDeg, borderPx }
              overlay._penCenterVideo = penCenterVideo
            }
            lastSeenPenRef.current = nowMs
            if (!penDetectedRef.current) {
              penDetectedRef.current = true
              setPenDetected(true)
            }
            if (autoLedRef.current && !pulsingRef.current) {
              // Pulse LED when pen QR is inside the circle, using settings-driven durations.
              if (inTarget) {
                startPulse()
              } else if (ledSentRef.current !== false) {
                setLedWanted(false, 'pen QR outside circle')
              } else {
                ledWantedRef.current = false
                setLedWantedState(false)
              }
            }
          } else {
            if (overlay) {
              overlay._penBox = null
              // Keep last known position so the next scan stays around the same area.
              // Decay velocity so a missed frame doesn't push the ROI away.
              if (overlay._penVelocityVideo) {
                overlay._penVelocityVideo = { x: overlay._penVelocityVideo.x * 0.4, y: overlay._penVelocityVideo.y * 0.4 }
              }
            }
            const since = nowMs - lastSeenPenRef.current
            if (lastSeenPenRef.current > 0 && since > LOST_GRACE_MS) {
              if (penDetectedRef.current) {
                penDetectedRef.current = false
                setPenDetected(false)
              }
              if (autoLedRef.current && !pulsingRef.current) {
                if (ledWantedRef.current !== false) {
                  ledWantedRef.current = false
                  setLedWantedState(false)
                }
                if (ledSentRef.current !== false) void syncLed(false, 'pen QR lost')
              }
            } else if (lastSeenPenRef.current === 0 && penDetectedRef.current) {
              penDetectedRef.current = false
              setPenDetected(false)
            }
          }
        } catch {
          // ignore bad frame
        } finally {
          inFlightRef.current = false
        }
      }

      const loop = async (now) => {
        if (seq !== startSeqRef.current || !streamRef.current) return
        if (!inFlightRef.current && !scanPausedRef.current && now - lastSampleRef.current >= settingsRef.current.detectIntervalMs) {
          lastSampleRef.current = now
          void detect() // don't block the render loop on detection
        }
        render()
        rafRef.current = requestAnimationFrame(loop)
      }
      rafRef.current = requestAnimationFrame(loop)
    } catch (err) {
      if (seq !== startSeqRef.current) return
      stopCamera()
      setError(cameraErrorMessage(err))
      setStatus('error')
    }
  }, [setLedWanted, startPulse, stopCamera, syncLed])

  useEffect(() => () => {
    stopCamera()
  }, [stopCamera])

  // Restart the stream immediately when a different camera or resolution is chosen.
  const startCameraRef = useRef(startCamera)
  useEffect(() => { startCameraRef.current = startCamera }, [startCamera])
  const cameraKeyRef = useRef(cameraRestartKey(cameraSettings))
  useEffect(() => {
    cameraSettingsRef.current = cameraSettings
    saveCameraSettings(cameraSettings)
    const key = cameraRestartKey(cameraSettings)
    if (key !== cameraKeyRef.current) {
      cameraKeyRef.current = key
      if (statusRef.current === 'live') {
        stopCamera()
        startCameraRef.current()
      }
    } else {
      const track = streamRef.current?.getVideoTracks?.()[0]
      void applyCameraZoom(track, cameraSettings.zoom).then((applied) => {
        const next = readCameraCapabilities(track)
        next.zoomFailed = cameraSettings.zoom != null && applied == null
        setCameraCaps(next)
      })
    }
  }, [cameraSettings, stopCamera])

  // When auto mode is turned on, sync LED to whether the pen QR is inside the circle.
  useEffect(() => {
    if (!autoLed || pulsingRef.current) return
    if (penDetectedRef.current && inTargetRef.current) startPulse()
    else setLedWanted(false, 'auto mode enabled')
  }, [autoLed, setLedWanted, startPulse])

  const handleManualLed = async (on) => {
    setAutoLed(false)
    clearPulse()
    setLedWanted(on, 'manual')
  }

  const isLive = status === 'live'

  return (
    <div className="draw-page">
      <header className="header">
        <div className="container">
          <nav className="nav" aria-label="Main navigation">
            <a className="brand" href="#/" onClick={(e) => { e.preventDefault(); navigate('/') }}>
              <span className="brand-mark" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path d="M6 17.5C8 10.5 11.5 6.5 19 4.5C16.8 12.5 13.2 16.5 6 17.5Z" fill="white" />
                  <circle cx="17" cy="6.5" r="1.8" fill="white" />
                </svg>
              </span>
              VisionDraw
            </a>
            <div className="nav-links">
              <a href="#/" onClick={(e) => { e.preventDefault(); navigate('/') }}>Home</a>
              <a href="#/draw" onClick={(e) => { e.preventDefault(); navigate('/draw') }}>Draw</a>
              <a href="#/esp-cam" className="nav-active" aria-current="page">ESP32 Cam</a>
            </div>
            <div className="nav-actions">
              <a className="btn btn-primary" href="#/" onClick={(e) => { e.preventDefault(); navigate('/') }}>Back to home</a>
            </div>
          </nav>
        </div>
      </header>

      <main className="draw-live-main">
        <div
          className={`camera-stage${isLive ? ' live' : ''}`}
          style={isLive && videoAspect ? { '--video-aspect': String(videoAspect) } : undefined}
        >
          <video
            ref={videoRef}
            className="live-feed"
            playsInline
            muted
            autoPlay
            aria-label="Live camera footage"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth && v.videoHeight) setVideoAspect(v.videoWidth / v.videoHeight)
            }}
          />
          <canvas ref={overlayRef} className="scan-overlay" aria-hidden="true" />
          <DetectionSettings
            settings={settings}
            onChange={handleSettingsChange}
            onReset={handleSettingsReset}
          />
          {!isLive && (
            <div className="camera-placeholder">
              <CameraIcon />
              <h1>{status === 'starting' ? 'Opening camera...' : 'ESP32-CAM LED control'}</h1>
              <p>
                {status === 'starting'
                  ? 'Allow camera access when your browser asks.'
                  : 'Place the pen QR code inside the target circle to turn the ESP32-CAM onboard white LED (GPIO 4) on.'}
              </p>
              {status !== 'starting' && (
                <button type="button" className="btn btn-primary btn-lg" onClick={startCamera}>
                  Enable camera
                </button>
              )}
            </div>
          )}
        </div>

        {error && <p className="draw-error" role="alert">{error}</p>}

        <CameraPicker
          settings={cameraSettings}
          onChange={handleCameraChange}
          active={isLive}
          caps={cameraCaps}
        />

        <section className="draw-controls" aria-label="ESP32 controls" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          <div className="control-card">
            <div className="control-head">
              <h2>ESP32-CAM connection</h2>
              <span className={`esp-status-pill esp-status-${espStatus}`}>
                {espStatus === 'on' ? 'LED ON' : espStatus === 'off' ? 'LED OFF' : espStatus === 'sending' ? 'Sending...' : espStatus === 'error' ? 'Error' : 'Disconnected'}
              </span>
            </div>
            <div className="esp-form">
              <label className="esp-field">
                <span>ESP32-CAM base URL</span>
                <input
                  type="text"
                  value={espBase}
                  onChange={(e) => { setEspBase(e.target.value); ledSentRef.current = null; }}
                  placeholder="http://192.168.4.1"
                  spellCheck={false}
                />
              </label>
              <p className="control-hint">
                Connect this laptop to the ESP32-CAM WiFi access point (name starts with <code>VisionDraw-ESP32</code>), then keep the default address <code>http://192.168.4.1</code>.
              </p>
              <div className="dot-actions">
                <button type="button" className="btn btn-secondary" onClick={() => { ledSentRef.current = null; syncLed(ledWantedRef.current, 'test'); }} disabled={status === 'starting'}>
                  Test / reconnect
                </button>
                <button type="button" className="btn btn-primary" onClick={() => handleManualLed(true)}>LED ON</button>
                <button type="button" className="btn btn-secondary" onClick={() => handleManualLed(false)}>LED OFF</button>
              </div>
              <p className="control-hint" aria-live="polite"><strong>Status:</strong> {espNote}</p>
            </div>
          </div>

          <div className="control-card">
            <div className="control-head">
              <h2>Pen QR detection</h2>
            </div>
            <div className="guidance-settings">
              <label className="control-check">
                <input type="checkbox" checked={autoLed} onChange={(e) => setAutoLed(e.target.checked)} />
                Auto LED (on only when pen QR is inside the circle)
              </label>
              <div className="dot-stats">
                <span>Camera: <strong>{status}</strong></span>
                <span>Pen QR: <strong style={{ color: penDetected ? '#16a34a' : undefined }}>{penDetected ? (debug.inTarget ? 'IN CIRCLE' : 'outside circle') : 'not visible'}</strong></span>
                <span>LED wanted: <strong>{ledWanted ? 'ON' : 'OFF'}</strong></span>
              </div>
              <p className="control-hint">
                {lastSeenAt ? `Last seen: ${lastSeenAt.toLocaleTimeString()}` : 'Show the VisionDraw pen QR marker (ID P) to the camera.'}
              </p>
              <p className="control-hint">
                Place the pen QR <strong>inside the white circle</strong> on the camera view to turn the LED on.
              </p>
              <p className="control-hint">
                Debug: candidates=<strong>{debug.candidateCount}</strong>, decoded=<strong>{debug.detections}</strong>, seen=[<strong>{debug.decodedValues || '-'}</strong>], pen=<strong>{debug.pen ? 'YES' : 'no'}</strong>, inCircle=<strong>{debug.inTarget ? 'YES' : 'no'}</strong>, x=<strong>{debug.x ?? '-'}</strong>, y=<strong>{debug.y ?? '-'}</strong>, angle=<strong>{debug.angleDeg != null ? `${debug.angleDeg.toFixed(1)}°` : '-'}</strong>, sample={debug.w}x{debug.h}.
              </p>
              <div className="dot-actions">
                <button type="button" className="btn btn-primary" onClick={startCamera} disabled={status === 'live' || status === 'starting'}>Start camera</button>
                <button type="button" className="btn btn-secondary" onClick={stopCamera} disabled={status !== 'live' && status !== 'starting'}>Stop camera</button>
              </div>
              <p className="control-hint">
                Tip: use good lighting and keep the pen QR flat. You can print/download the pen marker from the <a href="#/draw" onClick={(e) => { e.preventDefault(); navigate('/draw') }} style={{ color: 'var(--accent)', fontWeight: 600 }}>Draw page</a>.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
