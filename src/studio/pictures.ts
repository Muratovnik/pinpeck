import { SceneCanvas } from 'konva/lib/Canvas.js'
import type { Box } from '#src/model/geometry.ts'
import type { Note, Picture, StudioTarget, View } from '#src/model/note.ts'
import { t } from '#src/locale/index.ts'
import { pixelCrop, type State } from '#src/studio/model.ts'
import { scene } from '#src/studio/scene.ts'

/** What a saved note or one moment of it needs to show its pictures again. */
export type Captured = Pick<Note, 'pictures' | 'markup' | 'bounds' | 'subjects' | 'viewport' | 'details'>
export type SavedSource = {
  note: Captured
  frames: Map<View, { bitmap: ImageBitmap; area: Box; url: string }>
}

export async function loadPictures(note: Captured): Promise<SavedSource> {
  const frames: SavedSource['frames'] = new Map()
  try {
    for (const p of note.pictures) {
      const frame = note.markup?.frames.find((f) => f.view === p.view)
      const url = frame?.background ?? p.url
      const bitmap = await createImageBitmap(await (await fetch(url)).blob())
      // A note can have only the final image. Its pixels are a fixed background.
      const area =
        frame?.area ?? (p.view === 'screen' ? note.viewport : { x: 0, y: 0, w: p.width, h: p.height })
      frames.set(p.view, { bitmap, area, url })
      if (bitmap.width !== p.width || bitmap.height !== p.height) throw Error(t('app.unavailable'))
    }
    return { note, frames }
  } catch (error) {
    for (const frame of frames.values()) frame.bitmap.close()
    throw error
  }
}

export type Output = { image: Picture; area: Box; background?: string }

export function exportPicture(
  bitmap: ImageBitmap,
  viewport: Box,
  box: Box,
  targets: StudioTarget[],
  state: State,
  v: View,
  saved?: SavedSource,
): Output {
  const source = saved?.frames.get(v)
  const pixels = source?.bitmap ?? bitmap
  const frame = source?.area ?? viewport
  const { x, y, width, height, area, sx, sy } = pixelCrop(pixels, frame, box, state)
  const { group, nodes } = scene(pixels, frame, area, saved ? [] : targets, state, v, false, sx, box)
  group.offset({ x: frame.x, y: frame.y })
  group.scale({ x: sx, y: sy })
  const png = () => {
    // The pixels are only read back, and waiting for the graphics card takes longer than drawing.
    const canvas = new SceneCanvas({ width, height, pixelRatio: 1, willReadFrequently: true })
    canvas.getContext().translate(-x, -y)
    group.drawScene(canvas)
    canvas._releaseIsolationCanvas()
    // Chrome puts `toBlob` off for a second while the page is busy.
    const url = canvas._canvas.toDataURL('image/png')
    if (!url.startsWith('data:image/png;')) throw new Error(t('studio.pngError'))
    return url
  }
  try {
    const pins = [...nodes].filter(([mark]) => mark.kind === 'comment')
    const url = !pins.length && source ? source.url : png()
    // Retain only the exported crop with redactions, never the source tab bitmap.
    for (const [, node] of pins) node.hide()
    const background = pins.length
      ? source?.url.startsWith('data:image/png;')
        ? source.url
        : png()
      : undefined
    return { image: { view: v, url, width, height }, area, background }
  } finally {
    group.destroy()
  }
}
