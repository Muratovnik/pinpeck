import assert from 'node:assert/strict'
import { wav, type Context } from '#scripts/check-context.ts'

export async function check({
  page,
  start,
  call,
  createNote,
  root,
  btn,
  shot,
  studio,
  mark,
  rendered,
  plane,
  drag,
}: Context) {
  const pin = studio.locator('dialog textarea')
  const pinList = studio.locator('.comment-list')
  const dialog = studio.locator('dialog')
  const pinAction = (action: string) => dialog.locator('[data-action=' + action + ']')
  const { innerWidth: w, innerHeight: h } = await page.evaluate(() => ({ innerWidth, innerHeight }))
  const detail = { x: 40, y: 40, w: 640, h: 380 }
  const viewport = { x: 0, y: 0, w, h }
  /** Stripes with a redacted area where the pin is. */
  const paint = (width: number, height: number) =>
    page.evaluate(
      ([width, height]) => {
        const canvas = document.createElement('canvas')
        Object.assign(canvas, { width, height })
        const ctx = canvas.getContext('2d')!
        for (let x = 0; x < width; x += 8) {
          ctx.fillStyle = x % 16 ? '#aac7ee' : '#f4d7a1'
          ctx.fillRect(x, 0, 8, height)
        }
        ctx.fillStyle = '#12151c'
        ctx.fillRect(360, 150, 90, 90)
        return canvas.toDataURL()
      },
      [width, height],
    )
  const closeUrl = await paint(detail.w, detail.h)
  const screenUrl = await paint(w, h)
  const clip = { mimeType: 'audio/wav' as const, data: wav.toString('base64') }
  const saved = await createNote({
    bounds: detail,
    viewport,
    details: 'Comment #1 · Сделать крупнее',
    pictures: [
      { view: 'close', width: detail.w, height: detail.h, url: closeUrl },
      { view: 'screen', width: w, height: h, url: screenUrl },
    ],
    markup: {
      baseDetails: '',
      frames: [
        { view: 'close', area: detail, background: closeUrl },
        { view: 'screen', area: viewport },
      ],
      pins: [{ number: 1, x: 437, y: 253, scope: 'close', text: 'Сделать крупнее', audio: clip }],
    },
  })
  const [meta, , originalScreen] = await call('read_note', { id: saved.id, views: ['close', 'screen'] })
  const firstPin = JSON.parse(meta.text).pictures[0].pins[0]
  const imageUrl = (data: string) => 'data:image/png;base64,' + data
  // Neither the page elements nor the original capture are needed to edit pins.
  await page.evaluate(() => document.querySelector('main')!.remove())
  await start()
  async function reopenDetail() {
    await btn('mode', 'list').click()
    await btn('editNote').click()
    await btn('openPicture', 'close').waitFor()
    assert.equal(await btn('tool').count(), 0)
    await btn('openPicture', 'close').click()
    assert.equal(await shot.inputValue(), 'saved')
  }
  async function saveDetail() {
    await mark('done').click()
    await btn('save').click()
    await root.locator('#comment:placeholder-shown').waitFor()
    const [m, a, b] = await call('read_note', { id: saved.id, views: ['close', 'screen'] })
    const updated = JSON.parse(m.text)
    assert.deepEqual(updated.pageData.subjects, saved.subjects)
    saved.updated = updated.updated
    return { updated, detail: a.data, viewport: b.data }
  }
  await reopenDetail()
  await pinList.getByText('Сделать крупнее').click()
  await dialog.locator('[data-action=playAudio][aria-disabled=false]').waitFor()
  await pin.fill('Новая подпись')
  await page.keyboard.press('Enter')
  await mark('result').click()
  const pinned = await rendered()
  await mark('edit').click()
  await pinList.getByText('Новая подпись').click()
  await studio.locator('dialog input[type=checkbox]').check()
  await page.keyboard.press('Enter')
  const editPlane = (await plane.boundingBox())!
  const pinX = editPlane.x + editPlane.width * 0.62 + 10
  const pinY = editPlane.y + editPlane.height * 0.56 - 10
  // The second click of a double one falls on the open dialog and leaves the field ready for the text.
  await page.mouse.dblclick(pinX, pinY, { delay: 40 })
  await dialog.locator('textarea').waitFor()
  await page.keyboard.type('!')
  assert.equal(await pin.inputValue(), 'Новая подпись!')
  await page.keyboard.press('Escape')
  await dialog.locator('textarea').waitFor({ state: 'hidden' })
  await drag(pinX, pinY, pinX + 40, pinY + 25)
  const movedPin = await saveDetail()
  assert.doesNotMatch(movedPin.updated.details, /Сделать крупнее/)
  assert.match(movedPin.updated.details, /#1 .*Новая подпись/)
  const relocated = movedPin.updated.pictures[0].pins[0]
  assert.ok(relocated.x > firstPin.x && relocated.y > firstPin.y, 'drag updates the stored pin position')
  assert.equal(movedPin.updated.pictures[1].pins[0].text, 'Новая подпись')
  assert.equal(movedPin.updated.pictures[1].pins[0].hasAudio, true)
  assert.equal((await call('read_note', { id: saved.id, pinAudio: firstPin.number }))[1].data, clip.data)
  assert.ok(imageUrl(movedPin.detail) !== pinned && movedPin.viewport !== originalScreen.data)
  await reopenDetail()
  await pinList.getByText('Новая подпись').click()
  await pinAction('removeAudio').click()
  await pinAction('recordVoice').waitFor()
  await studio.locator('dialog button.danger').click()
  const removed = await saveDetail()
  assert.doesNotMatch(removed.updated.details, /Новая подпись|Сделать крупнее/)
  assert.equal(removed.updated.pictures[0].pins, undefined)
  assert.ok(removed.viewport === originalScreen.data, 'deleting restores the exact unpinned, redacted image')
  assert.ok(imageUrl(removed.detail) !== pinned)
  const restoredPixels = await page.evaluate(
    async ({ before, after, x, y }) => {
      async function read(data: string) {
        const pixels = await createImageBitmap(await (await fetch(data)).blob())
        const ctx = new OffscreenCanvas(pixels.width, pixels.height).getContext('2d')!
        ctx.drawImage(pixels, 0, 0)
        const { width, height } = pixels
        pixels.close()
        return { width, height, data: ctx.getImageData(0, 0, width, height).data }
      }
      const a = await read(before)
      const b = await read(after)
      let pin = 0,
        elsewhere = 0
      for (let i = 0; i < a.data.length; i += 4) {
        if (
          a.data[i] === b.data[i] &&
          a.data[i + 1] === b.data[i + 1] &&
          a.data[i + 2] === b.data[i + 2] &&
          a.data[i + 3] === b.data[i + 3]
        )
          continue
        if (Math.abs(((i / 4) % a.width) - x) < 44 && Math.abs(Math.floor(i / 4 / a.width) - y) < 44) pin++
        else elsewhere++
      }
      return { pin, elsewhere }
    },
    { before: pinned, after: imageUrl(removed.detail), x: firstPin.x, y: firstPin.y },
  )
  assert.ok(restoredPixels.pin > 0)
  assert.equal(restoredPixels.elsewhere, 0, 'only the old pin changed, including the redacted area')
}
