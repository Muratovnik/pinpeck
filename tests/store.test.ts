import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { root, service } from '#scripts/paths.ts'
import { Store } from '#src/service/store.ts'
import type { Note, Smaller } from '#src/model/note.ts'
import { mockup, moment, png, small } from './browser.ts'

const box = { x: 0, y: 0, w: 1, h: 1 }
const first = '2026-01-01T00:00:00.000Z'
const later = '2026-01-02T00:00:00.000Z'
const last = '2026-01-03T00:00:00.000Z'
const project = 'https://example.org'

function note(id: string, comment: string): Note {
  return {
    id,
    page: project + '/',
    title: 'test',
    created: first,
    updated: first,
    comment,
    bounds: box,
    viewport: box,
    subjects: [],
    details: '',
    pictures: [],
    resolved: false,
  }
}

function workspace(t: TestContext) {
  const tmp = join(root, 'tmp')
  mkdirSync(tmp, { recursive: true })
  assert.equal(realpathSync(tmp), tmp)
  const home = mkdtempSync(join(tmp, 'store-'))
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const file = join(home, 'notes.sqlite')
  const contains = (text: string) =>
    ['', '-wal'].some((suffix) => existsSync(file + suffix) && readFileSync(file + suffix).includes(text))
  const env = { ...process.env, PINPECK_HOME: home, PINPECK_TOKEN: 'test', PINPECK_LANGUAGE: 'en' }
  return { file, contains, env }
}

test('deleted and replaced text leaves the database files while the service runs', (t) => {
  const { file, contains } = workspace(t)
  const store = new Store(file)
  const reader = new Store(file)
  try {
    const long = 'fictional-address-'.repeat(2000)
    store.save({ id: 'kept', updated: first }, note('kept', 'keep this'))
    store.save({ id: 'long', updated: first }, note('long', long))
    const files = [{ ...mockup, name: 'fictional-picture' }]
    store.save({ id: 'short', updated: first }, { ...note('short', 'fictional-name'), files })
    assert.equal(reader.get('long').comment, long)
    assert.deepEqual(reader.get('short').files, files)
    for (const text of ['fictional-address', 'fictional-name', 'fictional-picture'])
      assert.ok(contains(text), text)
    store.save({ id: 'long', updated: later }, { ...note('long', 'fictional-second'), updated: later })
    assert.ok(!contains('fictional-address'))
    store.save({ id: 'long', updated: last })
    store.save({ id: 'short', updated: later })
    for (const text of ['fictional-second', 'fictional-name', 'fictional-picture'])
      assert.ok(!contains(text), text)
    assert.ok(contains('keep this'))
  } finally {
    reader.db.close()
    store.db.close()
  }
})

// A service that does not know a table replaces only the row of a note it resolves or deletes.
test('files and moments survive a change by a service that does not know them and go with the note it deletes', () => {
  const store = new Store(':memory:')
  try {
    const moments = [moment(note('one', 'then'))]
    store.save({ id: 'one', updated: first }, { ...note('one', 'as drawn'), files: [mockup], moments })
    const replace = (updated: string, entry: string) =>
      store.db.exec(`INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures)
        SELECT id,project,page,'${updated}',1,${entry},pictures FROM notes WHERE id='one'`)
    replace(later, `json_set(entry,'$.updated','${later}','$.resolved',json('true'))`)
    assert.deepEqual(store.get('one'), {
      ...note('one', 'as drawn'),
      files: [mockup],
      moments,
      updated: later,
      resolved: true,
    })
    replace(last, 'NULL')
    for (const table of ['files', 'moments'])
      assert.equal(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0)
  } finally {
    store.db.close()
  }
})

const pinned = (id: string, name = ''): Note => ({
  ...note(id, 'pinned'),
  pictures: [{ view: 'close', url: png(40, 20, 'pinned' + name), width: 40, height: 20 }],
  markup: {
    frames: [{ view: 'close', area: box, background: png(40, 20, name) }],
    pins: [{ number: 1, x: 0, y: 0, scope: 'close', text: 'here' }],
    baseDetails: '',
  },
})
const image = (part: Smaller['part'], url: string): Smaller => ({ view: 'close', part, url })

test('smaller pictures replace the originals of the same note and change nothing else', () => {
  const store = new Store(':memory:')
  try {
    const moments = [moment(pinned('one', 'second'))]
    const original = { ...pinned('one'), files: [mockup], moments }
    store.save({ id: 'one', updated: first }, original)
    const seen = store.list(project, 0, 10, 'changes')
    const picture = small(40, 20, 'pinned')
    const background = small(40, 20)
    const pack = (images: Smaller[], updated = first) => store.pack({ id: 'one', updated }, images)

    assert.throws(() => pack([image('picture', picture)], later), { status: 409 })
    assert.throws(() => store.pack({ id: 'none', updated: first }, []), { status: 404 })
    for (const wrong of [
      image('background', small(40, 21)),
      image('background', small(41, 20)),
      image('background', 'data:image/webp;base64,YWJj'),
      image('background', small(40, 20, 'longer'.repeat(100))),
      { ...image('background', background), view: 'screen' as const },
      { ...image('background', background), moment: 1 },
    ])
      assert.throws(() => pack([image('picture', picture), wrong]), { status: 400 })
    assert.deepEqual(store.get('one'), original)

    const second = { ...image('picture', small(40, 20, 'second')), moment: 0 }
    pack([image('picture', picture), image('background', background), second])
    const packed = structuredClone(original)
    packed.pictures[0].url = picture
    packed.markup!.frames[0].background = background
    packed.moments[0].pictures[0].url = second.url
    assert.deepEqual(store.get('one'), packed)
    assert.deepEqual(store.list(project, 0, 10, 'changes'), seen)
    assert.throws(() => pack([image('picture', picture)]), { status: 400 }, 'nothing is gained')

    const guard = { id: 'one', project, updated: first }
    const { updated } = store.save(guard, undefined, { guard, resolved: true })
    assert.deepEqual(store.get('one'), { ...packed, resolved: true, updated })
  } finally {
    store.db.close()
  }
})

test('an answer to a comment that was replaced without it does not count as given', () => {
  const store = new Store(':memory:')
  const answered = () => store.list(project, 0, 10, 'open').items[0].replied
  try {
    store.save({ id: 'one', updated: first }, note('one', 'before'))
    store.reply({ id: 'one', project, updated: first }, 'Which one?')
    assert.equal(answered(), true)
    // The database has answers with this fingerprint of such a note, and they still count.
    const { answered: stored } = store.db.prepare('SELECT answered FROM replies').get()!
    assert.equal(stored, '53c7aeef3d5720aca624de0f55684daecdabd215693726334134dd462e2803f6')
    // A service that does not know the answers writes the row and leaves them.
    store.db
      .prepare(
        `INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures)
        SELECT id,project,page,?,resolved,json_set(entry,'$.comment','after'),pictures FROM notes`,
      )
      .run(later)
    assert.equal(answered(), undefined)
    assert.equal(store.get('one').reply?.text, 'Which one?')

    // The user can answer with a pin, a file or a later moment as well.
    for (const [day, change] of [
      { details: '1. The left one' },
      { files: [{ name: 'a.png', mimeType: 'image/png' as const, data: 'YWJj', width: 1, height: 1 }] },
      { moments: [moment(note('one', 'then'))] },
      { moments: [moment(note('one', 'then this one'))] },
    ].entries()) {
      const { updated } = store.get('one')
      store.reply({ id: 'one', project, updated }, 'Which one?')
      assert.equal(answered(), true)
      const next = `2099-01-0${day + 1}T00:00:00.000Z`
      store.save({ id: 'one', updated: next }, { ...store.get('one'), ...change, updated: next })
      assert.equal(answered(), undefined)
    }
  } finally {
    store.db.close()
  }
})

test('a note is offered for compression once for the pictures it has', () => {
  const store = new Store(':memory:')
  const offered = () => store.unpacked().map(({ id }) => id)
  try {
    store.save({ id: 'text', updated: first }, note('text', 'no pictures'))
    store.save({ id: 'one', updated: first }, pinned('one'))
    store.save({ id: 'two', updated: first }, pinned('two'))
    assert.deepEqual(offered(), ['two', 'one'])
    store.pack({ id: 'one', updated: first }, [])
    // The finished picture can be WebP too, unlike the one under the pins.
    const webp = 'data:image/webp;base64,YWJj'
    store.pack({ id: 'two', updated: first }, [image('picture', webp)])
    // The answer to the save was lost, and the first browser sends the note again.
    store.save({ id: 'two', updated: first, ifMatch: first }, pinned('two'))
    assert.equal(store.get('two').pictures[0].url, webp)
    assert.deepEqual(offered(), [])

    const guard = { id: 'one', project, updated: first }
    const { updated } = store.save(guard, undefined, { guard, resolved: true })
    assert.deepEqual(offered(), [], 'closing a note does not change its pictures')
    const next = new Date(Date.parse(updated) + 1).toISOString()
    store.save({ id: 'one', updated: next, ifMatch: updated }, { ...pinned('one', 'edited'), updated: next })
    assert.deepEqual(offered(), ['one'])
    store.pack({ id: 'one', updated: next }, [])

    // A service that does not know the table writes the whole row.
    store.db
      .prepare(
        `INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures)
        SELECT id,project,page,updated,resolved,entry,? FROM notes WHERE id='two'`,
      )
      .run(JSON.stringify(pinned('two').pictures))
    assert.deepEqual(offered(), ['two'])

    // Only a later moment has a picture.
    const moments = [moment(pinned('three'))]
    store.save({ id: 'three', updated: first }, { ...note('three', 'then'), moments })
    assert.deepEqual(offered(), ['three', 'two'])
    store.pack({ id: 'three', updated: first }, [])
    assert.deepEqual(offered(), ['two'])

    store.save({ id: 'one', updated: '2099-01-01T00:00:00.000Z' })
    for (const id of ['two', 'three']) store.save({ id, updated: later })
    assert.deepEqual(offered(), [])
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM packed').get()?.n, 0)
  } finally {
    store.db.close()
  }
})

test('compact clears text left without secure deletion and keeps notes and cursors', (t) => {
  const { file, contains, env } = workspace(t)
  const compact = () =>
    spawnSync(process.execPath, [service, 'compact'], { env, windowsHide: true, encoding: 'utf8' })
  const store = new Store(file)
  store.save({ id: 'old', updated: first }, note('old', 'fictional-address-'.repeat(20000)))
  store.save({ id: 'kept', updated: first }, note('kept', 'keep this'))
  store.db.exec('PRAGMA secure_delete=OFF')
  store.db
    .prepare('INSERT OR REPLACE INTO notes(id,project,page,updated) VALUES(?,?,?,?)')
    .run('old', project, project + '/', later)
  const changes = store.list(project, 0, 10, 'changes')
  store.db.close()
  assert.ok(contains('fictional-address'))
  const size = readFileSync(file).length

  const { status, stdout, stderr } = compact()
  assert.equal(status, 0, stderr)
  assert.match(stdout, /compacted/i)
  assert.ok(!contains('fictional-address'))
  assert.ok(readFileSync(file).length < size)
  const reopened = new Store(file)
  assert.deepEqual(reopened.list(project, 0, 10, 'changes'), changes)
  assert.equal(reopened.get('kept').comment, 'keep this')
  reopened.save({ id: 'next', updated: first }, note('next', 'new'))
  assert.equal(reopened.list(project, changes.cursor, 10, 'changes').items[0].id, 'next')
  reopened.db.close()

  const busy = new DatabaseSync(file)
  busy.exec('BEGIN')
  busy.prepare('SELECT count(*) FROM notes').get()
  try {
    const refused = compact()
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /in use.*close/i)
    assert.doesNotMatch(refused.stderr, /\.ts:\d/)
  } finally {
    busy.close()
  }
})

test('an internal failure names its cause on stderr without the note', async (t) => {
  const { file, env } = workspace(t)
  const child = spawn(process.execPath, [service, 'serve', '--ephemeral'], { env, windowsHide: true })
  let errors = ''
  child.stderr.on('data', (chunk) => (errors += chunk))
  const closed = once(child, 'close')
  try {
    const [ready] = await once(child.stdout, 'data')
    const request = (id: string, body?: unknown) =>
      fetch('http://127.0.0.1:' + Number.parseInt(String(ready), 10) + '/notes/' + id, {
        method: body ? 'PUT' : 'GET',
        headers: { Authorization: 'Bearer test' },
        body: JSON.stringify(body),
      })
    assert.equal((await request('absent')).status, 404)
    assert.equal((await request('invalid', { comment: 'fictional-comment' })).status, 400)
    const db = new DatabaseSync(file)
    db.exec('DROP TABLE markup')
    db.close()
    for (const reply of [await request('absent'), await request('new', note('new', 'fictional-comment'))]) {
      assert.equal(reply.status, 500)
      assert.deepEqual(await reply.json(), { error: 'Request failed' })
    }
  } finally {
    child.kill()
    await closed
  }
  assert.equal(errors.match(/no such table: (?:main\.)?markup/g)?.length, 2, errors)
  assert.match(errors, /ERR_SQLITE_ERROR/)
  assert.match(errors, /store\.ts:\d/)
  assert.doesNotMatch(errors, /fictional|absent/)
})
