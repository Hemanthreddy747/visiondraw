// Minimal 1-character QR payloads -> Version 1 (21x21) codes, fastest to scan.
// Markers define a 3 x 2 grid in a normalized 2D space (u, v in [0, 1]).
export const MARKERS = [
  { id: 'M1', value: '1', u: 0, v: 0, row: 1, col: 1 },
  { id: 'M2', value: '2', u: 0.5, v: 0, row: 1, col: 2 },
  { id: 'M3', value: '3', u: 1, v: 0, row: 1, col: 3 },
  { id: 'M4', value: '4', u: 0, v: 1, row: 2, col: 1 },
  { id: 'M5', value: '5', u: 0.5, v: 1, row: 2, col: 2 },
  { id: 'M6', value: '6', u: 1, v: 1, row: 2, col: 3 },
]

export const MARKER_BY_VALUE = new Map(MARKERS.map((marker) => [marker.value, marker]))

function luma(imageData, x, y) {
  const xi = Math.max(0, Math.min(imageData.width - 1, Math.round(x)))
  const yi = Math.max(0, Math.min(imageData.height - 1, Math.round(y)))
  const i = (yi * imageData.width + xi) * 4
  const data = imageData.data
  return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
}

// Fits a sub-pixel line to the dark/light outer border of a QR finder edge.
function fitEdge(imageData, a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 12) return null

  const nx = dy / len // outward normal for clockwise corner order (y-down)
  const ny = -dx / len

  const samples = Math.min(36, Math.max(10, Math.floor(len / 4)))
  const points = []

  for (let i = 0; i < samples; i++) {
    const t = 0.14 + (0.72 * i) / (samples - 1)
    const px = a.x + dx * t
    const py = a.y + dy * t

    let bestOffset = null
    let bestGradient = 22 // minimum dark -> light transition strength

    for (let d = -5; d <= 5; d += 0.5) {
      const g =
        luma(imageData, px + nx * (d + 0.5), py + ny * (d + 0.5)) -
        luma(imageData, px + nx * (d - 0.5), py + ny * (d - 0.5))
      if (g > bestGradient) {
        bestGradient = g
        bestOffset = d
      }
    }

    if (bestOffset !== null) {
      points.push({ x: px + nx * bestOffset, y: py + ny * bestOffset })
    }
  }

  if (points.length < 5) return null

  // Total least squares line through the sampled edge pixels.
  let cx = 0
  let cy = 0
  for (const p of points) {
    cx += p.x
    cy += p.y
  }
  cx /= points.length
  cy /= points.length

  let sxx = 0
  let syy = 0
  let sxy = 0
  for (const p of points) {
    const ax = p.x - cx
    const ay = p.y - cy
    sxx += ax * ax
    syy += ay * ay
    sxy += ax * ay
  }

  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  return { px: cx, py: cy, dx: Math.cos(theta), dy: Math.sin(theta) }
}

function intersectLines(l1, l2) {
  const cross = l1.dx * l2.dy - l1.dy * l2.dx
  if (Math.abs(cross) < 1e-5) return null
  const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / cross
  return { x: l1.px + t * l1.dx, y: l1.py + t * l1.dy }
}

// Refines a rough QR quad to sub-pixel corners using edge line intersections.
export function refineCorners(imageData, roughCorners) {
  if (!roughCorners || roughCorners.length !== 4) return roughCorners

  const edges = []
  for (let i = 0; i < 4; i++) {
    edges.push(fitEdge(imageData, roughCorners[i], roughCorners[(i + 1) % 4]))
  }

  return roughCorners.map((rough, i) => {
    const prev = edges[(i + 3) % 4]
    const next = edges[i]
    const point = prev && next ? intersectLines(prev, next) : null
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return rough

    // Reject unstable refinements far from the detected corner.
    const drift = Math.hypot(point.x - rough.x, point.y - rough.y)
    return drift > 6 ? rough : point
  })
}

// Perspective-correct center: intersection of the two quad diagonals.
export function quadCenter(corners) {
  if (!corners || corners.length !== 4) return null
  return intersectLines(
    { px: corners[0].x, py: corners[0].y, dx: corners[2].x - corners[0].x, dy: corners[2].y - corners[0].y },
    { px: corners[1].x, py: corners[1].y, dx: corners[3].x - corners[1].x, dy: corners[3].y - corners[1].y },
  )
}

function solveLinearSystem(matrix, vector) {
  const n = vector.length
  const a = matrix.map((row, i) => [...row, vector[i]])

  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row
    }
    if (Math.abs(a[pivot][col]) < 1e-10) return null
    ;[a[col], a[pivot]] = [a[pivot], a[col]]

    const divisor = a[col][col]
    for (let j = col; j <= n; j++) a[col][j] /= divisor
    for (let row = 0; row < n; row++) {
      if (row === col) continue
      const factor = a[row][col]
      for (let j = col; j <= n; j++) a[row][j] -= factor * a[col][j]
    }
  }
  return a.map((row) => row[n])
}

// Least-squares homography mapping camera-normalized (x, y) -> 2D space (u, v).
export function solveHomography(correspondences) {
  if (correspondences.length < 4) return null

  const size = 8
  const ata = Array.from({ length: size }, () => Array(size).fill(0))
  const atb = Array(size).fill(0)

  for (const { x, y, u, v } of correspondences) {
    const row = [x, y, 1, 0, 0, 0, -u * x, -u * y]
    const row2 = [0, 0, 0, x, y, 1, -v * x, -v * y]
    const rows = [
      [row, u],
      [row2, v],
    ]
    for (const [coeffs, rhs] of rows) {
      for (let i = 0; i < size; i++) {
        atb[i] += coeffs[i] * rhs
        for (let j = 0; j < size; j++) ata[i][j] += coeffs[i] * coeffs[j]
      }
    }
  }

  const h = solveLinearSystem(ata, atb)
  if (!h) return null
  const matrix = [...h, 1]

  const error =
    correspondences.reduce((sum, { x, y, u, v }) => {
      const p = applyHomography(matrix, { x, y })
      return sum + (p ? Math.hypot(p.x - u, p.y - v) : 1)
    }, 0) / correspondences.length

  return error < 0.08 ? { matrix, error } : null
}

export function applyHomography(h, point) {
  const denominator = h[6] * point.x + h[7] * point.y + h[8]
  if (Math.abs(denominator) < 1e-8) return null
  return {
    x: (h[0] * point.x + h[1] * point.y + h[2]) / denominator,
    y: (h[3] * point.x + h[4] * point.y + h[5]) / denominator,
  }
}

export function smoothPoint(previous, next, alpha = 0.45) {
  if (!previous) return next
  return {
    x: previous.x + (next.x - previous.x) * alpha,
    y: previous.y + (next.y - previous.y) * alpha,
  }
}

export function normalizeAngle(angle) {
  let a = angle
  while (a > 180) a -= 360
  while (a < -180) a += 360
  return a
}

export function smoothAngle(previous, next, alpha = 0.35) {
  if (previous === null || previous === undefined) return next
  // Handle wrap-around so 179 -> -179 doesn't spin the long way.
  let delta = normalizeAngle(next - previous)
  return normalizeAngle(previous + delta * alpha)
}

// Returns rotation of the QR in degrees, using the average of two opposite edges.
export function quadRotationDeg(corners) {
  if (!corners || corners.length !== 4) return 0
  const dx = (corners[1].x - corners[0].x + corners[2].x - corners[3].x) / 2
  const dy = (corners[1].y - corners[0].y + corners[2].y - corners[3].y) / 2
  return normalizeAngle((Math.atan2(dy, dx) * 180) / Math.PI)
}
