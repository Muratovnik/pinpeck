import { html, nothing } from 'lit'
import { X } from 'lucide'
import type { EditorState } from '#src/editor/state.ts'
import { t } from '#src/locale/index.ts'
import { audioType, MAX_AUDIO_BYTES, type AudioClip } from '#src/model/audio.ts'
import { imageType, MAX_FILE_BYTES } from '#src/model/files.ts'
import type { NoteFile, NotePicture } from '#src/model/note.ts'
import { hasLayers, readLayers } from '#src/layers/clipboard.ts'
import { figmaIcon, icon } from '#src/ui/icons.ts'

export type FileProblem =
  | 'editor.fileError'
  | 'editor.imageSize'
  | 'editor.fileCount'
  | 'editor.layersError'
  | 'editor.audioError'
  | 'editor.audioSize'
  | 'editor.audioCount'
export type Attached = { files: NoteFile[]; recordings?: AudioClip[] }
type Room = { files: number; recordings: number }
type Read = { value: Attached; problem?: FileProblem }
export type Reading = (room: Room) => Promise<Read>

async function base64(file: Blob) {
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = reject
    reader.onabort = reject
    reader.readAsDataURL(file)
  })
}

async function playable({ mimeType, data }: AudioClip) {
  const probe = document.createElement('video')
  await new Promise<void>((resolve, reject) => {
    probe.onloadedmetadata = () => (probe.videoWidth ? reject() : resolve())
    probe.onerror = reject
    probe.src = 'data:' + mimeType + ';base64,' + data
  })
}

// The draft is stored and shown again with every letter typed, so a heavy picture would slow typing.
const HEAVY = 1024 * 1024
async function picture(file: File, mimeType: NotePicture['mimeType']) {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  try {
    if (file.size > HEAVY) {
      const canvas = new OffscreenCanvas(width, height)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
      if (blob.type === 'image/webp' && blob.size < file.size)
        return { blob, mimeType: blob.type, width, height } as const
    }
    return { blob: file, mimeType, width, height }
  } finally {
    bitmap.close()
  }
}

/** Reads what fits into the note. `problem` names the last file that did not. */
export async function readFiles(list: File[], room: Room): Promise<Read> {
  const value = { files: [] as NoteFile[], recordings: [] as AudioClip[] }
  let problem: FileProblem | undefined
  for (const file of list) {
    const header = new Uint8Array(await file.slice(0, 64).arrayBuffer())
    const image = imageType(header)
    const sound = audioType(header)
    try {
      if (image) {
        if (value.files.length >= room.files) problem = 'editor.fileCount'
        else {
          const { blob, ...rest } = await picture(file, image)
          if (blob.size > MAX_FILE_BYTES) problem = 'editor.imageSize'
          else value.files.push({ name: file.name.slice(-120), data: await base64(blob), ...rest })
        }
      } else if (sound) {
        if (value.recordings.length >= room.recordings) problem = 'editor.audioCount'
        else if (file.size > MAX_AUDIO_BYTES) problem = 'editor.audioSize'
        else {
          const audio = { mimeType: sound, data: await base64(file) }
          await playable(audio)
          value.recordings.push(audio)
        }
      } else problem = 'editor.fileError'
    } catch {
      problem = image ? 'editor.fileError' : 'editor.audioError'
    }
  }
  return { value, problem }
}

async function readFragment(html: string, room: Room): Promise<Read> {
  if (!room.files) return { value: { files: [] }, problem: 'editor.fileCount' }
  try {
    return { value: { files: [await readLayers(html)] } }
  } catch {
    return { value: { files: [] }, problem: 'editor.layersError' }
  }
}

/** What to attach from the clipboard, if anything. Everything else is pasted as text. */
export function pasted(data: DataTransfer | null): Reading | undefined {
  if (!data) return
  const html = data.getData('text/html')
  if (hasLayers(html)) return (room) => readFragment(html, room)
  // A table or a document is copied with its picture, but the text is what is wanted.
  if (data.getData('text/plain').trim()) return
  const list = [...data.files].filter((file) => file.type.startsWith('image/'))
  if (list.length) return (room) => readFiles(list, room)
}

function size(file: NoteFile) {
  if (!('layers' in file)) return file.width + '×' + file.height
  const { count, total } = file
  return count < total ? t('editor.layersCut', { count, total }) : t('editor.layers', { total })
}

export function attachedFiles({ files, busy }: EditorState, remove: (index: number) => void) {
  if (!files.length) return nothing
  return html`<ul class="files" aria-label=${t('editor.files')}>
    ${files.map((file, index) => {
      const { name } = file
      const label = t('editor.removeFile', { name })
      return html`<li class="row">
        ${
          'layers' in file
            ? html`<span class="fragment">${icon(figmaIcon)}</span>`
            : html`<img src=${`data:${file.mimeType};base64,${file.data}`} alt="" />`
        }
        <span class="grow clip" title=${name}>${name}</span>
        <small>${size(file)}</small>
        <button
          type="button"
          class="icon-button"
          data-action="removeFile"
          data-value=${index}
          aria-label=${label}
          title=${label}
          ?disabled=${busy}
          @click=${() => remove(index)}
        >
          ${icon(X)}
        </button>
      </li>`
    })}
  </ul>`
}
