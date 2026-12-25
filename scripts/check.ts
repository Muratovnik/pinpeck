import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import type { BrowserContext } from 'playwright-core'
import { createContext, type Run, type Scenario } from '#scripts/check-context.ts'
import { launchExtension, launchWithKeyboard } from '#scripts/chromium.ts'
import { root } from '#scripts/paths.ts'
import { startService } from '#scripts/test-service.ts'

// More browsers no longer shorten a full run: the longest scenarios set its length.
const parallel = 6
const timeout = 90000

const directory = join(root, 'scripts', 'checks')
const names = readdirSync(directory).map((file) => {
  assert.ok(file.endsWith('.ts'), 'Only scenarios belong in scripts/checks: ' + file)
  return file.slice(0, -3)
})
const requested = process.argv.slice(2)
const unknown = requested.filter((name) => !names.includes(name))
if (unknown.length) {
  console.error('Unknown scenario: ' + unknown.join(', ') + '\nAvailable: ' + names.join(', '))
  process.exit(1)
}
const scenarios = await Promise.all(
  names
    .filter((name) => !requested.length || requested.includes(name))
    .map(async (name) => {
      const scenario: Scenario = await import(pathToFileURL(join(directory, name + '.ts')).href)
      assert.equal(typeof scenario.check, 'function', name + ' must export check(context)')
      return { name, check: scenario.check, options: scenario.options }
    }),
)
const selected = scenarios.filter(({ name, options }) => {
  if (!options?.keyboard || process.platform === 'win32') return true
  console.log('skip ' + name + ' needs Windows')
  return false
})

mkdirSync(join(root, 'tmp'), { recursive: true })
const tmp = realpathSync(join(root, 'tmp'))
assert.equal(tmp, join(root, 'tmp'))
// Playwright creates browser profiles in the system temporary directory.
process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp
const sounds = mkdtempSync(join(tmp, 'sound-'))
const tone = join(sounds, 'microphone.wav')

// A continuous signal exposes missing starts and tails that the fake device's periodic beeps hide.
function writeTone() {
  const sound = Buffer.alloc(44 + 48000 * 2 * 4)
  sound.write('RIFF')
  sound.writeUInt32LE(sound.length - 8, 4)
  sound.write('WAVEfmt ', 8)
  sound.writeUInt32LE(16, 16)
  sound.writeUInt16LE(1, 20)
  sound.writeUInt16LE(1, 22)
  sound.writeUInt32LE(48000, 24)
  sound.writeUInt32LE(96000, 28)
  sound.writeUInt16LE(2, 32)
  sound.writeUInt16LE(16, 34)
  sound.write('data', 36)
  sound.writeUInt32LE(sound.length - 44, 40)
  for (let i = 44; i < sound.length; i += 2) sound.writeInt16LE(12000 * Math.sin((i * Math.PI) / 96), i)
  writeFileSync(tone, sound)
}

async function saveFailure(name: string, error: unknown, browser: BrowserContext | undefined, log: string[]) {
  const reports = join(tmp, 'check-failures', name)
  mkdirSync(reports, { recursive: true })
  const lines = [error instanceof Error ? error.stack : String(error), '', ...log]
  for (const [index, page] of (browser?.pages() ?? []).entries()) {
    const label = 'page-' + (index + 1)
    const problem = await page.screenshot({ path: join(reports, label + '.png'), timeout: 5000 }).then(
      () => '',
      (reason) => ' (no screenshot: ' + String(reason).split('\n')[0] + ')',
    )
    lines.push(label + ': ' + page.url() + problem)
  }
  writeFileSync(join(reports, 'report.txt'), lines.join('\n') + '\n')
  return reports
}

const failures: { name: string; error: unknown; reports: string }[] = []
async function runScenario({ name, check, options }: (typeof selected)[number], run: Run) {
  rmSync(join(tmp, 'check-failures', name), { recursive: true, force: true })
  const started = performance.now()
  const errors: string[] = []
  const log: string[] = []
  const finished = new AbortController()
  let browser: BrowserContext | undefined
  let keyboard: Awaited<ReturnType<typeof launchWithKeyboard>> | undefined
  let status = 'ok  '
  try {
    if (options?.keyboard) keyboard = await launchWithKeyboard(join(tmp, 'browser'), tmp)
    browser = keyboard?.browser ?? (await launchExtension(join(tmp, 'browser'), tone))
    browser.on('weberror', (event) => {
      const error = event.error()
      errors.push(error.message)
      log.push('page error: ' + (error.stack ?? error.message))
    })
    browser.on('console', (message) => {
      if (message.type() === 'error') log.push('console error: ' + message.text())
    })
    // Separate origins keep the notes of parallel scenarios apart in the shared service.
    const project = 'http://localhost:' + (46567 + names.indexOf(name))
    const work = createContext(browser, run, project, options, keyboard?.press).then(check)
    const expired = sleep(timeout, undefined, { signal: finished.signal }).then(() => {
      throw Error('Scenario did not finish in ' + timeout / 1000 + ' s')
    })
    await Promise.race([work, expired])
    assert.deepEqual(errors, [], 'Page errors')
  } catch (error) {
    status = 'FAIL'
    failures.push({ name, error, reports: await saveFailure(name, error, browser, log) })
  } finally {
    finished.abort()
    await (keyboard ?? browser)?.close()
  }
  console.log(status + ' ' + name + ' ' + ((performance.now() - started) / 1000).toFixed(1) + ' s')
}

writeTone()
const { run, stop } = await startService(tmp)
try {
  const queue = selected.filter(({ options }) => !options?.alone)
  const drain = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await runScenario(next, run)
  }
  await Promise.all(Array.from({ length: parallel }, drain))
  for (const scenario of selected) if (scenario.options?.alone) await runScenario(scenario, run)
} finally {
  await stop()
  unlinkSync(tone)
  rmdirSync(sounds)
}

for (const { name, error, reports } of failures) {
  console.error('\nFAIL ' + name + '\n', error, '\nScreenshots and page errors: ' + reports)
}
console.log('\n' + (selected.length - failures.length) + ' of ' + selected.length + ' scenarios passed')
if (failures.length) process.exitCode = 1
