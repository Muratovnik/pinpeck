import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en', commentInPanel: true } }

export async function check({
  page,
  visit,
  start,
  btn,
  root,
  comment,
  call,
  notes,
  mark,
  plane,
  drag,
}: Context) {
  await visit(
    '/animation',
    `
    <style>
      @keyframes shade { from { background: rgb(0,120,255) } to { background: rgb(210,120,255) } }
      section { margin: 100px 40px; width: 360px; height: 180px; border: 40px solid blue; background: white }
    </style>
    <section></section>`,
  )
  await start()
  await page.mouse.click(220, 210)
  await root.locator('#shot').selectOption('off')
  await root.getByText('To capture an animation, choose a screenshot above.').waitFor()
  await root.locator('#shot').selectOption('close')
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const smaller = { width: size.width - 48, height: size.height - 16 }
  const capture = root.getByRole('button', { name: 'Capture animation' })
  await page.evaluate(() => {
    document.querySelector('section')!.style.animation = 'shade 700ms linear infinite'
  })
  await capture.click()
  await root.getByText('Frame 2 of 7').waitFor()
  await page.setViewportSize(smaller)
  await capture.click()
  await root.getByText('Frame 2 of 7').waitFor()
  await btn('cancelAnimation').click()
  await capture.waitFor()
  await page.evaluate(() => {
    document.querySelector('section')!.style.animation = ''
  })
  await btn('openPicture', 'close').click()
  await mark('mask').click()
  const { x, y, width, height } = (await plane.boundingBox())!
  await drag(x + width * 0.4, y + height * 0.4, x + width * 0.6, y + height * 0.6)
  await mark('done').click()
  await comment.fill('Check the colors')
  await capture.click()
  await root.getByText('No CSS or Web Animations found.', { exact: false }).waitFor()
  await page.evaluate(async () => {
    const section = document.querySelector('section')!
    section.style.animation = 'shade 700ms linear infinite paused'
    const [shade] = section.getAnimations()
    await shade.ready
    shade.currentTime = 240
    const border = section.animate([{ borderColor: 'rgb(255,0,0)' }, { borderColor: 'rgb(255,210,0)' }], {
      duration: 1400,
      iterations: Infinity,
    })
    border.playbackRate = 2
    await border.ready
  })
  const restored = () =>
    page.evaluate(() => {
      const [shade, border] = document.querySelector('section')!.getAnimations()
      return [shade.playState, shade.currentTime, border.playState, border.playbackRate]
    })
  const before = ['paused', 240, 'running', 2]
  assert.deepEqual(await restored(), before)
  await capture.click()
  await root.getByText('Frame 2 of 7').waitFor()
  assert.notDeepEqual(await restored(), before)
  await btn('cancelAnimation').click()
  await capture.waitFor()
  assert.deepEqual(await restored(), before)
  assert.equal(await comment.inputValue(), 'Check the colors')
  const tiles = root.locator('[data-action=openMoment]')
  assert.equal(await tiles.count(), 0)
  await capture.click()
  await btn('cancelAnimation').waitFor()
  await page.keyboard.press('Escape')
  await capture.waitFor()
  assert.deepEqual(await restored(), before)
  assert.equal(await tiles.count(), 0)
  await capture.click()
  await root.getByText('Frame 2 of 7').waitFor()
  await page.setViewportSize(size)
  await root.getByText('restore the previous zoom and page size', { exact: false }).waitFor()
  assert.equal(await capture.count(), 0)
  assert.deepEqual(await restored(), before)
  assert.equal(await tiles.count(), 0)
  await page.setViewportSize(smaller)
  await capture.click()
  await tiles.nth(7).waitFor({ timeout: 20000 })
  assert.equal(await tiles.count(), 8)
  assert.deepEqual(await restored(), before)
  await eventually(() => comment.inputValue(), 'Frame at 0 ms')
  await tiles.nth(7).click()
  await eventually(() => comment.inputValue(), 'Frame at 600 ms')
  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)
  const [{ id }] = await notes()
  const states = [2, 3, 4, 5, 6, 7, 8]
  const [meta, ...images] = await call('read_note', { id, views: ['close'], states })
  const note = JSON.parse(meta.text)
  assert.equal(note.comment, 'Check the colors')
  assert.deepEqual(
    note.included,
    states.map((state) => ({ state, view: 'close' })),
  )
  assert.equal(images.length, states.length)
  for (const [i, image] of images.entries()) {
    assert.equal(note.states[i].comment, 'Frame at ' + i * 100 + ' ms')
    const { center, background, border } = await page.evaluate(
      async (url) => {
        const img = new Image()
        img.src = url
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const context = canvas.getContext('2d')!
        context.drawImage(img, 0, 0)
        const pixel = (x: number) => context.getImageData(img.width * x, img.height / 2, 1, 1).data
        return {
          center: Math.max(...pixel(0.5).slice(0, 3)),
          background: pixel(0.25)[0],
          border: pixel(0.06)[1],
        }
      },
      'data:' + image.mimeType + ';base64,' + image.data,
    )
    assert.ok(center < 50, 'mask in frame ' + i)
    assert.ok(Math.abs(background - i * 30) < 3, 'CSS frame ' + i + ': ' + background)
    assert.ok(Math.abs(border - i * 30) < 3, 'Web Animation frame ' + i + ': ' + border)
  }
}
