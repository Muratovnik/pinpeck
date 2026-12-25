import { clip, type Box } from '#src/model/geometry.ts'
import type { Note, Shots, Subject } from '#src/model/note.ts'
import { cropArea } from '#src/model/shots.ts'

type Frame = Pick<Note, 'subjects' | 'bounds' | 'viewport'>
const sides = ['x', 'y', 'w', 'h'] as const
type Measured = Pick<Subject, 'ref' | 'box'>
type Target = Measured & { el: Element }

// A screenshot and its descriptions share a coordinate system, even when the live
// DOM has changed or a target is temporarily unchecked.
export function captureFrame(position = () => ({ x: scrollX, y: scrollY })) {
  let current: Frame | undefined
  let origin: { x: number; y: number } | undefined
  // How far the known targets were from their places when they were last measured. It outlives
  // their selection: whatever comes next stands on the same changed page.
  let drift = 0
  const scrolled = new Set<Element>()
  const subjects = new Map<number, Subject>()
  function original(item: Subject) {
    const saved = subjects.get(item.ref)
    if (saved) return { ...saved, pin: item.pin, purpose: item.purpose, parent: item.parent }
    subjects.set(item.ref, item)
    return item
  }
  const distance = (targets: Measured[]) =>
    Math.max(
      0,
      ...targets.flatMap(({ ref, box }) => {
        const old = subjects.get(ref)?.box
        return old ? sides.map((side) => Math.abs(old[side] - box[side])) : []
      }),
    )
  return {
    get current() {
      return current
    },
    observe(selected: Measured[]) {
      if (current) drift = distance(selected)
    },
    scroll(container: EventTarget | null) {
      if (origin && container instanceof Element) scrolled.add(container)
    },
    // Known targets are compared directly. A target picked later, or an empty area,
    // has no earlier position, so any scrolling under it breaks the shared coordinates.
    shifted(targets: Target[], bounds: Box | null, tolerance = 0) {
      if (!origin) return false
      if (Math.max(drift, distance(targets)) > tolerance) return true
      const added = targets.filter(({ ref }) => !subjects.has(ref))
      if (targets.length && !added.length) return false
      const { x, y } = position()
      if (Math.max(Math.abs(x - origin.x), Math.abs(y - origin.y)) > tolerance) return true
      return [...scrolled].some((container) => {
        if (targets.length) return added.some(({ el }) => container !== el && container.contains(el))
        const { x, y, width: w, height: h } = container.getBoundingClientRect()
        return !!bounds && !!clip({ x, y, w, h }, bounds)
      })
    },
    clear() {
      current = undefined
      origin = undefined
      drift = 0
      scrolled.clear()
      subjects.clear()
    },
    plan(
      mode: Shots,
      bounds: Box | null,
      selected: Subject[],
      viewport: Box,
      whole: boolean,
      reuse: boolean,
    ) {
      if (!bounds) current = undefined
      else if (!reuse || !current) {
        if (mode !== 'off') origin ??= position()
        current = mode === 'off' ? undefined : { bounds, subjects: selected.map(original), viewport }
      }
      const detail = current && cropArea(current.bounds, current.subjects, false, current.viewport)
      const expanded = current && cropArea(current.bounds, current.subjects, true, current.viewport)
      const canExpand = !!(detail && expanded && (detail.w !== expanded.w || detail.h !== expanded.h))
      const crop = mode === 'screen' ? current?.viewport : canExpand && whole ? expanded : detail
      const targets = (current?.subjects ?? []).map(({ ref, box, pin }) => ({ ref, box, pin }))
      return { canExpand, crop: crop ?? null, targets }
    },
  }
}
