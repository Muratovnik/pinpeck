import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  watch,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync, crc32 } from 'node:zlib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import metadata from '#package' with { type: 'json' }
import { exchange, frame, replyBody } from '#scripts/native-exchange.ts'
import { root } from '#scripts/paths.ts'
import { editLines, type Edit } from '#src/model/edits.ts'
import type { Mark, Note, Subject } from '#src/model/note.ts'
import { clipKey } from '#src/model/words.ts'

/** Run the installer for one folder. Returns its output, or its error text when a failure is expected. */
export type Installer = (options: string[], fails?: boolean) => string

const backups = (base: string) => readdirSync(base).filter((name) => /^backup-\d{21}$/.test(name))
// The console host wraps long warnings.
const flat = (output: string) => output.replace(/\r?\n/g, '')

/** Turn a package folder into another release with its own file list. */
function becomeRelease(
  directory: string,
  digit: string,
  change: { add?: Record<string, string>; drop?: string[] },
) {
  const { add = {}, drop = [] } = change
  const record = join(directory, 'files.sha256')
  const changed = [...Object.keys(add), ...drop]
  const kept = readFileSync(record, 'utf8')
    .split('\r\n')
    .filter((line) => line && !changed.includes(line.slice(66)))
  for (const file of drop) unlinkSync(join(directory, file))
  for (const [file, content] of Object.entries(add)) {
    writeFileSync(join(directory, file), content)
    kept.push(createHash('sha256').update(content).digest('hex').toUpperCase() + '  ' + file)
  }
  writeFileSync(record, kept.join('\r\n') + '\r\n')
  writeFileSync(join(directory, 'pinpeck.sha256'), digit.repeat(64))
}

export async function checkCopies(base: string, install: Installer) {
  const current = join(base, 'current')
  const digest = () => readFileSync(join(current, 'pinpeck.sha256'), 'utf8')
  const recorder = join(current, 'extension', 'recorder.js')
  install([])
  const latest = digest()

  // The previous release has one file fewer and one file that the new release dropped.
  becomeRelease(current, '1', { add: { 'legacy.txt': 'legacy' }, drop: ['extension/recorder.js'] })
  install([])
  assert.equal(digest(), latest)
  assert.ok(existsSync(recorder))
  assert.equal(backups(base).length, 1)
  install(['-Rollback'])
  assert.equal(digest(), '1'.repeat(64))
  assert.equal(readFileSync(join(current, 'legacy.txt'), 'utf8'), 'legacy')
  assert.ok(!existsSync(recorder))

  // A second update leaves only the version it replaced.
  assert.equal(backups(base).length, 1)
  install([])
  assert.equal(backups(base).length, 1)
  const [previous] = backups(base)
  assert.equal(readFileSync(join(base, previous, 'pinpeck.sha256'), 'utf8'), '1'.repeat(64))

  // Rollback passes over damaged copies, names them and takes the newest intact one.
  const intact = 'backup-200201010000000000000'
  const older = 'backup-200101010000000000000'
  for (const name of [intact, older]) cpSync(join(base, previous), join(base, name), { recursive: true })
  becomeRelease(join(base, intact), '2', {})
  const damage = join(base, previous, 'server.mjs')
  writeFileSync(damage, 'damaged')
  const output = flat(install(['-Rollback']))
  assert.match(output, new RegExp('Skipped[^:]*:.*' + previous))
  assert.doesNotMatch(output, new RegExp('Skipped[^:]*:.*(' + intact + '|' + older + ')'))
  assert.equal(digest(), '2'.repeat(64))

  // An update whose replaced version is damaged keeps the newest intact copy instead.
  const replaced = backups(base)
    .sort()
    .findLast((name) => name !== previous)!
  assert.equal(readFileSync(join(base, replaced, 'pinpeck.sha256'), 'utf8'), latest)
  writeFileSync(join(current, 'server.mjs'), 'damaged')
  assert.match(flat(install([])), /Skipped a damaged/)
  assert.deepEqual(backups(base), [replaced])

  // Without an intact copy nothing is deleted and rollback leaves the installed version alone.
  writeFileSync(join(base, replaced, 'files.sha256'), '')
  writeFileSync(join(current, 'server.mjs'), 'damaged')
  install([])
  assert.equal(backups(base).length, 2)
  const failure = flat(install(['-Rollback'], true))
  assert.match(failure, /No intact previous version/)
  for (const name of backups(base)) assert.match(failure, new RegExp('Skipped[^:]*:.*' + name))
  assert.equal(digest(), latest)

  // Cleanup deletes links as links, and leaves foreign folders and copies in use whole.
  const outside = base + ' outside'
  cpSync(current, outside, { recursive: true })
  const linked = join(base, 'backup-200301010000000000000')
  symlinkSync(outside, linked, 'junction')
  const nested = join(base, 'backup-200401010000000000000')
  mkdirSync(nested)
  writeFileSync(join(nested, 'pinpeck.sha256'), '4'.repeat(64))
  symlinkSync(outside, join(nested, 'inside'), 'junction')
  const foreign = join(base, 'backup-200501010000000000000')
  const notes = join(base, 'backup-notes')
  for (const directory of [foreign, notes]) {
    mkdirSync(directory)
    writeFileSync(join(directory, 'mine.txt'), 'mine')
  }
  const busy = join(base, 'backup-200601010000000000000')
  cpSync(current, busy, { recursive: true })
  const files = readdirSync(outside, { recursive: true })
  assert.ok(files.length > 20)
  const child = spawn(join(busy, 'node.exe'), ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true })
  try {
    await once(child, 'spawn')
    becomeRelease(current, '5', {})
    assert.match(flat(install([])), new RegExp('Old copy left in place:.*' + busy.slice(-28)))
    assert.deepEqual(readdirSync(busy, { recursive: true }), files)
  } finally {
    if (child.exitCode === null && child.kill()) await once(child, 'exit')
  }
  assert.deepEqual(readdirSync(outside, { recursive: true }), files)
  assert.ok(!existsSync(nested))
  for (const directory of [foreign, notes]) assert.ok(existsSync(join(directory, 'mine.txt')))
  assert.ok(existsSync(linked))
  install([])
  assert.ok(!existsSync(busy))
  becomeRelease(current, '6', {})
  install([])
  assert.ok(!existsSync(busy))
  install(['-Rollback'])
  assert.equal(digest(), '6'.repeat(64))

  // An antivirus scan holds a file of the installed version for a moment.
  const hold = `require('fs').openSync(process.argv[1]); console.log(); setTimeout(() => {}, 4000)`
  const scan = spawn(process.execPath, ['-e', hold, join(current, 'server.mjs')], { windowsHide: true })
  await once(scan.stdout, 'data')
  install([])
  assert.equal(digest(), latest)
  assert.ok(!readdirSync(base).some((name) => /^(removed|staging|download)-/.test(name)))
  await checkRunning(base, install, [linked, foreign])
}

/** Start the MCP server of an installed copy with the database in `home`. */
async function connectAgent(current: string, home: string) {
  const client = new Client({ name: 'update', version: '1' })
  await client.connect(
    new StdioClientTransport({
      command: process.env.ComSpec!,
      args: ['/d', '/c', 'Pinpeck.cmd', 'mcp'],
      cwd: current,
      env: { PINPECK_HOME: home, PINPECK_TOKEN: 'x' },
    }),
  )
  return client
}

/** An update goes through while an agent holds a client open and Explorer shows the folder. */
async function checkRunning(base: string, install: Installer, foreign: string[]) {
  const current = join(base, 'current')
  const digest = () => readFileSync(join(current, 'pinpeck.sha256'), 'utf8')
  const latest = digest()
  const home = join(base, 'running notes')
  mkdirSync(home)
  const connect = () => connectAgent(current, home)
  const answers = async (client: Client) => {
    const reply = await client.callTool({ name: 'list_notes', arguments: { project: 'https://example.org' } })
    assert.ok(!reply.isError)
  }
  becomeRelease(current, '8', { add: { 'legacy.txt': 'legacy' } })
  const old = await connect()
  const shown = watch(join(current, 'extension'))
  try {
    install([])
    assert.equal(digest(), latest)
    assert.ok(!existsSync(join(current, 'legacy.txt')))
    await answers(old)
    const fresh = await connect()
    await answers(fresh)
    await fresh.close()
    install(['-Rollback'])
    assert.equal(digest(), '8'.repeat(64))
    await answers(old)

    // A switch that stopped halfway is finished by the next run.
    unlinkSync(join(current, 'server.mjs'))
    unlinkSync(join(current, 'files.sha256'))
    install([])
    assert.equal(digest(), latest)
    becomeRelease(current, '9', {})
    install([])
    await answers(old)
  } finally {
    shown.close()
    await old.close()
  }
  becomeRelease(current, 'a', {})
  install([])
  const retained = backups(base).filter((name) => !foreign.includes(join(base, name)))
  assert.equal(retained.length, 1)
  assert.equal(readFileSync(join(base, retained[0], 'pinpeck.sha256'), 'utf8'), 'a'.repeat(64))
}

function png() {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    const sum = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const signature = Buffer.from('89504e470d0a1a0a', 'hex')
  const header = Buffer.from('00000001000000010800000000', 'hex')
  const parts = [
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(2))),
    chunk('IEND', Buffer.alloc(0)),
  ]
  return 'data:image/png;base64,' + Buffer.concat([signature, ...parts]).toString('base64')
}

/** Extract the last revision of the previous package version. */
function previousSource(work: string) {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true })
  const bump = git(
    'log',
    '-1',
    '--format=%H',
    `-S"version": "${metadata.version}"`,
    '--',
    'package.json',
  ).trim()
  const revision = bump && git('log', '-1', '--format=%P', bump).trim().split(' ')[0]
  if (!revision) return
  const directory = join(work, 'previous')
  mkdirSync(directory)
  git('archive', '--format=tar', '-o', join(directory, 'source.tar'), revision, 'src', 'package.json')
  execFileSync('tar', ['-xf', 'source.tar'], { cwd: directory, windowsHide: true })
  return directory
}

/** A note with everything that a note can hold, apart from the answer of an agent. */
function fullNote(id: string): Note {
  const box = { x: 0, y: 0, w: 10, h: 10 }
  const updated = '2026-01-01T00:00:00.000Z'
  const url = png()
  const recording = (sound: string) => ({
    mimeType: 'audio/wav' as const,
    data: Buffer.from('RIFF\x04\x00\x00\x00WAVEfmt ' + sound, 'latin1').toString('base64'),
  })
  const [first, second, pinned, more] = ['first', 'second', 'pinned', 'more'].map(recording)
  const mark: Mark = { text: 1, names: [2], forms: [2], values: [], shared: [], others: [3], up: 0 }
  const button: Subject = {
    ref: 1,
    label: 'Button',
    tag: 'button',
    selector: 'button',
    box,
    pin: [0.5, 0.5],
    purpose: 'change',
    path: 'main > button',
    source: { html: '<button>', testId: 'buy', inside: ['<b>'], files: ['src/Buy.vue'] },
    css: { color: 'red' },
    mark: { ...mark, cell: { peers: 2, look: 4 }, outer: { ...mark, twins: 2, look: 5, up: 1 } },
  }
  const covered: Subject = {
    ref: 2,
    label: 'Ann',
    tag: 'td',
    selector: 'td',
    box,
    purpose: 'keep',
    parent: 1,
    covered: true,
  }
  const edits: Edit[] = [
    { ref: 1, texts: [{ part: 0, from: 'Buy', to: 'Order' }], styles: { width: '40px' } },
  ]
  const details = ['layout', ...editLines(edits)].join('\n')
  const shown = {
    title: 'Example',
    comment: 'Выровнять 📌',
    bounds: box,
    viewport: box,
    details,
    edits,
    pictures: [{ view: 'close' as const, url, width: 1, height: 1 }],
    markup: {
      frames: [{ view: 'close' as const, area: box, background: url }],
      pins: [
        { number: 1, x: 1, y: 1, scope: 'close' as const, text: 'here', audio: pinned, moreAudio: [more] },
      ],
      baseDetails: 'layout',
    },
  }
  const place = { selector: 'main', source: { html: '<main>', files: ['src/Page.vue'] } }
  return {
    ...shown,
    id,
    page: 'https://example.org/',
    created: updated,
    updated,
    subjects: [button, covered],
    audio: first,
    moreAudio: [second],
    files: [
      { name: 'wanted.png', mimeType: 'image/png', data: url.split(',')[1], width: 1, height: 1 },
      { name: 'Card', layers: 'FRAME Card', count: 1, total: 1 },
    ],
    moments: [
      {
        ...shown,
        comment: 'Then',
        subjects: [],
        place,
        page: 'https://example.org/next',
        steps: [{ kind: 'click', tag: 'button', label: 'Buy', selector: 'button', box }],
        changes: [{ what: 'appeared', tag: 'p', label: 'Done', selector: 'p', box }],
        unlisted: 1,
      },
    ],
    words: { [clipKey(first)]: 'Move it', [clipKey(more)]: 'This one' },
    resolved: false,
  }
}

/**
 * Notes of both versions survive a rollback to the real previous version and an update. The previous
 * version reads a note without the fields that it does not know, so leave those out of `read` below.
 */
export async function checkNotes(
  work: string,
  base: string,
  install: Installer,
  source = previousSource(work),
) {
  if (!source) return false
  const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  assert.notEqual(version, metadata.version)
  const current = join(base, 'current')
  const home = join(work, 'notes')
  const path = ({ id }: Note) => '/notes/' + id
  const talk = (expected: string, ...requests: Omit<Parameters<typeof frame>[0], 'id'>[]) => {
    const framed = requests.map((request, i) => frame({ id: i + 1, ...request }))
    const { ready, replies } = exchange(Buffer.concat(framed), home, current)
    assert.equal(ready.version, expected)
    return requests.map((_, i) => {
      assert.equal(replies.findLast(({ id }) => id === i + 1)?.status, 200)
      return replyBody(replies, i + 1)
    })
  }
  const get = (note: Note) => ({ method: 'GET' as const, path: path(note) })
  const put = (note: Note, before?: Note) => ({
    method: 'PUT' as const,
    path: path(note),
    body: JSON.stringify(note),
    ifMatch: before && JSON.stringify(before.updated),
  })
  const agent = async (name: string, args: object) => {
    const client = await connectAgent(current, home)
    try {
      const { content, isError } = await client.callTool({ name, arguments: { ...args } })
      const [{ text }] = content as { text: string }[]
      assert.ok(!isError, text)
      return JSON.parse(text)
    } finally {
      await client.close()
    }
  }
  const project = 'https://example.org'
  const later = '2026-01-02T00:00:00.000Z'

  install([])
  const main = pathToFileURL(join(source, 'src/service/main.ts')).href
  becomeRelease(current, '7', { add: { 'server.mjs': `import ${JSON.stringify(main)}\n` } })
  install([])
  const kept = fullNote('kept')
  // A note about an area has a place instead of elements.
  const { subjects: _, ...area } = fullNote('area')
  const place = area.moments![0].place
  const old: Note[] = [fullNote('old'), { ...area, subjects: [], place, edits: undefined }]
  talk(metadata.version, put(kept))

  install(['-Rollback'])
  const edited = { ...kept, comment: 'Edited after rollback', updated: later }
  const [read] = talk(version, get(kept), put(edited, kept), ...old.map((note) => put(note)))
  assert.deepEqual(read, kept)
  for (const { id, updated } of old) await agent('reply_to_note', { project, id, updated, reply: 'Done' })

  install([])
  const [again, ...found] = talk(metadata.version, get(kept), ...old.map(get)) as Note[]
  assert.deepEqual(again, edited)
  const plain = (note: Note): unknown => JSON.parse(JSON.stringify(note))
  for (const [i, { reply, ...note }] of found.entries()) {
    assert.equal(reply?.text, 'Done')
    assert.deepEqual(note, plain(old[i]))
  }
  const answered = async () =>
    ((await agent('list_notes', { project })).items as { id: string; replied?: true }[])
      .filter(({ replied }) => replied)
      .map(({ id }) => id)
  assert.deepEqual(await answered(), ['old', 'area'])
  const changed = found.map((note) => ({ ...note, comment: 'Edited after update', updated: later }))
  talk(metadata.version, ...changed.map((note, i) => put(note, found[i])))
  assert.deepEqual(talk(metadata.version, ...changed.map(get)), changed)
  assert.deepEqual(await answered(), [])
  return true
}
