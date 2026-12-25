import { draft, note } from './browser.ts'
import assert from 'node:assert/strict'
import test, { after, type TestContext } from 'node:test'

type Reply = { value?: unknown; problem?: { key: string } }
type Listener = (message: object, sender: object, reply: (value: Reply) => void) => unknown
let route: Listener | undefined
let front = 1
let duringCapture = () => {}
let captures = 0
const event = { addListener() {} }
const chrome = {
  i18n: { getMessage: (key: string) => key },
  runtime: {
    id: 'example',
    onConnect: event,
    onInstalled: event,
    onStartup: event,
    onMessage: { addListener: (listener: Listener) => (route = listener) },
  },
  tabs: {
    onActivated: event,
    onUpdated: event,
    onRemoved: event,
    query: async () => [{ id: front }],
    async captureVisibleTab() {
      captures++
      duringCapture()
      return 'picture of tab ' + front
    },
  },
  action: {
    onClicked: event,
    setBadgeText: async () => {},
    setBadgeBackgroundColor: async () => {},
    setTitle: async () => {},
  },
  commands: { onCommand: event, getAll: async () => [] },
  storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } },
  sidePanel: {},
  alarms: { onAlarm: event, get: async () => ({}) },
}
Object.assign(globalThis, { chrome })
after(() => Reflect.deleteProperty(globalThis, 'chrome'))
await import('#src/bridge/worker.ts')

function ask(pinpeck: string, args: unknown[] = [], url = 'https://example.test/') {
  const sender = { id: 'example', frameId: 0, tab: { id: 1, windowId: 7 }, url }
  return new Promise<Reply>((reply) => route!({ pinpeck, args }, sender, reply))
}

/** Chrome takes two pictures a second. Until then the worker answers how long to wait. */
async function picture() {
  for (;;) {
    const reply = await ask('capture')
    if (typeof reply.value !== 'number') return reply
    await new Promise((resolve) => setTimeout(resolve, reply.value as number))
  }
}

test('a screenshot is returned only while the requesting tab stays in front', async () => {
  assert.deepEqual(await picture(), { value: 'picture of tab 1' })

  duringCapture = () => (front = 2)
  assert.equal((await picture()).problem?.key, 'originalTab', 'switched while Chrome took the screenshot')
  assert.equal(captures, 2)

  assert.equal((await picture()).problem?.key, 'originalTab', 'switched before the screenshot')
  assert.equal(captures, 2, 'another tab is not photographed at all')
})

test('an editor may ask only for its own commands and only about its own site', async (t: TestContext) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('offline')
  })
  const refused = { problem: { key: 'badRequest', status: undefined } }
  const saved = note('mine')
  const own = saved.page
  const other = 'https://other.test/'
  for (const name of ['pruneCache', 'keepRecording', 'cachedOpenCount', 'toString', '__proto__'])
    assert.deepEqual(await ask(name, [own]), refused, name)

  assert.deepEqual(await ask('save', [saved], other), refused)
  assert.deepEqual(await ask('save', [saved]), { value: false }, 'queued while the server is away')
  assert.deepEqual(await ask('load', [saved.id], other), refused)
  assert.deepEqual(await ask('remove', [saved.id, saved.updated], other), refused)
  assert.deepEqual(await ask('marks', [own], other), refused)
  assert.deepEqual(await ask('load', [saved.id]), { value: saved }, 'still there')
  assert.deepEqual(await ask('remove', [saved.id, saved.updated]), { value: false })
  assert.equal((await ask('load', [saved.id])).problem?.key, 'deleted')

  const text = draft(own, 'Draft')
  assert.deepEqual(await ask('remember', [own, text, null], other), refused)
  assert.equal(typeof (await ask('remember', [own, text, null])).value, 'string')
  assert.deepEqual(await ask('draft', [own], other), refused)
  assert.equal(((await ask('draft', [own])).value as { comment: string }).comment, 'Draft')
})
