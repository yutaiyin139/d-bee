/**
 * 月报长图画布。只画 buildMonthPoster 已经算好的事实。
 * 不依赖 DOM / 微信：调用方传入一块能 getContext('2d') 的画布。
 */
import type { MonthPoster } from './monthPoster'

const W = 720
const CELL_W = 84
const CELL_H = 58
const GAP = 8

const BRAND = '#F5A623'
const INK = '#2B2B2B'
const INK_2 = '#6B6B6B'
const INK_3 = '#9B9B9B'
const SOFT = '#FBF3E4'

/** 两端画布上下文的公共写法。属性用宽类型，便于网页 Canvas 和微信离屏画布都能传入。 */
export interface PosterDrawContext {
  fillStyle: unknown
  font: string
  textAlign: string
  textBaseline: string
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  beginPath(): void
  moveTo(x: number, y: number): void
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void
  closePath(): void
  fill(): void
}

export interface PosterDrawCanvas {
  width: number
  height: number
  getContext(kind: '2d'): PosterDrawContext | null
}

function font(size: number, weight = 400): string {
  return `${weight} ${size}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`
}

function roundRect(ctx: PosterDrawContext, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawBrand(ctx: PosterDrawContext, subtitle: string): void {
  ctx.fillStyle = BRAND
  ctx.fillRect(0, 0, W, 8)

  ctx.fillStyle = BRAND
  ctx.beginPath()
  ctx.arc(56, 72, 26, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#fff'
  ctx.font = font(26)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('🐝', 56, 73)

  ctx.fillStyle = INK
  ctx.font = font(30, 700)
  ctx.textAlign = 'left'
  ctx.fillText('自律蜜蜂', 92, 62)

  ctx.fillStyle = INK_3
  ctx.font = font(20)
  ctx.fillText(subtitle, 92, 96)
}

/** 本月饮食长图。只画已经算好的事实，不打分。 */
export function drawMonthPoster(canvas: PosterDrawCanvas, poster: MonthPoster): void {
  const rows = Math.max(1, Math.ceil((poster.leadBlanks + poster.days.length) / 7))
  const height = 168 + poster.lines.length * 40 + 30 + rows * (CELL_H + GAP) + 72
  canvas.width = W
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.fillStyle = '#FFF9F0'
  ctx.fillRect(0, 0, W, height)
  drawBrand(ctx, poster.title)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  let y = 168
  ctx.fillStyle = INK
  ctx.font = font(24)
  for (const line of poster.lines) {
    ctx.fillText(line, 48, y)
    y += 40
  }
  y += 16
  ctx.fillStyle = INK_3
  ctx.font = font(16)
  const labels = ['一', '二', '三', '四', '五', '六', '日']
  const originX = 40
  labels.forEach((label, index) => {
    ctx.fillText(label, originX + index * (CELL_W + GAP) + 30, y)
  })
  y += 14
  poster.days.forEach((day, index) => {
    const slot = poster.leadBlanks + index
    const col = slot % 7
    const row = Math.floor(slot / 7)
    const x = originX + col * (CELL_W + GAP)
    const top = y + row * (CELL_H + GAP)
    ctx.fillStyle = day.logged ? SOFT : '#F4F1EA'
    roundRect(ctx, x, top, CELL_W, CELL_H, 12)
    ctx.fill()
    ctx.fillStyle = INK
    ctx.font = font(16, 600)
    ctx.fillText(String(Number(day.date.slice(8))), x + 10, top + 22)
    if (day.logged) {
      ctx.fillStyle = INK_2
      ctx.font = font(14)
      ctx.fillText(String(day.kcal), x + 10, top + 44)
    }
  })

  ctx.fillStyle = INK_3
  ctx.font = font(18)
  ctx.textAlign = 'left'
  ctx.fillText('自律蜜蜂 · 只记录，不打分', 48, height - 36)
}
