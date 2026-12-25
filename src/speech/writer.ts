import { RATE } from '#src/speech/features.ts'
import type { Answer, Order } from '#src/speech/worker.ts'

/** The model takes almost a gigabyte, so it leaves the memory when nobody has spoken for a minute. */
const HOLD = 60_000
/** Sound goes to the model in portions of a third of a second. */
const PORTION = RATE / 3

type Written = { text(text: string): void; done(text: string): void; failed(reason: string): void }

/** Writes recordings down in a worker of its own. `idle` tells that the model is no longer held. */
export function writer(idle: () => void, broken: (reason: string) => void) {
  const waiting = new Map<string, Written>()
  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function stop() {
    clearTimeout(timer)
    worker?.terminate()
    worker = undefined
  }
  function rest() {
    clearTimeout(timer)
    if (waiting.size) return
    timer = setTimeout(() => {
      stop()
      idle()
    }, HOLD)
  }
  function close(reason: string) {
    const all = [...waiting.values()]
    waiting.clear()
    stop()
    for (const { failed } of all) failed(reason)
  }
  function fail(reason: string) {
    close(reason)
    broken(reason)
    idle()
  }
  function start() {
    clearTimeout(timer)
    if (worker) return worker
    worker = new Worker('speech.js', { type: 'module' })
    worker.onerror = () => fail('WorkerError')
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (data.id === undefined) return 'failed' in data && fail(data.failed)
      const written = waiting.get(data.id)
      if (!written) return
      if ('text' in data && !data.done) return written.text(data.text)
      waiting.delete(data.id)
      rest()
      if ('failed' in data) written.failed(data.failed)
      else written.done(data.text)
    }
    return worker
  }
  return {
    get busy() {
      return !!worker
    },
    /** `live` shows the words of a recording that is still being made. */
    open(id: string, live: boolean, written: Written) {
      waiting.set(id, written)
      const post = (order: Order, transfer: Transferable[] = []) => worker?.postMessage(order, transfer)
      start().postMessage({ id, open: { live } } satisfies Order)
      let parts: Float32Array[] = []
      let size = 0
      function send() {
        if (!size) return
        const samples = new Float32Array(size)
        let at = 0
        for (const part of parts) {
          samples.set(part, at)
          at += part.length
        }
        parts = []
        size = 0
        post({ id, samples }, [samples.buffer])
      }
      return {
        push(samples: Float32Array) {
          parts.push(samples)
          size += samples.length
          if (size >= PORTION) send()
        },
        end() {
          send()
          post({ id, end: true })
        },
        drop() {
          if (!waiting.delete(id)) return
          post({ id, drop: true })
          rest()
        },
      }
    },
    /** Before its files are removed. */
    close: () => close('AbortError'),
  }
}
