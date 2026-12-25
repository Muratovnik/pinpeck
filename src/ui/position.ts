import { anchors, type Box } from '#src/model/geometry.ts'

export function withinViewport(point: Pick<Box, 'x' | 'y'>, w: number, h: number, viewport: Box) {
  const clamp = (n: number, size: number, start: number, length: number) =>
    Math.max(start, Math.min(Math.max(start + 8, n), start + length - size - 8))
  return {
    x: clamp(point.x, w, viewport.x, viewport.w),
    y: clamp(point.y, h, viewport.y, viewport.h),
  }
}

function overlap(a: Box, b: Box) {
  const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return Math.max(0, x) * Math.max(0, y)
}

export function commentPosition(
  anchor: Box,
  panel: Box,
  viewport: Box,
  w: number,
  h: number,
  frame: Box | null,
) {
  const pin = !anchor.w && !anchor.h
  const gap = pin ? 30 : 14
  const { x, y } = anchor
  const below = y + anchor.h + gap
  const right = x + anchor.w + gap
  const left = x - w - gap
  const above = y - h - gap
  const sideY = pin ? y - 28 : y
  const sides = [
    [right, sideY],
    [left, sideY],
  ]
  const rows = [
    [x, below],
    [x, above],
    [x + anchor.w - w, below],
    [x + anchor.w - w, above],
  ]
  const options = pin || anchor.w >= w ? [...sides, ...rows] : [...rows, ...sides]
  if (pin && frame) {
    options.push([x, frame.y + frame.h + 12], [x, frame.y - h - 12])
  }
  // A large selection can occupy the whole page. Keep the panel and grips reachable.
  if (anchor.w > w + 40 && anchor.h > h + 40) options.push([x + anchor.w - w - 20, y + 20], [x + 20, y + 20])
  if (panel.w) options.push([panel.x - w - 8, sideY], [panel.x + panel.w + 8, sideY])
  const margin = { x: x - gap, y: y - gap, w: anchor.w + gap * 2, h: anchor.h + gap * 2 }
  const grips = frame
    ? anchors.map(([u, v]) => ({
        x: frame.x + frame.w * u - 8,
        y: frame.y + frame.h * v - 8,
        w: 16,
        h: 16,
      }))
    : []
  const candidates = options.map(([dx, dy]) => {
    const box = { ...withinViewport({ x: dx, y: dy }, w, h, viewport), w, h }
    const edge = pin ? 0 : overlap(box, margin) - overlap(box, anchor)
    const covered = grips.reduce((sum, grip) => sum + overlap(box, grip), 0)
    // Keep a pin's editor adjacent even if there is more space across the page.
    const distance = pin
      ? Math.hypot(Math.max(box.x - x, x - box.x - w, 0), Math.max(box.y - y, y - box.y - h, 0))
      : 0
    const score = overlap(box, panel) * 10 + overlap(box, margin) + edge + covered + distance * 10
    return { ...box, score }
  })
  return candidates.sort((a, b) => a.score - b.score)[0]
}
