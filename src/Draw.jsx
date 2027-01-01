import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { navigate } from './router'
import {
  CALIB_CROSS_MM,
  DOT_DIAMETER_MM,
  PEN_QR_MM,
  PEN_QR_TILE_MM,
  PEN_MARKER,
  REF_MARKERS,
  SHEET_MM,
  WALL_QR_MM,
  WALL_QR_TILE_MM,
  buildDotGrid,
  cellCenterMm,
  downloadFile,
  downloadSvgAsA4Pdf,
  downloadSvgString,
  drawDotPreview,
  generatePenQrSvg,
  generatePrintSheetSvg,
  generateStickerSheetSvg,
  generateWallQrSvg,
  snapToCell,
  svgToPngDataUrl,
} from './dotSheet'
import { detectMiniQrMarkers, markerAngleDeg } from './miniQrDetect'
import { applyHomography, invertHomography, localMmPerPixel, rotatePoint, smoothAngle, smoothPoint, solveHomography } from './geometry'
import DetectionSettings from './DetectionSettingsModal'
import CameraPicker from './CameraPicker'
import { applyCameraZoom, cameraRestartKey, cameraVideoConstraints, loadCameraSettings, readCameraCapabilities, saveCameraSettings } from './cameraSettings'
import { clampRoi, detectorOptions, loadDetectionSettings, saveDetectionSettings } from './detectionSettings'

const FOCUS_DEBOUNCE_MS = 90
const MESH_DIVS = 5

function CameraIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  )
}

function FocusIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function RangeRow({ label, value, min, max, step, onChange, display, disabled = false }) {
  return (
    <label className="control-range">
      <span className="control-range-head">
        <span>{label}</span>
        <strong>{display}</strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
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

// Draws one affine-mapped source triangle clipped to its perspective destination triangle.
function drawTriangle(ctx, img, s0, s1, s2, d0, d1, d2) {
  const det = (s0.x - s2.x) * (s1.y - s2.y) - (s1.x - s2.x) * (s0.y - s2.y)
  if (Math.abs(det) < 1e-6) return
  const a = ((d0.x - d2.x) * (s1.y - s2.y) - (d1.x - d2.x) * (s0.y - s2.y)) / det
  const b = ((d0.y - d2.y) * (s1.y - s2.y) - (d1.y - d2.y) * (s0.y - s2.y)) / det
  const c = ((d1.x - d2.x) * (s0.x - s2.x) - (d0.x - d2.x) * (s1.x - s2.x)) / det
  const d = ((d1.y - d2.y) * (s0.x - s2.x) - (d0.y - d2.y) * (s1.x - s2.x)) / det
  const e = d0.x - a * s0.x - c * s0.y
  const f = d0.y - b * s0.x - d * s0.y

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(d0.x, d0.y)
  ctx.lineTo(d1.x, d1.y)
  ctx.lineTo(d2.x, d2.y)
  ctx.closePath()
  ctx.clip()
  ctx.transform(a, b, c, d, e, f)
  ctx.drawImage(img, 0, 0)
  ctx.restore()
}

function renderWarpedPhoto(ctx, img, grid, toOverlay, opacity) {
  const rect = grid.photoRect
  const iw = img.naturalWidth || img.width
  const ih = img.naturalHeight || img.height
  const stepX = rect.widthMm / MESH_DIVS
  const stepY = rect.heightMm / MESH_DIVS

  ctx.save()
  ctx.globalAlpha = opacity
  for (let row = 0; row < MESH_DIVS; row++) {
    for (let col = 0; col < MESH_DIVS; col++) {
      const u0 = col / MESH_DIVS
      const u1 = (col + 1) / MESH_DIVS
      const v0 = row / MESH_DIVS
      const v1 = (row + 1) / MESH_DIVS
      const p00 = toOverlay({ x: rect.xMm + col * stepX, y: rect.yMm + row * stepY })
      const p10 = toOverlay({ x: rect.xMm + (col + 1) * stepX, y: rect.yMm + row * stepY })
      const p11 = toOverlay({ x: rect.xMm + (col + 1) * stepX, y: rect.yMm + (row + 1) * stepY })
      const p01 = toOverlay({ x: rect.xMm + col * stepX, y: rect.yMm + (row + 1) * stepY })
      if (!p00 || !p10 || !p11 || !p01) continue

      const s00 = { x: u0 * iw, y: v0 * ih }
      const s10 = { x: u1 * iw, y: v0 * ih }
      const s11 = { x: u1 * iw, y: v1 * ih }
      const s01 = { x: u0 * iw, y: v1 * ih }
      drawTriangle(ctx, img, s00, s10, s11, p00, p10, p11)
      drawTriangle(ctx, img, s00, s11, s01, p00, p11, p01)
    }
  }
  ctx.restore()
}

export default function Draw() {
  const videoRef = useRef(null)
  const overlayRef = useRef(null)
  const ghostCanvasRef = useRef(null)
  const previewRef = useRef(null)
  const streamRef = useRef(null)
  const sampleCanvasRef = useRef(null)
  const rafRef = useRef(null)
  const focusTimerRef = useRef(null)
  const focusSeqRef = useRef(0)
  const startSeqRef = useRef(0)
  const inFlightRef = useRef(false)
  const lastSampleRef = useRef(0)
  const lastHudRef = useRef(0)

  const homographyRef = useRef(null) // { matrix, inv, rmsMm, maxMm }
  const penRef = useRef(null) // { centerMm, tipMm, angleDeg }
  const guidanceRef = useRef(null) // { col, row, center, isDot, distanceMm, key }
  const visitedRef = useRef(new Set())
  const ghostDirtyRef = useRef(true)
  const calibSamplesRef = useRef([])
  const calibStartRef = useRef(0)
  const detectFnRef = useRef(null)
  const renderFnRef = useRef(null)
  const cropDragRef = useRef(null) // {type, startX,startY, startCrop, boxW, boxH}

  const gridRef = useRef(null)
  const photoImgRef = useRef(null)
  const tipOffsetRef = useRef({ x: 0, y: 0 })
  const calibActiveRef = useRef(false)
  const showGhostRef = useRef(true)
  const ghostOpacityRef = useRef(0.32)

  const [status, setStatus] = useState('starting')
  const [error, setError] = useState('')
  const [resolution, setResolution] = useState(null)
  const [focusMode, setFocusMode] = useState('auto')
  const [focusDistance, setFocusDistance] = useState(0.5)
  const [focusNote, setFocusNote] = useState('')

  const [photo, setPhoto] = useState(null)
  const [crop, setCrop] = useState(null) // {x,y,w,h} in image px
  const [cropMode, setCropMode] = useState(false)
  const [contrast, setContrast] = useState(1.0)
  const [threshold, setThreshold] = useState(140)
  const [dotPitchMm, setDotPitchMm] = useState(10)
  const [dotDiameterMm, setDotDiameterMm] = useState(4)
  const [showGhost, setShowGhost] = useState(true)
  const [ghostOpacity, setGhostOpacity] = useState(0.32)
  const [markerPngs, setMarkerPngs] = useState(null)
  const [tipOffset, setTipOffset] = useState({ x: 0, y: 0 })
  const [calibActive, setCalibActive] = useState(false)
  const [calibNote, setCalibNote] = useState('')
  const [pdfBusy, setPdfBusy] = useState(false)
  const [settings, setSettings] = useState(loadDetectionSettings)
  const settingsRef = useRef(settings)
  const [cameraSettings, setCameraSettings] = useState(loadCameraSettings)
  const cameraSettingsRef = useRef(cameraSettings)
  const [cameraCaps, setCameraCaps] = useState(null)
  const statusRef = useRef(status)
  const handleSettingsChange = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }))
  }, [])
  const handleSettingsReset = useCallback((next) => {
    setSettings(next)
  }, [])
  const handleCameraChange = useCallback((patch) => {
    setCameraSettings((prev) => ({ ...prev, ...patch }))
  }, [])
  const [hud, setHud] = useState({
    refCount: 0,
    rmsMm: null,
    maxMm: null,
    penLocked: false,
    penAngle: null,
    cell: null,
    visitedDots: 0,
    totalDots: 0,
  })

  useEffect(() => { statusRef.current = status }, [status])
  useEffect(() => {
    settingsRef.current = settings
    saveDetectionSettings(settings)
  }, [settings])

  const grid = useMemo(
    () => (photo?.img ? buildDotGrid(photo.img, contrast, threshold, crop, dotPitchMm, dotDiameterMm) : null),
    [photo, contrast, threshold, crop, dotPitchMm, dotDiameterMm],
  )
  const sheetUrl = useMemo(() => {
    if (!grid) return null
    const svg = generatePrintSheetSvg(grid)
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  }, [grid])

  useEffect(() => { gridRef.current = grid; ghostDirtyRef.current = true }, [grid])
  useEffect(() => { photoImgRef.current = photo?.img ?? null; ghostDirtyRef.current = true }, [photo])
  useEffect(() => { tipOffsetRef.current = tipOffset }, [tipOffset])
  useEffect(() => { calibActiveRef.current = calibActive }, [calibActive])
  useEffect(() => { showGhostRef.current = showGhost; ghostDirtyRef.current = true }, [showGhost])
  useEffect(() => { ghostOpacityRef.current = ghostOpacity; ghostDirtyRef.current = true }, [ghostOpacity])
  useEffect(() => { visitedRef.current.clear() }, [photo, contrast, threshold, dotPitchMm, dotDiameterMm, crop])

  useEffect(() => {
    Promise.all(
      MARKER_TILES.map(async (tile) => [tile.key, await svgToPngDataUrl(tile.svg(), 420)]),
    )
      .then((entries) => setMarkerPngs(Object.fromEntries(entries)))
      .catch(() => { })
  }, [])

  useEffect(() => {
    if (previewRef.current && grid) drawDotPreview(previewRef.current, grid)
  }, [grid])

  useEffect(() => () => {
    if (photo?.src) URL.revokeObjectURL(photo.src)
  }, [photo])

  useEffect(() => () => {
    if (sheetUrl) URL.revokeObjectURL(sheetUrl)
  }, [sheetUrl])

  const stopCamera = useCallback(() => {
    startSeqRef.current += 1
    focusSeqRef.current += 1
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current)
      focusTimerRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    homographyRef.current = null
    penRef.current = null
    guidanceRef.current = null
    if (overlayRef.current) {
      const ctx = overlayRef.current.getContext('2d')
      ctx.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height)
    }
    if (ghostCanvasRef.current) {
      const ctx = ghostCanvasRef.current.getContext('2d')
      ctx.clearRect(0, 0, ghostCanvasRef.current.width, ghostCanvasRef.current.height)
    }
    setResolution(null)
    setFocusNote('')
    setCameraCaps(null)
    setStatus('idle')
  }, [])

  const startCamera = useCallback(async (seq = startSeqRef.current) => {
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
        const video = cameraVideoConstraints(cameraSettingsRef.current, settingsRef.current, { width: 1920, height: 1080 })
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
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      const video = videoRef.current
      if (!video) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      streamRef.current = stream
      video.srcObject = stream
      const updateResolution = () => {
        if (video.videoWidth && video.videoHeight) {
          setResolution({ width: video.videoWidth, height: video.videoHeight })
        }
      }
      video.onloadedmetadata = updateResolution
      await video.play()
      if (seq !== startSeqRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      updateResolution()

      const track = stream.getVideoTracks()[0]
      const wantedZoom = cameraSettingsRef.current.zoom
      void applyCameraZoom(track, wantedZoom).then((applied) => {
        const next = readCameraCapabilities(track)
        next.zoomFailed = wantedZoom != null && applied == null
        setCameraCaps(next)
      })
      const caps = typeof track?.getCapabilities === 'function' ? track.getCapabilities() : {}
      const modes = caps.focusMode || []
      const canManualFocus = 'focusDistance' in caps || modes.includes('manual')
      setFocusMode('auto')
      setFocusDistance(0.5)
      setFocusNote(
        canManualFocus
          ? ''
          : 'This camera/browser does not expose manual focus distance — the focus bar may not change sharpness.',
      )

      track?.addEventListener(
        'ended',
        () => {
          if (streamRef.current === stream) stopCamera()
        },
        { once: true },
      )

      homographyRef.current = null
      penRef.current = null
      guidanceRef.current = null
      ghostDirtyRef.current = true
      lastSampleRef.current = 0
      setStatus('live')

      const loop = (now) => {
        if (seq !== startSeqRef.current || !streamRef.current) return
        if (!inFlightRef.current && now - lastSampleRef.current >= settingsRef.current.detectIntervalMs) {
          lastSampleRef.current = now
          detectFnRef.current?.()
        }
        renderFnRef.current?.(now)
        rafRef.current = requestAnimationFrame(loop)
      }
      rafRef.current = requestAnimationFrame(loop)
    } catch (err) {
      if (seq !== startSeqRef.current) return
      stopCamera()
      setError(cameraErrorMessage(err))
      setStatus('error')
    }
  }, [stopCamera])

  const sampleAndDetect = useCallback(async () => {
    if (inFlightRef.current) return
    const video = videoRef.current
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return

    inFlightRef.current = true
    try {
      const s = settingsRef.current
      const frameNow = performance.now()
      // Only narrow to the pen while it is tracked; full frame is needed for wall QRs
      // and to reacquire the pen anywhere on screen after it is lost.
      let roi = null
      if (
        s.roiEnabled &&
        s.roiScale < 1 &&
        homographyRef.current?.inv &&
        penRef.current &&
        frameNow - penRef.current.at < s.fullScanOnLostMs
      ) {
        const penPx = applyHomography(homographyRef.current.inv, penRef.current.centerMm)
        if (penPx) {
          roi = clampRoi(
            penPx,
            Math.max(s.roiScale * Math.min(video.videoWidth, video.videoHeight), Math.min(video.videoWidth, video.videoHeight) * 0.3),
            video.videoWidth,
            video.videoHeight,
          )
        }
      }
      const src = roi || { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight }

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
      ctx.drawImage(video, src.x, src.y, src.w, src.h, 0, 0, cw, ch)
      const imageData = ctx.getImageData(0, 0, cw, ch)
      const { detections } = detectMiniQrMarkers(imageData, {
        ...detectorOptions(s),
        stopOnPen: false, // Draw needs all wall QRs plus the pen
      })
      if (!streamRef.current) return

      const invScale = 1 / scale
      const toVideo = (p) => ({ x: src.x + p.x * invScale, y: src.y + p.y * invScale })
      const fullDetections = detections.map((d) => ({
        ...d,
        corners: d.corners.map(toVideo),
        centerPx: toVideo(d.centerPx),
        borderPx: d.borderPx * invScale,
      }))

      // Keep the best reading for each unique ID; duplicates are usually noise fragments.
      const byValue = new Map()
      for (const d of fullDetections) {
        const prev = byValue.get(d.value)
        if (
          !prev ||
          d.hamming < prev.hamming ||
          (d.hamming === prev.hamming && d.contrast > prev.contrast)
        ) {
          byValue.set(d.value, d)
        }
      }
      const unique = [...byValue.values()]
      const refByValue = new Map(REF_MARKERS.map((m) => [m.value, m]))

      // Labeled least-squares homography from the 8 unique wall QR IDs.
      let pairs = unique
        .filter((d) => !d.isPen && refByValue.has(d.value))
        .map((d) => {
          const ref = refByValue.get(d.value)
          return { x: d.centerPx.x, y: d.centerPx.y, u: ref.xMm, v: ref.yMm, detection: d }
        })
      let solved = pairs.length >= 4 ? solveHomography(pairs) : null
      if (solved && solved.rmsMm <= 12) {
        // Reject anything whose real-world size does not match the printed QR tile.
        const sized = pairs.filter((pair) => {
          const mmPerPx = localMmPerPixel(solved.matrix, pair.centerPx)
          if (!mmPerPx) return false
          const sizeMm = pair.detection.borderPx * mmPerPx
          return Math.abs(sizeMm - WALL_QR_MM) <= WALL_QR_MM * 0.28
        })
        if (sized.length >= 4) {
          pairs = sized
          solved = solveHomography(sized)
        } else {
          solved = null
        }
      } else {
        solved = null
      }

      let homography = homographyRef.current
      if (solved && solved.rmsMm <= 8) {
        const inv = invertHomography(solved.matrix)
        if (inv) {
          homography = { ...solved, inv, refCount: pairs.length }
          homographyRef.current = homography
          ghostDirtyRef.current = true
        }
      }

      // Track the unique pen QR in wall mm; reject wrong physical size (pen sits above sheet).
      let rawPen = null
      if (homography) {
        const penDet = unique.find((d) => d.isPen)
        if (penDet) {
          const mmPerPx = localMmPerPixel(homography.matrix, penDet.centerPx)
          const sizeMm = mmPerPx ? penDet.borderPx * mmPerPx : 0
          if (sizeMm >= PEN_QR_MM * 0.6 && sizeMm <= PEN_QR_MM * 1.5) {
            const centerMm = applyHomography(homography.matrix, penDet.centerPx)
            const angleDeg = markerAngleDeg(penDet, homography.matrix)
            if (centerMm && angleDeg != null) rawPen = { centerMm, angleDeg }
          }
        }
      }
      if (rawPen) {
        const prev = penRef.current
        const centerMm = prev ? smoothPoint(prev.centerMm, rawPen.centerMm, 0.55) : rawPen.centerMm
        const angleDeg = prev ? smoothAngle(prev.angleDeg, rawPen.angleDeg, 0.45) : rawPen.angleDeg
        const offset = rotatePoint(tipOffsetRef.current, angleDeg)
        const tipMm = { x: centerMm.x + offset.x, y: centerMm.y + offset.y }
        penRef.current = { centerMm, tipMm, angleDeg, at: performance.now() }

        if (calibActiveRef.current) {
          calibSamplesRef.current.push({ centerMm: rawPen.centerMm, angleDeg: rawPen.angleDeg })
          if (
            calibSamplesRef.current.length >= 8 ||
            performance.now() - calibStartRef.current > 900
          ) {
            const samples = calibSamplesRef.current
            const offsets = samples.map((s) =>
              rotatePoint(
                { x: CALIB_CROSS_MM.x - s.centerMm.x, y: CALIB_CROSS_MM.y - s.centerMm.y },
                -s.angleDeg,
              ),
            )
            const avg = {
              x: offsets.reduce((sum, p) => sum + p.x, 0) / offsets.length,
              y: offsets.reduce((sum, p) => sum + p.y, 0) / offsets.length,
            }
            const spread =
              offsets.reduce((sum, p) => sum + Math.hypot(p.x - avg.x, p.y - avg.y), 0) /
              offsets.length
            tipOffsetRef.current = avg
            setTipOffset(avg)
            setCalibActive(false)
            calibActiveRef.current = false
            setCalibNote(
              `Calibrated · offset (${avg.x.toFixed(1)}, ${avg.y.toFixed(1)}) mm · spread ${spread.toFixed(1)} mm`,
            )
          }
        }
      } else if (penRef.current && performance.now() - penRef.current.at > 400) {
        penRef.current = null
      }

      // Snap pen tip to the nearest photo dot cell and record visited cells.
      const gridNow = gridRef.current
      const penNow = penRef.current
      if (gridNow && penNow && performance.now() - penNow.at < 400) {
        const cell = snapToCell(gridNow, penNow.tipMm)
        const nearCell = cell.distanceMm <= gridNow.pitch * 0.8
        if (cell.isDot && nearCell) visitedRef.current.add(cell.key)
        guidanceRef.current = nearCell ? cell : null
      } else {
        guidanceRef.current = null
      }

      if (performance.now() - lastHudRef.current > 220) {
        lastHudRef.current = performance.now()
        setHud({
          refCount: homography?.refCount ?? 0,
          rmsMm: homography?.rmsMm ?? null,
          maxMm: homography?.maxMm ?? null,
          penLocked: Boolean(penNow && performance.now() - penNow.at < 400),
          penAngle: penNow?.angleDeg ?? null,
          cell: guidanceRef.current,
          visitedDots: gridNow
            ? [...visitedRef.current].filter((key) => {
              const [col, row] = key.split(',').map(Number)
              return gridNow.dots[row * gridNow.cols + col]
            }).length
            : 0,
          totalDots: gridNow?.dotCount ?? 0,
        })
      }
    } catch {
      // A single bad frame should not stop the session.
    } finally {
      inFlightRef.current = false
    }
  }, [setCalibActive, setCalibNote, setHud, setTipOffset])
  useEffect(() => {
    detectFnRef.current = sampleAndDetect
  }, [sampleAndDetect])

  const renderOverlay = useCallback((now) => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video || !overlay || !video.videoWidth || !video.videoHeight) return

    const rect = video.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(rect.width * dpr)
    const h = Math.round(rect.height * dpr)
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w
      overlay.height = h
      ghostDirtyRef.current = true
    }

    const ctx = overlay.getContext('2d')
    ctx.clearRect(0, 0, w, h)

    const homography = homographyRef.current
    const grid = gridRef.current
    const photoImg = photoImgRef.current
    const toOverlay = (mm) => {
      if (!homography) return null
      const p = applyHomography(homography.inv, mm)
      if (!p) return null
      return { x: p.x * (w / video.videoWidth), y: p.y * (h / video.videoHeight) }
    }

    // Cached perspective-warped ghost photo between the reference QR codes.
    if (homography && grid && photoImg && showGhostRef.current && ghostOpacityRef.current > 0) {
      if (!ghostCanvasRef.current) ghostCanvasRef.current = document.createElement('canvas')
      const ghost = ghostCanvasRef.current
      if (ghostDirtyRef.current) {
        if (ghost.width !== w || ghost.height !== h) {
          ghost.width = w
          ghost.height = h
        }
        const gctx = ghost.getContext('2d')
        gctx.clearRect(0, 0, w, h)
        renderWarpedPhoto(gctx, photoImg, grid, toOverlay, ghostOpacityRef.current)
        ghostDirtyRef.current = false
      }
      ctx.drawImage(ghost, 0, 0)

      // Faint sheet boundary for visual alignment verification.
      const c0 = toOverlay({ x: 0, y: 0 })
      const c1 = toOverlay({ x: SHEET_MM.width, y: 0 })
      const c2 = toOverlay({ x: SHEET_MM.width, y: SHEET_MM.height })
      const c3 = toOverlay({ x: 0, y: SHEET_MM.height })
      if (c0 && c1 && c2 && c3) {
        ctx.save()
        ctx.strokeStyle = 'rgba(91, 92, 246, 0.65)'
        ctx.lineWidth = 1.5 * dpr
        ctx.setLineDash([8 * dpr, 6 * dpr])
        ctx.beginPath()
        ctx.moveTo(c0.x, c0.y)
        ctx.lineTo(c1.x, c1.y)
        ctx.lineTo(c2.x, c2.y)
        ctx.lineTo(c3.x, c3.y)
        ctx.closePath()
        ctx.stroke()
        ctx.restore()
      }
    }

    // Passive record: small fading ticks on dot cells already visited.
    if (grid) {
      ctx.save()
      ctx.fillStyle = 'rgba(34, 197, 94, 0.45)'
      for (const key of visitedRef.current) {
        const [col, row] = key.split(',').map(Number)
        if (!grid.dots[row * grid.cols + col]) continue
        const p = toOverlay(cellCenterMm(grid, col, row))
        if (!p) continue
        ctx.beginPath()
        ctx.arc(p.x, p.y, 2 * dpr, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }

    // Red / green dot guidance at the pen's nearest grid cell.
    const guidance = guidanceRef.current
    const pen = penRef.current
    const target = guidance ? toOverlay(guidance.center) : null
    if (target) {
      const color = guidance.isDot ? '#22c55e' : '#ef4444'
      const pulse = 0.65 + 0.35 * Math.sin(now / 210)
      const c1 = toOverlay({ x: guidance.center.x + 5, y: guidance.center.y })
      const pxPerMm = c1 ? Math.hypot(c1.x - target.x, c1.y - target.y) / 5 : 3 * dpr
      const radius = Math.max(5 * dpr, Math.min(28 * dpr, (DOT_DIAMETER_MM / 2) * pxPerMm))

      ctx.save()
      const glow = ctx.createRadialGradient(target.x, target.y, radius * 0.2, target.x, target.y, radius * 2.6)
      glow.addColorStop(0, guidance.isDot ? 'rgba(34, 197, 94, 0.85)' : 'rgba(239, 68, 68, 0.85)')
      glow.addColorStop(0.45, guidance.isDot ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)')
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(target.x, target.y, radius * 2.6 * pulse, 0, Math.PI * 2)
      ctx.fill()

      ctx.shadowColor = color
      ctx.shadowBlur = 16 * dpr * pulse
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(target.x, target.y, radius, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.5 * dpr
      ctx.stroke()

      ctx.strokeStyle = color
      ctx.lineWidth = 2 * dpr
      ctx.beginPath()
      ctx.arc(target.x, target.y, radius * 1.65 * pulse, 0, Math.PI * 2)
      ctx.stroke()

      ctx.restore()
    }

    // Live tracked pen tip + connector to the active cell.
    if (pen && performance.now() - pen.at < 400) {
      const tip = toOverlay(pen.tipMm)
      if (tip) {
        ctx.save()
        if (target) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
          ctx.lineWidth = 1.5 * dpr
          ctx.setLineDash([4 * dpr, 4 * dpr])
          ctx.beginPath()
          ctx.moveTo(tip.x, tip.y)
          ctx.lineTo(target.x, target.y)
          ctx.stroke()
          ctx.setLineDash([])
        }

        ctx.strokeStyle = '#38bdf8'
        ctx.lineWidth = 2 * dpr
        const arm = 10 * dpr
        const gap = 4 * dpr
        ctx.beginPath()
        ctx.moveTo(tip.x - arm, tip.y); ctx.lineTo(tip.x - gap, tip.y)
        ctx.moveTo(tip.x + gap, tip.y); ctx.lineTo(tip.x + arm, tip.y)
        ctx.moveTo(tip.x, tip.y - arm); ctx.lineTo(tip.x, tip.y - gap)
        ctx.moveTo(tip.x, tip.y + gap); ctx.lineTo(tip.x, tip.y + arm)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(tip.x, tip.y, 3.5 * dpr, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.strokeStyle = '#38bdf8'
        ctx.stroke()

        ctx.restore()
      }
    }
  }, [])
  useEffect(() => {
    renderFnRef.current = renderOverlay
  }, [renderOverlay])

  useEffect(() => {
    const seq = ++startSeqRef.current
    startCamera(seq)
    return () => stopCamera()
  }, [startCamera, stopCamera])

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

  const applyFocus = useCallback(async (mode, distance, seq) => {
    const track = streamRef.current?.getVideoTracks?.()[0]
    if (!track) return

    const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {}
    const modes = caps.focusMode || []
    const canManualFocus = 'focusDistance' in caps || modes.includes('manual')

    const constraints =
      mode === 'auto'
        ? { advanced: [{ focusMode: modes.includes('continuous') ? 'continuous' : 'auto' }] }
        : { advanced: [{ focusMode: 'manual', focusDistance: Number(distance) }] }

    let applied = false
    if (typeof track.applyConstraints === 'function') {
      try {
        try {
          await track.applyConstraints(constraints)
        } catch {
          if (mode !== 'manual') throw new Error('unsupported')
          await track.applyConstraints({ advanced: [{ focusDistance: Number(distance) }] })
        }
        applied = true
      } catch {
        applied = false
      }
    }
    if (!applied && window.ImageCapture) {
      try {
        const imageCapture = new window.ImageCapture(track)
        await imageCapture.setOptions(
          mode === 'auto'
            ? { focusMode: 'continuous' }
            : { focusMode: 'manual', focusDistance: Number(distance) },
        )
        applied = true
      } catch {
        applied = false
      }
    }

    if (seq !== focusSeqRef.current) return
    if (!applied) {
      setFocusNote(
        mode === 'auto'
          ? 'Could not reset focus to auto on this camera or browser.'
          : 'Manual focus is not supported by this camera or browser.',
      )
      return
    }
    setFocusNote(
      mode === 'manual' && !canManualFocus
        ? 'Manual focus was sent, but this camera/browser does not report focusDistance support.'
        : '',
    )
  }, [])

  const handleFocusChange = (event) => {
    const value = Number(event.target.value)
    setFocusDistance(value)
    setFocusMode('manual')
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current)
    focusSeqRef.current += 1
    const seq = focusSeqRef.current
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null
      applyFocus('manual', value, seq)
    }, FOCUS_DEBOUNCE_MS)
  }

  const handleAutoFocus = () => {
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current)
      focusTimerRef.current = null
    }
    focusSeqRef.current += 1
    setFocusMode('auto')
    applyFocus('auto', focusDistance, focusSeqRef.current)
  }

  const handlePhotoUpload = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      setPhoto((prev) => {
        if (prev?.src) URL.revokeObjectURL(prev.src)
        return { src: url, name: file.name, img, width: img.naturalWidth, height: img.naturalHeight }
      })
      setCrop({ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight })
      setCropMode(false)
      visitedRef.current.clear()
    }
    img.onerror = () => URL.revokeObjectURL(url)
    img.src = url
    event.target.value = ''
  }

  const updateCropDrag = (clientX, clientY) => {
    const drag = cropDragRef.current
    if (!drag) return
    const dx = ((clientX - drag.startX) / drag.boxW) * drag.photoW
    const dy = ((clientY - drag.startY) / drag.boxH) * drag.photoH
    const minSize = 20
    let { x, y, w, h } = drag.startCrop
    if (drag.type === 'move') {
      x = Math.max(0, Math.min(drag.photoW - w, x + dx))
      y = Math.max(0, Math.min(drag.photoH - h, y + dy))
    } else {
      if (drag.type.includes('e')) w = Math.max(minSize, Math.min(drag.photoW - x, w + dx))
      if (drag.type.includes('s')) h = Math.max(minSize, Math.min(drag.photoH - y, h + dy))
      if (drag.type.includes('w')) {
        const nextX = Math.max(0, Math.min(x + w - minSize, x + dx))
        w = w + (x - nextX)
        x = nextX
      }
      if (drag.type.includes('n')) {
        const nextY = Math.max(0, Math.min(y + h - minSize, y + dy))
        h = h + (y - nextY)
        y = nextY
      }
    }
    setCrop({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) })
  }

  const startCropDrag = (type, event) => {
    if (!photo || !crop) return
    event.preventDefault()
    event.stopPropagation()
    const box = event.currentTarget.closest('[data-crop-box]')?.getBoundingClientRect()
    if (!box) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    cropDragRef.current = {
      type,
      startX: event.clientX,
      startY: event.clientY,
      startCrop: { ...crop },
      boxW: box.width,
      boxH: box.height,
      photoW: photo.width,
      photoH: photo.height,
    }
  }

  const onCropPointerMove = (event) => {
    if (!cropDragRef.current) return
    updateCropDrag(event.clientX, event.clientY)
  }

  const endCropDrag = () => {
    cropDragRef.current = null
  }

  const isLive = status === 'live'
  const focusPercent = Math.round(focusDistance * 100)
  const coverage = grid ? ((grid.dotCount / grid.totalCells) * 100).toFixed(1) : '0.0'
  const isCropped = Boolean(photo && crop && (crop.x !== 0 || crop.y !== 0 || crop.w !== photo.width || crop.h !== photo.height))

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
                  <path d="M6 17.5C8 10.5 11.5 6.5 19 4.5C16.8 12.5 13.2 16.5 6 17.5Z" fill="white" />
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
              <a href="#/esp-cam" onClick={(event) => { event.preventDefault(); navigate('/esp-cam') }}>
                ESP32 Cam
              </a>
            </div>
            <div className="nav-actions">
              <a
                className="btn btn-primary"
                href="#/"
                onClick={(event) => {
                  event.preventDefault()
                  navigate('/')
                }}
              >
                Back to home
              </a>
            </div>
          </nav>
        </div>
      </header>

      <main className="draw-live-main">
        <div className={`camera-stage${isLive ? ' live' : ''}`}>
          <video
            ref={videoRef}
            className="live-feed"
            playsInline
            muted
            autoPlay
            aria-label="Live camera footage"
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
              <h1>{status === 'starting' ? 'Opening camera...' : 'Live camera'}</h1>
              <p>
                {status === 'starting'
                  ? 'Allow camera access when your browser asks.'
                  : 'Full-width live camera view with unique QR reference calibration and manual focus.'}
              </p>
              {status !== 'starting' && (
                <button type="button" className="btn btn-primary btn-lg" onClick={() => startCamera()}>
                  Enable camera
                </button>
              )}
            </div>
          )}
        </div>

        {error && (
          <p className="draw-error" role="alert">
            {error}
          </p>
        )}

        <CameraPicker
          settings={cameraSettings}
          onChange={handleCameraChange}
          active={isLive}
          caps={cameraCaps}
        />

        <div className="focus-bar" role="group" aria-label="Manual focus adjustment bar">
          <div className="focus-bar-label">
            <FocusIcon />
            <div>
              <strong>Manual focus</strong>
              <span>{focusMode === 'auto' ? 'Auto focus' : `Manual · ${focusPercent}%`}</span>
            </div>
          </div>

          <div className="focus-slider-wrap">
            <span className="focus-end">Near</span>
            <input
              id="focus-distance"
              className="focus-slider"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={focusDistance}
              disabled={!isLive}
              onChange={handleFocusChange}
              aria-label="Focus distance (near to far)"
            />
            <span className="focus-end">Far</span>
            <output className="focus-value" htmlFor="focus-distance">
              {focusPercent}%
            </output>
          </div>

          <div className="focus-bar-actions">
            <button
              type="button"
              className={`focus-mode-btn${focusMode === 'auto' ? ' active' : ''}`}
              onClick={handleAutoFocus}
              disabled={!isLive}
            >
              Auto focus
            </button>
            <button
              type="button"
              className="focus-action-btn"
              onClick={() => startCamera()}
              disabled={status === 'live' || status === 'starting'}
            >
              Start
            </button>
            <button
              type="button"
              className="focus-action-btn"
              onClick={stopCamera}
              disabled={status !== 'live' && status !== 'starting'}
            >
              Stop
            </button>
          </div>

          {focusNote && <p className="focus-note">{focusNote}</p>}
        </div>

        <section className="draw-controls" aria-label="Image, print sheet and calibration controls">
          <div className="control-card">
            <div className="control-head">
              <h2>1 · Photo → wall dots</h2>
              <div className="dot-actions">
                {photo && (
                  <button
                    type="button"
                    className={`btn ${cropMode ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setCropMode((v) => !v)}
                  >
                    {cropMode ? 'Done cropping' : 'Crop photo'}
                  </button>
                )}
                <label className="btn btn-primary control-upload">
                  {photo ? 'Change photo' : 'Load photo'}
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} />
                </label>
              </div>
            </div>

            {!grid ? (
              <p className="control-empty">Load a photo to generate the 1000 × 700 mm dot sheet (adjustable dot pitch/size).</p>
            ) : (
              <>
                {cropMode && photo && crop && (
                  <div className="crop-block">
                    <div className="crop-top">
                      <p className="control-hint">
                        Drag inside the box to move it. Drag corners to resize. The dot sheet uses only this cropped area.
                      </p>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => setCrop({ x: 0, y: 0, w: photo.width, h: photo.height })}
                      >
                        Reset crop
                      </button>
                    </div>
                    <div
                      className="crop-editor"
                      data-crop-box
                      onPointerMove={onCropPointerMove}
                      onPointerUp={endCropDrag}
                      onPointerLeave={endCropDrag}
                    >
                      <img src={photo.src} alt="Crop source" className="crop-image" draggable="false" />
                      <div className="crop-shade" aria-hidden="true">
                        <div
                          className="crop-rect"
                          style={{
                            left: `${(crop.x / photo.width) * 100}%`,
                            top: `${(crop.y / photo.height) * 100}%`,
                            width: `${(crop.w / photo.width) * 100}%`,
                            height: `${(crop.h / photo.height) * 100}%`,
                          }}
                          onPointerDown={(e) => startCropDrag('move', e)}
                        >
                          {['nw', 'ne', 'sw', 'se'].map((handle) => (
                            <span
                              key={handle}
                              className={`crop-handle ${handle}`}
                              onPointerDown={(e) => startCropDrag(handle, e)}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    <p className="control-hint">
                      Crop: {crop.w} × {crop.h} px (from {photo.width} × {photo.height})
                    </p>
                  </div>
                )}
                <div className="dot-settings">
                  <div className="dot-sliders">
                    <RangeRow
                      label="Contrast"
                      value={contrast}
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      display={`${contrast.toFixed(2)}×`}
                      onChange={setContrast}
                    />
                    <RangeRow
                      label="Dot amount (threshold)"
                      value={threshold}
                      min={20}
                      max={235}
                      step={1}
                      display={`${Math.round(threshold)}`}
                      onChange={setThreshold}
                    />
                    <RangeRow
                      label="Dot distance (pitch)"
                      value={dotPitchMm}
                      min={4}
                      max={20}
                      step={1}
                      display={`${dotPitchMm} mm`}
                      onChange={(v) => {
                        setDotPitchMm(v)
                        setDotDiameterMm((d) => Math.min(d, v))
                      }}
                    />
                    <RangeRow
                      label="Dot size (diameter)"
                      value={dotDiameterMm}
                      min={1}
                      max={Math.max(2, dotPitchMm)}
                      step={0.5}
                      display={`${dotDiameterMm} mm`}
                      onChange={(v) => setDotDiameterMm(Math.min(v, dotPitchMm))}
                    />
                    <p className="control-hint">
                      Higher threshold = more dots · higher contrast = crisper dark/light separation. Pitch = spacing between dot centers.
                    </p>
                    <div className="dot-stats">
                      <span><strong>{grid.dotCount.toLocaleString()}</strong> dots</span>
                      <span>{coverage}% coverage</span>
                      <span>{grid.cols} × {grid.rows} cells · {grid.pitch} mm</span>
                      <span>Dot: {grid.dotDiameterMm} mm</span>
                      {isCropped && <span>Cropped: {crop.w}×{crop.h}px</span>}
                    </div>
                    <div className="dot-actions">
                      {sheetUrl && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => downloadFile(sheetUrl, 'VisionDraw-wall-sheet.svg')}
                          >
                            Download print sheet (SVG)
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => window.open(sheetUrl, '_blank')}
                          >
                            Open for printing
                          </button>
                        </>
                      )}
                    </div>
                    <p className="control-hint">
                      Print at 100% / actual size. Verify the 100 mm ruler with a real ruler and the 62.5 mm QR tiles; adjust the threshold until the dot count looks right.
                    </p>
                  </div>
                  <canvas ref={previewRef} className="dot-preview" aria-label="Dot grid preview" />
                </div>
              </>
            )}
          </div>

          <div className="control-card">
            <div className="control-head">
              <h2>2 · Pen marker &amp; tip calibration</h2>
              <button
                type="button"
                className={`btn ${calibActive ? 'btn-primary' : 'btn-secondary'}`}
                disabled={!isLive || !hud.penLocked}
                onClick={() => {
                  const next = !calibActive
                  setCalibActive(next)
                  calibActiveRef.current = next
                  if (next) {
                    calibSamplesRef.current = []
                    calibStartRef.current = performance.now()
                    setCalibNote('Hold the pen tip on the red ✕ for ~1 second…')
                  }
                }}
              >
                {calibActive ? 'Capturing…' : 'Calibrate pen tip'}
              </button>
            </div>

            <div className="pen-calib">
              {markerPngs?.pen && (
                <div className="pen-qr">
                  <img src={markerPngs.pen} alt="Pen QR tracking marker" width="108" height="108" />
                  <a
                    className="btn btn-ghost"
                    href={markerPngs.pen}
                    download="VisionDraw-pen-marker.png"
                  >
                    Save pen marker
                  </a>
                </div>
              )}
              <div className="calib-info">
                <p>
                  Stick the <strong>pen QR (ID P)</strong> flat on the pen barrel with its black border visible to the camera. Touch the ink tip to the red <strong>✕</strong> printed on the sheet and click <strong>Calibrate pen tip</strong>, holding still for ~1 second (repeat at different pen angles).
                </p>
                <p className="control-hint">
                  Tip offset: ({tipOffset.x.toFixed(1)}, {tipOffset.y.toFixed(1)}) mm · Angle: {hud.penAngle != null ? `${hud.penAngle.toFixed(1)}°` : '—'}
                </p>
                {calibNote && <p className="calib-note">{calibNote}</p>}
                {(tipOffset.x !== 0 || tipOffset.y !== 0) && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setTipOffset({ x: 0, y: 0 })
                      tipOffsetRef.current = { x: 0, y: 0 }
                      setCalibNote('Tip offset cleared.')
                    }}
                  >
                    Reset offset
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="control-card">
            <div className="control-head">
              <h2>3 · Live guidance</h2>
              <span className="guidance-legend">
                <span className="legend-dot green" /> Mark dot
                <span className="legend-dot red" /> Skip
              </span>
            </div>

            <div className="guidance-settings">
              <label className="control-check">
                <input
                  type="checkbox"
                  checked={showGhost}
                  onChange={(event) => setShowGhost(event.target.checked)}
                />
                Show original photo over the wall dots
              </label>
              <RangeRow
                label="Photo opacity"
                value={Math.round(ghostOpacity * 100)}
                min={0}
                max={70}
                step={1}
                display={`${Math.round(ghostOpacity * 100)}%`}
                onChange={(v) => setGhostOpacity(v / 100)}
                disabled={!showGhost}
              />
              <div className="dot-stats">
                <span>
                  Refs: <strong>{hud.refCount}/8</strong>
                  {hud.rmsMm != null ? ` · RMS ${hud.rmsMm.toFixed(1)} mm` : ''}
                  {hud.maxMm != null ? ` · max ${hud.maxMm.toFixed(1)} mm` : ''}
                </span>
                <span>Pen: <strong>{hud.penLocked ? 'locked' : 'searching'}</strong></span>
                <span>
                  Cell: <strong>{hud.cell ? `${hud.cell.col + 1},${hud.cell.row + 1}` : '—'}</strong>
                  {hud.cell ? (hud.cell.isDot ? ' · MARK' : ' · SKIP') : ''}
                </span>
                <span>Marked: <strong>{hud.visitedDots}/{hud.totalDots}</strong></span>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => visitedRef.current.clear()}
              >
                Clear marks
              </button>
            </div>
          </div>
        </section>

        <section className="qr-stickers" aria-label="Downloadable wall and pen tracking markers">
          <div className="control-head">
            <div>
              <h2>Tracking markers to download</h2>
              <p className="control-hint">
                Eight unique wall QR IDs + one pen QR ID. Each 9×9 marker has a thick black border, white separator and a 5×5 ID code (minimum Hamming distance 10 even when rotated), so photo dots, shadows and stray dark shapes are rejected. Print at 100% / actual size.
              </p>
            </div>
            <div className="dot-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={pdfBusy}
                onClick={async () => {
                  setPdfBusy(true)
                  try {
                    await downloadSvgAsA4Pdf(generateStickerSheetSvg(), 'VisionDraw-QR-markers-A4.pdf')
                  } finally {
                    setPdfBusy(false)
                  }
                }}
              >
                {pdfBusy ? 'Preparing A4 PDF…' : 'Download all QRs (A4 PDF)'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => downloadSvgString(generateStickerSheetSvg(), 'VisionDraw-QR-markers-A4.svg')}
              >
                SVG
              </button>
            </div>
          </div>

          <div className="qr-tile-grid">
            {MARKER_TILES.map((tile) => {
              const pngUrl = markerPngs?.[tile.key]
              return (
                <div className="qr-tile" key={tile.id}>
                  <div className="qr-tile-img">
                    {pngUrl && <img src={pngUrl} alt={tile.label} />}
                  </div>
                  <div className="qr-tile-meta">
                    <strong>{tile.label}</strong>
                    <span>{tile.detail}</span>
                  </div>
                  <div className="qr-tile-actions">
                    {pngUrl && (
                      <a
                        className="btn btn-secondary"
                        href={pngUrl}
                        download={`${tile.filename}.png`}
                      >
                        PNG
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => downloadSvgString(tile.svg(), `${tile.filename}.svg`)}
                    >
                      SVG
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </main>
    </div>
  )
}

const MARKER_TILES = [
  ...REF_MARKERS.map((m) => ({
    id: m.id,
    key: m.id,
    label: `Wall QR ${m.value} (${m.id})`,
    detail: `${WALL_QR_TILE_MM} × ${WALL_QR_TILE_MM} mm tile · unique ID ${m.value}`,
    svg: () => generateWallQrSvg(m.value),
    filename: `VisionDraw-wall-qr-${m.value}`,
  })),
  {
    id: PEN_MARKER.id,
    key: PEN_MARKER.id,
    label: 'Pen QR (P)',
    detail: `${PEN_QR_TILE_MM} × ${PEN_QR_TILE_MM} mm tile · unique ID P`,
    svg: generatePenQrSvg,
    filename: 'VisionDraw-pen-qr',
  },
]
