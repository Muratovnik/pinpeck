import type { Styles } from '#src/figma/layout.ts'
import { floats, px } from '#src/figma/split.ts'
import { board } from '#src/figma/pen.ts'
import { clear } from '#src/figma/shadows.ts'

/** Preserve the visible first line before the copy splits the paragraph around floats. */
function firstLine(el: HTMLElement, source: Element) {
  const first = getComputedStyle(source, '::first-line')
  const range = document.createRange()
  const pieces: [Text, number][] = []
  let middle: number | undefined
  const visit = (parent: Element): boolean => {
    for (const node of parent.childNodes) {
      if (node instanceof Element) {
        if (floats(node) || (!node.hasChildNodes() && !node.getBoundingClientRect().width)) continue
        if (node.localName === 'br' || getComputedStyle(node).display !== 'inline' || !visit(node))
          return false
      }
      if (!(node instanceof Text) || !node.data.trim()) continue
      range.selectNodeContents(node)
      const [head] = [...range.getClientRects()].filter((r) => r.width)
      if (!head) continue
      middle ??= head.top + head.height / 2
      if (head.top > middle) return false
      let low = 0,
        high = node.length
      while (low < high) {
        const at = Math.ceil((low + high) / 2)
        range.setEnd(node, at)
        if ([...range.getClientRects()].some((r) => r.width && r.top > middle!)) high = at - 1
        else low = at
      }
      if (low) pieces.push([node, low])
      if (low < node.length) return false
    }
    return true
  }
  visit(el)
  for (const [text, end] of pieces) {
    if (end < text.length) text.splitText(end)
    const cap = document.createElement('span')
    cap.style.cssText = 'all:unset;font-variant-caps:normal'
    cap.style.color = first.color
    for (const run of text.data.match(/\p{Ll}+|[^\p{Ll}]+/gu) ?? []) {
      if (run === run.toUpperCase()) cap.append(run)
      else {
        const small = document.createElement('span')
        small.style.cssText = 'all:unset;font-size:70%;text-transform:uppercase'
        small.textContent = run
        cap.append(small)
      }
    }
    text.replaceWith(cap)
  }
}

/** A space with its own letter spacing takes the same room in Figma as on the page. */
function spaceWords(el: HTMLElement, style: CSSStyleDeclaration) {
  const width = px(style.wordSpacing)
  if (!width) return
  const spacing = width + px(style.letterSpacing)
  const texts = [...el.childNodes].filter((node) => node instanceof Text)
  for (const text of texts) {
    if (!/[ \u00a0]/.test(text.data)) continue
    const parts = text.data.split(/([ \u00a0]+)/)
    text.replaceWith(
      ...parts.map((part, i) => {
        if (!(i % 2)) return part
        const space = document.createElement('span')
        space.style.cssText = 'all:unset;word-spacing:0;letter-spacing:' + spacing + 'px'
        space.textContent = part
        return space
      }),
    )
  }
}

/** Resolve solid colours against the nearest opaque fill. A picture has no single colour. */
function blended(el: Element, style: CSSStyleDeclaration) {
  const mode = style.mixBlendMode
  if (mode === 'normal') return
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const behind = getComputedStyle(parent)
    if (behind.backgroundImage !== 'none') break
    if (clear(behind.backgroundColor)) continue
    if (!behind.backgroundColor.startsWith('rgb(')) break
    const ctx = board()
    if (!ctx) break
    const mix = (color: string) => {
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = behind.backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      ctx.globalCompositeOperation = mode as GlobalCompositeOperation
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return 'rgb(' + [r, g, b].join(', ') + ')'
    }
    const styles: Styles = {}
    for (const key of ['color', 'backgroundColor', ...lookOf]) {
      const color = style[key as 'color']
      if (color.startsWith('rgb(')) styles[key] = mix(color)
    }
    return styles
  }
  return { mixBlendMode: mode }
}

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
  const filtered = (el: Element, page: CSSStyleDeclaration) => {
    if (!(el instanceof HTMLElement)) return
    const filter = el.style.filter || page.filter
    if (native(filter)) looks.set(el, { ...looks.get(el), filter })
  }
  const glazed = (el: Element, page: CSSStyleDeclaration) => {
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
  const lines = new Map<HTMLElement, Element>()
  const spaced: HTMLElement[] = []
  return {
    looks,
    panes,
    /** `masked` leaves nothing of what is behind: it can repeat what a mask covers. */
    find(masked: boolean) {
      for (const [el, source] of sources) {
        const page = getComputedStyle(source)
        filtered(el, page)
        glazed(el, page)
        const mixed = blended(source, page)
        if (mixed) looks.set(el, { ...looks.get(el), ...mixed })
        if (
          !(el instanceof HTMLElement) ||
          !el.firstChild ||
          el.matches('textarea,select,option,style,script')
        )
          continue
        if (px(page.wordSpacing)) spaced.push(el)
        if (
          /^(block|flow-root|list-item|inline-block)$/.test(page.display) &&
          page.fontVariantCaps !== 'small-caps' &&
          getComputedStyle(source, '::first-line').fontVariantCaps === 'small-caps'
        )
          lines.set(el, source)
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
      // Only now is the copy laid out, with masked generated text already judged.
      for (const [el, source] of lines) firstLine(el, source)
      lines.clear()
      for (const el of spaced.splice(0)) spaceWords(el, getComputedStyle(el))
    },
  }
}
export type Effects = ReturnType<typeof effects>
