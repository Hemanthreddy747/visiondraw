import { useCallback, useEffect, useState } from 'react'
import { RESOLUTION_OPTIONS } from './cameraSettings'

export default function CameraPicker({ settings, onChange, active }) {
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

  return (
    <div className="camera-picker" aria-label="Camera selection">
      <label className="camera-picker-field">
        <span>Camera</span>
        <select
          value={settings.deviceId}
          onChange={(e) => onChange({ deviceId: e.target.value })}
        >
          <option value="">Default (back camera)</option>
          {devices.map((d, i) => (
            <option key={d.deviceId || `cam-${i}`} value={d.deviceId}>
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
      {devices.length === 0 && (
        <span className="camera-picker-note">Allow camera access to see all available cameras.</span>
      )}
    </div>
  )
}
