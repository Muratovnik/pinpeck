import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { service } from '#scripts/paths.ts'
import type { NativeReply, NativeRequest } from '#src/model/native.ts'

export function frame(request: NativeRequest) {
  const data = Buffer.from(JSON.stringify(request))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(data.length)
  return Buffer.concat([header, data])
}

// Chrome starts a .cmd host through the command processor with the extension origin as its argument.
function hostCommand(installed?: string) {
  if (!installed) return { file: process.execPath, args: [service, 'native'] }
  const origin = 'chrome-extension://' + 'a'.repeat(32) + '/'
  const line = `""${join(installed, 'native.cmd')}" ${origin} --parent-window=0"`
  return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', line] }
}

/** Send framed messages to the native host of a checkout or an installed package. */
export function exchange(input: Buffer, home: string, installed?: string, expected = 0) {
  const { file, args } = hostCommand(installed)
  const { error, stdout, stderr, status } = spawnSync(file, args, {
    env: { ...process.env, PINPECK_HOME: home, PINPECK_TOKEN: '' },
    windowsHide: true,
    windowsVerbatimArguments: !!installed,
    timeout: 10000,
    maxBuffer: 4 * 1024 * 1024,
    input,
  })
  assert.ifError(error)
  assert.equal(status, expected, stderr.toString())
  const messages = []
  for (let offset = 0; offset < stdout.length;) {
    const length = stdout.readUInt32LE(offset)
    offset += 4
    assert.ok(length < 1_000_000 && offset + length <= stdout.length)
    messages.push(JSON.parse(stdout.toString('utf8', offset, offset + length)))
    offset += length
  }
  const ready: { ready: true; version: string } = messages.shift()
  return { ready, replies: messages as NativeReply[] }
}

export function replyBody(replies: NativeReply[], id: number) {
  const chunks = replies.filter((r) => r.id === id).map((r) => Buffer.from(r.chunk, 'base64'))
  return JSON.parse(Buffer.concat(chunks).toString())
}
