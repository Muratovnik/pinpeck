import { Decompress } from 'fzstd'
import { decode } from '#src/layers/kiwi.ts'
import { outline, type Scene } from '#src/layers/outline.ts'

// Figma marks both parts of what it copies: `figmeta` names the file, `figma` holds the layers.
const [open, close] = ['(figma)', '(/figma)']
const MAX_BYTES = 128 * 1024 * 1024
const ZSTD = 0xfd2fb528

export const hasLayers = (html: string) => html.includes('(figmeta)') && html.includes(open)

function join(parts: Uint8Array[], size: number) {
  const whole = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}

async function unpack(chunk: Uint8Array<ArrayBuffer>) {
  const parts: Uint8Array[] = []
  let size = 0
  const add = (part: Uint8Array) => {
    size += part.length
    if (size > MAX_BYTES) throw new RangeError('The fragment is too large')
    parts.push(part)
  }
  if (chunk.length > 4 && new DataView(chunk.buffer, chunk.byteOffset).getUint32(0, true) === ZSTD)
    new Decompress(add).push(chunk, true)
  else {
    const stream = new Blob([chunk]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    const reader = stream.getReader()
    for (let next; !(next = await reader.read()).done;) add(next.value)
  }
  return join(parts, size)
}

/** What was copied in Figma, as text for the agent. Throws when the format is not the known one. */
export async function readLayers(html: string) {
  const start = html.indexOf(open) + open.length
  const packed = atob(html.slice(start, html.indexOf(close, start)))
  const bytes = Uint8Array.from(packed, (char) => char.charCodeAt(0))
  if (!packed.startsWith('fig-kiwi')) throw new TypeError('Not a Figma fragment')
  const view = new DataView(bytes.buffer)
  const chunks: Uint8Array<ArrayBuffer>[] = []
  // The name and the version come first, then chunks, each after its length.
  for (let at = 12; at + 4 <= bytes.length && chunks.length < 2;) {
    const size = view.getUint32(at, true)
    chunks.push(bytes.subarray(at + 4, at + 4 + size))
    at += 4 + size
  }
  const [schema, data] = await Promise.all(chunks.map(unpack))
  const found = outline(decode(schema, data, 'Message') as Scene)
  if (!found.total) throw new TypeError('No layers in the fragment')
  return found
}
