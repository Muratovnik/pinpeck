import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { Content, Run } from '#scripts/check-context.ts'
import { service } from '#scripts/paths.ts'

/**
 * Start the built service with an empty store of its own under `tmp` and an agent connected to it, and
 * build the extension that talks to it. `stop` removes the store.
 */
export async function startService(tmp: string): Promise<{ run: Run; stop: () => Promise<void> }> {
  const home = mkdtempSync(join(tmp, 'check-'))
  const key = randomUUID()
  const env = { PINPECK_HOME: home, PINPECK_TOKEN: key }
  const server = spawn(process.execPath, [service, 'serve', '--ephemeral'], {
    env: { ...process.env, ...env },
    windowsHide: true,
  })
  // The scenario of the speech answers here in place of the site that has the model.
  const model = createServer()
  const mcp = new Client({ name: 'browser-check', version: '1' })

  const stop = async () => {
    await mcp.close()
    model.close()
    model.closeAllConnections()
    if (server.exitCode === null && !server.signalCode) {
      const stopped = once(server, 'exit')
      server.kill()
      await stopped
    }
    for (const suffix of ['', '-shm', '-wal']) {
      const file = join(home, 'notes.sqlite' + suffix)
      if (existsSync(file)) unlinkSync(file)
    }
    rmdirSync(home)
  }

  try {
    const ready = await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Test server failed to start')
      }),
    ])
    const port = Number.parseInt(String(ready[0]), 10)
    assert.ok(port > 0 && port <= 65535)
    await once(model.listen(0, '127.0.0.1'), 'listening')
    const modelPort = (model.address() as AddressInfo).port
    execFileSync(
      process.execPath,
      [fileURLToPath(import.meta.resolve('#scripts/build.ts')), '--check', String(port), String(modelPort)],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    )
    await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [service, 'mcp'], env }))
    const run: Run = {
      port,
      key,
      model,
      async mcp(name, args) {
        const reply = await mcp.callTool({ name, arguments: args })
        assert.ok(!reply.isError, name + ': ' + JSON.stringify(reply.content))
        return reply.content as Content[]
      },
    }
    return { run, stop }
  } catch (error) {
    await stop()
    throw error
  }
}
