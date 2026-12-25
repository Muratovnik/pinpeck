import { cli } from '#src/service/cli.ts'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createServer, type IncomingMessage } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { MAX_BODY } from '#src/model/native.ts'
import { respond, route } from '#src/service/routes.ts'
import { Store, Failure } from '#src/service/store.ts'

function key(home: string) {
  if (process.env.PINPECK_TOKEN) return process.env.PINPECK_TOKEN
  const path = join(home, 'key')
  try {
    writeFileSync(path, randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const value = readFileSync(path, 'utf8').trim()
  if (!value) throw new Error(cli.emptyKey)
  return value
}

async function httpRequest(req: IncomingMessage, store: Store, secret: Buffer) {
  const { headers, method } = req
  const address = '127.0.0.1:' + req.socket.localPort
  if (
    headers.host !== address ||
    (headers.origin !== undefined && !/^chrome-extension:\/\/[a-p]{32}$/.test(headers.origin))
  )
    throw new Failure(403)
  const auth = Buffer.from(headers.authorization ?? '')
  if (auth.length !== secret.length || !timingSafeEqual(auth, secret)) throw new Failure(401)
  const url = new URL(req.url!, 'http://' + address)
  return route(store, method, url, headers['if-match'], () => readBody(req))
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > MAX_BODY) throw new Failure(413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}

const mode = process.argv[2]
if (mode !== 'serve' && mode !== 'mcp' && mode !== 'native' && mode !== 'compact')
  throw new Error('Expected serve, mcp, native or compact')
process.umask(0o077)
const home = process.env.PINPECK_HOME || join(homedir(), '.pinpeck')
mkdirSync(home, { recursive: true, mode: 0o700 })
const file = join(home, 'notes.sqlite')
const store = new Store(file)
if (mode === 'compact') {
  const size = () => Math.ceil(statSync(file).size / 1024)
  const before = size()
  if (store.compact()) console.log(`${cli.compacted}: ${before} → ${size()}`)
  else {
    console.error(cli.busy)
    process.exitCode = 1
  }
  store.db.close()
} else if (mode === 'mcp') {
  const { connect } = await import('#src/service/mcp.ts')
  await connect(store)
} else if (mode === 'native') {
  const { nativeHost } = await import('#src/service/native.ts')
  await nativeHost(store)
} else {
  const token = key(home)
  const auth = Buffer.from('Bearer ' + token)
  const ephemeral = process.argv[3] === '--ephemeral'
  const server = createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const { status, json } = await respond(() => httpRequest(req, store, auth))
    res.statusCode = status
    res.end(json)
  })
  server.listen(ephemeral ? 0 : 43317, '127.0.0.1', () => {
    const address = server.address()
    const prefix = ephemeral && address && typeof address !== 'string' ? address.port + ' ' : ''
    console.log(prefix + cli.key + ': ' + token)
  })
}
