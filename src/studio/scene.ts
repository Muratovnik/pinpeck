import K from 'konva'
import { primary } from '#src/ui/palette.ts'
import { commentBubble, commentMarker } from '#src/ui/comment-marker.ts'
import { clip, type Box } from '#src/model/geometry.ts'
import type { StudioTarget, View } from '#src/model/note.ts'
import { projected, visible, type Mark, type State } from '#src/studio/model.ts'

const rect = ({ x, y, w, h }: Box) => ({ x, y, width: w, height: h })
const ink = '#12151c'
const fontFamily = 'Arial, sans-serif'

function dimension(group: K.Group, text: string, b: Box, area: Box) {
  const margin = area.y + area.h - b.y - b.h
  const height = b.h ? Math.min(21, Math.max(8, margin, b.h / 5)) : 21
  const fontSize = Math.min(13, height)
  const label = new K.Text({
    text,
    fontFamily,
    fontSize,
    fontStyle: 'bold',
    fill: 'white',
    padding: (height - fontSize) / 2,
  })
  const x = Math.max(area.x, Math.min(area.x + area.w - label.width(), b.x))
  const y = Math.max(area.y, Math.min(area.y + area.h - label.height(), b.y + b.h))
  group.add(
    new K.Rect({
      x,
      y,
      width: label.width(),
      height: label.height(),
      fill: ink,
      cornerRadius: 4,
    }),
  )
  group.add(label.position({ x, y }))
}

function drawPin(node: K.Group, m: Mark, area: Box, scale: number) {
  const size = Math.min(28 / scale, area.w, area.h)
  const bubble = commentBubble(m.x, m.y, area, size)
  node.add(
    new K.Path({
      ...bubble,
      strokeWidth: 1.5 / (scale * Math.abs(bubble.scaleX)),
      shadowColor: '#000',
      shadowOpacity: 0.35,
      shadowBlur: 4 / scale,
    }),
  )
  node.add(
    new K.Text({
      x: bubble.scaleX < 0 ? -size : 0,
      y: bubble.scaleY < 0 ? 0 : -size,
      width: size,
      height: size,
      text: String(m.number),
      fontFamily,
      fontStyle: 'bold',
      fontSize: size * (m.number! > 99 ? 0.32 : 0.47),
      align: 'center',
      verticalAlign: 'middle',
      fill: 'white',
    }),
  )
}

function drawMark(node: K.Group, m: Mark, source: ImageBitmap, viewport: Box) {
  const { w, h, color, width, kind } = m
  const size = { width: w, height: h }
  const outline = { stroke: color, strokeWidth: width, hitStrokeWidth: 12 }
  const points = m.points?.map((p, i) => p * (i % 2 ? h : w)) ?? []
  const fill = { fill: color }
  // The transparent interior is a hit target even for thin strokes.
  if (kind !== 'arrow' && kind !== 'pen') node.add(new K.Rect({ ...size, fill: 'transparent' }))
  switch (kind) {
    case 'mask':
      node.add(new K.Rect({ ...size, fill: ink }))
      break
    case 'highlight':
      node.add(new K.Rect({ ...size, ...fill }))
      break
    case 'copy': {
      const b = m.source!.box
      const sx = source.width / viewport.w,
        sy = source.height / viewport.h
      node.add(
        new K.Image({
          ...size,
          image: source,
          crop: {
            x: (b.x - viewport.x) * sx,
            y: (b.y - viewport.y) * sy,
            width: b.w * sx,
            height: b.h * sy,
          },
        }),
      )
      break
    }
    case 'arrow':
      node.add(
        new K.Arrow({
          ...outline,
          ...fill,
          points,
          pointerLength: width * 3 + 5,
          pointerWidth: width * 3 + 5,
        }),
      )
      break
    case 'pen':
      node.add(new K.Line({ ...outline, points, lineJoin: 'round', lineCap: 'round' }))
      break
    case 'box':
      node.add(new K.Rect({ ...outline, ...size }))
      break
    case 'ellipse':
    case 'step':
      node.add(
        new K.Ellipse({
          x: w / 2,
          y: h / 2,
          radiusX: w / 2,
          radiusY: h / 2,
          ...(kind === 'step' ? fill : outline),
        }),
      )
      if (kind === 'ellipse') break
      node.add(
        new K.Text({
          ...size,
          text: m.text,
          fontFamily,
          fontSize: Math.min(w, h) * 0.54,
          fill: 'white',
          fontStyle: 'bold',
          align: 'center',
          verticalAlign: 'middle',
          shadowColor: 'black',
          shadowBlur: 3,
        }),
      )
      break
    case 'text': {
      const text = new K.Text({
        text: m.text,
        fontFamily,
        fontSize: 32,
        fontStyle: 'bold',
        ...fill,
        shadowColor: 'black',
        shadowOpacity: 0.45,
        shadowBlur: 3,
      })
      node.add(text.scale({ x: w / text.width(), y: h / text.height() }))
    }
  }
}

export type Guides = Record<'frames' | 'labels', boolean>
/**
 * Shows the elements of the note over a picture that is being edited. It is no part of the picture:
 * it keeps its size at any zoom, goes around the elements and may leave the edges of the picture.
 */
export function overlay(targets: StudioTarget[], area: Box, { frames, labels }: Guides, scale: number) {
  const group = new K.Group({ listening: false })
  const unit = 1 / scale
  const taken: Box[] = []
  for (const { box, ref, pin } of targets) {
    const shown = clip(box, area)
    if (!shown) continue
    const gap = 3 * unit
    const around = { x: shown.x - gap, y: shown.y - gap, w: shown.w + 2 * gap, h: shown.h + 2 * gap }
    if (frames) {
      const line = { ...rect(around), strokeWidth: 1.5 * unit }
      group.add(new K.Rect({ ...line, stroke: '#ffffff' }))
      group.add(new K.Rect({ ...line, stroke: primary, dash: [5 * unit, 4 * unit] }))
    }
    if (!labels) continue
    const label = new K.Text({
      text: '@' + ref,
      fontFamily,
      fontSize: 12 * unit,
      fontStyle: 'bold',
      fill: 'white',
      padding: 3 * unit,
    })
    const place = { x: around.x, y: around.y - label.height() - unit, w: label.width(), h: label.height() }
    // Nested elements often begin at the same corner.
    while (taken.some((other) => clip(other, place))) place.x += place.w + 2 * unit
    taken.push(place)
    group.add(new K.Rect({ ...rect(place), fill: primary, cornerRadius: 4 * unit }))
    group.add(label.position(place))
    if (pin) group.add(new K.Path(commentMarker(box, pin, area, 24 * unit)))
  }
  return group
}

export function scene(
  bitmap: ImageBitmap,
  viewport: Box,
  area: Box,
  targets: StudioTarget[],
  state: State,
  view: View,
  edit = false,
  scale = bitmap.width / viewport.w,
  crop = area,
) {
  const group = new K.Group({
    clipX: area.x,
    clipY: area.y,
    clipWidth: area.w,
    clipHeight: area.h,
    listening: edit,
  })
  group.add(new K.Image({ ...rect(viewport), image: bitmap, listening: false }))
  const guides = new K.Group({ listening: false })
  group.add(guides)
  for (const { box } of state.layers.sizes ? targets : []) {
    if (clip(box, area)) dimension(guides, Math.round(box.w) + ' × ' + Math.round(box.h), box, area)
  }
  if (state.layers.sizes && targets.length === 2) {
    const [a, b] = targets.map((t) => t.box)
    const x = Math.max(a.x, b.x),
      right = Math.min(a.x + a.w, b.x + b.w)
    const y = Math.max(a.y, b.y),
      bottom = Math.min(a.y + a.h, b.y + b.h)
    const horizontal = x > right && bottom > y
    const vertical = y > bottom && right > x
    if (horizontal || vertical) {
      const cx = (x + right) / 2,
        cy = (y + bottom) / 2
      const points = horizontal ? [right, cy, x, cy] : [cx, bottom, cx, y]
      guides.add(new K.Line({ points, stroke: '#e25378', strokeWidth: 1.5 }))
      dimension(
        guides,
        Math.round(horizontal ? x - right : y - bottom) + ' px',
        { x: cx - 16, y: cy + 3, w: 0, h: 0 },
        area,
      )
    }
  }
  const { marks, masks } = visible(state, view, crop)
  const nodes = new Map<Mark, K.Group>()
  const pins = new K.Group()
  for (const m of [...marks, ...masks]) {
    const node = new K.Group({
      x: m.x,
      y: m.y,
      opacity: m.kind === 'mask' ? 1 : m.alpha,
      draggable: edit,
      name: 'mark',
      indexInState: state.marks.indexOf(m),
    })
    if (m.kind === 'comment') {
      drawPin(node, m, area, edit ? scale : 1)
      pins.add(node)
    } else {
      drawMark(node, m, bitmap, viewport)
      group.add(node)
    }
    nodes.set(m, node)
  }
  const top = new K.Group({ listening: false })
  group.add(top)
  const live = (m: Mark) => {
    const node = nodes.get(m)!
    return { ...m, x: node.x(), y: node.y(), w: m.w * node.scaleX(), h: m.h * node.scaleY() }
  }
  // Follow drags and scaling before commit. Round outwards to guard against
  // subpixel sampling at both source and destination.
  function redact() {
    top.destroyChildren()
    const active = masks.map(live)
    const pad = Math.max(1, viewport.w / bitmap.width, viewport.h / bitmap.height)
    const expanded = active.map((m) => ({ x: m.x - pad, y: m.y - pad, w: m.w + 2 * pad, h: m.h + 2 * pad }))
    for (const copy of marks.filter((m) => m.source)) {
      for (const b of projected(live(copy), expanded)) top.add(cover(b, scale))
    }
    for (const m of active) top.add(cover(m, scale))
  }
  if (masks.length) {
    redact()
    if (edit)
      for (const [mark, node] of nodes) {
        if (mark.source || mark.kind === 'mask') node.on('dragmove transform', redact)
      }
  }
  // Pins sit on the redacted pixels, just as they do when reopening a saved image.
  group.add(pins)
  return { group, nodes }
}

function cover(b: Box, scale: number) {
  const x = (Math.floor(b.x * scale) - 1) / scale,
    y = (Math.floor(b.y * scale) - 1) / scale
  const width = (Math.ceil((b.x + b.w) * scale) + 1) / scale - x
  const height = (Math.ceil((b.y + b.h) * scale) + 1) / scale - y
  return new K.Rect({ x, y, width, height, fill: ink, listening: false })
}
