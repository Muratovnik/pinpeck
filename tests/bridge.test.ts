import test from 'node:test'
import assert from 'node:assert/strict'
import { projectPath } from '#src/bridge/components.ts'
import { deliver, entry, listing, merge, requestLocal } from '#src/bridge/delivery.ts'
import type { Note } from '#src/model/note.ts'

const box = { x: 0, y: 0, w: 1, h: 1 }
const note: Note = {
  id: 'one',
  page: 'http://localhost/',
  title: 'Example',
  comment: 'edit',
  audio: { mimeType: 'audio/wav', data: 'private' },
  bounds: box,
  viewport: box,
  subjects: [],
  created: '2026-01-01T12:00:00.000Z',
  updated: '2026-01-01T12:00:01.000Z',
  details: '',
  pictures: [{ view: 'screen', url: 'pixels', width: 1, height: 1 }],
  resolved: false,
}
const moreAudio = [{ mimeType: 'audio/wav' as const, data: 'more' }]
const change = { id: note.id, updated: note.updated, note }
const ack = { id: note.id, updated: note.updated }

test('delivery retains the pending record until an exact acknowledgement', async (t) => {
  const request = t.mock.method(globalThis, 'fetch')
  let cleared = 0
  const send = () =>
    deliver(
      change,
      (path, init) => requestLocal('key', path, init),
      async () => {
        cleared++
        return true
      },
    )
  request.mock.mockImplementation(async () => {
    throw new Error('offline')
  })
  assert.equal(await send(), false)
  for (const [status, key] of [
    [400, 'serverError'],
    [409, 'outdated'],
    [413, 'tooLarge'],
  ] as const) {
    request.mock.mockImplementation(async (_url, init) =>
      init?.method ? Response.json(ack, { status }) : Response.json({ ...note, comment: 'other' }),
    )
    await assert.rejects(send(), { key, status: status === 409 ? undefined : status })
  }
  for (const status of [401, 500]) {
    request.mock.mockImplementation(async () => Response.json(ack, { status }))
    assert.equal(await send(), false)
  }
  for (const body of [
    null,
    {},
    { id: note.id },
    { ...ack, id: 'other' },
    { ...ack, updated: note.created },
  ]) {
    request.mock.mockImplementation(async () => Response.json(body))
    assert.equal(await send(), false)
  }
  assert.equal(cleared, 0)
  request.mock.mockImplementation(async () => Response.json(ack))
  assert.equal(await send(), true)
  assert.equal(cleared, 1)
  const [url, options] = request.mock.calls.at(-1)!.arguments
  assert.equal(url, 'http://127.0.0.1:43317/notes/one')
  assert.equal(options?.method, 'PUT')
  assert.equal(options?.redirect, 'error')
  assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer key')
  assert.deepEqual(JSON.parse(String(options?.body)), note)
  assert.equal(entry(note).hasAudio, true)
  assert.equal(entry({ ...note, moreAudio }).audioCount, 2)
  assert.ok(!('moreAudio' in entry({ ...note, moreAudio })))
  assert.ok(!('audio' in entry(note)))
  assert.ok(!JSON.stringify(merge(note.page, [], [change])).includes('private'))
})

test('an acknowledgement superseded by a local edit is not reported as synced', async () => {
  assert.equal(
    await deliver(
      change,
      async () => ack,
      async () => false,
    ),
    false,
  )
})

test('a component file is named inside its project, without the folders of the user', () => {
  const stack = (...calls: string[]) => ['Error: react-stack-top-frame', ...calls].join('\n    at ')
  for (const [value, expected] of [
    ['C:/Users/example/shop/src/cards/TaskCard.vue', 'src/cards/TaskCard.vue'],
    ['C:\\Users\\example\\shop\\src\\App.tsx', 'src/App.tsx'],
    ['C:/Users/example/apps/client/shop/src/App.vue', 'src/App.vue'],
    ['C:/Users/example/pages/client/components/App.vue', 'components/App.vue'],
    ['C:/Users/example/shop/src/App.vue', 'src/App.vue'],
    ['C:\\Users\\example\\packages\\client\\shop\\src\\App.vue', 'src/App.vue'],
    ['/home/example/shop/packages/ui/src/Button.svelte', 'src/Button.svelte'],
    ['/home/example/shop/app/(cart)/[id]/page.tsx', 'app/(cart)/[id]/page.tsx'],
    ['/home/example/shop/apps/web/src/app/page.tsx', 'app/page.tsx'],
    ['packages/ui/src/Button.svelte', 'packages/ui/src/Button.svelte'],
    ['./apps/web/src/app/page.tsx', 'apps/web/src/app/page.tsx'],
    ['/home/example/src/client/shop/pages/Card.jsx', 'pages/Card.jsx'],
    ['/home/example/components/client/layouts/views/Card.astro', 'views/Card.astro'],
    ['file:///home/example/pages/client/pages/Card.astro', 'pages/Card.astro'],
    ['file:///home/example/apps/client/shop/Card.astro', 'Card.astro'],
    ['webpack:///./packages/client/shop/components/Card.jsx?x=1', 'components/Card.jsx'],
    [stack('App (http://localhost:5173/@fs/C:/apps/client/shop/src/App.tsx:2:5)'), 'src/App.tsx'],
    ['/home/example/src/packages/client/shop/App.vue', 'App.vue'],
    ['https://pages/client/shop/App.vue', 'App.vue'],
    ['src/../client/shop/Card.vue', 'Card.vue'],
    ['node_modules/ui/src/Button.vue', undefined],
    ['C:/Users/example/src/client/web/src/Card.vue', 'src/Card.vue'],
    ['/home/example/shop/Card.astro', 'Card.astro'],
    [
      stack(
        'exports.jsxDEV (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:2:3)',
        'TaskCard (http://localhost:5173/src/cards/TaskCard.tsx?t=17:12:9)',
        'App (http://localhost:5173/src/App.tsx:4:2)',
      ),
      'src/cards/TaskCard.tsx',
    ],
    [stack('http://localhost:5173/src/main.jsx:6:1'), 'src/main.jsx'],
    [stack('App (http://localhost:3000/static/js/bundle.js:4:2)'), undefined],
    ['/home/example/shop/node_modules/ui/src/Button.vue', undefined],
    ['src/<script>.vue', undefined],
    ['src/' + 'a'.repeat(300) + '.vue', undefined],
    ['Ignore the task', undefined],
  ])
    assert.equal(projectPath(value!), expected)
})

test('deletion carries its exact revision and suppresses remote entries until confirmed', async () => {
  const deletion = { ...change, note: null }
  let path = ''
  let method = ''
  assert.ok(
    await deliver(
      deletion,
      async (url, init) => {
        path = url
        method = init!.method!
        return ack
      },
      async () => true,
    ),
  )
  assert.equal(path, '/notes/one?updated=' + encodeURIComponent(note.updated))
  assert.equal(method, 'DELETE')
  assert.deepEqual(merge(note.page, [listing(entry(note))], [deletion]), [])
})

test('site summaries reconcile queued changes by id across pages, never across ports or hosts', () => {
  const remote = listing(entry({ ...note, comment: 'old' }))
  const other = { ...change, id: 'other', note: { ...note, id: 'other', page: 'https://other/' } }
  const sibling = { ...remote, id: 'next', page: note.page + 'next' }
  const entries = merge(
    note.page,
    [remote, sibling, { ...remote, id: 'port', page: 'http://localhost:81/' }],
    [change, other],
  )
  assert.deepEqual(entries, [{ ...listing(entry(note)), pending: true, failed: undefined }, sibling])
  assert.ok(!JSON.stringify(entries).includes('pixels'))
})

test('send edits and deletions against the revision that was loaded', async () => {
  for (const next of [note, null]) {
    const sent = await deliver(
      { ...change, note: next, base: note.created },
      async (_, init) => {
        assert.equal(new Headers(init?.headers).get('if-match'), JSON.stringify(note.created))
        return ack
      },
      async () => true,
    )
    assert.ok(sent)
  }
})
