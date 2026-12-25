import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'
import type { Note } from '#src/model/note.ts'

// The browser compresses the notes of every scenario in the service, so this one runs after them.
export const options: Options = { settings: { shots: 'close' }, alone: true }

/** A saved screenshot becomes smaller without a changed pixel, and the note can still be edited. */
export async function check(context: Context) {
  const { page, worker, start, call, notes, database, root, btn, comment, studio, mark, plane, drag } =
    context
  await start()
  await btn('tool', 'box').click()
  await drag(32, 32, 755, 411)
  await comment.fill('Keep every pixel')
  await btn('openPicture', 'close').click()
  await mark('mask').click()
  const { x, y, width, height } = (await plane.boundingBox())!
  await drag(x + width * 0.3, y + height * 0.3, x + width * 0.4, y + height * 0.4)
  await mark('comment').click()
  await page.mouse.click(x + width * 0.62, y + height * 0.56)
  await studio.locator('dialog textarea').fill('First')
  await page.keyboard.press('Enter')
  async function save() {
    await mark('done').click()
    await btn('save').click()
    await root.locator('#comment:placeholder-shown').waitFor()
  }
  await save()

  const listed = JSON.parse((await call('list_notes'))[0].text)
  const [{ id, updated }] = listed.items
  const read = async () => (await database<Note>('cache', 'get', id))!
  const urls = ({ pictures, markup }: Note) => [pictures[0].url, markup!.frames[0].background!]
  const before = await read()
  assert.ok(urls(before).every((url) => url.startsWith('data:image/png;')))

  await worker.evaluate(() =>
    chrome.alarms.create('retry-pending', { when: Date.now() + 10, periodInMinutes: 1 }),
  )
  const smaller = async () => urls(await read()).map((url, i) => url.length < urls(before)[i].length)
  await eventually(smaller, [true, true])
  const after = await read()
  const [, sent] = await call('read_note', { id, views: ['close'] })
  assert.equal('data:' + sent.mimeType + ';base64,' + sent.data, urls(after)[0])
  for (const [i, url] of urls(after).entries())
    assert.equal(await difference(context, urls(before)[i], url), 0)
  const changes = await call('wait_for_changes', { after: listed.cursor, seconds: 0 })
  assert.deepEqual(JSON.parse(changes[0].text).items, [], 'an agent sees no change')

  // An agent that has read the note before closes it, and the person edits the compressed pictures.
  await call('resolve_note', { id, updated })
  const [guard] = JSON.parse((await call('list_notes', { status: 'resolved' }))[0].text).items
  await call('reopen_note', { id, updated: guard.updated })
  await btn('mode', 'list').click()
  await btn('editNote').click()
  await btn('openPicture', 'close').click()
  await studio.locator('.comment-list').getByText('First').click()
  await studio.locator('dialog textarea').fill('Second')
  await page.keyboard.press('Enter')
  await save()
  assert.equal((await notes()).length, 1)
  const edited = await read()
  assert.equal(edited.markup!.pins[0].text, 'Second')
  assert.equal(await difference(context, urls(before)[1], urls(edited)[1]), 0, 'the mask and the page stay')
  assert.ok((await difference(context, urls(edited)[0], urls(edited)[1])) > 0, 'the pin is drawn')
}

/** The number of pixels that differ, or -1 for pictures of different sizes. */
function difference({ page }: Context, first: string, second: string) {
  return page.evaluate(
    async (urls) => {
      const [a, b] = await Promise.all(
        urls.map(async (url) => {
          const bitmap = await createImageBitmap(await (await fetch(url)).blob())
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
          context.drawImage(bitmap, 0, 0)
          return context.getImageData(0, 0, bitmap.width, bitmap.height)
        }),
      )
      if (a.width !== b.width || a.height !== b.height) return -1
      const right = new Uint32Array(b.data.buffer)
      return new Uint32Array(a.data.buffer).filter((pixel, i) => pixel !== right[i]).length
    },
    [first, second],
  )
}
