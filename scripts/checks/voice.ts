import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'pair' } }

export async function check({
  browser,
  page,
  worker,
  start,
  closeEditor,
  call,
  notes,
  createNote,
  root,
  btn,
  comment,
  count,
  siteCount,
  draftAudio,
  inspectRecording,
}: Context) {
  await createNote()
  await browser.grantPermissions(['microphone'])
  await start()
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  assert.equal(await count(), 1)
  const audio = root.locator('[data-action=playAudio][aria-disabled=false]')
  const record = btn('recordVoice')
  // The mark of another note would take the recording there.
  const mark = root.locator('.marks button:visible')
  await mark.waitFor()
  await record.click()
  await btn('stopVoice').waitFor()
  assert.equal(await mark.count(), 0)
  assert.ok(await btn('save').isDisabled())
  await btn('cancelVoice').click()
  await record.waitFor()
  await mark.waitFor()
  assert.equal(await audio.count(), 0)
  await btn('previewPicture', 'screen').waitFor()
  await comment.click()
  await page.keyboard.press('Tab')
  assert.ok(await record.evaluate((button) => button.matches(':focus')))
  await page.keyboard.press('Enter')
  await btn('stopVoice').waitFor()
  const recordingStart = Date.now()
  await root
    .getByRole('timer')
    .filter({ hasText: /0:0[1-9]/ })
    .waitFor()
  assert.ok(await btn('stopVoice').evaluate((button) => button.matches(':focus')))
  const elapsed = (Date.now() - recordingStart) / 1000
  await page.keyboard.press('Enter')
  await audio.waitFor()
  assert.ok(await audio.evaluate((player) => player.matches(':focus')))
  await audio.click()
  await root.locator('[data-action=playAudio][aria-label="Приостановить"]').waitFor()
  await audio.click()
  const wave = root.locator('.waveform')
  await wave.click()
  const seek = Number(await wave.inputValue())
  assert.ok(seek > 0.3)
  await audio.click()
  await root.locator('[data-action=playAudio][aria-label="Приостановить"]').waitFor()
  await audio.click()
  assert.ok(Number(await wave.inputValue()) >= seek)
  await wave.press('Home')
  await wave.press('ArrowRight')
  assert.ok(Number(await wave.inputValue()) >= 0.9)
  const captured = await draftAudio()
  const recording = await inspectRecording(captured)
  assert.ok(
    recording.start &&
      recording.end &&
      recording.duration > 0.85 &&
      Math.abs(recording.duration - elapsed) < 0.35,
    JSON.stringify({ elapsed, recording }),
  )
  assert.equal(await comment.inputValue(), '')
  await btn('save').click()
  await record.waitFor()
  await siteCount(2)
  const voice = (await notes()).find((n: { hasAudio?: boolean }) => n.hasAudio)
  assert.equal(voice.comment, '')
  const [, message] = await call('read_note', { id: voice.id, audio: true })
  assert.equal(message.mimeType, 'audio/webm')
  assert.equal(message.data, captured)
  await call('delete_note', { id: voice.id, page: voice.page, updated: voice.updated })
  await siteCount(1)

  // A pause is not in the file, and the next recording stands beside the first.
  const timer = root.getByRole('timer')
  await page.mouse.click(82, 68)
  await record.click()
  await timer.filter({ hasText: /0:01/ }).waitFor()
  await btn('pauseVoice').click()
  await root.getByRole('button', { name: 'Продолжить запись' }).waitFor()
  const paused = await timer.innerText()
  await page.waitForTimeout(1600)
  assert.equal(await timer.innerText(), paused)
  await btn('pauseVoice').click()
  await timer.filter({ hasText: /0:02/ }).waitFor()
  await btn('stopVoice').click()
  await audio.waitFor()
  const joined = await inspectRecording(await draftAudio())
  assert.ok(
    joined.start && joined.end && joined.duration > 1.85 && joined.duration < 2.9,
    JSON.stringify(joined),
  )
  assert.equal(await record.innerText(), 'Записать ещё')
  await record.click()
  await timer.filter({ hasText: /0:01/ }).waitFor()
  await btn('pauseVoice').click()
  await root.getByRole('button', { name: 'Продолжить запись' }).waitFor()
  await btn('stopVoice').click()
  await audio.nth(1).waitFor()
  const playing = root.locator('[data-action=playAudio][aria-label="Приостановить"]')
  await audio.nth(0).click()
  await playing.waitFor()
  await audio.nth(1).click()
  await eventually(
    () => audio.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label'))),
    ['Воспроизвести', 'Приостановить'],
  )
  await btn('save').click()
  await siteCount(2)
  const both = (await notes()).find((n: { audioCount?: number }) => n.audioCount === 2)
  const [, one, two, ...rest] = await call('read_note', { id: both.id, audio: true })
  assert.deepEqual(rest, [])
  assert.ok((await inspectRecording(one.data)).duration > (await inspectRecording(two.data)).duration)
  const mine = root.locator('.note').filter({ hasText: 'Аудио · 2' })
  await btn('mode', 'list').click()
  await mine.locator('[data-action=editNote]').click()
  await audio.nth(1).waitFor()
  await btn('removeAudio').click()
  await eventually(() => audio.count(), 1)
  await btn('save').click()
  await eventually(async () => (await call('read_note', { id: both.id, audio: true })).length, 2)
  assert.equal((await call('read_note', { id: both.id, audio: true }))[1].data, two.data)
  const { updated } = JSON.parse((await call('read_note', { id: both.id }))[0].text)
  await call('delete_note', { id: both.id, page: both.page, updated })
  await siteCount(1)
  await record.click()
  await root
    .getByRole('timer')
    .filter({ hasText: /0:0[1-9]/ })
    .waitFor()
  const otherTab = await worker.evaluate(() => chrome.tabs.create({ active: true, url: 'about:blank' }))
  try {
    await audio.waitFor({ state: 'attached' })
  } finally {
    await worker.evaluate((id) => chrome.tabs.remove(id), otherTab.id!)
  }
  assert.ok((await inspectRecording(await draftAudio())).end)
  await btn('removeAudio').click()
  await record.click()
  await root
    .getByRole('timer')
    .filter({ hasText: /0:0[1-9]/ })
    .waitFor()
  await closeEditor()
  await start()
  await audio.waitFor()
  const kept = await inspectRecording(await draftAudio())
  assert.ok(kept.start && kept.end && kept.duration > 0.85, 'closing the editor keeps the recording')
}
