import assert from 'node:assert/strict'
import { type Context } from '#scripts/check-context.ts'

export async function check({
  page,
  start,
  closeEditor,
  root,
  btn,
  comment,
  shot,
  preview,
  bubble,
  choosePreviews,
  count,
  drag,
  watchOverlay,
}: Context) {
  await start()
  await page.evaluate(() => {
    const wrapper = document.createElement('div')
    wrapper.id = 'nested-wrapper'
    wrapper.style.cssText = 'position:fixed;left:460px;top:420px;width:120px;height:60px'
    wrapper.innerHTML =
      '<button id="nested-target" style="display:block;width:100%;height:100%;margin:0">Nested</button>'
    document.body.append(wrapper)
  })
  await btn('tool', 'comment').click()
  await page.mouse.click(510, 450)
  await comment.fill('Keep this target')
  await preview.locator('summary').click()
  const text = preview.locator('pre')
  const target = await text.innerText()
  assert.match(target, /#nested-target/)
  const ref = target.match(/@\d+/)![0]
  await choosePreviews('pair')
  const watching = await watchOverlay()
  const thumbnail = bubble.locator('.picture img').first()
  const originalThumb = await thumbnail.elementHandle()
  assert.ok(originalThumb)
  const firstPreview = await thumbnail.getAttribute('src')
  assert.ok(firstPreview)
  const originalBox = await bubble.boundingBox()
  await page.mouse.click(510, 450)
  await page.mouse.click(515, 450)
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.ok(await originalThumb.evaluate((img) => img.isConnected), 'the pin kept its preview')
  // The clicked point is not drawn into the picture, so another point of the same target does not change it.
  assert.equal(await thumbnail.getAttribute('src'), firstPreview)
  assert.match(await text.innerText(), /x=515, y=450/)
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  await btn('undo').click()
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.deepEqual(await bubble.boundingBox(), originalBox)
  assert.equal(await thumbnail.getAttribute('src'), firstPreview)
  await page.mouse.click(82, 68)
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.match(await text.innerText(), /#titleA/)
  assert.notEqual(await thumbnail.getAttribute('src'), firstPreview)
  assert.equal(await watching.evaluate((read) => read(true)), false, 'no flash on reselection or retarget')
  const viewportImage = bubble.locator('[data-value=screen] img')
  const originalScreen = await viewportImage.getAttribute('src')
  assert.ok(originalScreen)
  await page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = '#nested-target[data-state=active] { background:#ff0055 }'
    document.head.append(style)
    document.getElementById('nested-target')!.setAttribute('data-state', 'active')
  })
  await page.mouse.click(82, 68)
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.notEqual(await viewportImage.getAttribute('src'), originalScreen)
  await page.evaluate(() => document.getElementById('nested-target')!.removeAttribute('data-state'))
  await page.mouse.click(510, 450)
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.equal(await thumbnail.getAttribute('src'), firstPreview)
  await btn('undo').click()
  assert.match(await text.innerText(), /#titleA/)
  await btn('undo').click()
  await shot.selectOption('off')
  await btn('focus').focus()
  await page.keyboard.press('ArrowRight')
  await drag(581, 450, 590, 450)
  assert.equal(await count(), 1)
  assert.match(await text.innerText(), /#nested-target/)
  assert.match(await text.innerText(), /x=510, y=450/)
  assert.equal((await text.innerText()).match(/@\d+/)![0], ref)
  await btn('discard').click()
  await closeEditor()
  await start()
  assert.equal(await shot.inputValue(), 'off')
}
