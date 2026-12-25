import { loadEngine } from '#src/speech/engine.ts'
import { transcript, type Transcript } from '#src/speech/transcript.ts'

/** `end` follows the last sound. A recording that is dropped gets no more answers. */
export type Order = { id: string } & (
  | { open: { live: boolean } }
  | { samples: Float32Array<ArrayBuffer> }
  | { end: true }
  | { drop: true }
)
/** Without an `id` the model did not load, so nothing can be written down. */
export type Answer = { id: string; text: string; done?: true } | { id?: string; failed: string }

type Session = { live: boolean; script?: Transcript; waiting: Float32Array[]; ended?: boolean }

const scope = self as unknown as {
  onmessage: (event: MessageEvent<Order>) => void
  postMessage(answer: Answer): void
}
const sessions = new Map<string, Session>()
const reason = (error: unknown) => (error instanceof Error ? error.name : 'Error')
const loading = loadEngine()
let running = false

function joined(parts: Float32Array[]) {
  const all = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

/** A recording that is being made goes before the next piece of one that is only read again. */
function next() {
  const ready = [...sessions].filter(([, { waiting, ended }]) => waiting.length || ended)
  return ready.find(([, { live, ended }]) => live && !ended) ?? ready[0]
}

async function run() {
  if (running) return
  running = true
  try {
    const engine = await loading
    for (let entry = next(); entry; entry = next()) {
      const [id, session] = entry
      const kept = () => sessions.get(id) === session
      session.script ??= transcript(engine, {
        live: session.live,
        show: (text) => kept() && scope.postMessage({ id, text }),
      })
      try {
        const { ended } = session
        if (session.waiting.length)
          await session.script.push(joined(session.waiting.splice(0, session.live ? Infinity : 1)))
        else if (ended) {
          const text = await session.script.end()
          if (kept()) scope.postMessage({ id, text, done: true })
          sessions.delete(id)
        }
      } catch (error) {
        if (kept()) scope.postMessage({ id, failed: reason(error) })
        sessions.delete(id)
      }
    }
  } catch (error) {
    scope.postMessage({ failed: reason(error) })
  } finally {
    running = false
  }
}

scope.onmessage = ({ data }) => {
  const { id } = data
  if ('open' in data) return void sessions.set(id, { live: data.open.live, waiting: [] })
  const session = sessions.get(id)
  if (!session) return
  if ('drop' in data) return void sessions.delete(id)
  if ('samples' in data) session.waiting.push(data.samples)
  else session.ended = true
  void run()
}
