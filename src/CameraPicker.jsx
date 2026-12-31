import { useCallback, useEffect, useState } from 'react'
import { RESOLUTION_OPTIONS } from './cameraSettings'

const FRONT_VALUE = '__front__'
const WIDE_VALUE = '__wide__'
const NORMAL_VALUE = '__normal__'

export default function CameraPicker({ settings, onChange, active, caps }) {
  const [devices, setDevices] = useState([])

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return []
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      return all.filter((d) => d.kind === 'videoinput' && d.deviceId)
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    const md = navigator.mediaDevices
    const onDeviceChange = () => { void refreshDevices().then((cams) => { if (cams) setDevices(cams) }) }
    onDeviceChange()
    md?.addEventListener?.('devicechange', onDeviceChange)
    return () => md?.removeEventListener?.('devicechange', onDeviceChange)
  }, [refreshDevices, active])

  // If a previously selected camera was unplugged, fall back to the default camera.
  useEffect(() => {
    if (
      settings.deviceId &&
      devices.some((d) => d.label) &&
      !devices.some((d) => d.deviceId === settings.deviceId)
    ) {
      onChange({ deviceId: '' })
    }
  }, [devices, settings.deviceId, onChange])

  const selectValue = settings.deviceId ||
    (settings.facing === 'user' ? FRONT_VALUE : '') ||
    (settings.zoom != null && settings.zoom < 0.9 ? WIDE_VALUE : '') ||
    (settings.zoom === 1 ? NORMAL_VALUE : '')

  const pickCamera = (value) => {
    if (value === FRONT_VALUE) onChange({ deviceId: '', facing: 'user', zoom: null })
    else if (value === WIDE_VALUE) onChange({ deviceId: '', facing: 'environment', zoom: 0.5 })
    else if (value === NORMAL_VALUE) onChange({ deviceId: '', facing: 'environment', zoom: 1 })
    else if (value === '') onChange({ deviceId: '', facing: 'environment', zoom: null })
    else onChange({ deviceId: value })
  }

  const cycleCamera = () => {
    const options = [WIDE_VALUE, NORMAL_VALUE, FRONT_VALUE, ...devices.map((d) => d.deviceId)]
    const idx = options.indexOf(selectValue)
    pickCamera(options[(idx + 1) % options.length])
  }

  const zoom = caps?.zoom
  const zoomRange = zoom && zoom.max > zoom.min ? zoom : null
  const zoomValue = settings.zoom ?? caps?.currentZoom ?? 1
  const zoomStep = zoomRange?.step || 0.1
  const minZoom = zoomRange?.min ?? 0.5
  const maxZoom = zoomRange?.max ?? 2
  const inZoomRange = (v) => v >= minZoom - 0.001 && v <= maxZoom + 0.001

  return (
    <div className="camera-picker" aria-label="Camera selection">
      <label className="camera-picker-field">
        <span>Camera (normal / wide / front)</span>
        <select value={selectValue} onChange={(e) => pickCamera(e.target.value)}>
          <option value={WIDE_VALUE}>Back camera — Wide angle (0.5×)</option>
          <option value={NORMAL_VALUE}>Back camera — Normal (1×)</option>
          <option value={FRONT_VALUE}>Front camera (selfie)</option>
          {devices.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Camera ${i + 1}`}
            </option>
          ))}
        </select>
      </label>

      <label className="camera-picker-field">
        <span>Resolution</span>
        <select
          value={settings.resolution}
          onChange={(e) => onChange({ resolution: e.target.value })}
        >
          {RESOLUTION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      <button
        type="button"
        className="btn btn-secondary camera-picker-cycle"
        onClick={cycleCamera}
      >
        Switch camera
      </button>

      {caps && (
        <div className="camera-picker-zoom">
          <div className="camera-picker-zoom-head">
            <span>Lens / zoom {zoomRange ? `(${zoomRange.min}× – ${zoomRange.max}×)` : ''}</span>
            <strong>{settings.zoom == null ? 'Default' : `${settings.zoom}×`}</strong>
          </div>
          {zoomRange && (
            <input
              type="range"
              min={zoomRange.min}
              max={zoomRange.max}
              step={zoomStep}
              value={Math.min(zoomRange.max, Math.max(zoomRange.min, zoomValue))}
              onChange={(e) => onChange({ zoom: Number(e.target.value) })}
            />
          )}
          <div className="camera-picker-zoom-presets">
            <button type="button" onClick={() => onChange({ zoom: minZoom })}>Wide ({minZoom}×)</button>
            {inZoomRange(1) && <button type="button" onClick={() => onChange({ zoom: 1 })}>Normal (1×)</button>}
            {inZoomRange(2) && <button type="button" onClick={() => onChange({ zoom: 2 })}>2×</button>}
            {zoomRange && <button type="button" onClick={() => onChange({ zoom: zoomRange.max })}>Max ({zoomRange.max}×)</button>}
            <button type="button" onClick={() => onChange({ zoom: null })}>Auto</button>
          </div>
        </div>
      )}

      {(caps || devices.length === 0) && (
        <span className="camera-picker-note">
          {caps
            ? `Active: ${caps.label || 'camera'}${caps.facingMode ? ` · ${caps.facingMode}` : ''}${caps.currentZoom != null ? ` · ${caps.currentZoom}×` : ''}.${caps.zoomFailed ? ' This browser did not accept the zoom/lens request — try another listed camera.' : ' Android Chrome uses zoom < 1× for wide-angle; separate back camera IDs often map to the same lens.'}`
            : 'Allow camera access to see all available cameras and lens controls.'}
        </span>
      )}
    </div>
  )
}
