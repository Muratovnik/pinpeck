import { MAX_BODY, type NativeReply, type NativeRequest } from '#src/model/native.ts'
import { BridgeError, refused } from '#src/bridge/errors.ts'

export const nativeMode =
  typeof chrome !== 'undefined' &&
  chrome.runtime?.getManifest?.().permissions?.includes('nativeMessaging') === true

type Pending = {
  chunks: Uint8Array<ArrayBuffer>[]
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

function decode(chunk: string) {
  const binary = atob(chunk)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// The worker owns one host for all tabs. The last editor and the last request
// must both be gone before the grace period can begin.
export function nativeSession(connect: () => chrome.runtime.Port, idleMs = 60_000) {
  let port: chrome.runtime.Port | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let sequence = 0
  const editors = new Set<chrome.runtime.Port>()
  const pending = new Map<number, Pending>()

  function idle() {
    if (!port || editors.size || pending.size || timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      const closing = port
      port = undefined
      closing?.disconnect()
    }, idleMs)
  }

  function lost(channel: chrome.runtime.Port) {
    if (port !== channel) return
    port = undefined
    clearTimeout(timer)
    timer = undefined
    for (const job of pending.values()) {
      clearTimeout(job.timeout)
      job.reject(new BridgeError('nativeUnavailable'))
    }
    pending.clear()
  }

  function receive(message: NativeReply | { ready: true; version: string }) {
    if ('ready' in message) return
    const job = pending.get(message.id)
    if (!job) return
    try {
      job.chunks.push(decode(message.chunk))
      if (!message.done) return
      if (message.status !== 200) throw refused(message.status)
      job.resolve(new Blob(job.chunks).text().then((text) => JSON.parse(text)))
    } catch (error) {
      job.reject(error instanceof BridgeError ? error : new BridgeError('requestFailed'))
    }
    clearTimeout(job.timeout)
    pending.delete(message.id)
    idle()
  }

  function connection() {
    clearTimeout(timer)
    timer = undefined
    if (port) return port
    const channel = connect()
    port = channel
    channel.onMessage.addListener(receive)
    channel.onDisconnect.addListener(() => {
      // Consume the browser's diagnostic even if there is no inflight request.
      void chrome.runtime.lastError
      lost(channel)
    })
    return channel
  }

  function attach(editor: chrome.runtime.Port) {
    editors.add(editor)
    editor.onDisconnect.addListener(() => {
      editors.delete(editor)
      idle()
    })
    try {
      connection()
    } catch {
      // The next explicit request can reconnect and surface a missing installation.
    }
  }

  async function request(path: string, init?: RequestInit) {
    const method = init?.method ?? 'GET'
    if (method !== 'GET' && method !== 'PUT' && method !== 'DELETE') throw new BridgeError('badRequest')
    const body = init?.body
    if (body != null && typeof body !== 'string') throw new BridgeError('badRequest')
    if (body && new Blob([body]).size > MAX_BODY) throw refused(413)
    const message: NativeRequest = {
      id: ++sequence,
      path,
      method,
      body: body ?? undefined,
      ifMatch: new Headers(init?.headers).get('if-match') ?? undefined,
    }
    const channel = connection()
    return new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(() => {
        lost(channel)
        channel.disconnect()
      }, 30_000)
      pending.set(message.id, { chunks: [], resolve, reject, timeout })
      try {
        channel.postMessage(message)
      } catch {
        lost(channel)
        channel.disconnect()
      }
    })
  }
  return {
    attach,
    request,
    get active() {
      return editors.size > 0
    },
  }
}

export const host = nativeSession(() => chrome.runtime.connectNative('com.pinpeck.local'))

/**
 * An update replaces the files, but Chrome runs the extension it has loaded until a reload.
 * A reload cuts an open editor off, so it waits until none is open. Returns whether it waits.
 */
export async function followUpdate(active = () => host.active, settle = 3000) {
  const file = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })
  const { version } = await file.json()
  if (version === chrome.runtime.getManifest().version) return false
  // After a restart of this worker the editors need a second to report themselves again.
  if (!active()) await new Promise((resolve) => setTimeout(resolve, settle))
  if (active()) return true
  // Chrome can refuse the new files. Trying them again every minute would not help.
  const { reloadedFor } = await chrome.storage.local.get('reloadedFor')
  if (reloadedFor === version) return false
  await chrome.storage.local.set({ reloadedFor: version })
  if (active()) {
    await chrome.storage.local.remove('reloadedFor')
    return true
  }
  chrome.runtime.reload()
  return false
}
