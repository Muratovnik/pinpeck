import type { Box } from '#src/model/geometry.ts'

export function read(image: ImageBitmap, x: number, y: number, w: number, h: number) {
  const pixels = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  pixels.drawImage(image, -x, -y)
  return pixels.getImageData(0, 0, w, h).data
}

/**
 * Whether two screenshots show the same in an area, which has moved by [x, y] between them.
 * An area that is no longer in full view counts as changed. Pinpeck's own dot covers the first
 * `dot` pixels of the first rows of the later one, and nothing is known of them.
 */
export function sameArea(
  before: ImageBitmap,
  after: ImageBitmap,
  { area, width, by: [x, y], dot = 0 }: { area: Box; width: number; by: [number, number]; dot?: number },
) {
  if (before.width !== after.width || before.height !== after.height) return false
  const scale = before.width / width
  const left = Math.max(0, Math.floor(area.x * scale))
  const top = Math.max(0, Math.floor(area.y * scale))
  const w = Math.min(before.width, Math.ceil((area.x + area.w) * scale)) - left
  const h = Math.min(before.height, Math.ceil((area.y + area.h) * scale)) - top
  if (w <= 0 || h <= 0) return true
  const old = read(before, left, top, w, h)
  // Chrome puts a moved box on whole pixels of the screen.
  const near = (shift: number) => new Set([Math.floor(shift * scale), Math.ceil(shift * scale)])
  return [...near(x)].some((dx) =>
    [...near(y)].some((dy) => {
      const [nowX, nowY] = [left + dx, top + dy]
      if (nowX < 0 || nowY < 0 || nowX + w > after.width || nowY + h > after.height) return false
      const now = read(after, nowX, nowY, w, h)
      const dotted = (pixel: number) => nowX + (pixel % w) < dot && nowY + Math.floor(pixel / w) < dot
      return old.every((value, i) => Math.abs(value - now[i]) <= 8 || dotted(i >> 2))
    }),
  )
}
