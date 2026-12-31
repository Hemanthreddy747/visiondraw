import { useCallback, useEffect, useState } from 'react'
import { RESOLUTION_OPTIONS } from './cameraSettings'

const FRONT_VALUE = '__front__'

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

  const selectValue = settings.deviceId || (settings.facing === 'user' ? FRONT_VALUE : '')
  const pickCamera = (value) => {
    if (value === FRONT_VALUE) onChange({ deviceId: '', facing: 'user' })
    else if (value === '') onChange({ deviceId: '', facing: 'environment' })
    else onChange({ deviceId: value })
  }

  const cycleCamera = () => {
    const options = ['', FRONT_VALUE, ...devices.map((d) => d.deviceId)]
    const idx = options.indexOf(selectValue)
    pickCamera(options[(idx + 1) % options.length])
  }

  const zoom = caps?.zoom && caps.zoom.max > caps.zoom.min ? caps.zoom : null
  const zoomValue = settings.zoom ?? caps?.currentZoom ?? (zoom ? 1 : 1)
  const zoomStep = zoom?.step || 0.1
  const inZoomRange = (v) => zoom && v >= zoom.min - 0.001 && v <= zoom.max + 0.001

  return (
    <div className="camera-picker" aria-label="Camera selection">
      <label className="camera-picker-field">
        <span>Camera (normal / wide / front)</span>
        <select value={selectValue} onChange={(e) => pickCamera(e.target.value)}>
          <option value="">Default (back camera)</option>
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

      {zoom && (
        <div className="camera-picker-zoom">
          <div className="camera-picker-zoom-head">
            <span>Lens / zoom ({zoom.min}× – {zoom.max}×)</span>
            <strong>{settings.zoom == null ? 'Default' : `${settings.zoom}×`}</strong>
          </div>
          <input
            type="range"
            min={zoom.min}
            max={zoom.max}
            step={zoomStep}
            value={Math.min(zoom.max, Math.max(zoom.min, zoomValue))}
            onChange={(e) => onChange({ zoom: Number(e.target.value) })}
          />
          <div className="camera-picker-zoom-presets">
            <button type="button" onClick={() => onChange({ zoom: zoom.min })}>Wide ({zoom.min}×)</button>
            {inZoomRange(1) && <button type="button" onClick={() => onChange({ zoom: 1 })}>Normal (1×)</button>}
            {inZoomRange(2) && <button type="button" onClick={() => onChange({ zoom: 2 })}>2×</button>}
            <button type="button" onClick={() => onChange({ zoom: zoom.max })}>Max ({zoom.max}×)</button>
            <button type="button" onClick={() => onChange({ zoom: null })}>Auto</button>
          </div>
        </div>
      )}

      {(caps || devices.length === 0) && (
        <span className="camera-picker-note">
          {caps
            ? `Active: ${caps.label || 'camera'}${caps.facingMode ? ` · ${caps.facingMode}` : ''}${caps.currentZoom != null ? ` · ${caps.currentZoom}×` : ''}. Try "Switch camera" or the zoom presets to pick wide / normal / front lenses.`
            : 'Allow camera access to see all available cameras and lens controls.'}
        </span>
      )}
    </div>
  )
}
