import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'pair' } }

export async function check({
  page,
  start,
  closeEditor,
  root,
  btn,
  preview,
  count,
  freezeKey,
  tooltip,
  withDraftReadPaused,
}: Context) {
  // Opening from the toolbar grants access to the tab, as the keyboard command does.
  await start()
  await closeEditor()
  await page.evaluate(() => {
    document
      .querySelector('#titleB')!
      .insertAdjacentHTML(
        'afterend',
        '<aside id="tip" style="position:fixed;left:370px;top:97px;background:gold;width:140px;padding:12px">Подсказка</aside>',
      )
    document.head.insertAdjacentHTML('beforeend', '<style>#titleB:not(:hover)+#tip{display:none}</style>')
  })
  await page.mouse.move(328, 65)
  await page.locator('#tip').waitFor()
  await withDraftReadPaused(async () => {
    await start(true)
    assert.equal(await root.locator('.workspace[inert]').count(), 1)
    assert.ok(
      await root
        .locator('canvas')
        .last()
        .evaluate((el) => el.hasAttribute('inert')),
    )
  })
  await root.locator('.workspace:not([inert])').waitFor()
  await tooltip(btn('freeze'), freezeKey)
  await page.mouse.click(378, 109)
  assert.equal(
    await root
      .locator('canvas')
      .first()
      .evaluate((canvas) => canvas.hasAttribute('hidden')),
    false,
    await root
      .locator('[role=status]')
      .allTextContents()
      .then((messages) => messages.join(' ')),
  )
  assert.equal((await btn('focus').textContent())?.trim(), 'Подсказка')
  await page.evaluate(() => document.querySelector('#titleB')!.remove())
  await page.mouse.click(340, 68)
  assert.equal(await count(), 1)
  assert.ok((await preview.locator('pre').textContent())?.includes('#titleB'))
  await btn('discard').click()
  // The hand works on the page as it is now, and the old picture does not come back after it.
  const still = root.locator('canvas').first()
  const pressed = () => btn('freeze').getAttribute('aria-pressed')
  assert.equal(await pressed(), 'true')
  await btn('interact').click()
  await eventually(pressed, 'false')
  await page.evaluate(() => {
    document.body.style.height = '3000px'
    document.querySelector('#titleA')!.textContent = 'После руки'
  })
  await btn('interact').click()
  await root.locator('canvas[tabindex]:visible').waitFor()
  assert.ok(await still.evaluate((canvas) => canvas.hasAttribute('hidden')))
  assert.equal(await pressed(), 'false')
  await page.mouse.move(700, 600)
  await page.mouse.wheel(0, 40)
  await eventually(() => page.evaluate(() => scrollY), 40)
  const title = (await page.locator('#titleA').boundingBox())!
  await page.mouse.click(title.x + 8, title.y + 8)
  await btn('focus').filter({ hasText: 'После руки' }).waitFor()
  await btn('discard').click()
  // The button freezes what is on the screen, also straight from the hand.
  await btn('interact').click()
  await btn('freeze').click()
  await eventually(pressed, 'true')
  assert.equal(await btn('interact').getAttribute('aria-pressed'), 'false')
  assert.equal(await still.evaluate((canvas) => canvas.hasAttribute('hidden')), false)
  await btn('freeze').click()
  await closeEditor()
  await page.evaluate(() => {
    const modal = document.createElement('dialog')
    modal.innerHTML = '<button>Продолжить</button>'
    document.body.append(modal)
    modal.showModal()
  })
  await start()
  const modal = (await page.getByRole('button', { name: 'Продолжить', exact: true }).boundingBox())!
  await page.mouse.click(modal.x + 12, modal.y + 10)
  await btn('focus').filter({ hasText: 'Продолжить' }).waitFor()
}
