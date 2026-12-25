import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext } from '#scripts/check-context.ts'
import { launchExtension } from '#scripts/chromium.ts'
import { root, windowsPowerShellEnv } from '#scripts/paths.ts'

/**
 * Writes down speech with the real model, which the scenarios replace. The first run downloads it,
 * and later ones keep it in `tmp/speech-check`. Give a WAV file to read that instead of the voice of
 * Windows.
 */
const said = 'Сдвиньте кнопку вправо и сделайте её зелёной. После нажатия покажите короткое сообщение.'
const home = join(root, 'tmp', 'speech-check')
mkdirSync(home, { recursive: true })
const [own] = process.argv.slice(2)
const file = own ? resolve(own) : join(home, 'speech.wav')
if (!own) {
  const speak = `
    Add-Type -AssemblyName System.Speech
    $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $voice.SelectVoiceByHints('NotSet', 'NotSet', 0, [Globalization.CultureInfo]'ru-RU')
    $voice.SetOutputToWaveFile($env:SPEECH_FILE)
    $voice.Speak($env:SPEECH_TEXT)
    $voice.Dispose()`
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', speak], {
    env: { ...windowsPowerShellEnv(), SPEECH_FILE: file, SPEECH_TEXT: said },
    windowsHide: true,
  })
}
// No service answers on this port, so nothing reaches the notes of the user.
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('#scripts/build.ts')), '--check', '1'], {
  stdio: ['ignore', 'ignore', 'inherit'],
})

const sound = readFileSync(file)
const seconds = Math.ceil((sound.length - sound.indexOf('data') - 8) / sound.readUInt32LE(28)) + 1
assert.ok(seconds < 60, 'Give less than a minute of speech')

const plain = (text: string) =>
  text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .match(/[\p{L}\d]+/gu) ?? []
/** The least number of words to change, add or drop. */
function mistakes(text: string, right: string) {
  const [a, b] = [plain(text), plain(right)]
  let row = b.map((_, i) => i + 1)
  for (const [i, word] of a.entries()) {
    let corner = i
    let left = i + 1
    row = row.map((above, j) => {
      const next = Math.min(above + 1, left + 1, corner + Number(word !== b[j]))
      corner = above
      return (left = next)
    })
  }
  return row.at(-1) ?? a.length
}

const browser = await launchExtension(join(root, 'tmp', 'browser'), file + '%noloop', join(home, 'profile'))
try {
  const model = undefined as never
  const run = { port: 1, key: '', model, mcp: async () => [] }
  const context = await createContext(browser, run, 'http://localhost:46566')
  const { page, start, btn, root: editor } = context
  await browser.grantPermissions(['microphone'])
  await start()
  await btn('mode', 'settings').click()
  const wish = editor.locator('#speech')
  if (!(await wish.isChecked())) await wish.check()
  await editor.getByText('Она понимает русский и английский').waitFor({ timeout: 600_000 })
  await btn('mode', 'edit').click()
  await page.mouse.click(82, 68)
  const words = editor.locator('.words')
  const count = await words.count()
  await btn('recordVoice').click()
  await editor.getByRole('timer').waitFor()
  const began = performance.now()
  await editor.locator('.heard:not([data-waiting])').waitFor({ timeout: 30_000 })
  console.log('First words after ' + ((performance.now() - began) / 1000).toFixed(1) + ' s')
  await editor
    .getByRole('timer')
    .filter({ hasText: '0:' + String(seconds).padStart(2, '0') + ' /' })
    .waitFor({ timeout: seconds * 1000 + 5000 })
  console.log('Live: ' + (await editor.locator('.heard').innerText()))
  await btn('stopVoice').click()
  const stopped = performance.now()
  await words.nth(count).waitFor()
  await page.waitForFunction(
    (field) => field?.getAttribute('aria-busy') === 'false',
    await words.nth(count).elementHandle(),
    { timeout: 60_000 },
  )
  const text = await words.nth(count).inputValue()
  console.log('Last words ' + ((performance.now() - stopped) / 1000).toFixed(1) + ' s after the recording')
  console.log('Text: ' + text)
  await btn('removeAudio').click()
  if (!own) assert.ok(mistakes(text, said) <= 1, 'Said: ' + said)
} finally {
  await browser.close()
}
