import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'pair' } }

export async function check({
  page,
  project,
  start,
  database,
  call,
  notes,
  createNote,
  root,
  btn,
  comment,
  shot,
  siteCount,
}: Context) {
  const saved = await createNote()
  await createNote({ comment: 'Следующая заметка' })
  await start()
  await btn('mode', 'list').click()
  await siteCount(2)
  // Changing a note keeps a copy in the browser, which has to go with the note.
  const row = root.locator('.note').filter({ hasText: saved.comment })
  await row.locator('[data-action=resolveNote]').click()
  await siteCount(1)
  await row.locator('[data-action=resolveNote]').click()
  await siteCount(2)
  assert.deepEqual(await database('cache', 'getAllKeys'), [saved.id])
  const { updated } = (await notes()).find((note: { id: string }) => note.id === saved.id)
  await call('delete_note', { id: saved.id, page: saved.page, updated })
  await root.getByText('Следующая заметка', { exact: false }).first().waitFor()
  await siteCount(1)
  await btn('resolveNote').click()
  await siteCount(0)
  await btn('resolveNote').click()
  await siteCount(1)
  const cacheIds = await database<string[]>('cache', 'getAllKeys')
  assert.equal(cacheIds.length, 1)
  assert.ok(!cacheIds.includes(saved.id))
  const [remaining] = await notes()
  const { id } = remaining
  // A question under the note is no change of it: an edit that began before is still saved.
  await btn('editNote').click()
  await call('reply_to_note', { id, updated: remaining.updated, reply: 'Какой отступ нужен?' })
  const rewrite = async (text: string) => {
    await comment.fill(text)
    // The list opens while the note is still being saved, and stays open after that.
    await btn('save').evaluate((save: HTMLElement) => {
      const editor = save.getRootNode() as ShadowRoot
      save.click()
      editor.querySelector<HTMLElement>('[data-action=mode][data-value=list]')!.click()
    })
    await root.locator('.note').filter({ hasText: text }).waitFor()
  }
  await rewrite('Следующая заметка, отступ 10 px')
  const reply = root.locator('.reply')
  // It came during the edit, so it is still to be read, but the agent has a new comment to answer.
  await reply.filter({ hasText: 'Какой отступ нужен?' }).waitFor()
  const { items } = JSON.parse((await call('list_notes'))[0].text)
  assert.equal(items.find((item: { id: string }) => item.id === id).replied, undefined)
  await btn('editNote').click()
  await reply.filter({ hasText: 'Какой отступ нужен?' }).waitFor()
  await rewrite('Следующая заметка, отступ 12 px')
  assert.equal(await reply.count(), 0, 'an answer to the earlier comment stays')
  const { updated: changed } = (await notes())[0]
  await call('reply_to_note', { id, updated: changed, reply: 'Сделал 12 px.\nПроверьте в тёмной теме.' })
  await btn('retry').click()
  await reply.filter({ hasText: 'Ответ агента. Сделал 12 px.' }).waitFor()
  await btn('editNote').click()
  await reply.filter({ hasText: 'Проверьте в тёмной теме.' }).waitFor()
  await btn('discard').click()
  await reply.waitFor({ state: 'detached' })
  await btn('mode', 'list').click()
  await call('resolve_note', { id, updated: changed, reply: 'Готово.' })
  await btn('retry').click()
  await reply.filter({ hasText: 'Ответ агента. Готово.' }).waitFor()
  await siteCount(0)
  await btn('mode', 'edit').click()
  await page.goto(project + '/other')
  await start()
  assert.equal(await shot.inputValue(), 'pair')
  await btn('mode', 'list').click()
  await root.locator('.note a').waitFor()
  assert.equal(await root.locator('.note a').getAttribute('href'), project + '/demo')
  assert.equal(await btn('editNote').count(), 0)
  await btn('resolveNote').click()
  await siteCount(1)
  await btn('mode', 'edit').click()
  await page.goto(project + '/demo')
  await start()
  await siteCount(1)

  // Notes of the open page come first, though the others are newer.
  const later = new Date(Date.now() + 60000).toISOString()
  await createNote({ comment: 'Elsewhere', page: project + '/other', updated: later })
  await createNote({ comment: 'Here' })
  await btn('mode', 'list').click()
  await siteCount(3)
  const order = () => root.locator('.note p:not(.reply)').allInnerTexts()
  const expected = ['Here', 'Следующая заметка, отступ 12 px', 'Elsewhere']
  await eventually(order, expected)
  // A closed note stays under the pointer.
  await btn('resolveNote').click()
  await siteCount(2)
  assert.deepEqual(await order(), expected)
}
