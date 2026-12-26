import test from 'node:test'
import { Resvg } from '@resvg/resvg-js'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { realpathSync, mkdirSync, mkdtempSync, rmdirSync, unlinkSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { root, service } from '#scripts/paths.ts'
import { editLines, type Edit } from '#src/model/edits.ts'
import { MAX_FILE_BYTES, MAX_FILES, MAX_LAYERS_TEXT } from '#src/model/files.ts'
import { MAX_MOMENTS } from '#src/model/moments.ts'
import { clipKey } from '#src/model/words.ts'
import type { AudioClip } from '#src/model/audio.ts'
import { mockup } from './browser.ts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

function png(width: number, height: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`
  return 'data:image/png;base64,' + new Resvg(svg).render().asPng().toString('base64')
}

// The limit is for all the parts together, and a busy machine needs several times the usual ten seconds.
test('loopback and stdio share guarded durable notes', { timeout: 90000 }, async (t) => {
  const tmp = join(root, 'tmp')
  mkdirSync(tmp, { recursive: true })
  assert.equal(realpathSync(tmp), tmp)
  const home = mkdtempSync(join(tmp, 'svc-'))
  const env = { PINPECK_HOME: home, PINPECK_TOKEN: 'local-test', PINPECK_LANGUAGE: 'en' }
  const installed = process.env.PINPECK_TEST_INSTALL
  const file = installed ? join(installed, 'server.mjs') : service
  const child = spawn(process.execPath, [file, 'serve', '--ephemeral'], {
    env: { ...process.env, ...env },
    windowsHide: true,
  })
  const client = new Client({ name: 'local-test', version: '1' })
  t.after(async () => {
    await client.close()
    if (child.exitCode === null && !child.signalCode) {
      const stopped = once(child, 'exit')
      child.kill()
      await stopped
    }
    for (const suffix of ['', '-shm', '-wal']) {
      const file = join(home, 'notes.sqlite' + suffix)
      if (existsSync(file)) unlinkSync(file)
    }
    rmdirSync(home)
  })
  const ready = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('Cannot start ingestion')
    }),
  ])
  assert.match(String(ready[0]), /pairing key: local-test/)
  const transport = installed
    ? { command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/c', 'Pinpeck.cmd', 'mcp'], cwd: installed }
    : { command: process.execPath, args: [file, 'mcp'] }
  await client.connect(new StdioClientTransport({ ...transport, env }))
  const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
  const read = async (name: string, args: Record<string, unknown>) => {
    const reply = await call(name, args)
    assert.ok(!reply.isError)
    return reply.content as { text: string; data: string; mimeType: string }[]
  }
  const headers = {
    Authorization: 'Bearer local-test',
    Origin: 'chrome-extension://' + 'a'.repeat(32),
  }
  const base = 'http://127.0.0.1:' + Number.parseInt(String(ready[0]), 10)
  let sequence = 0
  const fetchLocal = async (path: string, init: RequestInit = {}) => {
    const number = ++sequence
    // Even an unauthorized probe can leave a socket for the next request to reuse as it closes.
    const fields = new Headers(init.headers)
    fields.set('Connection', 'close')
    try {
      return await fetch(base + path, { ...init, headers: fields })
    } catch (cause) {
      throw new Error(`Service request ${number} (${init.method ?? 'GET'}) failed`, { cause })
    }
  }
  const request = (path: string, method = 'GET', body?: unknown, match?: string) =>
    fetchLocal(path, {
      headers: match ? { ...headers, 'If-Match': match } : headers,
      method,
      body: JSON.stringify(body),
    })
  assert.equal((await fetchLocal('/ready')).status, 401)
  assert.equal(
    (await fetchLocal('/ready', { headers: { ...headers, Origin: 'https://example.org' } })).status,
    403,
  )
  const project = 'https://example.org'
  const page = project + '/demo?a=1&b=2#header'
  const box = { x: 0, y: 0, w: 1, h: 1 }
  const updated = '2026-01-01T00:00:00.000Z'
  const url = png(1, 1)
  const data = url.split(',')[1]
  const note = {
    id: 'abc',
    created: updated,
    updated,
    page,
    title: 'test',
    comment: 'abc',
    bounds: box,
    subjects: [],
    viewport: box,
    details: '',
    pictures: [{ view: 'close', url, width: 1, height: 1 }],
    resolved: false,
  }
  const path = '/notes/abc'
  const scope = { project, id: note.id }
  const guard = { ...scope, page, updated }
  for (const mismatch of [{ width: 2 }, { height: 2 }]) {
    const pictures = [{ ...note.pictures[0], ...mismatch }]
    assert.equal((await request(path, 'PUT', { ...note, pictures })).status, 400)
  }
  assert.equal((await request(path)).status, 404)
  const pending = read('wait_for_changes', { project, seconds: 3 })
  for (let i = 0; i < 2; i++) assert.equal((await request(path, 'PUT', note)).status, 200)
  assert.equal(JSON.parse((await pending)[0].text).items[0].id, 'abc')
  assert.equal((await request(path, 'PUT', { ...note, comment: 'clash' })).status, 409)
  assert.deepEqual(await (await request(path)).json(), note)
  const entries = await (await request('/notes?page=' + encodeURIComponent(page))).json()
  assert.deepEqual(entries[0].views, ['close'])
  assert.ok(!entries[0].pictures)
  const metadata = await read('read_note', scope)
  assert.equal(metadata.length, 1)
  assert.equal(JSON.parse(metadata[0].text).comment, 'abc')
  assert.deepEqual(JSON.parse(metadata[0].text).pageData, { title: 'test', subjects: [] })
  assert.deepEqual(JSON.parse(metadata[0].text).pictures, [{ view: 'close', width: 1, height: 1 }])
  const images = await read('read_note', { ...scope, views: ['close'] })
  assert.equal(images[1].data, data)
  assert.equal(images[1].mimeType, 'image/png')
  assert.ok((await call('read_note', { ...scope, project: 'https://other.example' })).isError)
  assert.ok((await call('delete_note', { ...guard, page: project })).isError)
  const resolved = JSON.parse((await read('resolve_note', guard))[0].text)
  const future = '2099-01-01T00:00:00.000Z'
  const stale = { ...note, updated: future }
  const remove = path + '?updated=' + future
  assert.equal((await request(path, 'PUT', stale, JSON.stringify(updated))).status, 409)
  assert.equal((await request(remove, 'DELETE', undefined, JSON.stringify(updated))).status, 409)
  assert.deepEqual(await (await request(path)).json(), { ...note, ...resolved, resolved: true })
  assert.ok((await call('delete_note', guard)).isError)
  assert.equal(JSON.parse((await read('list_notes', { project }))[0].text).items.length, 0)
  const reopened = JSON.parse((await read('reopen_note', { ...guard, ...resolved }))[0].text)
  await read('delete_note', { ...guard, ...reopened })
  assert.equal((await request(path)).status, 404)
  assert.equal((await request(path, 'PUT', stale)).status, 409)
  assert.equal((await request(remove, 'DELETE', undefined, JSON.stringify(reopened.updated))).status, 409)
  for (let i = 0; i < 2; i++)
    assert.equal((await request('/notes/offline?updated=' + updated, 'DELETE')).status, 200)
  assert.equal((await request('/notes/offline', 'PUT', { ...note, id: 'offline' })).status, 409)

  await t.test('pin edits survive resolution and expose only picture-local comments', async () => {
    const project = 'https://pins.example'
    const page = project + '/'
    const id = 'pins'
    const path = '/notes/' + id
    const close = { view: 'close', area: { x: 10, y: 20, w: 40, h: 20 }, background: png(80, 40) }
    const screen = { view: 'screen', area: { x: 0, y: 0, w: 100, h: 80 }, background: png(50, 80) }
    const shared = { number: 1, scope: 'both', x: 30, y: 25, text: 'align' }
    const edge = { number: 2, scope: 'close', x: 49.9, y: 39.9, text: 'crop' }
    const markup = { frames: [screen, close], pins: [shared, edge], baseDetails: 'layout' }
    const pictures = [
      { view: 'close', width: 80, height: 40, url: close.background },
      { view: 'screen', width: 50, height: 80, url: screen.background },
    ]
    const named = { label: 'Save', tag: 'button', selector: '#save', purpose: 'change' }
    const subjects = [
      { ...named, ref: 1, box: { x: 20, y: 30, w: 20, h: 20 }, pin: [0.5, 0.25] },
      { ...named, ref: 2, box: { x: 60, y: 60, w: 10, h: 10 } },
    ]
    const record = { ...note, page, id, pictures, subjects, details: 'layout\n1 align\n2 crop' }
    const put = (layer: unknown) => request(path, 'PUT', { ...record, markup: layer })
    for (const invalid of [
      { frames: [screen, screen] },
      { independentViews: true },
      { frames: [screen, { ...close, background: undefined }] },
      { frames: [screen, { ...close, background: png(80, 41) }] },
      { frames: [{ ...screen, background: png(49, 80) }, close] },
      { frames: [screen, { ...close, background: 'data:image/png;base64,QQ==' }] },
      { frames: [screen, { ...close, area: { ...close.area, w: 0 } }] },
      { pins: [edge] },
      { pins: [shared, shared] },
      { pins: [{ ...shared, x: 50 }] },
      { pins: [{ ...shared, text: '  ' }] },
      { pins: [{ ...shared, audio: { mimeType: 'audio/wav', data: 'QQ==' } }] },
    ])
      assert.equal((await put({ ...markup, ...invalid })).status, 400)
    assert.equal((await request(path)).status, 404)
    for (let i = 0; i < 2; i++) assert.equal((await put(markup)).status, 200)
    assert.equal((await put({ ...markup, pins: [{ ...shared, x: 31 }, edge] })).status, 409)
    const entries = await (await request('/notes?page=' + encodeURIComponent(page))).json()
    assert.equal(entries.length, 1)
    assert.ok(!('markup' in entries[0]))
    const metadata = await read('read_note', { project, id })
    assert.equal(metadata.length, 1)
    const info = JSON.parse(metadata[0].text)
    assert.ok(!('markup' in info))
    for (const { url } of pictures) assert.ok(!metadata[0].text.includes(url.split(',')[1]))
    assert.equal(info.details, record.details)
    assert.deepEqual(info.pictures, [
      {
        view: 'close',
        width: 80,
        height: 40,
        // The part inside the picture, and nothing for the element outside it.
        elements: [{ ref: 1, x: 20, y: 20, width: 40, height: 20, click: [40, 30] }],
        pins: [
          { number: 1, x: 40, y: 10, text: 'align' },
          { number: 2, x: 79, y: 39, text: 'crop' },
        ],
      },
      {
        view: 'screen',
        width: 50,
        height: 80,
        elements: [
          { ref: 1, x: 10, y: 30, width: 10, height: 20, click: [15, 35] },
          { ref: 2, x: 30, y: 60, width: 5, height: 10 },
        ],
        pins: [{ number: 1, x: 15, y: 25, text: 'align' }],
      },
    ])
    await read('resolve_note', { project, page, id, updated })
    assert.deepEqual((await (await request(path)).json()).markup, markup)
    const clip = (value: string) => ({
      mimeType: 'audio/wav',
      data: Buffer.from('RIFF0000WAVEfmt ' + value).toString('base64'),
    })
    const voice = clip('paired')
    const crop = clip('crop')
    const layer = {
      ...markup,
      pins: [
        { ...shared, number: 7, text: '', audio: voice },
        { ...edge, audio: crop },
      ],
    }
    const voiced = { ...record, updated: '2098-01-01T00:00:00.000Z', markup: layer }
    assert.equal((await request(path, 'PUT', voiced)).status, 200)
    const scope = { project, id }
    await read('resolve_note', { ...scope, page, updated: voiced.updated })
    assert.deepEqual((await (await request(path)).json()).markup, layer)
    const listed = JSON.parse((await read('list_notes', { project, status: 'resolved' }))[0].text).items
    assert.equal(listed.length, 1)
    assert.ok(!('hasAudio' in listed[0]))
    assert.ok(!JSON.stringify(listed).includes(voice.data))
    const expected = [
      { number: 7, x: 40, y: 10, text: '', hasAudio: true },
      { number: 2, x: 79, y: 39, text: 'crop', hasAudio: true },
    ]
    for (const args of [scope, { ...scope, audio: true }]) {
      const blocks = await read('read_note', args)
      assert.equal(blocks.length, 1)
      const metadata = JSON.parse(blocks[0].text)
      assert.ok(!('hasAudio' in metadata))
      assert.deepEqual(metadata.pictures[0].pins, expected)
      assert.deepEqual(metadata.pictures[1].pins, [{ ...expected[0], x: 15, y: 25 }])
      assert.ok(!blocks[0].text.includes(voice.data) && !blocks[0].text.includes(crop.data))
    }
    const selected = await read('read_note', { ...scope, pinAudio: 7 })
    assert.deepEqual(selected.slice(1), [{ type: 'audio', ...voice }])
    const missing = await call('read_note', { ...scope, pinAudio: 1 })
    assert.ok(missing.isError)
    assert.match(JSON.stringify(missing.content), /No audio for pin #1/)
    assert.ok((await call('read_note', { ...scope, pinAudio: 0 })).isError)
    const audio = clip('note')
    const edited = {
      ...voiced,
      updated: '2098-02-01T00:00:00.000Z',
      audio,
      markup: { ...layer, pins: [shared, layer.pins[1]] },
    }
    assert.equal((await request(path, 'PUT', edited)).status, 200)
    assert.ok((await call('read_note', { ...scope, pinAudio: 1 })).isError)
    assert.ok((await call('read_note', { ...scope, pinAudio: 7 })).isError)
    const both = await read('read_note', { ...scope, pinAudio: 2, audio: true })
    assert.deepEqual(both.slice(1), [
      { type: 'audio', ...audio },
      { type: 'audio', ...crop },
    ])
    const replacement = { ...record, updated: future }
    assert.equal((await request(path, 'PUT', replacement)).status, 200)
    assert.deepEqual(await (await request(path)).json(), replacement)
  })

  await t.test('audio stays private until requested and survives revision changes', async () => {
    const project = 'https://audio.example'
    const page = project + '/'
    const id = 'voice'
    const path = '/notes/' + id
    const bytes = Buffer.alloc(2 * 1024 * 1024)
    bytes.write('RIFF0000WAVEfmt ')
    const audio = { mimeType: 'audio/wav', data: bytes.toString('base64') }
    const record = { ...note, page, id, audio }
    for (const invalid of [
      { ...audio, mimeType: 'audio/mpeg' },
      { ...audio, data: 'QQ==' },
      { ...audio, data: audio.data.slice(0, -1) },
      { ...audio, data: Buffer.concat([bytes, Buffer.from([1])]).toString('base64') },
    ])
      assert.equal((await request(path, 'PUT', { ...record, audio: invalid })).status, 400)
    for (let i = 0; i < 2; i++) assert.equal((await request(path, 'PUT', record)).status, 200)
    const other = Buffer.from(bytes)
    other[100] = 1
    assert.equal(
      (await request(path, 'PUT', { ...record, audio: { ...audio, data: other.toString('base64') } })).status,
      409,
    )
    for (const query of ['page=' + encodeURIComponent(page), 'project=' + encodeURIComponent(project)]) {
      const [row] = await (await request('/notes?' + query)).json()
      assert.equal(row.hasAudio, true)
      assert.ok(!('audio' in row))
    }
    const scope = { project, id }
    const listed = JSON.parse((await read('list_notes', { project }))[0].text).items
    assert.equal(listed[0].hasAudio, true)
    assert.ok(!('audio' in listed[0]))
    const metadata = await read('read_note', scope)
    assert.equal(metadata.length, 1)
    assert.equal(JSON.parse(metadata[0].text).hasAudio, true)
    assert.ok(!metadata[0].text.includes(audio.data))
    const rev = JSON.parse((await read('resolve_note', { ...scope, page, updated }))[0].text)
    const response = await read('read_note', { ...scope, audio: true, views: ['close'] })
    assert.deepEqual(response[2], { type: 'audio', ...audio })
    const next = { ...note, id, page, updated: '2099-01-02T00:00:00.000Z' }
    assert.equal((await request(path, 'PUT', next, JSON.stringify(rev.updated))).status, 200)
    assert.equal((await read('read_note', { ...scope, audio: true })).length, 1)
    await read('delete_note', { ...scope, page, updated: next.updated })
  })

  await t.test('several recordings of a note and a pin reach the agent in order', async () => {
    const project = 'https://voices.example'
    const id = 'voices'
    const path = '/notes/' + id
    const clip = (value: string) => ({
      mimeType: 'audio/wav',
      data: Buffer.from('RIFF0000WAVEfmt ' + value).toString('base64'),
    })
    const [a, b, c, d, e] = ['one', 'two', 'three', 'four', 'five'].map(clip)
    const area = { x: 0, y: 0, w: 1, h: 1 }
    const pin = { number: 5, scope: 'close', x: 0, y: 0, text: '' }
    const layer = (pins: object[]) => ({
      frames: [{ view: 'close', area, background: url }],
      pins,
      baseDetails: '',
    })
    const key = (value: object) => clipKey(value as AudioClip)
    const record = {
      ...note,
      id,
      page: project + '/',
      audio: a,
      moreAudio: [b, c],
      markup: layer([{ ...pin, audio: d, moreAudio: [e] }]),
      words: { [key(a)]: 'Move it left', [key(c)]: 'No, right', [key(e)]: 'This one' },
    }
    for (const invalid of [
      { moreAudio: [] },
      { moreAudio: [b, c, d, e] },
      { moreAudio: [{ ...b, data: 'QQ==' }] },
      { markup: layer([{ ...pin, moreAudio: [] }]) },
      { words: { [key(a)]: '' } },
    ])
      assert.equal((await request(path, 'PUT', { ...record, ...invalid })).status, 400)
    for (let i = 0; i < 2; i++) assert.equal((await request(path, 'PUT', record)).status, 200)
    assert.equal((await request(path, 'PUT', { ...record, moreAudio: [c, b] })).status, 409)
    assert.equal((await request(path, 'PUT', { ...record, words: { [key(a)]: 'Move' } })).status, 409)
    assert.deepEqual(await (await request(path)).json(), record)

    const scope = { project, id }
    const [listed] = JSON.parse((await read('list_notes', { project }))[0].text).items
    assert.deepEqual([listed.hasAudio, listed.audioCount], [true, 3])
    assert.equal(listed.transcript, 'Move it left\nNo, right')
    const [row] = await (await request('/notes?project=' + encodeURIComponent(project))).json()
    assert.equal(row.spoken, 'Move it left\nNo, right')
    const [answer, ...sound] = await read('read_note', { ...scope, audio: true, pinAudio: 5 })
    assert.deepEqual(
      sound,
      [a, b, c, d, e].map((clip) => ({ type: 'audio', ...clip })),
    )
    const info = JSON.parse(answer.text)
    assert.equal(info.audioCount, 3)
    assert.equal(info.pictures[0].pins[0].audioCount, 2)
    // An empty text keeps the others beside their recordings.
    assert.deepEqual(info.transcripts, ['Move it left', '', 'No, right'])
    assert.deepEqual(info.pictures[0].pins[0].transcripts, ['', 'This one'])
    assert.ok(!('words' in info))
    for (const { data } of [a, b, c, d, e]) assert.ok(!answer.text.includes(data))
    assert.deepEqual((await read('read_note', { ...scope, audio: 2 })).slice(1), [{ type: 'audio', ...b }])
    const missing = await call('read_note', { ...scope, audio: 4 })
    assert.ok(missing.isError)
    assert.match(JSON.stringify(missing.content), /No recording 4\. The note has 3/)

    // A service that knows only the first of them can still run and resolve the note.
    const db = new DatabaseSync(join(home, 'notes.sqlite'))
    try {
      const { layer: drawn } = db.prepare('SELECT layer FROM markup WHERE id=?').get(id)!
      assert.doesNotMatch(String(drawn), /moreAudio/)
      db.prepare(
        `INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures)
         SELECT id,project,page,updated,1,json_patch(entry,'{"resolved":true}'),pictures FROM notes WHERE id=?`,
      ).run(id)
      db.prepare('INSERT INTO markup VALUES(?,?)').run(id, drawn)
      assert.deepEqual(await (await request(path)).json(), { ...record, resolved: true })
      const { moreAudio: _, words: __, ...single } = record
      const next = { ...single, updated: '2097-01-01T00:00:00.000Z', markup: layer([{ ...pin, audio: d }]) }
      assert.equal((await request(path, 'PUT', next)).status, 200)
      assert.deepEqual(await (await request(path)).json(), next)
      // The database has answers with a fingerprint of these four parts, and they still count.
      const parts = [next.comment, next.details, JSON.stringify(a).length, null]
      const answered = createHash('sha256').update(JSON.stringify(parts)).digest('hex')
      db.prepare('INSERT INTO replies VALUES(?,?,?)').run(id, '{"text":"Done","at":"x"}', answered)
      const [row] = JSON.parse((await read('list_notes', { project }))[0].text).items
      assert.equal(row.replied, true)
      const extra = { ...next, updated: '2097-01-02T00:00:00.000Z', moreAudio: [b] }
      assert.equal((await request(path, 'PUT', extra)).status, 200)
      assert.equal(JSON.parse((await read('list_notes', { project }))[0].text).items[0].replied, undefined)
      // A corrected text is a new task as well.
      await read('reply_to_note', { ...scope, page: record.page, updated: extra.updated, reply: 'Done' })
      const replied = async () => JSON.parse((await read('list_notes', { project }))[0].text).items[0].replied
      assert.equal(await replied(), true)
      const corrected = { ...extra, updated: '2097-01-03T00:00:00.000Z', words: { [key(b)]: 'Move it up' } }
      assert.equal((await request(path, 'PUT', corrected)).status, 200)
      assert.equal(await replied(), undefined)
      await read('delete_note', { ...scope, page: record.page, updated: corrected.updated })
      for (const table of ['recordings', 'words'])
        assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE id=?`).get(id)!.n, 0)
    } finally {
      db.close()
    }
  })

  await t.test('attached pictures and Figma layers are named in the note and sent on request', async () => {
    const project = 'https://files.example'
    const page = project + '/'
    const id = 'drawn'
    const path = '/notes/' + id
    const fragment = { name: 'Card', layers: '- Card [frame] 360 × 200', count: 1, total: 3 }
    const record = { ...note, page, id, files: [mockup, fragment] }
    const large = Buffer.alloc(MAX_FILE_BYTES + 1)
    Buffer.from(mockup.data, 'base64').copy(large)
    for (const files of [
      [],
      Array(MAX_FILES + 1).fill(mockup),
      [{ ...mockup, mimeType: 'image/jpeg' }],
      [{ ...mockup, mimeType: 'image/svg+xml' }],
      [{ ...mockup, data: large.toString('base64') }],
      [{ ...fragment, layers: 'x'.repeat(MAX_LAYERS_TEXT + 1) }],
      [{ ...fragment, count: 4 }],
      [{ ...mockup, ...fragment }],
    ])
      assert.equal((await request(path, 'PUT', { ...record, files })).status, 400)
    for (let i = 0; i < 2; i++) assert.equal((await request(path, 'PUT', record)).status, 200)
    for (const query of ['page=' + encodeURIComponent(page), 'project=' + encodeURIComponent(project)]) {
      const [row] = await (await request('/notes?' + query)).json()
      assert.equal(row.fileCount, 2)
      assert.ok(!('files' in row))
    }
    const scope = { project, id }
    const [listed] = JSON.parse((await read('list_notes', { project }))[0].text).items
    assert.equal(listed.fileCount, 2)
    const metadata = await read('read_note', scope)
    assert.equal(metadata.length, 1)
    assert.deepEqual(JSON.parse(metadata[0].text).files, [
      { name: 'mockup.png', width: 1, height: 1 },
      { name: 'Card', layers: 1, total: 3 },
    ])
    const [{ updated }] = [
      JSON.parse((await read('resolve_note', { ...scope, page, updated: note.updated }))[0].text),
    ]
    const picture = { type: 'image', mimeType: mockup.mimeType, data: mockup.data }
    assert.deepEqual((await read('read_note', { ...scope, files: true })).slice(1), [
      picture,
      { type: 'text', text: 'Figma · Card\n\n- Card [frame] 360 × 200' },
    ])
    const { files: _, ...plain } = { ...record, updated: '2099-01-02T00:00:00.000Z' }
    assert.equal((await request(path, 'PUT', plain, JSON.stringify(updated))).status, 200)
    const without = await read('read_note', { ...scope, files: true })
    assert.equal(without.length, 1)
    assert.ok(!('files' in JSON.parse(without[0].text)))
    await read('delete_note', { ...scope, page, updated: plain.updated })
  })

  await t.test('tools state their effects and list replies mark shortened comments', async () => {
    const { tools } = await client.listTools()
    const read = { readOnlyHint: true, openWorldHint: false }
    const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    assert.deepEqual(Object.fromEntries(tools.map(({ name, annotations }) => [name, annotations])), {
      list_notes: read,
      read_note: read,
      wait_for_changes: read,
      resolve_note: write,
      reopen_note: write,
      reply_to_note: write,
      delete_note: { ...write, destructiveHint: true },
    })
    const project = 'https://long.example'
    const short = 'é📌'.repeat(250)
    for (const [id, comment] of [
      ['short', short],
      ['long', short + ' keep the header'],
    ])
      assert.equal(
        (await request('/notes/' + id, 'PUT', { ...note, id, page: project + '/', comment })).status,
        200,
      )
    for (const [name, args] of [
      ['list_notes', { project }],
      ['wait_for_changes', { project, seconds: 0 }],
    ] as const) {
      const reply = await call(name, args)
      const { items } = JSON.parse((reply.content as { text: string }[])[0].text)
      assert.equal(items.length, 2)
      for (const item of items) assert.equal(item.comment, short)
      assert.ok(!('truncated' in items[0]))
      assert.equal(items[1].truncated, true)
    }
  })

  await t.test('an agent learns why it sees no notes and what to do after a conflict', async () => {
    const local = 'http://localhost:4173'
    const saved = { ...note, id: 'local', page: local + '/' }
    assert.equal((await request('/notes/local', 'PUT', saved)).status, 200)
    const list = async (project: string) => JSON.parse((await read('list_notes', { project }))[0].text)
    const empty = await list('http://127.0.0.1:4173')
    assert.equal(empty.unknownProject, true)
    assert.deepEqual(empty.localProjects, [local])
    assert.ok(!('unknownProject' in (await list(local))))
    const args = { project: local, id: 'local', updated }
    const old = await call('resolve_note', { ...args, updated: '2025-01-01T00:00:00.000Z' })
    assert.match((old.content as { text: string }[])[0].text, /read_note/)
    const [{ text: done }] = await read('resolve_note', args)
    assert.equal((await read('resolve_note', args))[0].text, done)
    assert.ok((await call('delete_note', args)).isError, 'deleting names the page too')
  })

  await t.test('an answer that a client cannot take is refused with a way out', async () => {
    const project = 'https://large.example'
    const url = 'data:image/webp;base64,' + 'AAAA'.repeat(1_500_000)
    const pictures = ['close', 'screen'].map((view) => ({ view, url, width: 10, height: 10 }))
    const record = { ...note, id: 'large', page: project + '/', pictures }
    assert.equal((await request('/notes/large', 'PUT', record)).status, 200)
    const both = await call('read_note', { project, id: 'large', views: ['close', 'screen'] })
    assert.ok(both.isError)
    assert.match((both.content as { text: string }[])[0].text, /one of the views/)
    assert.equal((await read('read_note', { project, id: 'large', views: ['close'] })).length, 2)
  })

  await t.test('an answer of the agent leaves the note as it is and goes with the comment', async () => {
    const project = 'https://reply.example'
    const id = 'reply'
    const path = '/notes/' + id
    const record = { ...note, id, page: project + '/' }
    assert.equal((await request(path, 'PUT', record)).status, 200)
    const args = { project, id, updated }
    const list = async (after = 0) =>
      JSON.parse((await read('wait_for_changes', { project, after, seconds: 0 }))[0].text)
    const { cursor } = await list()
    const text = async () => (await (await request(path)).json()).reply?.text

    const [{ text: answer }] = await read('reply_to_note', { ...args, reply: ' Какой отступ? ' })
    assert.deepEqual(JSON.parse(answer), { id, updated })
    assert.equal(await text(), 'Какой отступ?')
    assert.deepEqual((await list(cursor)).items, [], 'an answer is not a change of the note')
    assert.equal((await list()).items[0].replied, true)
    const [summary] = await (await request('/notes?project=' + encodeURIComponent(project))).json()
    assert.equal(summary.reply.text, 'Какой отступ?')
    for (const reply of ['', 'x'.repeat(501)])
      assert.ok((await call('reply_to_note', { ...args, reply })).isError)
    const late = await call('reply_to_note', { ...args, updated: '2025-01-01T00:00:00.000Z', reply: 'Late' })
    assert.match((late.content as { text: string }[])[0].text, /read_note/)

    // An editor sends the note back with the answer that it has read, which writes nothing.
    const next = (day: number, change: object) => ({
      ...record,
      ...change,
      updated: `2026-02-0${day}T00:00:00.000Z`,
    })
    const forged = { text: 'Forged', at: updated }
    assert.equal((await request(path, 'PUT', next(1, { resolved: true, reply: forged }))).status, 200)
    assert.equal(await text(), 'Какой отступ?')
    // The user changed the comment without having seen the answer.
    const comment = 'Отступ 12 px'
    assert.equal((await request(path, 'PUT', next(2, { comment }))).status, 200)
    assert.equal(await text(), 'Какой отступ?')
    assert.equal((await list()).items[0].replied, undefined)
    const earlier = { text: '', at: updated }
    assert.equal((await request(path, 'PUT', next(3, { comment, reply: earlier }))).status, 200)
    assert.equal(await text(), 'Какой отступ?', 'a newer answer than the one that was read')
    const { at } = summary.reply
    assert.equal((await request(path, 'PUT', next(4, { comment, reply: { text: '', at } }))).status, 200)
    assert.equal(await text(), undefined)
    // The user closed the note before the agent did.
    assert.equal((await request(path, 'PUT', next(5, { comment, resolved: true }))).status, 200)
    const second = await call('resolve_note', { ...args, updated: next(4, {}).updated, reply: 'Готово' })
    assert.match((second.content as { text: string }[])[0].text, /read_note/)
    assert.equal((await request(path, 'PUT', next(6, { comment }))).status, 200)
    const last = { ...args, updated: next(6, {}).updated, reply: 'Готово' }
    const done = JSON.parse((await read('resolve_note', last))[0].text)
    assert.deepEqual(JSON.parse((await read('resolve_note', last))[0].text), done, 'a repeated call')
    const { reply, resolved } = JSON.parse((await read('read_note', { project, id }))[0].text)
    assert.deepEqual([reply.text, resolved], ['Готово', true])
    await read('delete_note', { ...args, updated: done.updated, page: record.page })
    const db = new DatabaseSync(join(home, 'notes.sqlite'))
    assert.equal(db.prepare("SELECT count(*) AS left FROM replies WHERE id='reply'").get()!.left, 0)
    db.close()
  })

  await t.test('closing the client ends a waiting process after its last answer', async (t) => {
    const waiting = spawn(process.execPath, [file, 'mcp'], {
      env: { ...process.env, ...env },
      windowsHide: true,
    })
    t.after(() => waiting.kill())
    let output = ''
    waiting.stdout.on('data', (chunk) => (output += chunk))
    const send = (message: object) =>
      waiting.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
    const clientInfo = { name: 'closing', version: '1' }
    const call = (id: number, name: string, args: object) =>
      send({ id, method: 'tools/call', params: { name, arguments: args } })
    send({
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo },
    })
    while (!output) await once(waiting.stdout, 'data')
    send({ method: 'notifications/initialized' })
    call(2, 'wait_for_changes', { project: 'https://quiet.example', seconds: 30 })
    await sleep(300)
    assert.equal(waiting.exitCode, null)
    const closed = once(waiting, 'close')
    const start = performance.now()
    call(3, 'read_note', { project: 'https://long.example', id: 'long' })
    waiting.stdin.end()
    assert.deepEqual(await closed, [0, null])
    // Far from the 30 seconds it was asked to wait, with room for a busy machine.
    assert.ok(performance.now() - start < 15000)
    const replies = output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const reply = (id: number) => JSON.parse(replies.find((r) => r.id === id).result.content[0].text)
    assert.match(reply(3).comment, /keep the header$/)
    assert.deepEqual(reply(2), { items: [], cursor: 0, more: false })
  })

  await t.test('repeated styles reach the agent once without losing a difference', async () => {
    const project = 'https://styles.example'
    const palette = Object.fromEntries(
      Array.from({ length: 300 }, (_, i) => ['--color-' + i, '#' + String(100000 + i)]),
    )
    const subjects = Array.from({ length: 20 }, (_, i) => ({
      ref: i + 1,
      label: 'Save',
      tag: 'button',
      selector: `button:nth-of-type(${i + 1})`,
      box,
      purpose: 'change',
      css: {
        ...palette,
        color: 'red',
        ...(i === 3 && { color: 'blue', '--color-5': '#ffffff', '--own': '1px' }),
      },
    }))
    const id = 'styles'
    const record = { ...note, id, page: project + '/', subjects }
    assert.equal((await request('/notes/' + id, 'PUT', record)).status, 200)
    const [{ text }] = await read('read_note', { project, id })
    assert.ok(text.length < 25_000, String(text.length))
    const { commonCss, subjects: received } = JSON.parse(text).pageData
    assert.deepEqual(received[0].css, {})
    assert.deepEqual(received[3].css, { color: 'blue', '--color-5': '#ffffff', '--own': '1px' })
    assert.deepEqual(
      received.map((s: (typeof subjects)[number]) => ({ ...s, css: { ...commonCss, ...s.css } })),
      subjects,
    )
    assert.deepEqual((await (await request('/notes/' + id)).json()).subjects, subjects)
  })

  await t.test('the states of a page reach the agent in order, each with its own words', async () => {
    const project = 'https://states.example'
    const id = 'states'
    const subject = { ref: 1, label: 'Tab', tag: 'button', selector: 'button', box, purpose: 'change' }
    const url = [png(2, 2), png(3, 3), png(4, 4)]
    const state = (i: number, css: object, change: object = {}) => ({
      title: 'State',
      comment: 'comment ' + (i + 1),
      bounds: box,
      viewport: box,
      details: '',
      subjects: [{ ...subject, css }],
      pictures: [{ view: 'close', url: url[i], width: i + 2, height: i + 2 }],
      ...change,
    })
    const steps = [{ kind: 'click', tag: 'button', label: 'Next' }]
    const changes = [
      { what: 'changed', ref: 1, tag: 'button', label: 'Tab', selector: 'button', box, moved: [5, 0] },
    ]
    const moments = [
      state(1, { color: 'red', width: '9px' }, { steps, changes, page: project + '/next' }),
      state(2, { color: 'red', width: '9px' }, { steps: [], changes: [] }),
    ]
    const times = { created: note.created, updated: note.updated, resolved: false }
    const record = { ...times, id, page: project + '/', ...state(0, { color: 'red', width: '5px' }), moments }
    const put = (later: object[]) => request('/notes/' + id, 'PUT', { ...record, moments: later })
    for (const wrong of [
      [],
      Array.from({ length: MAX_MOMENTS }, () => moments[1]),
      [{ ...moments[1], typed: 'secret' }],
      [{ ...moments[1], pictures: [...moments[1].pictures, ...moments[1].pictures] }],
    ])
      assert.equal((await put(wrong)).status, 400)
    assert.equal((await put(moments)).status, 200)
    assert.deepEqual(await (await request('/notes/' + id)).json(), record)
    const [item] = JSON.parse((await read('list_notes', { project }))[0].text).items
    assert.equal(item.momentCount, 3)

    const [{ text }, ...pictures] = await read('read_note', { project, id, views: ['close'], states: [3, 1] })
    const answer = JSON.parse(text)
    assert.deepEqual(answer.included, [
      { state: 3, view: 'close' },
      { state: 1, view: 'close' },
    ])
    assert.deepEqual(
      pictures.map(({ data }) => data),
      [url[2], url[0]].map((value) => value.split(',')[1]),
    )
    assert.equal(answer.comment, 'comment 1')
    const [second, third] = answer.states
    assert.deepEqual([second.number, second.comment, second.page], [2, 'comment 2', project + '/next'])
    assert.deepEqual([second.pageData.steps, second.pageData.changes], [steps, changes])
    // The styles repeat only where they differ from the state before.
    assert.deepEqual(second.pageData.subjects, [{ ...subject, css: { width: '9px' } }])
    assert.deepEqual([third.number, third.pageData.subjects], [3, [subject]])
    const [first, ...others] = await read('read_note', { project, id, views: ['close'] })
    assert.deepEqual(JSON.parse(first.text).included, [{ state: 1, view: 'close' }])
    assert.equal(others.length, 1)
    assert.ok((await call('read_note', { project, id, states: [4] })).isError)

    const many = Array.from({ length: MAX_MOMENTS - 1 }, () => moments[1])
    const full = { ...record, id: 'full', moments: many }
    assert.equal((await request('/notes/full', 'PUT', full)).status, 200)
  })

  await t.test('phone numbers of the page stay in the note and never reach an agent', async () => {
    const project = 'https://phones.example'
    const id = 'phones'
    const own = '+7 911 222 33 44'
    const neighbour = { tag: 'li', label: 'Row +7 (900) 765-43-21', selector: '#row', html: '<li id="row">' }
    const state = {
      title: 'Contacts 8 (495) 123-45-67',
      comment: 'Replace with ' + own,
      bounds: box,
      viewport: box,
      subjects: [
        { ref: 1, label: 'Call +7 900 123 45 67', tag: 'a', selector: 'a', box, purpose: 'change' },
        { ref: 2, label: 'Order 1001', tag: 'b', selector: 'b', box, purpose: 'keep' },
      ],
      details: `@1 · text: "${own}"\n@1 · move: place 1 → 2 of 2`,
      pictures: [],
      edits: [
        {
          ref: 1,
          texts: [{ part: 0, from: 'Call …', to: own }],
          move: { from: 0, to: 1, total: 2, side: 'after', neighbour },
        },
      ],
    }
    const steps = [{ kind: 'click', tag: 'a', label: 'Call 8-800-555-35-35' }]
    const changes = [{ what: 'gone', tag: 'p', label: 'Ask 8 900 111 22 33', selector: 'p', box }]
    const times = { created: note.created, updated: note.updated, resolved: false }
    const record = { ...times, ...state, id, page: project + '/', moments: [{ ...state, steps, changes }] }
    assert.equal((await request('/notes/' + id, 'PUT', record)).status, 200)
    const [{ text }] = await read('read_note', { project, id })
    const answer = JSON.parse(text)
    const [later] = answer.states
    for (const { comment, details, pageData } of [answer, later]) {
      assert.deepEqual([comment, details], [state.comment, state.details])
      assert.equal(pageData.title, 'Contacts …')
      assert.deepEqual(
        pageData.subjects.map(({ label }: { label: string }) => label),
        ['Call …', 'Order 1001'],
      )
      assert.equal(pageData.edits[0].after.label, 'Row …')
    }
    assert.equal(later.pageData.steps[0].label, 'Call …')
    assert.equal(later.pageData.changes[0].label, 'Ask …')
    const [{ text: list }] = await read('list_notes', { project })
    assert.equal(JSON.parse(list).items[0].comment, state.comment)
    for (const sent of [text, list]) assert.doesNotMatch(sent, /123.45.67|765.43.21|555.35.35|111.22.33/)
    // The editor still gets the labels it finds the elements by.
    assert.deepEqual(await (await request('/notes/' + id)).json(), record)
  })

  await t.test('source data survives edits and stays out of the entry', async () => {
    const project = 'https://source.example'
    const id = 'source'
    const path = '/notes/' + id
    const subject = { ref: 1, label: 'Save', tag: 'button', selector: 'button', box, purpose: 'change' }
    const source = { html: '<button class="btn">', testId: 'checkout' }
    const record = {
      ...note,
      id,
      page: project + '/',
      subjects: [subject, { ...subject, ref: 2, source }],
    }
    const invalid = { ...source, value: 'typed' }
    assert.equal(
      (await request(path, 'PUT', { ...record, subjects: [{ ...subject, source: invalid }] })).status,
      400,
    )
    for (let i = 0; i < 2; i++) assert.equal((await request(path, 'PUT', record)).status, 200)
    assert.equal((await request(path, 'PUT', { ...record, subjects: [subject, subject] })).status, 409)
    assert.deepEqual(await (await request(path)).json(), record)
    const listed = await (await request('/notes?page=' + encodeURIComponent(record.page))).json()
    assert.deepEqual(listed[0].subjects, record.subjects)
    const scope = { project, id }
    await read('resolve_note', { ...scope, page: record.page, updated })
    const reply = JSON.parse((await read('read_note', scope))[0].text)
    assert.deepEqual(reply.pageData.subjects, record.subjects)

    const db = new DatabaseSync(join(home, 'notes.sqlite'))
    try {
      const { entry } = db.prepare('SELECT entry FROM notes WHERE id=?').get(id)!
      assert.deepEqual(JSON.parse(String(entry)).subjects, [subject, { ...subject, ref: 2 }])
      db.prepare(
        `INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures)
         SELECT id,project,page,updated,resolved,entry,pictures FROM notes WHERE id=?`,
      ).run(id)
    } finally {
      db.close()
    }
    assert.deepEqual((await (await request(path)).json()).subjects, [subject, { ...subject, ref: 2 }])
  })

  await t.test('what the page knows about the place survives a service that does not know it', async () => {
    const project = 'https://context.example'
    const db = new DatabaseSync(join(home, 'notes.sqlite'))
    const subject = { ref: 1, label: 'Buy', tag: 'buy-box', selector: 'buy-box', box, purpose: 'change' }
    const source = { html: '<buy-box>', inside: ['<button class="buy">'], files: ['src/Buy.vue'] }
    const chosen = { ...note, id: 'inside', page: project + '/', subjects: [{ ...subject, source }] }
    const place = { selector: '#done', source: { html: '<section id="done">', files: ['src/Board.vue'] } }
    const area = { ...note, id: 'area', page: project + '/', subjects: [], place }
    const stored = async (id: string) => (await request('/notes/' + id)).json()
    // Such a service writes the note and its sources, and leaves the third table alone.
    const rewrite = (id: string, change: string) => {
      const sources = db.prepare('SELECT sources FROM sources WHERE id=?').get(id)?.sources
      db.prepare(
        `INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures)
         SELECT id,project,page,updated,resolved,json_patch(entry,?),pictures FROM notes WHERE id=?`,
      ).run(change, id)
      if (sources) db.prepare('INSERT INTO sources VALUES(?,?)').run(id, sources)
    }
    try {
      const neighbour = { tag: 'li', label: 'Cup', selector: '#cup', html: '<li id="cup">Cup</li>' }
      const edits: Edit[] = [
        {
          ref: 1,
          texts: [{ part: 0, from: 'Buy', to: 'Order now' }],
          move: { from: 0, to: 1, total: 3, side: 'after', neighbour },
        },
      ]
      const details = ['Drawn by hand', ...editLines(edits)].join('\n')
      const edited = { ...chosen, id: 'edited', details, edits }
      for (const record of [chosen, area, edited]) {
        for (let i = 0; i < 2; i++)
          assert.equal((await request('/notes/' + record.id, 'PUT', record)).status, 200)
        const { entry } = db.prepare('SELECT entry FROM notes WHERE id=?').get(record.id)!
        assert.doesNotMatch(String(entry), /"(?:inside|files|place|edits)":/)
        rewrite(record.id, '{"comment":"older"}')
        assert.deepEqual(await stored(record.id), { ...record, comment: 'older' })
      }
      // The edits don't depend on the context, which can be written again without them.
      const context = db.prepare("SELECT context FROM context WHERE id='edited'").get()!
      assert.deepEqual(Object.keys(JSON.parse(String(context.context))), ['subjects'])
      db.exec("DELETE FROM context WHERE id='edited'")
      assert.deepEqual((await stored('edited')).edits, edits)
      const reply = JSON.parse((await read('read_note', { project, id: 'area' }))[0].text)
      assert.deepEqual(reply.pageData.place, place)
      assert.equal(reply.place, undefined)
      assert.equal(reply.aboutEdits, undefined)

      // The user's own changes are the task. What the page had there is data of the page.
      const answer = JSON.parse((await read('read_note', { project, id: 'edited' }))[0].text)
      assert.equal(answer.details, 'Drawn by hand\n@1 · text: "Order now"\n@1 · move: place 1 → 2 of 3')
      assert.match(answer.aboutEdits, /'text:'.*'move:'/)
      assert.deepEqual(answer.pageData.edits, [{ ref: 1, text: ['Buy'], after: neighbour }])
      assert.equal(answer.edits, undefined)
      const rows = await (await request('/notes?page=' + encodeURIComponent(edited.page))).json()
      assert.ok(rows.length >= 3 && rows.every((row: object) => !('edits' in row)))
      // The details can be written again without the edits they were made of.
      rewrite('edited', '{"details":"Drawn by hand"}')
      assert.equal((await stored('edited')).edits, undefined)

      // The name of a masked element finds it on the page and never reaches an agent.
      const secret = { ...subject, label: 'Ann Private', source: { html: '<buy-box>' }, covered: true }
      // What finds it among similar elements is of no use to the agent either.
      const outer = {
        text: 4,
        names: [5],
        forms: [5],
        values: [],
        shared: [],
        others: [6],
        twins: 2,
        look: 7,
        up: 1,
      }
      const mark = {
        key: 1,
        text: 2,
        names: [],
        forms: [],
        values: [],
        shared: [3],
        others: [],
        up: 0,
        cell: { peers: 2, look: 8 },
        outer,
      }
      const row = { ...subject, ref: 2, mark }
      const masked = { ...note, id: 'masked', page: project + '/', subjects: [secret, row] }
      assert.equal((await request('/notes/masked', 'PUT', masked)).status, 200)
      rewrite('masked', '{"comment":"older"}')
      assert.deepEqual((await stored('masked')).subjects, [secret, row])
      const listed = await (await request('/notes?page=' + encodeURIComponent(masked.page))).json()
      assert.deepEqual(listed.find(({ id }: { id: string }) => id === 'masked').subjects, [secret, row])
      const { entry } = db.prepare("SELECT entry FROM notes WHERE id='masked'").get()!
      const { text } = (await read('read_note', { project, id: 'masked' }))[0]
      for (const sent of [entry, text]) assert.doesNotMatch(String(sent), /Private|covered|mark"|shared/)
      assert.equal(JSON.parse(text).pageData.subjects[0].label, 'buy-box')

      // It does not describe another element or another area.
      rewrite('inside', JSON.stringify({ subjects: [{ ...subject, selector: 'other' }] }))
      assert.deepEqual((await stored('inside')).subjects[0].source, { html: '<buy-box>' })
      rewrite('area', JSON.stringify({ bounds: { ...box, x: box.x + 1 } }))
      assert.equal((await stored('area')).place, undefined)

      const next = { ...area, updated: '2099-01-01T00:00:00.000Z' }
      assert.equal((await request('/notes/area', 'PUT', { ...next, place: undefined })).status, 200)
      assert.equal(
        await request('/notes/inside?updated=' + next.updated, 'DELETE').then((r) => r.status),
        200,
      )
      assert.equal(
        db.prepare("SELECT count(*) AS left FROM context WHERE id IN ('area','inside')").get()!.left,
        0,
      )
    } finally {
      db.close()
    }
  })

  await t.test('project summaries isolate origins and omit deleted notes and capture data', async () => {
    const list = '/notes?project=' + encodeURIComponent(project)
    assert.equal((await fetchLocal(list)).status, 401)
    for (const suffix of ['', '?project=', '?project=bad', '?project=https://example.org/']) {
      assert.equal((await request('/notes' + suffix)).status, 400)
    }
    const subject = {
      ref: 1,
      label: 'Save',
      tag: 'button',
      selector: 'button',
      box,
      purpose: 'change',
      css: { color: 'red' },
    }
    const second = { ...note, id: 'second', comment: '', subjects: [subject] }
    const third = { ...note, id: 'third', page: project + '/other', resolved: true }
    const outside = { ...note, id: 'outside', page: project + ':8080/' }
    for (const item of [second, third, outside]) {
      assert.equal((await request('/notes/' + item.id, 'PUT', item)).status, 200)
    }
    const common = { title: 'test', updated, views: ['close'] }
    assert.deepEqual(await (await request(list)).json(), [
      { ...common, id: 'third', page: third.page, resolved: true, comment: 'abc', label: '' },
      { ...common, id: 'second', page, resolved: false, comment: '', label: 'Save' },
    ])
    const { pictures, ...entry } = second
    assert.deepEqual(await (await request('/notes?page=' + encodeURIComponent(page))).json(), [
      { ...entry, views: ['close'] },
    ])
  })

  await t.test('conditional writes require a live base or an exact retry', async () => {
    const item = { ...note, id: 'retry' }
    const edit = { ...item, comment: 'changed', updated: '2026-01-02T00:00:00.000Z' }
    const url = '/notes/retry'
    assert.equal((await request(url, 'PUT', edit, JSON.stringify(updated))).status, 409)
    assert.equal((await request(url, 'PUT', item)).status, 200)
    assert.equal((await request(url, 'PUT', edit, updated)).status, 400)
    for (let i = 0; i < 2; i++)
      assert.equal((await request(url, 'PUT', edit, JSON.stringify(updated))).status, 200)
    assert.deepEqual(await (await request(url)).json(), edit)
    for (let i = 0; i < 2; i++)
      assert.equal(
        (await request(url + '?updated=' + future, 'DELETE', undefined, JSON.stringify(edit.updated))).status,
        200,
      )
    assert.equal((await request(url)).status, 404)
  })
})
