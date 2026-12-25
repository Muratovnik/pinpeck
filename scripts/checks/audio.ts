import assert from 'node:assert/strict'
import { wav, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'pair' } }

export async function check({
  page,
  start,
  notes,
  createNote,
  root,
  btn,
  comment,
  count,
  siteCount,
}: Context) {
  const audio = root.locator('[data-action=playAudio][aria-disabled=false]')
  // A known header with nothing to decode behind it.
  const silent = wav.subarray(0, 16).toString('base64')
  await createNote({ comment: 'Пустая запись', audio: { mimeType: 'audio/wav', data: silent } })
  await start()
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  assert.equal(await count(), 1)
  await comment.fill('Следующая заметка')
  const file = { name: 'note.wav', mimeType: 'audio/wav', buffer: wav }
  await root.locator('#files').setInputFiles({ ...file, buffer: Buffer.from('invalid') })
  await root.locator('.audio-controls [role=alert]').waitFor()
  const chooser = page.waitForEvent('filechooser')
  await btn('attachFiles').click()
  await (await chooser).setFiles(file)
  await audio.waitFor()
  await audio.click()
  await root.locator('[data-action=playAudio][aria-label="Воспроизвести"]').waitFor()
  await btn('removeAudio').click()
  await root.locator('#files').setInputFiles(file)
  await audio.waitFor()
  await btn('openPicture', 'screen').waitFor()
  assert.ok(await btn('save').isEnabled())
  await comment.focus()
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  await page.keyboard.press('Control+Enter')
  await root.locator('#comment:placeholder-shown').waitFor()
  assert.equal(await count(), 0)
  assert.equal((await notes()).length, 2)
  await siteCount(2)
  await btn('mode', 'list').click()
  await root.locator('.note').filter({ hasText: 'Пустая запись' }).locator('[data-action=editNote]').click()
  await root.locator('.playback').getByText('Не удалось воспроизвести запись.').waitFor()
}
