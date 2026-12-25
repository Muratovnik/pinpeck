export type AudioClip = { mimeType: 'audio/mpeg' | 'audio/wav' | 'audio/webm' | 'audio/mp4'; data: string }

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024
/** Recordings in one place: a note or a comment on a screenshot. */
export const MAX_RECORDINGS = 4

/** `audio` is the first recording, and `moreAudio` has the others. */
export type Recordings = { audio?: AudioClip; moreAudio?: AudioClip[] }
export const recordingsOf = ({ audio, moreAudio = [] }: Recordings): AudioClip[] =>
  audio ? [audio, ...moreAudio] : moreAudio
export const asRecordings = ([audio, ...moreAudio]: AudioClip[]): Recordings => ({
  ...(audio && { audio }),
  ...(moreAudio.length && { moreAudio }),
})

export function audioType(bytes: Uint8Array): AudioClip['mimeType'] | undefined {
  const header = String.fromCharCode(...bytes.subarray(0, 64))
  if (bytes.length < 16 || bytes.length > MAX_AUDIO_BYTES) return
  if (header.startsWith('RIFF') && header.startsWith('WAVE', 8)) return 'audio/wav'
  if (header.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 0xe6) === 0xe2)) return 'audio/mpeg'
  if (header.startsWith('ftyp', 4)) return 'audio/mp4'
  if (header.startsWith('\x1a\x45\xdf\xa3') && header.includes('webm')) return 'audio/webm'
}
