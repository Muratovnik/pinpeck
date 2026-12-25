import type { AudioClip } from '#src/model/audio.ts'

export const VOICE_SECONDS = 300
/** `writing`: the last words are still to come. */
export type Recorded = { clip: AudioClip; lost?: boolean; writing?: true }
/** What was said so far, or that it will not be written down. */
export type WordsEvent = { words: string; done?: true } | { unwritten: string }
export type VoiceEvent =
  | { recording: true }
  | { paused: boolean }
  | Recorded
  | { error: string }
  | { cancelled: true }
  | WordsEvent

/** What the background worker asks of the offscreen document. An `id` stands for one recording. */
export type HostCommand =
  | { id: string; record: { deviceId?: string; write: boolean } }
  | { id: string; press: 'start' | 'stop' | 'pause' | 'resume' }
  | { id: string; write: AudioClip }
  | { id: string; drop: true }
  | { model: 'fetch' | 'remove' }
/** `idle` lets the worker close the document, and `prompt` asks for access to the microphone. */
export type HostEvent =
  | { id: string; event: VoiceEvent | 'prompt' }
  | { model: { done: number; total: number } | { ready: true } | { failed: string } }
  | 'alive'
  | 'idle'

export async function microphonePreference() {
  const { microphone } = await chrome.storage.local.get<{ microphone?: { id: string; label: string } }>(
    'microphone',
  )
  return microphone
}

export function openMicrophone(id?: string) {
  return navigator.mediaDevices.getUserMedia({
    video: false,
    audio: { channelCount: 1, ...(id && { deviceId: { exact: id } }) },
  })
}
