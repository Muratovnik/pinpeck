import type { AudioClip, Recordings } from '#src/model/audio.ts'
import type { Edit } from '#src/model/edits.ts'
import type { Moment, NoteFile, Shots, Step } from '#src/model/note.ts'
import { draftKeys, type Place } from '#src/model/place.ts'
import type { Words } from '#src/model/words.ts'
import type { Snapshot } from '#src/pick/types.ts'
export type Draft = Pick<Recordings, 'moreAudio'> & {
  /** Null when there is none, absent in a draft that says nothing about the recordings of its note. */
  audio?: AudioClip | null
  files?: NoteFile[]
  /** Absent when the moments hold them. */
  edits?: Edit[]
  page: string
  comment: string
  shot: Shots
  selection: Snapshot
  restricted: boolean
  // Its screenshot had a mask, which only a new one can have again.
  masked?: boolean
  editId?: string
  editRevision?: string
  preservePictures?: boolean
  // The pictures of the note as they were when its edit began.
  pictured?: string
  /** The finished moments of a note that has or awaits several, and the open one, which can be the next. */
  moments?: Moment[]
  at?: number
  /** What was done on the page on the way to the awaited moment. */
  steps?: Step[]
  /** The recordings in writing, those of the pins in the moments included. */
  words?: Words
}
export type StoredDraft = Draft & { revision: string }

// `separate`: the page's draft belongs to another tab, so this one has its own place.
// `full`: both places are taken, the text only lives in this tab.
// `kept`: another tab's draft was there instead of ours and was left alone.
type Written = 'saved' | 'separate' | 'full' | 'failed' | 'kept' | 'uncleared'

// Keys only: the background worker shares this module and has no translations.
export const draftNotices = {
  separate: 'app.draftSeparate',
  full: 'app.draftFull',
  failed: 'app.draftFailed',
  kept: 'app.draftKept',
  uncleared: 'app.draftUncleared',
} as const satisfies Record<Exclude<Written, 'saved'>, string>

// A successful write withdraws an earlier failure, but not a message about
// something else or the explanation of where the draft went.
export function draftStatus(
  status: string,
  result: Written,
  text: (key: (typeof draftNotices)[keyof typeof draftNotices]) => string,
) {
  if (result !== 'saved') return text(draftNotices[result])
  const { failed, full, uncleared } = draftNotices
  return [failed, full, uncleared].some((key) => text(key) === status) ? '' : status
}

// Different visits to the same URL share pending writes, even after the
// editor closes. A slow save on one card must not block opening another.
export function drafts(storage: {
  draft(key: string): Promise<StoredDraft | undefined>
  remember(key: string, value: Draft | null, base: string | null): Promise<string | null | false>
}) {
  const pending = new Map<string, Promise<void>>()
  // Where this tab keeps its draft of a page, and the revision it last saw there.
  const places = new Map<string, { key: string; revision: string }>()
  const failed = new Map<string, Draft | null>()
  function enqueue<T>(page: string, task: () => Promise<T>) {
    const result = (pending.get(page) ?? Promise.resolve()).then(task)
    const done = () => {
      if (pending.get(page) === tail) pending.delete(page)
    }
    const tail = result.then(done, done)
    pending.set(page, tail)
    return result
  }
  async function put(page: string, value: Draft | null): Promise<Written> {
    const place = places.get(page)
    const key = place?.key ?? page
    const revision = await storage.remember(key, value, place?.revision ?? null)
    if (revision) places.set(page, { key, revision })
    else places.delete(page)
    if (revision !== false) return 'saved'
    if (!value) return (await storage.draft(key)) ? 'kept' : 'saved'
    // Another tab saved, removed or replaced the draft. Only take a free place.
    for (const key of draftKeys(page)) {
      const revision = await storage.remember(key, value, null)
      if (!revision) continue
      places.set(page, { key, revision })
      return key === page ? 'saved' : 'separate'
    }
    return 'full'
  }
  async function write(page: string, value: Draft | null) {
    const result = await put(page, value).catch((): Written => (value ? 'failed' : 'uncleared'))
    if (result === 'full' || result === 'failed' || result === 'uncleared') failed.set(page, value)
    else failed.delete(page)
    return result
  }
  return {
    place: (page: string): Place => ({ page, revision: places.get(page)?.revision }),
    key: (page: string) => places.get(page)?.key,
    // With two drafts and neither known to this tab, `openSecond` decides which
    // one to continue. The other stays where it is.
    read(page: string, openSecond: (second: Draft, first: Draft) => boolean = () => true) {
      return enqueue(page, async () => {
        if (failed.has(page)) return { draft: structuredClone(failed.get(page)), failed: true }
        const [first, other] = await Promise.all(draftKeys(page).map((key) => storage.draft(key)))
        const [, second] = draftKeys(page)
        let key = places.get(page)?.key
        if (!first || !other) key = other ? second : page
        else key ??= openSecond(other, first) ? second : page
        const stored = key === page ? first : other
        if (!stored) {
          places.delete(page)
          return { draft: undefined, failed: false }
        }
        const { revision, ...draft } = stored
        places.set(page, { key, revision })
        return { draft, failed: false }
      })
    },
    remember(page: string, value: Draft | null) {
      const copy = structuredClone(value)
      return enqueue(page, () => write(page, copy))
    },
    save(page: string, submit: () => Promise<boolean>) {
      return enqueue(page, async () => {
        const synced = await submit()
        return { synced, cleanup: await write(page, null) }
      })
    },
  }
}
