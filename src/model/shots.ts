import { union, clip, type Box } from '#src/model/geometry.ts'
import type { Shots, Subject, View } from '#src/model/note.ts'
export function allowed(shot: Shots, preference: Shots): Shots {
  const close = (shot === 'pair' || shot === 'close') && (preference === 'pair' || preference === 'close')
  const screen = (shot === 'pair' || shot === 'screen') && (preference === 'pair' || preference === 'screen')
  return close ? (screen ? 'pair' : 'close') : screen ? 'screen' : 'off'
}

export function views(shot: Shots): View[] {
  return shot === 'off' ? [] : shot === 'pair' ? ['close', 'screen'] : [shot]
}

export const CROP_MARGIN = 8

export function cropArea(area: Box, items: Subject[], whole: boolean, viewport: Box): Box | null {
  if (!clip(area, viewport)) return null
  const { x, y, w, h } = whole ? union([area, ...items.map((item) => item.box)])! : area
  const margin = CROP_MARGIN
  return clip({ x: x - margin, y: y - margin, w: w + 2 * margin, h: h + 2 * margin }, viewport)
}
