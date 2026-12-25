import assert from 'node:assert/strict'
import { type Context } from '#scripts/check-context.ts'

export async function check({
  page,
  start,
  root,
  btn,
  comment,
  shot,
  clearSelection,
  mark,
  plane,
  count,
  drag,
}: Context) {
  await start()
  await btn('mode', 'settings').click()
  await root.locator('#shots').selectOption('pair')
  await btn('mode', 'edit').click()
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  await comment.fill('Unmarked capture')
  await btn('openPicture', 'close').waitFor()
  await page.reload()
  await start()
  assert.equal(await comment.inputValue(), 'Unmarked capture')
  assert.equal(await shot.inputValue(), 'pair')
  assert.ok(await btn('shot', 'pair').isVisible())
  assert.equal(await btn('openPicture').count(), 0)
  await page.mouse.click(340, 68)
  await btn('openPicture', 'close').waitFor()
  await btn('openPicture', 'screen').waitFor()
  assert.equal(await btn('shot', 'pair').count(), 0)
  assert.equal(await btn('whole').count(), 0)
  await btn('mode', 'settings').click()
  await root.locator('#shots').selectOption('off')
  await btn('mode', 'edit').click()
  await btn('tool', 'space').click()
  await drag(269, 60, 281, 380)
  assert.equal(await count(), 0)
  await comment.fill('Пустое место')
  await clearSelection.click()
  assert.ok(await btn('save').isDisabled())
  await btn('undo').click()
  assert.ok(await btn('save').isEnabled())
  assert.equal(await root.locator('article').getAttribute('lang'), 'ru')
  await shot.selectOption('close')
  await btn('openPicture', 'close').click()
  await mark('mask').click()
  const q = (await plane.boundingBox())!
  await drag(q.x + q.width * 0.49, q.y + q.height * 0.3, q.x + q.width * 0.51, q.y + q.height * 0.5)
  await mark('done').click()
  await btn('openPicture', 'close').waitFor()
  await page.reload()
  await start()
  assert.equal(await comment.inputValue(), 'Пустое место')
  assert.equal(await shot.inputValue(), 'close')
  assert.equal(await btn('openPicture').count(), 0)
  await page.reload()
  await start()
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  assert.ok(await btn('shot', 'close').isVisible())
  assert.ok(await btn('save').isDisabled())
  await btn('shot', 'close').click()
  await btn('openPicture', 'close').waitFor()
  assert.equal(await shot.inputValue(), 'close')
}
