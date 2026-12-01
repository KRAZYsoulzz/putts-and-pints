import type { RecapGraphicData } from './share-recap'

const W = 1080
const PAD = 56
const CARD_X = PAD
const CARD_W = W - PAD * 2

const FONT_DISPLAY = '"Barlow Condensed", "Oswald", system-ui, -apple-system, sans-serif'
const FONT_BODY = '"Inter", system-ui, -apple-system, sans-serif'

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let trimmed = text
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1)
  }
  return `${trimmed}…`
}

function placeBadgeColors(place: number): { bg: string; fg: string; border: string } {
  if (place === 1) return { bg: 'rgba(245, 158, 11, 0.22)', fg: '#fbbf24', border: 'rgba(251, 191, 36, 0.5)' }
  if (place === 2) return { bg: 'rgba(203, 213, 225, 0.16)', fg: '#e2e8f0', border: 'rgba(203, 213, 225, 0.4)' }
  if (place === 3) return { bg: 'rgba(232, 111, 44, 0.2)', fg: '#fb923c', border: 'rgba(232, 111, 44, 0.45)' }
  return { bg: 'rgba(255, 255, 255, 0.05)', fg: '#94a3b8', border: 'rgba(255, 255, 255, 0.1)' }
}

function measureCanvasHeight(data: RecapGraphicData): number {
  let y = 56 // top padding
  y += 28 // eyebrow
  y += 66 // title
  y += 32 // subtitle
  y += 58 // badges row + gap

  for (const sec of data.sections) {
    y += 58 // section header
    for (const row of sec.rows) {
      y += row.subtext ? 76 : 60
    }
    if (sec.footnote) y += 46
    y += 28 // gap after section card
  }

  if (data.footerHighlights.length > 0) {
    y += 26 + data.footerHighlights.length * 36 + 24
  }

  y += 64 // brand footer + bottom padding
  return Math.max(720, y)
}

export function renderRecapGraphicToCanvas(
  canvas: HTMLCanvasElement,
  data: RecapGraphicData,
): void {
  const height = measureCanvasHeight(data)
  canvas.width = W
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 0, height)
  bg.addColorStop(0, '#12151c')
  bg.addColorStop(1, '#0b0d12')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, height)

  // Subtle top orange glow
  const glow = ctx.createRadialGradient(W * 0.5, 0, 20, W * 0.5, 0, 560)
  glow.addColorStop(0, 'rgba(232, 111, 44, 0.22)')
  glow.addColorStop(1, 'rgba(232, 111, 44, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, 360)

  // Top accent bar
  ctx.fillStyle = '#e86f2c'
  ctx.fillRect(0, 0, W, 8)

  let y = 56

  // Eyebrow
  ctx.fillStyle = '#f28c4b'
  ctx.font = `700 20px ${FONT_BODY}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(data.eyebrow, PAD, y)
  y += 30

  // Event Title
  ctx.fillStyle = '#f8fafc'
  ctx.font = `700 56px ${FONT_DISPLAY}`
  ctx.fillText(fitText(ctx, data.title.toUpperCase(), CARD_W), PAD, y)
  y += 64

  // Subtitle (date / location)
  ctx.fillStyle = '#94a3b8'
  ctx.font = `500 22px ${FONT_BODY}`
  ctx.fillText(fitText(ctx, data.subtitle, CARD_W), PAD, y)
  y += 36

  // Badges row
  let bx = PAD
  ctx.font = `600 18px ${FONT_BODY}`
  for (const badge of data.badges) {
    const bw = Math.ceil(ctx.measureText(badge).width) + 28
    roundRect(ctx, bx, y, bw, 36, 18)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = '#e2e8f0'
    ctx.textBaseline = 'middle'
    ctx.fillText(badge, bx + 14, y + 18)
    bx += bw + 12
  }
  y += 58

  // Sections
  for (const sec of data.sections) {
    const rowsHeight = sec.rows.reduce((sum, r) => sum + (r.subtext ? 76 : 60), 0)
    const secCardH = 56 + rowsHeight + (sec.footnote ? 46 : 0)

    roundRect(ctx, CARD_X, y, CARD_W, secCardH, 16)
    ctx.fillStyle = '#171b24'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    // Section header bar
    ctx.save()
    roundRect(ctx, CARD_X, y, CARD_W, 56, 16)
    ctx.clip()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)'
    ctx.fillRect(CARD_X, y, CARD_W, 56)
    ctx.restore()

    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillStyle = '#f8fafc'
    ctx.font = `700 26px ${FONT_DISPLAY}`
    ctx.fillText(sec.title.toUpperCase(), CARD_X + 24, y + 29)

    if (sec.subtitle) {
      ctx.textAlign = 'right'
      ctx.fillStyle = '#94a3b8'
      ctx.font = `600 18px ${FONT_BODY}`
      ctx.fillText(sec.subtitle, CARD_X + CARD_W - 24, y + 29)
    }

    // Header divider
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(CARD_X, y + 56)
    ctx.lineTo(CARD_X + CARD_W, y + 56)
    ctx.stroke()

    let ry = y + 56
    sec.rows.forEach((row, idx) => {
      const rh = row.subtext ? 76 : 60
      if (row.place === 1) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.08)'
        ctx.fillRect(CARD_X + 1, ry, CARD_W - 2, rh)
      } else if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.018)'
        ctx.fillRect(CARD_X + 1, ry, CARD_W - 2, rh)
      }

      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(CARD_X + 20, ry)
        ctx.lineTo(CARD_X + CARD_W - 20, ry)
        ctx.stroke()
      }

      const midY = ry + rh / 2

      // Place pill
      const colors = placeBadgeColors(row.place)
      roundRect(ctx, CARD_X + 20, midY - 17, 62, 34, 8)
      ctx.fillStyle = colors.bg
      ctx.fill()
      ctx.strokeStyle = colors.border
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = colors.fg
      ctx.font = `700 18px ${FONT_BODY}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(row.placeLabel, CARD_X + 20 + 31, midY + 1)

      // Right columns: payout (optional) + score
      ctx.textAlign = 'right'
      const rightEdge = CARD_X + CARD_W - 24
      let scoreRightX = rightEdge
      if (row.payout) {
        ctx.fillStyle = '#2dd4bf'
        ctx.font = `700 21px ${FONT_BODY}`
        const payW = ctx.measureText(row.payout).width
        ctx.fillText(row.payout, rightEdge, midY)
        scoreRightX = rightEdge - payW - 24
      }

      ctx.fillStyle = row.place === 1 ? '#fbbf24' : '#e2e8f0'
      ctx.font = `700 22px ${FONT_BODY}`
      const scoreW = ctx.measureText(row.score).width
      ctx.fillText(row.score, scoreRightX, midY)

      // Name & optional subtext
      const nameX = CARD_X + 98
      const maxNameW = Math.max(160, scoreRightX - scoreW - nameX - 20)
      ctx.textAlign = 'left'
      ctx.fillStyle = '#f8fafc'
      ctx.font = `${row.place <= 3 ? 700 : 600} 23px ${FONT_BODY}`
      if (row.subtext) {
        ctx.fillText(fitText(ctx, row.name, maxNameW), nameX, ry + 26)
        ctx.fillStyle = row.place === 1 ? '#f28c4b' : '#94a3b8'
        ctx.font = `500 16px ${FONT_BODY}`
        ctx.fillText(fitText(ctx, row.subtext, maxNameW), nameX, ry + 53)
      } else {
        ctx.fillText(fitText(ctx, row.name, maxNameW), nameX, midY)
      }

      ry += rh
    })

    if (sec.footnote) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(CARD_X + 20, ry)
      ctx.lineTo(CARD_X + CARD_W - 20, ry)
      ctx.stroke()

      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#f28c4b'
      ctx.font = `600 17px ${FONT_BODY}`
      ctx.fillText(fitText(ctx, sec.footnote, CARD_W - 48), CARD_X + 24, ry + 23)
    }

    y += secCardH + 24
  }

  // Footer highlights (Ace/CTP, Course Fund)
  if (data.footerHighlights.length > 0) {
    const fhH = 22 + data.footerHighlights.length * 36 + 14
    roundRect(ctx, CARD_X, y, CARD_W, fhH, 14)
    ctx.fillStyle = 'rgba(45, 212, 191, 0.07)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.25)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#e2e8f0'
    ctx.font = `600 19px ${FONT_BODY}`
    data.footerHighlights.forEach((line, i) => {
      ctx.fillText(fitText(ctx, line, CARD_W - 48), CARD_X + 24, y + 32 + i * 36)
    })
    y += fhH + 20
  }

  // Brand Footer
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillStyle = '#64748b'
  ctx.font = `600 17px ${FONT_BODY}`
  ctx.fillText('PUTTS & PINTS DISC GOLF LEAGUE', W / 2, height - 22)
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('Could not generate standings image.'))
    }, 'image/png')
  })
}
