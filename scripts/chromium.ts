import { cli } from '#src/service/cli.ts'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

export function browserPath() {
  const preferred = process.env.CHROMIUM || chromium.executablePath()
  if (existsSync(preferred)) return preferred
  const root = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'ms-playwright')
  if (root && existsSync(root)) {
    const versions = readdirSync(root)
      .filter((v) => /^chromium-\d+$/.test(v))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    for (const version of versions) {
      const file = join(root, version, 'chrome-win64', 'chrome.exe')
      if (existsSync(file)) return file
    }
  }
  throw Error(cli.browser)
}

const extensionFlags = (extension: string) => [
  '--disable-extensions-except=' + extension,
  '--load-extension=' + extension,
  '--enable-unsafe-extension-debugging',
  '--window-size=1360,820',
]

/**
 * An extension from the command line keeps the background worker that a profile first saw, whatever
 * its files and version say now. The data of the extension and its caches lie elsewhere and stay.
 */
export function forgetWorker(profile: string) {
  for (const name of ['Database', 'ScriptCache'])
    rmSync(join(profile, 'Default', 'Service Worker', name), { recursive: true, force: true })
}

/**
 * A headless browser with only this extension and, when given, a WAV file as its microphone. Its
 * profile is new unless one is given.
 */
export function launchExtension(extension: string, microphone?: string, profile = '') {
  if (profile) forgetWorker(profile)
  return chromium.launchPersistentContext(profile, {
    headless: true,
    executablePath: browserPath(),
    ignoreDefaultArgs: ['--hide-scrollbars'],
    viewport: null,
    args: [
      ...extensionFlags(extension),
      '--use-fake-device-for-media-stream',
      ...(microphone ? ['--use-file-for-fake-audio-capture=' + microphone] : []),
    ],
  })
}

const keys = { Alt: 18, Ctrl: 17, Shift: 16, Enter: 13 }

/**
 * A browser with a window and a keyboard, on a Windows desktop that is never shown. Keys that
 * Playwright presses go to the page past the browser, which then runs no shortcut of an extension.
 */
export async function launchWithKeyboard(extension: string, folder: string) {
  const profile = mkdtempSync(join(folder, 'keyboard-'))
  const command = [
    browserPath(),
    '--user-data-dir=' + profile,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    ...extensionFlags(extension),
    'about:blank',
  ]
  const script = fileURLToPath(import.meta.resolve('#scripts/keyboard.ps1'))
  const helper = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
    { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true },
  )
  const exited = once(helper, 'exit')
  const replies = createInterface(helper.stdout)[Symbol.asyncIterator]()
  const send = async (line: string, reply: string) => {
    helper.stdin.write(line + '\n')
    assert.equal((await replies.next()).value, reply, 'The keyboard did not answer')
  }
  const stop = async () => {
    helper.stdin.end()
    await exited
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
  try {
    await send(command.map((part) => '"' + part + '"').join(' '), 'started')
    const file = join(profile, 'DevToolsActivePort')
    const port = () => (existsSync(file) ? /^(\d+)\n/.exec(readFileSync(file, 'utf8'))?.[1] : undefined)
    const deadline = Date.now() + 20000
    while (!port()) {
      assert.ok(Date.now() < deadline, 'The browser did not open its port')
      await sleep(50)
    }
    const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port())
    return {
      browser: browser.contexts()[0],
      /** Press keys written as Chrome shows a shortcut, for example `Alt+Shift+F`. */
      press: (shortcut: string) => {
        const codes = shortcut.split('+').map((key) => keys[key as keyof typeof keys] ?? key.charCodeAt(0))
        return send(codes.join(' '), 'pressed')
      },
      close: async () => {
        await browser.close()
        await stop()
      },
    }
  } catch (error) {
    await stop()
    throw error
  }
}
