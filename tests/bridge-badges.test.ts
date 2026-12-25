import test from 'node:test'
import assert from 'node:assert/strict'
import { database, note, storage } from './browser.ts'

test('background badges combine the last site listing with pending edits without contacting the host', async (t) => {
  const project = 'https://example.test'
  const url = project + '/a'
  const page = project + '/b'
  const tabs = [
    { id: 1, url },
    { id: 2, url: page },
  ]
  const texts = new Map<number, string>()
  const messages = t.mock.fn()
  const cache: Record<string, unknown> = {}
  const globals = {
    chrome: {
      storage: {
        local: {
          get: async () => cache,
          set: async (data: object) => Object.assign(cache, structuredClone(data)),
          remove: async (key: string) => Reflect.deleteProperty(cache, key),
        },
      },
      tabs: { query: async () => tabs, sendMessage: messages },
      action: {
        setBadgeText: async ({ tabId, text }: { tabId: number; text: string }) => texts.set(tabId, text),
        setBadgeBackgroundColor: async () => {},
        setTitle: async () => {},
      },
      i18n: { getMessage: () => 'Notes' },
      commands: { getAll: async () => [] },
    },
  }
  Object.assign(globalThis, globals)
  t.after(() => {
    for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key)
  })
  const later = new Date(Date.now() + 60_000).toISOString()
  const remote = (id: string) => ({ id, page, comment: 'private', updated: later, resolved: false })
  const rows = [
    remote('only-remote'),
    remote('only-remote'),
    remote('edited'),
    remote('deleted'),
    { ...remote('new'), resolved: true },
    { ...remote('wrong'), page: project + ':8443/b' },
  ]
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ ready: true }))
  await storage.pair('key')
  request.mock.resetCalls()
  request.mock.mockImplementation(async () => Response.json(rows))
  const { refreshSite, refreshTabs } = await import('#src/bridge/badges.ts')
  await refreshTabs(true)
  assert.equal(request.mock.callCount(), 0)
  assert.deepEqual([...texts.values()], ['', ''])

  await refreshSite(url)
  assert.equal(request.mock.callCount(), 1)
  assert.deepEqual([...texts.values()], ['3', '3'])
  assert.equal(messages.mock.callCount(), 2)
  assert.doesNotMatch(JSON.stringify(cache), /private|wrong|\/b/)

  const db = await database()
  const queue = async (id: string, change: object | null) => {
    const value = change && note(id, { page, ...change })
    await db.put('pending', { id, updated: later, note: value }, id)
    if (value) await db.put('cache', value, id)
  }
  await queue('deleted', null)
  await queue('edited', { resolved: true })
  await queue('new', {})
  db.close()
  await refreshTabs(true)
  assert.deepEqual([...texts.values()], ['2', '2'])
  assert.equal(request.mock.callCount(), 1)
  assert.equal(messages.mock.callCount(), 2)

  await Promise.all([refreshSite(url, false, true), refreshSite(url)])
  assert.equal(request.mock.callCount(), 2)
  assert.equal(messages.mock.callCount(), 4)
})
