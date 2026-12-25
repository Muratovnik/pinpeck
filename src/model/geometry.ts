// Viewport CSS pixels, stable numeric references within a note.
export type Box = { x: number; y: number; w: number; h: number }
export type Point = [number, number]
export function sameBox(a: Box, b: Box) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}
export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const b of boxes) {
    x = Math.min(x, b.x)
    y = Math.min(y, b.y)
    right = Math.max(right, b.x + b.w)
    bottom = Math.max(bottom, b.y + b.h)
  }
  return { x, y, w: right - x, h: bottom - y }
}
export const inside = (b: Box, x: number, y: number) =>
  x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h
export const anchors: Point[] = [
  [0, 0],
  [0.5, 0],
  [1, 0],
  [1, 0.5],
  [1, 1],
  [0.5, 1],
  [0, 1],
  [0, 0.5],
]
export function pinPosition(box: Box, [u, v]: [number, number]) {
  return { x: box.x + box.w * u, y: box.y + box.h * v }
}

export function clip(a: Box, b: Box): Box | null {
  if (![a.x, a.y, a.w, a.h].every(Number.isFinite)) return null
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  const w = Math.min(a.x + a.w, b.x + b.w) - x,
    h = Math.min(a.y + a.h, b.y + b.h) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}
