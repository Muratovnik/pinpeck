import { lines } from '#src/figma/masked.ts'
import { settleLines } from '#src/figma/ragged.ts'
import { invisible } from '#src/figma/scope.ts'
import { clear, dropped, shadows } from '#src/figma/shadows.ts'
import {
  box,
  content,
  cut,
  floats,
  hold,
  inLine,
  isBlock,
  isLoose,
  isWhole,
  put,
  px,
  upright,
  type Halved,
} from '#src/figma/split.ts'
import { clip, union, type Box } from '#src/model/geometry.ts'

/** No layer shows a shadow without its text. Draw transparent letters where their shadow is. */
function drawShadow(el: HTMLElement) {
  const { webkitTextFillColor, textShadow } = getComputedStyle(el)
  const [shadow] = shadows(textShadow)
  // Sharp letters would tell what a page blurs on purpose.
  if (!shadow || shadow.blur > 1 || !clear(webkitTextFillColor)) return
  // These letters are filled with a background.
  for (let node: Element | null = el; node; node = node.parentElement)
    if (getComputedStyle(node).backgroundClip.includes('text')) return
  // The exporter gives the shadow of a block to all of its lines. Only the other elements keep it.
  for (const child of el.children)
    if (child instanceof HTMLElement) child.style.textShadow = getComputedStyle(child).textShadow
  el.style.setProperty('text-shadow', 'none', 'important')
  const { color, x, y } = shadow
  for (const text of el.childNodes) {
    if (!(text instanceof Text) || !text.data.trim()) continue
    const letters = document.createElement('span')
    letters.style.cssText = `all:unset;position:relative;left:${x}px;top:${y}px;color:${color};-webkit-text-fill-color:${color};text-shadow:none`
    text.replaceWith(letters)
    letters.append(text)
  }
}

/**
 * The top border of a fieldset runs through the middle of its legend, with a gap there. No layer
 * has such a border. Draw it with boxes: the background, and the border left of the legend, under
 * it and right of it.
 */
function drawFrame(el: Element, root: Element) {
  const legend = [...el.children].find((child) => child.localName === 'legend' && !floats(child))
  if (!(el instanceof HTMLFieldSetElement) || !legend || !upright(el, root)) return
  const style = getComputedStyle(el)
  const [outer, gap] = [el, legend].map((node) => node.getBoundingClientRect())
  const top = outer.top + Math.max(0, (gap.height - px(style.borderTopWidth)) / 2)
  const copy = (...names: string[]) =>
    names.map((name) => `${name}:${style.getPropertyValue(name)};`).join('')
  const [left, right] = ['left', 'right'].map((side) =>
    copy(`border-${side}`, `border-top-${side}-radius`, `border-bottom-${side}-radius`),
  )
  const [above, below] = [copy('border-top'), copy('border-bottom')]
  const pieces = [
    { from: outer.left, to: outer.right, styles: copy('background', 'box-shadow', 'border-radius') },
    { from: outer.left, to: gap.left, styles: above + left + below },
    { from: gap.left, to: gap.right, styles: below },
    { from: gap.right, to: outer.right, styles: above + right + below },
  ].map(({ from, to, styles }) => {
    const size = `width:${to - from}px;height:${outer.bottom - top}px;`
    return { from, piece: box('position:absolute;z-index:-1;' + size + styles) }
  })
  el.prepend(...pieces.map(({ piece }) => piece))
  for (const { piece, from } of pieces) put(piece, from, top)
  // Below the content of the fieldset, and above what is behind it.
  el.style.cssText +=
    ';isolation:isolate!important;background:none!important;border-color:transparent!important;box-shadow:none!important'
}

/** The blocks in columns that hold lines and no other blocks. Lines beside a block get one of their own. */
function paragraphs(el: Element, outermost = true): Element[] {
  const nodes = [...el.childNodes]
  const blocks = nodes.filter(isBlock)
  const deeper = blocks
    .filter((block) => /^(block|list-item|flow-root)$/.test(getComputedStyle(block).display))
    .flatMap((block) => paragraphs(block, false))
  if (!nodes.some(inLine)) return deeper
  if (!outermost && !blocks.length) return [el]
  let run: Element | undefined
  for (const node of nodes) {
    if (isBlock(node)) run = undefined
    else if (run) run.append(node)
    else if (inLine(node)) {
      run = box('')
      node.replaceWith(run)
      run.append(node)
      deeper.push(run)
    }
  }
  return deeper
}

/** Where the content goes on in the next column or line. `part` tells which one a box is in. */
function breaks(block: Element, part: (rect: DOMRect) => number) {
  const starts: [Node, number][] = []
  const range = document.createRange()
  const see = (rect: DOMRect | undefined, node: Node, offset: number) => {
    if (rect?.width && part(rect) > starts.length) starts.push([node, offset])
  }
  // An absolute part is not in the lines, and can be in any column.
  const nodes = content(block, isLoose)
  while (nodes.nextNode()) {
    const node = nodes.currentNode
    if (node instanceof Element && (!node.firstChild || isWhole(node))) see(node.getClientRects()[0], node, 0)
    if (!(node instanceof Text)) continue
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      see(range.getClientRects()[0], node, i)
    }
  }
  return starts
}

/**
 * The exporter joins the lines that columns have side by side. Give the text of each column a box.
 * `bottom` is where the columns end.
 */
function splitColumns(block: Element, bottom: number, halved: Halved) {
  const parts = [...block.getClientRects()]
  const column = ({ x, width }: DOMRect) =>
    parts.findIndex(({ left, right }) => x + width / 2 >= left && x + width / 2 <= right)
  const starts = parts.length > 1 ? breaks(block, column) : []
  if (!starts.length) return false
  const putBack = hold(block, (el) => getComputedStyle(el).position === 'absolute')
  const style = getComputedStyle(block)
  const { textAlign, boxSizing } = style
  const [left, right, top, below] = ['left', 'right', 'top', 'bottom'].map((side) =>
    ['padding-' + side, `border-${side}-width`].reduce(
      (sum, name) => sum + px(style.getPropertyValue(name)),
      0,
    ),
  )
  const boxes = parts.slice(0, starts.length + 1).map(({ width }, i) => {
    const column = box(`position:absolute;width:${width - left - right}px`)
    if (i) column.style.textIndent = '0'
    if (i < starts.length && textAlign === 'justify') column.style.textAlignLast = 'justify'
    return column
  })
  for (const [i, [node, offset]] of [...starts.entries()].reverse())
    boxes[i + 1].append(...cut(block, node, offset, halved))
  boxes[0].append(...block.childNodes)
  // Without its lines the block takes the same part of each column.
  const height = parts.reduce(
    (sum, part, i) => sum + (i < parts.length - 1 ? bottom - part.top : part.height),
    boxSizing === 'border-box' ? 0 : -top - below,
  )
  ;(block as HTMLElement).style.setProperty('height', `${height}px`, 'important')
  block.append(...boxes)
  for (const [i, column] of boxes.entries()) put(column, parts[i].x + left, parts[i].y + (i ? 0 : top))
  putBack()
  return true
}

/** Draw the lines between the columns that hold something. */
function drawRules(el: HTMLElement) {
  const style = getComputedStyle(el)
  const thick = px(style.columnRuleWidth)
  if (style.columnRuleStyle === 'none' || !thick) return
  const outer = el.getBoundingClientRect()
  const [left, top] = [
    px(style.borderLeftWidth) + px(style.paddingLeft),
    px(style.borderTopWidth) + px(style.paddingTop),
  ]
  const width = outer.width - left - px(style.paddingRight) - px(style.borderRightWidth)
  const height = outer.height - top - px(style.paddingBottom) - px(style.borderBottomWidth)
  const gap = style.columnGap === 'normal' ? px(style.fontSize) : px(style.columnGap)
  const fit = Math.floor((width + gap) / (px(style.columnWidth) + gap))
  const most = style.columnCount === 'auto' ? Infinity : +style.columnCount
  const count = Math.max(1, style.columnWidth === 'auto' ? most : Math.min(most, fit))
  const each = (width + gap) / count
  const range = document.createRange()
  range.selectNodeContents(el)
  const end = Math.max(...[...range.getClientRects()].map((rect) => rect.x)) - outer.x - left
  const rules = Array.from({ length: Math.min(count, Math.floor((end + 1) / each) + 1) - 1 }, (_, i) => {
    const rule = box(
      `position:absolute;height:${height}px;border-left:${thick}px ${style.columnRuleStyle} ${style.columnRuleColor}`,
    )
    return { rule, x: outer.x + left + each * (i + 1) - gap / 2 - thick / 2 }
  })
  return () => {
    el.append(...rules.map(({ rule }) => rule))
    for (const { rule, x } of rules) put(rule, x, outer.y + top)
  }
}

/** The blocks of the next column would come under those of the one before. Keep each at its place. */
function standAlone(columns: HTMLElement) {
  const blocks = [...columns.children].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && isBlock(el),
  )
  if (blocks.length < 2) return
  const places = blocks.map((el) => {
    const [{ x, y, width }] = el.getClientRects()
    const boxes = [...el.children].filter((part): part is HTMLElement => isLoose(part))
    return { el, x, y, width, boxes: boxes.map((part) => ({ part, at: part.getBoundingClientRect() })) }
  })
  for (const { el, width } of places) {
    const { height, boxSizing } = getComputedStyle(el)
    const styles = { position: 'absolute', height, 'box-sizing': boxSizing }
    for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important')
    el.style.setProperty('width', `${width}px`, 'important')
  }
  for (const { el, x, y, boxes } of places) {
    put(el, x, y)
    for (const { part, at } of boxes) put(part, at.x, at.y)
  }
}

/**
 * The box around the selection and everything that shows outside of it, from the root's corner. What
 * is `hidden` or among the `ancestors` that are not selected needs no room.
 */
export function reach(
  root: Element,
  sources: Map<Element, Element>,
  hidden: Set<Element>,
  ancestors: Set<Element>,
) {
  const { x, y, width: w, height: h } = root.getBoundingClientRect()
  const nothing: Box = { x, y, w: 0, h: 0 }
  const areas: Box[] = ancestors.has(sources.get(root)!) ? [] : [{ x, y, w, h }]
  const place = sources.get(root)!.getBoundingClientRect()
  const { scrollWidth, scrollHeight } = document.documentElement
  // Nobody sees what lies beyond the edges of the page.
  const page = { x: x - place.x - scrollX, y: y - place.y - scrollY, w: scrollWidth, h: scrollHeight }
  // An absolute element is clipped only from where it is counted.
  const known = new Map()
  const walk = (el: Element, flow: Box, loose: Box) => {
    const source = sources.get(el)
    if (invisible(el) || (source && hidden.has(source))) return
    const style = getComputedStyle(el)
    const area = /absolute|fixed/.test(style.position) ? loose : flow
    const rect = el.getBoundingClientRect()
    if (!source || !ancestors.has(source)) {
      const outline = style.outlineStyle === 'none' ? 0 : px(style.outlineWidth) + px(style.outlineOffset)
      const around = [
        { x: 0, y: 0, blur: 0, spread: outline },
        ...shadows(style.boxShadow),
        ...dropped(style.filter),
      ]
      const drawn = around.map(({ x, y, blur, spread }) => {
        const more = blur + spread
        return {
          x: rect.x + x - more,
          y: rect.y + y - more,
          w: rect.width + 2 * more,
          h: rect.height + 2 * more,
        }
      })
      areas.push(...[...drawn, ...lines(el, known)].flatMap((one) => clip(one, area) ?? []))
    }
    const inner =
      style.overflow === 'visible'
        ? area
        : (clip({ x: rect.x, y: rect.y, w: rect.width, h: rect.height }, area) ?? nothing)
    const next = style.position === 'static' ? loose : inner
    for (const child of el.children) if (el.localName !== 'svg') walk(child, inner, next)
  }
  walk(root, page, page)
  const all = union(areas) ?? nothing
  return { ...all, x: all.x - x, y: all.y - y }
}

const edges = (side: string) =>
  ['margin-', 'padding-', 'border-'].map((name) => name + side + (name === 'border-' ? '-width' : ''))
const framed = (style: CSSStyleDeclaration) =>
  !clear(style.backgroundColor) ||
  [style.backgroundImage, style.boxShadow, style.outlineStyle].some((value) => value !== 'none') ||
  ['left', 'right', 'top', 'bottom'].some((side) =>
    edges(side).some((name) => !name.startsWith('margin') && px(style.getPropertyValue(name))),
  )

/** A layer is one box, and an element in the text has one in each of its lines. Make a part for each. */
function splitLines(el: Element, root: Element, halved: Halved) {
  const style = getComputedStyle(el)
  if (el === root || style.display !== 'inline' || isWhole(el) || !framed(style)) return
  const middle = ({ y, height }: DOMRect) => y + height / 2
  const lines = [...el.getClientRects()]
    .filter(({ width }) => width)
    .map(middle)
    .filter((y, i, all) => !i || y - all[i - 1] >= 1)
  if (lines.length < 2 || !upright(el, root) || [...el.querySelectorAll('*')].some(isBlock)) return
  const line = (rect: DOMRect) => {
    const away = lines.map((y) => Math.abs(y - middle(rect)))
    return away.indexOf(Math.min(...away))
  }
  for (const [node, offset] of breaks(el, line).reverse())
    cut(el.parentElement!, node, offset, (part, copy) => {
      halved(part, copy)
      if (getComputedStyle(part).getPropertyValue('box-decoration-break') === 'clone') return
      for (const [half, side] of [
        [part, 'right'],
        [copy, 'left'],
      ] as [HTMLElement, string][]) {
        const corners = ['top', 'bottom'].map((end) => `border-${end}-${side}-radius`)
        for (const name of [...edges(side), ...corners]) half.style.setProperty(name, '0', 'important')
      }
    })
}

/**
 * Rebuild what the exporter has no layer for out of parts that it has, exactly where they are now.
 * Tells whether some text has another parent since.
 */
export function reshape(root: Element, halved: Halved, turned: Set<Element>) {
  const all = [root, ...root.querySelectorAll<HTMLElement>('*')]
  for (const el of all) if (el instanceof HTMLElement) drawShadow(el)
  for (const el of all) drawFrame(el, root)
  let rebuilt = false
  for (const el of all) {
    const style = getComputedStyle(el)
    const { columnCount, columnWidth, display, height } = style
    if (columnCount === 'auto' && columnWidth === 'auto') continue
    if (!(el instanceof HTMLElement) || !/^(block|list-item|flow-root)$/.test(display)) continue
    // Between the columns above and below such an element nothing keeps its place.
    const spans = [...el.querySelectorAll('*')].some((part) => getComputedStyle(part).columnSpan === 'all')
    if (spans || !upright(el, root)) continue
    const bottom = el.getBoundingClientRect().bottom - px(style.paddingBottom) - px(style.borderBottomWidth)
    el.style.setProperty('height', height, 'important')
    el.style.setProperty('column-fill', 'auto', 'important')
    const ruled = drawRules(el)
    for (const block of paragraphs(el)) rebuilt = splitColumns(block, bottom, halved) || rebuilt
    standAlone(el)
    ruled?.()
  }
  rebuilt = settleLines(root, halved, turned) || rebuilt
  for (const el of root.querySelectorAll('*')) splitLines(el, root, halved)
  return rebuilt
}
