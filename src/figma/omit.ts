import type { Effects } from '#src/figma/effects.ts'
import { redraw } from '#src/figma/drawing.ts'
import { layouts, type Layout } from '#src/figma/layout.ts'
import { hides, holds, inside, type Part } from '#src/figma/masked.ts'
import { reach, reshape } from '#src/figma/reshape.ts'
import { above, cut, holding, invisible, outsideScale, scaleFactors, scaled } from '#src/figma/scope.ts'
import { drawingPlaces, drawn, straighten } from '#src/figma/turn.ts'
import type { Box } from '#src/model/geometry.ts'

/** Generated text for a screen reader is cut to a point, but the copy gives it its full width. */
export function forReader(el: Element, pseudo: string) {
  const { overflow, width, height } = getComputedStyle(el, pseudo)
  return overflow !== 'visible' && Math.max(parseFloat(width), parseFloat(height)) <= 1
}

/** What an absolute box in `el` is placed from, if it is not above `stop`. */
function origin(el: Element, stop: Element) {
  for (let node: Element | undefined = el; node; node = node === stop ? undefined : above(node))
    if (holding(node)) return node
}

const sides = ['top', 'left', 'right', 'bottom', 'width', 'height'] as const
const rules = ['margin', 'placeSelf', 'transform', 'translate', 'boxSizing'] as const
/** Whether an absolute box has the same place and size in the copy, counted from the same element. */
function laid(source: Element, copy: Element, pseudo: string) {
  const [page, now] = [getComputedStyle(source, pseudo), getComputedStyle(copy)]
  return (
    sides.every(
      (name) => page[name] === now[name] || Math.abs(parseFloat(page[name]) - parseFloat(now[name])) <= 1,
    ) && rules.every((name) => page[name] === now[name])
  )
}

/** The exporter zooms the copy as the page does, but styles tell sizes without that. */
function sizeCanvas(top: Element, scale: ReturnType<typeof outsideScale>) {
  const holder = top.parentElement!
  const zoom = holder.currentCSSZoom ?? 1
  if (zoom === 1 && !scaled(scale)) return
  const { x, y } = top.getBoundingClientRect()
  if (zoom !== 1) holder.style.setProperty('zoom', `${+getComputedStyle(holder).zoom / zoom}`, 'important')
  if (scale && scaled(scale) && (top instanceof HTMLElement || top instanceof SVGSVGElement)) {
    const [across, down] = scaleFactors(getComputedStyle(top).scale)
    top.style.setProperty('scale', `${scale.x * across} ${scale.y * down}`, 'important')
    top.style.setProperty('transform-origin', '0 0', 'important')
  }
  const now = top.getBoundingClientRect()
  const { marginLeft, marginTop } = getComputedStyle(holder)
  holder.style.setProperty('margin-left', `${parseFloat(marginLeft) + x - now.x}px`, 'important')
  holder.style.setProperty('margin-top', `${parseFloat(marginTop) + y - now.y}px`, 'important')
}

/**
 * What to leave out of the finished copy: everything `hidden`, and some generated content. The
 * page tells nothing about where that is, only the copy does while it is laid out for export.
 * With a mask, the copy is believed only where it proves to match the page, and what could be
 * anywhere is left out. `sources` holds what each element of the copy was made from, the root first.
 */
export function omission(
  parts: Part[],
  hidden: Set<Element>,
  { ancestors, closed }: { ancestors: Set<Element>; closed: Set<Element> },
  sources: Map<Element, Element>,
  effects: Effects,
) {
  const verdicts = new Map<Element, boolean>()
  /** What masks took here. */
  const left = new Set<Element>()
  let copies: Map<Element, Element>
  let astray: boolean
  let area: Box | undefined
  let laidOut: Layout[] = []
  let straight = { restore() {} }
  let undo = () => {}
  let tellPlaces: (inside?: Element) => void = () => {}

  function judge(el: Element) {
    const pseudo = el.getAttribute('data-snapdom-pseudo')!
    let owner = el.parentElement!
    while (!sources.has(owner)) owner = owner.parentElement!
    const source = sources.get(owner)!
    if (
      ancestors.has(source) ||
      invisible(el) ||
      cut(source) ||
      closed.has(source) ||
      forReader(source, pseudo)
    )
      return true
    const part = parts.find(({ el, masks }) => masks.length && copies.get(el)?.contains(owner))
    if (!part) return false

    // Everything is counted from the part, which may have another place and scale in the copy.
    const [from, to] = [part.el, copies.get(part.el)!].map((node) => node.getBoundingClientRect())
    // A side without a size has no scale of its own.
    const [across, down] = [from.width, from.height].map((side) => side >= 1)
    const kx = across ? to.width / from.width : down ? to.height / from.height : 1
    const ky = down ? to.height / from.height : kx
    const same = (copy?: Element) => {
      if (!copy) return false
      const [a, b] = [sources.get(copy)!, copy].map((node) => node.getBoundingClientRect())
      return [
        (a.x - from.x) * kx - (b.x - to.x),
        (a.y - from.y) * ky - (b.y - to.y),
        a.width * kx - b.width,
        a.height * ky - b.height,
      ].every((drift) => Math.abs(drift) <= 1)
    }
    const matches = () => {
      const { position } = getComputedStyle(source, pseudo)
      if (astray || position === 'fixed' || position === 'sticky') return false
      if (position === 'absolute') {
        const [[top, root]] = sources
        const copy = origin(owner, top)
        return !!copy && sources.get(copy) === origin(source, root) && same(copy) && laid(source, el, pseudo)
      }
      // In the flow, the place depends on everything around it.
      return (
        same(owner) &&
        inside(source).every((child) => !child.getClientRects().length || same(copies.get(child)))
      )
    }
    const masks = part.masks.map(({ x, y, w, h }) => ({
      x: to.x + x * kx,
      y: to.y + y * ky,
      w: w * kx,
      h: h * ky,
    }))
    const out = (holds(el) && !matches()) || hides(masks, el, true)
    if (out) left.add(el)
    return out
  }

  return {
    left,
    /** The room that the copy takes, once it is made. */
    reach: () => area!,
    /** How each element of the copy is laid out, by its mark. */
    layouts: () => laidOut,
    /** Put back what only Figma draws by itself. */
    restore() {
      straight.restore()
      effects.restore()
      undo()
      tellPlaces()
    },
    /** The exporter asks about each element, and about the root before it draws anything. */
    exclude(el: Element) {
      const [[top, root]] = sources
      if (el === top) {
        if (!area) {
          const scale = outsideScale(root)
          sizeCanvas(top, scale)
          copies = new Map([...sources].map(([copy, source]) => [source, copy]))
          astray =
            scale === null ||
            parts.some(({ el, masks }) => masks.length && el !== root && outsideScale(el) === null)
        }
        // The markers of lists are there only while the exporter draws.
        for (const generated of top.querySelectorAll<HTMLElement>('[data-snapdom-pseudo]')) {
          if (verdicts.has(generated)) continue
          verdicts.set(generated, judge(generated))
          if (verdicts.get(generated)) generated.style.setProperty('opacity', '0', 'important')
        }
      }
      // Both formats are made of the same copy. It is rebuilt only now, since the rebuilt parts no
      // longer stand where the page has them.
      if (el === top && !area) {
        effects.restore()
        const halved = (part: Element, copy: Element) => {
          if (sources.has(part)) sources.set(copy, sources.get(part)!)
          if (verdicts.has(part)) verdicts.set(copy, verdicts.get(part)!)
        }
        undo = redraw(top, halved)
        const { turns, restore } = straighten(top)
        const inclined = [...turns].flatMap(([el, { b, c }]) =>
          b || c ? [el, ...el.querySelectorAll('*')] : [],
        )
        const rebuilt = reshape(top, halved, new Set(inclined))
        restore()
        astray ||= rebuilt
        area = reach(top, sources, hidden, ancestors)
        effects.take()
        const now = straighten(top)
        straight = now
        tellPlaces = drawingPlaces(top, now.turns)
        // What is drawn as a whole is not laid out by Figma.
        for (const el of drawn(top)) {
          now.leave(el)
          tellPlaces(el)
        }
        const part = (copy: Element) => {
          const source = sources.get(copy)
          if (source) return ancestors.has(source) ? 'around' : undefined
          if (effects.panes.has(copy)) return 'nothing'
          if (copy.childElementCount || copy.textContent!.trim()) return
          return closed.has(sources.get(copy.parentElement!)!) ? 'nothing' : 'room'
        }
        laidOut = layouts(top, part, now.turns, effects.looks)
      }
      return verdicts.get(el) ?? hidden.has(sources.get(el)!)
    },
  }
}
