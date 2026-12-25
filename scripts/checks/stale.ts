import assert from 'node:assert/strict'
import { type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close' } }

export async function check({
  page,
  start,
  root,
  btn,
  comment,
  shot,
  preview,
  mark,
  output,
  count,
  bubble,
  drag,
}: Context) {
  await start()
  await comment.fill('Пустое место')
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  await shot.selectOption('pair')
  await btn('openPicture', 'screen').waitFor()
  const outline = root.locator('canvas[aria-label="Выделить объект или область"]')
  assert.ok(await outline.isVisible())
  assert.ok((await count()) > 0)
  await page.evaluate(() => {
    document.body.style.background = '#006025'
    document.querySelector('#titleA')!.remove()
  })
  await root.getByText(/Страница изменилась/).waitFor()
  assert.equal(await btn('save').isDisabled(), true)
  assert.ok(await outline.isHidden())
  assert.equal(await preview.count(), 0)
  assert.equal(await count(), 0)
  assert.ok(await root.getByRole('button', { name: 'Копировать заметку', exact: true }).isDisabled())
  await btn('refresh').click()
  assert.equal(await comment.inputValue(), 'Пустое место')
  assert.ok(await outline.isVisible())
  await page.mouse.click(330, 68)
  await btn('openPicture', 'screen').click()
  await mark('result').click()
  const green = await output.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const [r, g] = ctx.getImageData(6, 6, 1, 1).data
    return g - r > 50
  })
  assert.ok(green, 'new selection must use new frame')
  await mark('done').click()

  // The element goes away while its comment is being typed, and the rest of the text goes on in the panel.
  await page.evaluate(() => {
    document.addEventListener('keydown', ({ key }) => (document.body.dataset.heard = key))
  })
  await page.mouse.click(330, 68)
  await bubble.waitFor()
  await comment.fill('')
  await page.keyboard.type('abc')
  await page.evaluate(() => document.querySelector('#titleB')!.remove())
  await bubble.waitFor({ state: 'detached' })
  await page.keyboard.type('def')
  assert.equal(await comment.inputValue(), 'abcdef')
  assert.equal(await page.locator('body').getAttribute('data-heard'), null, 'the site hears no key')
  await page.keyboard.press('Escape')
  await root.waitFor({ state: 'detached' })
  await page.evaluate(() => delete document.body.dataset.heard)

  // The same when nothing has been typed yet and the focus is on the page layer, as after a rectangle.
  await start()
  await btn('discard').click()
  await btn('tool', 'box').click()
  const card = page.locator('main article', { hasText: 'Подписать' })
  const { x, y } = (await card.boundingBox())!
  await drag(x - 4, y - 4, x + 180, y + 90)
  await bubble.waitFor()
  assert.equal(await comment.evaluate((el) => el.matches(':focus')), false)
  await card.evaluate((el) => el.remove())
  await bubble.waitFor({ state: 'detached' })
  await page.keyboard.type('def')
  assert.equal(await comment.inputValue(), 'def')
  assert.equal(await page.locator('body').getAttribute('data-heard'), null, 'the site hears no key')
  await page.keyboard.press('Escape')
  await root.waitFor({ state: 'detached' })
}
