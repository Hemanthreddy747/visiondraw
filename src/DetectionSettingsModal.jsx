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
        aria-label="Detection settings"
        title="Detection settings"
      >
        <GearIcon />
      </button>

      {open && (
        <div className="marker-modal" role="dialog" aria-modal="true" aria-label="Detection settings">
          <button
            type="button"
            className="marker-modal-backdrop"
            onClick={() => setOpen(false)}
            aria-label="Close detection settings"
          />
          <div className="settings-card">
            <div className="marker-modal-head">
              <h2 style={{ fontSize: 19, fontWeight: 750 }}>Detection settings</h2>
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Close</button>
            </div>
            <p className="settings-note">
              Controls how the camera finds the pen QR. Changes apply immediately and are saved.
            </p>

            <h3 className="settings-group-title">1. Speed</h3>
            <SliderRow
              label="Scan delay"
              hint="Wait time between scans. 0 = scan every frame (fastest)."
              value={settings.detectIntervalMs}
              min={0}
              max={120}
              step={5}
              display={settings.detectIntervalMs === 0 ? '0ms (every frame)' : `${settings.detectIntervalMs}ms`}
              onChange={(detectIntervalMs) => set({ detectIntervalMs })}
            />
            <SliderRow
              label="Scan detail"
              hint="How much image detail is analyzed. Higher = more accurate, but slower."
              value={settings.sampleWidth}
              min={160}
              max={1280}
              step={40}
              display={`${settings.sampleWidth}px`}
              onChange={(sampleWidth) => set({ sampleWidth })}
            />
            <ToggleRow
              label="Use lower camera resolution"
              hint="Requests a smaller camera image (640x480) so scanning is faster."
              checked={settings.lowerCameraRes}
              onChange={(lowerCameraRes) => set({ lowerCameraRes })}
            />

            <h3 className="settings-group-title">2. Search area (around pen)</h3>
            <ToggleRow
              label="Follow the pen (local search)"
              hint="After the pen is found, scan mostly around its last position instead of the whole screen."
              checked={settings.roiEnabled}
              onChange={(roiEnabled) => set({ roiEnabled })}
            />
            <SliderRow
              label="Local search size"
              hint="Size of the area scanned around the last pen position. Smaller = faster."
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
              hint="If the pen is not seen for this long, scan the whole screen to find it again."
              value={settings.fullScanOnLostMs}
              min={0}
              max={3000}
              step={100}
              display={settings.fullScanOnLostMs === 0 ? 'Always full screen' : `${settings.fullScanOnLostMs}ms`}
              disabled={!settings.roiEnabled}
              onChange={(fullScanOnLostMs) => set({ fullScanOnLostMs })}
            />

            <h3 className="settings-group-title">3. Accuracy</h3>
            <ToggleRow
              label="Precise corner detection"
              hint="Refines the QR corners for a more accurate pen position (recommended)."
              checked={!settings.skipSubpixel}
              onChange={(v) => set({ skipSubpixel: !v })}
            />
            <ToggleRow
              label="Fast angle detection"
              hint="Uses a quicker method to read the QR orientation. Keep on for speed."
              checked={settings.fastOrientation}
              onChange={(fastOrientation) => set({ fastOrientation })}
            />
            <SliderRow
              label="Max shapes to check per frame"
              hint="Limits how many dark shapes are tested. Lower = faster, too low may miss the QR."
              value={settings.maxCandidates}
              min={4}
              max={80}
              step={2}
              display={String(settings.maxCandidates)}
              onChange={(maxCandidates) => set({ maxCandidates })}
            />
            <ToggleRow
              label="Stop after pen is found"
              hint="Once the pen QR is detected, skip checking other shapes in that frame."
              checked={settings.stopOnPen}
              onChange={(stopOnPen) => set({ stopOnPen })}
            />

            <h3 className="settings-group-title">4. Small / distant QR</h3>
            <SliderRow
              label="Smallest QR size to detect"
              hint="Lower this if the pen QR is far away or looks small on camera."
              value={settings.minMarkerPx}
              min={3}
              max={20}
              step={1}
              display={`${settings.minMarkerPx}px`}
              onChange={(minMarkerPx) => set({ minMarkerPx })}
            />
            <SliderRow
              label="Small QR detail boost"
              hint="Digitally zooms in for tiny markers. Higher = better for small QR, but slower."
              value={settings.smallQrZoom}
              min={1}
              max={4}
              step={0.5}
              display={`${settings.smallQrZoom}x`}
              onChange={(smallQrZoom) => set({ smallQrZoom })}
            />

            <h3 className="settings-group-title">5. LED trigger (ESP32 page)</h3>
            <SliderRow
              label="LED on time"
              hint="How long the LED stays on when the pen is inside the target circle."
              value={settings.ledGlowMs}
              min={40}
              max={400}
              step={10}
              display={`${settings.ledGlowMs}ms`}
              onChange={(ledGlowMs) => set({ ledGlowMs })}
            />
            <SliderRow
              label="Pause before next scan"
              hint="Short pause after triggering the LED, then scanning resumes."
              value={settings.rescanDelayMs}
              min={20}
              max={300}
              step={10}
              display={`${settings.rescanDelayMs}ms`}
              onChange={(rescanDelayMs) => set({ rescanDelayMs })}
            />

            <h3 className="settings-group-title">Advanced</h3>
            <ToggleRow
              label="Use fixed brightness cutoff"
              hint="Faster black/white detection. Turn off to auto-adjust to lighting (slower)."
              checked={settings.fixedThreshold}
              onChange={(fixedThreshold) => set({ fixedThreshold })}
            />
            <SliderRow
              label="Brightness cutoff"
              hint="Only used when fixed brightness cutoff is on. Lower = only very dark marks count."
              value={settings.threshold}
              min={60}
              max={180}
              step={5}
              display={String(settings.threshold)}
              disabled={!settings.fixedThreshold}
              onChange={(threshold) => set({ threshold })}
            />
            <ToggleRow
              label="Extra shape cleanup (slower)"
              hint="Helps broken marker edges, but adds processing time. Usually not needed."
              checked={!settings.skipDilation}
              onChange={(v) => set({ skipDilation: !v })}
            />
            <ToggleRow
              label="Reuse scan memory"
              hint="Avoids recreating image buffers each frame. Keep on for speed."
              checked={settings.reuseCanvas}
              onChange={(reuseCanvas) => set({ reuseCanvas })}
            />

            <div className="dot-actions" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onReset({ ...DEFAULT_DETECTION_SETTINGS })}
              >
                Reset to fast defaults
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
