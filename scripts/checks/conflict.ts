import assert from 'node:assert/strict'
import { wav, type Context } from '#scripts/check-context.ts'

export async function check({
  page,
  start,
  call,
  notes,
  createNote,
  root,
  btn,
  comment,
  count,
  tooltip,
  siteCount,
  draftAudio,
}: Context) {
  const audio = root.locator('[data-action=playAudio][aria-disabled=false]')
  const source = wav.toString('base64')
  const image = await page.screenshot()
  await createNote({
    audio: { mimeType: 'audio/wav', data: source },
    pictures: [
      {
        view: 'screen',
        width: image.readUInt32BE(16),
        height: image.readUInt32BE(20),
        url: 'data:image/png;base64,' + image.toString('base64'),
      },
    ],
  })
  await start()
  await siteCount(1)
  await btn('mode', 'list').click()
  await btn('editNote').click()
  await audio.waitFor()
  assert.equal(await draftAudio(), source)
  await comment.fill('My local edit')
  await page.evaluate(() => history.pushState(null, '', '?another'))
  await root.locator('#comment:placeholder-shown').waitFor()
  assert.equal(await count(), 0)
  await page.goBack()
  await root.locator('#comment:not(:placeholder-shown)').waitFor()
  assert.equal(await comment.inputValue(), 'My local edit')
  await audio.waitFor()
  assert.equal(await draftAudio(), source)
  const [recent] = await notes()
  await call('resolve_note', { id: recent.id, page: recent.page, updated: recent.updated })
  const tools = async () => (await comment.boundingBox())!.y
  const before = await tools()
  await btn('save').click()
  await root.getByText('Сохраните свой текст как новую заметку').waitFor()
  assert.equal(await tools(), before, 'a message must not move the tools')
  for (let reloads = 0; reloads <= 2; reloads++) {
    if (reloads) {
      await page.reload()
      await start()
    }
    await btn('saveCopy').waitFor()
    await tooltip(btn('saveCopy'))
    assert.equal(await comment.inputValue(), 'My local edit')
    await siteCount(0)
  }
  assert.equal((await notes()).length, 0)
  await btn('saveCopy').click()
  await root.locator('#comment:placeholder-shown').waitFor()
  await siteCount(1)
  const [copy] = await notes()
  assert.notEqual(copy.id, recent.id)
  assert.equal(copy.comment, 'My local edit')
  assert.equal(copy.hasAudio, true)
  // Closing the note did not change its picture, so the copy still has it after the reloads.
  assert.deepEqual(copy.views, ['screen'])
  const [, clip] = await call('read_note', { id: copy.id, audio: true })
  assert.equal(clip.mimeType, 'audio/wav')
  assert.equal(clip.data, source)
}
