import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'
import { saved } from '#scripts/check-picture.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const red = [221, 0, 0]
const blue = [0, 0, 221]

/** A picture is taken again when the selected place can look different, and only then. */
export async function check(context: Context) {
  await quiet(context)
  await queued(context)
  await late(context)
  await animated(context)
  await wider(context)
  await slotted(context)
}

const frames = (page: Context['page']) =>
  page.evaluate(async () => {
    // The page hears of the start of an animation in the frame after it.
    await Promise.all(document.getAnimations().map((animation) => animation.ready))
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
  })

/** When the editor left the screen for a picture, from now on. */
async function hides(page: Context['page']) {
  await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('pinpeck-layer')!
    const times: number[] = []
    let shown = host.style.opacity
    new MutationObserver(() => {
      if (host.style.opacity === shown) return
      shown = host.style.opacity
      if (shown === '0') times.push(performance.now())
    }).observe(host, { attributes: true })
    Reflect.set(globalThis, 'hides', times)
  })
  return () => page.evaluate(() => Reflect.get(globalThis, 'hides') as number[])
}

// The comment opens under a button and covers none of the others.
const row = `
  <style>
    @keyframes blink{to{opacity:0}}
    @keyframes again{to{opacity:0}}
    button{position:absolute;top:120px;width:200px;height:60px;border:0;color:transparent}
    i{position:absolute;width:10px;height:10px;background:#000;animation:blink .3s 9999}
  </style>
  <button style="left:40px;background:#d00">Red</button>
  <button style="left:340px;background:#00d">Blue</button>
  <button style="left:640px;background:#0a0">Green</button>`
const center = { red: 140, blue: 440, green: 740 }

/** One picture serves the next selections while nothing in their screenshot can change. */
async function quiet(context: Context) {
  const { page, visit, start, btn, shot, toolbar } = context
  await visit(
    '/quiet',
    row +
      `<iframe style="display:none"></iframe><div id="empty"></div><i id="dot" style="left:900px;top:700px"></i>
       <script>empty.attachShadow({ mode: 'open' })</script>`,
  )
  await start()
  await shot.selectOption('close')
  await frames(page)
  const times = await hides(page)
  async function pick(name: keyof typeof center) {
    await page.mouse.click(center[name], 150)
    // The panel shows the previous picture until the next frame.
    await frames(page)
    await btn('openPicture').waitFor()
  }
  await pick('red')
  await pick('green')
  await pick('blue')
  assert.equal((await times()).length, 1)
  // The dot was in the picture of the whole page and is not there any more.
  await page.evaluate(() => document.getAnimations()[0].finish())
  await shot.selectOption('screen')
  await btn('openPicture', 'screen').waitFor()
  assert.equal((await times()).length, 2)
  await shot.selectOption('close')
  assert.deepEqual(await saved(context, 'quiet'), blue)
  // The dot now blinks next to the blue button only.
  await page.evaluate(() => {
    const dot = document.querySelector<HTMLElement>('#dot')!
    dot.style.cssText = 'left:328px;top:110px;animation-name:again'
  })
  await frames(page)
  await pick('red')
  await pick('green')
  assert.equal((await times()).length, 3)
  await pick('blue')
  assert.equal((await times()).length, 4)
  await toolbar()
}

/** Chrome takes two pictures a second. The editor stays on the screen until its turn. */
async function queued(context: Context) {
  const { page, visit, start, btn, shot, toolbar } = context
  await visit('/queued', row)
  await start()
  await shot.selectOption('close')
  // The turn of the page before this one has to pass as well.
  await page.waitForTimeout(600)
  const times = await hides(page)
  await page.mouse.click(center.red, 150)
  await eventually(async () => (await times()).length, 1)
  await page.waitForFunction(() => !document.querySelector<HTMLElement>('pinpeck-layer')!.style.opacity)
  await page.evaluate(() => {
    document.querySelectorAll('button')[1].style.background = '#0a0'
  })
  await page.mouse.click(center.blue, 150)
  await eventually(async () => (await times()).length, 2)
  await btn('openPicture').waitFor()
  const [first, second] = await times()
  assert.ok(second - first > 500, `the editor was hidden again after ${second - first} ms`)
  assert.deepEqual(await saved(context, 'queued'), [0, 170, 0])
  await toolbar()
}

/** Chrome can copy the screen after the editor is back on it. Such a picture is taken again. */
async function late(context: Context) {
  const { page, worker, visit, start, btn, root, shot, toolbar } = context
  await visit('/late', row)
  await start()
  await shot.selectOption('screen')
  await page.waitForTimeout(600)
  // The first picture is slow.
  const slow = (delay: number) =>
    worker.evaluate((delay) => {
      const take = chrome.tabs.captureVisibleTab.bind(chrome.tabs) as (...args: unknown[]) => Promise<string>
      let calls = 0
      Reflect.set(globalThis, 'stage', '')
      Reflect.set(chrome.tabs, 'captureVisibleTab', async (...args: unknown[]) => {
        Reflect.set(globalThis, 'stage', 'asked')
        if (!calls++) await new Promise((resolve) => setTimeout(resolve, delay))
        return take(...args).finally(() => Reflect.set(globalThis, 'stage', 'taken'))
      })
      Object.assign(globalThis, {
        restore: () => (Reflect.set(chrome.tabs, 'captureVisibleTab', take), calls),
      })
    }, delay)
  const restore = () => worker.evaluate(() => (Reflect.get(globalThis, 'restore') as () => number)())
  await slow(150)
  await page.mouse.click(center.blue, 150)
  await btn('openPicture').waitFor()
  assert.equal(await restore(), 2)
  // The panel covers this corner of the page.
  const thumbnail = page.locator('pinpeck-layer [data-action=openPicture] img').first()
  const corner = await thumbnail.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const pixels = new OffscreenCanvas(img.naturalWidth, img.naturalHeight).getContext('2d')!
    pixels.drawImage(img, 0, 0)
    return Array.from(pixels.getImageData(img.naturalWidth - 20, img.naturalHeight - 20, 1, 1).data)
  })
  assert.deepEqual(corner, [255, 255, 255, 255])
  await shot.selectOption('close')
  // Chrome counts the late picture against the next page.
  await page.waitForTimeout(600)
  await toolbar()

  // The icon closes the editor in the middle of a picture instead of asking for another one.
  await visit('/leaving', row)
  await start()
  const stage = () => worker.evaluate(() => Reflect.get(globalThis, 'stage') as string)
  await slow(700)
  await page.mouse.click(center.blue, 150)
  await eventually(stage, 'asked')
  await toolbar()
  await root.waitFor({ state: 'detached', timeout: 500 })
  await eventually(stage, 'taken')
  await restore()
  await page.waitForTimeout(600)
}

// Each covers or moves the blue button in the first half of its time and not in the second.
const animations = {
  layout: `<style>@keyframes a{0%,50%{height:0}50.01%,100%{height:90px}}</style>
    <div style="height:0;animation:a 60s"></div><p></p>
    <button style="position:static;margin-left:340px;background:#00d">Blue</button>`,
  portal: `<style>@keyframes a{0%,50%{transform:none}50.01%,100%{transform:translateX(500px)}}</style>
    <div><div class="cover" style="position:fixed;animation:a 60s"></div></div>`,
  shadow: `<div id="host" style="position:absolute"></div><script>
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<style>@keyframes a{0%,50%{transform:none}50.01%,100%{transform:translateX(500px)}}' +
      'div{position:fixed;left:340px;top:120px;width:200px;height:60px;background:#f0f;pointer-events:none;' +
      'animation:a 60s}</style><div></div>'
    </script>`,
  wrapper: `<style>@keyframes a{0%,50%{opacity:1}50.01%,100%{opacity:0}}</style>
    <div style="animation:a 60s"><div class="cover" style="position:absolute"></div></div>`,
}
async function animated(context: Context) {
  const { page, visit, start, btn, toolbar } = context
  for (const [name, markup] of Object.entries(animations)) {
    const cover =
      '<style>.cover{left:340px;top:120px;width:200px;height:60px;background:#f0f;pointer-events:none}</style>'
    await visit(
      '/' + name,
      (name === 'layout' ? row.replace(/<button style="left:340px.*/, '') : row) + cover + markup,
    )
    await start()
    await page.mouse.click(center.red, 150)
    await btn('openPicture').waitFor()
    await page.evaluate(async () => {
      const inner = document.querySelector('#host')?.shadowRoot ?? document
      inner.getAnimations()[0].currentTime = 40000
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    })
    const { x, y } = (await page.getByRole('button', { name: 'Blue' }).boundingBox())!
    await page.mouse.click(x + 100, y + 30)
    await frames(page)
    await btn('openPicture').waitFor()
    assert.deepEqual(await saved(context, name), blue, name)
    await toolbar()
  }
}

/** The first picture shows the moment of the selection. Another view of it does not replace it. */
async function wider(context: Context) {
  const { page, visit, start, btn, shot, toolbar } = context
  await visit(
    '/wider',
    `<canvas style="position:absolute;left:300px;top:100px" width="200" height="60"></canvas><script>
       function fill(color) {
         const context = document.querySelector('canvas').getContext('2d')
         context.fillStyle = color
         context.fillRect(0, 0, 200, 60)
       }
       fill('#d00')
     </script>`,
  )
  await start()
  await page.mouse.click(400, 130)
  await btn('openPicture').waitFor()
  await page.evaluate(() => (Reflect.get(globalThis, 'fill') as (color: string) => void)('#00d'))
  await shot.selectOption('pair')
  await btn('openPicture', 'screen').waitFor()
  assert.deepEqual(await saved(context, 'wider'), red)
  await toolbar()
}

/** The content belongs to the page and scrolls inside a shadow tree. */
async function slotted(context: Context) {
  const { page, visit, start, btn, count, shot, toolbar } = context
  await visit(
    '/slotted',
    `<div id="host" style="position:absolute;left:0;top:0;width:800px;height:500px">
       <div style="height:3000px;position:relative">
         <button style="position:absolute;left:300px;top:100px;width:200px;height:60px;border:0;color:transparent;background:#00d">Blue</button>
       </div>
     </div>
     <script>
       host.attachShadow({ mode: 'open' }).innerHTML = '<div style="height:500px;overflow:auto"><slot></slot></div>'
     </script>`,
  )
  await start()
  await shot.selectOption('close')
  await page.mouse.click(400, 130)
  await btn('openPicture').waitFor()
  const scroll = (top: number) =>
    page.evaluate(
      (top) => document.querySelector('#host')!.shadowRoot!.querySelector('div')!.scrollTo(0, top),
      top,
    )
  await scroll(600)
  // The page is checked 200 ms after a change.
  await page.waitForTimeout(400)
  assert.equal(await count(), 1)
  await scroll(0)
  await page.waitForTimeout(400)
  assert.equal(await btn('openPicture').count(), 1)
  assert.deepEqual(await saved(context, 'slotted'), blue)
  await toolbar()
}
