import { make } from '#src/figma/drawing.ts'
import { box, put, px, upright } from '#src/figma/split.ts'
import { pen } from '#src/figma/pen.ts'

/** In SVG a group paints all at once. Lift a positioned popup through ancestors that
 * neither clip it nor form their own stacking context, keeping its place on the page. */
function lift(el: HTMLElement, root: Element, exclude: (el: Element) => boolean) {
  let parent = el.parentElement!
  while (parent !== root) {
    const s = getComputedStyle(parent)
    if (
      exclude(parent) ||
      s.overflow !== 'visible' ||
      s.opacity !== '1' ||
      s.zIndex !== 'auto' ||
      s.filter !== 'none' ||
      s.clipPath !== 'none' ||
      s.maskImage !== 'none' ||
      s.isolation !== 'auto' ||
      s.mixBlendMode !== 'normal' ||
      s.contain !== 'none' ||
      s.position === 'sticky' ||
      s.position === 'fixed' ||
      s.transform !== 'none'
    )
      break
    parent = parent.parentElement!
  }
  if (
    parent === el.parentElement ||
    !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
    !upright(el, root, true)
  )
    return
  const { x, y } = el.getBoundingClientRect()
  const { width, height } = getComputedStyle(el)
  el.style.setProperty('width', width, 'important')
  el.style.setProperty('height', height, 'important')
  parent.append(el)
  put(el, x, y)
}

/** The collector already supplies most markers. It skips right-to-left items,
 * literal strings and items where the first line belongs to a nested block. */
function bullet(el: HTMLElement, style: CSSStyleDeclaration) {
  if (el.querySelector(':scope > [data-snapdom-pseudo="::marker"]')) return
  const marker = getComputedStyle(el, '::marker')
  if (marker.content !== 'normal' || style.listStyleImage !== 'none') return
  const type = style.listStyleType
  const round = type === 'circle' || type === 'disc'
  const symbol = round || type === 'square'
  const label =
    type.match(/^"([^"\\]+)"$/)?.[1] ??
    (type === 'decimal' && el instanceof HTMLLIElement && el.hasAttribute('value') ? el.value + '. ' : '')
  if (!symbol && !label) return
  const range = document.createRange()
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let first: DOMRect | undefined
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.textContent!.trim()) continue
    range.selectNodeContents(node)
    first = range.getClientRects()[0]
    if (first?.width) break
  }
  if (!first?.width) return
  const { fontSize, color, fontFamily, fontWeight, fontStyle } = marker
  const size = px(fontSize)
  const back = style.direction === 'rtl'
  const inside = style.listStylePosition === 'inside'
  const rect = el.getBoundingClientRect()
  const edge = back
    ? rect.right - px(style.paddingRight) - px(style.borderRightWidth)
    : rect.left + px(style.paddingLeft) + px(style.borderLeftWidth)
  const part = box('position:absolute;left:0;top:0;white-space:pre;direction:ltr;')
  let x = edge,
    y = first.top
  if (symbol) {
    const side = Math.round(size / 3) + (type === 'circle' ? 1 : 0)
    const gap = inside ? 0 : Math.round(size * 0.7)
    x += back ? gap : -gap
    if (inside === back) x -= side
    y += first.height / 2 - side / 2
    Object.assign(part.style, {
      width: side + 'px',
      height: side + 'px',
      borderRadius: round ? '50%' : '0',
      ...(type === 'circle' ? { border: '1px solid ' + color } : { backgroundColor: color }),
    })
  } else {
    part.textContent = label
    Object.assign(part.style, {
      fontFamily,
      fontSize,
      fontWeight,
      fontStyle,
      color,
      lineHeight: first.height + 'px',
    })
    const width = pen(marker)?.measureText(label).width ?? 0
    if (inside === back) x -= width
  }
  el.append(part)
  put(part, x, y)
}

/** The exporter reads a column as one horizontal line. Use the actual line breaks
 * and let the SVG renderer shape each editable column in its own writing mode. */
function columns(el: HTMLElement, style: CSSStyleDeclaration) {
  if (el.childNodes.length !== 1 || !(el.firstChild instanceof Text)) return
  const node = el.firstChild
  const {
    width,
    height,
    writingMode,
    textOrientation,
    color,
    fontFamily,
    fontSize,
    fontWeight,
    fontStyle,
    letterSpacing,
  } = style
  if (!px(width) || !px(height)) return
  const saved = el.style.cssText
  el.style.setProperty('transform', 'none', 'important')
  const rect = el.getBoundingClientRect()
  const lines: { x: number; y: number; text: string }[] = []
  const range = document.createRange()
  for (let i = 0; i < node.length; i++) {
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const [glyph] = range.getClientRects()
    if (!glyph?.height) continue
    const x = glyph.x + glyph.width / 2 - rect.x - px(style.paddingLeft) - px(style.borderLeftWidth)
    const y = glyph.y - rect.y - px(style.paddingTop) - px(style.borderTopWidth)
    const line = lines.at(-1)
    if (line && Math.abs(line.x - x) < 1) line.text += node.data[i]
    else lines.push({ x, y, text: node.data[i] })
  }
  el.style.cssText = saved
  if (!lines.length) return
  const drawing = make('svg', { width, height })
  drawing.style.display = 'block'
  for (const { x, y, text } of lines) {
    const line = make('text', {
      x,
      y,
      fill: color,
      'writing-mode': writingMode,
      'font-family': fontFamily,
      'font-size': fontSize,
      'font-weight': fontWeight,
      'font-style': fontStyle,
      'letter-spacing': letterSpacing,
    })
    line.style.textOrientation = textOrientation
    line.textContent = text
    drawing.append(line)
  }
  el.replaceChildren(drawing)
}

/** The first exclusion query sees the clone mounted with the markers the exporter
 * was able to reconstruct. Changes here apply only to the standalone drawing. */
export function standalone(root: Element, exclude: (el: Element) => boolean) {
  let prepared = false
  return (el: Element) => {
    const skipped = exclude(el)
    if (el === root && !skipped && !prepared) {
      prepared = true
      for (const child of [root, ...root.querySelectorAll('*')]) {
        if (!(child instanceof HTMLElement)) continue
        const style = getComputedStyle(child)
        if (child !== root && style.position === 'absolute' && Number(style.zIndex) > 0)
          lift(child, root, exclude)
        if (style.display === 'list-item' && upright(child, root, true)) bullet(child, style)
        if (style.writingMode.startsWith('vertical')) columns(child, style)
        // A flattened inline span loses the isolation that keeps numbers and punctuation together.
        if (
          (child.localName === 'bdi' || child.hasAttribute('dir')) &&
          style.display === 'inline' &&
          style.unicodeBidi === 'isolate'
        ) {
          child.prepend(style.direction === 'rtl' ? '\u2067' : '\u2066')
          child.append('\u2069')
        }
      }
    }
    return skipped
  }
}
