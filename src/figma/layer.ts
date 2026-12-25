import type { Layout } from '#src/figma/layout.ts'
import type { Box } from '#src/model/geometry.ts'

type Corner = { x: number; y: number; z: number }
export type Layer = {
  nodeType: number
  id: string
  /** `quad` holds the corners of a turned box, and the rest tells of the box before that. */
  rect: { x: number; y: number; width: number; height: number; quad?: Record<string, Corner> }
  tag?: string
  text?: string
  lineCount?: number
  firstLineOffset?: number
  attributes?: Record<string, string>
  styles?: Record<string, string>
  childNodes?: Layer[]
  pseudoElementStyles?: Record<string, Record<string, string>>
}

export const px = (value: string | undefined) => parseFloat(value ?? '') || 0
export const box = ({ rect: { x, y, width: w, height: h } }: Layer): Box => ({ x, y, w, h })
export const size = (width: number, height?: number) => ({
  boxSizing: 'border-box',
  width: `${width}px`,
  ...(height !== undefined && { height: `${height}px` }),
})

/** The styles of a text that its layer tells only when they differ from those of the browser. */
const inherited = /^(color|direction|font|letter|line|text(Align|Indent|Transform|Wrap)|white)/
export const lettering = ({ styles = {} }: Layer) =>
  Object.fromEntries(Object.entries(styles).filter(([name]) => inherited.test(name)))

/** The box around `area` after it is turned. */
export function turned(turn: DOMMatrix | undefined, area: Box): Box {
  if (!turn) return area
  const points = corners(area).map((point) => turn.transformPoint(point))
  const [left, top] = [Math.min(...points.map(({ x }) => x)), Math.min(...points.map(({ y }) => y))]
  const [right, bottom] = [Math.max(...points.map(({ x }) => x)), Math.max(...points.map(({ y }) => y))]
  return { x: left, y: top, w: right - left, h: bottom - top }
}
const corners = ({ x, y, w, h }: Box) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
]

/** Tell the places of everything in the layer, or of the layer too, in other coordinates. */
function move(layer: Layer, to: (area: Box) => Box, self = true) {
  const { width, height } = layer.rect
  if (self && (width || height)) {
    const { x, y, w, h } = to(box(layer))
    layer.rect = { x, y, width: w, height: h }
  }
  for (const child of layer.childNodes ?? []) move(child, to)
}

/** Figma has no lines that go down the page. Lay them out along it and turn the box they are in. */
function turnLines(layer: Layer, side: 'right' | 'left', turns: Map<Layer, DOMMatrix>) {
  const styles = (layer.styles ??= {})
  const room = (name: string) => px(styles[`border${name}Width`]) + px(styles[`padding${name}`])
  const { x, y, width, height } = layer.rect
  const [left, top] = [x + room('Left'), y + room('Top')]
  const [across, down] = [width - room('Left') - room('Right'), height - room('Top') - room('Bottom')]
  const turn =
    side === 'right'
      ? new DOMMatrix([0, 1, -1, 0, left + across + top, top - left])
      : new DOMMatrix([0, -1, 1, 0, left - top, top + down + left])
  const lines: Layer = {
    nodeType: 1,
    id: layer.id + '-turned',
    tag: 'DIV',
    attributes: {},
    styles: {
      ...lettering(layer),
      ...size(down, across),
      display: 'block',
      position: 'absolute',
      left: `${left - x - px(styles.borderLeftWidth)}px`,
      top: `${top - y - px(styles.borderTopWidth)}px`,
    },
    rect: { x: left, y: top, width: down, height: across },
    childNodes: layer.childNodes,
  }
  const back = turn.inverse()
  move(lines, (area) => turned(back, area), false)
  const plain = (one: Layer) => {
    for (const name of ['writingMode', 'textOrientation']) delete one.styles?.[name]
    one.childNodes?.forEach(plain)
  }
  plain(lines)
  plain(layer)
  turns.set(lines, turn)
  Object.assign(styles, size(width, height))
  if (/flex|grid/.test(styles.display)) styles.display = 'block'
  if ((styles.position ?? 'static') === 'static') styles.position = 'relative'
  layer.childNodes = [lines]
}

/**
 * A turned layer takes the room that it would take without that, and a zoomed one takes what the page
 * shows. Leave the layer there for the room, and return the one inside that shows the element.
 */
function makeRoom(layer: Layer, zoom: number) {
  const { styles = {}, rect } = layer
  const shown: Layer = { ...layer, id: layer.id + '-zoomed', rect: { ...rect } }
  const [width, height] = [rect.width * zoom, rect.height * zoom]
  const place =
    /^(margin|flex|grid(Row|Column|Area)|align|justifySelf|verticalAlign|float|order|zIndex|left|top|right|bottom)/
  const kept = Object.entries(styles).filter(([name]) => place.test(name) && name !== 'flexDirection')
  const grown = kept.map(([name, value]) => [
    name,
    value.replace(/^(-?[\d.]+)px$/, (_, size: string) => `${+size * zoom}px`),
  ])
  const display = styles.display?.startsWith('inline') ? 'inline-block' : 'block'
  const position = /absolute|fixed/.test(styles.position ?? '') ? styles.position : 'relative'
  shown.styles = Object.fromEntries(Object.entries(styles).filter(([name]) => !name.startsWith('margin')))
  Object.assign(shown.styles, size(rect.width, rect.height), {
    position: 'absolute',
    left: '0px',
    top: '0px',
  })
  layer.rect = { ...rect, width, height }
  layer.styles = { ...Object.fromEntries(grown), ...size(width, height), display, position }
  Object.assign(layer, { tag: 'DIV', attributes: {}, childNodes: [shown], pseudoElementStyles: undefined })
  return shown
}

/**
 * The places in the exporter's layers are those on the page. In a layer that is larger than its
 * styles tell or that is turned, Figma counts them as if it was not. Tells what turns each layer.
 */
export function straightened(root: Layer, known: Map<Layer, Layout>) {
  const turns = new Map<Layer, DOMMatrix>()
  const walk = (layer: Layer) => {
    const { zoom = 1, turn, sideways } = known.get(layer) ?? {}
    const { x, y } = layer.rect
    if (zoom !== 1)
      move(layer, (area) => ({
        x: x + (area.x - x) / zoom,
        y: y + (area.y - y) / zoom,
        w: area.w / zoom,
        h: area.h / zoom,
      }))
    if (turn || zoom !== 1) {
      const own = new DOMMatrix().scale(zoom).multiply(turn)
      turns.set(layer, new DOMMatrix().translate(x, y).multiply(own).translate(-x, -y))
    }
    // Figma does not turn a picture itself, only the layer around it.
    if (turn && layer.tag === 'IMG' && (turn.b || turn.c || turn.a < 0 || turn.d < 0)) makeRoom(layer, 1)
    if (zoom !== 1) {
      const large = makeRoom(layer, zoom)
      const all = [turns, known] as Map<Layer, unknown>[]
      for (const one of all) {
        one.set(large, one.get(layer))
        one.delete(layer)
      }
      large.childNodes?.forEach(walk)
      return
    }
    if (sideways) turnLines(layer, sideways, turns)
    else layer.childNodes?.forEach(walk)
  }
  walk(root)
  return turns
}

/** Tell where the corners of the turned layers are. */
export function tellCorners(turns: Map<Layer, DOMMatrix>) {
  for (const [layer, turn] of turns) {
    const points = corners(box(layer)).map((point) => turn.transformPoint(point))
    layer.rect.quad = Object.fromEntries(points.map(({ x, y }, i) => [`p${i + 1}`, { x, y, z: 0 }]))
    const { a, b, c, d } = turn
    Object.assign((layer.styles ??= {}), { transform: `matrix(${[a, b, c, d, 0, 0].join(', ')})` })
  }
}
