import assert from 'node:assert/strict'
import { type Context } from '#scripts/check-context.ts'

export async function check({
  page,
  start,
  root,
  btn,
  comment,
  shot,
  preview,
  bubble,
  mark,
  rendered,
  choosePreviews,
  count,
  moveComment,
}: Context) {
  await start()
  await page.evaluate(() => {
    const wrapper = document.createElement('div')
    wrapper.id = 'timer-wrapper'
    wrapper.style.cssText = 'position:fixed;left:40px;top:420px;width:300px;height:100px'
    const card = document.createElement('div')
    card.id = 'timer-card'
    card.style.cssText = 'width:180px;height:60px'
    card.innerHTML =
      '<div style="width:60px;height:15px"><span id="dot" style="display:block;width:9px;height:9px"></span></div><b>0</b>'
    wrapper.append(card)
    document.body.append(wrapper)
  })
  await btn('tool', 'comment').click()
  await page.mouse.move(44, 424)
  await page.mouse.down()
  await page.evaluate(() => {
    const card = document.getElementById('timer-card')!
    card.replaceWith(card.cloneNode(true))
  })
  await page.mouse.up()
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  const pinField = (await bubble.boundingBox())!
  const dx = Math.max(pinField.x - 44, 44 - pinField.x - pinField.width, 0)
  const dy = Math.max(pinField.y - 424, 424 - pinField.y - pinField.height, 0)
  assert.ok(Math.hypot(dx, dy) >= 14 && Math.hypot(dx, dy) < 40)
  const emptyHeight = (await comment.boundingBox())!.height
  await comment.fill('x'.repeat(220))
  const midHeight = (await comment.boundingBox())!.height
  assert.ok(midHeight > emptyHeight)
  assert.ok(await comment.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  await comment.fill('x'.repeat(3000))
  assert.ok((await comment.boundingBox())!.height > midHeight)
  assert.ok(await comment.evaluate((el) => el.scrollHeight > el.clientHeight))
  await comment.fill('Keep this target')
  await moveComment(bubble, 380, 240)
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  assert.equal(await comment.inputValue(), 'Keep this target')
  const handle = bubble.locator('.comment-grip')
  await handle.press('Shift+ArrowUp')
  assert.equal(Math.round((await bubble.boundingBox())!.y), 230)
  await handle.dblclick()
  assert.deepEqual(await bubble.boundingBox(), pinField)
  await page.keyboard.press('Escape')
  assert.equal(await bubble.count(), 0)
  assert.equal(await comment.inputValue(), 'Keep this target')
  // The next choice, even of the same place, brings the window back with the text.
  await page.mouse.click(44, 424)
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  assert.equal(await bubble.locator('#comment').inputValue(), 'Keep this target')
  await preview.locator('summary').click()
  const text = preview.locator('pre')
  assert.match(await text.innerText(), /#dot/)
  assert.match(await text.innerText(), /x=44, y=424/)
  await btn('parent').click()
  await btn('parent').click()
  assert.match(await text.innerText(), /#timer-card/)
  assert.match(await text.innerText(), /x=44, y=424/)
  const id = (await text.innerText()).match(/@\d+/)![0]
  await btn('parent').click()
  assert.match(await text.innerText(), /#timer-wrapper/)
  assert.match(await root.locator('.draft-label').innerText(), /300 × 100/)
  assert.match(await text.innerText(), /x=44, y=424/)
  await btn('child').click()
  assert.match(await text.innerText(), /#timer-card/)
  assert.match(await root.locator('.draft-label').innerText(), /180 × 60/)
  assert.match(await text.innerText(), /x=44, y=424/)
  await page.evaluate(async () => {
    const card = document.getElementById('timer-card')!
    for (let tick = 1; tick <= 15; tick++) {
      card.style.width = 180 + tick + 'px'
      card.querySelector('b')!.textContent = String(tick)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  })
  await text.filter({ hasText: /195 × 60/ }).waitFor()
  assert.equal(await count(), 1)
  assert.equal(await comment.inputValue(), 'Keep this target')
  assert.equal((await text.innerText()).match(/@\d+/)![0], id)
  assert.ok(await btn('save').isEnabled())
  await choosePreviews('close')
  const beforeMove = await text.innerText()
  async function detailPixels() {
    await btn('previewPicture', 'close').click()
    await mark('result').click()
    const pixels = await rendered()
    await mark('done').click()
    await btn('openPicture', 'close').waitFor()
    return pixels
  }
  const original = await detailPixels()
  assert.match(beforeMove, /x=44\.33, y=424/)
  await page.evaluate(() => {
    document.getElementById('timer-card')!.setAttribute('aria-label', 'Changed in place')
  })
  await root.locator('.tree button[data-action=focus]').filter({ hasText: 'Changed in place' }).waitFor()
  await btn('parent').click()
  await btn('child').click()
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.equal(await text.innerText(), beforeMove)
  assert.equal(await detailPixels(), original)
  await page.evaluate(() => {
    const card = document.getElementById('timer-card')!
    card.style.transform = 'translateX(12px)'
    card.setAttribute('aria-label', 'New label')
  })
  await root.locator('.tree button[data-action=focus]').filter({ hasText: 'New label' }).waitFor()
  await btn('tool', 'comment').click()
  await choosePreviews('pair')
  assert.equal(await text.innerText(), beforeMove)
  await shot.selectOption('off')
  await text.filter({ hasText: /x=56\.33, y=424/ }).waitFor()
  assert.equal(await root.locator('.pictures').count(), 0)
  await shot.selectOption('close')
  assert.ok((await detailPixels()) === original)
  assert.equal(await text.innerText(), beforeMove)
  await shot.selectOption('off')
  await page.mouse.click(56, 424)
  assert.match(await text.innerText(), /#dot/)
  // A replacement target can have no entry in the old frame. A move of
  // its child still invalidates those pixels on the next refinement.
  await shot.selectOption('close')
  await btn('openPicture', 'close').waitFor()
  await page.evaluate(() => {
    const wrapper = document.getElementById('timer-wrapper')!
    wrapper.style.transform = 'translateX(100px)'
    wrapper.style.background = '#cf2480'
    document.getElementById('dot')!.setAttribute('aria-label', 'Moved dot')
  })
  await root.locator('.tree button[data-action=focus]').filter({ hasText: 'Moved dot' }).waitFor()
  await btn('parent').click()
  await root.locator('.captures[aria-busy=false]').waitFor()
  const color = await page.evaluate(
    async (url) => {
      const img = await createImageBitmap(await (await fetch(url)).blob())
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')!
      ctx.drawImage(img, 0, 0)
      img.close()
      return [...ctx.getImageData(14, 14, 1, 1).data]
    },
    await detailPixels(),
  )
  assert.deepEqual(color, [207, 36, 128, 255])
  await shot.selectOption('off')
}
