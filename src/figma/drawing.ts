import { pen } from '#src/figma/pen.ts'
import { lowered, placed } from '#src/figma/svg.ts'
import { clear } from '#src/figma/shadows.ts'
import { px, type Halved } from '#src/figma/split.ts'

type Point = { x: number; y: number }
type Framed = SVGSVGElement | SVGSymbolElement | SVGMarkerElement

export const make = (name: string, attributes: Record<string, string | number> = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name) as SVGGraphicsElement
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, `${value}`)
  return el
}
const set = (el: SVGElement, styles: Record<string, string>) => {
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important')
}
/** Turn a part by an attribute: the rules of the page do not come along. */
function move(el: SVGElement, matrix: DOMMatrix) {
  const { a, b, c, d, e, f } = matrix
  const value = `matrix(${[a, b, c, d, e, f].map((one) => +one.toFixed(4)).join(' ')})`
  el.setAttribute('transform', value)
  if (!(el instanceof SVGSVGElement) && getComputedStyle(el).transform !== 'none')
    set(el, {
      transform: value.replaceAll(' ', ','),
      'transform-origin': '0 0',
      'transform-box': 'view-box',
    })
}
const own = (el: SVGGraphicsElement) =>
  DOMMatrix.fromMatrix(el.transform.baseVal.consolidate()?.matrix ?? new DOMMatrix())

/** How a drawing with a view box fills an area. */
function fit(el: Framed, width: number, height: number) {
  const view = el.viewBox?.baseVal
  if (!view?.width || !view.height || !width || !height) return new DOMMatrix()
  const { align, meetOrSlice } = el.preserveAspectRatio.baseVal
  let [across, down] = [width / view.width, height / view.height]
  if (align !== SVGPreserveAspectRatio.SVG_PRESERVEASPECTRATIO_NONE)
    across = down = Math[meetOrSlice === SVGPreserveAspectRatio.SVG_MEETORSLICE_SLICE ? 'max' : 'min'](
      across,
      down,
    )
  // The kinds go through left, middle and right, for the top first.
  const at = Math.max(0, align - SVGPreserveAspectRatio.SVG_PRESERVEASPECTRATIO_XMINYMIN)
  const [left, top] = [
    ((width - view.width * across) * (at % 3)) / 2,
    ((height - view.height * down) * Math.floor(at / 3)) / 2,
  ]
  return new DOMMatrix([across, 0, 0, down, left - view.x * across, top - view.y * down])
}

const find = (root: Element, link: string | null) => {
  const [, id] = link?.match(/#([^"')]+)/) ?? []
  return id ? root.querySelector(`[id="${CSS.escape(id)}"]`) : null
}
const named = (el: Element, names: string[], from: Element) => {
  for (const { name, value } of from.attributes) if (!names.includes(name)) el.setAttribute(name, value)
}
const copies = (el: Element) => {
  const copy = el.cloneNode(true) as Element
  for (const part of [copy, ...copy.querySelectorAll('[id]')]) part.removeAttribute('id')
  return copy
}

/** The rules of the page go before the size that the drawing tells itself. */
const sizeOf = (svg: SVGSVGElement, side: 'width' | 'height') =>
  (!svg.ownerSVGElement && px(getComputedStyle(svg)[side])) || svg[side].baseVal.value

/** Figma does not fit a symbol into the room that it is used in. Put the symbol there itself. */
function expand(use: SVGUseElement, root: Element, halved: Halved) {
  const target = find(root, use.getAttribute('href') ?? use.getAttribute('xlink:href'))
  if (!target || target.contains(use)) return false
  const around = make('g')
  named(around, ['id', 'href', 'xlink:href', 'x', 'y', 'width', 'height'], use)
  const [x, y] = [use.x.baseVal.value, use.y.baseVal.value]
  if (target instanceof SVGSymbolElement) {
    const inner = make('g')
    named(inner, ['id', 'viewBox', 'preserveAspectRatio', 'x', 'y', 'width', 'height', 'overflow'], target)
    const port = use.viewportElement as SVGSVGElement | null
    const [width, height] = (['width', 'height'] as const).map((side) =>
      use.hasAttribute(side)
        ? use[side].baseVal.value
        : port?.viewBox.baseVal?.[side] || (port ? sizeOf(port, side) : 0),
    )
    move(inner, new DOMMatrix().translate(x, y).multiply(fit(target, width, height)))
    inner.append(...[...target.children].map(copies))
    around.append(inner)
  } else {
    const inner = make('g')
    if (x || y) move(inner, new DOMMatrix().translate(x, y))
    inner.append(copies(target))
    around.append(inner)
  }
  halved(use, around)
  use.replaceWith(around)
  return true
}

const unseen = 'defs,symbol,marker,mask,clipPath,pattern,linearGradient,radialGradient,filter'
const graphics = (svg: SVGSVGElement) =>
  [...svg.querySelectorAll<SVGGraphicsElement>('*')].filter(
    (el) => el instanceof SVGGraphicsElement && !(el instanceof SVGSVGElement) && !el.closest(unseen),
  )

/** Figma puts every text on its base line. */
function level(text: SVGGraphicsElement) {
  // The browser passes over this one here, and Figma does not.
  if (text.matches('text')) text.removeAttribute('alignment-baseline')
  if (!text.matches('text') || /^(auto|alphabetic)$/.test(getComputedStyle(text).dominantBaseline)) return
  const before = text.getBBox().y
  set(text, { 'dominant-baseline': 'alphabetic' })
  const by = before - text.getBBox().y
  if (by) move(text, own(text).translate(0, by))
}

/** What the rules of the page do with a part of the drawing becomes an attribute of it. */
function settle(el: SVGGraphicsElement) {
  if (getComputedStyle(el).transform === 'none' || !(el.parentNode instanceof SVGGraphicsElement)) return
  const [outer, inner] = [el.parentNode.getScreenCTM(), el.getScreenCTM()]
  if (!outer || !inner || Math.abs(outer.a * outer.d - outer.b * outer.c) < 1e-9) return
  const now = DOMMatrix.fromMatrix(outer).inverse().multiply(inner)
  const written = own(el)
  const names = ['a', 'b', 'c', 'd', 'e', 'f'] as const
  if (names.some((name) => Math.abs(now[name] - written[name]) > 1e-3)) move(el, now)
}

/** A part of a line, as a path. A circle keeps its shape. */
function piece(shape: SVGGeometryElement, from: number, to: number, scale: number) {
  const at = (length: number) => {
    const { x, y } = shape.getPointAtLength(length)
    return `${+x.toFixed(3)} ${+y.toFixed(3)}`
  }
  if (shape.matches('line')) return `M${at(from)}L${at(to)}`
  if (shape instanceof SVGCircleElement) {
    const radius = shape.r.baseVal.value
    const half = to - from > Math.PI * radius ? 1 : 0
    return `M${at(from)}A${radius} ${radius} 0 ${half} 1 ${at(to)}`
  }
  const steps = Math.min(400, Math.max(1, Math.ceil(((to - from) * scale) / 2)))
  const points = Array.from({ length: steps + 1 }, (_, i) => at(from + ((to - from) * i) / steps))
  return `M${points.join('L')}`
}

/**
 * Figma starts the dashes of a line anew at each of its points, wherever the page starts them. When
 * they draw one long part, such as how much of a ring is full, draw only that part.
 */
function dash(el: SVGGraphicsElement, scale: number) {
  if (!(el instanceof SVGGeometryElement)) return
  const { stroke, strokeDasharray, strokeDashoffset } = getComputedStyle(el)
  if (stroke === 'none' || strokeDasharray === 'none') return
  const total = el.getTotalLength()
  const said = +(el.getAttribute('pathLength') ?? 0)
  const unit = said ? total / said : 1
  const sizes = strokeDasharray.split(/[\s,]+/).map((size) => px(size) * unit)
  const dashes = sizes.length % 2 ? [...sizes, ...sizes] : sizes
  const period = dashes.reduce((sum, size) => sum + size, 0)
  if (!period || !total) return
  const offset = px(strokeDashoffset) * unit
  const pieces: [number, number][] = []
  let from = -(((offset % period) + period) % period)
  for (let i = 0; from < total && pieces.length < 100; i++) {
    const to = from + dashes[i % dashes.length]
    if (i % 2 === 0 && to > 0 && to - from > 1e-3) pieces.push([Math.max(0, from), Math.min(total, to)])
    from = to
  }
  if (pieces.length > 2 && (!offset || pieces.length >= 100)) return
  const [first] = pieces
  if (first && first[1] - first[0] > total - 1e-2) return set(el, { 'stroke-dasharray': 'none' })
  const line = make('path')
  named(line, ['id', 'd', 'points', 'pathLength', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y'], el)
  line.setAttribute('d', pieces.map(([start, end]) => piece(el, start, end, scale)).join(''))
  set(line, { fill: 'none', marker: 'none', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0' })
  for (const one of [el, line]) one.removeAttribute('stroke-dasharray')
  if (pieces.length) el.after(line)
  set(el, { stroke: 'none' })
}

const angle = (from: Point, to: Point) => (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI

/** Where a shape has its markers, and to where the line goes there. */
function corners(shape: SVGGeometryElement) {
  let points: Point[] = []
  if (shape instanceof SVGPolylineElement || shape instanceof SVGPolygonElement) points = [...shape.points]
  const total = shape.getTotalLength()
  if (points.length < 2) {
    if (!total) return []
    const near = Math.min(0.5, total / 4)
    const [start, next, last, end] = [0, near, total - near, total].map((at) => shape.getPointAtLength(at))
    return [
      { name: 'markerStart' as const, at: start, to: angle(start, next) },
      { name: 'markerEnd' as const, at: end, to: angle(last, end) },
    ]
  }
  if (shape instanceof SVGPolygonElement) points.push(points[0])
  return points.map((at, i) => {
    const [last, next] = [points[i - 1], points[i + 1]]
    if (!last) return { name: 'markerStart' as const, at, to: angle(at, next) }
    if (!next) return { name: 'markerEnd' as const, at, to: angle(last, at) }
    const [into, out] = [angle(last, at), angle(at, next)]
    return { name: 'markerMid' as const, at, to: into + (((out - into + 540) % 360) - 180) / 2 }
  })
}

/** Figma leaves out the arrows and dots of a line. Draw them where they are. */
function mark(shape: SVGGraphicsElement, root: Element) {
  if (!(shape instanceof SVGGeometryElement)) return
  const style = getComputedStyle(shape)
  const known = (['markerStart', 'markerMid', 'markerEnd'] as const).filter((name) => style[name] !== 'none')
  if (!known.length) return
  const drawn: Element[] = []
  for (const { name, at, to } of corners(shape)) {
    const marker = known.includes(name) && find(root, style[name])
    if (!(marker instanceof SVGMarkerElement)) continue
    const { markerWidth, markerHeight, refX, refY, markerUnits } = marker
    const wide = markerUnits.baseVal === SVGMarkerElement.SVG_MARKERUNITS_STROKEWIDTH
    const orient = marker.getAttribute('orient') ?? '0'
    const turn = orient.startsWith('auto') ? to : parseFloat(orient)
    const inner = fit(marker, markerWidth.baseVal.value, markerHeight.baseVal.value)
    const tip = inner.transformPoint(new DOMPoint(refX.baseVal.value, refY.baseVal.value))
    const one = make('g')
    const { fill, stroke, strokeWidth } = getComputedStyle(marker)
    named(
      one,
      ['id', 'viewBox', 'refX', 'refY', 'markerWidth', 'markerHeight', 'orient', 'markerUnits'],
      marker,
    )
    set(one, { fill, stroke, 'stroke-width': strokeWidth })
    move(
      one,
      own(shape)
        .translate(at.x, at.y)
        .rotate(turn + (orient === 'auto-start-reverse' && name === 'markerStart' ? 180 : 0))
        .scale(wide ? px(style.strokeWidth) : 1)
        .translate(-tip.x, -tip.y)
        .multiply(inner),
    )
    one.append(...[...marker.children].map(copies))
    drawn.push(one)
  }
  for (const end of ['start', 'mid', 'end']) shape.removeAttribute('marker-' + end)
  set(shape, { marker: 'none' })
  shape.after(...drawn)
}

/** Figma leaves out the parts of a page inside of a drawing. Write their texts as those of the drawing. */
function spell(foreign: SVGGraphicsElement) {
  if (!(foreign instanceof SVGForeignObjectElement)) return
  if (foreign.querySelector('img,svg,canvas,video,input,select,textarea,button,picture')) return
  const place = foreign.parentNode instanceof SVGGraphicsElement && foreign.parentNode.getScreenCTM()
  if (!place || place.b || place.c || !place.a || !place.d) return
  const back = DOMMatrix.fromMatrix(place).inverse()
  const local = ({ left, right, top, bottom }: DOMRect) => {
    const [from, to] = [new DOMPoint(left, top), new DOMPoint(right, bottom)].map((p) =>
      back.transformPoint(p),
    )
    return { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y }
  }
  const parts: Element[] = []
  const range = document.createRange()
  const seen = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const nodes = document.createTreeWalker(foreign, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  while (nodes.nextNode()) {
    const node = nodes.currentNode
    if (node instanceof HTMLElement && seen(node)) {
      const { backgroundColor, borderTopLeftRadius } = getComputedStyle(node)
      if (clear(backgroundColor)) continue
      const style = { fill: backgroundColor, rx: px(borderTopLeftRadius), stroke: 'none' }
      for (const rect of node.getClientRects()) parts.push(make('rect', { ...local(rect), ...style }))
    }
    if (!(node instanceof Text) || !node.data.trim() || !seen(node.parentElement!)) continue
    const style = getComputedStyle(node.parentElement!)
    const letters = pen(style)
    if (!letters) continue
    const { fontBoundingBoxDescent: below } = letters.measureText('x')
    const written: { text: string; rect: DOMRect }[] = []
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const [rect] = range.getClientRects()
      if (!rect?.width) continue
      const line = written.at(-1)
      if (line && Math.abs(line.rect.top - rect.top) < 1) line.text += node.data[i]
      else written.push({ text: node.data[i], rect })
    }
    for (const { text, rect } of written) {
      const { x, y, height } = local(rect)
      const { color, fontFamily, fontSize, fontStyle, fontWeight } = style
      const line = make('text', { x, y: y + height - below })
      set(line, {
        fill: color,
        stroke: 'none',
        'font-family': fontFamily,
        'font-size': fontSize,
        'font-style': fontStyle,
        'font-weight': fontWeight,
        'text-anchor': 'start',
        'dominant-baseline': 'alphabetic',
      })
      line.textContent = text
      parts.push(line)
    }
  }
  foreign.replaceWith(...parts)
}

const inks = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color']
const letters = ['font-family', 'font-size', 'font-style', 'font-weight']
/** Write into the drawing itself what its parts take from the rules of the page. */
function tell(svg: SVGSVGElement) {
  for (const el of svg.querySelectorAll<SVGElement>('*')) {
    const style = getComputedStyle(el)
    for (const name of inks)
      if (/^currentcolor$/i.test(el.getAttribute(name) ?? '')) el.setAttribute(name, style.color)
    if (!el.matches('text,tspan,textPath')) continue
    const around = el.matches('text') ? undefined : getComputedStyle(el.parentElement!)
    for (const name of letters) {
      const value = style.getPropertyValue(name)
      if (value !== around?.getPropertyValue(name)) set(el, { [name]: value === '400' ? 'normal' : value })
    }
    if (around) continue
    // Figma lets the letters go up from the base line by the size of the font.
    const { fontStyle, fontWeight, fontFamily } = style
    const plain = { fontStyle, fontWeight, fontFamily, fontSize: '100px', letterSpacing: 'normal' }
    const top = pen(plain)?.measureText('x').fontBoundingBoxAscent ?? 100
    const by = (1 - top / 100) * px(style.fontSize)
    if (Math.abs(by) > 0.1) el.setAttribute(lowered, by.toFixed(2))
  }
}

/** Draw everything that Figma leaves out of a drawing or shows in another way with parts that it knows. */
export function redraw(root: Element, halved: Halved) {
  const undo: (() => void)[] = []
  const drawings = [root, ...root.querySelectorAll('svg')].filter(
    (el): el is SVGSVGElement => el instanceof SVGSVGElement && !el.ownerSVGElement,
  )
  for (const svg of drawings)
    for (let left = 5; left--;) {
      const uses = [...svg.querySelectorAll('use')].filter((use) => !use.closest(unseen))
      if (!uses.map((use) => expand(use, root, halved)).some(Boolean)) break
    }
  for (const svg of drawings) {
    const { width, height } = svg.getBoundingClientRect()
    if (!width || !height) {
      // A store of icons. The exporter would draw what lies in it.
      for (const el of svg.querySelectorAll(':scope > *'))
        if (el instanceof SVGGraphicsElement && !el.matches(unseen)) el.remove()
      continue
    }
    tell(svg)
    svg.setAttribute(placed, '')
    const place = svg.getScreenCTM()
    const inner = fit(svg, px(getComputedStyle(svg).width), px(getComputedStyle(svg).height))
    const size = (m: DOMMatrix | SVGMatrix) => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
    if (!place || !size(place)) continue
    const scale = size(inner)
    for (const el of graphics(svg)) {
      settle(el)
      level(el)
      dash(el, scale)
      mark(el, root)
      spell(el)
    }
    for (const el of graphics(svg)) {
      if (getComputedStyle(el).vectorEffect !== 'non-scaling-stroke') continue
      const larger = (size(el.getScreenCTM() ?? place) / size(place)) * scale
      const css = el.style.cssText
      const name = 'vector-effect'
      const effect = el.getAttribute(name)
      set(el, { [name]: 'none', 'stroke-width': `${px(getComputedStyle(el).strokeWidth) / larger}px` })
      el.removeAttribute(name)
      undo.push(() => {
        el.style.cssText = css
        if (effect) el.setAttribute(name, effect)
      })
    }
  }
  return () => undo.splice(0).forEach((put) => put())
}
