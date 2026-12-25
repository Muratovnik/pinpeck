import { BridgeError } from '#src/bridge/errors.ts'
import { nativeMode } from '#src/bridge/native.ts'
import type { Draft, StoredDraft } from '#src/editor/drafts.ts'
import { draftKeys, type Place } from '#src/model/place.ts'
import { openDB, type DBSchema } from 'idb'
import type { Encode } from '#src/bridge/lossless.ts'
import {
  withSmaller,
  type Entry,
  type Listing,
  type ListSource,
  type Note,
  type PageNote,
  type Smaller,
} from '#src/model/note.ts'
import { asRecordings, recordingsOf, type AudioClip } from '#src/model/audio.ts'
import type { Settings } from '#src/editor/state.ts'
import { selection } from '#src/ui/palette.ts'
import { browserShortcuts } from '#src/ui/shortcuts.ts'
import { deliver, entry, listing, merge, requestLocal, type Change } from '#src/bridge/delivery.ts'

type StoredSettings = Settings & { customAccent?: boolean }
// `owner` is the document that wrote the draft last.
type SavedDraft = StoredDraft & { owner?: string }

interface Store extends DBSchema {
  settings: { key: string; value: StoredSettings }
  drafts: { key: string; value: SavedDraft }
  pairing: { key: string; value: string }
  pending: { key: string; value: Change }
  cache: { key: string; value: Note; indexes: { page: string } }
}

const db = openDB<Store>('pinpeck', 1, {
  upgrade(store) {
    store.createObjectStore('settings')
    store.createObjectStore('drafts')
    store.createObjectStore('pairing')
    store.createObjectStore('pending')
    store.createObjectStore('cache').createIndex('page', 'page')
  },
})
function editorSettings(stored?: StoredSettings): Settings {
  const { placement = 'float', shots = 'off' } = stored ?? {}
  return {
    placement,
    floatPosition: stored?.floatPosition,
    commentInPanel: stored?.commentInPanel,
    fitOnResize: stored?.fitOnResize !== false,
    shots,
    // Whoever has not chosen a color follows the default one.
    accent: stored?.customAccent ? stored.accent : selection,
    language: stored?.language === 'ru' ? 'ru' : 'en',
  }
}
const token = async () => (nativeMode ? '' : ((await (await db).get('pairing', 'token')) ?? ''))

export async function preferences() {
  const saved = editorSettings(await (await db).get('settings', 'editor'))
  const { placement } = await chrome.storage.local.get('placement')
  return {
    ...saved,
    placement: placement ?? saved.placement,
    paired: nativeMode || !!(await token()),
    native: nativeMode,
    ...(await browserShortcuts()),
  }
}

export async function settings(value: Partial<Settings>) {
  if (value.placement) await chrome.storage.local.set({ placement: value.placement })
  const tx = (await db).transaction('settings', 'readwrite')
  const updated = { ...editorSettings(await tx.store.get('editor')), ...value }
  await tx.store.put({ ...updated, customAccent: updated.accent !== selection }, 'editor')
  await tx.done
}

export async function pair(input: string) {
  if (nativeMode) throw new BridgeError('badRequest')
  const key = input.trim()
  const response = await requestLocal(key, '/ready')
  if (response?.ready !== true) throw new BridgeError('serverStarting')
  await (await db).put('pairing', key, 'token')
}

export async function draft(key: string): Promise<StoredDraft | undefined> {
  const stored = await (await db).get('drafts', key)
  if (!stored) return
  const { owner, ...draft } = stored
  return draft
}

export async function remember(key: string, value: Draft | null, base: string | null, owner?: string) {
  const tx = (await db).transaction('drafts', 'readwrite')
  const current = await tx.store.get(key)
  if ((current?.revision ?? null) !== base) return false
  if (!value) {
    await tx.store.delete(key)
    await tx.done
    return null
  }
  const revision = crypto.randomUUID()
  const {
    page,
    comment,
    audio,
    moreAudio,
    files,
    shot,
    restricted,
    masked,
    editId,
    editRevision,
    preservePictures,
    pictured,
    selection,
    moments,
    at,
    steps,
    edits,
    words,
  } = value
  await tx.store.put(
    {
      revision,
      page,
      comment,
      audio,
      moreAudio,
      files,
      shot,
      restricted,
      masked,
      editId,
      editRevision,
      preservePictures,
      pictured,
      selection,
      ...(edits && { edits }),
      moments,
      at,
      ...(steps && { steps }),
      ...(words && { words }),
      owner,
    },
    key,
  )
  await tx.done
  return revision
}

/** Drops the draft of a note that has been saved. Its page may be gone and cannot do that. */
export async function forget({ page, revision }: Place) {
  const tx = (await db).transaction('drafts', 'readwrite')
  for (const key of draftKeys(page)) {
    const draft = await tx.store.get(key)
    if (draft && draft.revision === revision) await tx.store.delete(key)
  }
  await tx.done
}

// The page was unloaded during a recording, so its editor could not store the result.
// It goes to the draft of that editor or to a free place, never into another tab's draft.
export async function keepRecording({ page, revision }: Place, clip: AudioClip, owner?: string) {
  const tx = (await db).transaction('drafts', 'readwrite')
  const found = await Promise.all(
    draftKeys(page).map(async (key) => ({ key, draft: await tx.store.get(key) })),
  )
  const mine = found.find(
    ({ draft }) => draft && ((owner && draft.owner === owner) || (revision && draft.revision === revision)),
  )
  const place = mine ?? found.find(({ draft }) => !draft)
  if (place) {
    const draft: Omit<SavedDraft, 'revision'> = place.draft ?? {
      page,
      comment: '',
      shot: 'off',
      restricted: false,
      selection: { outlines: [], subjects: [], bounds: null },
    }
    const recordings = asRecordings([...recordingsOf({ ...draft, audio: draft.audio ?? undefined }), clip])
    await tx.store.put({ ...draft, ...recordings, owner, revision: crypto.randomUUID() }, place.key)
  }
  await tx.done
}

// The server may finish an old request after another edit has been queued.
async function acknowledge({ id, updated }: Change, stored?: Note) {
  const tx = (await db).transaction(['pending', 'cache'], 'readwrite')
  const current = await tx.objectStore('pending').get(id)
  if (current?.updated !== updated) return false
  await tx.objectStore('pending').delete(id)
  if (stored) await tx.objectStore('cache').put(stored, stored.id)
  await tx.done
  return true
}

async function send(change: Change) {
  const key = await token()
  return deliver(change, (path, init) => requestLocal(key, path, init), acknowledge)
}

export async function sync() {
  if (!nativeMode && !(await token())) throw new BridgeError('notPaired')
  const store = await db
  const ids = await store.getAllKeys('pending')
  let failed = false
  for (const id of ids) {
    await navigator.locks.request('note-' + id, async () => {
      const change = await store.get('pending', id)
      if (!change || change.failed) return
      try {
        if (!(await send(change))) failed = true
      } catch (error) {
        if (!(error instanceof BridgeError)) throw error
        // A rejected offline edit must not mask or resurrect the remote note.
        // Keep its bytes as a visible local copy until the user edits or deletes it.
        const tx = store.transaction(['pending', 'cache'], 'readwrite')
        await tx.objectStore('pending').delete(id)
        await tx.objectStore('cache').delete(id)
        const { note } = change
        if (note) {
          const copy = { ...note, id: crypto.randomUUID(), resolved: false }
          await tx
            .objectStore('pending')
            .put({ id: copy.id, updated: copy.updated, note: copy, failed: true }, copy.id)
          await tx.objectStore('cache').put(copy, copy.id)
        }
        await tx.done
        failed = true
      }
    })
  }
  if (failed) throw new BridgeError('pending')
  return ids.length
}

async function write(id: string, note: Note | null, base?: string) {
  return navigator.locks.request('note-' + id, async () => {
    const store = await db
    const tx = store.transaction(['pending', 'cache'], 'readwrite')
    const pending = tx.objectStore('pending')
    const cache = tx.objectStore('cache')
    const previous = await pending.get(id)
    const last = await cache.get(id)
    if (
      (base && last && last.updated !== base) ||
      (previous && (!previous.note || previous.updated !== base))
    )
      throw new BridgeError('outdated')
    const updated =
      note?.updated ?? new Date(Math.max(Date.now(), base ? Date.parse(base) + 1 : 0)).toISOString()
    const change = { id, updated, note, base: previous ? previous.base : base }
    if (!note && previous?.failed) await pending.delete(id)
    else await pending.put(change, id)
    if (note) await cache.put(note, note.id)
    else await cache.delete(id)
    await tx.done
    if (!note && previous?.failed) return true
    try {
      return await send(change)
    } catch (error) {
      if (!(error instanceof BridgeError)) throw error
      // The editor still holds this draft. Restore the last accepted local state
      // instead of retrying an invalid request on every alarm.
      const rollback = store.transaction(['pending', 'cache'], 'readwrite')
      if (previous) await rollback.objectStore('pending').put(previous, id)
      else await rollback.objectStore('pending').delete(id)
      if (last) await rollback.objectStore('cache').put(last, last.id)
      else await rollback.objectStore('cache').delete(id)
      await rollback.done
      throw error
    }
  })
}

export const save = (note: Note, base?: string) => write(note.id, note, base)
export const remove = (id: string, base: string) => write(id, null, base)

// Keep the durable queue, drafts and server history outside the cache policy.
// Check pending in the same transaction so an edit racing a response wins.
async function pruneSynced(ids: string[], before: number) {
  if (!ids.length) return
  const tx = (await db).transaction(['cache', 'pending'], 'readwrite')
  const cache = tx.objectStore('cache')
  for (const id of ids) {
    const note = await cache.get(id)
    if (note && Date.parse(note.updated) < before && !(await tx.objectStore('pending').getKey(id))) {
      await cache.delete(id)
    }
  }
  await tx.done
}

export async function pruneCache() {
  const store = await db
  const cutoff = Date.now() - 7 * 86400000
  // Only keep keys in memory between transactions. A cached note can contain
  // two large images, and a long read/write transaction would delay saves.
  const ids = await store.getAllKeys('cache')
  for (let i = 0; i < ids.length; i += 10) await pruneSynced(ids.slice(i, i + 10), cutoff)
}

function projectRange(project: string) {
  return IDBKeyRange.bound(project + '/', project + '/\uffff')
}

async function queuedChanges(relevant: Set<string>) {
  // Never deserialize a different site's queued images just to display a count.
  // A queued deletion has no cache entry, but may still be in the server response.
  const tx = (await db).transaction('pending')
  const pending = (await tx.store.getAllKeys()).filter((id) => relevant.has(id))
  const queued = await Promise.all(pending.map((id) => tx.store.get(id)))
  return queued.filter((change) => change !== undefined)
}

export async function cachedOpenCount(project: string, snapshot?: string[]) {
  const store = await db
  const range = projectRange(project)
  const open = new Set(snapshot)
  const ids = await store.getAllKeysFromIndex('cache', 'page', range)
  if (!snapshot) {
    let cursor = await store.transaction('cache').store.index('page').openCursor(range)
    while (cursor) {
      if (!cursor.value.resolved) open.add(cursor.value.id)
      cursor = await cursor.continue()
    }
  }
  for (const { id, note } of await queuedChanges(new Set([...ids, ...open]))) {
    if (note && !note.resolved && new URL(note.page).origin === project) open.add(id)
    else open.delete(id)
  }
  return open.size
}

export async function list(page: string) {
  const store = await db
  const project = new URL(page).origin
  const requested = Date.now()
  const key = await token()
  let rows: Listing[] | undefined
  let local: ListSource | undefined
  try {
    rows = await requestLocal(key, '/notes?project=' + encodeURIComponent(project))
  } catch (error) {
    const refusal = error instanceof BridgeError ? error.key : undefined
    local = refusal === 'notPaired' || refusal === 'wrongKey' ? refusal : 'unreachable'
  }
  const range = projectRange(project)
  const available = rows ?? []
  if (!rows) {
    const tx = store.transaction('cache')
    let cursor = await tx.store.index('page').openCursor(range)
    while (cursor) {
      available.push(listing(entry(cursor.value)))
      cursor = await cursor.continue()
    }
  }
  const ids = await store.getAllKeysFromIndex('cache', 'page', range)
  if (rows) {
    const known = new Set(rows.map((row) => row.id))
    await pruneSynced(
      ids.filter((id) => !known.has(id)),
      requested,
    )
  }
  const relevant = new Set([...ids, ...available.map((row) => row.id)])
  return { notes: merge(page, available, await queuedChanges(relevant)), remote: !!rows, local }
}

/** Open notes about elements of one page, the newest first. */
export async function marks(page: string): Promise<PageNote[]> {
  const store = await db
  const key = await token()
  let entries: Entry[]
  try {
    entries = await requestLocal(key, '/notes?page=' + encodeURIComponent(page))
  } catch {
    entries = (await store.getAllFromIndex('cache', 'page', page)).map(entry)
  }
  const rows = new Map<string, Entry>(entries.map((row) => [row.id, row]))
  const ids = await store.getAllKeysFromIndex('cache', 'page', page)
  for (const { id, note } of await queuedChanges(new Set([...ids, ...rows.keys()])))
    if (note?.page === page) rows.set(id, entry(note))
    else rows.delete(id)
  return [...rows.values()]
    .filter(({ resolved, subjects }) => !resolved && subjects.length)
    .sort((a, b) => b.updated.localeCompare(a.updated))
    .map(({ id, comment, updated, subjects }) => ({
      id,
      comment,
      updated,
      subjects: subjects.map(({ selector, label, tag, mark }) => ({
        selector,
        label,
        tag,
        ...(mark && { mark }),
      })),
    }))
}

// The draft of an edit holds a fingerprint of the pictures the editor has loaded. It is stored a
// moment after the note is read.
const loaded = new Map<string, number>()
const DRAFTED = 60_000

/** The pictures of a note that is being edited or waits for the service stay as they are. */
async function held(id: string) {
  if (Date.now() - (loaded.get(id) ?? 0) < DRAFTED) return true
  const store = await db
  if (await store.getKey('pending', id)) return true
  return (await store.getAll('drafts')).some(({ editId }) => editId === id)
}

async function smallerImages(note: Note, encode: Encode) {
  const images: Smaller[] = []
  for (const [index, { pictures, markup }] of [note, ...(note.moments ?? [])].entries()) {
    const at = index ? { moment: index - 1 } : {}
    for (const { view, url, width, height } of pictures) {
      const picture = await encode({ url, width, height }, true)
      if (picture) images.push({ view, part: 'picture', url: picture, ...at })
      const under = markup?.frames.find((frame) => frame.view === view)?.background
      // The service takes back the picture under the pins only as PNG.
      const background = under && (await encode({ url: under, width, height }, false))
      if (background) images.push({ view, part: 'background', url: background, ...at })
    }
  }
  return images
}

/** Compress the pictures of a few notes the service names. */
export async function compress(encode: Encode, limit = 5) {
  const key = await token()
  const store = await db
  const found: Pick<Note, 'id' | 'updated'>[] = await requestLocal(key, '/unpacked')
  for (const { id, updated } of found) {
    if (!limit) return
    if (await held(id)) continue
    limit--
    try {
      const note: Note = await requestLocal(key, '/notes/' + encodeURIComponent(id))
      if (note.updated !== updated) continue
      const images = await smallerImages(note, encode)
      // Encoding is slow, so a save waits only for this exchange.
      await navigator.locks.request('note-' + id, async () => {
        if (await held(id)) return
        await requestLocal(key, '/unpacked/' + encodeURIComponent(id), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'If-Match': JSON.stringify(updated) },
          body: JSON.stringify({ images }),
        })
        const tx = store.transaction('cache', 'readwrite')
        const copy = await tx.store.get(id)
        if (images.length && copy?.updated === updated) await tx.store.put(withSmaller(copy, images), id)
        await tx.done
      })
    } catch (error) {
      // A refusal is about this note, changed or deleted meanwhile. No answer is about all of them.
      if (!(error instanceof BridgeError && error.status)) throw error
    }
  }
}

export async function load(id: string): Promise<Note> {
  loaded.set(id, Date.now())
  const store = await db
  const change = await store.get('pending', id)
  if (change) {
    if (!change.note) throw new BridgeError('deleted')
    return change.note
  }
  let note: Note
  const requested = Date.now()
  try {
    note = await requestLocal(await token(), '/notes/' + encodeURIComponent(id))
  } catch (error) {
    if (error instanceof BridgeError && error.status === 404) {
      await pruneSynced([id], requested)
      throw new BridgeError('deleted')
    }
    const last = await store.transaction('cache').store.get(id)
    if (last) return last
    throw error
  }
  if (note?.id !== id) throw new BridgeError('different')
  const tx = store.transaction(['pending', 'cache'], 'readwrite')
  const newer = await tx.objectStore('pending').get(id)
  if (newer?.note === null) throw new BridgeError('deleted')
  const last = await tx.objectStore('cache').get(id)
  if (!newer && (!last || last.updated < note.updated)) await tx.objectStore('cache').put(note, note.id)
  await tx.done
  return newer?.note ?? (last && last.updated > note.updated ? last : note)
}
