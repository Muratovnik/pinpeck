import metadata from '#package' with { type: 'json' }
import { once } from 'node:events'
import { z } from 'zod'
import { MAX_BODY, type NativeReply, type NativeRequest } from '#src/model/native.ts'
import { respond, route } from '#src/service/routes.ts'
import { Failure, type Store } from '#src/service/store.ts'

const request = z.strictObject({
  id: z.int(),
  method: z.enum(['GET', 'PUT', 'DELETE']),
  path: z.string().startsWith('/'),
  ifMatch: z.string().optional(),
  body: z.string().optional(),
}) satisfies z.ZodType<NativeRequest>

const MAX_FRAME = 64 * 1024 * 1024
const SLICE = 700 * 1024

async function* messages() {
  const header = Buffer.alloc(4)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let target: Buffer = header
  let filled = 0
  for await (const input of process.stdin) {
    let offset = 0
    while (offset < input.length) {
      const copied = input.copy(target, filled, offset)
      offset += copied
      filled += copied
      if (filled < target.length) continue
      filled = 0
      if (target === header) {
        const size = header.readUInt32LE()
        if (!size || size > MAX_FRAME) throw new Error('Invalid native message length')
        target = Buffer.allocUnsafe(size)
      } else {
        yield JSON.parse(decoder.decode(target)) as unknown
        target = header
      }
    }
  }
  if (filled || target !== header) throw new Error('Truncated native message')
}

async function send(message: NativeReply | { ready: true; version: string }) {
  const data = Buffer.from(JSON.stringify(message))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(data.length)
  if (!process.stdout.write(Buffer.concat([header, data]))) await once(process.stdout, 'drain')
}

export async function nativeHost(store: Store) {
  await send({ ready: true, version: metadata.version })
  for await (const message of messages()) {
    const { id } = z.object({ id: z.int() }).parse(message)
    const { status, json } = await respond(async () => {
      const { method, path, ifMatch, body = '' } = request.parse(message)
      const url = URL.parse(path, 'http://localhost')
      if (!url || url.origin !== 'http://localhost') throw new Failure(400)
      return route(store, method, url, ifMatch, async () => {
        if (Buffer.byteLength(body) > MAX_BODY) throw new Failure(413)
        return body
      })
    })
    const data = Buffer.from(json)
    for (let start = 0; start < data.length; start += SLICE) {
      const end = start + SLICE
      await send({ id, status, chunk: data.toString('base64', start, end), done: end >= data.length })
    }
  }
}
