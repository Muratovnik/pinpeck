import { pinPosition, type Box, type Point } from '#src/model/geometry.ts'
import { primary } from '#src/ui/palette.ts'

// Coordinates are relative to the tip, not the centre of the bubble.
export const commentPath = 'M0 0 L1.8 -5.7 A12 12 0 1 1 5.7 -1.8 Z'

export function commentBubble(x: number, y: number, area: Box, size: number) {
  const scale = size / 24
  const right = area.x + area.w - x
  const above = y - area.y
  return {
    data: commentPath,
    scaleX: right < size + 1 && right < x - area.x ? -scale : scale,
    scaleY: above < size + 1 && above < area.y + area.h - y ? -scale : scale,
    fill: primary,
    stroke: '#ffffff',
    lineJoin: 'round' as const,
  }
}

export function commentMarker(box: Box, point: Point, area: Box, size = 24) {
  const { x, y } = pinPosition(box, point)
  return { x, y, ...commentBubble(x, y, area, size), strokeWidth: 1.5 }
}
