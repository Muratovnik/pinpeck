import { BridgeError, refused } from '#src/bridge/errors.ts'
import { host, nativeMode } from '#src/bridge/native.ts'
import { entry, type Entry, type Listing, type Note } from '#src/model/note.ts'

declare const __PINPECK_PORT__: number
const port = typeof __PINPECK_PORT__ === 'number' ? __PINPECK_PORT__ : 43317

export type Change = { id: string; updated: string; note: Note | null; base?: string; failed?: boolean }
export type Request = (path: string, init?: RequestInit) => Promise<unknown>

export { entry }

export function listing({
  id,
  page,
  title,
  comment,
  resolved,
  updated,
  views,
  subjects,
  hasAudio,
  audioCount,
  fileCount,
  momentCount,
  spoken,
  reply,
}: Entry): Listing {
  return {
    id,
    page,
    title,
    comment,
    resolved,
    updated,
    views,
    label: subjects[0]?.label ?? '',
    ...(hasAudio && { hasAudio }),
    ...(audioCount && { audioCount }),
    ...(fileCount && { fileCount }),
    ...(momentCount && { momentCount }),
    ...(spoken && { spoken }),
    ...(reply?.text && { reply }),
  }
}

export function merge(page: string, remote: Listing[], pending: Change[]) {
  const project = new URL(page).origin
  const rows = new Map(remote.filter((e) => new URL(e.page).origin === project).map((e) => [e.id, e]))
  for (const { id, note, failed } of pending) {
    if (note && new URL(note.page).origin === project)
      rows.set(id, { ...listing(entry(note)), pending: true, failed })
    else rows.delete(id)
  }
  return [...rows.values()].sort((a, b) => b.updated.localeCompare(a.updated))
}

// Key order and absent fields differ between a local note and its stored copy.
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b
  const left = new Map(Object.entries(a))
  const right = new Map(Object.entries(b))
  return [...new Set([...left.keys(), ...right.keys()])].every((key) => same(left.get(key), right.get(key)))
}

// The answer to an earlier attempt may have been lost, and an agent may have
// resolved the note since. Every accepted change moves `updated` forward, so an
// older server revision proves that this edit never arrived.
async function acceptedAs(note: Note, request: Request, path: string) {
  const stored = (await request(path)) as Note | undefined
  if (stored?.id !== note.id || stored.updated <= note.updated) return
  const { updated, resolved, reply } = stored
  return same({ ...note, updated, resolved, reply }, stored) ? stored : undefined
}

export async function deliver(
  change: Change,
  request: Request,
  acknowledge: (change: Change, stored?: Note) => Promise<boolean>,
) {
  const { id, updated, note, base } = change
  const path = '/notes/' + encodeURIComponent(id)
  const headers = new Headers()
  if (base) headers.set('If-Match', JSON.stringify(base))
  let result: unknown
  try {
    if (note) headers.set('Content-Type', 'application/json')
    result = note
      ? await request(path, {
          method: 'PUT',
          headers,
          body: JSON.stringify(note),
        })
      : await request(path + '?updated=' + encodeURIComponent(updated), { method: 'DELETE', headers })
  } catch (error) {
    if (error instanceof BridgeError && [400, 409, 413].includes(error.status ?? 0)) {
      if (error.status !== 409) throw error
      if (!note) throw new BridgeError('outdated')
      try {
        const stored = await acceptedAs(note, request, path)
        if (stored) return acknowledge(change, stored)
      } catch (failure) {
        // Without the stored note the conflict is undecided. Ask again later.
        if (!(failure instanceof BridgeError && failure.status === 404)) return false
      }
      throw new BridgeError('outdated')
    }
    return false
  }
  if (
    !result ||
    typeof result !== 'object' ||
    !('id' in result) ||
    !('updated' in result) ||
    result.id !== id ||
    result.updated !== updated
  )
    return false
  return acknowledge(change)
}

export async function requestLocal(token: string, path: string, init?: RequestInit) {
  if (nativeMode) return host.request(path, init)
  if (!token) throw new BridgeError('notPaired')
  const headers = new Headers(init?.headers)
  headers.set('Authorization', 'Bearer ' + token)
  const response = await fetch('http://127.0.0.1:' + port + path, {
    ...init,
    headers,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw refused(response.status)
  return response.json()
}
