import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import metadata from '#package' with { type: 'json' }
import { exchange, frame, replyBody } from '#scripts/native-exchange.ts'
import { root } from '#scripts/paths.ts'

function run(input: Buffer, malformed = false) {
  const tmp = join(root, 'tmp')
  mkdirSync(tmp, { recursive: true })
  assert.equal(realpathSync(tmp), tmp)
  const home = mkdtempSync(join(tmp, 'native-'))
  try {
    const { ready, replies } = exchange(input, home, process.env.PINPECK_TEST_INSTALL, malformed ? 1 : 0)
    assert.equal(existsSync(join(home, 'key')), false)
    assert.deepEqual(ready, { ready: true, version: metadata.version })
    return replies
  } finally {
    for (const suffix of ['', '-shm', '-wal']) {
      const file = join(home, 'notes.sqlite' + suffix)
      if (existsSync(file)) unlinkSync(file)
    }
    rmdirSync(home)
  }
}

test('native pipelined writes, chunked reads and conditional deletes share the note contract', () => {
  const box = { x: 0, y: 0, w: 1, h: 1 }
  const updated = '2026-01-01T00:00:00.000Z'
  const next = '2026-01-02T00:00:00.000Z'
  const note = {
    id: 'abc',
    created: updated,
    updated,
    page: 'https://example.org/demo',
    title: 'test',
    comment: '📌'.repeat(300000),
    bounds: box,
    subjects: [],
    viewport: box,
    details: '',
    pictures: [],
    resolved: false,
  }
  const path = '/notes/abc'
  const deletion = { method: 'DELETE', path: path + '?updated=' + next } as const
  const replies = run(
    Buffer.concat([
      frame({ id: 8, method: 'PUT', path, body: '{' }),
      frame({ id: 2, method: 'PUT', path, body: JSON.stringify(note) }),
      frame({ id: 3, ...deletion, ifMatch: JSON.stringify(next) }),
      frame({ id: 4, method: 'GET', path }),
      frame({ id: 5, ...deletion, ifMatch: JSON.stringify(updated) }),
      frame({ id: 6, method: 'GET', path }),
    ]),
  )
  assert.deepEqual(
    replies.filter((r) => r.done).map((r) => [r.id, r.status]),
    [
      [8, 400],
      [2, 200],
      [3, 409],
      [4, 200],
      [5, 200],
      [6, 404],
    ],
  )
  const chunks = replies.filter((r) => r.id === 4)
  assert.ok(chunks.length > 1)
  assert.equal(chunks.at(-1)?.done, true)
  assert.deepEqual(replyBody(replies, 4), note)
})

test('native host rejects truncated and oversized input before dispatch', () => {
  assert.deepEqual(run(Buffer.from([4, 0, 0, 0, 123]), true), [])
  assert.deepEqual(run(Buffer.from([255, 255, 255, 255]), true), [])
})
