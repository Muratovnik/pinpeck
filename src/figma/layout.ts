import { holding } from '#src/figma/scope.ts'
import { optical } from '#src/figma/optical.ts'
import { pen } from '#src/figma/pen.ts'
import { clear, splitInk } from '#src/figma/shadows.ts'
import { inLine, measured, placed, thin } from '#src/figma/split.ts'
import { collapsed } from '#src/figma/table.ts'

/**
 * `firstLineOffset` is how far from the left edge of the other lines the first one starts, and
 * `unseen` how many spaces before the text the page does not show.
 */
type Text = {
  text: string
  unseen: number
  lineCount: number
  firstLineOffset?: number
  words?: { from: number; to: number; rect: DOMRect }[]
}
export type Styles = Record<string, string>
export type Layout = {
  styles: Styles
  marker?: Styles
  texts: Text[]
  /** How far the lines reach over the edges of a box that is cut to the height of its capitals. */
  trim?: { top: number; bottom: number }
  part?: Part
  /** What turns the box, counted from its corner. */
  turn?: DOMMatrix
  /** How much larger the page shows the element than its styles tell. */
  zoom?: number
  /** To which side the letters lie when the lines go down or up the page. */
  sideways?: 'right' | 'left'
  placeholder?: Styles
  attributes?: Styles
  /** The text of a button that has no other content. */
  label?: { text: string; width: number; height: number }
  /** The exporter hands over a picture of the element, with all of its looks in it. */
  drawn?: boolean
  /** The box around the element that takes no room. */
  outline?: { width: number; offset: number; style: string; color: string }
}
/**
 * `around` holds selected elements and is not selected. `room` only keeps a place, and `nothing`
 * not even that.
 */
export type Part = 'around' | 'room' | 'nothing' | undefined

/** The attribute that says in the finished copy which layout belongs to a layer. */
export const mark = 'data-pinpeck-layer'

/**
 * Figma lays the pasted layers out again by these properties. Its own capture sends each one that
 * differs from the value here, and the exporter knows nothing of them. It skips paddings that only
 * the copy has.
 */
const usual = {
  accentColor: 'auto',
  alignContent: 'normal',
  alignSelf: 'auto',
  appearance: 'none',
  aspectRatio: 'auto',
  backdropFilter: 'none',
  borderSpacing: '0px',
  clear: 'none',
  colorScheme: 'normal',
  direction: 'ltr',
  flexBasis: 'auto',
  flexGrow: '0',
  flexWrap: 'nowrap',
  float: 'none',
  fontFeatureSettings: 'normal',
  fontKerning: 'auto',
  fontStretch: '100%',
  fontVariationSettings: 'normal',
  gridAutoColumns: 'auto',
  gridAutoFlow: 'row',
  gridAutoRows: 'auto',
  gridColumnEnd: 'auto',
  gridColumnStart: 'auto',
  gridRowEnd: 'auto',
  gridRowStart: 'auto',
  gridTemplateAreas: 'none',
  justifyItems: 'normal',
  justifySelf: 'auto',
  listStylePosition: 'outside',
  listStyleType: 'disc',
  maxHeight: 'none',
  order: '0',
  paddingBottom: '0px',
  paddingLeft: '0px',
  paddingRight: '0px',
  paddingTop: '0px',
  textIndent: '0px',
  textOverflow: 'clip',
  textWrapStyle: 'auto',
  whiteSpace: 'normal',
  writingMode: 'horizontal-tb',
  zIndex: 'auto',
} as const
const lettering = ['color', 'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'lineHeight'] as const

const px = (value: string) => parseFloat(value) || 0
const sides = ['Top', 'Right', 'Bottom', 'Left'] as const
const underline = [
  'textDecorationLine',
  'textDecorationStyle',
  'textDecorationColor',
  'textDecorationThickness',
] as const
const pick = (style: CSSStyleDeclaration, names: readonly (typeof underline | typeof lettering)[number][]) =>
  Object.fromEntries(names.map((name) => [name, style[name]]))

function textLines(node: Node, across: boolean, separateWords: boolean): Text[] {
  if (node.nodeType !== Node.TEXT_NODE) return []
  const range = document.createRange()
  range.selectNodeContents(node)
  const rects = [...range.getClientRects()].filter(({ width, height }) => width && height)
  if (!rects.length) return []
  const { x, y } = range.getBoundingClientRect()
  // A line can hold several pieces, for example of two directions.
  const middles = rects
    .map(({ top, bottom, left, right }) => (across ? top + bottom : left + right) / 2)
    .toSorted((a, b) => a - b)
  const lineCount = middles.filter((middle, i) => !i || middle - middles[i - 1] >= 1).length
  const first = Math.min(...rects.filter(({ top }) => Math.abs(top - y) < 1).map(({ left }) => left))
  // The end of the line before took such a space, and Figma would start the line with it.
  const text = node.nodeValue!
  const spaces = text.length - text.trimStart().length
  range.setEnd(node, spaces)
  const unseen = [...range.getClientRects()].some(({ width }) => width) ? 0 : spaces
  const known: Text = { text, unseen, lineCount }
  if (separateWords && across) {
    known.words = []
    for (const { index: from, 0: word } of text.matchAll(/\S+/g)) {
      const to = from + word.length
      range.setStart(node, from)
      range.setEnd(node, to)
      const rect = range.getBoundingClientRect()
      if (!rect.width || [...range.getClientRects()].some((piece) => Math.abs(piece.y - rect.y) >= 1)) {
        delete known.words
        break
      }
      known.words.push({ from, to, rect: new DOMRect(rect.x - x, rect.y - y, rect.width, rect.height) })
    }
  }
  return [across && lineCount > 1 && first > x ? { ...known, firstLineOffset: first - x } : known]
}

/** The line under the text of an element goes on through those inside of it. A layer draws only its own. */
function decoration(el: Element): Styles {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.textDecorationLine !== 'none') return pick(style, underline)
    if (/^inline-|contents/.test(style.display) || style.float !== 'none') break
    if (/absolute|fixed/.test(style.position)) break
  }
  return {}
}

/** Figma puts an empty frame beside the fragment for a sticky element. Tell only how far it is moved. */
function unstuck(el: HTMLElement): Styles {
  const written = el.style.cssText
  const now = el.getBoundingClientRect()
  el.style.setProperty('position', 'relative', 'important')
  el.style.setProperty('inset', 'auto', 'important')
  const { x, y } = el.getBoundingClientRect()
  el.style.cssText = written
  const [left, top] = [now.x - x, now.y - y].map((by) => `${by}px`)
  return { position: 'relative', left, top, right: 'auto', bottom: 'auto' }
}

/** The paddings with which the content has as much room as beside the scrollbars of `el`. */
export function besideScrollbars(el: HTMLElement): Styles {
  if (!el.clientWidth || !el.clientHeight) return {}
  const style = getComputedStyle(el)
  const across = el.offsetWidth - el.clientWidth - px(style.borderLeftWidth) - px(style.borderRightWidth)
  const down = el.offsetHeight - el.clientHeight - px(style.borderTopWidth) - px(style.borderBottomWidth)
  const side = style.direction === 'rtl' ? 'paddingLeft' : 'paddingRight'
  return {
    ...(across >= 1 && { [side]: `${px(style[side]) + across}px` }),
    ...(down >= 1 && { paddingBottom: `${px(style.paddingBottom) + down}px` }),
  }
}

/** A layer cuts what is inside on all of its sides, and the page can leave two of them open. */
function open(el: Element, { overflowX, overflowY }: CSSStyleDeclaration): Styles {
  const across = el.scrollWidth > el.clientWidth
  const down = el.scrollHeight > el.clientHeight
  const only =
    (overflowX === 'visible' && overflowY !== 'visible' && across && !down) ||
    (overflowY === 'visible' && overflowX !== 'visible' && down && !across)
  return only || fits(el) ? { overflow: 'visible', overflowX: 'visible', overflowY: 'visible' } : {}
}

/** Text in a box that cuts nothing of it. In another font it can be longer, and would lose its end. */
function fits(el: Element) {
  const { overflowX, overflowY, borderTopLeftRadius } = getComputedStyle(el)
  if (!(el instanceof HTMLElement) || (overflowX === 'visible' && overflowY === 'visible')) return false
  const parts = [...el.querySelectorAll('*')]
  if (!el.textContent!.trim() || el.matches('textarea,select')) return false
  if (parts.length && (px(borderTopLeftRadius) || parts.some((part) => !inLine(part)))) return false
  const range = document.createRange()
  range.selectNodeContents(el)
  const [inner, outer] = [range, el].map((one) => one.getBoundingClientRect())
  const { left, top, right, bottom } = outer
  return (
    inner.left >= left - 1 && inner.top >= top - 1 && inner.right <= right + 1 && inner.bottom <= bottom + 1
  )
}

/** Figma does not stretch an absolute box between two of its sides. */
function stretch(el: HTMLElement, style: CSSStyleDeclaration): Styles {
  if (!/absolute|fixed/.test(style.position)) return {}
  if (placed.has(el)) {
    const { position, boxSizing, width, height, left, top, marginLeft, marginTop } = style
    const place = { left, top, marginLeft, marginTop, right: 'auto', bottom: 'auto' }
    return { position, boxSizing, width, height, ...place, marginRight: '0px', marginBottom: '0px' }
  }
  const rules = el.computedStyleMap()
  const free = (...names: string[]) => names.some((name) => rules.get(name)?.toString() === 'auto')
  const [wide, high] = [free('width') && !free('left', 'right'), free('height') && !free('top', 'bottom')]
  if (!wide && !high) return {}
  const { width, height } = el.getBoundingClientRect()
  return {
    boxSizing: 'border-box',
    ...(wide && { width: `${width}px` }),
    ...(high && { height: `${height}px` }),
  }
}

/** Figma knows only the names of the sides, and puts what has another one to the left. */
function align({ textAlign, direction }: CSSStyleDeclaration) {
  const [start, end] = direction === 'rtl' ? ['right', 'left'] : ['left', 'right']
  return textAlign
    .replace('-webkit-', '')
    .replace(/start|match-parent/, start)
    .replace('end', end)
}

/** The browser draws the border of a plain button or field thinner than its styles tell. */
const plain = { width: '1px', color: 'rgb(118, 118, 118)', radius: '3px' }
function borders(el: Element, style: CSSStyleDeclaration): Styles {
  const styles: Styles = {}
  const raised = el.matches('button,input') && /outset|inset/.test(style.borderTopStyle)
  for (const side of sides) {
    const width = style[`border${side}Width`]
    if (/none|hidden/.test(style[`border${side}Style`])) continue
    // The exporter leaves out white in a dark scheme as well, and Figma takes black for it.
    styles[`border${side}Color`] = style[`border${side}Color`]
    // The exporter leaves out the width of 3px, with which every border starts.
    styles[`border${side}Width`] = raised ? plain.width : width
    if (!raised) continue
    styles[`border${side}Style`] = 'solid'
    styles[`border${side}Color`] = plain.color
    styles[`padding${side}`] = `${px(style[`padding${side}`]) + px(width) - px(plain.width)}px`
  }
  if (raised)
    for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'])
      styles[`border${corner}Radius`] = plain.radius
  return styles
}

const upright = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef]/
/** Letters that lie on their side. Those of the East stand upright in such lines. */
function sideways({ writingMode, textOrientation }: CSSStyleDeclaration, texts: Text[]) {
  if (writingMode === 'horizontal-tb' || !texts.length) return
  if (textOrientation === 'upright' || texts.some(({ text }) => upright.test(text))) return
  // The next line would come on the other side.
  if (writingMode === 'vertical-lr' && texts.some(({ lineCount }) => lineCount > 1)) return
  return writingMode === 'sideways-lr' ? 'left' : 'right'
}

function label(el: Element, style: CSSStyleDeclaration) {
  if (!(el instanceof HTMLInputElement) || !/^(button|submit|reset)$/.test(el.type)) return
  const letters = pen(style)
  if (!el.value || !letters) return
  const { width, fontBoundingBoxAscent, fontBoundingBoxDescent } = letters.measureText(el.value)
  return { text: el.value, width, height: fontBoundingBoxAscent + fontBoundingBoxDescent }
}

function outline({ outlineStyle, outlineWidth, outlineOffset, outlineColor }: CSSStyleDeclaration) {
  if (outlineStyle === 'none' || !px(outlineWidth) || clear(outlineColor)) return
  // The browser draws its own mark of the focus with two pixels.
  const auto = outlineStyle === 'auto'
  const width = auto ? 2 : px(outlineWidth)
  return { width, offset: px(outlineOffset), style: auto ? 'solid' : outlineStyle, color: outlineColor }
}

/** What a list counts from, and how many cells one takes. */
const told: Record<string, string[]> = {
  ol: ['start', 'reversed'],
  li: ['value'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
}

function trimmed(el: HTMLElement, style: CSSStyleDeclaration) {
  const trim = style.getPropertyValue('text-box-trim')
  if (!/start|end|both/.test(trim) || !/^(block|inline-block|flow-root)$/.test(style.display)) return
  const written = el.style.cssText
  const lines = document.createRange()
  lines.selectNodeContents(el)
  const measure = (value: string) => {
    el.style.setProperty('text-box-trim', value, 'important')
    const { top, height } = el.getBoundingClientRect()
    return { above: lines.getBoundingClientRect().top - top, height }
  }
  for (const [name, value] of [
    ['height', 'auto'],
    ['min-height', '0'],
    ['align-self', 'start'],
  ])
    el.style.setProperty(name, value, 'important')
  const [cut, whole] = [measure(trim), measure('none')]
  el.style.cssText = written
  const top = whole.above - cut.above
  return { top, bottom: whole.height - cut.height - top }
}

/** Read how everything in the copy is laid out, and mark each element with its place in the list. */
export function layouts(
  root: Element,
  part: (el: Element) => Part,
  turns: Map<Element, DOMMatrix>,
  looks: Map<Element, Styles>,
): Layout[] {
  const lined = collapsed(root)
  const spacing = optical(root)
  return [root, ...root.querySelectorAll('*')].map((el, i) => {
    const style = getComputedStyle(el)
    const across = style.writingMode === 'horizontal-tb'
    if (across && (style.textShadow !== 'none' || px(style.webkitTextStrokeWidth))) splitInk(el)
    const texts = [...el.childNodes].flatMap((node) => textLines(node, across, measured.has(el)))
    const stretched = el instanceof HTMLElement ? stretch(el, style) : {}
    const styles: Styles = {
      ...stretched,
      ...open(el, style),
      textAlign: align(style),
      color: style.color,
      ...looks.get(el),
    }
    for (const [name, value] of Object.entries(usual)) {
      const own = style[name as keyof typeof usual]
      if (own && own !== value) styles[name] = own
    }
    Object.assign(styles, borders(el, style))
    if (texts.length) {
      Object.assign(styles, decoration(el))
      if (style.textShadow !== 'none') styles.textShadow = style.textShadow
      if (px(style.webkitTextStrokeWidth)) {
        styles.webkitTextStrokeWidth = style.webkitTextStrokeWidth
        styles.webkitTextStrokeColor = style.webkitTextStrokeColor
      }
    }
    if (style.clipPath.startsWith('inset(') && el.textContent?.trim()) styles.clipPath = style.clipPath
    if (thin.has(el)) styles.lineHeight = thin.get(el)!
    if (spacing.has(el)) styles.letterSpacing = spacing.get(el)!
    // Figma shares out the room of automatic margins, but not beside a layer that is turned or scaled.
    if (turns.has(el)) for (const side of sides) styles[`margin${side}`] = style[`margin${side}`]
    // Absolute parts are counted from it because of a transform or a filter, which the layer does not have.
    if (style.position === 'static' && holding(el)) styles.position = 'relative'
    const layout: Layout = {
      styles,
      texts,
      part: part(el),
      turn: turns.get(el),
      sideways: sideways(style, texts),
      label: label(el, style),
      outline: outline(style),
      drawn: el.matches('img') ? style.clipPath !== 'none' : !el.matches('svg,canvas,video,picture'),
    }
    // Figma does not know that such an element keeps what is in it over what is behind it.
    if (style.isolation === 'isolate' && style.zIndex === 'auto') {
      styles.zIndex = '0'
      if (style.position === 'static') styles.position = 'relative'
    }
    if (style.zoom && +style.zoom !== 1) layout.zoom = +style.zoom
    const numbers = (told[el.localName] ?? []).filter((name) => el.hasAttribute(name))
    layout.attributes = Object.fromEntries(numbers.map((name) => [name, el.getAttribute(name)!]))
    // A field without a type is one for text, and Figma shows no words in it without being told so.
    if (el instanceof HTMLInputElement) layout.attributes.type = el.type
    if (el.matches('[placeholder]'))
      layout.placeholder = pick(getComputedStyle(el, '::placeholder'), lettering)
    // Figma knows no other word for a picture that is shown as a whole.
    if (style.objectFit === 'scale-down') styles.objectFit = 'contain'
    // Without room between the cells, and without an arrow beside a list.
    if (style.borderCollapse === 'collapse') delete styles.borderSpacing
    if (el instanceof HTMLSelectElement && (el.multiple || el.size > 1)) delete styles.appearance
    if (el instanceof HTMLElement) {
      Object.assign(styles, besideScrollbars(el), lined.get(el))
      layout.trim = trimmed(el, style)
      if (style.position === 'sticky') Object.assign(styles, unstuck(el))
    }
    if (style.display === 'list-item') layout.marker = pick(getComputedStyle(el, '::marker'), lettering)
    el.setAttribute(mark, `${i}`)
    // The exporter turns some elements into pictures and hands over only a few attributes of theirs.
    el.getAttribute = (name) => Element.prototype.getAttribute.call(el, name === 'role' ? mark : name)
    return layout
  })
}
