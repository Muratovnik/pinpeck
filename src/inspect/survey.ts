import { clip, type Box } from '#src/model/geometry.ts'
import { privateElement, publicText } from '#src/inspect/index.ts'

/** An element as it was at one moment. Later the page can have changed or removed it. */
export type Item = {
  el: object
  /** The index of the closest listed ancestor, or -1. */
  parent: number
  tag: string
  /** Its place among the neighbours with the same tag, from 1. */
  nth: number
  id: string
  classes: string[]
  /** The words of an element that has some of its own, with those of the parts inside. */
  text: string
  /** `aria-label` or `title`. */
  title: string
  states: Record<string, string>
  box: Box
  /** The number of the element in the note, if the user selected it. */
  ref?: number
  /** A mask on the picture of this moment touches it. */
  covered?: true
}
export type Survey = { items: Item[]; viewport: Box }

/** A longer page is compared from its start. */
const LIMIT = 6000
const LONGEST = 2000
const layer = 'pinpeck-layer'
// Their parts are drawing instructions, not elements a person would name.
const leaves = 'svg,canvas,video,iframe,object,embed,select'
const states = [
  'aria-selected',
  'aria-checked',
  'aria-expanded',
  'aria-current',
  'aria-pressed',
  'aria-disabled',
  'aria-invalid',
  'aria-busy',
  'aria-sort',
  'disabled',
  'open',
  'data-state',
]

const spaced = (text: string | null) => (text ?? '').trim().replace(/\s+/g, ' ')

function words(el: Element) {
  const own = Array.from(el.childNodes).some((node) => node.nodeType === 3 && node.nodeValue?.trim())
  return own ? spaced(publicText(el)).slice(0, LONGEST) : ''
}

/** What the masks on the picture of this moment touch keeps its place and loses its words. */
export function cover(page: Survey, masks: Box[]): Survey {
  if (!masks.length) return page
  const items = page.items.map((item) =>
    masks.some((mask) => clip(item.box, mask)) ? { ...item, covered: true as const } : item,
  )
  return { ...page, items }
}

/** Everything a person can see on the page now. `refs` are the numbers of the selected elements. */
export function survey(refs: Map<object, number>): Survey {
  const items: Item[] = []
  function visit(el: Element, parent: number, nth: number, secret: boolean) {
    if (items.length >= LIMIT || el.localName === layer) return
    const drawn = el.checkVisibility({ opacityProperty: true })
    // Such an element has no box of its own, but its children do.
    if (!drawn && getComputedStyle(el).display !== 'contents') return
    const closed = secret || el.matches(privateElement)
    const { x, y, width: w, height: h } = el.getBoundingClientRect()
    let index = parent
    if (drawn && w && h && el.checkVisibility({ visibilityProperty: true })) {
      const known = states.flatMap((name) => {
        const value = el.getAttribute(name)
        return value === null ? [] : [[name, value.slice(0, 40)] as const]
      })
      index = items.length
      items.push({
        el,
        parent,
        tag: el.localName,
        nth,
        id: el.id,
        classes: [...el.classList],
        text: closed ? '' : words(el),
        title: closed ? '' : spaced(el.getAttribute('aria-label') || el.getAttribute('title')),
        states: Object.fromEntries(known),
        box: { x, y, w, h },
        ref: refs.get(el),
      })
    }
    if (el.matches(leaves)) return
    const counts = new Map<string, number>()
    for (const child of el.children) {
      const count = (counts.get(child.localName) ?? 0) + 1
      counts.set(child.localName, count)
      visit(child, index, count, closed)
    }
  }
  visit(document.body, -1, 1, false)
  return { items, viewport: { x: 0, y: 0, w: innerWidth, h: innerHeight } }
}
