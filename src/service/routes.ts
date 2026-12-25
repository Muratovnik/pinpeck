import { ZodError } from 'zod'
import { type Store, Failure, id, noteSchema, page, project, smaller, updated } from '#src/service/store.ts'

export async function route(
  store: Store,
  method: string | undefined,
  url: URL,
  tag: string | undefined,
  body: () => Promise<string>,
) {
  if (method === 'GET') {
    if (url.pathname === '/ready') return { ready: true }
    if (url.pathname === '/notes') {
      if (url.searchParams.has('page')) return store.entries(page.parse(url.searchParams.get('page')))
      return store.summaries(project.parse(url.searchParams.get('project')))
    }
    if (url.pathname === '/unpacked') return store.unpacked()
  }
  const match = /^\/(notes|unpacked)\/([^/]+)$/.exec(url.pathname)
  if (!match) throw new Failure(404)
  const noteId = id.parse(match[2])
  const packing = match[1] === 'unpacked'
  if (method === 'GET' && !packing) return store.get(noteId)
  const ifMatch = tag === undefined ? undefined : updated.parse(/^"([^"]+)"$/.exec(tag)?.[1])
  if (packing) {
    if (method !== 'PUT') throw new Failure(404)
    const { images } = smaller.parse(JSON.parse(await body()))
    return store.pack({ id: noteId, updated: updated.parse(ifMatch) }, images)
  }
  if (method === 'DELETE')
    return store.save({ id: noteId, updated: updated.parse(url.searchParams.get('updated')), ifMatch })
  if (method !== 'PUT') throw new Failure(404)
  const note = noteSchema.parse(JSON.parse(await body()))
  if (note.id !== noteId) throw new Failure(400)
  return store.save({ id: noteId, updated: note.updated, ifMatch }, note)
}

// Messages of other errors can quote the note, so only database messages are printed whole.
function report(error: unknown) {
  if (!(error instanceof Error)) return console.error('Pinpeck: internal error')
  const { name, message, stack = '', code } = error as NodeJS.ErrnoException
  const cause = [name, code, code === 'ERR_SQLITE_ERROR' && message].filter(Boolean).join(' · ')
  const frames = stack.split('\n').filter((line) => /^ +at /.test(line))
  console.error(['Pinpeck: internal error · ' + cause, ...frames].join('\n'))
}

export async function respond(operation: () => Promise<unknown>) {
  try {
    return { status: 200, json: JSON.stringify(await operation()) }
  } catch (error) {
    const status =
      error instanceof Failure
        ? error.status
        : error instanceof ZodError || error instanceof SyntaxError
          ? 400
          : 500
    if (status === 500) report(error)
    return {
      status,
      json: JSON.stringify({ error: error instanceof Failure ? error.message : 'Request failed' }),
    }
  }
}
