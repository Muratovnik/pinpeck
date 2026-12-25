import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const body = `
  <style>
    body{margin:0;font:16px/20px Arial}
    ul{position:absolute;left:60px;top:120px;width:240px;margin:0;padding:0;list-style:none}
    li{height:40px;margin-bottom:10px;background:#ddd}
  </style>
  <ul><li id="ann">Ann Private</li><li id="bob">Bob Private</li><li id="sum">Sum</li></ul>`

/** Edits stay true to the screenshot, to a frozen page and to a page that insists on its own look. */
export async function check(context: Context) {
  const { page, visit, start, btn, root, shot, call, notes, stored, mark, plane, drag, comment } = context
  await visit('/pictures', body)
  const text = (selector: string) => page.locator(selector).evaluate((el) => el.textContent)
  const tops = () =>
    page.locator('body > ul > li').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().y))
  const edits = root.locator('.edits li')
  const type = async (selector: string, value: string) => {
    const { x, y } = (await page.locator(selector).boundingBox())!
    await page.mouse.dblclick(x + 20, y + 10)
    const field = root.locator('textarea.typing')
    await field.fill(value)
    await field.press('Enter')
    await eventually(() => text(selector), value)
  }
  await start()
  await type('#ann', 'First name')
  await root.locator('[data-shape=move]').focus()
  await page.keyboard.press('ArrowDown')
  await eventually(tops, [170, 120, 220])

  // A frozen page keeps the edits under its picture and shows them again afterwards.
  await btn('freeze').click()
  await eventually(() => btn('freeze').getAttribute('aria-pressed'), 'true')
  assert.ok(await btn('modify').isDisabled())
  assert.equal(await edits.count(), 2)
  await btn('freeze').click()
  await eventually(() => btn('freeze').getAttribute('aria-pressed'), 'false')
  await eventually(tops, [170, 120, 220])
  assert.equal(await text('#ann'), 'First name')

  // Under a mask the page's own words stay out of the note.
  await btn('openPicture').click()
  await mark('mask').click()
  const { x, y, width, height } = (await plane.boundingBox())!
  await drag(x + width / 2 - 40, y + height / 2 - 12, x + width / 2 + 40, y + height / 2 + 12)
  await mark('done').click()
  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)
  await eventually(() => text('#ann'), 'Ann Private')
  await eventually(tops, [120, 170, 220])
  const [{ id }] = await notes()
  const { details, edits: saved } = await stored(id)
  assert.match(details, /^@1 · text: "First name"\n@1 · move: place 1 → 2 of 3/)
  assert.deepEqual(saved?.[0].texts, [{ part: 0, to: 'First name' }])
  assert.deepEqual(saved?.[0].move?.neighbour, { tag: 'li', selector: '#bob', label: 'li', html: '<li>' })
  const answer = (await call('read_note', { id }))[0].text
  assert.doesNotMatch(answer, /Private/)

  // A saved picture already shows the edits, so the page is left alone until a new one is asked for.
  await btn('mode', 'list').click()
  await btn('editNote').click()
  await btn('openPicture').waitFor()
  assert.equal(await edits.count(), 2)
  assert.equal(await edits.locator('button').count(), 0)
  assert.equal(await text('#ann'), 'Ann Private')
  await shot.selectOption('off')
  await eventually(() => text('#ann'), 'First name')
  await eventually(tops, [170, 120, 220])
  await comment.fill('Without a picture')
  await btn('save').click()
  await eventually(async () => (await stored(id)).comment, 'Without a picture')
  assert.equal((await stored(id)).edits?.length, 1)
  await eventually(() => text('#ann'), 'Ann Private')

  // A page that writes its text over and over has the last word, and the editor stays with it.
  await type('#sum', 'Total')
  await page.evaluate(() => {
    const el = document.querySelector('#sum')!
    const own = { writes: 0 }
    Object.assign(globalThis, { own })
    setInterval(() => {
      if (el.textContent === 'Sum') return
      own.writes++
      el.textContent = 'Sum'
    }, 20)
  })
  const writes = () => page.evaluate(() => (globalThis as unknown as { own: { writes: number } }).own.writes)
  await eventually(async () => (await writes()) > 0 && (await text('#sum')), 'Sum')
  let before = -1
  await eventually(async () => {
    const now = await writes()
    const calm = now === before
    before = now
    await page.waitForTimeout(700)
    return calm
  }, true)
  assert.ok((await writes()) <= 6, String(await writes()))
  await btn('discard').click()

  // Another address has another draft, and the page gets its own look back at once.
  await type('#bob', 'Second name')
  await page.evaluate(() => history.pushState(null, '', '/pictures-next'))
  await eventually(() => text('#bob'), 'Bob Private')
}
