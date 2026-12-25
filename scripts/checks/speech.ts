import assert from 'node:assert/strict'
import type { ServerResponse } from 'node:http'
import { eventually, wav, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off' } }

// The stand-in for the model counts the length of the sound: one number for half a second.
const counted = /^Счёт: один( два)?( три)?( четыре)?\.$/

export async function check({
  browser,
  page,
  worker,
  model,
  start,
  closeEditor,
  call,
  notes,
  project,
  visit,
  root,
  btn,
  comment,
  shot,
  studio,
  mark,
  plane,
  siteCount,
}: Context) {
  let broken = true
  let held: ServerResponse | undefined
  const asked: string[] = []
  model.on('request', ({ url = '' }, response) => {
    asked.push(url.slice(1))
    response.writeHead(200, { 'Access-Control-Allow-Origin': '*' })
    if (url === '/encoder') held = response.write('pin') ? response : undefined
    // As long as the right file, so only the checksum tells them apart.
    else response.end(url === '/tokens' && broken ? 'Pinpeck' : 'pinpeck')
  })
  await browser.grantPermissions(['microphone'])
  await start()

  // Nothing is downloaded before the wish, and a file that was replaced is refused.
  const settings = root.locator('#speech')
  await btn('mode', 'settings').click()
  assert.ok(!(await settings.isChecked()))
  assert.deepEqual(asked, [])
  await settings.check()
  await root.getByText('Не удалось подготовить модель').waitFor()
  assert.deepEqual(asked.splice(0), ['description', 'tokens'])
  broken = false
  await btn('speechRetry').click()
  await root.getByRole('progressbar').waitFor()
  await eventually(async () => asked, ['tokens', 'frontend', 'encoder'], 'what has arrived stays')
  // A download that another tab follows as well.
  await btn('mode', 'edit').click()
  await btn('recordVoice').waitFor()
  held?.end('peck')
  await btn('mode', 'settings').click()
  await root.getByText('Она понимает русский и английский').waitFor()
  assert.equal(await root.getByRole('progressbar').count(), 0)

  // The words come while the user speaks, and the last reading replaces them.
  const words = root.locator('.words')
  const heard = root.locator('.heard')
  const record = btn('recordVoice')
  await btn('mode', 'edit').click()
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  await record.click()
  await heard.filter({ hasText: /^один/ }).waitFor()
  await btn('stopVoice').click()
  await eventually(async () => counted.test(await words.inputValue()), true)
  await eventually(() => words.getAttribute('readonly'), null)
  await words.fill('Сдвинуть кнопку')
  await closeEditor()
  await start()
  await eventually(() => words.inputValue(), 'Сдвинуть кнопку')

  // Another recording and a file stand beside it. The file has no sound.
  await record.click()
  await heard.filter({ hasText: /^один/ }).waitFor()
  await btn('stopVoice').click()
  await words.nth(1).waitFor()
  await root.locator('#files').setInputFiles({ name: 'silence.wav', mimeType: 'audio/wav', buffer: wav })
  await words.nth(2).waitFor()
  await eventually(() => words.nth(2).getAttribute('placeholder'), 'Слов не слышно')
  await btn('save').click()
  await siteCount(1)
  const [saved] = await notes()
  assert.equal(saved.comment, '')
  assert.match(saved.transcript, /^Сдвинуть кнопку\nСчёт: один/)
  const read = async () => JSON.parse((await call('read_note', { id: saved.id }))[0].text)
  const { transcripts } = await read()
  assert.equal(transcripts[0], 'Сдвинуть кнопку')
  assert.match(transcripts[1], counted)
  assert.equal(transcripts[2], '')

  // The list shows the words of a note without a comment. A removed recording takes its text along.
  await btn('mode', 'list').click()
  const item = root.locator('.note').filter({ hasText: 'Сдвинуть кнопку' })
  await item.locator('[data-action=editNote]').click()
  await eventually(() => words.first().inputValue(), 'Сдвинуть кнопку')
  await root.locator('[data-action=removeAudio]').nth(1).click()
  await words.first().fill('Сдвинуть кнопку вправо')
  await btn('save').click()
  await eventually(async () => (await read()).transcripts, ['Сдвинуть кнопку вправо', ''])
  await words.first().waitFor({ state: 'detached' })

  // A note that is saved at once waits for the last words.
  await page.mouse.click(82, 68)
  await record.click()
  await heard.filter({ hasText: /^один/ }).waitFor()
  await btn('stopVoice').click()
  await words.waitFor()
  await comment.fill('Сразу')
  await btn('save').click()
  await siteCount(2)
  const quick = (await notes()).find((note: { comment: string }) => note.comment === 'Сразу')
  assert.match(quick.transcript, counted)

  // The page can go before the last words. A draft gets them when it is opened again.
  const speak = async () => {
    await btn('tool', 'comment').click()
    await page.mouse.click(82, 68)
    await record.click()
    await heard.filter({ hasText: /^один/ }).waitFor()
    await btn('stopVoice').click()
    await words.waitFor()
  }
  await speak()
  await page.reload()
  await start()
  await eventually(async () => counted.test(await words.inputValue()), true, 'draft')
  await btn('discard').click()
  // A note that was being saved is saved without them, gets them later and leaves no draft.
  await speak()
  await comment.fill('На ходу')
  await btn('save').click()
  await root.getByText('Дописываем текст записи').first().waitFor()
  await page.goto(project + '/elsewhere')
  const left = async () => (await notes()).find((note: { comment: string }) => note.comment === 'На ходу')
  await eventually(async () => counted.test((await left())?.transcript), true, 'left')
  await visit('/demo')
  await start()
  assert.equal(await comment.inputValue(), '')
  assert.equal(await words.count(), 0)
  const late = await left()
  await call('delete_note', { id: late.id, page: late.page, updated: late.updated })
  await siteCount(2)
  await btn('tool', 'comment').click()

  // A comment on a picture is spoken as well.
  await page.mouse.click(82, 68)
  await comment.fill('По снимку')
  await shot.selectOption('close')
  await btn('openPicture', 'close').click()
  await mark('comment').click()
  await plane.click()
  const dialog = studio.locator('dialog')
  await dialog.locator('[data-action=recordVoice]').click()
  await dialog.locator('.heard').filter({ hasText: /^один/ }).waitFor()
  await dialog.locator('[data-action=stopVoice]').click()
  await eventually(async () => counted.test(await dialog.locator('.words').inputValue()), true)
  await dialog.locator('button[type=submit]').click()
  await mark('done').click()
  await btn('save').click()
  await siteCount(3)
  const pinned = (await notes()).find((note: { comment: string }) => note.comment === 'По снимку')
  const pinText = async () => {
    const [{ text }] = await call('read_note', { id: pinned.id })
    return JSON.parse(text).pictures[0].pins[0].transcripts?.[0]
  }
  const pinSaid = await pinText()
  assert.match(pinSaid, counted)
  // The draft of a saved note keeps the words of its pins.
  await btn('mode', 'list').click()
  await root.locator('.note').filter({ hasText: 'По снимку' }).locator('[data-action=editNote]').click()
  await btn('openPicture', 'close').waitFor()
  await comment.fill('По снимку, ещё раз')
  await page.reload()
  await start()
  await eventually(() => comment.inputValue(), 'По снимку, ещё раз')
  await btn('save').click()
  await root.locator('#comment:placeholder-shown').waitFor()
  assert.equal(await pinText(), pinSaid)

  // Without the wish nothing is written, and the old texts stay. The model leaves the browser on request.
  await btn('mode', 'settings').click()
  await settings.uncheck()
  await btn('speechRemove').waitFor()
  await btn('mode', 'edit').click()
  await page.mouse.click(82, 68)
  await record.click()
  await root
    .getByRole('timer')
    .filter({ hasText: /0:0[1-9]/ })
    .waitFor()
  assert.equal(await heard.count(), 0)
  await btn('stopVoice').click()
  await root.locator('[data-action=playAudio][aria-disabled=false]').waitFor()
  assert.equal(await words.count(), 0)
  assert.equal(await btn('writeWords').count(), 0)
  await btn('mode', 'settings').click()
  await settings.check()
  await btn('mode', 'edit').click()
  await btn('writeWords').click()
  await eventually(async () => counted.test(await words.inputValue()), true)
  await btn('mode', 'settings').click()
  await settings.uncheck()
  await btn('speechRemove').click()
  await btn('speechRemove').waitFor({ state: 'detached' })
  await eventually(() => worker.evaluate(() => caches.has('speech-model')), false)
  assert.deepEqual(asked, ['tokens', 'frontend', 'encoder', 'decoder', 'joint'])
}
