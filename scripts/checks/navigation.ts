import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'

export async function check({
  page,
  worker,
  start,
  closeEditor,
  call,
  notes,
  root,
  btn,
  comment,
  shot,
  count,
  setupBoard,
  withDraftReadPaused,
}: Context) {
  await start()
  const board = page.url()
  const host = await root.elementHandle()
  const hand = root.locator('[data-action=interact][aria-pressed=true]')
  const expectDraft = async (value: string) => {
    assert.ok(await host.evaluate((node) => node.isConnected), 'Navigation closed the editor')
    await hand.waitFor()
    await page.waitForFunction((text) => {
      const layer = document.querySelector('pinpeck-layer')?.shadowRoot
      const editor = layer?.querySelector('div:last-child:not([inert])')?.shadowRoot
      const input = editor?.querySelector<HTMLTextAreaElement>('#comment')
      return input && !input.readOnly && input.value === text
    }, value)
  }
  await setupBoard()
  await page.mouse.click(100, 65)
  assert.equal(await count(), 1)
  await shot.selectOption('close')
  await btn('openPicture', 'close').waitFor()
  await comment.fill('Board draft @1')
  await btn('interact').click()
  const workspace = root.locator('.workspace')
  const before = await workspace.boundingBox()
  const field = await comment.boundingBox()
  const loading = workspace.getByText('Предыдущий черновик · Загрузка…', { exact: true })
  await withDraftReadPaused(async () => {
    await page.locator('#titleA').click()
    await root.locator('.workspace[inert]').waitFor()
    assert.equal(await workspace.evaluate((el) => getComputedStyle(el).opacity), '1')
    await loading.waitFor()
    assert.deepEqual(await comment.boundingBox(), field)
    assert.deepEqual(await workspace.boundingBox(), before)
    assert.equal(await comment.inputValue(), 'Board draft @1')
    assert.equal(await count(), 1)
  })
  await expectDraft('')
  assert.equal(await loading.count(), 0)
  assert.equal(await count(), 0)
  assert.ok(await btn('undo').isDisabled())
  assert.equal(await btn('openPicture').count(), 0)
  assert.ok(await btn('save').isDisabled())
  await comment.fill('Card draft')
  await page.locator('#titleB').click()
  assert.equal(page.url(), board)
  await expectDraft('Board draft @1')
  assert.equal(await count(), 1)
  assert.equal(await shot.inputValue(), 'close')
  assert.equal(await btn('openPicture').count(), 0)
  assert.ok(await btn('shot', 'close').isVisible())
  await page.evaluate(() => history.pushState(null, '', '?entity=card'))
  await expectDraft('Card draft')
  await page.goBack()
  await expectDraft('Board draft @1')
  // Force one real worker read to reject. A missing draft and an unreadable
  // one must not take the same path through the editor.
  await worker.evaluate(() => {
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (key) {
      if (this.name !== 'drafts') return get.call(this, key)
      IDBObjectStore.prototype.get = get
      throw Error('Read unavailable')
    }
  })
  await page.goForward()
  const error = root.locator('[role=alert]')
  await error.waitFor()
  assert.ok(await workspace.evaluate((el) => Number(getComputedStyle(el).opacity) < 1))
  assert.equal(
    await comment.evaluate((el) => {
      el.focus()
      return el.matches(':focus')
    }),
    false,
  )
  await btn('tool', 'comment').evaluate((button) => {
    if (button instanceof HTMLButtonElement) button.click()
  })
  await error.locator('[data-action=retry]').click()
  await expectDraft('Card draft')
  // The old target isn't in the document yet when the SPA commits the URL.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('#titleA')!.hidden = true
    history.replaceState(null, '', '#details')
    history.replaceState(null, '', location.pathname)
  })
  await expectDraft('Board draft @1')
  assert.equal(await count(), 0)
  await comment.fill('Edited while loading')
  await page.evaluate(() => (document.querySelector<HTMLElement>('#titleA')!.hidden = false))
  await btn('tool', 'comment').click()
  assert.equal(await count(), 1)
  assert.equal(await comment.inputValue(), 'Edited while loading')
  // A script can navigate while a picker or a frozen frame is active.
  await btn('freeze').click()
  await root.locator('[data-action=freeze][aria-pressed=true]').waitFor()
  await page.evaluate(() => (location.hash = 'anchor'))
  await expectDraft('Edited while loading')
  assert.equal(await count(), 0)
  assert.equal(await btn('freeze').getAttribute('aria-pressed'), 'false')
  // Commit a new route before the first capture frame is available. A picture taken a moment
  // ago would only delay this one.
  await page.waitForTimeout(600)
  const opacity = await btn('freeze').evaluate((button) => {
    const host = document.querySelector<HTMLElement>('pinpeck-layer')!
    if (!(button instanceof HTMLButtonElement)) throw Error('Missing freeze button')
    button.click()
    const during = host.style.opacity
    history.replaceState(null, '', '?entity=card')
    return [during, host.style.opacity]
  })
  assert.deepEqual(opacity, ['0', ''])
  await expectDraft('Card draft')
  await btn('tool', 'comment').click()
  assert.equal(await btn('openPicture').count(), 0)
  await page.mouse.click(315, 60)
  await btn('openPicture', 'close').waitFor()
  await btn('save').click()
  await root.locator('#comment:placeholder-shown').waitFor()
  const [entry] = await notes()
  const note = JSON.parse((await call('read_note', { id: entry.id, views: ['close'] }))[0].text)
  assert.equal(note.pictures.length, 1)
  assert.equal(note.page, board + '?entity=card')
  assert.equal(note.comment, 'Card draft')
  assert.equal(note.pageData.subjects[0].label, 'Проверка')
  await call('delete_note', { id: note.id, page: note.page, updated: note.updated })
  await page.evaluate(() => history.replaceState(null, '', location.pathname))
  await expectDraft('Edited while loading')
  await btn('discard').click()
  await closeEditor()
  await page.reload()
  await start()
  assert.equal(await btn('next').count(), 0)
  assert.equal(await shot.inputValue(), 'close')
}
