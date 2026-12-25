import * as storage from '#src/bridge/storage.ts'
import type { AudioClip } from '#src/model/audio.ts'
import type { Note } from '#src/model/note.ts'
import type { Place } from '#src/model/place.ts'
import { clipKey, clipsOf, wordsOf, type Words } from '#src/model/words.ts'
import { writtenDown } from '#src/voice/worker.ts'

/** What was left when a note was saved: recordings to write down and the draft it came from. */
export type Unfinished = { place: Place; clips: AudioClip[] }

/** Brings the last words into a note that has been saved. Its page may be gone by now. */
export async function finish({ id, words: before = {} }: Note, { place, clips }: Unfinished) {
  await storage.forget(place)
  const texts: Words = {}
  for (const clip of clips) texts[clipKey(clip)] = await writtenDown(clip).catch(() => '')
  // Another change can come between the reading and the writing.
  for (let attempt = 0; attempt < 3; attempt++) {
    const note = await storage.load(id).catch(() => undefined)
    if (!note) return
    const own = Object.entries(texts).filter(([key, text]) => text && note.words?.[key] === before[key])
    const words = wordsOf(clipsOf(note), { ...note.words, ...Object.fromEntries(own) })
    if (JSON.stringify(words) === JSON.stringify(note.words)) return
    const updated = new Date(Math.max(Date.now(), Date.parse(note.updated) + 1)).toISOString()
    const saved = await storage.save({ ...note, words, updated }, note.updated).then(
      () => true,
      () => false,
    )
    if (saved) return
  }
}
