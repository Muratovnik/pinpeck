import type { HostCommand, HostEvent } from '#src/voice/protocol.ts'

/**
 * Chrome lets an extension have one offscreen document. Recordings, texts and the download of the
 * model share it, and it closes when it has nothing left to do.
 */
type Receive = (event: Extract<HostEvent, { event: unknown }>['event']) => void
type ModelEvent = Extract<HostEvent, { model: unknown }>['model']
type Own<T> = T extends { id: string } ? Omit<T, 'id'> : never

const url = () => chrome.runtime.getURL('recorder.html')
const clients = new Map<string, { receive: Receive; lost(): void }>()
let port: chrome.runtime.Port | undefined
let arrived: ((port: chrome.runtime.Port) => void) | undefined
let model: ((event: ModelEvent) => void) | undefined
let broken: (() => void) | undefined
// It is opened and closed in turn.
let turn: Promise<unknown> = Promise.resolve()

async function close() {
  if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument()
}
function open() {
  const opened = turn.then(async () => {
    if (port) return port
    // One that an earlier run of this worker has left.
    await close()
    const next = new Promise<chrome.runtime.Port>((resolve, reject) => {
      const timer = setTimeout(() => reject(new DOMException('', 'TimeoutError')), 10_000)
      arrived = (port) => {
        clearTimeout(timer)
        resolve(port)
      }
    })
    next.catch(() => {})
    await chrome.offscreen.createDocument({
      url: url(),
      reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.WORKERS],
      justification: 'Record voice notes and write them down on this computer.',
    })
    return next
  })
  // One that comes too late would stay.
  turn = opened.catch(close).catch(() => {})
  return opened
}
function shut() {
  turn = turn
    .then(async () => {
      // It was asked for something else meanwhile.
      if (clients.size || model) return
      port = undefined
      await close()
    })
    .catch(() => {})
}

/** Whether this is the port of the document. */
export function attach(candidate: chrome.runtime.Port) {
  if (candidate.sender?.url !== url()) return false
  port = candidate
  candidate.onDisconnect.addListener(() => {
    if (port !== candidate) return
    port = undefined
    const lost = [...clients.values()]
    clients.clear()
    for (const client of lost) client.lost()
    model?.({ failed: 'AbortError' })
  })
  candidate.onMessage.addListener((event: HostEvent) => {
    if (event === 'alive') return
    if (event === 'idle') return shut()
    if ('model' in event && model) model(event.model)
    else if ('model' in event) broken?.()
    else clients.get(event.id)?.receive(event.event)
  })
  arrived?.(candidate)
  return true
}

/** The part of the document for one recording. `lost` says that it will not answer any more. */
export function session(receive: Receive, lost: () => void) {
  const id = crypto.randomUUID()
  clients.set(id, { receive, lost })
  const opened = open()
  opened.catch(() => clients.delete(id) && lost())
  const send = (command: Own<HostCommand>) =>
    void opened.then(
      (port) => port.postMessage({ id, ...command }),
      () => {},
    )
  return {
    send,
    /** It has said everything. */
    end: () => void clients.delete(id),
    drop() {
      if (clients.delete(id)) send({ drop: true })
    },
  }
}

/** The model does not start, or its files are gone. */
export const onBroken = (listener: () => void) => void (broken = listener)

/** Follows the download until the model is ready or has failed. */
export async function fetchModel(tell: (event: ModelEvent) => void) {
  model = (event) => {
    if (!('done' in event)) model = undefined
    tell(event)
  }
  try {
    ;(await open()).postMessage({ model: 'fetch' } satisfies HostCommand)
  } catch {
    model?.({ failed: 'AbortError' })
  }
}
export async function removeModel() {
  model = undefined
  ;(await open()).postMessage({ model: 'remove' } satisfies HostCommand)
}
