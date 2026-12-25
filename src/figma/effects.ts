import type { Styles } from '#src/figma/layout.ts'

/** The filters that Figma draws by itself. The exporter would hand over a picture of the element. */
const drawn = /(?:blur|drop-shadow)\((?:[^()]|\([^)]*\))*\)/g
const native = (filter: string) => filter !== 'none' && !filter.replace(drawn, '').trim()

/**
 * SnapDOM shows a blurred background with a copy of all that is behind it. The boxes for that come
 * first in the element, or last when they hold its border, and nothing on the page stands for them.
 */
const isPane = (el: Element, sources: Map<Element, Element>) =>
  el instanceof HTMLDivElement &&
  !sources.has(el) &&
  el.style.position === 'absolute' &&
  ['-2', '-1', '2147483647'].includes(el.style.zIndex)

const lookOf = ['Top', 'Right', 'Bottom', 'Left'].map((side) => `border${side}Color`)

/** What Figma does with the parts of the copy by itself, unlike the exporter and other programs. */
export function effects(sources: Map<Element, Element>) {
  const looks = new Map<Element, Styles>()
  const panes = new Set<Element>()
  const taken: [HTMLElement, string][] = []
  const filtered = (el: Element, source: Element) => {
    if (!(el instanceof HTMLElement)) return
    const filter = el.style.filter || getComputedStyle(source).filter
    if (native(filter)) looks.set(el, { ...looks.get(el), filter })
  }
  const glazed = (el: Element, source: Element) => {
    const page = getComputedStyle(source)
    if (page.backdropFilter === 'none') return
    const own = [...el.children].filter((child) => isPane(child, sources)) as HTMLElement[]
    const color = own.find(({ style }) => style.zIndex === '-1')
    if (!color) return
    for (const pane of own) panes.add(pane)
    const { backdropFilter, boxShadow } = page
    const styles: Styles = { backdropFilter, boxShadow, backgroundColor: color.style.backgroundColor }
    if (color.style.backgroundImage) styles.backgroundImage = color.style.backgroundImage
    for (const name of lookOf) styles[name] = page[name as 'borderTopColor']
    looks.set(el, { ...looks.get(el), ...styles })
  }
  return {
    looks,
    panes,
    /** `masked` leaves nothing of what is behind: it can repeat what a mask covers. */
    find(masked: boolean) {
      for (const [el, source] of sources) {
        filtered(el, source)
        glazed(el, source)
      }
      if (masked) for (const pane of panes) if ((pane as HTMLElement).style.zIndex === '-2') pane.remove()
    },
    /** Take the effects off while the layers are made. */
    take() {
      for (const [el, { filter }] of looks) {
        if (!filter || !(el instanceof HTMLElement)) continue
        taken.push([el, el.style.cssText])
        el.style.setProperty('filter', 'none', 'important')
        // What is inside was counted from the element because of its filter.
        if (getComputedStyle(sources.get(el)!).position === 'static')
          el.style.cssText += ';position:relative!important;inset:auto!important'
      }
    },
    restore() {
      for (const [el, css] of taken.splice(0).reverse()) el.style.cssText = css
    },
  }
}
export type Effects = ReturnType<typeof effects>
