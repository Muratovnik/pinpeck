import type { NotePicture } from '#src/model/note.ts'

export const MAX_FILES = 4
export const MAX_FILE_BYTES = 2 * 1024 * 1024
export function imageType(bytes: Uint8Array): NotePicture['mimeType'] | undefined {
  const header = String.fromCharCode(...bytes.subarray(0, 12))
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (header.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (header.startsWith('RIFF') && header.startsWith('WEBP', 8)) return 'image/webp'
}
/** Characters of a Figma fragment written out for the agent, about 200 layers. */
export const MAX_LAYERS_TEXT = 40000
