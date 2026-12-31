import { useState } from 'react'
import { DEFAULT_DETECTION_SETTINGS } from './detectionSettings'

function GearIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  )
}

function ToggleRow({ label, hint, checked, onChange }) {
  return (
    <label className="settings-toggle setting-row">
      <span>
        {label}
        {hint && <small className="settings-hint">{hint}</small>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

function SliderRow({ label, hint, value, min, max, step, display, onChange, disabled }) {
  return (
    <label className={`setting-row${disabled ? ' setting-disabled' : ''}`}>
      <span>
        {label}
        {hint && <small className="settings-hint">{hint}</small>}
      </span>
      <div className="setting-control">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <strong>{display}</strong>
      </div>
    </label>
  )
}

export default function DetectionSettings({ settings, onChange, onReset }) {
  const [open, setOpen] = useState(false)
  const set = (patch) => onChange(patch)

  return (
    <>
      <button
        type="button"
        className="feed-settings-btn"
        onClick={() => setOpen(true)}
        aria-label="Detection speed settings"
        title="Detection speed settings"
      >
        <GearIcon />
      </button>

      {open && (
        <div className="marker-modal" role="dialog" aria-modal="true" aria-label="Detection speed settings">
          <button
            type="button"
            className="marker-modal-backdrop"
            onClick={() => setOpen(false)}
            aria-label="Close detection settings"
          />
          <div className="settings-card">
            <div className="marker-modal-head">
              <h2 style={{ fontSize: 19, fontWeight: 750 }}>Detection speed</h2>
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Close</button>
            </div>
            <p className="settings-note">
              Tune how fast the QR detector runs. Lower resolution, smaller search window and shorter intervals = faster detection. Changes apply immediately and are saved.
            </p>

            <h3 className="settings-group-title">Sampling &amp; cadence</h3>
            <ToggleRow
              label="Search window (ROI)"
              hint="While the pen QR is tracked, scan only a small window around it; otherwise scan the whole screen"
              checked={settings.roiEnabled}
              onChange={(roiEnabled) => set({ roiEnabled })}
            />
            <SliderRow
              label="Search window size"
              value={Math.round(settings.roiScale * 100)}
              min={20}
              max={100}
              step={5}
              display={`${Math.round(settings.roiScale * 100)}%`}
              disabled={!settings.roiEnabled}
              onChange={(pct) => set({ roiScale: pct / 100 })}
            />
            <SliderRow
              label="Full-screen rescan after"
              hint="Switch to full-frame detection when pen QR is missing for this long (0 = always full screen)"
              value={settings.fullScanOnLostMs}
              min={0}
              max={3000}
              step={100}
              display={settings.fullScanOnLostMs === 0 ? 'always' : `${settings.fullScanOnLostMs}ms`}
              disabled={!settings.roiEnabled}
              onChange={(fullScanOnLostMs) => set({ fullScanOnLostMs })}
            />
            <SliderRow
              label="Sample width"
              hint="Downscale video before scanning"
              value={settings.sampleWidth}
              min={160}
              max={960}
              step={40}
              display={`${settings.sampleWidth}px`}
              onChange={(sampleWidth) => set({ sampleWidth })}
            />
            <SliderRow
              label="Detection interval"
              hint="Time between scans (0 = every frame)"
              value={settings.detectIntervalMs}
              min={0}
              max={120}
              step={5}
              display={`${settings.detectIntervalMs}ms`}
              onChange={(detectIntervalMs) => set({ detectIntervalMs })}
            />
            <ToggleRow
              label="Low camera resolution"
              hint="Request 640x480 from the camera"
              checked={settings.lowerCameraRes}
              onChange={(lowerCameraRes) => set({ lowerCameraRes })}
            />
            <ToggleRow
              label="Reuse sample canvas"
              hint="Avoid reallocating the canvas each frame"
              checked={settings.reuseCanvas}
              onChange={(reuseCanvas) => set({ reuseCanvas })}
            />

            <h3 className="settings-group-title">Detector shortcuts</h3>
            <ToggleRow
              label="Stop on first pen QR"
              hint="Skip remaining candidates once pen is found"
              checked={settings.stopOnPen}
              onChange={(stopOnPen) => set({ stopOnPen })}
            />
            <ToggleRow
              label="Fixed threshold"
              hint="Skip Otsu histogram/threshold calculation"
              checked={settings.fixedThreshold}
              onChange={(fixedThreshold) => set({ fixedThreshold })}
            />
            <SliderRow
              label="Threshold value"
              value={settings.threshold}
              min={60}
              max={180}
              step={5}
              display={String(settings.threshold)}
              disabled={!settings.fixedThreshold}
              onChange={(threshold) => set({ threshold })}
            />
            <ToggleRow
              label="Skip dilation pass"
              hint="Remove the extra full-frame dilation"
              checked={settings.skipDilation}
              onChange={(skipDilation) => set({ skipDilation })}
            />
            <ToggleRow
              label="Fast orientation"
              hint="PCA angle + narrow refinement instead of 115-angle sweep"
              checked={settings.fastOrientation}
              onChange={(fastOrientation) => set({ fastOrientation })}
            />
            <ToggleRow
              label="Skip subpixel corners"
              hint="Skip 4x edge fitting per candidate"
              checked={settings.skipSubpixel}
              onChange={(skipSubpixel) => set({ skipSubpixel })}
            />
            <SliderRow
              label="Max candidates"
              hint="Cap number of ring candidates checked per frame"
              value={settings.maxCandidates}
              min={4}
              max={60}
              step={2}
              display={String(settings.maxCandidates)}
              onChange={(maxCandidates) => set({ maxCandidates })}
            />

            <h3 className="settings-group-title">Small QR markers</h3>
            <SliderRow
              label="Smallest QR to detect"
              hint="Lower to catch tiny or distant markers"
              value={settings.minMarkerPx}
              min={4}
              max={20}
              step={1}
              display={`${settings.minMarkerPx}px`}
              onChange={(minMarkerPx) => set({ minMarkerPx })}
            />
            <SliderRow
              label="Small QR detail boost"
              hint="Multiply sample resolution for tiny markers (slower)"
              value={settings.smallQrZoom}
              min={1}
              max={3}
              step={0.5}
              display={`${settings.smallQrZoom}×`}
              onChange={(smallQrZoom) => set({ smallQrZoom })}
            />

            <h3 className="settings-group-title">LED trigger timing</h3>
            <SliderRow
              label="LED glow duration"
              value={settings.ledGlowMs}
              min={40}
              max={400}
              step={10}
              display={`${settings.ledGlowMs}ms`}
              onChange={(ledGlowMs) => set({ ledGlowMs })}
            />
            <SliderRow
              label="Scan pause after trigger"
              value={settings.rescanDelayMs}
              min={20}
              max={300}
              step={10}
              display={`${settings.rescanDelayMs}ms`}
              onChange={(rescanDelayMs) => set({ rescanDelayMs })}
            />

            <div className="dot-actions" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onReset({ ...DEFAULT_DETECTION_SETTINGS })}
              >
                Fast defaults
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
