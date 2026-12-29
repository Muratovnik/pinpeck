import { FigmaError } from '#src/figma/error.ts'
import { isBlock } from '#src/figma/split.ts'

const shadowHost = (el: Element) => (el.getRootNode() as ShadowRoot).host as Element | undefined

/** The next element up as the page draws it, through slots and shadow trees. */
export const above = (el: Element): Element | undefined =>
  el.assignedSlot ?? el.parentElement ?? shadowHost(el)

/** Whether the element is one of these or lies inside of one. */
export function within(elements: Set<Element>, el: Element) {
  for (let p: Element | undefined = el; p; p = p.parentElement ?? shadowHost(p))
    if (elements.has(p)) return true
  return false
}

/** Whether an absolute box inside of the element is counted from it, or a fixed one. */
export function holding(el: Element, fixed = false) {
  const style = getComputedStyle(el)
  const { transform, translate, rotate, scale, filter, perspective, backdropFilter } = style
  const effects = [transform, translate, rotate, scale, filter, perspective, backdropFilter]
  const moved = style.display !== 'inline' && effects.some((value) => value && value !== 'none')
  return moved || style.contentVisibility !== 'visible' || (!fixed && style.position !== 'static')
}

/** Nothing in the box shows. A folded block has no size, and text for a screen reader is cut to a point. */
function folded(el: Element) {
  // The window takes over what the body cuts.
  if (!(el instanceof HTMLElement) || el === document.body || el === document.documentElement) return false
  const { overflow, display } = getComputedStyle(el)
  if (overflow === 'visible' || display === 'inline' || display === 'contents') return false
  const { width, height } = el.getBoundingClientRect()
  return Math.min(width, height) < 1 || Math.max(width, height) <= 1
}

/** What a folded block does not cut, because it is counted from something above the block. */
function escaped(fold: Element) {
  if (holding(fold, true)) return []
  return [...fold.querySelectorAll('*')].filter((el) => {
    const { position } = getComputedStyle(el)
    if (!/absolute|fixed/.test(position)) return false
    let up = above(el)
    while (up && up !== fold && !holding(up, position === 'fixed')) up = above(up)
    return up === fold && !holding(fold, position === 'fixed') && !invisible(el)
  })
}

/** Nothing of the element shows on the page. A hidden container can still hold visible parts. */
export function invisible(el: Element): boolean {
  const { opacity, visibility } = getComputedStyle(el)
  const parts = () => [...(el.shadowRoot?.children ?? []), ...el.children]
  if (+opacity === 0 || (visibility !== 'visible' && parts().every(invisible))) return true
  return folded(el) && !escaped(el).length
}

/** Whether a folded block cuts the element itself. `held` leaves out what has visible parts. */
export function cut(el: Element, held = false) {
  for (let fold: Element | undefined = el; fold; fold = above(fold)) {
    if (!folded(fold)) continue
    const free = escaped(fold)
    if (within(new Set(free), el)) continue
    return !held || !free.some((part) => el.contains(part))
  }
  return false
}

const summary = (el: Element) => [...el.children].find((child) => child.localName === 'summary')
/**
 * The elements that show a box and nothing in it: closed details, and what is hidden until a search
 * finds it. The exporter opens them while it copies, so this has to be known before.
 */
function closures(root: Element) {
  const found = new Set<Element>()
  const walk = (el: Element) => {
    const { contentVisibility } = getComputedStyle(
      el,
      el instanceof HTMLDetailsElement && !el.open ? '::details-content' : null,
    )
    if (contentVisibility === 'hidden') found.add(el)
    else for (const child of [...(el.shadowRoot?.children ?? []), ...el.children]) walk(child)
  }
  walk(root)
  return found
}

export function scaleFactors(scale: string) {
  const [x, y = x] = scale === 'none' ? [1] : scale.split(' ').map(Number)
  return [x, y]
}

export const scaled = (scale: { x: number; y: number } | null) =>
  scale !== null && (scale.x !== 1 || scale.y !== 1)

/** The scale of the missing ancestors. A turn or reflection still makes masks uncertain. */
export function outsideScale(root: Element) {
  let x = 1
  let y = 1
  for (let node = above(root); node; node = above(node)) {
    const { transform, rotate, scale, display } = getComputedStyle(node)
    const { is2D, a, b, c, d } = new DOMMatrix(transform === 'none' ? '' : transform)
    if (!is2D || b || c || a <= 0 || d <= 0 || rotate !== 'none' || scale.includes('-')) return null
    if (display === 'contents' || display === 'inline') continue
    const [across, down] = scaleFactors(scale)
    x *= a * across
    y *= d * down
  }
  return x > 0 && y > 0 ? { x, y } : null
}

/** Narrow a page to the picked elements, keeping their common ancestors for position. */
export function scope(selected: Element[], hidden: Set<Element>) {
  const picked = new Set(
    selected.filter(
      (el) =>
        el.checkVisibility({ opacityProperty: true }) &&
        !invisible(el) &&
        ![...hidden].some((part) => part.contains(el)),
    ),
  )
  let root = [...picked][0]
  // A wrapper without a box of its own has no place to count the others from.
  const holds = (el: Element) =>
    getComputedStyle(el).display !== 'contents' && [...picked].every((part) => el.contains(part))
  while (root && !holds(root)) root = root.parentElement!
  if (!root) throw new FigmaError('figmaEmpty')

  // A wrapped inline needs its line box. A single line needs it too if the block scales it,
  // since a transform on the inline itself would have no effect.
  if (
    getComputedStyle(root).display === 'inline' &&
    !root.matches('img,svg,canvas,video,input,select,textarea') &&
    (root.getClientRects().length > 1 || scaled(outsideScale(root))) &&
    !root.shadowRoot &&
    ![...root.querySelectorAll('*')].some(isBlock)
  ) {
    while (root.parentElement && /^(inline|contents)$/.test(getComputedStyle(root).display))
      root = root.parentElement
  }

  const ancestors = new Set<Element>([root])
  for (const el of picked)
    for (let p: Element | undefined = el; p && p !== root;) ancestors.add((p = above(p))!)
  for (const el of picked) ancestors.delete(el)
  const closed = closures(root)
  const shut = (el: Element) => {
    const up = above(el)
    return !!up && closed.has(up) && el !== summary(up)
  }

  return {
    root,
    ancestors,
    closed,
    // Pictures under a mask are not even loaded, and a drawing is exported with all that is in it.
    // The rest stays for its room, without the text. A frame would arrive as one picture, with
    // whatever is typed or hidden inside it.
    excluded: (el: Element) =>
      (el.matches('img,video,canvas,picture,svg,svg *,math,math *') && within(hidden, el)) ||
      el.matches('pinpeck-layer,iframe,object,embed') ||
      !(ancestors.has(el) || within(picked, el)) ||
      invisible(el) ||
      shut(el) ||
      cut(el, true),
  }
}
