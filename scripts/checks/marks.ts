import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en', placement: 'float' } }

const body = `
  <style>
    body{margin:0;height:3000px;font:16px/20px Arial;background:white}
    button{position:absolute;width:200px;height:60px;border:0;background:#dde}
    #scroller{position:absolute;left:40px;top:560px;width:240px;height:120px;overflow:auto}
    #inner{position:relative;width:600px;height:500px}
    #far{left:300px;top:20px}
    #dead{left:40px;top:180px}
    #low{left:40px;top:2400px}
    ul{position:absolute;left:560px;top:200px;width:200px;margin:0;padding:0}
    #cover{position:fixed;left:0;top:0;width:900px;height:130px;background:gold}
  </style>
  <button id="order" style="left:40px;top:60px">Confirm order</button>
  <button id="pay" style="left:300px;top:180px">Pay</button>
  <button id="dead">Cancel</button>
  <button id="low">Bottom</button>
  <div id="scroller"><div id="inner"><button id="far">Aside</button></div></div>
  <ul><li>Tea <b>Buy</b></li><li>Cup <b>Buy</b></li></ul>`

/** With the editor open, elements that have open notes show a mark that opens the note. */
export async function check(context: Context) {
  const { page, project, visit, start, btn, root, comment, shot, preview, createNote, drag } = context
  const box = { x: 0, y: 0, w: 200, h: 60 }
  const about = (selector: string, label: string, text: string, more = {}) =>
    createNote({
      page: project + '/marks',
      comment: text,
      bounds: box,
      subjects: [
        { ref: 1, label, tag: selector.endsWith('b') ? 'b' : 'button', selector, box, purpose: 'change' },
      ],
      ...more,
    })
  const day = (n: number) => {
    const time = new Date(Date.UTC(2026, 0, n)).toISOString()
    return { created: time, updated: time }
  }
  await about('#order', 'Confirm order', 'older', day(1))
  await about('#order', 'Confirm order', 'newer', day(2))
  await about('#pay', 'Pay', 'about paying')
  await about('#dead', 'Cancel', 'about cancelling')
  await about('#low', 'Bottom', 'at the bottom')
  await about('#far', 'Aside', 'in a scroller')
  await about('#pay', 'Pay', 'finished', { resolved: true })
  await about('#late', 'Late', 'late')
  await about('html > body > ul > li:nth-of-type(2) > b', 'Buy', 'twin')
  await about('#pay', 'Pay', 'another page', { page: project + '/other' })
  await createNote({ page: project + '/marks', comment: 'area', bounds: box, subjects: [] })

  await visit('/marks', body)
  await start()
  const marks = root.locator('.marks button:visible')
  const names = () => marks.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')).sort())
  const mark = (text: string) => root.locator(`.marks button[aria-label$="${text}"]`)
  const both = 'Notes here: 2. Open the newest: newer'
  const three = [both, 'Open note: about cancelling', 'Open note: about paying']
  /** The mark of the note is at the upper right corner of the element. */
  const beside = (text: string, selector: string) =>
    eventually(
      async () => {
        const [a, b] = [await mark(text).boundingBox(), await page.locator(selector).boundingBox()]
        return !!a && !!b && Math.abs(a.x - b.x - b.width + 12) <= 1 && Math.abs(a.y - b.y + 8) <= 1
      },
      true,
      text,
    )

  await eventually(names, three)
  assert.equal(await mark('newer').getAttribute('title'), 'newer\n\nolder')
  await beside('newer', '#order')

  // The page changes and scrolls under the marks.
  await page.locator('#pay').evaluate((el) => (el.style.left = '340px'))
  await beside('paying', '#pay')
  await page.evaluate(() => scrollTo(0, 2000))
  await eventually(names, ['Open note: at the bottom'])
  await beside('bottom', '#low')
  await page.evaluate(() => scrollTo(0, 30))
  await eventually(names, three)
  await beside('newer', '#order')
  await page.evaluate(() => scrollTo(0, 0))
  await page.locator('#scroller').evaluate((el) => el.scrollTo(400, 0))
  await beside('scroller', '#far')
  await page.locator('#scroller').evaluate((el) => el.scrollTo(0, 0))
  await eventually(names, three)

  await page.evaluate(() => {
    document.querySelector('#dead')!.remove()
    document.body.insertAdjacentHTML('beforeend', '<button id=late style="left:40px;top:300px">Late</button>')
  })
  await beside('late', '#late')
  const rest = ['Open note: about paying', 'Open note: late']
  await eventually(names, [both, ...rest])
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div id=cover></div>'))
  await eventually(names, rest)
  await page.evaluate(() => document.querySelector('#cover')!.remove())
  await eventually(names, [both, ...rest])

  // An area is drawn across a mark, up to a point on another one.
  await btn('tool', 'box').click()
  const end = (await mark('newer').boundingBox())!
  await drag(20, 160, end.x + 10, end.y + 10)
  await preview.locator('summary').click()
  assert.match(await preview.innerText(), /Confirm order/)
  await btn('discard').click()
  await btn('tool', 'comment').click()
  assert.equal(await comment.inputValue(), '')

  // The person works with the page itself.
  await btn('interact').click()
  await eventually(names, [])
  await btn('interact').click()
  await eventually(names, [both, ...rest])

  // White is all there is beside the corner of a button on the screenshot, where its mark was.
  await page.mouse.click(100, 90)
  // The corner of a selected element can still be dragged.
  await eventually(async () => {
    const { x, width } = (await mark('newer').boundingBox())!
    return x + width < 236
  }, true)
  await shot.selectOption('screen')
  await btn('openPicture', 'screen').click()
  await context.mark('result').click()
  const colors = await page.evaluate(
    async (url) => {
      const image = await createImageBitmap(await (await fetch(url)).blob())
      const canvas = new OffscreenCanvas(image.width, image.height)
      const c = canvas.getContext('2d')!
      c.drawImage(image, 0, 0)
      const k = image.width / innerWidth
      return [...new Set(c.getImageData(542 * k, 174 * k, 5 * k, 4 * k).data)]
    },
    await context.rendered(),
  )
  assert.deepEqual(colors, [255])
  await context.mark('done').click()
  await btn('discard').click()

  // The mark opens the newest note, and the older one keeps its own.
  await mark('newer').click()
  await eventually(() => comment.inputValue(), 'newer')
  await eventually(names, [...rest, 'Open note: older'])
  await btn('dockComment').click()
  await comment.fill('changed')
  const answers = [false, true]
  page.on('dialog', (dialog) => void (answers.shift() ? dialog.accept() : dialog.dismiss()))
  await mark('paying').click()
  await eventually(async () => answers.length, 1)
  assert.equal(await comment.inputValue(), 'changed')
  await mark('paying').click()
  await eventually(() => comment.inputValue(), 'about paying')

  // A resolved note has nothing to show on the page.
  await btn('discard').click()
  await btn('mode', 'list').click()
  const row = root.locator('.note').filter({ hasText: 'about paying' })
  await row.locator('[data-action=resolveNote]').click()
  await eventually(names, [both, 'Open note: late'])

  // The mark goes to the element the note is about now.
  await mark('late').click()
  await eventually(() => comment.inputValue(), 'late')
  await page.mouse.click(440, 210)
  await btn('save').click()
  await beside('late', '#pay')
}
