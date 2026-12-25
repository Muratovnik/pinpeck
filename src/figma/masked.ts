import { above } from '#src/figma/scope.ts'
import { dropped, shadows } from '#src/figma/shadows.ts'
import { clip, type Box } from '#src/model/geometry.ts'

// Painted as one piece, whatever their markup contains.
const solid = 'svg,canvas,video,picture,select'

const box = ({ x, y, width: w, height: h }: DOMRect): Box => ({ x, y, w, h })
/** An inline element has a box on each of its lines. */
const boxes = (el: Element) => [...el.getClientRects()].map(box)
const covers = (mask: Box, area: Box) => {
  const over = clip(area, mask)
  return !!over && over.w >= area.w && over.h >= area.h
}
export const inside = (el: Element) => [...(el.shadowRoot?.children ?? []), ...el.children]
/** An exported element takes over the default text of its slots, which are not exported themselves. */
const texts = (el: Element): Node[] =>
  [...(el.shadowRoot?.childNodes ?? []), ...el.childNodes].flatMap((node) => {
    if (node instanceof HTMLSlotElement) return node.assignedNodes().length ? [] : texts(node)
    return node.nodeType === 3 && node.nodeValue?.trim() ? [node] : []
  })
type Shift = { x: number; y: number }
/** The shifts at which the shadows of filters repeat what an element shows, by element. */
type Shifts = Map<Element, Shift[]>
/** Nobody reads letters in the shadow of a box that is filled behind them. */
const filled = ({ backgroundColor, backgroundClip }: CSSStyleDeclaration) =>
  !/rgba|\//.test(backgroundColor) && !backgroundClip.includes('text')
function repeats(el: Element, known: Shifts): Shift[] {
  let result = known.get(el)
  if (!result) {
    const up = above(el)
    const style = getComputedStyle(el)
    const own = filled(style) ? [] : dropped(style.filter)
    // Each shadow repeats those before it too.
    const drawn = own.reduce(
      (all, { x, y }) =>
        add(all, [
          { x: 0, y: 0 },
          { x, y },
        ]),
      [{ x: 0, y: 0 }],
    )
    known.set(el, (result = up ? add(drawn, repeats(up, known)) : drawn))
  }
  return result
}
const add = (these: Shift[], those: Shift[]) =>
  these.flatMap((one) => those.map(({ x, y }) => ({ x: one.x + x, y: one.y + y }))).slice(0, 64)
const shifted = (areas: Box[], shifts: Shift[]) =>
  areas.flatMap((area) => shifts.map(({ x, y }) => ({ ...area, x: area.x + x, y: area.y + y })))

/** The lines of the element's own text, which can overflow it, and the shadows of their letters. */
export function lines(el: Element, known: Shifts = new Map()) {
  const nodes = texts(el)
  if (!nodes.length) return []
  const range = document.createRange()
  const drawn = add([{ x: 0, y: 0 }, ...shadows(getComputedStyle(el).textShadow)], repeats(el, known))
  return nodes.flatMap((node) => {
    range.selectNodeContents(node)
    return shifted([...range.getClientRects()].map(box), drawn)
  })
}

function showsPicture(el: Element) {
  const { backgroundImage, borderImageSource, maskImage } = getComputedStyle(el)
  return [backgroundImage, borderImageSource, maskImage].join().includes('url(')
}

/** Generated content that says something, unlike a plain box. */
export const holds = (el: Element) => !!lines(el).length || showsPicture(el) || !!el.childElementCount

/**
 * Whether the masks take the element with all its parts. A container stays when its own
 * text is clear of them, so that one hidden field does not take the whole form with it.
 * A plain box that CSS generates is decoration, unless it is under a mask as a whole.
 */
export function hides(masks: Box[], el: Element, generated = false, known: Shifts = new Map()) {
  const text = lines(el, known)
  // A `display: contents` element has no box, only the text.
  const own = [el, ...(generated ? el.children : [])].flatMap(boxes).filter(({ w, h }) => w && h)
  const under = (area: Box) => area.w && area.h && masks.some((mask) => clip(area, mask))
  if (![...shifted(own, repeats(el, known)), ...text].some(under)) return false
  const single = generated
    ? showsPicture(el) || !!el.childElementCount
    : !inside(el).length || el.matches(solid)
  return single || text.some(under) || own.every((part) => masks.some((mask) => covers(mask, part)))
}

const references = [
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
]
/** The parts of the page that an element of a drawing repeats or is painted with. */
function used(el: Element) {
  const style = getComputedStyle(el)
  const names = references.flatMap((name) =>
    [...style.getPropertyValue(name).matchAll(/url\("#([^"]+)"\)/g)].map(([, id]) => id),
  )
  const link = el.localName !== 'a' && (el.getAttribute('href') ?? el.getAttribute('xlink:href'))
  if (link && link.startsWith('#')) names.push(link.slice(1))
  const page = el.getRootNode() as Document | ShadowRoot
  return names.flatMap((id) => page.getElementById(id) ?? [])
}
/** Whether a drawing repeats a text that is hidden elsewhere, also through other parts. */
function repeatsHidden(drawing: Element, hidden: Element[]) {
  const all = new Set([drawing])
  for (const part of all)
    for (const el of [part, ...part.querySelectorAll('*')]) used(el).forEach((one) => all.add(one))
  all.delete(drawing)
  return [...all].some(
    (part) => part.textContent!.trim() && hidden.some((el) => el.contains(part) || part.contains(el)),
  )
}
const drawings = (el: Element): Element[] => (el.localName === 'svg' ? [el] : inside(el).flatMap(drawings))

/** An element to copy, and the masks over it, counted from the corner of its box. */
export type Part = { el: Element; masks: Box[] }

/** What the masks hide on the page: whole elements, and pictures of the containers that stay. */
export function masked(parts: Part[]) {
  const hidden = new Set<Element>()
  const pictures = new Set<Element>()
  const known: Shifts = new Map()
  for (const { el: root, masks } of parts) {
    const { x, y } = root.getBoundingClientRect()
    const here = masks.map((mask) => ({ ...mask, x: mask.x + x, y: mask.y + y }))
    const walk = (el: Element) => {
      if (hides(here, el, false, known)) return void hidden.add(el)
      const areas = shifted(boxes(el), repeats(el, known))
      if (showsPicture(el) && here.some((mask) => areas.some((area) => clip(area, mask)))) pictures.add(el)
      inside(el).forEach(walk)
    }
    if (here.length) walk(root)
  }
  // A drawing carries the texts of what it uses, also where it does not show them.
  const before = [...hidden]
  if (before.length)
    for (const drawing of parts.flatMap(({ el }) => drawings(el)))
      if (repeatsHidden(drawing, before)) hidden.add(drawing)
  return { hidden, pictures }
}
