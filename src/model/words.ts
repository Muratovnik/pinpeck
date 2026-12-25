import { recordingsOf, type AudioClip, type Recordings } from '#src/model/audio.ts'

/**
 * What was said in the recordings of a note, those of its pins and of its later moments included.
 * A text is found by the sound itself, so it follows a recording that moves or loses its neighbours,
 * and a change of the note cannot mix them up.
 */
export type Words = Record<string, string>

/** An audio file of the greatest size can hold 45 minutes of speech. */
export const MAX_WORDS = 60_000

const keys = new WeakMap<AudioClip, string>()
/** The FNV-1a hash of the sound with its length. */
export function clipKey(clip: AudioClip) {
  const known = keys.get(clip)
  if (known) return known
  const { data } = clip
  let n = 0x811c9dc5
  for (let i = 0; i < data.length; i++) n = Math.imul(n ^ data.charCodeAt(i), 0x01000193)
  const key = data.length.toString(36) + '-' + (n >>> 0).toString(36)
  keys.set(clip, key)
  return key
}

type Pinned = { markup?: { pins: Recordings[] } }
type Recorded = { audio?: AudioClip | null; moreAudio?: AudioClip[]; moments?: Pinned[] } & Pinned

const pinned = ({ markup }: Pinned) => (markup?.pins ?? []).flatMap(recordingsOf)
export const clipsOf = ({ audio, moreAudio, moments = [], markup }: Recorded): AudioClip[] => [
  ...recordingsOf({ audio: audio ?? undefined, moreAudio }),
  ...pinned({ markup }),
  ...moments.flatMap(pinned),
]

/** The texts of these recordings and no others, or nothing when they have none. */
export function wordsOf(clips: AudioClip[], words: Words = {}): Words | undefined {
  const own = clips.flatMap((clip) => {
    const key = clipKey(clip)
    return words[key] ? [[key, words[key]] as const] : []
  })
  return own.length ? Object.fromEntries(own) : undefined
}

/** The texts in the order of the recordings, with an empty one for a recording without a text. */
export const textsOf = (clips: AudioClip[], words: Words = {}) =>
  clips.map((clip) => words[clipKey(clip)] ?? '')
/** One text for all these recordings, as a list shows it. */
export const spokenIn = (clips: AudioClip[], words?: Words) =>
  textsOf(clips, words).filter(Boolean).join('\n')
