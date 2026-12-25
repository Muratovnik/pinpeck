import { model, source, type Part } from '#src/speech/model.ts'

const store = 'speech-model'

/** The files of the model in the browser. Nothing is loaded from the network without `fetch`. */
export function modelFiles(files = model, from = source) {
  const parts = Object.keys(files) as Part[]
  const address = (part: Part) => from + files[part].name
  return {
    bytes: parts.reduce((sum, part) => sum + files[part].bytes, 0),
    async read(part: Part) {
      const found = await (await caches.open(store)).match(address(part))
      if (!found) throw new DOMException('', 'NotFoundError')
      return new Uint8Array(await found.arrayBuffer())
    },
    /** Files that have arrived stay when a later one fails. */
    async fetch(progress: (bytes: number) => void, signal: AbortSignal) {
      const cache = await caches.open(store)
      let before = 0
      for (const part of parts) {
        const { bytes, sha256 } = files[part]
        if (!(await cache.match(address(part)))) {
          const response = await fetch(address(part), {
            signal,
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
          })
          if (!response.ok || !response.body) throw new DOMException('', 'NetworkError')
          const data = new Uint8Array(bytes)
          let at = 0
          for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
            if (at + chunk.length > bytes) throw new DOMException('', 'DataError')
            data.set(chunk, at)
            at += chunk.length
            progress(before + at)
          }
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
          const found = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
          if (at !== bytes || found !== sha256) throw new DOMException('', 'DataError')
          signal.throwIfAborted()
          await cache.put(address(part), new Response(data))
        }
        before += bytes
        progress(before)
      }
    },
    remove: () => caches.delete(store),
  }
}
