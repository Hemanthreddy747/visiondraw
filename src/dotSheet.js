// Dot lattice, minimal QR-style ID markers, exact-mm print sheets and sticker downloads.
// Each marker is a 9x9 matrix: thick black border + white separator + 5x5 ID code.
// The 9 unique 25-bit codes have minimum Hamming distance 10 (including all 90-degree
// rotations), so false readings from photo dots, shadows, or random dark shapes are rejected.

export const SHEET_MM = { width: 1000, height: 700 }
export const DOT_PITCH_MM = 10
export const DOT_DIAMETER_MM = 4
export const MAX_PHOTO_MM = { width: 820, height: 520 }
export const CALIB_CROSS_MM = { x: 250, y: 655 }

export const QR_GRID = 9
export const QR_DATA_GRID = 5
export const WALL_QR_MODULE_MM = 6.5
export const PEN_QR_MODULE_MM = 5
export const QR_TILE_PAD_MM = 2
export const WALL_QR_MM = QR_GRID * WALL_QR_MODULE_MM // 58.5 mm border-to-border
export const PEN_QR_MM = QR_GRID * PEN_QR_MODULE_MM // 45 mm border-to-border
export const WALL_QR_TILE_MM = WALL_QR_MM + QR_TILE_PAD_MM * 2 // 62.5 mm
export const PEN_QR_TILE_MM = PEN_QR_MM + QR_TILE_PAD_MM * 2 // 49 mm

// Nine 25-bit IDs, bit (y * 5 + x) for the 5x5 data area.
export const CODEBOOK = [
  0x0a2188c, 0x0f7731e, 0x0030751, 0x1cc66da,
  0x1f23151, 0x0ec3b81, 0x1fa84ab, 0x165a299,
  0x06f59e4,
]

// 4 corners + 4 mid-edge reference QRs printed on the same sheet as the dots.
export const REF_MARKERS = [
  { id: 'R0', value: '0', xMm: 45, yMm: 45, code: CODEBOOK[0] },
  { id: 'R1', value: '1', xMm: 955, yMm: 45, code: CODEBOOK[1] },
  { id: 'R2', value: '2', xMm: 955, yMm: 655, code: CODEBOOK[2] },
  { id: 'R3', value: '3', xMm: 45, yMm: 655, code: CODEBOOK[3] },
  { id: 'R4', value: '4', xMm: 500, yMm: 45, code: CODEBOOK[4] },
  { id: 'R5', value: '5', xMm: 955, yMm: 350, code: CODEBOOK[5] },
  { id: 'R6', value: '6', xMm: 500, yMm: 655, code: CODEBOOK[6] },
  { id: 'R7', value: '7', xMm: 45, yMm: 350, code: CODEBOOK[7] },
]

export const PEN_MARKER = { id: 'PEN', value: 'P', code: CODEBOOK[8], sizeMm: PEN_QR_MM }
export const CODE_TO_MARKER = new Map([...REF_MARKERS, PEN_MARKER].map((m) => [m.code, m]))

export function qrBitGrid(code) {
  const g = new Uint8Array(QR_GRID * QR_GRID)
  for (let i = 0; i < QR_GRID; i++) {
    g[i] = 1
    g[(QR_GRID - 1) * QR_GRID + i] = 1
    g[i * QR_GRID] = 1
    g[i * QR_GRID + QR_GRID - 1] = 1
  }
  for (let y = 0; y < QR_DATA_GRID; y++) {
    for (let x = 0; x < QR_DATA_GRID; x++) {
      if ((code >>> (y * QR_DATA_GRID + x)) & 1) {
        g[(y + 2) * QR_GRID + (x + 2)] = 1
      }
    }
  }
  return g
}

function qrSvgContent(code, moduleMm, padMm, offsetX = 0, offsetY = 0) {
  const g = qrBitGrid(code)
  const size = moduleMm * QR_GRID + padMm * 2
  const rects = []
  for (let y = 0; y < QR_GRID; y++) {
    let x = 0
    while (x < QR_GRID) {
      if (!g[y * QR_GRID + x]) {
        x++
        continue
      }
      let run = 1
      while (x + run < QR_GRID && g[y * QR_GRID + x + run]) run++
      rects.push(
        `<rect x="${(offsetX + padMm + x * moduleMm).toFixed(2)}" y="${(offsetY + padMm + y * moduleMm).toFixed(2)}" width="${(run * moduleMm).toFixed(2)}" height="${moduleMm}"/>`,
      )
      x += run
    }
  }
  return `<rect x="${offsetX}" y="${offsetY}" width="${size}" height="${size}" fill="#ffffff"/><g fill="#111111">${rects.join('')}</g>`
}

export function getPhotoRect(imgWidth, imgHeight) {
  if (!imgWidth || !imgHeight) {
    return { xMm: 90, yMm: 90, widthMm: 820, heightMm: 520 }
  }
  const scale = Math.min(MAX_PHOTO_MM.width / imgWidth, MAX_PHOTO_MM.height / imgHeight)
  const widthMm = imgWidth * scale
  const heightMm = imgHeight * scale
  return {
    xMm: (SHEET_MM.width - widthMm) / 2,
    yMm: (SHEET_MM.height - heightMm) / 2,
    widthMm,
    heightMm,
  }
}

export function clampCrop(crop, srcW, srcH) {
  const min = 10
  const w = Math.max(min, Math.min(srcW, Math.round(crop.w)))
  const h = Math.max(min, Math.min(srcH, Math.round(crop.h)))
  const x = Math.max(0, Math.min(srcW - w, Math.round(crop.x)))
  const y = Math.max(0, Math.min(srcH - h, Math.round(crop.y)))
  return { x, y, w, h }
}

// Converts a loaded photo into a mm dot lattice using contrast + threshold.
export function buildDotGrid(img, contrast, threshold, crop = null, pitchMm = DOT_PITCH_MM, dotDiameterMm = DOT_DIAMETER_MM) {
  const srcW = img.naturalWidth || img.width
  const srcH = img.naturalHeight || img.height
  const c = crop ? clampCrop(crop, srcW, srcH) : { x: 0, y: 0, w: srcW, h: srcH }
  const rect = getPhotoRect(c.w, c.h)
  const pitch = Math.max(2, Number(pitchMm) || DOT_PITCH_MM)
  const dotDiameter = Math.max(1, Math.min(pitch, Number(dotDiameterMm) || DOT_DIAMETER_MM))
  const cols = Math.max(1, Math.floor(rect.widthMm / pitch))
  const rows = Math.max(1, Math.floor(rect.heightMm / pitch))
  const originX = rect.xMm + (rect.widthMm - cols * pitch) / 2
  const originY = rect.yMm + (rect.heightMm - rows * pitch) / 2

  const canvas = document.createElement('canvas')
  canvas.width = cols
  canvas.height = rows
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, cols, rows)
  ctx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, cols, rows)
  const data = ctx.getImageData(0, 0, cols, rows).data

  const dots = new Uint8Array(cols * rows)
  let dotCount = 0
  for (let i = 0; i < dots.length; i++) {
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
    const adjusted = Math.max(0, Math.min(255, (lum - 128) * contrast + 128))
    if (adjusted < threshold) {
      dots[i] = 1
      dotCount += 1
    }
  }

  return {
    cols,
    rows,
    pitch,
    dotDiameterMm: dotDiameter,
    originX,
    originY,
    dots,
    dotCount,
    totalCells: cols * rows,
    photoRect: rect,
    contrast,
    threshold,
  }
}

export function cellCenterMm(grid, col, row) {
  return {
    x: grid.originX + (col + 0.5) * grid.pitch,
    y: grid.originY + (row + 0.5) * grid.pitch,
  }
}

export function snapToCell(grid, pointMm) {
  const col = Math.max(
    0,
    Math.min(grid.cols - 1, Math.round((pointMm.x - grid.originX) / grid.pitch - 0.5)),
  )
  const row = Math.max(
    0,
    Math.min(grid.rows - 1, Math.round((pointMm.y - grid.originY) / grid.pitch - 0.5)),
  )
  const center = cellCenterMm(grid, col, row)
  return {
    col,
    row,
    center,
    isDot: Boolean(grid.dots[row * grid.cols + col]),
    distanceMm: Math.hypot(pointMm.x - center.x, pointMm.y - center.y),
    key: `${col},${row}`,
  }
}

export function drawDotPreview(canvas, grid) {
  if (!canvas || !grid) return
  const dpr = window.devicePixelRatio || 1
  const cssW = canvas.clientWidth || 220
  const cssH = Math.round((cssW * SHEET_MM.height) / SHEET_MM.width)
  canvas.width = Math.round(cssW * dpr)
  canvas.height = Math.round(cssH * dpr)
  canvas.style.height = `${cssH}px`
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, cssW, cssH)

  const sx = cssW / SHEET_MM.width
  const sy = cssH / SHEET_MM.height
  const r = Math.max(0.7, ((grid.dotDiameterMm ?? DOT_DIAMETER_MM) / 2) * sx)

  ctx.strokeStyle = '#e7e7f0'
  ctx.lineWidth = 1
  ctx.strokeRect(
    grid.photoRect.xMm * sx,
    grid.photoRect.yMm * sy,
    grid.photoRect.widthMm * sx,
    grid.photoRect.heightMm * sy,
  )

  ctx.fillStyle = '#11111b'
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (!grid.dots[row * grid.cols + col]) continue
      const c = cellCenterMm(grid, col, row)
      ctx.beginPath()
      ctx.arc(c.x * sx, c.y * sy, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  for (const m of REF_MARKERS) {
    const g = qrBitGrid(m.code)
    const mod = WALL_QR_MODULE_MM * sx
    const x0 = (m.xMm - WALL_QR_MM / 2) * sx
    const y0 = (m.yMm - WALL_QR_MM / 2) * sy
    ctx.fillStyle = '#11111b'
    for (let y = 0; y < QR_GRID; y++) {
      for (let x = 0; x < QR_GRID; x++) {
        if (!g[y * QR_GRID + x]) continue
        ctx.fillRect(x0 + x * mod, y0 + y * mod, Math.ceil(mod), Math.ceil(mod))
      }
    }
  }
  ctx.fillStyle = '#ef4444'
  ctx.beginPath()
  ctx.arc(CALIB_CROSS_MM.x * sx, CALIB_CROSS_MM.y * sy, 2.5, 0, Math.PI * 2)
  ctx.fill()
}

function escapeXml(text) {
  return String(text).replace(/[<>&'"]/g, (ch) => {
    switch (ch) {
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '&': return '&amp;'
      case "'": return '&apos;'
      default: return '&quot;'
    }
  })
}

// Exact-size printable SVG: photo dots + 8 unique ID QRs + 100 mm ruler + calibration cross.
export function generatePrintSheetSvg(grid) {
  const dotR = (grid.dotDiameterMm ?? DOT_DIAMETER_MM) / 2
  const dots = []
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      if (!grid.dots[row * grid.cols + col]) continue
      const c = cellCenterMm(grid, col, row)
      dots.push(`<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${dotR}"/>`)
    }
  }

  const refs = REF_MARKERS.map((m) => (
    qrSvgContent(m.code, WALL_QR_MODULE_MM, QR_TILE_PAD_MM, m.xMm - WALL_QR_MM / 2, m.yMm - WALL_QR_MM / 2) +
    `<text x="${m.xMm}" y="${(m.yMm + WALL_QR_MM / 2 + QR_TILE_PAD_MM + 4).toFixed(1)}" text-anchor="middle" font-size="4" fill="#888">${m.id}</text>`
  )).join('')

  const rulerTicks = []
  for (let i = 0; i <= 100; i += 10) {
    const h = i % 50 === 0 ? 7 : 4
    rulerTicks.push(`<line x1="${110 + i}" y1="8" x2="${110 + i}" y2="${8 + h}" stroke="#111" stroke-width="0.4"/>`)
  }

  const cross = CALIB_CROSS_MM
  const summary = `Contrast ${grid.contrast.toFixed(2)} · Threshold ${Math.round(grid.threshold)} · ${grid.dotCount} dots · ${grid.pitch} mm pitch · ${grid.dotDiameterMm ?? DOT_DIAMETER_MM} mm dot · print at 100% / actual size`

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET_MM.width}mm" height="${SHEET_MM.height}mm" viewBox="0 0 ${SHEET_MM.width} ${SHEET_MM.height}">
  <rect width="${SHEET_MM.width}" height="${SHEET_MM.height}" fill="#ffffff"/>
  <rect x="${grid.photoRect.xMm.toFixed(1)}" y="${grid.photoRect.yMm.toFixed(1)}" width="${grid.photoRect.widthMm.toFixed(1)}" height="${grid.photoRect.heightMm.toFixed(1)}" fill="none" stroke="#dcdcec" stroke-width="0.5" stroke-dasharray="3 2"/>
  <g fill="#111111">${dots.join('')}</g>
  ${refs}
  <g stroke="#111111" stroke-width="0.5">
    <line x1="110" y1="8" x2="210" y2="8"/>
    ${rulerTicks.join('')}
  </g>
  <text x="110" y="22" font-size="4" fill="#555">100 mm ruler — verify with a real ruler</text>
  <g stroke="#ef4444" stroke-width="0.8">
    <line x1="${cross.xMm - 7}" y1="${cross.yMm - 7}" x2="${cross.xMm + 7}" y2="${cross.yMm + 7}"/>
    <line x1="${cross.xMm + 7}" y1="${cross.yMm - 7}" x2="${cross.xMm - 7}" y2="${cross.yMm + 7}"/>
    <circle cx="${cross.xMm}" cy="${cross.yMm}" r="3" fill="none"/>
  </g>
  <text x="${cross.xMm}" y="${cross.yMm + 15}" text-anchor="middle" font-size="4" fill="#b91c1c">Pen tip calibration ✕</text>
  <text x="${SHEET_MM.width - 20}" y="${SHEET_MM.height - 8}" text-anchor="end" font-size="4" fill="#555">${escapeXml(summary)}</text>
</svg>`
}

export function generateWallQrSvg(value = '0') {
  const marker = REF_MARKERS.find((m) => m.value === value) ?? REF_MARKERS[0]
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WALL_QR_TILE_MM}mm" height="${WALL_QR_TILE_MM}mm" viewBox="0 0 ${WALL_QR_TILE_MM} ${WALL_QR_TILE_MM}">
  ${qrSvgContent(marker.code, WALL_QR_MODULE_MM, QR_TILE_PAD_MM)}
</svg>`
}

export function generatePenQrSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${PEN_QR_TILE_MM}mm" height="${PEN_QR_TILE_MM}mm" viewBox="0 0 ${PEN_QR_TILE_MM} ${PEN_QR_TILE_MM}">
  ${qrSvgContent(PEN_MARKER.code, PEN_QR_MODULE_MM, QR_TILE_PAD_MM)}
</svg>`
}

// Printable A4 cut-out sheet: 8 unique wall QRs + 1 pen QR.
export function generateStickerSheetSvg() {
  const cells = []
  for (let i = 0; i < REF_MARKERS.length; i++) {
    const m = REF_MARKERS[i]
    const col = i % 3
    const row = Math.floor(i / 3)
    const x = 6 + col * 66
    const y = 30 + row * 74
    const off = (66 - WALL_QR_TILE_MM) / 2
    cells.push(
      `<rect x="${x}" y="${y}" width="66" height="66" fill="none" stroke="#c4c4d4" stroke-width="0.4" stroke-dasharray="2 1.5"/>` +
      qrSvgContent(m.code, WALL_QR_MODULE_MM, QR_TILE_PAD_MM, x + off, y + off) +
      `<text x="${x + 33}" y="${y + 64}" text-anchor="middle" font-size="3.5" fill="#777">Wall ${m.id} · ID ${m.value} · ${WALL_QR_TILE_MM}mm</text>`,
    )
  }
  const px = 6 + 2 * 66
  const py = 30 + 2 * 74
  const poff = (66 - PEN_QR_TILE_MM) / 2
  cells.push(
    `<rect x="${px}" y="${py}" width="66" height="66" fill="none" stroke="#c4c4d4" stroke-width="0.4" stroke-dasharray="2 1.5"/>` +
    qrSvgContent(PEN_MARKER.code, PEN_QR_MODULE_MM, QR_TILE_PAD_MM, px + poff, py + poff) +
    `<text x="${px + 33}" y="${py + 64}" text-anchor="middle" font-size="3.5" fill="#777">Pen QR · ID P · ${PEN_QR_TILE_MM}mm</text>`,
  )

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">
  <rect width="210" height="297" fill="#ffffff"/>
  <text x="6" y="11" font-size="5.5" font-weight="bold" fill="#111">VisionDraw QR tracking markers — A4 (print at 100%)</text>
  <text x="6" y="19" font-size="3.6" fill="#555">8 unique wall QR IDs + 1 pen QR ID · thick border + 5×5 code · cut along dashed lines</text>
  ${cells.join('')}
  <text x="6" y="286" font-size="3.5" fill="#555">Stick wall 0–7 at the matching printed positions on the sheet; stick the pen QR on the pen barrel, keeping it flat and visible to the camera.</text>
  <text x="6" y="292" font-size="3.2" fill="#777">Verify size after printing: each wall cut-out is 66 mm; QR tile is ${WALL_QR_TILE_MM} mm. Pen QR tile is ${PEN_QR_TILE_MM} mm.</text>
</svg>`
}

export function downloadFile(url, filename) {
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function downloadSvgString(svgString, filename) {
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }))
  downloadFile(url, filename)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(',')[1]
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function buildSimplePdfFromJpeg(jpegBytes, widthPx, heightPx) {
  // A4 in PDF points (72 dpi): 595.28 x 841.89
  const pageW = 595.28
  const pageH = 841.89
  const encoder = new TextEncoder()
  const chunks = []
  let offset = 0
  const xref = [0]
  const add = (str) => {
    const bytes = encoder.encode(str)
    chunks.push(bytes)
    offset += bytes.length
  }
  const addBytes = (bytes) => {
    chunks.push(bytes)
    offset += bytes.length
  }
  const obj = (id, body) => {
    xref[id] = offset
    add(`${id} 0 obj\n${body}\nendobj\n`)
  }

  add('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)

  xref[4] = offset
  add(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`)
  addBytes(jpegBytes)
  add('\nendstream\nendobj\n')

  const content = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`
  obj(5, `<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream`)

  const xrefOffset = offset
  add(`xref\n0 6\n`)
  add('0000000000 65535 f \n')
  for (let i = 1; i <= 5; i++) add(String(xref[i]).padStart(10, '0') + ' 00000 n \n')
  add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(total)
  let pos = 0
  for (const c of chunks) { out.set(c, pos); pos += c.length }
  return out
}

// Renders an SVG string to a single-page A4 PDF download (300 DPI).
export async function downloadSvgAsA4Pdf(svgString, filename) {
  const widthPx = 2480
  const heightPx = 3508
  const svgUrl = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = svgUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = widthPx
    canvas.height = heightPx
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, widthPx, heightPx)
    ctx.drawImage(img, 0, 0, widthPx, heightPx)
    const jpegBytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.95))
    const pdf = buildSimplePdfFromJpeg(jpegBytes, widthPx, heightPx)
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }))
    downloadFile(url, filename)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } finally {
    URL.revokeObjectURL(svgUrl)
  }
}

// Renders vector SVG to a high-resolution PNG data URL for download.
export async function svgToPngDataUrl(svgString, size = 800) {
  const svgUrl = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = svgUrl
    })
    const aspect = (img.naturalHeight || 1) / (img.naturalWidth || 1)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = Math.round(size * aspect)
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(svgUrl)
  }
}
