import type { Box } from '#src/model/geometry.ts'
import type { Picture, Shots, StudioTarget, View } from '#src/model/note.ts'
import { t } from '#src/locale/index.ts'
import { client } from '#src/bridge/client.ts'
import { AWAY, DOT } from '#src/editor/layer.ts'
import { createStudio, savedStudio } from '#src/studio/index.ts'
import { captureBounds } from '#src/studio/model.ts'
import type { Captured } from '#src/studio/pictures.ts'
import { views } from '#src/model/shots.ts'
import { read, sameArea } from '#src/editor/pixels.ts'
import type { spokenWords } from '#src/voice/words.ts'

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
export const viewport = (): Box => ({ x: 0, y: 0, w: innerWidth, h: innerHeight })
export const pinched = () => Math.abs((visualViewport?.scale ?? 1) - 1) > 0.01

// A reason the person can act on. Other failures share one general message.
export class CaptureError extends Error {}
class Shifted extends Error {}
class Unproven extends Error {}

/** What decides how the page maps to the pixels of a screenshot. Browser zoom changes all of it. */
const scale = () => [innerWidth, innerHeight, devicePixelRatio].join()

const inFlight = new WeakMap<AbortSignal, number>()
// Chrome takes two pictures a second.
const PAUSE = 570
let next = 0

const dotSize = () => Math.ceil(2 / devicePixelRatio)
// Chrome copies the screen in the first frames and packs the picture for up to 0.4 s after that.
// The layer comes back in between with this dot in its corner, which tells if it got into the picture.
let dots = 0
function dot(host: HTMLElement, by: 1 | -1) {
  dots += by
  host.style.setProperty('--dot', dots ? dotSize() + 'px' : '0')
}
function dotted(host: HTMLElement, image: ImageBitmap, color: number[]) {
  const { x, y } = host.getBoundingClientRect()
  const scale = image.width / innerWidth
  // A screen with its own color profile changes the color a little.
  const pixel = read(image, Math.round(x * scale), Math.round(y * scale), 1, 1)
  return color.every((value, i) => Math.abs(value - pixel[i]) < 48)
}

/**
 * `turn` is called after a wait and tells whether the picture is still needed, `taking` right
 * before it is taken. On a busy computer Chrome can hand over a frame from before the layer went
 * away. `proven` asks for a picture with a dot that only the page without the layer has.
 */
export async function shoot(
  host: HTMLElement,
  signal: AbortSignal,
  { turn = (): boolean => true, taking = () => {}, proven = false } = {},
): Promise<ImageBitmap> {
  for (let hurry = true, tries = 1; ;) {
    signal.throwIfAborted()
    while (next > performance.now()) {
      await new Promise((resolve) => setTimeout(resolve, next - performance.now()))
      signal.throwIfAborted()
      if (!turn()) throw Error(t('app.captureChanged'))
    }
    // Pinch zoom shows a part of the layout viewport that the crop knows nothing about.
    if (pinched()) throw new CaptureError(t('app.zoomed'))
    const size = viewport()
    inFlight.set(signal, (inFlight.get(signal) ?? 0) + 1)
    host.style.setProperty('opacity', '0', 'important')
    if (proven) host.style.setProperty('--away', dotSize() + 'px')
    let reply: ReturnType<typeof client.capture>
    try {
      await frame()
      await frame()
      signal.throwIfAborted()
      next = performance.now() + PAUSE
      taking()
      reply = client.capture()
      await (hurry ? Promise.race([reply, frame().then(frame)]) : reply)
    } finally {
      const remaining = inFlight.get(signal)! - 1
      inFlight.set(signal, remaining)
      if (proven) host.style.removeProperty('--away')
      if (!remaining && !signal.aborted) host.style.removeProperty('opacity')
    }
    dot(host, 1)
    let url: Awaited<typeof reply>
    try {
      url = await reply
    } finally {
      dot(host, -1)
    }
    signal.throwIfAborted()
    if (typeof url === 'number') {
      // Another tab was first.
      next = performance.now() + url
      continue
    }
    if (size.w !== innerWidth || size.h !== innerHeight || document.hidden) throw Error(t('app.pageSize'))
    const image = await createImageBitmap(await (await fetch(url)).blob())
    if (proven ? dotted(host, image, AWAY) : !hurry || !dotted(host, image, DOT)) return image
    image.close()
    // Something of the page can lie over the dot for good.
    if (proven && tries++ === 3) throw new Unproven()
    hurry = false
  }
}

export async function miniature(p: Picture): Promise<Picture> {
  const image = await createImageBitmap(await (await fetch(p.url)).blob())
  try {
    const canvas = document.createElement('canvas')
    const k = Math.min(1, 320 / image.width, 160 / image.height)
    canvas.width = Math.max(1, Math.round(image.width * k))
    canvas.height = Math.max(1, Math.round(image.height * k))
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { ...p, url: canvas.toDataURL('image/webp', 0.9) }
  } finally {
    image.close()
  }
}

export function captures(
  host: HTMLElement,
  root: ShadowRoot,
  signal: AbortSignal,
  frozen: ImageBitmap | undefined,
  valid: () => boolean,
  aligned: () => boolean,
  realign: () => void,
  refresh: (problem?: string) => void,
  taking: () => void,
  words: ReturnType<typeof spokenWords>,
) {
  let studio: ReturnType<typeof createStudio> | undefined
  let owned: Promise<ImageBitmap> | undefined
  let taken = scale()
  let outdated = false
  let token = 0,
    pending = false,
    disposed = false
  let timer = 0,
    result: Picture[] = [],
    thumbs: Picture[] = []
  let request: { mode: Shots; crop: Box; targets: StudioTarget[] } | undefined
  let archive: Captured | undefined
  let key = ''
  let generation = 0
  async function getStudio() {
    if (studio) return studio
    const saved = generation
    const changed = () => {
      if (!disposed && saved === generation) queue()
    }
    if (archive) {
      const restored = await savedStudio(root, archive, changed, words)
      if (saved !== generation || studio || !valid()) {
        restored.destroy()
        if (studio && saved === generation) return studio
        throw Error(t('app.captureChanged'))
      }
      return (studio = restored)
    }
    if (!frozen && !owned) {
      taken = scale()
      const attempt: Promise<ImageBitmap> = shoot(host, signal, {
        turn() {
          if (attempt !== owned) return false
          // What the page changed during the wait gets into the picture.
          taken = scale()
          outdated = false
          return true
        },
        taking,
      })
      owned = attempt
      attempt.catch(() => {
        if (attempt === owned) owned = undefined
      })
    }
    const pixels = frozen || (await owned!)
    if (saved !== generation || !valid()) throw Error(t('app.captureChanged'))
    // The selection was measured before this image was taken.
    if (!frozen && !studio && !aligned()) throw new Shifted()
    return (studio ??= createStudio(root, pixels, viewport(), changed, words))
  }
  async function update(revision: number) {
    if (!request || disposed || revision !== token) return
    const { mode, crop, targets } = request
    try {
      const current = await getStudio()
      if (revision !== token) return
      if (!archive && key !== JSON.stringify(request)) {
        current.configure(mode, crop, targets)
        key = JSON.stringify(request)
      }
      const pics = archive && !current.edited ? archive.pictures : await current.images()
      if (revision !== token) return
      if (
        pics.length !== views(mode).length ||
        !views(mode).every((view) => pics.some((p) => p.view === view))
      ) {
        throw Error(t('app.notReady'))
      }
      const next = await Promise.all(pics.map(miniature))
      if (revision !== token || disposed) return
      if (!valid()) throw Error(t('app.captureChanged'))
      result = pics
      thumbs = next
      pending = false
      refresh()
    } catch (error) {
      if (revision !== token || disposed) return
      if (error instanceof Shifted) return realign()
      pending = false
      thumbs = []
      refresh(error instanceof CaptureError ? error.message : t('app.unavailable'))
    }
  }
  function queue(keepPreview = false) {
    clearTimeout(timer)
    const revision = ++token
    if (!keepPreview) thumbs = []
    result = []
    pending = !!request
    if (pending && !studio?.opened) {
      // Start a clean capture before the new overlay's first paint. A crop of the picture
      // already taken lets the outline show first, and repeated crops of one selection join.
      const wait = keepPreview ? 80 : 30
      if (keepPreview || studio) timer = window.setTimeout(() => void update(revision), wait)
      else void update(revision)
    }
    refresh()
  }
  function clear() {
    const edited = !!studio?.edited
    generation++
    token++
    clearTimeout(timer)
    pending = false
    studio?.destroy()
    studio = undefined
    owned?.then(
      (b) => b.close(),
      () => {},
    )
    owned = undefined
    outdated = false
    archive = undefined
    request = undefined
    key = ''
    result = []
    thumbs = []
    return edited
  }
  return {
    invalidate() {
      if (owned) outdated = true
    },
    /** Whether the page still looks the same in these areas of the screenshot, wherever they moved. */
    async unchanged(areas: Box[], moves: [number, number][]) {
      const before = frozen ?? (await owned)
      if (!before || taken !== scale()) return false
      const { w: width } = viewport()
      const after = await shoot(host, signal, { proven: true }).catch((error) => {
        if (!(error instanceof Unproven)) throw error
      })
      if (!after) return false
      const dot = Math.ceil((dotSize() * after.width) / width)
      try {
        return moves.every((by) => areas.every((area) => sameArea(before, after, { area, width, by, dot })))
      } finally {
        after.close()
      }
    },
    /** There is a picture of the page, or one is on its way. */
    get taken() {
      return !!owned
    },
    /** Whether the page has changed since the picture. `restless` tells what changes unnoticed. */
    outdated: (restless: () => boolean) => !!owned && (outdated || restless()),
    restore(note: Captured) {
      clear()
      archive = note
      request = {
        mode: note.pictures.length === 2 ? 'pair' : note.pictures[0].view,
        crop: note.bounds,
        targets: note.subjects,
      }
      queue()
    },
    get resizedFrom() {
      if (!owned || taken === scale()) return
      const [width, height] = taken.split(',')
      return { width, height }
    },
    async animationFrame(run: AbortSignal) {
      const current = studio
      if (!current || archive || frozen || taken !== scale()) throw new CaptureError(t('app.captureChanged'))
      const pixels = await shoot(host, signal, {
        turn: () => !run.aborted,
        taking: () => run.throwIfAborted(),
      })
      try {
        run.throwIfAborted()
        if (current !== studio || taken !== scale()) throw new CaptureError(t('app.captureChanged'))
        return current.animationFrame(pixels)
      } finally {
        pixels.close()
      }
    },
    get edited() {
      return !!studio?.edited
    },
    markup(baseDetails: string) {
      if (archive && !studio?.edited) return archive.markup
      return result.length ? studio?.markup(baseDetails) : undefined
    },
    get drawingSummary() {
      return request ? studio?.drawingSummary || '' : ''
    },
    set(mode: Shots, crop: Box | null, targets: StudioTarget[]) {
      if (archive) return
      const bounds = crop && captureBounds(mode, crop, viewport())
      const next = bounds ? { mode, crop: bounds, targets } : undefined
      if (JSON.stringify(request) === JSON.stringify(next)) return
      const recrop =
        !!request &&
        !!next &&
        request.mode === next.mode &&
        targets.length > 0 &&
        request.targets.length === targets.length &&
        request.targets.every((item, i) => item.ref === targets[i].ref)
      request = next
      if (!request) {
        studio?.configure('off', null, [])
        key = ''
      }
      queue(recrop)
    },
    clear,
    retry: queue,
    open(view: View) {
      if (result.some((p) => p.view === view)) studio?.open(view)
    },
    close() {
      studio?.close()
    },
    get opened() {
      return !!studio?.opened
    },
    get sensitive() {
      return !!studio?.edited || !!studio?.opened
    },
    get crop() {
      return key === JSON.stringify(request) && studio ? studio.crop : request?.crop
    },
    get masks() {
      return studio?.masks ?? []
    },
    get failed() {
      return !!request && !pending && !result.length
    },
    get pendingViews() {
      return pending && request ? views(request.mode) : []
    },
    get thumbnails() {
      return thumbs
    },
    get summary() {
      return request ? studio?.summary || '' : ''
    },
    get images() {
      return result
    },
    dispose() {
      disposed = true
      clear()
    },
  }
}
