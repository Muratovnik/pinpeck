import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

const body = `
  <style>
    body{margin:0;height:3000px}
    button{position:absolute;left:300px;width:200px;height:60px;border:0;color:transparent}
    #list{position:absolute;left:40px;top:100px;width:200px;height:300px;overflow:auto;background:#eee}
    #list>*{height:100px}
  </style>
  <button style="top:200px;background:#d00">Red</button>
  <button id="blue" style="top:400px;background:#00d">Blue</button>
  <div id="list">${'<div>Row</div>'.repeat(6)}</div>`

/** The wheel scrolls the page while an element is being picked, and the selection goes along. */
export async function check({
  page,
  visit,
  start,
  btn,
  root,
  count,
  comment,
  shot,
  toolbar,
  notes,
  call,
}: Context) {
  const away = root.locator('[role=status]').filter({ hasText: 'out of view or covered' })
  const layer = root.locator('canvas[aria-label]').first()
  const scrolled = () => page.evaluate(() => [scrollY, document.querySelector('#list')!.scrollTop])
  /** The painted outline, without its handles. */
  const outline = () =>
    layer.evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
      const rows = Array.from({ length: height }, (_, y) => y).filter((y) =>
        Array.from({ length: width }, (_, x) => data[(y * width + x) * 4 + 3]).some((alpha) => alpha > 0),
      )
      return rows.length ? Math.round((rows[0] + rows.at(-1)!) / 2 / devicePixelRatio) : 0
    })
  const middle = () =>
    page
      .locator('#blue')
      .evaluate((el) => Math.round(el.getBoundingClientRect().y + el.getBoundingClientRect().height / 2))

  await visit('/scroll', body)
  await start()
  await page.mouse.click(400, 430)
  assert.equal(await count(), 1)
  await comment.fill('Blue')

  await page.mouse.wheel(0, 120)
  await eventually(scrolled, [120, 0])
  await eventually(async () => Math.abs((await outline()) - (await middle())) <= 3, true, 'outline')
  assert.equal(await away.count(), 0)

  // Out of view it stays selected and can be saved.
  await page.mouse.wheel(0, 900)
  await away.waitFor()
  assert.equal(await count(), 1)
  assert.ok(await btn('save').isEnabled())
  await page.mouse.wheel(0, -900)
  await away.waitFor({ state: 'detached' })
  await eventually(
    async () => Math.abs((await outline()) - (await middle())) <= 3,
    true,
    'outline after return',
  )
  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)

  // A list under the pointer scrolls first, then the page.
  await page.evaluate(() => scrollTo(0, 0))
  await page.mouse.move(100, 200)
  await page.mouse.wheel(0, 250)
  await eventually(scrolled, [0, 250])
  await page.mouse.wheel(0, 250)
  await eventually(scrolled, [0, 300])
  await page.mouse.wheel(0, 50)
  await eventually(scrolled, [50, 300])

  // Neither a gesture in progress nor zooming moves the page.
  await btn('tool', 'box').click()
  await page.mouse.move(600, 200)
  await page.mouse.down()
  await page.mouse.move(700, 300, { steps: 4 })
  await page.mouse.wheel(0, 200)
  await page.mouse.up()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 200)
  await page.keyboard.up('Control')
  await page.waitForTimeout(300)
  assert.deepEqual(await scrolled(), [50, 300])
  assert.equal(await page.evaluate(() => visualViewport!.scale), 1)
  // An empty area follows what is under it.
  await page.mouse.wheel(0, 40)
  await eventually(scrolled, [90, 300])
  await eventually(outline, 210, 'area')
  assert.equal(await root.getByText('The page changed').count(), 0)
  await btn('discard').click()

  // Scrolling right after the choice postpones the screenshot instead of spoiling it.
  await btn('tool', 'comment').click()
  await page.evaluate(() => scrollTo(0, 0))
  await shot.selectOption('close')
  await page.mouse.click(400, 430)
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 10)
  await btn('openPicture').waitFor()
  await comment.fill('Scrolled')
  await btn('save').click()
  await eventually(async () => (await notes()).length, 2)
  const { id } = (await notes()).find((note: { comment: string }) => note.comment === 'Scrolled')
  const image = (await call('read_note', { id, views: ['close'] })).find((part) => part.data)!
  const color = await page.evaluate(
    async (url) => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob())
      const pixels = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
      pixels.drawImage(bitmap, 0, 0)
      return Array.from(pixels.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data)
    },
    'data:' + image.mimeType + ';base64,' + image.data,
  )
  assert.deepEqual(color, [0, 0, 221, 255])
  await toolbar()
}
