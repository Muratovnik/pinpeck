export const px = (value: string) => parseFloat(value) || 0

export function box(styles: string) {
  const el = document.createElement('div')
  el.style.cssText = 'all:unset;display:block;box-sizing:border-box;' + styles
  return el
}

/** Everything that got another place in the copy than its styles on the page tell. */
export const placed = new WeakSet<Element>()

/** The line height that Figma has to know of an element, where the copy has another. */
export const thin = new WeakMap<Element, string>()

/** Elements whose words must be measured before Figma regroups them. */
export const measured = new WeakSet<Element>()

/** Move an absolute box to a place on the page. Its parent need not be what it is counted from. */
export function put(el: HTMLElement, x: number, y: number) {
  for (const side of ['margin-left', 'margin-top']) el.style.setProperty(side, '0px', 'important')
  const at = el.getBoundingClientRect()
  el.style.setProperty('margin-left', `${x - at.x}px`, 'important')
  el.style.setProperty('margin-top', `${y - at.y}px`, 'important')
  placed.add(el)
}

/** Whether a pixel here is one of the page, and lines go to the right, or `either` way. */
export function upright(el: Element, root: Element, either = false) {
  const { direction, writingMode } = getComputedStyle(el)
  if ((direction !== 'ltr' && !either) || writingMode !== 'horizontal-tb') return false
  for (let node: Element = el; ; node = node.parentElement!) {
    const { transform, rotate, scale, zoom } = getComputedStyle(node)
    const { a, b, c, d, is2D } = new DOMMatrix(transform === 'none' ? '' : transform)
    if (!is2D || a !== 1 || b || c || d !== 1 || rotate !== 'none' || scale !== 'none' || +zoom !== 1)
      return false
    if (node === root) return true
  }
}

export const isLoose = (el: Element) => /absolute|fixed/.test(getComputedStyle(el).position)
export const floats = (el: Element) => getComputedStyle(el).float !== 'none' || isLoose(el)
export const inLine = (node: Node) =>
  node instanceof Text
    ? !!node.data.trim()
    : node instanceof Element && /^(inline|ruby)/.test(getComputedStyle(node).display) && !floats(node)
export const isBlock = (node: Node): node is Element =>
  node instanceof Element && !/^(inline|ruby|none)/.test(getComputedStyle(node).display) && !floats(node)

/** No line or column ends inside of such an element. */
export const isWhole = (el: Element) =>
  el.localName === 'svg' || getComputedStyle(el).display.startsWith('inline-')

/** What the lines of the block consist of, one after another. */
export function content(block: Element, leave: (el: Element) => boolean) {
  return document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) =>
    (node instanceof Element && leave(node)) || (node.parentElement !== block && isWhole(node.parentElement!))
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  )
}

/** What is told about an element and its copy after the place where the text goes on. */
export type Halved = (part: Element, copy: Element) => void
/** Everything in the block from this place on. Elements around the place are there on both sides of it. */
export function cut(block: Element, node: Node, offset: number, halved: Halved) {
  let rest = node instanceof Text && offset ? node.splitText(offset) : node
  while (rest.parentNode !== block) {
    const parent = rest.parentNode as Element
    if (rest === parent.firstChild) {
      rest = parent
      continue
    }
    const copy = parent.cloneNode() as Element
    halved(parent, copy)
    const siblings = [...parent.childNodes]
    copy.append(...siblings.slice(siblings.indexOf(rest as ChildNode)))
    parent.after(copy)
    rest = copy
  }
  const nodes = [...block.childNodes]
  return nodes.slice(nodes.indexOf(rest as ChildNode))
}

/**
 * Remember where the parts are that the lines go around or that lie over them. When the lines move
 * to boxes of their own, such parts are counted from something else.
 */
export function hold(block: Element, held: (el: Element) => boolean) {
  const parts = [...block.querySelectorAll<HTMLElement>('*')].filter(
    (el) => el instanceof HTMLElement && held(el),
  )
  const places = parts.map((el) => {
    const { width, height } = getComputedStyle(el)
    return { el, width, height, at: el.getBoundingClientRect() }
  })
  return () => {
    for (const { el, width, height, at } of places) {
      const place = { position: 'absolute', left: '0', top: '0', right: 'auto', bottom: 'auto' }
      for (const [name, value] of Object.entries({ ...place, float: 'none', width, height }))
        el.style.setProperty(name, value, 'important')
      put(el, at.x, at.y)
    }
  }
}
