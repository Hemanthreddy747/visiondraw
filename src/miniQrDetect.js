// Simple QR-style marker detector: 9x9 matrix with thick black border, white separator,
// and a 5x5 ID code. Unique IDs + Hamming codebook + physical-size validation eliminate
// false readings from photo dots, shadows, and random dark shapes.
import { CODEBOOK, CODE_TO_MARKER, QR_GRID } from './dotSheet'
import { applyHomography, solveHomography } from './geometry'

const MAX_HAMMING = 4
const MIN_MARGIN = 2

function otsuThreshold(histogram, total) {
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * histogram[i]
  let sumB = 0
  let wB = 0
  let bestVariance = -1
  let threshold = 110
  for (let t = 0; t < 256; t++) {
    wB += histogram[t]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += t * histogram[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const variance = wB * wF * (mB - mF) * (mB - mF)
    if (variance > bestVariance) {
      bestVariance = variance
      threshold = t
    }
  }
  return Math.max(45, Math.min(190, threshold))
}

function luma(imageData, x, y) {
  const w = imageData.width
  const h = imageData.height
  const xi = Math.max(0, Math.min(w - 1, Math.round(x)))
  const yi = Math.max(0, Math.min(h - 1, Math.round(y)))
  const i = (yi * w + xi) * 4
  const d = imageData.data
  return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
}

function detectDarkComponents(imageData, options = {}) {
  const { useFixedThreshold = false, thresholdValue = 110, dilate = true } = options
  const { width: w, height: h, data } = imageData
  const n = w * h
  const gray = new Uint8Array(n)
  const histogram = useFixedThreshold ? null : new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const p = i * 4
    const g = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) | 0
    gray[i] = g
    if (histogram) histogram[g]++
  }
  const threshold = useFixedThreshold ? thresholdValue : otsuThreshold(histogram, n)

  // 1 px dilation only for grouping: keeps a rotated thin border connected at corners.
  // Geometry and fill statistics still use the original (undilated) dark pixels.
  const dark = new Uint8Array(n)
  for (let i = 0; i < n; i++) dark[i] = gray[i] < threshold ? 1 : 0
  let dilated = dark
  if (dilate) {
    dilated = new Uint8Array(n)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x
        if (dark[idx]) {
          dilated[idx] = 1
          continue
        }
        let near = 0
        for (let dy = -1; dy <= 1 && !near; dy++) {
          const ny = y + dy
          if (ny < 0 || ny >= h) continue
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            if (nx < 0 || nx >= w) continue
            if (dark[ny * w + nx]) { near = 1; break }
          }
        }
        dilated[idx] = near
      }
    }
  }

  const labels = new Int32Array(n)
  const parent = [0]
  let nextLabel = 1
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  const union = (a, b) => {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) return ra
    parent[rb] = ra
    return ra
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x
      if (!dilated[idx]) continue
      const neighbors = []
      if (x > 0) neighbors.push(labels[idx - 1])
      if (y > 0) {
        neighbors.push(labels[idx - w])
        if (x > 0) neighbors.push(labels[idx - w - 1])
        if (x < w - 1) neighbors.push(labels[idx - w + 1])
      }
      let root = 0
      for (const nb of neighbors) {
        if (!nb) continue
        root = root ? union(root, nb) : nb
      }
      if (root) {
        labels[idx] = root
      } else {
        const id = nextLabel++
        parent[id] = id
        labels[idx] = id
      }
    }
  }

  const stats = new Map()
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x
      const label = labels[idx]
      if (!label) continue
      const root = find(label)
      labels[idx] = root
      if (!dark[idx]) continue
      let s = stats.get(root)
      if (!s) {
        s = { area: 0, minX: x, maxX: x, minY: y, maxY: y, pixels: [] }
        stats.set(root, s)
      }
      s.area++
      if (x < s.minX) s.minX = x
      if (x > s.maxX) s.maxX = x
      if (y < s.minY) s.minY = y
      if (y > s.maxY) s.maxY = y
      // Keep a bounded but representative sample for orientation (large markers can have big borders).
      if (s.area <= 6000) {
        s.pixels.push(x, y)
      } else if ((x + y) % 3 === 0) {
        s.pixels.push(x, y)
      }
    }
  }

  const blobs = []
  for (const s of stats.values()) {
    const bw = s.maxX - s.minX + 1
    const bh = s.maxY - s.minY + 1
    // If the blob was too large and we didn't keep all pixels, skip (not a marker).
    if (s.area > 12000 && s.pixels.length < 80) continue
    blobs.push({
      area: s.area,
      bw,
      bh,
      fill: s.area / (bw * bh),
      aspect: Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)),
      pixels: s.pixels,
    })
  }
  blobs.sort((a, b) => b.area - a.area)
  return { blobs: blobs.slice(0, 60), threshold }
}

// Ring candidates: square-ish bounding box and ~40% fill (hollow square frame).
function isRingCandidate(blob, minMarkerPx = 10) {
  const s = minMarkerPx / 10
  return (
    blob.area >= Math.max(12, Math.round(40 * s * s)) &&
    blob.pixels.length >= Math.max(24, Math.round(80 * s * s)) &&
    blob.fill >= 0.2 &&
    blob.fill <= 0.72 &&
    blob.aspect <= 1.6 &&
    blob.bw >= minMarkerPx &&
    blob.bh >= minMarkerPx
  )
}

function cornersFromAngle(pixels, { c, s }) {
  const count = pixels.length / 2
  const corners = [
    { score: Infinity, x: 0, y: 0 },
    { score: Infinity, x: 0, y: 0 },
    { score: -Infinity, x: 0, y: 0 },
    { score: -Infinity, x: 0, y: 0 },
  ]
  for (let i = 0; i < count; i++) {
    const x = pixels[i * 2] + 0.5
    const y = pixels[i * 2 + 1] + 0.5
    const u = x * c + y * s
    const v = -x * s + y * c
    const scores = [u + v, -u + v, u + v, -u + v]
    for (let k = 0; k < 4; k++) {
      const better = k < 2 ? scores[k] < corners[k].score : scores[k] > corners[k].score
      if (better) {
        corners[k].score = scores[k]
        corners[k].x = x
        corners[k].y = y
      }
    }
  }
  return corners.map(({ x, y }) => ({ x, y }))
}

// Fast orientation: PCA initial angle + narrow refinement (~9 evaluations instead of 115).
function findRectOrientationFast(pixels) {
  const count = pixels.length / 2
  let mx = 0, my = 0
  for (let i = 0; i < count; i++) {
    mx += pixels[i * 2] + 0.5
    my += pixels[i * 2 + 1] + 0.5
  }
  mx /= count
  my /= count
  let sxx = 0, syy = 0, sxy = 0
  for (let i = 0; i < count; i++) {
    const ax = pixels[i * 2] + 0.5 - mx
    const ay = pixels[i * 2 + 1] + 0.5 - my
    sxx += ax * ax
    syy += ay * ay
    sxy += ax * ay
  }
  const baseRad = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const evaluate = (angleRad) => {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
    for (let i = 0; i < count; i++) {
      const u = (pixels[i * 2] + 0.5) * c + (pixels[i * 2 + 1] + 0.5) * s
      const v = -(pixels[i * 2] + 0.5) * s + (pixels[i * 2 + 1] + 0.5) * c
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    return { angleRad, c, s, minU, maxU, minV, maxV, area: (maxU - minU) * (maxV - minV) }
  }
  let best = evaluate(baseRad)
  for (let d = -12; d <= 12; d += 3) {
    const e = evaluate(baseRad + (d * Math.PI) / 180)
    if (e.area < best.area) best = e
  }
  return {
    corners: cornersFromAngle(pixels, best),
    width: best.maxU - best.minU,
    height: best.maxV - best.minV,
  }
}

// Minimum-area rectangle orientation of the ring's dark pixels (0..90 degrees).
function findRectOrientation(pixels) {
  const count = pixels.length / 2
  const xs = new Float32Array(count)
  const ys = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    xs[i] = pixels[i * 2] + 0.5
    ys[i] = pixels[i * 2 + 1] + 0.5
  }

  function evaluate(angleRad) {
    const c = Math.cos(angleRad)
    const s = Math.sin(angleRad)
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
    for (let i = 0; i < count; i++) {
      const u = xs[i] * c + ys[i] * s
      const v = -xs[i] * s + ys[i] * c
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    return { angleRad, c, s, minU, maxU, minV, maxV, area: (maxU - minU) * (maxV - minV) }
  }

  let coarse = evaluate(0)
  for (let deg = 1; deg < 90; deg++) {
    const e = evaluate((deg * Math.PI) / 180)
    if (e.area < coarse.area) coarse = e
  }
  const baseDeg = (coarse.angleRad * 180) / Math.PI
  let best = coarse
  for (let d = -1.2; d <= 1.2; d += 0.1) {
    const e = evaluate(((baseDeg + d) * Math.PI) / 180)
    if (e.area < best.area) best = e
  }

  const { minU, maxU, minV, maxV } = best
  return {
    corners: cornersFromAngle(pixels, best),
    width: maxU - minU,
    height: maxV - minV,
  }
}

function fitEdge(imageData, a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len < 6) return null

  const nx = dy / len
  const ny = -dx / len
  const samples = Math.min(32, Math.max(8, Math.floor(len / 3)))
  const points = []

  for (let i = 0; i < samples; i++) {
    const t = 0.14 + (0.72 * i) / (samples - 1)
    const px = a.x + dx * t
    const py = a.y + dy * t
    let bestOffset = null
    let bestGradient = 24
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

  let cx = 0, cy = 0
  for (const p of points) { cx += p.x; cy += p.y }
  cx /= points.length
  cy /= points.length
  let sxx = 0, syy = 0, sxy = 0
  for (const p of points) {
    const ax = p.x - cx, ay = p.y - cy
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

function refineCorners(imageData, rough) {
  const edges = []
  for (let i = 0; i < 4; i++) edges.push(fitEdge(imageData, rough[i], rough[(i + 1) % 4]))
  return rough.map((corner, i) => {
    const prev = edges[(i + 3) % 4]
    const next = edges[i]
    const p = prev && next ? intersectLines(prev, next) : null
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return corner
    if (Math.hypot(p.x - corner.x, p.y - corner.y) > 7) return corner
    return p
  })
}

function rotateBits5(bits, times) {
  let out = bits
  for (let t = 0; t < times; t++) {
    let next = 0
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const v = (out >>> (y * 5 + x)) & 1
        next |= v << (x * 5 + (4 - y))
      }
    }
    out = next
  }
  return out
}

function hamming(a, b) {
  let x = a ^ b
  let count = 0
  while (x) { count += x & 1; x >>>= 1 }
  return count
}

function decodeBits(bits) {
  let best = null
  let secondDist = Infinity
  for (let k = 0; k < 4; k++) {
    const rotated = rotateBits5(bits, k)
    for (let i = 0; i < CODEBOOK.length; i++) {
      const dist = hamming(rotated, CODEBOOK[i])
      if (!best || dist < best.dist) {
        secondDist = best ? best.dist : secondDist
        best = { dist, codeIndex: i, k }
      } else if (dist < secondDist) {
        secondDist = dist
      }
    }
  }
  if (!best || best.dist > MAX_HAMMING || secondDist - best.dist < MIN_MARGIN) return null
  return { ...best, margin: secondDist - best.dist }
}

function sampleBits(imageData, corners, options = {}) {
  const minContrast = options.minContrast ?? 65
  const h = solveHomography([
    { x: 0, y: 0, u: corners[0].x, v: corners[0].y },
    { x: 1, y: 0, u: corners[1].x, v: corners[1].y },
    { x: 1, y: 1, u: corners[2].x, v: corners[2].y },
    { x: 0, y: 1, u: corners[3].x, v: corners[3].y },
  ])
  if (!h) return null

  const toImage = (gx, gy) => applyHomography(h.matrix, { x: gx / QR_GRID, y: gy / QR_GRID })
  const sampleAvg = (gx, gy, spread) => {
    let sum = 0
    let n = 0
    for (const [dx, dy] of [[0, 0], [-spread, -spread], [spread, -spread], [-spread, spread], [spread, spread]]) {
      const p = toImage(gx + dx, gy + dy)
      if (!p) return null
      sum += luma(imageData, p.x, p.y)
      n++
    }
    return sum / n
  }

  const whitePts = [[1.5, 4.5], [7.5, 4.5], [4.5, 1.5], [4.5, 7.5]]
  const blackPts = [[0.5, 4.5], [8.5, 4.5], [4.5, 0.5], [4.5, 8.5]]
  let whiteSum = 0, blackSum = 0
  for (const [gx, gy] of whitePts) {
    const v = sampleAvg(gx, gy, 0.16)
    if (v === null) return null
    whiteSum += v
  }
  for (const [gx, gy] of blackPts) {
    const v = sampleAvg(gx, gy, 0.16)
    if (v === null) return null
    blackSum += v
  }
  const white = whiteSum / whitePts.length
  const black = blackSum / blackPts.length
  const contrast = white - black
  if (contrast < minContrast) return null
  const threshold = (white + black) / 2

  let bits = 0
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      const v = sampleAvg(2 + x + 0.5, 2 + y + 0.5, 0.18)
      if (v === null) return null
      if (v < threshold) bits |= 1 << (y * 5 + x)
    }
  }
  return { bits, contrast }
}

function diagonalIntersection(corners) {
  const l1 = {
    px: corners[0].x, py: corners[0].y,
    dx: corners[2].x - corners[0].x, dy: corners[2].y - corners[0].y,
  }
  const l2 = {
    px: corners[1].x, py: corners[1].y,
    dx: corners[3].x - corners[1].x, dy: corners[3].y - corners[1].y,
  }
  return intersectLines(l1, l2)
}

// Canonical printed +x direction in image coordinates for a decoded rotation k.
function canonicalEdge(corners, k) {
  const [tl, tr, , bl] = corners
  switch (k) {
    case 0: return [tl, tr]
    case 1: return [bl, tl]
    case 2: return [tr, tl]
    default: return [tl, bl]
  }
}

export function detectMiniQrMarkers(imageData, options = {}) {
  const { blobs, threshold } = detectDarkComponents(imageData, options)
  const minMarkerPx = options.minMarkerPx ?? 10
  const candidates = blobs.filter((b) => isRingCandidate(b, minMarkerPx)).slice(0, options.maxCandidates ?? 60)
  const detections = []
  const minContrast = options.minContrast ?? 65

  for (const blob of candidates) {
    const rect = options.fastOrientation
      ? findRectOrientationFast(blob.pixels)
      : findRectOrientation(blob.pixels)
    const width = (rect.width + rect.height) / 2
    if (width < minMarkerPx) continue
    const corners = options.refineCorners === false ? rect.corners : refineCorners(imageData, rect.corners)
    const sampled = sampleBits(imageData, corners, { minContrast })
    if (!sampled) continue
    const decoded = decodeBits(sampled.bits)
    if (!decoded) continue

    const marker = CODE_TO_MARKER.get(CODEBOOK[decoded.codeIndex])
    if (!marker) continue
    const centerPx = diagonalIntersection(corners)
    if (!centerPx) continue

    const sides = corners.map((c, i) => {
      const next = corners[(i + 1) % 4]
      return Math.hypot(next.x - c.x, next.y - c.y)
    })
    const borderPx = sides.reduce((s, v) => s + v, 0) / 4

    const detection = {
      code: marker.code,
      value: marker.value,
      isPen: marker.id === 'PEN',
      corners,
      centerPx,
      borderPx,
      angleDeg: null, // filled in once the sheet homography is known
      rotationK: decoded.k,
      hamming: decoded.dist,
      margin: decoded.margin,
      contrast: Math.round(sampled.contrast),
    }
    detections.push(detection)
    if (options.stopOnPen && detection.isPen) break
  }

  return { detections, threshold, candidateCount: candidates.length }
}

// Angle of the marker's printed +x axis in sheet mm, using the sheet homography.
export function markerAngleDeg(detection, homographyMatrix) {
  const [start, end] = canonicalEdge(detection.corners, detection.rotationK)
  const a = applyHomography(homographyMatrix, start)
  const b = applyHomography(homographyMatrix, end)
  if (!a || !b) return null
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
}
