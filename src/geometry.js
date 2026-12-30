// Perspective homography and tracking-math utilities.

function solveLinearSystem(matrix, vector) {
  const n = vector.length
  const a = matrix.map((row, i) => [...row, vector[i]])

  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null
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

function normalizeTransform(points) {
  const n = points.length
  const cx = points.reduce((s, p) => s + p.x, 0) / n
  const cy = points.reduce((s, p) => s + p.y, 0) / n
  const meanDist = points.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / n
  const scale = meanDist > 1e-6 ? Math.SQRT2 / meanDist : 1
  return {
    matrix: [scale, 0, -scale * cx, 0, scale, -scale * cy, 0, 0, 1],
    apply: (p) => ({ x: (p.x - cx) * scale, y: (p.y - cy) * scale }),
  }
}

export function multiplyHomography(a, b) {
  const out = Array(9).fill(0)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      for (let k = 0; k < 3; k++) out[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c]
    }
  }
  return out
}

export function invertHomography(m) {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const D = -(b * i - c * h)
  const E = a * i - c * g
  const F = -(a * h - b * g)
  const G = b * f - c * e
  const H = -(a * f - c * d)
  const I = a * e - b * d
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-12) return null
  return [A / det, D / det, G / det, B / det, E / det, H / det, C / det, F / det, I / det]
}

export function applyHomography(h, point) {
  const denominator = h[6] * point.x + h[7] * point.y + h[8]
  if (Math.abs(denominator) < 1e-8) return null
  return {
    x: (h[0] * point.x + h[1] * point.y + h[2]) / denominator,
    y: (h[3] * point.x + h[4] * point.y + h[5]) / denominator,
  }
}

// Normalized DLT least-squares homography: camera pixels -> sheet mm.
export function solveHomography(correspondences) {
  if (correspondences.length < 4) return null

  const srcT = normalizeTransform(correspondences.map(({ x, y }) => ({ x, y })))
  const dstT = normalizeTransform(correspondences.map(({ u, v }) => ({ x: u, y: v })))
  const src = correspondences.map((p) => srcT.apply({ x: p.x, y: p.y }))
  const dst = correspondences.map((p) => dstT.apply({ x: p.u, y: p.v }))

  const size = 8
  const ata = Array.from({ length: size }, () => Array(size).fill(0))
  const atb = Array(size).fill(0)

  for (let k = 0; k < src.length; k++) {
    const { x, y } = src[k]
    const { x: u, y: v } = dst[k]
    const rows = [
      [[x, y, 1, 0, 0, 0, -u * x, -u * y], u],
      [[0, 0, 0, x, y, 1, -v * x, -v * y], v],
    ]
    for (const [coeffs, rhs] of rows) {
      for (let i = 0; i < size; i++) {
        atb[i] += coeffs[i] * rhs
        for (let j = 0; j < size; j++) ata[i][j] += coeffs[i] * coeffs[j]
      }
    }
  }
  for (let i = 0; i < size; i++) ata[i][i] += 1e-10

  const h = solveLinearSystem(ata, atb)
  if (!h) return null
  const hNorm = [...h, 1]
  const dstInv = invertHomography(dstT.matrix)
  if (!dstInv) return null
  const matrix = multiplyHomography(multiplyHomography(dstInv, hNorm), srcT.matrix)

  const errors = correspondences.map(({ x, y, u, v }) => {
    const p = applyHomography(matrix, { x, y })
    return p ? Math.hypot(p.x - u, p.y - v) : Infinity
  })
  const rmsMm = Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length)
  const maxMm = Math.max(...errors)

  return { matrix, rmsMm, maxMm }
}

export function smoothPoint(previous, next, alpha = 0.55) {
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

export function smoothAngle(previous, next, alpha = 0.45) {
  if (previous === null || previous === undefined) return next
  return normalizeAngle(previous + normalizeAngle(next - previous) * alpha)
}

export function rotatePoint(point, deg) {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  }
}

// Local mm-per-pixel scale at a point (uses a pixel->mm homography).
export function localMmPerPixel(pixelToMm, point) {
  const a = applyHomography(pixelToMm, point)
  const bx = applyHomography(pixelToMm, { x: point.x + 1, y: point.y })
  const by = applyHomography(pixelToMm, { x: point.x, y: point.y + 1 })
  if (!a || !bx || !by) return null
  return (Math.hypot(bx.x - a.x, bx.y - a.y) + Math.hypot(by.x - a.x, by.y - a.y)) / 2
}
