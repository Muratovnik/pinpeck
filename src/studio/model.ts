import { t } from '#src/locale/index.ts'
import { asRecordings, recordingsOf, type Recordings } from '#src/model/audio.ts'
import type { SavedPin, StudioTarget, View, Shots } from '#src/model/note.ts'

import { clip, type Box } from '#src/model/geometry.ts'
import { views } from '#src/model/shots.ts'

export type Kind =
  | 'pen'
  | 'arrow'
  | 'box'
  | 'ellipse'
  | 'text'
  | 'step'
  | 'highlight'
  | 'copy'
  | 'mask'
  | 'comment'
export type Style = { color: string; width: number; alpha: number }
export type Mark = Box &
  Style &
  Recordings & {
    kind: Kind
    scope: View | 'both'
    text?: string
    number?: number
    source?: StudioTarget
    // Fractions of the bounding rectangle, so scaling preserves stroke widths.
    points?: number[]
  }
export type Layers = Record<'marks' | 'sizes', boolean>
export type State = { marks: Mark[]; custom?: Box; layers: Layers }
export const initial = (): State => ({
  marks: [],
  layers: { marks: true, sizes: false },
})

export function captureBounds(shot: Shots, box: Box | null, viewport: Box): Box | null {
  if (shot === 'off') return null
  if (shot === 'screen') return viewport
  return box && clip(box, viewport)
}

export function pixelCrop(pixels: { width: number; height: number }, frame: Box, box: Box, state: State) {
  const sx = pixels.width / frame.w,
    sy = pixels.height / frame.h
  if (box === frame) return { x: 0, y: 0, width: pixels.width, height: pixels.height, area: frame, sx, sy }

  let x = Math.min(pixels.width - 1, Math.round((box.x - frame.x) * sx)),
    y = Math.min(pixels.height - 1, Math.round((box.y - frame.y) * sy))
  let right = Math.max(x + 1, Math.round((box.x - frame.x + box.w) * sx)),
    bottom = Math.max(y + 1, Math.round((box.y - frame.y + box.h) * sy))

  // Include a boundary pixel only when rounding would cut off a visible pin.
  for (const mark of state.marks) {
    if (!state.layers.marks || mark.kind !== 'comment' || !inView(mark, 'close', box)) continue
    if (mark.x < frame.x + x / sx && x > 0) x--
    if (mark.y < frame.y + y / sy && y > 0) y--
    if (mark.x >= frame.x + x / sx + (right - x) / sx && right < pixels.width) right++
    if (mark.y >= frame.y + y / sy + (bottom - y) / sy && bottom < pixels.height) bottom++
  }
  const width = right - x,
    height = bottom - y
  const area = { x: frame.x + x / sx, y: frame.y + y / sy, w: width / sx, h: height / sy }
  return { x, y, width, height, area, sx, sy }
}

export function path(points: number[]): Box & { points: number[] } {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (let i = 0; i < points.length; i += 2) {
    x = Math.min(x, points[i])
    y = Math.min(y, points[i + 1])
    right = Math.max(right, points[i])
    bottom = Math.max(bottom, points[i + 1])
  }
  const w = Math.max(1, right - x),
    h = Math.max(1, bottom - y)
  return { x, y, w, h, points: points.map((p, i) => (i % 2 ? (p - y) / h : (p - x) / w)) }
}

export function commentNumber(state: State, fixedDetails = '') {
  let first = 1
  for (const match of fixedDetails.matchAll(/^(?:Comment|Комментарий) #(\d{1,9}) · /gm))
    first = Math.max(first, Number(match[1]) + 1)
  return state.marks.reduce((next, m) => Math.max(next, (m.number ?? 0) + 1), first)
}

export function within({ x, y }: Pick<Box, 'x' | 'y'>, area: Box) {
  return x >= area.x && y >= area.y && x < area.x + area.w && y < area.y + area.h
}

export function inView(m: Mark, view: View, crop?: Box) {
  if (m.scope !== 'both' && m.scope !== view) return false
  if (m.kind !== 'comment' || view !== 'close' || !crop) return true
  return within(m, crop)
}

// Keep the coordinate system of the original screenshot even for a cropped view.
export function savedPins(state: State, shot: Shots, crop: Box): SavedPin[] {
  if (!state.layers.marks) return []
  return state.marks.flatMap((m): SavedPin[] => {
    const recordings = recordingsOf(m)
    if (m.kind !== 'comment' || (!m.text?.trim() && !recordings.length) || !m.number) return []
    const shown = views(shot).filter((v) => inView(m, v, crop))
    if (!shown.length) return []
    return [
      {
        number: m.number,
        x: m.x,
        y: m.y,
        text: m.text ?? '',
        ...asRecordings(recordings),
        scope: shown.length === 2 ? 'both' : shown[0],
      },
    ]
  })
}

export function commentMark(pin: SavedPin): Mark {
  return { ...pin, kind: 'comment', w: 1, h: 1, alpha: 1, width: 1, color: '' }
}

export function visible(state: State, view: View, crop?: Box) {
  const masks = state.marks.filter((m) => m.kind === 'mask')
  const marks = state.layers.marks
    ? state.marks.filter((m) => m.kind !== 'mask' && inView(m, view, crop))
    : []
  return { marks, masks }
}

// A copied region samples the original bitmap. Always project current redactions
// through the same transform, even if a copy was made before a mask was drawn.
export function projected(copy: Mark, masks: Box[]) {
  const from = copy.source!.box
  return masks.flatMap((mask) => {
    const over = clip(from, mask)
    if (!over) return []
    return [
      {
        x: copy.x + ((over.x - from.x) * copy.w) / from.w,
        y: copy.y + ((over.y - from.y) * copy.h) / from.h,
        w: (over.w * copy.w) / from.w,
        h: (over.h * copy.h) / from.h,
      },
    ]
  })
}

export function summary(state: State, targets: StudioTarget[], shot: Shots, crop = state.custom) {
  function ref(x: number, y: number) {
    const target = targets
      .filter(({ box: b }) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
      .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0]
    return target ? '@' + target.ref : '(' + Math.round(x) + ', ' + Math.round(y) + ')'
  }
  const active = views(shot)
  if (!state.layers.marks || !active.length) return ''
  return state.marks
    .flatMap((m) => {
      const shown = active.filter((v) => inView(m, v, crop))
      if (!shown.length) return []
      if (m.kind === 'comment') {
        const label = m.text?.trim() ? m.text : recordingsOf(m).length && t('editor.audio')
        if (!label) return []
        const scope =
          shown.length > 1 ? t('studio.both') : t(shown[0] === 'close' ? 'studio.detail' : 'studio.viewport')
        return [`${t('studio.comment')} #${m.number} · ${scope} · ${ref(m.x, m.y)} — ${label}`]
      }
      if (m.kind === 'arrow') {
        const [x, y, a, b] = m.points!
        return [ref(m.x + x * m.w, m.y + y * m.h) + ' → ' + ref(m.x + a * m.w, m.y + b * m.h)]
      }
      if (m.source) {
        const { box: b } = m.source
        const current = targets.find((t) => t.ref === m.source!.ref && t.box.x === b.x && t.box.y === b.y)
        return [
          t('studio.offset', {
            name: current ? '@' + current.ref : t('studio.region'),
            x: Math.round(m.x - b.x),
            y: Math.round(m.y - b.y),
          }),
        ]
      }
      return []
    })
    .join('\n')
}
