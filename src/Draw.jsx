import { useCallback, useEffect, useRef, useState } from 'react'
import { navigate } from './router'

const FOCUS_DEBOUNCE_MS = 90

function CameraIcon() {
  return (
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
  )
}

function FocusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
      <circle cx="12" cy="12" r="3" />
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
  return 'Could not start the camera. Please try again.'
}

export default function Draw() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const focusTimerRef = useRef(null)
  const focusSeqRef = useRef(0)
  const startSeqRef = useRef(0)

  const [status, setStatus] = useState('starting') // starting | live | idle | error
  const [error, setError] = useState('')
  const [resolution, setResolution] = useState(null)
  const [focusMode, setFocusMode] = useState('auto')
  const [focusDistance, setFocusDistance] = useState(0.5)
  const [focusNote, setFocusNote] = useState('')

  const stopCamera = useCallback(() => {
    startSeqRef.current += 1
    focusSeqRef.current += 1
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
    setResolution(null)
    setFocusNote('')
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
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        })
      } catch (err) {
        if (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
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
      setStatus('live')

      track?.addEventListener(
        'ended',
        () => {
          if (streamRef.current === stream) stopCamera()
        },
        { once: true },
      )
    } catch (err) {
      if (seq !== startSeqRef.current) return
      stopCamera()
      setError(cameraErrorMessage(err))
      setStatus('error')
    }
  }, [stopCamera])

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
          // Some browsers accept focusDistance without focusMode in advanced.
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

  useEffect(() => {
    const seq = ++startSeqRef.current
    startCamera(seq)
    return () => stopCamera()
  }, [startCamera, stopCamera])

  const isLive = status === 'live'
  const focusPercent = Math.round(focusDistance * 100)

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

          {isLive && (
            <div className="feed-badge" aria-live="polite">
              <span className="feed-live-dot" aria-hidden="true" />
              100% width{resolution ? ` · ${resolution.width}×${resolution.height}` : ''}
            </div>
          )}

          {!isLive && (
            <div className="camera-placeholder">
              <CameraIcon />
              <h1>{status === 'starting' ? 'Opening camera…' : 'Live camera'}</h1>
              <p>
                {status === 'starting'
                  ? 'Allow camera access when your browser asks.'
                  : 'Full-width live camera view with a manual focus bar for sharpness.'}
              </p>
              {status !== 'starting' && (
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => startCamera()}
                >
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
              disabled={!isLive && status !== 'starting'}
            >
              Stop
            </button>
          </div>

          {focusNote && <p className="focus-note">{focusNote}</p>}
        </div>
      </main>
    </div>
  )
}
