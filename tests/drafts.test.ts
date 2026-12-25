import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { drafts, draftStatus } from '#src/editor/drafts.ts'
import { t } from '#src/locale/index.ts'
import { database, draft, reset, storage } from './browser.ts'

const board = 'https://example.test/?state=board'
const card = 'https://example.test/?entity=card'
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

beforeEach(reset)

// Each journal stands for one tab. They all share the extension database.
function setup() {
  const store = { draft: storage.draft, remember: storage.remember }
  return { store, journal: drafts(store) }
}
const saved = async (page: string) => (await storage.draft(page))?.comment
async function stored(page: string, comment: string) {
  const db = await database()
  await db.put('drafts', { ...draft(page, comment), revision: 'stored' }, page)
  db.close()
}

test('a quick return reads the snapshot queued before leaving, not a later edit or an older write', async () => {
  const { journal, store } = setup()
  const gate = deferred<void>()
  const write = store.remember
  store.remember = async (page, value, base) => {
    if (page === board) await gate.promise
    return write(page, value, base)
  }
  const data = draft(board, 'first')
  const first = journal.remember(board, data)
  data.comment = 'second'
  const second = journal.remember(board, data)
  data.comment = 'outside'
  const back = journal.read(board)
  await journal.remember(card, draft(card, 'separate'))
  assert.equal((await journal.read(card)).draft?.comment, 'separate')
  gate.resolve()
  assert.equal((await back).draft?.comment, 'second')
  assert.deepEqual(await Promise.all([first, second]), ['saved', 'saved'])
})

test('a late successful save clears only its submitted draft before a new visit writes', async () => {
  const { journal } = setup()
  await stored(board, 'submitted')
  await journal.read(board)
  const gate = deferred<boolean>()
  const result = journal.save(board, () => gate.promise)
  await journal.remember(card, draft(card, 'unrelated'))
  const back = journal.read(board)
  const newEdit = journal.remember(board, draft(board, 'next'))
  gate.resolve(false)
  assert.deepEqual(await result, { synced: false, cleanup: 'saved' })
  assert.equal((await back).draft, undefined)
  await newEdit
  assert.equal(await saved(board), 'next')
  assert.equal(await saved(card), 'unrelated')
})

test('a draft typed after another tab sent its note survives a reload', async () => {
  const { journal, store } = setup()
  const other = drafts(store)
  await stored(board, 'shared')
  await Promise.all([journal.read(board), other.read(board)])
  await other.remember(board, draft(board, 'other tab'))
  await other.save(board, async () => true)
  const result = await journal.remember(board, draft(board, 'mine'))
  assert.equal((await drafts(store).read(board)).draft?.comment, 'mine')
  assert.equal(result, 'saved')
})

test('two tabs with different drafts keep both, and a reload offers the choice', async () => {
  const { journal, store } = setup()
  const other = drafts(store)
  await Promise.all([journal.read(board), other.read(board)])
  const voice = { audio: { mimeType: 'audio/webm', data: 'YWJj' } } as const
  await other.remember(board, draft(board, 'theirs', voice))
  const result = await journal.remember(board, draft(board, 'mine'))
  assert.deepEqual((await storage.draft(board))?.audio, voice.audio)
  const open = (second: boolean) =>
    drafts(store).read(board, (...both) => {
      assert.deepEqual(
        both.map(({ page, comment }) => [page, comment]),
        [
          [board, 'mine'],
          [board, 'theirs'],
        ],
      )
      return second
    })
  assert.equal((await open(true)).draft?.comment, 'mine')
  assert.equal((await open(false)).draft?.comment, 'theirs')
  assert.equal(result, 'separate')

  // A tab that already works on one of them goes on without a question.
  const ask = () => assert.fail('asked again')
  assert.equal(await journal.remember(board, draft(board, 'mine, longer')), 'saved')
  assert.equal((await journal.read(board, ask)).draft?.comment, 'mine, longer')
  assert.equal((await other.read(board, ask)).draft?.comment, 'theirs')

  // Sending one draft leaves the other as the only draft of the page.
  assert.deepEqual(await journal.save(board, async () => true), { synced: true, cleanup: 'saved' })
  assert.equal((await drafts(store).read(board, ask)).draft?.comment, 'theirs')
})

test('a third draft stays in its own tab until a place is free', async () => {
  const { journal, store } = setup()
  const [first, second] = [drafts(store), drafts(store)]
  await Promise.all([journal, first, second].map((tab) => tab.read(board)))
  await first.remember(board, draft(board, 'first'))
  await second.remember(board, draft(board, 'second'))
  const mine = draft(board, 'third')
  assert.equal(await journal.remember(board, mine), 'full')
  assert.deepEqual(await journal.read(board), { draft: mine, failed: true })
  assert.equal(await saved(board), 'first')
  assert.equal((await second.read(board)).draft?.comment, 'second')
  await first.remember(board, null)
  assert.equal(await journal.remember(board, mine), 'saved')
  assert.equal((await second.read(board)).draft?.comment, 'second')
})

test('a write that succeeds withdraws the earlier failure and no other message', async () => {
  const { journal, store } = setup()
  const write = store.remember
  store.remember = async () => {
    throw Error('quota')
  }
  const failure = draftStatus('', await journal.remember(board, draft(board, 'lost once')), t)
  assert.equal(failure, 'Could not save your draft.')
  store.remember = write
  const result = await journal.remember(board, draft(board, 'stored'))
  assert.equal(await saved(board), 'stored')
  assert.equal(draftStatus(failure, result, t), '')
  for (const other of [t('app.saved'), t('app.draftSeparate')])
    assert.equal(draftStatus(other, result, t), other)
})

test('a draft that cannot be removed after sending is reported apart from the sent note', async () => {
  const { journal, store } = setup()
  await journal.remember(board, draft(board, 'sent'))
  const write = store.remember
  store.remember = async () => {
    throw Error('quota')
  }
  assert.deepEqual(await journal.save(board, async () => true), { synced: true, cleanup: 'uncleared' })
  store.remember = write
  assert.equal(await journal.remember(board, null), 'saved')
  assert.equal(await saved(board), undefined)
})

test('a pending save cannot clear a draft changed by another tab since reading it', async () => {
  const { journal, store } = setup()
  await stored(board, 'original')
  const other = drafts(store)
  await Promise.all([journal.read(board), other.read(board)])
  const gate = deferred<boolean>()
  const result = journal.save(board, () => gate.promise)
  await other.remember(board, draft(board, 'next'))
  gate.resolve(true)
  assert.deepEqual(await result, { synced: true, cleanup: 'kept' })
  assert.equal((await journal.read(board)).draft?.comment, 'next')
  assert.deepEqual(await other.save(board, async () => true), { synced: true, cleanup: 'saved' })
  assert.equal(await saved(board), undefined)
})

test('a read failure is distinct from an absent draft and does not poison the next visit', async () => {
  const { journal, store } = setup()
  await stored(board, 'protected')
  const read = store.draft
  store.draft = async () => {
    throw Error('unavailable')
  }
  await assert.rejects(journal.read(board), /unavailable/)
  store.draft = read
  assert.equal((await journal.read(card)).draft, undefined)
  assert.equal((await journal.read(board)).draft?.comment, 'protected')
})

test('a rejected save leaves the draft and a failed draft write survives a return in this tab', async () => {
  const { journal, store } = setup()
  await stored(board, 'original')
  const result = journal.save(board, async () => {
    throw Error('outdated')
  })
  const original = journal.read(board)
  await assert.rejects(result, /outdated/)
  assert.equal((await original).draft?.comment, 'original')
  const write = store.remember
  store.remember = async () => {
    throw Error('quota')
  }
  const newer = draft(board, 'newer')
  assert.equal(await journal.remember(board, newer), 'failed')
  assert.deepEqual(await journal.read(board), { draft: newer, failed: true })
  store.remember = write
  await journal.remember(board, newer)
  const back = await journal.read(board)
  assert.deepEqual([back.draft?.comment, back.failed], ['newer', false])
})
