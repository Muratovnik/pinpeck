import { union, type Box, type Point } from '#src/model/geometry.ts'
import type { Choice, Outline } from '#src/pick/types.ts'

export function loopBox(paths: Outline[], choices: Choice[]) {
  if (paths.length !== 1 || paths[0].tool !== 'loop' || paths[0].op === 'subtract') return
  const active = choices.filter((c) => c.active)
  return union(active.map((c) => c.box))
}

export function roundedFrame({ x, y, w, h }: Box) {
  const r = Math.min(8, w / 2, h / 2)
  const points: Point[] = []
  for (const [cx, cy, start] of [
    [x + r, y + r, Math.PI],
    [x + w - r, y + r, 1.5 * Math.PI],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
  ]) {
    for (let i = 0; i <= 6; i++) {
      const angle = start + (i * Math.PI) / 12
      points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)])
    }
  }
  return points
}

function perimeter(path: Point[]) {
  let length = 0
  const offsets = path.map(([x, y], i) => {
    if (i) length += Math.hypot(x - path[i - 1][0], y - path[i - 1][1])
    return length
  })
  return { path, offsets: offsets.map((n) => n / length) }
}

function mix([x, y]: Point, [u, v]: Point, t: number): Point {
  return [x + (u - x) * t, y + (v - y) * t]
}

type Path = ReturnType<typeof perimeter>

function sample({ path, offsets }: Path, stops: number[]) {
  let i = 1
  return stops.map((t) => {
    while (offsets[i] < t) i++
    const start = offsets[i - 1]
    return mix(path[i - 1], path[i], t === start ? 0 : (t - start) / (offsets[i] - start))
  })
}

function nearest({ path, offsets }: Path, [x, y]: Point) {
  let best = Infinity
  let offset = 0
  for (let i = 1; i < path.length; i++) {
    const [u, v] = path[i - 1]
    const dx = path[i][0] - u
    const dy = path[i][1] - v
    const length = dx * dx + dy * dy
    if (!length) continue
    const t = Math.max(0, Math.min(1, ((x - u) * dx + (y - v) * dy) / length))
    const distance = (x - u - dx * t) ** 2 + (y - v - dy * t) ** 2
    if (distance < best) {
      best = distance
      offset = offsets[i - 1] + t * (offsets[i] - offsets[i - 1])
    }
  }
  return offset
}

// Keep each turn on its own copy of the frame, even when laps differ in length.
function matchFrame(source: Path, box: Box) {
  const frame = roundedFrame(box)
  const target = perimeter([...frame, frame[0]])
  const turns = source.path.map((p) => nearest(target, p))
  for (let i = 1; i < turns.length; i++) turns[i] += Math.round(turns[i - 1] - turns[i])
  const span = turns.at(-1)! - turns[0]
  const laps = Math.max(1, Math.round(Math.abs(span)))
  const direction = span < 0 ? -1 : 1
  const seam = (turns[0] + turns.at(-1)! - direction * laps) / 2

  // Keep the order of the stroke through backtracking and overshooting tails.
  const projected = turns.map((s) => Math.min(1, Math.max(0, (direction * (s - seam)) / laps)))
  projected[0] = 0
  projected[projected.length - 1] = 1
  const ordered = projected.slice()
  for (let i = 1; i < ordered.length; i++) ordered[i] = Math.max(ordered[i - 1], ordered[i])
  let low = 1
  for (let i = projected.length - 1; i >= 0; i--) {
    low = Math.min(low, projected[i])
    ordered[i] = 0.4 * (ordered[i] + low) + 0.2 * source.offsets[i]
  }

  const [join] = sample(target, [seam - Math.floor(seam)])
  const vertices = frame
    .map((point, i) => {
      const s = direction * (target.offsets[i] - seam)
      return { point, offset: s - Math.floor(s) }
    })
    .sort((a, b) => a.offset - b.offset)
  const path = [join]
  for (let turn = 0; turn < laps; turn++) {
    for (const { point } of vertices) path.push(point)
  }
  path.push(join)
  return { target: perimeter(path), ordered, laps }
}

// Average equal distances on either side of each sample without crossing an open end.
function relax(source: Path, laps: number) {
  const relaxed = source.path.slice()
  for (let k = 1; k <= 6; k++) {
    const d = k / (128 * laps)
    const before = sample(
      source,
      source.offsets.map((s) => s - Math.min(s, d, 1 - s)),
    )
    const after = sample(
      source,
      source.offsets.map((s) => s + Math.min(s, d, 1 - s)),
    )
    for (let i = 1; i < relaxed.length - 1; i++) {
      relaxed[i] = mix(relaxed[i], mix(before[i], after[i], 0.5), 2 / (2 * k + 1))
    }
  }
  return relaxed
}

export function loopTransition(points: Point[], box: Box) {
  const stroke = perimeter(points)
  const steps = Math.max(64, Math.ceil(points.length / 2))
  const intervals = Array.from({ length: steps }, (_, i) => i / steps)
  const stops = [...new Set([...stroke.offsets, ...intervals])].sort((a, b) => a - b)
  const source = { path: sample(stroke, stops), offsets: stops }
  const { target, ordered, laps } = matchFrame(source, box)
  const offsets = [...new Set([...ordered, ...target.offsets])].sort((a, b) => a - b)
  const from = sample({ path: source.path, offsets: ordered }, offsets)
  const to = sample(target, offsets)

  const soft = sample({ path: relax(source, laps), offsets: ordered }, offsets)
  const lead = offsets.map((s) => 0.15 + 0.5 * Math.sin(Math.PI * s * laps) ** 2)
  return (t: number) => {
    const smooth = 1 - (1 - t) ** 8
    return from.map((p, i) => {
      const local = t + lead[i] * t * (1 - t)
      return mix(mix(p, soft[i], smooth), to[i], local * local * (3 - 2 * local))
    })
  }
}
