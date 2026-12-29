import { box, lettering, px, size, straightened, tellCorners, turned, type Layer } from '#src/figma/layer.ts'
import type { Families } from '#src/figma/families.ts'
import { mark, type Layout, type Styles } from '#src/figma/layout.ts'
import { pen } from '#src/figma/pen.ts'
import { clear } from '#src/figma/shadows.ts'
import { clip, union, type Box } from '#src/model/geometry.ts'

/** A layer that the page has no element for. */
const extra = (layer: Layer, name: string, rect: Layer['rect'], styles: Layer['styles']): Layer => ({
  nodeType: 1,
  id: `${layer.id}-${name}`,
  tag: 'DIV',
  attributes: {},
  rect,
  styles,
  childNodes: [],
})

/** Give the lines of a cut box a layer of their full height, which reaches over its edges. */
function untrim(layer: Layer, { top, bottom }: { top: number; bottom: number }) {
  const { rect, styles = {} } = layer
  const place = { ...rect, y: rect.y - top, height: rect.height + top + bottom }
  const margins = { marginTop: `${-top}px`, marginBottom: `${-bottom}px` }
  const lines = extra(layer, 'lines', place, { ...lettering(layer), display: 'block', ...margins })
  lines.childNodes = layer.childNodes
  // A long line is cut at its end, and its letters still reach out above and below.
  if (styles.overflowX && styles.overflowX !== 'visible' && (styles.overflowY ?? 'visible') === 'visible') {
    lines.styles!.overflow = 'hidden'
    for (const name of ['overflow', 'overflowX', 'overflowY']) styles[name] = 'visible'
  }
  // The margins must not reach out of the box, nor change its height.
  Object.assign(styles, size(rect.width, rect.height))
  if (styles.display === 'block') styles.display = 'flow-root'
  layer.childNodes = [lines]
}

/** No layer has an outline. Draw it as the border of a box around the element. */
function drawOutline(layer: Layer, { width, offset, style, color }: NonNullable<Layout['outline']>) {
  const styles = (layer.styles ??= {})
  // The page draws it outside of what the element cuts, and a layer would cut it off.
  if (!shows(layer)) {
    if (offset > 0 || style !== 'solid') return
    const ring = `${color} 0px 0px 0px ${width + offset}px`
    styles.boxShadow = styles.boxShadow ? `${ring}, ${styles.boxShadow}` : ring
    return
  }
  const out = width + offset
  const { x, y, width: w, height: h } = layer.rect
  const rect = { x: x - out, y: y - out, width: w + 2 * out, height: h + 2 * out }
  const line = extra(layer, 'outline', rect, {
    ...size(rect.width, rect.height),
    display: 'block',
    position: 'absolute',
    left: `${-out - px(styles.borderLeftWidth)}px`,
    top: `${-out - px(styles.borderTopWidth)}px`,
  })
  for (const side of ['Top', 'Right', 'Bottom', 'Left'])
    Object.assign(line.styles!, {
      [`border${side}Width`]: `${width}px`,
      [`border${side}Style`]: style,
      [`border${side}Color`]: color,
    })
  for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) {
    const radius = styles[`border${corner}Radius`]
    if (!radius || !parseFloat(radius)) continue
    line.styles![`border${corner}Radius`] = radius.includes('%') ? radius : `${px(radius) + out}px`
  }
  if ((styles.position ?? 'static') === 'static') styles.position = 'relative'
  layer.childNodes = [...(layer.childNodes ?? []), line]
}

/** The text of a button without content is one of its attributes, which tells more than that. */
function writeLabel(layer: Layer, { text, width, height }: NonNullable<Layout['label']>) {
  const { x, y, width: w, height: h } = layer.rect
  const rect = { x: x + (w - width) / 2, y: y + (h - height) / 2, width, height }
  layer.tag = 'BUTTON'
  layer.childNodes = [{ nodeType: 3, id: layer.id + '-label', text, rect, lineCount: 1 }]
}

/** The exporter leaves the looks of the element behind the picture that already has them. */
const painted = /^(background|border|padding|boxShadow|filter|backdropFilter|appearance|accentColor|opacity)/
function bare(layer: Layer) {
  const { rect, styles = {} } = layer
  layer.styles = Object.fromEntries(Object.entries(styles).filter(([name]) => !painted.test(name)))
  Object.assign(layer.styles, size(rect.width, rect.height))
}

/** Figma puts nothing into a layer that is a point. */
const least = 1 / 64
/** A point with nothing in it, which makes a cell of a table far too high. */
const isPoint = (layer: Layer): boolean =>
  layer.tag
    ? !layer.rect.width && !layer.rect.height && (layer.childNodes ?? []).every(isPoint)
    : blank(layer)

const inline = ({ tag, styles }: Layer) => !tag || /^(inline|ruby|contents)/.test(styles?.display ?? '')
/** Whether an inline element is a box of its own. */
const dressed = ({ styles = {} }: Layer) =>
  !clear(styles.backgroundColor ?? 'rgba(0, 0, 0, 0)') ||
  (styles.backgroundImage ?? 'none') !== 'none' ||
  ['Top', 'Right', 'Bottom', 'Left'].some((s) => px(styles[`padding${s}`]) || px(styles[`border${s}Width`]))
const written = (layer: Layer | undefined): boolean =>
  layer?.tag
    ? layer.styles?.display === 'inline' && !dressed(layer) && (layer.childNodes ?? []).some(written)
    : !!layer && !blank(layer)

/**
 * Beside a block Figma gathers the parts of a line in a box of its own, and leaves the spaces between
 * pictures, labels and buttons outside of the pasted layers. Make them a part of what is before them.
 */
function joinSpaces(layers: Layer[]) {
  if (layers.every(inline)) return
  for (let from = 0, to; from < layers.length; from = to + 1) {
    to = layers.findIndex((layer, i) => i >= from && !inline(layer))
    if (to < 0) to = layers.length
    const line = layers.slice(from, to)
    for (const [i, space] of line.entries()) {
      const styles = line[i - 1]?.styles
      if (space.tag || !blank(space) || !space.rect.width || !styles) continue
      if (written(line[i - 1]) || written(line[i + 1])) continue
      styles.marginRight = `${px(styles.marginRight) + space.rect.width}px`
      layers.splice(layers.indexOf(space), 1)
      to--
    }
  }
}

/** Letters are a little wider in Figma, and a line that is full on the page would lose its last word. */
const slack = 2
function loosen(text: Layer, align = 'left') {
  const before = align === 'right' ? slack : align === 'center' ? slack / 2 : 0
  text.rect = { ...text.rect, x: text.rect.x - before, width: text.rect.width + slack }
  if (text.firstLineOffset) text.firstLineOffset += before
}

type Words = Map<Layer, NonNullable<Layout['texts'][number]['words']>>

function anchored(holder: Layer, id: string, text: string, rect: Layer['rect'], styles: Styles) {
  const piece = extra(holder, id, rect, {
    ...styles,
    display: 'block',
    textIndent: '0px',
    whiteSpace: 'nowrap',
    textAlign: 'left',
    lineHeight: `${rect.height}px`,
  })
  piece.childNodes = [{ nodeType: 3, id: piece.id + '-text', text, rect, lineCount: 1 }]
  pin(piece, holder)
  return piece
}

function contain(styles: Styles) {
  if (!styles.position || styles.position === 'static') styles.position = 'relative'
}

/** Reflow loses the space between justified words and can put a note inside a neighbouring run. */
function separateWords(layer: Layer, words: Words, known: Map<Layer, Layout>) {
  const pieces: Layer[] = []
  const ink = (part: Layer) => ({
    ...lettering(part),
    ...Object.fromEntries(
      Object.entries(part.styles ?? {}).filter(([name]) =>
        /^(textDecoration|textShadow|webkitTextStroke)/.test(name),
      ),
    ),
  })
  const visit = (child: Layer, styles: Styles): boolean => {
    if (blank(child) || child.tag === 'BR') return true
    if (child.tag) {
      if (
        !inline(child) ||
        dressed(child) ||
        known.get(child)?.turn ||
        known.get(child)?.part ||
        loose(child)
      )
        return false
      const inner = { ...styles, ...ink(child) }
      if (child.styles?.opacity) inner.opacity = String(+(styles.opacity ?? 1) * +child.styles.opacity)
      return !!child.childNodes?.length && child.childNodes.every((one) => visit(one, inner))
    }
    const parts = words.get(child)
    if (!parts) return false
    for (const { from, to, rect } of parts) {
      const { x, y, width, height } = rect
      const place = { x: child.rect.x + x, y: child.rect.y + y, width, height }
      pieces.push(anchored(layer, 'word-' + pieces.length, child.text!.slice(from, to), place, styles))
    }
    return true
  }
  const styles = layer.styles!
  const outer = ink(layer)
  if (!layer.childNodes?.every((child) => visit(child, outer)) || !pieces.length) return
  layer.childNodes = pieces
  contain(styles)
  Object.assign(styles, size(layer.rect.width, layer.rect.height))
}

/** The browser gives an odd spare pixel to the bottom of the line. Leave the measured gaps on their sides. */
function heading(layer: Layer) {
  const styles = layer.styles!
  const [text, more] = layer.childNodes!
  if (!text?.text || more || text.lineCount !== 1 || styles.writingMode || styles.display !== 'block') return
  const top = text.rect.y - layer.rect.y - px(styles.paddingTop) - px(styles.borderTopWidth)
  const bottom =
    layer.rect.y +
    layer.rect.height -
    text.rect.y -
    text.rect.height -
    px(styles.paddingBottom) -
    px(styles.borderBottomWidth)
  if (
    Math.abs(bottom - top - 1) > 0.03 ||
    Math.abs(px(styles.lineHeight) - text.rect.height - top - bottom) > 0.03
  )
    return
  const line = extra(layer, 'heading', text.rect, {
    ...lettering(layer),
    display: 'block',
    lineHeight: `${text.rect.height}px`,
    marginTop: `${top}px`,
    marginBottom: `${bottom}px`,
  })
  line.childNodes = [text]
  styles.display = 'flow-root'
  layer.childNodes = [line]
}

/** An auto-height paragraph can still grow with a replacement font. Undo only the rounded last pixel. */
function fractional(layer: Layer) {
  const styles = layer.styles!
  const step = px(styles.lineHeight)
  if (!step || Number.isInteger(step) || (styles.height && styles.height !== 'auto')) return
  const lines = layer.childNodes!
  if (!lines.some(written) || !lines.every((one) => !one.tag || written(one) || one.tag === 'BR')) return
  const height =
    layer.rect.height -
    ['Top', 'Bottom'].reduce(
      (sum, side) => sum + px(styles['padding' + side]) + px(styles['border' + side + 'Width']),
      0,
    )
  const count = Math.round(height / step)
  if (!count || Math.abs(height - count * step) > 0.02 * count) return
  const loss = Math.ceil(count * step) - height
  if (loss > 0.01 && loss < 1) styles.marginBottom = `${px(styles.marginBottom) - loss}px`
}

function measure(text: string, styles: Styles) {
  const { fontFamily, fontSize, fontStyle, fontWeight, letterSpacing = 'normal' } = styles
  const metrics = pen({ fontFamily, fontSize, fontStyle, fontWeight, letterSpacing })?.measureText(text)
  if (!metrics) return
  return { width: metrics.width, height: metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent }
}

function hint(layer: Layer, placeholder: Styles) {
  const text = layer.attributes?.placeholder
  if (!text || layer.tag !== 'INPUT' || layer.styles?.textAlign !== 'right') return
  const { x, y, width, height } = layer.rect
  const styles = layer.styles
  const bounds = measure(text, placeholder)
  if (!bounds) return
  const place = {
    x: x + width - px(styles.borderRightWidth) - px(styles.paddingRight) - bounds.width,
    y: y + (height - bounds.height) / 2,
    ...bounds,
  }
  layer.tag = 'DIV'
  delete layer.attributes!.placeholder
  delete layer.attributes!.type
  delete layer.pseudoElementStyles
  delete styles.appearance
  Object.assign(styles, size(width, height))
  contain(styles)
  layer.childNodes = [anchored(layer, 'hint', text, place, { ...placeholder, direction: 'rtl' })]
}

/** The page already numbered every item before the selection was taken. */
function placeMarker(item: Layer, styles: Styles, mark: Styles) {
  if (styles.listStylePosition === 'inside') return
  const type = styles.listStyleType ?? 'disc'
  const value = item.attributes?.value
  const text = type === 'decimal' && value && /^-?\d+$/.test(value) ? value + '.' : type === 'disc' ? '•' : ''
  const bounds = text && measure(text, mark)
  if (!bounds) return
  const { x, y, width } = item.rect
  const gap = type === 'disc' ? px(mark.fontSize) * 0.45 : (measure(' ', mark)?.width ?? 0)
  const top = y + px(styles.borderTopWidth) + px(styles.paddingTop)
  const line = px(styles.lineHeight) || bounds.height
  const place = {
    x: x + width - px(styles.borderRightWidth) - px(styles.paddingRight) + gap,
    y: top + (line - bounds.height) / 2,
    ...bounds,
  }
  contain(styles)
  styles.listStyleType = 'none'
  delete item.pseudoElementStyles
  item.childNodes!.push(anchored(item, 'marker', text, place, { ...mark, direction: 'rtl' }))
}

/** Add what decides about the place of a layer in Figma, and is missing in the exporter's copy. */
function complete(layer: Layer, layouts: Layout[], known: Map<Layer, Layout>, fonts: Families, words: Words) {
  const { attributes = {} } = layer
  const layout = layouts[+(attributes[mark] ?? attributes.role)]
  for (const child of layer.childNodes ?? []) complete(child, layouts, known, fonts, words)
  const childNodes = (layer.childNodes =
    layer.childNodes?.filter((child) => known.get(child)?.part !== 'nothing') ?? [])
  if (layout) {
    known.set(layer, layout)
    layer.styles = { ...layer.styles, ...layout.styles }
    if (layout.attributes) layer.attributes = { ...attributes, ...layout.attributes }
    const { marker, placeholder } = layout
    if (marker || placeholder)
      layer.pseudoElementStyles = { ...(marker && { marker }), ...(placeholder && { placeholder }) }
    const texts = [...layout.texts]
    for (const child of childNodes) {
      const at = texts.findIndex(({ text }) => text === child.text)
      if (at < 0) continue
      const { text, unseen, words: pieces, ...lines } = texts.splice(0, at + 1)[at]
      if (pieces)
        words.set(
          child,
          pieces.map(({ from, to, rect }) => ({ from: from - unseen, to: to - unseen, rect })),
        )
      Object.assign(child, { ...lines, text: text.slice(unseen) })
      if (!pieces && (child.lineCount ?? 1) > 1) loosen(child, layer.styles.textAlign)
    }
    joinSpaces(childNodes)
    const { direction, display = '' } = layer.styles
    if (/^H[1-6]$/.test(layer.tag!) && !layout.trim) heading(layer)
    if (direction === 'rtl' && placeholder && !layout.part) hint(layer, placeholder)
    if (/^(block|flow-root|list-item|table-cell)$/.test(display)) {
      if (
        words.size &&
        !layout.part &&
        childNodes.some((one) => words.has(one) || one.styles?.display === 'inline')
      )
        separateWords(layer, words, known)
      if (display !== 'table-cell') fractional(layer)
    }
    if (direction === 'rtl' && marker && !layout.part) placeMarker(layer, layer.styles, marker)
    // Figma puts the cells of every table from the left to the right.
    if (direction === 'rtl' && /^table-(row|column-group)$/.test(display)) childNodes.reverse()
    if (display === 'table-cell' && childNodes.every(isPoint)) layer.childNodes = []
    if (!layer.rect.width && !layer.rect.height && !childNodes.every(isPoint)) {
      layer.rect.height = least
      layer.styles.height = `${least}px`
    }
  }
  for (const styles of [layer.styles, ...Object.values(layer.pseudoElementStyles ?? {})])
    if (styles?.fontFamily) styles.fontFamily = fonts.list(styles.fontFamily)
  if (layer.tag === 'IMG' && layout?.drawn) return bare(layer)
  if (layout?.label) writeLabel(layer, layout.label)
  if (layout?.trim) untrim(layer, layout.trim)
  if (layout?.outline) drawOutline(layer, layout.outline)
}

const shows = ({ styles }: Layer) => (styles?.overflow ?? 'visible') === 'visible'
const blank = ({ text }: Layer) => text !== undefined && !text.trim()

/** Count the place of a layer from `holder`, whatever put it there. */
function pin(layer: Layer, holder: Layer) {
  const own = (layer.styles ??= {})
  const [left, top] = ['Left', 'Top'].map((side) => px(holder.styles?.[`border${side}Width`]))
  for (const name of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'right', 'bottom'])
    delete own[name]
  Object.assign(own, size(layer.rect.width), {
    display: own.display?.replace(/^inline-?/, '') || 'block',
    position: 'absolute',
    left: `${layer.rect.x - holder.rect.x - left}px`,
    top: `${layer.rect.y - holder.rect.y - top}px`,
  })
}

type Known = { layouts: Map<Layer, Layout>; turns: Map<Layer, DOMMatrix> }

/** The boxes of the selected layers, as far as what is around them lets them show. */
function selection(layer: Layer, known: Known): Box[] {
  const part = known.layouts.get(layer)?.part
  if (part === 'room' || blank(layer)) return []
  const turn = known.turns.get(layer)
  if (part !== 'around') return [turned(turn, box(layer))]
  const boxes = (layer.childNodes ?? []).flatMap((child) => selection(child, known))
  const seen = shows(layer) ? boxes : boxes.flatMap((one) => clip(one, box(layer)) ?? [])
  return seen.map((one) => turned(turn, one))
}

/**
 * What is around the selected layers only holds them. Cut it to `area`, the box around them, leave
 * out the room that the rest took, and put each layer where it was without the layout that did it.
 */
function crop(layer: Layer, known: Known, area: Box, outer = clip(box(layer), area) ?? area) {
  const styles = (layer.styles ??= {})
  const whole = outer.w >= layer.rect.width && outer.h >= layer.rect.height
  const gone = whole
    ? /^(padding|min|max|grid)/
    : /^(padding|min|max|grid|border.*(Width|Radius)$|outline|boxShadow)/
  for (const name of Object.keys(styles)) if (gone.test(name)) delete styles[name]
  Object.assign(styles, size(outer.w, outer.h), { display: 'block' })
  layer.rect = { x: outer.x, y: outer.y, width: outer.w, height: outer.h }
  styles.position ??= 'relative'
  const part = (child: Layer) => known.layouts.get(child)?.part
  layer.childNodes = layer.childNodes?.filter((child) => part(child) !== 'room' && !blank(child))
  for (const child of layer.childNodes ?? []) {
    if (part(child) === 'around') crop(child, known, turned(known.turns.get(child)?.inverse(), area))
    pin(child, layer)
  }
}

/** The window does not come along. What is counted from it is put where it was in the layer around it. */
function unfix(layer: Layer, holder = layer) {
  for (const child of layer.childNodes ?? []) {
    const position = child.styles?.position
    if (position === 'fixed') pin(child, holder)
    unfix(child, position && position !== 'static' ? child : holder)
  }
}

const loose = ({ styles }: Layer) => /absolute|fixed/.test(styles?.position ?? '')
const stacked = ({ styles }: Layer) => (styles?.zIndex ?? 'auto') !== 'auto'
/** The page draws what has a position over all that has none, and then goes by the numbers. */
const level = (layer: Layer) =>
  stacked(layer) ? +layer.styles!.zIndex : (layer.styles?.position ?? 'static') === 'static' ? -0.5 : 0
const room = /^(margin|flex|grid|alignSelf|justifySelf|order|float|clear)/

/**
 * Figma goes by the order of the layers, where a menu that hangs out of the head of a page is under
 * all that follows. Move such a layer to the first holder in which nothing covers it wrongly.
 */
function lift(layer: Layer, { layouts, turns }: Known, path: Layer[] = []) {
  for (const child of layer.childNodes?.slice() ?? []) lift(child, { layouts, turns }, [...path, layer])
  const flowing = !loose(layer)
  if (!layer.tag || level(layer) < 0 || (flowing && (level(layer) === 0 || inline(layer)))) return
  const area = turned(turns.get(layer), box(layer))
  let above = level(layer)
  let place: { holder: Layer; after: Layer } | undefined
  for (let i = path.length - 1; i >= 0; i--) {
    const holder = path[i]
    const part = layouts.get(holder)?.part
    if (part === 'around') break
    const after = holder.childNodes!.findLast((one, at, all) => {
      if (at <= all.indexOf(path[i + 1] ?? layer) || level(one) >= above || blank(one)) return false
      const both = layouts.get(one)?.part === 'room' ? null : clip(box(one), area)
      return !!both && both.w > 1 && both.h > 1
    })
    if (after) place = { holder, after }
    if (!shows(holder) || turns.has(holder)) break
    if (stacked(holder)) above = level(holder)
  }
  if (!place) return
  const { holder, after } = place
  const siblings = path.at(-1)!.childNodes!
  const { width, height } = layer.rect
  const styles = layer.styles!
  const kept = Object.entries(styles).filter(([name]) => room.test(name))
  const empty = { ...Object.fromEntries(kept), ...size(width, height), display: 'block' }
  siblings.splice(siblings.indexOf(layer), 1, ...(flowing ? [extra(layer, 'place', layer.rect, empty)] : []))
  holder.childNodes!.splice(holder.childNodes!.indexOf(after) + 1, 0, layer)
  if (!flowing && holder === path.at(-1)) return
  if ((holder.styles!.position ?? 'static') === 'static') holder.styles!.position = 'relative'
  pin(layer, holder)
  styles.height = `${height}px`
}

/** Rebuild the exporter's layers, which have the looks of the page, so that Figma keeps their places. */
export function arrange(root: Layer, layouts: Layout[], fonts: Families) {
  const all = new Map<Layer, Layout>()
  complete(root, layouts, all, fonts, new Map())
  const turns = straightened(root, all)
  if (root.styles?.position === 'fixed') root.styles.position = 'relative'
  unfix(root)
  const known = { layouts: all, turns }
  lift(root, known)
  if (all.get(root)?.part === 'around') {
    const around = turns.get(root)
    turns.delete(root)
    const area = union(selection(root, known))
    if (area) {
      const { x, y, w, h } = clip(area, box(root)) ?? { x: 0, y: 0, w: 0, h: 0 }
      // Its background never was behind what stands out of it.
      if (x !== area.x || y !== area.y || w < area.w || h < area.h) delete root.styles?.backgroundColor
      crop(root, known, area, area)
    }
    if (around) turns.set(root, around)
  }
  tellCorners(turns)
}
