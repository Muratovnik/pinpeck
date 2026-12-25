import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

const body = `
  <style>
    body{margin:0;height:3000px;font:16px/20px Arial}
    #menu:not(.open){display:none}
    #target{position:absolute;left:300px;top:1400px;width:200px;height:60px}
    ul{position:absolute;left:40px;top:200px;width:200px;margin:0;padding:0}
  </style>
  <button id="target">Confirm order</button>
  <div id="menu"><button id="hidden">Sign out</button></div>
  <button id="reused">Now something else</button>
  <ul><li>Tea <button>Buy</button></li><li>Cup <button>Buy</button></li></ul>`

/** "Show on the page" finds the element a note is about, wherever it is now. */
export async function check(context: Context) {
  const { page, project, visit, start, btn, root, comment, preview, notes, stored, createNote } = context
  const box = { x: 300, y: 300, w: 200, h: 60 }
  const note = (comment: string, label: string, selector: string) =>
    createNote({
      page: project + '/orders',
      comment,
      bounds: box,
      subjects: [{ ref: 1, label, tag: 'button', selector, box, purpose: 'change' }],
    })
  await note('scrolled', 'Confirm order', '#target')
  await note('gone', 'Old button', '#gone')
  await note('hidden', 'Sign out', '#hidden')
  await note('reused', 'Something', '#reused')
  await note('twin', 'Buy', 'html > body > ul > li:nth-of-type(2) > button')
  await createNote({ page: project + '/orders', comment: 'area', bounds: box, subjects: [] })

  await visit('/orders', body)
  await start()
  await btn('mode', 'list').click()
  const frame = root.locator('.extent')
  const mark = root.locator('.marks button[aria-label$="cup"]')
  const status = root.locator('[role=status]')
  const show = async (comment: string, text?: string) => {
    await root.locator('.note').filter({ hasText: comment }).locator('[data-action=locateNote]').click()
    if (text) await status.filter({ hasText: text }).waitFor()
    else await status.waitFor({ state: 'detached' })
  }
  const around = (selector: string) =>
    eventually(async () => {
      const [a, b] = [await frame.boundingBox(), await page.locator(selector).boundingBox()]
      return !!a && !!b && Math.abs(a.x - b.x) <= 3 && Math.abs(a.y - b.y) <= 3
    }, true)

  await show('scrolled')
  await frame.waitFor()
  assert.ok((await page.evaluate(() => scrollY)) > 700)
  await around('#target')
  await page.mouse.move(700, 400)
  await page.evaluate(() => scrollBy(0, 90))
  await around('#target')

  await show('gone', 'no longer on the page')
  assert.ok(await frame.isHidden())
  await show('hidden', 'hidden now')
  assert.ok(await frame.isHidden())
  await show('reused', 'Another element is in its place')
  assert.ok(await frame.isHidden())
  await show('twin', 'several identical elements')
  await around('li:nth-of-type(2) > button')

  // A note saved here knows its row, wherever that stands and whatever stands in its place.
  await btn('mode', 'edit').click()
  const { x, y } = (await page.locator('li:nth-of-type(2) > button').boundingBox())!
  await page.mouse.click(x + 5, y + 5)
  await comment.fill('cup')
  await btn('save').click()
  await btn('mode', 'list').click()
  await show('cup')
  const { id } = (await notes()).find((row: { comment: string }) => row.comment === 'cup')
  assert.ok((await stored(id)).subjects[0].mark)
  await around('li:nth-of-type(2) > button')
  await page.evaluate(() =>
    document.querySelector('ul')!.insertAdjacentHTML('afterbegin', '<li>Pot <button>Buy</button></li>'),
  )
  await show('cup')
  await around('li:nth-of-type(3) > button')
  await eventually(async () => {
    const [a, b] = [await mark.boundingBox(), await page.locator('li:nth-of-type(3) > button').boundingBox()]
    return !!a && !!b && a.y < b.y + b.height && a.y + a.height > b.y
  }, true)
  await mark.click()
  await eventually(() => comment.inputValue(), 'cup')
  assert.match((await preview.textContent())!, /@1 .*li:nth-of-type\(3\) > button/s)
  await btn('discard').click()
  await btn('mode', 'list').click()
  await page.evaluate(() => document.querySelector('li:nth-of-type(3)')!.remove())
  await show('cup', 'Another element is in its place')
  await show('area', 'no element')
  assert.ok(await frame.isVisible())
  await btn('mode', 'edit').click()
  assert.ok(await frame.isHidden())
  assert.equal(await root.getByText('no element').count(), 0)
}
