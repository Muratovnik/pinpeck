import assert from 'node:assert/strict'
import type { Context, Options } from '#scripts/check-context.ts'

export const maskOptions: Options = { settings: { shots: 'close', language: 'en' } }

export const picture = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${color}"/></svg>`)}`
/** A page that keeps what is pasted into it. The card is 300 by 200, from the point 100, 100. */
export const page = (style: string, content: string) => `<!doctype html><title>Shop</title>
  <style>
    body{margin:0;background:white;font:20px/30px Arial;height:2000px}
    #card{position:absolute;left:100px;top:100px;width:300px;height:200px;background-color:#eef}
    ${style}
  </style>
  ${content}
  <script>
    addEventListener('paste', (event) => {
      const read = (type) => event.clipboardData.getData(type)
      window.pasted = { html: read('text/html'), svg: read('text/plain') }
    })
  </script>`
export const card = (style: string, content: string) =>
  page(style, `<section id="card" aria-label="Card">${content}</section>`)
type Rect = [x: number, y: number, right: number, bottom: number]
export type MaskCase = {
  body: string
  /** What the mask covers, on the page. */
  mask: Rect
  /** Clicked before the screenshot. The others are added to the selection after `change`. */
  select?: [number, number][]
  add?: [number, number]
  view?: 'screen'
  freeze?: boolean
  change?: string
  /** Browser zoom that is set after the mask was drawn. */
  zoom?: number
  /** Chrome first hands over the screen as it was when the button was clicked. */
  late?: boolean
  /** Changes the page this long after the button was clicked. */
  during?: string
  /** How the screenshot with the mask goes away before the copy. */
  lost?: 'interact' | 'reload'
  refused?: string
  kept?: RegExp
  /** Whether the copy has a picture. An effect without layers of its own is one in the layers alone. */
  picture?: boolean | 'layers'
}

/** On a busy computer Chrome can take the picture before it has drawn the page without the editor. */
async function answerLate({ worker, activeTab }: Context) {
  await worker.evaluate(
    async (tab) => {
      const { windowId } = await chrome.tabs.get(tab)
      const take = chrome.tabs.captureVisibleTab.bind(chrome.tabs) as (...args: unknown[]) => Promise<string>
      let earlier = ''
      // Chrome refuses a third picture within a second.
      while (!earlier) {
        earlier = await take(windowId, { format: 'png' }).catch(() => '')
        if (!earlier) await new Promise((resolve) => setTimeout(resolve, 200))
      }
      Reflect.set(chrome.tabs, 'captureVisibleTab', async () => {
        Reflect.set(chrome.tabs, 'captureVisibleTab', take)
        return earlier
      })
      Reflect.set(globalThis, 'usedLate', () => {
        const used = chrome.tabs.captureVisibleTab === (take as unknown)
        if (!used) throw Error('Nobody took the late picture')
      })
    },
    await activeTab(),
  )
}

/** What a mask hides on the screenshot never reaches Figma, whatever the page did since. */
export async function copyMasked(context: Context, cases: Record<string, MaskCase>) {
  const { page, project, start, btn, root, shot, mark, plane, drag, toolbar, worker, activeTab } = context
  const status = root.locator('[role=status]')
  const thumbnail = root.locator('[data-action=openPicture] img').first()
  for (const [name, item] of Object.entries(cases)) {
    const { body, select = [[380, 290]], view = 'close', change, during, add, refused, kept } = item
    const url = `${project}/${name.replaceAll(' ', '-')}`
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body }))
    await page.goto(url)
    await start(item.freeze)
    await shot.selectOption(view)
    for (const [x, y] of select) await page.mouse.click(x, y)
    await btn('openPicture').click()
    await mark('mask').click()

    // The enlarged screenshot is in the middle: the whole page, or the card with a margin.
    const stage = (await plane.boundingBox())!
    const area =
      view === 'screen'
        ? await page.evaluate(() => ({ x: 0, y: 0, w: innerWidth, h: innerHeight }))
        : { x: 92, y: 92, w: 316, h: 216 }
    const zoom = Math.min((stage.width - 44) / area.w, (stage.height - 44) / area.h, 3)
    const [x1, y1, x2, y2] = item.mask.map((side, i) =>
      i % 2
        ? stage.y + stage.height / 2 + (side - area.y - area.h / 2) * zoom
        : stage.x + stage.width / 2 + (side - area.x - area.w / 2) * zoom,
    )
    await drag(x1, y1, x2, y2)
    await mark('done').click()
    await btn('openPicture').waitFor()
    if (change) await page.evaluate(change)
    if (item.zoom) {
      const [width, tab] = [await page.evaluate('innerWidth'), await activeTab()]
      await worker.evaluate(([id, zoom]) => chrome.tabs.setZoom(id, zoom), [tab, item.zoom] as const)
      await page.waitForFunction((before) => innerWidth !== before, width)
    }
    if (add) {
      await page.keyboard.down('Control')
      await page.mouse.click(...add)
      await page.keyboard.up('Control')
    }
    if (item.lost === 'interact') {
      await btn('interact').click()
      await btn('interact').click()
      await status.filter({ hasText: 'The page changed' }).waitFor()
    } else if (item.lost === 'reload') {
      await page.reload()
      await start()
      await root.locator('[data-action=check]:checked').waitFor()
    }
    if (item.late) await answerLate(context)
    await btn('copyFigma').click()
    if (during) await page.evaluate(during)
    await status
      .filter({ hasText: refused ?? 'Copied for Figma without' })
      .waitFor()
      .catch(async (cause) => {
        throw new Error(name + ': ' + (await status.allInnerTexts()).join(), { cause })
      })
    if (item.late) await worker.evaluate(() => Reflect.get(globalThis, 'usedLate')())
    if (name === 'scrolled') {
      // The way out: a new screenshot of what the page shows now, to mask again.
      const old = await thumbnail.getAttribute('src')
      await btn('shot').click()
      await status.filter({ hasText: 'Not copied' }).waitFor({ state: 'detached' })
      await thumbnail.waitFor()
      assert.notEqual(await thumbnail.getAttribute('src'), old)
      await btn('copyFigma').click()
      await status.filter({ hasText: 'Copied for Figma. ' }).waitFor()
    }
    await toolbar()
    await root.waitFor({ state: 'detached' })
    if (item.zoom) await worker.evaluate((id) => chrome.tabs.setZoom(id, 0), await activeTab())
    if (refused) continue
    await page.keyboard.press('ControlOrMeta+V')
    const { html, svg } = await page.evaluate(() => Reflect.get(window, 'pasted'))
    const layers = Buffer.from(html.split('(figh2d)')[1].split('(/figh2d)')[0], 'base64').toString('utf8')
    for (const [format, text] of Object.entries({ layers, svg })) {
      assert.match(format === 'svg' ? text : text + '<svg', kept!, `${name}: ${format}`)
      assert.doesNotMatch(text, /Private/, `${name}: ${format}`)
      assert.equal(
        /data:image|teal|#008080|0, 128, 128/.test(text),
        item.picture === true || item.picture === format,
        `${name}: picture in ${format}`,
      )
    }
  }
}
