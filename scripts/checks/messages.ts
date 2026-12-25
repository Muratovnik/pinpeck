import assert from 'node:assert/strict'
import { type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off' } }

const texts = {
  en: {
    place: 'To save the note, select a place on the page.',
    wrongKey: 'did not accept the key',
    keyCopies: 'did not accept the key. These are the copies kept in this browser',
    unreachable: 'is not responding. These are the copies kept in this browser',
    notPaired: 'No local server is connected',
    insertAll: 'Insert all',
    restored: ['Draft restored', 'choose Off'],
  },
  ru: {
    place: 'Чтобы сохранить заметку, выделите место на странице.',
    wrongKey: 'не принял ключ',
    keyCopies: 'не принял ключ. Показаны копии из этого браузера',
    unreachable: 'не отвечает. Показаны копии из этого браузера',
    notPaired: 'Локальный сервис не подключён',
    insertAll: 'Вставить всё',
    restored: ['Черновик восстановлен', 'выберите «Без снимка»'],
  },
}

/** What went wrong and what to do is visible in both languages. */
export async function check(context: Context) {
  const { key, page, start, btn, comment, root, shot, clearSelection, createNote, database, worker } = context
  const status = root.locator('[role=status]')
  const first = await createNote({ comment: 'First note' })
  await createNote({ comment: 'Second note' })
  await start()
  for (const [language, text] of Object.entries(texts)) {
    await btn('mode', 'settings').click()
    await root.locator('#language').selectOption(language)
    await root.locator('#pair').fill('not-the-key')
    await btn('pair').click()
    await status.filter({ hasText: text.wrongKey }).waitFor()

    await btn('mode', 'edit').click()
    assert.equal(await root.locator('[data-missing]').count(), 0)
    await comment.fill('Text without a place')
    await root.locator('[data-missing]').filter({ hasText: text.place }).waitFor()
    assert.ok(await btn('save').isDisabled())
    await page.mouse.click(82, 68)
    await root.locator('[data-missing]').waitFor({ state: 'detached' })
    assert.ok(await btn('save').isEnabled())

    // One table for two elements, and one button for all of it.
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.click(335, 71)
    await page.keyboard.up('ControlOrMeta')
    const comparison = root.locator('details', { has: page.locator('table') })
    await comparison.locator('summary').click()
    assert.equal(await comparison.locator('td', { hasText: / × .* px$/ }).count(), 2)
    assert.doesNotMatch(await comparison.locator('p').innerText(), / × /)
    await comparison.getByRole('button', { name: text.insertAll }).click()
    assert.match(await comment.inputValue(), /@1 \/ @2\n.* × .* px \/ .* × .* px\n[^]*↔/)

    // A restored draft names the option as the list of screenshots does.
    await shot.selectOption('close')
    await btn('openPicture').waitFor()
    await page.reload()
    await start()
    for (const part of text.restored) await status.filter({ hasText: part }).waitFor()
    const off = await shot.locator('option[value=off]').innerText()
    assert.ok((await status.innerText()).includes(off), off)
    await shot.selectOption('off')
    await btn('discard').click()
    await clearSelection.isDisabled()

    const local = root.locator('[data-local]')
    const list = async (hint?: string) => {
      await btn('mode', 'list').click()
      await btn('retry').click()
      if (hint) await local.filter({ hasText: hint }).waitFor()
      else await local.waitFor({ state: 'detached' })
      await btn('mode', 'edit').click()
    }
    await list()
    await database('pairing', 'put', 'outdated-key', 'token')
    await list(text.keyCopies)
    await database('pairing', 'delete', 'token')
    await list(text.notPaired)
    await database('pairing', 'put', key, 'token')
    await worker.evaluate(() => {
      Reflect.set(globalThis, 'connected', fetch)
      globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
    })
    await list(text.unreachable)
    await worker.evaluate(() => {
      globalThis.fetch = Reflect.get(globalThis, 'connected')
    })
    await list()
  }

  // Two clicks at one point close a note and open it again, not its neighbour.
  await btn('mode', 'list').click()
  const row = root.locator('.note').filter({ hasText: first.comment })
  const button = row.locator('[data-action=resolveNote]')
  const { x, y, width, height } = (await button.boundingBox())!
  for (const pressed of ['true', 'false']) {
    await page.mouse.click(x + width / 2, y + height / 2)
    await row.locator('[data-action=resolveNote][aria-pressed=' + pressed + ']').waitFor()
    assert.deepEqual(await button.boundingBox(), { x, y, width, height })
    assert.equal(
      await root.locator('[data-action=resolveNote][aria-pressed=true]').count(),
      +(pressed === 'true'),
    )
  }
  // The next visit puts a closed note last.
  await btn('mode', 'edit').click()
  await btn('mode', 'list').click()
  await root.locator('.note').first().locator('[data-action=resolveNote]').click()
  await root.locator('[data-action=resolveNote][aria-pressed=true]').waitFor()
  await btn('mode', 'edit').click()
  await btn('mode', 'list').click()
  await root.locator('.note:last-child [aria-pressed=true]').waitFor()
}
