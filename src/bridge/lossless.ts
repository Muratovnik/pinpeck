import type { Picture } from '#src/model/note.ts'

/** Gives a smaller file with the same pixels, if there is one. `webp` allows that format as well. */
export type Encode = (picture: Omit<Picture, 'view'>, webp: boolean) => Promise<string | undefined>
type Pixels = Pick<ImageData, 'width' | 'height' | 'data'>

async function decode(url: string): Promise<Pixels> {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob())
  const { width, height } = bitmap
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return context.getImageData(0, 0, width, height)
}

function dataUrl(blob: Blob) {
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

const checks = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, data.length)
  bytes.set(new TextEncoder().encode(type), 4)
  bytes.set(data, 8)
  let check = 0xffffffff
  for (let i = 4; i < data.length + 8; i++) check = checks[(check ^ bytes[i]) & 255] ^ (check >>> 8)
  view.setUint32(data.length + 8, ~check)
  return bytes
}

// Text and flat areas repeat byte for byte. Photos shrink as differences from the neighboring pixels.
const filters = { none: 0, paeth: 4 } as const
type Filter = (typeof filters)[keyof typeof filters]

/** Some rows of an opaque picture as PNG stores them. */
function rows({ width, height, data }: Pixels, filter: Filter, from: number, count: number) {
  const to = Math.min(from + count, height)
  const bytes = new Uint8Array((to - from) * (width * 3 + 1))
  const line = width * 4
  let at = 0
  for (let y = from; y < to; y++) {
    bytes[at++] = filter
    for (let x = 0; x < line; x += 4) {
      for (let i = y * line + x; i < y * line + x + 3; i++) {
        let expected = 0
        if (filter) {
          const left = x ? data[i - 4] : 0
          const above = y ? data[i - line] : 0
          const corner = x && y ? data[i - line - 4] : 0
          const a = Math.abs(above - corner)
          const b = Math.abs(left - corner)
          const c = Math.abs(left + above - 2 * corner)
          expected = a <= b && a <= c ? left : b <= c ? above : corner
        }
        bytes[at++] = data[i] - expected
      }
    }
  }
  return bytes
}

const BLOCK = 64
async function png(pixels: Pixels, filter: Filter) {
  const { width, height } = pixels
  const { readable, writable } = new CompressionStream('deflate')
  const writer = writable.getWriter()
  async function write() {
    for (let y = 0; y < height; y += BLOCK) {
      await writer.write(rows(pixels, filter, y, BLOCK))
      // Requests of the editors go first.
      await new Promise((resolve) => setTimeout(resolve))
    }
    await writer.close()
  }
  const [body] = await Promise.all([new Response(readable).arrayBuffer(), write()])
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  // Eight bits of red, green and blue.
  header.set([8, 2], 8)
  const signature = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
  const parts = [chunk('IHDR', header), chunk('IDAT', new Uint8Array(body)), chunk('IEND', new Uint8Array())]
  return new Blob([signature, ...parts], { type: 'image/png' })
}

function asWebp({ width, height, data }: Pixels) {
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0)
  // Chrome writes this quality without loss.
  return canvas.convertToBlob({ type: 'image/webp', quality: 1 })
}

function same(a: Pixels, b: Pixels) {
  if (a.width !== b.width || a.height !== b.height) return false
  const others = new Uint32Array(b.data.buffer)
  return new Uint32Array(a.data.buffer).every((pixel, i) => pixel === others[i])
}

// Chrome writes WebP in one go, and the editors wait meanwhile: 50 ms for a page of a usual size, but
// seconds for a photo, which takes much more than this in PNG.
const MAX_PIXELS = 4_000_000
const MAX_DENSITY = 0.3

/**
 * Chrome writes PNG fast rather than small, and with more care the same pixels take about half. WebP
 * is several times smaller still for a page of flat areas, but larger for one with gradients.
 */
export const lossless: Encode = async ({ url, width, height }, webp) => {
  if (!url.startsWith('data:image/png;')) return
  try {
    const original = await decode(url)
    const { data } = original
    if (original.width !== width || original.height !== height) return
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return
    const files = [await png(original, filters.none), await png(original, filters.paeth)]
    const pixels = width * height
    const flat = Math.min(...files.map(({ size }) => size)) < pixels * MAX_DENSITY
    if (webp && flat && pixels <= MAX_PIXELS) files.push(await asWebp(original))
    for (const file of files.sort((a, b) => a.size - b.size)) {
      const smaller = await dataUrl(file)
      if (smaller.length >= url.length) return
      if (same(original, await decode(smaller))) return smaller
    }
  } catch {
    // Chrome could not read or write this picture, so it stays as it is.
  }
}
