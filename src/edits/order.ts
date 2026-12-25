import type { Move } from '#src/model/edits.ts'
import type { Box, Point } from '#src/model/geometry.ts'
import { isStyled, type Styled } from '#src/edits/overrides.ts'

/** `order`: the container follows the CSS property. A row or a column of plain flow is shifted instead. */
type Way = 'order' | 'row' | 'column'
export type Layout = { items: Styled[]; way: Way }

const flowing = (el: Element) => {
  const { display, position, float } = getComputedStyle(el)
  return (
    display !== 'none' &&
    display !== 'contents' &&
    position !== 'absolute' &&
    position !== 'fixed' &&
    float === 'none' &&
    el.getClientRects().length > 0
  )
}

/** The items of a container as they are shown one after another, if their order can be shown changed. */
export function layoutOf(parent: Element): Layout | undefined {
  const items = Array.from(parent.children).filter(flowing)
  if (items.length < 2 || !items.every(isStyled)) return
  const { display } = getComputedStyle(parent)
  if (/(?:^|-)(?:flex|grid)$/.test(display)) {
    const order = new Map(items.map((el) => [el, Number(getComputedStyle(el).order)]))
    return { way: 'order', items: items.sort((a, b) => order.get(a)! - order.get(b)!) }
  }
  if (display === 'contents') return
  const boxes = items.map((el) => el.getBoundingClientRect())
  const follows = (start: 'top' | 'left', end: 'bottom' | 'right') =>
    boxes.every((box, i) => !i || box[start] >= boxes[i - 1][end] - 0.5)
  // Lines of text wrap again in another order, and nothing here can tell how.
  const way = follows('top', 'bottom') ? 'column' : follows('left', 'right') ? 'row' : undefined
  return way && { way, items }
}

/** Declarations that show the items of a container in this order without moving a node. */
export function arrangement({ items, way }: Layout, next: Styled[]) {
  const result = new Map<Styled, Record<string, string>>()
  if (way === 'order') {
    next.forEach((el, i) => result.set(el, { order: String(i) }))
    return result
  }
  const [start, end] = way === 'column' ? (['top', 'bottom'] as const) : (['left', 'right'] as const)
  const boxes = new Map(items.map((el) => [el, el.getBoundingClientRect()]))
  const places = items.map((el) => boxes.get(el)!)
  let at = places[0][start]
  next.forEach((el, i) => {
    const box = boxes.get(el)!
    const { position, [start]: own } = getComputedStyle(el)
    const shift = at - box[start]
    // The gaps stay where they were, so the container keeps its size.
    at += box[end] - box[start] + (i + 1 < places.length ? places[i + 1][start] - places[i][end] : 0)
    if (Math.abs(shift) < 0.05) return
    const offset = position === 'static' ? 0 : parseFloat(own) || 0
    result.set(el, {
      position: position === 'static' ? 'relative' : position,
      [start]: `${Math.round((offset + shift) * 100) / 100}px`,
    })
  })
  return result
}

export const sameList = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((item, i) => item === b[i])

type Placed<T> = { el: T; to: number; anchor?: { side: Move['side']; el: T } }
/** The order after these moves. An anchor says the place better once the list has other items. */
export function replay<T>(base: readonly T[], moves: Placed<T>[]): T[] {
  const moved = new Set(moves.map(({ el }) => el))
  const result = base.filter((el) => !moved.has(el))
  for (const { el, to, anchor } of [...moves].sort((a, b) => a.to - b.to)) {
    const at = anchor ? result.indexOf(anchor.el) : -1
    result.splice(at < 0 ? to : anchor!.side === 'after' ? at + 1 : at, 0, el)
  }
  return result
}

/**
 * The place of each moved item: after the one before it, which stays or was placed earlier, so that an
 * agent can repeat the moves one by one. The first item goes before the first one that stays.
 */
export function placesOf<T>(base: readonly T[], next: readonly T[], moved: ReadonlySet<T>) {
  const stays = next.find((el) => !moved.has(el))
  return next.flatMap((el, to) => {
    if (!moved.has(el)) return []
    const side = to ? 'after' : 'before'
    return [{ el, from: base.indexOf(el), to, side, anchor: to ? next[to - 1] : (stays ?? next[1]) } as const]
  })
}

/** Which way the shown items go: along a line or down, and whether the later ones stand earlier. */
export function directionOf(boxes: Box[]) {
  const steps = boxes.slice(1).map((box, i) => {
    const last = boxes[i]
    const shared = Math.min(box.y + box.h, last.y + last.h) - Math.max(box.y, last.y)
    return { level: shared > Math.min(box.h, last.h) / 2, dx: box.x - last.x, dy: box.y - last.y }
  })
  const level = steps.find((step) => step.level)
  return { across: !!level, reversed: level ? level.dx < 0 : (steps[0]?.dy ?? 0) < 0 }
}

/** The place for an item dropped at this point: before the item with this index, or after the last one. */
export function slotAt(boxes: Box[], [x, y]: Point) {
  const { across, reversed } = directionOf(boxes)
  const away = ({ x: left, y: top, w, h }: Box) =>
    Math.hypot(Math.max(left - x, 0, x - left - w), Math.max(top - y, 0, y - top - h))
  let nearest = 0
  for (let i = 1; i < boxes.length; i++) if (away(boxes[i]) < away(boxes[nearest])) nearest = i
  const { x: left, y: top, w, h } = boxes[nearest]
  const far = across ? x > left + w / 2 : y > top + h / 2
  const line: Box = across
    ? { x: far ? left + w + 2 : left - 5, y: top, w: 3, h }
    : { x: left, y: far ? top + h + 2 : top - 5, w, h: 3 }
  return { index: far !== reversed ? nearest + 1 : nearest, line }
}
