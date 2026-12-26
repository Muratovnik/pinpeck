import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'
import { saved } from '#scripts/check-picture.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const blue = [0, 0, 221]
const markup = `
  <style>
    body{margin:0;height:3000px}
    button{position:absolute;left:300px;width:200px;height:60px;border:0;color:transparent}
    @keyframes far{to{transform:translateX(400px)}}
    @keyframes near{to{transform:translateX(3px)}}
  </style>
  <button style="top:120px;background:#d00">Red</button>
  <button id="blue" style="top:300px;background:#00d">Blue</button>
  <button style="top:480px;background:#0a0">Green</button>`

/** A screenshot shows the selected place, or the editor says why there is none. */
export async function check(context: Context) {
  await moving(context)
  await returned(context)
  await scrolledInside(context)
  await marked(context)
  await zoomed(context)
}

/** Nothing is selected while the page scrolls, then the same element comes back. */
async function returned(context: Context) {
  const { page, visit, start, btn, shot, toolbar } = context
  const back = {
    redo: () => btn('redo').click(),
    // Blue is at 300 on the page.
    click: () => page.mouse.click(400, 150),
  }
  for (const [name, select] of Object.entries(back)) {
    await visit('/' + name, markup)
    await start()
    await shot.selectOption('close')
    await page.mouse.click(400, 330)
    await btn('openPicture').waitFor()
    await btn(name === 'redo' ? 'undo' : 'clearSelection').click()
    await btn('openPicture').waitFor({ state: 'detached' })
    await page.evaluate(async () => {
      scrollBy(0, 180)
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    })
    await select()
    await btn('openPicture').waitFor()
    assert.deepEqual(await saved(context, name), blue, name)
    await toolbar()
  }
}

async function moving(context: Context) {
  const { page, visit, start, btn, comment, root, shot, toolbar } = context
  const status = root.locator('[role=status]')
  const animate = (value: string) =>
    page.locator('#blue').evaluate((el, value) => {
      el.style.animation = value + ' linear infinite alternate'
    }, value)
  for (const [name, scrolls] of Object.entries({ layout: 0, scroll: 1, 'scroll-again': 2 })) {
    await visit('/' + name, markup)
    await start()
    // The overlay hides right before the pixels are read: the selection is already measured.
    await page.evaluate((scrolls) => {
      const host = document.querySelector<HTMLElement>('pinpeck-layer')!
      let hidden = false
      const observer = new MutationObserver(() => {
        const wasHidden = hidden
        hidden = host.style.opacity === '0'
        if (!hidden || wasHidden) return
        if (scrolls) scrollBy(0, 60)
        else document.querySelector<HTMLElement>('#blue')!.style.top = '360px'
        if (--scrolls <= 0) observer.disconnect()
      })
      observer.observe(host, { attributes: true })
    }, scrolls)
    await page.mouse.click(400, 330)
    await btn('openPicture').waitFor()
    assert.equal(await page.evaluate(() => scrollY), 60 * scrolls, name)
    assert.deepEqual(await saved(context, name), blue, name)
    await toolbar()
  }

  await visit('/near', markup)
  await start()
  await animate('near .2s')
  await page.mouse.click(400, 330)
  await btn('openPicture').waitFor()
  assert.deepEqual(await saved(context, 'near'), blue)
  await toolbar()

  await visit('/far', markup)
  await start()
  await animate('far 1s')
  const { x } = (await page.locator('#blue').boundingBox())!
  await page.mouse.click(x + 100, 330)
  await status.filter({ hasText: 'The page keeps moving' }).waitFor()
  assert.equal(await btn('openPicture').count(), 0)
  await comment.fill('A note without a screenshot')
  assert.ok(await btn('save').isDisabled())
  await shot.selectOption('off')
  await btn('save').click()
  await eventually(async () => (await context.notes()).length, 5)
  await toolbar()
}

/** The document hears nothing of what happens in a shadow tree. */
async function scrolledInside(context: Context) {
  const { page, visit, start, btn, shot, toolbar } = context
  await visit(
    '/shadow',
    `<div id="host" style="position:absolute;left:300px;top:300px;width:200px;height:60px"></div>
     <script>
       host.attachShadow({ mode: 'open' }).innerHTML =
         '<style>div{height:60px;overflow:auto;scrollbar-width:none}p{margin:0;height:60px}</style>' +
         '<div><p style="background:#d00"></p><p style="background:#00d"></p></div>'
     </script>`,
  )
  await start()
  await shot.selectOption('close')
  await page.mouse.click(400, 330)
  await btn('openPicture').waitFor()
  await btn('clearSelection').click()
  await btn('openPicture').waitFor({ state: 'detached' })
  await page.evaluate(async () => {
    document.querySelector('#host')!.shadowRoot!.querySelector('div')!.scrollBy(0, 60)
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
  })
  await page.mouse.click(400, 330)
  await btn('openPicture').waitFor()
  assert.deepEqual(await saved(context, 'shadow'), blue)
  await toolbar()
}

async function marked({ page, visit, start, btn, mark, plane, root, shot, drag, toolbar }: Context) {
  await visit('/marked', markup)
  await start()
  await shot.selectOption('close')
  await page.mouse.click(400, 330)
  await btn('openPicture').click()
  await mark('mask').click()
  const { x, y, width, height } = (await plane.boundingBox())!
  const [cx, cy] = [x + width / 2, y + height / 2]
  await drag(cx - 20, cy - 20, cx + 20, cy + 20)
  await mark('done').click()
  await btn('openPicture').waitFor()
  await page.evaluate(async () => {
    scrollBy(0, 150)
    // A person clicks what the page already shows.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
  })
  // Green is at 480 on the page. The old screenshot has another color there.
  await page.mouse.click(400, 360)
  await root.locator('[role=status]').filter({ hasText: 'The page changed' }).waitFor()
  assert.equal(await btn('openPicture').count(), 0)
  await btn('discard').click()
  await toolbar()
}

async function zoomed({ browser, page, visit, start, btn, root, shot }: Context) {
  const status = root.locator('[role=status]').filter({ hasText: 'zoomed in by pinching' })
  const device = await browser.newCDPSession(page)
  const zoom = (pageScaleFactor: number) => device.send('Emulation.setPageScaleFactor', { pageScaleFactor })
  for (const scale of [1.5, 2]) {
    await visit('/zoom-' + scale, markup)
    await zoom(scale)
    await start()
    await page.mouse.click(400, 330)
    await status.waitFor({ state: 'attached' })
    assert.equal(await btn('openPicture').count(), 0)
    // The mode is still the same one, so this is a request to try again.
    await shot.selectOption('close')
    await status.waitFor({ state: 'attached' })
    await zoom(1)
    await btn('openPicture').waitFor()
    assert.equal(await status.count(), 0)
  }
}
