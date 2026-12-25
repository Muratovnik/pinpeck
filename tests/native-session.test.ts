import assert from 'node:assert/strict'
import test from 'node:test'
import { client } from '#src/bridge/client.ts'
import { followUpdate, nativeSession } from '#src/bridge/native.ts'
import type { NativeReply, NativeRequest } from '#src/model/native.ts'

function signal<T>() {
  const handlers: ((arg: T) => void)[] = []
  return {
    addListener(handler: (arg: T) => void) {
      handlers.push(handler)
    },
    fire(value: T) {
      for (const handler of handlers) handler(value)
    },
  }
}

function mockPort() {
  const onDisconnect = signal<void>()
  const onMessage = signal<NativeReply>()
  const sent: NativeRequest[] = []
  let closed = false
  const port = {
    onDisconnect,
    onMessage,
    postMessage: (message: NativeRequest) => sent.push(message),
    disconnect() {
      closed = true
    },
  }
  return {
    port: port as unknown as chrome.runtime.Port,
    onDisconnect,
    onMessage,
    sent,
    get closed() {
      return closed
    },
  }
}

test('the idle minute starts after the last editor and last write, and reopening cancels it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const channels: ReturnType<typeof mockPort>[] = []
  const session = nativeSession(() => {
    const next = mockPort()
    channels.push(next)
    return next.port
  })
  assert.equal(session.active, false)
  assert.equal(channels.length, 0)
  const first = mockPort(),
    second = mockPort()
  session.attach(first.port)
  session.attach(second.port)
  const [channel] = channels
  first.onDisconnect.fire()
  t.mock.timers.tick(61_000)
  assert.equal(channel.closed, false)
  second.onDisconnect.fire()
  t.mock.timers.tick(59_999)
  const third = mockPort()
  session.attach(third.port)
  t.mock.timers.tick(2)
  assert.equal(channel.closed, false)
  assert.equal(channels.length, 1)
  const result = session.request('/notes/a', { method: 'PUT', body: '{}', headers: { 'If-Match': '"v1"' } })
  third.onDisconnect.fire()
  assert.equal(session.active, false)
  const [request] = channel.sent
  assert.equal(request.ifMatch, '"v1"')
  assert.equal(request.method, 'PUT')
  t.mock.timers.tick(5_000)
  const data = Buffer.from(JSON.stringify({ text: 'Фото' }))
  for (const [slice, done] of [
    [data.subarray(0, 10), false],
    [data.subarray(10), true],
  ] as const) {
    channel.onMessage.fire({ id: request.id, status: 200, chunk: slice.toString('base64'), done })
  }
  assert.deepEqual(await result, { text: 'Фото' })
  t.mock.timers.tick(59_999)
  assert.equal(channel.closed, false)
  t.mock.timers.tick(1)
  assert.equal(channel.closed, true)
  const fourth = mockPort()
  session.attach(fourth.port)
  assert.equal(channels.length, 2)
  fourth.onDisconnect.fire()
  t.mock.timers.tick(60_000)
  assert.equal(channels[1].closed, true)
})

test('host errors preserve revision conflicts, reject outstanding jobs and permit a fresh connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(globalThis, { chrome: { runtime: {} } })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
  })
  const first = mockPort(),
    next = mockPort()
  let launches = 0
  const session = nativeSession(() => (++launches === 1 ? first.port : next.port))
  const read = session.request('/notes/a')
  const write = session.request('/notes/a', { method: 'DELETE' })
  first.onMessage.fire({ id: first.sent[1].id, status: 409, chunk: '', done: true })
  await assert.rejects(write, { status: 409 })
  first.onDisconnect.fire()
  await assert.rejects(read, { key: 'nativeUnavailable' })
  t.mock.timers.tick(80_000)
  assert.equal(launches, 1)
  const stalled = session.request('/ready')
  t.mock.timers.tick(30_000)
  await assert.rejects(stalled, { key: 'nativeUnavailable' })
  assert.equal(launches, 2)
  assert.equal(next.closed, true)
})

test('an open editor attaches again after its port was dropped, a closed one does not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const session = nativeSession(() => mockPort().port)
  const editors: ReturnType<typeof mockPort>[] = []
  const connect = () => {
    const editor = mockPort()
    editors.push(editor)
    session.attach(editor.port)
    return editor.port
  }
  Object.assign(globalThis, { chrome: { runtime: { connect } } })
  t.after(() => Reflect.deleteProperty(globalThis, 'chrome'))

  const open = client.keepOpen()
  assert.equal(session.active, true)
  editors[0].onDisconnect.fire()
  assert.equal(session.active, false)
  t.mock.timers.tick(1000)
  assert.equal(session.active, true)

  open.disconnect()
  editors[1].onDisconnect.fire()
  t.mock.timers.tick(5000)
  assert.equal(editors.length, 2)
  assert.equal(session.active, false)
})

test('new files are loaded once no editor is open', async (t) => {
  let reloads = 0
  let onDisk = '1.0.0'
  const runtime = {
    getURL: (path: string) => path,
    getManifest: () => ({ version: '1.0.0' }),
    reload: () => reloads++,
  }
  const { fetch } = globalThis
  const stored: Record<string, string> = {}
  const local = {
    get: async () => stored,
    set: async (values: object) => Object.assign(stored, values),
    remove: async (key: string) => Reflect.deleteProperty(stored, key),
  }
  Object.assign(globalThis, {
    chrome: { runtime, storage: { local } },
    fetch: async () => Response.json({ version: onDisk }),
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
    globalThis.fetch = fetch
  })
  assert.equal(await followUpdate(() => false, 0), false)
  assert.equal(reloads, 0)
  onDisk = '2.0.0'
  assert.equal(await followUpdate(() => true, 0), true, 'an open editor is told about the update')
  assert.equal(reloads, 0)
  // An editor that opens at the last moment is not cut off.
  let asked = 0
  assert.equal(await followUpdate(() => ++asked > 2, 0), true)
  assert.equal(reloads, 0)
  await followUpdate(() => false, 0)
  assert.equal(reloads, 1)
  await followUpdate(() => false, 0)
  assert.equal(reloads, 1, 'files that Chrome refuses are tried once')
})
