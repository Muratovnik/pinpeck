import assert from 'node:assert/strict'
import { eventually, type Context } from '#scripts/check-context.ts'

export async function check({
  browser,
  page,
  worker,
  start,
  call,
  notes,
  root,
  editor,
  btn,
  comment,
  shot,
  preview,
  studio,
  mark,
  rendered,
  plane,
  count,
  drag,
  modifier,
  tooltip,
  siteCount,
  moveComment,
  watchOverlay,
  inspectRecording,
}: Context) {
  await start()
  await btn('tool', 'box').click()
  await drag(32, 32, 755, 411)
  assert.equal(await count(), 3)
  await comment.fill('Оставить рядом')
  await shot.selectOption('pair')
  await btn('openPicture', 'screen').waitFor()
  await root.locator('.captures .picture img').evaluateAll(async (images) => {
    if (images.length !== 2) throw Error('Missing thumbnails')
    await Promise.all(images.map((el) => (el as HTMLImageElement).decode()))
  })
  const duringDrag = await watchOverlay()
  await drag(380, 260, 401, 267)
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.equal(await duringDrag.evaluate((read) => read()), false)
  assert.ok(await btn('undo').isEnabled())
  await btn('undo').click()
  await root.locator('.captures[aria-busy=false]').waitFor()
  assert.equal(await duringDrag.evaluate((read) => read(true)), false)
  await btn('openPicture', 'close').click()
  await tooltip(mark('done'), 'Esc')
  await tooltip(mark('undo'), modifier + '+Z')
  await tooltip(mark('redo'), modifier + '+Shift+Z / ' + modifier + '+Y')
  await tooltip(mark('delete'), 'Delete / Backspace')
  const thickness = studio.getByRole('slider', { name: 'Толщина' })
  await thickness.press('ArrowRight')
  assert.equal(await studio.getByText('5 px', { exact: true }).isVisible(), true)
  await thickness.press('ArrowLeft')
  assert.equal(await studio.getByText('4 px', { exact: true }).isVisible(), true)
  await mark('mask').click()
  await tooltip(mark('select'), 'Esc')
  await tooltip(mark('done'))
  await page.keyboard.press('Escape')
  await tooltip(mark('done'), 'Esc')
  await mark('mask').click()
  const r = (await plane.boundingBox())!
  const pin = studio.locator('dialog textarea')
  const pinList = studio.locator('.comment-list')
  const dialog = studio.locator('dialog')
  const pinAction = (action: string) => dialog.locator('[data-action=' + action + ']')
  await browser.grantPermissions(['microphone'])
  await mark('comment').click()
  const px = r.x + r.width * 0.62,
    py = r.y + r.height * 0.56
  await page.mouse.click(px, py)
  await pin.waitFor()
  assert.ok(await pin.evaluate((field) => field.matches(':focus')))
  const opened = browser.waitForEvent('page')
  await pinAction('chooseMicrophone').click()
  const settings = await opened
  await settings.locator('select').waitFor()
  const [device] = await settings.locator('select').selectOption({ index: 1 })
  const micLabel = await settings.locator('option:checked').innerText()
  assert.ok(device)
  await Promise.all([settings.waitForEvent('close'), settings.locator('button.primary').click()])
  assert.equal(
    await worker.evaluate(
      async () =>
        (await chrome.storage.local.get<{ microphone: { id: string } }>('microphone')).microphone.id,
    ),
    device,
  )
  await pinAction('recordVoice').click()
  await pinAction('stopVoice').waitFor()
  assert.ok(await dialog.locator('button[type=submit]').isDisabled())
  await dialog
    .getByRole('timer')
    .filter({ hasText: /0:0[1-9]/ })
    .waitFor()
  await pinAction('stopVoice').click()
  const pinPlay = pinAction('playAudio')
  await dialog.locator('[data-action=playAudio][aria-disabled=false]').waitFor()
  await pinAction('recordVoice').click()
  await dialog
    .getByRole('timer')
    .filter({ hasText: /0:0[1-9]/ })
    .waitFor()
  await pinAction('stopVoice').click()
  await dialog.locator('[data-action=playAudio][aria-disabled=false]').nth(1).waitFor()
  await dialog.locator('button[type=submit]').click()
  await pinList.getByText('Аудио').click()
  assert.equal(await pin.inputValue(), '')
  await dialog.locator('[data-action=playAudio][aria-disabled=false]').nth(1).waitFor()
  await pinAction('removeAudio').nth(1).click()
  await eventually(() => pinPlay.count(), 1)
  await pinPlay.click()
  await dialog.locator('[data-action=playAudio][aria-label="Приостановить"]').waitFor()
  await pinPlay.click()
  await pin.focus()
  await page.keyboard.insertText('Первый вариант')
  await moveComment(dialog, 146, 98)
  assert.equal(await pin.inputValue(), 'Первый вариант')
  assert.ok(await pinPlay.isVisible())
  assert.equal(await studio.locator('dialog input[type=checkbox]').count(), 1)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('resize'))
    setTimeout(() => document.body.classList.add('tick'), 210)
  })
  await page.waitForTimeout(500)
  assert.equal(await pin.inputValue(), 'Первый вариант')
  await page.keyboard.press('Enter')
  await pinList.getByText('Первый вариант').waitFor()
  assert.equal(await pinList.locator('[aria-pressed=true]').count(), 1)
  await page.mouse.click(px - 60, py)
  assert.equal(await pinList.locator('[aria-pressed=true]').count(), 0)
  assert.equal(await pinList.getByText('Первый вариант').count(), 1)
  await page.mouse.click(px + 10, py - 10)
  assert.equal(await pin.inputValue(), 'Первый вариант')
  await pin.fill('Сделать крупнее')
  await studio.locator('dialog button[type=submit]').click()
  await pinList.getByText('Сделать крупнее').click()
  await studio.locator('dialog button.danger').click()
  assert.equal(await pinList.count(), 0)
  await mark('undo').click()
  await mark('comment').click()
  await page.mouse.click(r.x + r.width * 0.4, py)
  await pin.fill('Вторая метка')
  await page.keyboard.press('Enter')
  await pinList.getByText('Сделать крупнее').click()
  await pin.fill('Не сохранять')
  await page.keyboard.press('Escape')
  await pinList.getByText('Сделать крупнее').waitFor()
  assert.equal(await pinList.getByText('Не сохранять').count(), 0)
  assert.match(await pinList.locator('[aria-pressed=true]').innerText(), /Сделать крупнее/)
  await page.keyboard.press('Delete')
  assert.equal(await pinList.getByText('Сделать крупнее').count(), 0)
  await pinList.getByText('Вторая метка').waitFor()
  await mark('undo').click()
  await pinList.getByText('Вторая метка').click()
  await studio.locator('dialog button.danger').click()
  await mark('mask').click()
  await drag(r.x + r.width * 0.21, r.y + r.height * 0.33, r.x + r.width * 0.42, r.y + r.height * 0.56)
  // The tool stays chosen: masks are drawn one after another.
  assert.equal(await mark('mask').getAttribute('aria-pressed'), 'true')
  await drag(px - 30, py - 65, px + 60, py + 20)
  await mark('text').click()
  await page.mouse.click(r.x + r.width * 0.3, r.y + r.height * 0.8)
  const words = studio.getByRole('textbox', { name: 'Текст' })
  const reopen = async () => {
    await mark('select').click()
    await page.mouse.click(r.x + r.width * 0.3 + 12, r.y + r.height * 0.8 + 6)
    return words.inputValue()
  }
  await page.keyboard.type('Крупнее')
  // Neither Esc nor a click on the picture drops what was typed.
  await page.keyboard.press('Escape')
  assert.equal(await reopen(), 'Крупнее')
  await words.fill('Ещё крупнее')
  await page.mouse.click(r.x + r.width * 0.9, r.y + r.height * 0.9)
  assert.equal(await reopen(), 'Ещё крупнее')
  await page.keyboard.press('Escape')
  await mark('arrow').click()
  await drag(r.x + r.width * 0.48, r.y + r.height * 0.25, r.x + r.width * 0.78, r.y + r.height * 0.42)
  await mark('result').click()
  const close = await rendered()
  await mark('screen').click()
  const screen = await rendered()
  assert.notEqual(close, screen)
  const done = (await mark('done').boundingBox())!
  await page.mouse.dblclick(done.x + done.width - 16, done.y + done.height / 2, { delay: 40 })
  assert.ok(await comment.isVisible())
  assert.ok(micLabel && (await btn('chooseMicrophone').getAttribute('title'))?.endsWith(micLabel))
  assert.equal(await comment.inputValue(), 'Оставить рядом')
  await btn('openPicture', 'close').waitFor()
  assert.ok(await btn('openPicture', 'close').evaluate((button) => button.matches(':focus')))
  await page.keyboard.press('Tab')
  assert.ok(await btn('openPicture', 'screen').evaluate((button) => button.matches(':focus-visible')))
  await btn('save').click()
  await root.locator('#comment:placeholder-shown').waitFor()
  assert.equal(await count(), 0)
  assert.equal(await btn('save').isDisabled(), true)
  assert.equal(await editor.getAttribute('class'), 'right')
  assert.equal(await btn('openPicture').count(), 0)
  const rows = await notes()
  assert.equal(rows.length, 1)
  await siteCount(1)
  assert.equal(await preview.count(), 0)
  await comment.fill('New draft')
  assert.equal(await root.getByText('Saved', { exact: true }).count(), 0)
  assert.equal(await preview.count(), 0)
  await siteCount(1)
  await comment.fill('')
  const [meta, ...images] = await call('read_note', { id: rows[0].id, views: ['close', 'screen'] })
  const saved = JSON.parse(meta.text)
  assert.match(saved.details, /#1 .*Сделать крупнее/)
  assert.doesNotMatch(saved.details, /Не сохранять|Первый вариант/)
  assert.equal(await shot.inputValue(), 'pair')
  assert.equal(saved.comment, 'Оставить рядом')
  assert.equal(saved.pageData.subjects.length, 3)
  assert.deepEqual(
    images.map((i) => 'data:' + i.mimeType + ';base64,' + i.data),
    [close, screen],
  )
  for (const [url, x, y] of [
    [close, 230, 165],
    [screen, 254, 189],
  ] as const) {
    const max = await page.evaluate(
      async ({ url, x, y }) => {
        const img = new Image()
        img.src = url
        await img.decode()
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.drawImage(img, -x, -y)
        return Math.max(...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
      },
      { url, x, y },
    )
    assert.ok(max < 50, 'mask on both views')
  }
  assert.equal(await btn('tool', 'box').getAttribute('aria-pressed'), 'true')
  // The pictures have no frames, so the agent gets the place of each element in both.
  for (const { elements, width, height } of saved.pictures) {
    assert.deepEqual(
      elements.map(({ ref }: { ref: number }) => ref),
      [1, 2, 3],
    )
    for (const place of elements)
      assert.ok(place.width > 20 && place.x + place.width <= width && place.y + place.height <= height)
  }
  const firstPin = saved.pictures[0].pins[0]
  assert.equal(firstPin.hasAudio, true)
  assert.equal(firstPin.audio, undefined)
  const [, pinClip] = await call('read_note', { id: saved.id, pinAudio: firstPin.number })
  assert.equal(pinClip.mimeType, 'audio/webm')
  const signal = await inspectRecording(pinClip.data)
  assert.ok(signal.start && signal.end && signal.duration > 0.85, JSON.stringify(signal))
  assert.equal(firstPin.text, 'Сделать крупнее')
  assert.equal(saved.pictures[1].pins, undefined)
  assert.equal(saved.markup, undefined)
  // The original page can disappear between saving the note and revisiting its image.
  await page.reload()
  await page.evaluate(() => document.querySelector('main')!.remove())
  await start()
  await btn('mode', 'list').click()
  await btn('editNote').click()
  await btn('openPicture', 'close').click()
  await pinList.getByText('Сделать крупнее').click()
  await dialog.locator('[data-action=playAudio][aria-disabled=false]').waitFor()
  await pin.fill('Новая подпись')
  await page.keyboard.press('Enter')
  await mark('result').click()
  assert.ok((await rendered()) === close, 'editing text leaves the pin on top of the same masked image')
}
