import { anchors, union, inside, type Box, type Point } from '#src/model/geometry.ts'
import type { Outline } from '#src/pick/types.ts'
export const bounds = (o: Outline) => union(o.points.map(([x, y]) => ({ x, y, w: 0, h: 0 })))!

// Rasterize a temporary fence, then flood only the outside. A retraced
// segment or a reversed second lap cannot punch holes in a selection.
export function mask(o: Outline) {
  const b = bounds(o)
  if (o.tool !== 'loop') return (x: number, y: number) => inside(b, x, y)
  const step = Math.max(1, b.w / 512, b.h / 512)
  const width = Math.ceil(b.w / step) + 5,
    height = Math.ceil(b.h / step) + 5
  const cells = new Uint8Array(width * height)
  const col = (x: number) => Math.round((x - b.x) / step) + 2
  const row = (y: number) => Math.round((y - b.y) / step) + 2
  let [x, y] = o.points.at(-1)!
  for (const [u, v] of o.points) {
    const n = Math.max(1, Math.ceil((Math.hypot(u - x, v - y) * 2) / step))
    for (let i = 0; i <= n; i++) cells[row(y + ((v - y) * i) / n) * width + col(x + ((u - x) * i) / n)] = 1
    x = u
    y = v
  }
  const queue = new Int32Array(cells.length)
  let end = 0
  function visit(index: number) {
    if (cells[index] === 0) {
      cells[index] = 2
      queue[end++] = index
    }
  }
  visit(0)
  for (let i = 0; i < end; i++) {
    const j = queue[i]
    visit(j - 1)
    visit(j + 1)
    visit(j - width)
    visit(j + width)
  }
  return (x: number, y: number) => inside(b, x, y) && cells[row(y) * width + col(x)] !== 2
}

export function resize(path: Outline, grip: number, dx: number, dy: number, viewport?: Point): Outline {
  const b = bounds(path)
  const [u, v] = anchors[grip] ?? [0.5, 0.5]
  if (viewport) {
    dx = Math.max(
      grip >= 0 && u === 1 ? -Infinity : -b.x,
      Math.min(grip >= 0 && u === 0 ? Infinity : viewport[0] - b.x - b.w, dx),
    )
    dy = Math.max(
      grip >= 0 && v === 1 ? -Infinity : -b.y,
      Math.min(grip >= 0 && v === 0 ? Infinity : viewport[1] - b.y - b.h, dy),
    )
  }
  function shift(coord: number, origin: number, size: number, delta: number, anchor: number) {
    if (grip < 0) return coord + delta
    if (anchor === 0.5 || !size) return coord
    const ratio = (coord - origin) / size
    return coord + (anchor ? ratio * Math.max(3 - size, delta) : (1 - ratio) * Math.min(size - 3, delta))
  }
  return {
    ...path,
    points: path.points.map(([x, y]) => [shift(x, b.x, b.w, dx, u), shift(y, b.y, b.h, dy, v)]),
  }
}

export function groups(boxes: Box[]) {
  let result = boxes.slice()
  for (const vertical of [false, true]) {
    const [main, cross, size, span] = vertical
      ? (['y', 'x', 'h', 'w'] as const)
      : (['x', 'y', 'w', 'h'] as const)
    result.sort((a, b) => a[cross] - b[cross] || a[main] - b[main])
    const merged: Box[] = []
    for (const b of result) {
      const a = merged.at(-1)
      if (
        a &&
        Math.abs(a[cross] - b[cross]) <= 1 &&
        Math.abs(a[span] - b[span]) <= 1 &&
        b[main] >= a[main] &&
        b[main] - a[main] - a[size] <= Math.min(16, Math.max(6, a[span] * 0.4))
      ) {
        merged[merged.length - 1] = union([a, b])!
      } else merged.push(b)
    }
    result = merged
  }
  return result
}
