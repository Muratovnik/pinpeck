import type { Choice, Operation, Outline } from '#src/pick/types.ts'
import { bounds, resize } from '#src/pick/geometry.ts'
import { union, sameBox, type Box } from '#src/model/geometry.ts'
import { loopBox } from '#src/pick/loop.ts'

export type Frame = {
  choices: Choice[]
  paths: Outline[]
  base: Choice[]
  op: Operation
  manual: Choice[]
}
export const empty = (): Frame => ({ choices: [], paths: [], base: [], op: 'set', manual: [] })

export function merge(base: Choice[], incoming: Choice[], op: Operation): Choice[] {
  if (op === 'set') return incoming
  const updates = new Map(incoming.map((c) => [c.el, c]))
  const result: Choice[] = []
  for (const old of base) {
    if (updates.has(old.el)) {
      if (op === 'add') result.push(updates.get(old.el)!)
      updates.delete(old.el)
    } else result.push(old)
  }
  if (op === 'add') result.push(...updates.values())
  return result
}
export function shape(
  frame: Frame,
  path: Outline,
  incoming: Choice[],
  operation: Operation,
  adjusting: boolean,
): Frame {
  const op = adjusting ? frame.op : operation
  if (!adjusting && op === 'subtract' && !limits(frame)) return frame
  const base = adjusting ? frame.base : op === 'set' ? [] : frame.choices
  const manual = adjusting ? frame.manual : []
  const paths = adjusting ? frame.paths.slice(0, -1) : op === 'set' ? [] : frame.paths.slice()
  paths.push({ ...path, op })
  const direct = new Set(base.filter((c) => c.active && !c.region).map((c) => c.el))
  const hits = op === 'add' ? incoming.filter((c) => !direct.has(c.el)) : incoming
  const inside = new Set(manual.length && op !== 'subtract' ? hits.map((c) => c.el) : [])
  return {
    paths,
    base,
    manual,
    op,
    choices: merge(
      merge(
        base,
        hits.map((c) => ({ ...c, region: paths.length })),
        op,
      ),
      manual.map((c) => (c.active && inside.has(c.el) ? { ...c, region: paths.length } : c)),
      'add',
    ),
  }
}
function rectangle({ x, y, w, h }: Box, op: Operation = 'set'): Outline {
  return {
    tool: 'box',
    points: [
      [x, y],
      [x + w, y + h],
    ],
    op,
  }
}
export function editable(paths: Outline[], choices: Choice[]): Outline | undefined {
  const last = paths.at(-1)
  const box = last ? loopBox(paths, choices) : activeBox(choices)
  return box ? rectangle(box, last?.op) : last
}
export function activeBox(choices: Choice[]) {
  return union(choices.filter((c) => c.active).map((c) => c.box))
}
function fitOutlines(frame: Frame, changed: Set<number>): Frame {
  const areas = new Map<number, Box[]>()
  for (const c of frame.choices) {
    const n = c.region
    if (!n || !changed.has(n) || !c.active) continue
    if (!areas.has(n)) areas.set(n, [])
    areas.get(n)!.push(c.box)
  }
  if (!areas.size) return frame
  const paths = frame.paths.map((path, i) => {
    const boxes = areas.get(i + 1)
    if (!boxes || path.op === 'subtract' || path.tool === 'space') return path
    return { ...rectangle(union(boxes)!, path.op), adjusted: true }
  })
  return { ...frame, paths }
}
export function fitAdjustment(frame: Frame): Frame {
  return fitOutlines(frame, new Set([frame.paths.length]))
}
export function resizeTransition(released: Outline, fitted: Outline) {
  const from = bounds(released)
  const to = bounds(fitted)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dw = to.w - from.w
  const dh = to.h - from.h
  const distance = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dw), Math.abs(dy + dh))
  if (distance < 0.5) return
  return {
    duration: Math.min(250, 150 + 8 * Math.sqrt(distance)),
    at(t: number): Outline {
      const k = 1 - (1 - t) ** 3 * (1 + 2 * t)
      const box = { x: from.x + k * dx, y: from.y + k * dy, w: from.w + k * dw, h: from.h + k * dh }
      return { ...rectangle(box, fitted.op), adjusted: true }
    },
  }
}
export function refine(frame: Frame, update: Choice[]): Frame {
  const choices = merge(frame.choices, update, 'add')
  const manual = merge(frame.manual, update, 'add')
  if (!choices.some((c) => c.active)) return { ...frame, choices, manual }
  const paths = frame.paths.filter((p) => p.tool === 'space' && p.op !== 'subtract')
  return { ...empty(), choices: choices.map((c) => ({ ...c, region: undefined })), manual, paths }
}
export function adjustedBox(paths: Outline[]) {
  const [path] = paths
  if (paths.length === 1 && path.tool === 'box' && path.adjusted && path.op !== 'subtract')
    return bounds(path)
}
export function visibleRegion(path: Outline, hasTargets: boolean) {
  return path.op !== 'subtract' && (path.adjusted || path.tool === 'space' || !hasTargets)
}
export function visibleRegions(paths: Outline[], hasTargets: boolean) {
  return paths.filter((p) => visibleRegion(p, hasTargets)).map(bounds)
}
export function limits(frame: Frame) {
  if (!frame.paths.length) return activeBox(frame.choices)
  const settled = adjustedBox(frame.paths) ?? loopBox(frame.paths, frame.choices)
  if (settled) return settled
  return union([
    ...frame.choices.filter((c) => c.active && !c.region).map((c) => c.box),
    ...frame.paths.filter((o) => o.op !== 'subtract').map(bounds),
  ])
}
export function rebind(
  frame: Frame,
  lookup: (el: Element, c: Choice) => Box | undefined,
  mode: 'strict' | 'fixed' | 'follow' = 'strict',
): Frame | null {
  let shift: [number, number] | undefined
  let ok = true
  function move(c: Choice) {
    const b = lookup(c.el, c)
    if (!b) {
      ok = false
      return c
    }
    if (mode !== 'strict') return { ...c, box: b }
    const dx = b.x - c.box.x,
      dy = b.y - c.box.y
    shift ??= [dx, dy]
    if (
      Math.abs(dx - shift[0]) > 0.5 ||
      Math.abs(dy - shift[1]) > 0.5 ||
      Math.abs(b.w - c.box.w) > 0.5 ||
      Math.abs(b.h - c.box.h) > 0.5
    )
      ok = false
    return { ...c, box: b }
  }
  const choices = frame.choices.map(move),
    manual = frame.manual.map(move),
    base = frame.base.map(move)
  if (ok && mode !== 'strict') {
    const next = { ...frame, choices, manual, base }
    if (mode === 'fixed' || !frame.paths.length) return next
    const changed = new Set<number>()
    for (const [i, c] of choices.entries()) {
      const n = c.region
      if (!n || !c.active) continue
      if (!sameBox(frame.choices[i].box, c.box)) changed.add(n)
    }
    return changed.size ? fitOutlines(next, changed) : next
  }
  return ok
    ? { ...frame, choices, manual, base, paths: frame.paths.map((o) => resize(o, -1, ...(shift ?? [0, 0]))) }
    : null
}
