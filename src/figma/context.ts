import { above, holding } from '#src/figma/scope.ts'
import { box, isLoose, px } from '#src/figma/split.ts'

/** Whether floating parts from outside of it stay out of the element. */
function apart(el: Element) {
  const { display, position, float, overflowX, contain, columnCount } = getComputedStyle(el)
  const holder = el.parentElement && getComputedStyle(el.parentElement).display
  return (
    !/^(block|list-item)$/.test(display) ||
    /absolute|fixed/.test(position) ||
    float !== 'none' ||
    !/visible|clip/.test(overflowX) ||
    /layout|paint|content|strict/.test(contain) ||
    columnCount !== 'auto' ||
    /flex|grid/.test(holder ?? '')
  )
}

/** The floating parts before the element that can reach into it. */
function floatsBefore(root: Element) {
  const found: Element[] = []
  for (let el: Element | null = root; el && !apart(el); el = el.parentElement)
    for (let one = el.previousElementSibling; one; one = one.previousElementSibling)
      if (getComputedStyle(one).float !== 'none') found.unshift(one)
  return found
}

/** Text beside a picture of the page has shorter lines. Leave room for what is not copied along. */
function keepFloats(root: Element, copy: HTMLElement) {
  const style = getComputedStyle(root)
  const zoom = root.currentCSSZoom ?? 1
  const outer = root.getBoundingClientRect()
  const edge = (side: 'Left' | 'Right' | 'Top' | 'Bottom') =>
    (px(style[`border${side}Width`]) + px(style[`padding${side}`])) * zoom
  const [left, right] = [outer.left + edge('Left'), outer.right - edge('Right')]
  const [top, bottom] = [outer.top + edge('Top'), outer.bottom - edge('Bottom')]
  const ends = { left: top, right: top }
  const whole = { left: 0, right: 0 }
  const rooms = floatsBefore(root).flatMap((el) => {
    const { float, marginTop, marginRight, marginBottom, marginLeft } = getComputedStyle(el)
    const start = getComputedStyle(el.parentElement!).direction === 'rtl' ? 'right' : 'left'
    const side = float === 'inline-start' || float === start ? start : start === 'left' ? 'right' : 'left'
    const rect = el.getBoundingClientRect()
    const from = Math.max(ends[side], rect.top - px(marginTop) * zoom)
    const to = rect.bottom + px(marginBottom) * zoom
    const width =
      side === 'right'
        ? right - rect.left + px(marginLeft) * zoom
        : rect.right + px(marginRight) * zoom - left
    if (to <= from || from >= bottom || width <= 0 || width >= right - left) return []
    if (from <= top && to >= bottom) {
      whole[side] = Math.max(whole[side], width / zoom)
      return []
    }
    const [w, h, space] = [width, to - from, from - ends[side]].map((value) => `${value / zoom}px`)
    ends[side] = to
    return [box(`float:${side};clear:${side};visibility:hidden;width:${w};height:${h};margin-top:${space}`)]
  })
  copy.prepend(...rooms)
  if (!whole.left && !whole.right) return
  // Nothing goes around a part that is as high as the text. The text is only narrower.
  Object.assign(copy.style, {
    boxSizing: 'border-box',
    width: `${outer.width / zoom}px`,
    paddingLeft: `${px(style.paddingLeft) + whole.left}px`,
    paddingRight: `${px(style.paddingRight) + whole.right}px`,
  })
}

/** The number of each item in the list, whatever is copied of it. */
function numbers(list: HTMLOListElement) {
  const items = [...list.children].filter((el) => el instanceof HTMLLIElement)
  const step = list.reversed ? -1 : 1
  let last = (list.hasAttribute('start') || !list.reversed ? list.start : items.length) - step
  return new Map(items.map((el) => [el, (last = el.hasAttribute('value') ? el.value : last + step)]))
}

/** Whether a loose box is counted from something around `root`, such as the window. */
function outside(el: Element, root: Element) {
  const fixed = getComputedStyle(el).position === 'fixed'
  let up = above(el)
  while (up && up !== root && !holding(up, fixed)) up = above(up)
  return up === root && !holding(root, fixed)
}

/**
 * In the copy, everything loose is counted from the root. Give such boxes the size and the place that
 * they got from what is not copied along. The copy has to be laid out here.
 */
export function keepLoose(sources: Map<Element, Element>) {
  const [[top, root]] = sources
  const from = (el: Element, base: Element) => {
    const [a, b] = [el.getBoundingClientRect(), base.getBoundingClientRect()]
    const zoom = base.currentCSSZoom ?? 1
    return { x: (a.x - b.x) / zoom, y: (a.y - b.y) / zoom }
  }
  for (const [copy, source] of sources) {
    if (!(copy instanceof HTMLElement) || copy === top || !isLoose(source) || !outside(source, root)) continue
    if (!source.getClientRects().length) continue
    const { width, height } = getComputedStyle(source)
    const set = (styles: Record<string, string>) => {
      for (const [name, value] of Object.entries(styles)) copy.style.setProperty(name, value, 'important')
    }
    set({ position: 'absolute', width, height, inset: '0 auto auto 0' })
    const [page, now] = [from(source, root), from(copy, top)]
    set({ left: `${page.x - now.x}px`, top: `${page.y - now.y}px` })
  }
}

/** What the page around the selection decides about it. `sources` holds the root first. */
export function keepContext(sources: Map<Element, Element>) {
  const [[copy, root]] = sources
  if (copy instanceof HTMLElement && !apart(root)) keepFloats(root, copy)
  const lists = new Map<HTMLOListElement, ReturnType<typeof numbers>>()
  for (const [el, source] of sources) {
    const list = source.parentElement
    if (!(source instanceof HTMLLIElement && list instanceof HTMLOListElement)) continue
    if (!lists.has(list)) lists.set(list, numbers(list))
    el.setAttribute('value', `${lists.get(list)!.get(source)}`)
  }
}
