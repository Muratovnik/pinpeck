import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { respond, route } from '#src/service/routes.ts'
import { Store } from '#src/service/store.ts'
import type { Draft } from '#src/editor/drafts.ts'
import { firstOf } from '#src/model/moments.ts'
import type { Moment, Note } from '#src/model/note.ts'

export const storage = await import('#src/bridge/storage.ts')

// A second connection to the extension database, the way another worker sees it.
export const database = () => openDB('pinpeck')

export async function reset() {
  const db = await database()
  for (const name of db.objectStoreNames) await db.clear(name)
  db.close()
}

// The real service behind the network boundary. `online` and `replies` model a
// stopped server and an answer lost after the server has already stored the note.
export function server() {
  const store = new Store(':memory:')
  const state = { store, online: true, replies: true, writes: 0, received: async () => {} }
  async function fetch(input: string | URL | Request, init: RequestInit = {}) {
    if (!state.online) throw new TypeError('Failed to fetch')
    const tag = new Headers(init.headers).get('if-match') ?? undefined
    if (init.method) state.writes++
    const { status, json } = await respond(() =>
      route(store, init.method ?? 'GET', new URL(String(input)), tag, async () => String(init.body)),
    )
    await state.received()
    if (!state.replies) throw new TypeError('Failed to fetch')
    return new Response(json, { status })
  }
  return { state, fetch }
}

const box = { x: 0, y: 0, w: 10, h: 10 }
/** One transparent pixel. */
export const mockup = {
  name: 'mockup.png',
  mimeType: 'image/png',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  width: 1,
  height: 1,
} as const
const wav = Buffer.from('RIFF\x04\x00\x00\x00WAVEfmt ', 'latin1').toString('base64')

export const note = (id: string, change: Partial<Note> = {}): Note => ({
  id,
  page: 'https://example.test/' + id,
  title: 'Example',
  created: '2026-01-01T12:00:00.000Z',
  updated: '2026-01-01T12:00:00.000Z',
  comment: 'first',
  bounds: box,
  subjects: [{ ref: 1, label: 'Button', tag: 'button', selector: '#go', box, purpose: 'change' }],
  viewport: box,
  details: '',
  pictures: [{ view: 'close', url: 'data:image/webp;base64,YWJj', width: 10, height: 10 }],
  markup: { frames: [{ view: 'close', area: box }], pins: [], baseDetails: '' },
  audio: { mimeType: 'audio/wav', data: wav },
  resolved: false,
  ...change,
})

/** What this note shows, as a later moment that came back from a record. */
export const moment = (shown: Note): Moment => JSON.parse(JSON.stringify(firstOf(shown)))

export const draft = (page: string, comment: string, change: Partial<Draft> = {}): Draft => ({
  page,
  comment,
  shot: 'off',
  restricted: false,
  selection: { bounds: null, outlines: [], subjects: [] },
  ...change,
})

/** A picture of this size as far as its first bytes tell. `bytes` more follow, and `name` keeps two apart. */
export function png(width: number, height: number, name = '', bytes = 300) {
  const header = Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000080200000000000000', 'hex')
  header.writeUInt32BE(width, 16)
  header.writeUInt32BE(height, 20)
  return (
    'data:image/png;base64,' +
    Buffer.concat([header, Buffer.alloc(bytes), Buffer.from(name)]).toString('base64')
  )
}
/** The same picture in a smaller file. */
export const small = (width: number, height: number, name = '') => png(width, height, name, 3)
