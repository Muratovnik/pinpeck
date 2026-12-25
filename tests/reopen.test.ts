import assert from 'node:assert/strict'
import test, { after } from 'node:test'

const session = new Map<string, unknown>()
const sent: { message: { pinpeck: string; left: object }; to: { documentId: string } }[] = []
let shown = { document: 'old', url: 'https://example.test/a' }
let refused = false
let closed = 0
const chrome = {
  runtime: {
    ContextType: { SIDE_PANEL: 'SIDE_PANEL' },
    getURL: (path: string) => path,
    getContexts: async () => [{}],
  },
  scripting: {
    async executeScript() {
      if (refused) throw Error('Frame with ID 0 is showing error page')
      return [{ documentId: shown.document }]
    },
  },
  sidePanel: { close: async () => void closed++ },
  storage: {
    session: {
      get: async (key: string) => ({ [key]: session.get(key) }),
      set: async (values: object) =>
        Object.entries(values).forEach(([key, value]) => session.set(key, value)),
      remove: async (key: string) => void session.delete(key),
    },
  },
  tabs: {
    get: async () => ({ url: shown.url }),
    sendMessage: async (_tab: number, message: (typeof sent)[0]['message'], to: (typeof sent)[0]['to']) => {
      sent.push({ message, to })
      return true
    },
  },
}
Object.assign(globalThis, { chrome })
after(() => Reflect.deleteProperty(globalThis, 'chrome'))
const { leave, reopen } = await import('#src/bridge/reopen.ts')

const left = { placement: 'panel', tool: 'box', interacting: false, mode: 'edit' } as const
const go = () => leave(1, left, { url: 'https://example.test/a', documentId: 'old' })

test('the editor opens in the next document, not in the one that is going', async () => {
  await go()
  assert.equal(sent.length, 0, 'the script has reached the old document')
  assert.equal(session.size, 1)

  shown = { ...shown, document: 'new' }
  await reopen(1)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].to.documentId, 'new')
  assert.equal(sent[0].message.pinpeck, 'activate')
  assert.equal(session.size, 0)
  await reopen(1)
  assert.equal(sent.length, 1, 'once')
  assert.equal(closed, 0)
})

test('the editor waits through an error page of its site and ends with another site', async () => {
  refused = true
  await go()
  assert.equal(session.size, 1)
  assert.equal(closed, 0)

  shown = { document: 'foreign', url: 'https://other.test/' }
  await reopen(1)
  assert.equal(session.size, 0)
  assert.equal(closed, 1, 'an empty panel does not stay')
})
