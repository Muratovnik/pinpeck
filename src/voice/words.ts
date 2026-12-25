import type { AudioClip } from '#src/model/audio.ts'
import { speechState, writes } from '#src/model/speech.ts'
import { clipKey, MAX_WORDS, wordsOf, type Words } from '#src/model/words.ts'
import { writeDown } from '#src/voice/client.ts'

/** What was said in a recording. The user corrects it once it is no longer being written. */
export type Spoken = { text: string; state?: 'writing' | 'failed' }
export type SpokenWords = Record<string, Spoken>

/** The texts of the recordings that an editor has open, by the sound, with those of the pins. */
export function spokenWords(changed: () => void) {
  let all: SpokenWords = {}
  const listeners = new Set([changed])
  let closed = false
  const writing = new Map<string, { cancel(): void; end: Promise<void> }>()

  function set(key: string, spoken: Spoken) {
    if (closed) return
    all = { ...all, [key]: spoken }
    for (const listener of listeners) listener()
  }
  /** Shows the words of a recording as they come. `finish` waits for the last ones. */
  function follow(clip: AudioClip, start: (said: (text: string) => void) => Writing, text = '') {
    const key = clipKey(clip)
    const { written, cancel } = start((text) => {
      if (writing.get(key) === own) set(key, { text, state: 'writing' })
    })
    const finish = (spoken: () => Spoken) => {
      // What was unfinished when the editor closed is left to the worker.
      if (closed || writing.get(key) !== own) return
      writing.delete(key)
      set(key, spoken())
    }
    const end = written.then(
      (text) => finish(() => ({ text })),
      () => finish(() => ({ text: all[key]?.text ?? '', state: 'failed' })),
    )
    const own = { cancel, end }
    writing.set(key, own)
    set(key, { text, state: 'writing' })
  }
  function write(clip: AudioClip) {
    if (!writing.has(clipKey(clip))) follow(clip, (said) => writeDown(clip, said), all[clipKey(clip)]?.text)
  }
  return {
    get all() {
      return all
    },
    /** Those of these recordings whose last words are still to come. */
    unfinished: (clips: AudioClip[]) => clips.filter((clip) => writing.has(clipKey(clip))),
    follow,
    write,
    /** Recordings that have come from elsewhere, if the user wants them in writing at all. */
    async writeNew(clips: AudioClip[]) {
      if (!clips.length || !writes(await speechState())) return
      for (const clip of clips) if (!all[clipKey(clip)] && !closed) write(clip)
    },
    edit: (key: string, text: string) => {
      if (!writing.has(key)) set(key, { text })
    },
    /** Adds the texts of a note or a draft. */
    load(words: Words = {}) {
      all = { ...all, ...Object.fromEntries(Object.entries(words).map(([key, text]) => [key, { text }])) }
    },
    /** Goes on with the texts of another editor, which has stopped waiting for the unfinished ones. */
    adopt(words: SpokenWords) {
      all = Object.fromEntries(Object.entries(words).filter(([, { state }]) => state !== 'writing'))
    },
    /** The texts of these recordings as far as they are known, for a note. */
    of: (clips: AudioClip[]) =>
      wordsOf(
        clips,
        Object.fromEntries(
          Object.entries(all).map(([key, { text }]) => [key, text.trim().slice(0, MAX_WORDS)]),
        ),
      ),
    /** The same for a draft. An empty one says that no words were heard, and none that it was not read. */
    finished(clips: AudioClip[]): Words | undefined {
      const known = clips.map(clipKey).flatMap((key) => {
        const { text, state } = all[key] ?? { text: '', state: 'failed' }
        return state === 'writing' || (state && !text) ? [] : [[key, text] as const]
      })
      return known.length ? Object.fromEntries(known) : undefined
    },
    listen(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Waits for the last words of these recordings, but not after this signal. */
    async settled(clips: AudioClip[], signal: AbortSignal) {
      const ends = clips.map((clip) => writing.get(clipKey(clip))?.end)
      const stopped = new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      if (!signal.aborted) await Promise.race([Promise.all(ends), stopped])
    },
    /** For another note. */
    clear() {
      const own = [...writing.values()]
      writing.clear()
      all = {}
      for (const { cancel } of own) cancel()
    },
    destroy() {
      closed = true
      listeners.clear()
      for (const { cancel } of writing.values()) cancel()
    },
  }
}
export type Writing = { written: Promise<string>; cancel(): void }
