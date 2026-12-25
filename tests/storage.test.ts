import assert from 'node:assert/strict'
import test, { beforeEach, type TestContext } from 'node:test'
import type { Moment, Note, Picture } from '#src/model/note.ts'
import { clipKey } from '#src/model/words.ts'
import { database, draft, mockup, moment, note, png, reset, server, small, storage } from './browser.ts'

const later = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 12, minutes)).toISOString()

async function paired(t: TestContext) {
  const { state, fetch } = server()
  t.mock.method(globalThis, 'fetch', fetch)
  t.after(() => state.store.db.close())
  await storage.pair('key')
  return state
}
const listed = async (page: string) => (await storage.list(page)).notes

beforeEach(reset)

test('a note saved while the server is stopped reaches it exactly once after a restart', async (t) => {
  const remote = await paired(t)
  const saved = note('one')
  remote.online = false
  assert.equal(await storage.save(saved), false)
  await assert.rejects(storage.sync(), { key: 'pending' })
  assert.deepEqual(
    (await listed(saved.page)).map(({ id, pending }) => ({ id, pending })),
    [{ id: 'one', pending: true }],
  )

  remote.online = true
  assert.equal(await storage.sync(), 1)
  assert.deepEqual(remote.store.get('one'), saved)
  assert.equal(await storage.sync(), 0)
  assert.equal(remote.writes, 1)
  const [row, ...others] = await listed(saved.page)
  assert.equal(row.pending, undefined)
  assert.equal(others.length, 0)
})

test('an offline edit the server rejects stays visible as a complete local copy', async (t) => {
  const remote = await paired(t)
  const original = note('one')
  await storage.save(original)
  remote.online = false
  const mine = { ...original, comment: 'mine', updated: later(1) }
  assert.equal(await storage.save(mine, original.updated), false)
  const theirs = { ...original, comment: 'theirs', updated: later(2) }
  remote.store.save({ id: 'one', updated: theirs.updated }, theirs)

  remote.online = true
  await assert.rejects(storage.sync(), { key: 'pending' })
  assert.deepEqual(remote.store.get('one'), theirs)
  const rows = await listed(original.page)
  assert.deepEqual(rows.map((row) => row.comment).sort(), ['mine', 'theirs'])
  const copy = rows.find((row) => row.failed)
  assert.ok(copy)
  assert.deepEqual(await storage.load(copy.id), { ...mine, id: copy.id })

  const { writes } = remote
  await storage.sync()
  assert.equal(remote.writes, writes)
  await storage.remove(copy.id, copy.updated)
  assert.deepEqual(
    (await listed(original.page)).map((row) => row.comment),
    ['theirs'],
  )
})

// The service stores the note, its answer is lost, and an agent resolves the note.
async function resolvedUnseen(t: TestContext) {
  const remote = await paired(t)
  const sent = note('one')
  remote.replies = false
  assert.equal(await storage.save(sent), false)
  const guard = { id: 'one', page: sent.page, updated: sent.updated, project: new URL(sent.page).origin }
  remote.store.save({ id: 'one', updated: sent.updated }, undefined, { guard, resolved: true })
  return { remote, sent, resolved: remote.store.get('one') }
}

test('repeating a delivery the server already accepted keeps one resolved note', async (t) => {
  const { remote, sent, resolved } = await resolvedUnseen(t)
  // The server stops between the conflict and the read that explains it.
  remote.replies = true
  remote.received = async () => {
    remote.online = false
  }
  await assert.rejects(storage.sync(), { key: 'pending' })
  assert.deepEqual(
    (await listed(sent.page)).map(({ id, failed }) => ({ id, failed })),
    [{ id: 'one', failed: undefined }],
  )

  remote.received = async () => {}
  remote.online = true
  assert.equal(await storage.sync(), 1)
  const rows = await listed(sent.page)
  assert.deepEqual(
    rows.map(({ id, resolved, pending, failed }) => ({ id, resolved, pending, failed })),
    [{ id: 'one', resolved: true, pending: undefined, failed: undefined }],
  )
  assert.deepEqual(remote.store.get('one'), resolved)
  remote.online = false
  assert.deepEqual(await storage.load('one'), resolved)
})

const edits: Record<string, Partial<Note>> = {
  comment: { comment: 'mine' },
  picture: { pictures: [{ ...note('one').pictures[0], url: 'data:image/webp;base64,ZGVm' }] },
  audio: { audio: undefined },
  recordings: { moreAudio: [note('one').audio!, note('one').audio!] },
  markup: { markup: { ...note('one').markup!, baseDetails: 'mine' } },
}
for (const [part, edit] of Object.entries(edits))
  test(`a queued edit of the ${part} stays visible when the server has another version`, async (t) => {
    const { remote, sent, resolved } = await resolvedUnseen(t)
    // The queued edit is older than the server revision, as after a long offline stay.
    const db = await database()
    await db.put('pending', { id: 'one', updated: sent.updated, note: { ...sent, ...edit } }, 'one')
    db.close()
    remote.replies = true
    await assert.rejects(storage.sync(), { key: 'pending' })
    assert.deepEqual(remote.store.get('one'), resolved)
    const copy = (await listed(sent.page)).find((row) => row.failed)
    assert.ok(copy)
    assert.deepEqual(await storage.load(copy.id), { ...sent, ...edit, id: copy.id })
  })

test('resolving a note from an outdated list is refused, not reported as saved', async (t) => {
  const remote = await paired(t)
  const original = note('one')
  await storage.save(original)
  remote.store.save({ id: 'one', updated: later(1) }, { ...original, updated: later(1) })
  const mine = { ...original, resolved: true, updated: later(2) }
  await assert.rejects(storage.save(mine, original.updated), { key: 'outdated' })
})

test('a late answer to an old request does not drop a newer queued edit', async (t) => {
  const remote = await paired(t)
  const newer = note('one', { comment: 'newer', updated: later(1) })
  remote.received = async () => {
    const db = await database()
    await db.put('pending', { id: 'one', updated: newer.updated, note: newer }, 'one')
    db.close()
  }
  assert.equal(await storage.save(note('one')), false)
  remote.received = async () => {}
  assert.equal((await storage.load('one')).comment, 'newer')
  assert.equal(await storage.sync(), 1)
  assert.equal(remote.store.get('one').comment, 'newer')
})

test('a save the server refuses leaves the last accepted note and an empty queue', async (t) => {
  const remote = await paired(t)
  const original = note('one')
  await storage.save(original)
  const theirs = { ...original, comment: 'theirs', updated: later(2) }
  remote.store.save({ id: 'one', updated: theirs.updated }, theirs)
  const mine = { ...original, comment: 'mine', updated: later(3) }
  await assert.rejects(storage.save(mine, original.updated), { key: 'outdated' })
  assert.equal(await storage.sync(), 0)
  assert.deepEqual(remote.store.get('one'), theirs)
  remote.online = false
  assert.deepEqual(await storage.load('one'), original)
})

test('an offline edit of an outdated revision is refused before it enters the queue', async (t) => {
  const remote = await paired(t)
  const current = note('one', { updated: later(2) })
  await storage.save(current)
  remote.online = false
  const mine = { ...current, comment: 'mine', updated: later(3) }
  await assert.rejects(storage.save(mine, later(1)), { key: 'outdated' })
  assert.deepEqual(await storage.load('one'), current)
  assert.equal(await storage.sync(), 0)
})

test('opening a note with a queued edit shows the edit, not the server version', async (t) => {
  const remote = await paired(t)
  const original = note('one')
  await storage.save(original)
  remote.online = false
  const mine = { ...original, comment: 'mine', updated: later(1) }
  await storage.save(mine, original.updated)
  remote.online = true
  assert.deepEqual(await storage.load('one'), mine)
})

test('marks are the open notes about elements of one page, with edits still in the queue', async (t) => {
  const remote = await paired(t)
  const { page } = note('one')
  await storage.save(note('one'))
  await storage.save(note('two', { page, updated: later(1) }))
  await storage.save(note('done', { page, resolved: true }))
  await storage.save(note('area', { page, subjects: [] }))
  await storage.save(note('elsewhere'))
  const texts = async () => (await storage.marks(page)).map(({ id, comment }) => id + ': ' + comment)
  assert.deepEqual(await texts(), ['two: first', 'one: first'])
  assert.deepEqual((await storage.marks(page))[0], {
    id: 'two',
    comment: 'first',
    updated: later(1),
    subjects: [{ selector: '#go', label: 'Button', tag: 'button' }],
  })

  remote.online = false
  await storage.save(note('one', { comment: 'mine', updated: later(2) }), note('one').updated)
  await storage.remove('two', later(1))
  assert.deepEqual(await texts(), ['one: mine'], 'without the server')
  remote.online = true
  assert.deepEqual(await texts(), ['one: mine'], 'before the queue is sent')
})

test('cleanup drops old delivered copies and keeps the ones still waiting for the server', async (t) => {
  const remote = await paired(t)
  const subjects = note('one').subjects.map((subject) => ({ ...subject, source: { html: '<button>' } }))
  await storage.save(note('delivered', { subjects }))
  await storage.save(note('recent', { updated: new Date().toISOString() }))
  remote.online = false
  await storage.save(note('waiting', { subjects }))
  await storage.pruneCache()
  const db = await database()
  assert.deepEqual(await db.getAllKeys('cache'), ['recent', 'waiting'])
  db.close()
})

test('a draft, a queued edit and a cached copy come back complete', async (t) => {
  const remote = await paired(t)
  const source = { html: '<button class="buy">', testId: 'cart' }
  const [plain] = note('one').subjects
  const mark = { text: 1, names: [2], forms: [2], values: [], shared: [], others: [3], up: 0 }
  const list = (ref: number) => [
    { ...plain, ref, source: { ...source, testId: 'cart-' + ref }, mark: { ...mark, text: ref } },
  ]
  const edits = [{ ref: 1, styles: { width: '40px' } }]
  const audio = { mimeType: 'audio/wav', data: btoa('RIFF0000WAVEfmt ') } as const
  const saved = note('one', {
    subjects: [...list(1), { ...plain, ref: 2 }],
    files: [mockup],
    details: '@1 · style: width: 40px;',
    edits,
    audio,
    words: { [clipKey(audio)]: 'Make it wider' },
  })
  const selection = {
    bounds: saved.bounds,
    outlines: [],
    subjects: saved.subjects,
    excluded: list(3),
    adjustment: { choices: [], base: [], manual: [], removed: list(4) },
  }

  remote.online = false
  await storage.remember(saved.page, draft(saved.page, 'mine', { selection }), null)
  await storage.save(saved)
  assert.deepEqual(
    (await listed(saved.page)).map(({ fileCount, spoken }) => [fileCount, spoken]),
    [[1, 'Make it wider']],
  )
  assert.deepEqual((await storage.draft(saved.page))?.selection, selection)
  assert.deepEqual(await storage.load('one'), saved)

  remote.online = true
  await storage.sync()
  assert.deepEqual(remote.store.get('one'), saved)

  // The service is away, and only the copy in the browser can be edited.
  remote.online = false
  assert.equal((await listed(saved.page))[0].fileCount, 1)
  assert.equal((await listed(saved.page))[0].spoken, 'Make it wider')
  const copied = await storage.load('one')
  assert.deepEqual(copied, saved)
  const solved = { ...copied, resolved: true, updated: later(1) }
  await storage.save(solved, saved.updated)
  remote.online = true
  await storage.sync()
  assert.deepEqual(remote.store.get('one'), solved)
  assert.deepEqual(await storage.cachedOpenCount('https://example.test'), 0)

  // A refused edit becomes a local copy, with the same subjects.
  const edit = { ...saved, comment: 'mine', updated: later(2) }
  remote.online = false
  await storage.save(edit, solved.updated)
  const theirs = { ...saved, comment: 'theirs', updated: later(3) }
  remote.store.save({ id: 'one', updated: theirs.updated }, theirs)
  remote.online = true
  await assert.rejects(storage.sync(), { key: 'pending' })
  const copy = (await listed(saved.page)).find((row) => row.failed)!
  assert.deepEqual(await storage.load(copy.id), { ...edit, id: copy.id })

  await storage.load('one')
  for (const { id, updated } of [copy, theirs]) await storage.remove(id, updated)
  const db = await database()
  assert.deepEqual(await db.getAllKeys('cache'), [], 'nothing stays behind a deleted note')
  db.close()
})

test('later moments stay with their note and are never left out', async (t) => {
  const remote = await paired(t)
  const next: Moment = { ...moment(note('one')), comment: 'then', steps: [{ kind: 'click', tag: 'a' }] }
  const saved = note('one', { moments: [next] })
  remote.online = false
  await storage.save(saved)
  assert.deepEqual(
    (await listed(saved.page)).map(({ momentCount }) => momentCount),
    [2],
  )
  assert.deepEqual(await storage.load('one'), saved)
  remote.online = true
  await storage.sync()
  assert.deepEqual(remote.store.get('one'), saved)
  assert.deepEqual(await storage.load('one'), saved)

  // The service refuses the note. The edit waits whole, and the note stays as it was.
  const { fetch } = globalThis
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) =>
    remote.online && String(init?.body).includes('"moments"')
      ? new Response('{}', { status: 400 })
      : fetch(url, init),
  )
  const edit = { ...saved, comment: 'mine', updated: later(1) }
  await assert.rejects(storage.save(edit, saved.updated), { key: 'serverError', status: 400 })
  remote.online = false
  await storage.save(edit, saved.updated)
  remote.online = true
  await assert.rejects(storage.sync(), { key: 'pending' })
  const copy = (await listed(saved.page)).find((row) => row.failed)!
  assert.deepEqual(await storage.load(copy.id), { ...edit, id: copy.id })
  assert.deepEqual(remote.store.get('one'), saved)
})

test('a recording goes to the draft of its own tab or to a free place', async () => {
  const page = 'https://example.test/board'
  const clip = { mimeType: 'audio/webm', data: 'bmV3' } as const
  const other = { mimeType: 'audio/webm', data: 'b2xk' } as const
  const keys = [page, page + '\nsecond']
  const found = async () =>
    (await Promise.all(keys.map(storage.draft))).map(
      (d) => d && [d.comment, d.audio?.data, ...(d.moreAudio ?? []).map(({ data }) => data)],
    )

  const first = await storage.remember(keys[0], draft(page, 'A', { audio: other }), null, 'tab A')
  await storage.keepRecording({ page }, clip, 'tab B')
  assert.deepEqual(await found(), [
    ['A', 'b2xk'],
    ['', 'bmV3'],
  ])

  // Both places are taken by other tabs.
  await storage.keepRecording({ page, revision: 'gone' }, clip, 'tab C')
  assert.deepEqual(await found(), [
    ['A', 'b2xk'],
    ['', 'bmV3'],
  ])

  // The tab has written since the recording began, or has only read the draft.
  const second = (await storage.draft(keys[1]))!.revision!
  await storage.remember(keys[1], draft(page, 'B'), second, 'tab B')
  await storage.keepRecording({ page, revision: second }, clip, 'tab B')
  await storage.keepRecording({ page, revision: first as string }, clip, 'tab D')
  assert.deepEqual(await found(), [
    ['A', 'b2xk', 'bmV3'],
    ['B', 'bmV3'],
  ])
})

test('a draft keeps every field and a tab with an old revision cannot replace it', async () => {
  const page = 'https://example.test/'
  const mine = draft(page, 'mine', {
    audio: { mimeType: 'audio/webm', data: 'YWJj' },
    moreAudio: [{ mimeType: 'audio/webm', data: 'ZGVm' }],
    words: { 'any-key': 'Make it wider' },
    files: [mockup],
    edits: [{ ref: 1, texts: [{ part: 0, from: 'a', to: 'b' }] }],
    shot: 'pair',
    restricted: true,
    masked: true,
    editId: 'one',
    editRevision: later(1),
    preservePictures: true,
    pictured: '10:1',
    selection: {
      bounds: { x: 1, y: 2, w: 3, h: 4 },
      outlines: [],
      subjects: note('one').subjects,
      excluded: [],
      adjustment: undefined,
    },
    moments: [moment(note('one'))],
    at: 1,
    steps: [{ kind: 'click', tag: 'a' }],
  })
  const revision = await storage.remember(page, mine, null)
  assert.ok(revision)
  assert.deepEqual(await storage.draft(page), { ...mine, revision })
  assert.equal(await storage.remember(page, draft(page, 'stale'), null), false)
  assert.equal(await storage.remember(page, null, 'other'), false)
  assert.equal((await storage.draft(page))?.comment, 'mine')
  assert.equal(await storage.remember(page, null, revision), null)
  assert.equal(await storage.draft(page), undefined)
})

// The storage remembers which notes were read, so each test has notes of its own.
const pictured = (id: string): Note =>
  note(id, {
    pictures: [{ view: 'close', url: png(10, 10, 'pinned'), width: 10, height: 10 }],
    markup: {
      frames: [{ view: 'close', area: note(id).bounds, background: png(10, 10) }],
      pins: [{ number: 1, x: 1, y: 1, scope: 'close', text: 'here' }],
      baseDetails: '',
    },
  })
const encode = async ({ url, width, height }: Omit<Picture, 'view'>) =>
  small(width, height, url === png(10, 10) ? '' : 'pinned')
const compressed = <T extends Moment>(original: T): T => ({
  ...original,
  pictures: [{ ...original.pictures[0], url: small(10, 10, 'pinned') }],
  markup: {
    ...original.markup!,
    frames: [{ ...original.markup!.frames[0], background: small(10, 10) }],
  },
})

test('pictures become smaller in the service and in the copy of the browser', async (t) => {
  const remote = await paired(t)
  const moments = [moment(note('copied', { pictures: [], markup: undefined })), moment(pictured('copied'))]
  const original = { ...pictured('copied'), moments }
  const packed = { ...compressed(original), moments: [moments[0], compressed(moments[1])] }
  await storage.save(original)
  const webp: boolean[] = []
  await storage.compress((picture, allowed) => {
    webp.push(allowed)
    return encode(picture)
  })
  assert.deepEqual(webp, [true, false, true, false], 'the picture under the pins stays PNG')
  assert.deepEqual(remote.store.get('copied'), packed)
  remote.online = false
  assert.deepEqual(await storage.load('copied'), packed)
})

test('a note that is edited or waits for the service keeps its pictures', async (t) => {
  const remote = await paired(t)
  const names = ['drafted', 'opened', 'queued', 'free']
  for (const name of names) await storage.save(pictured(name))
  const { page } = pictured('drafted')
  const place = page + '\nsecond'
  const revision = await storage.remember(place, draft(page, 'mine', { editId: 'drafted' }), null)
  // The editor has the note, and its draft is not stored yet.
  await storage.load('opened')
  const db = await database()
  const queued = pictured('queued')
  await db.put('pending', { id: 'queued', updated: queued.updated, note: queued }, 'queued')
  const kept = () => names.filter((name) => remote.store.get(name).pictures[0].url === png(10, 10, 'pinned'))
  await storage.compress(encode)
  assert.deepEqual(kept(), ['drafted', 'opened', 'queued'])

  await storage.remember(place, null, String(revision))
  await db.delete('pending', 'queued')
  db.close()
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 61_000)
  await storage.compress(encode)
  assert.deepEqual(kept(), [])
})

test('a save does not wait for the compression and wins over its result', async (t) => {
  const remote = await paired(t)
  const original = pictured('raced')
  await storage.save(original)
  const mine = { ...original, comment: 'mine', updated: later(1) }
  let saved: boolean | undefined
  await storage.compress(async (picture) => {
    saved ??= await storage.save(mine, original.updated)
    return encode(picture)
  })
  assert.equal(saved, true)
  assert.deepEqual(remote.store.get('raced'), mine)
  await storage.compress(encode)
  assert.deepEqual(remote.store.get('raced'), compressed(mine))
})

test('an edit that begins during the compression keeps the pictures', async (t) => {
  const remote = await paired(t)
  const original = pictured('begun')
  await storage.save(original)
  let revision: string | null | false = null
  await storage.compress(async (picture) => {
    revision ||= await storage.remember(
      original.page,
      draft(original.page, 'mine', { editId: 'begun' }),
      null,
    )
    return encode(picture)
  })
  assert.ok(revision)
  assert.deepEqual(remote.store.get('begun'), original)
})

test('pictures that do not become smaller are tried once, a few notes at a time', async (t) => {
  const remote = await paired(t)
  for (const name of ['large', 'huge', 'vast']) await storage.save(pictured(name))
  let tried = 0
  const useless = async () => {
    tried++
    return undefined
  }
  await storage.compress(useless, 2)
  assert.equal(tried, 4)
  await storage.compress(useless, 2)
  await storage.compress(useless, 2)
  assert.equal(tried, 6)
  assert.deepEqual(remote.store.get('large'), pictured('large'))
})

test('a service that refuses or stops leaves the originals', async (t) => {
  const remote = await paired(t)
  const original = pictured('away')
  await storage.save(original)
  const { fetch } = globalThis
  let refuses = true
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) =>
    refuses && input.includes('/unpacked') ? new Response('{}', { status: 404 }) : fetch(input, init),
  )
  await assert.rejects(
    storage.compress(async () => assert.fail('nothing to encode')),
    { status: 404 },
  )
  refuses = false
  await assert.rejects(
    storage.compress(async (picture) => {
      remote.online = false
      return encode(picture)
    }),
    TypeError,
  )
  assert.deepEqual(remote.store.get('away'), original)
  assert.deepEqual(await storage.load('away'), original)
})
