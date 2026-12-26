import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { eventually, type Context } from '#scripts/check-context.ts'
import { pickingPage } from '#scripts/check-picking.ts'

const size = 2000
const html = `<div id=target style="width:200px;height:60px">Queue 1</div>
  <div style="display:flex;flex-wrap:wrap">${'<i style="width:14px;height:12px;margin:1px"></i>'.repeat(size)}</div>`
// Most pages turn the pointer off for icons, and most of a long page is outside the window.
const icon = '<svg width="16" height="16" style="pointer-events:none"><path d="M0 0h16v16z"/></svg>'
const long = Array.from(
  { length: size },
  (_, i) => `<p style="height:30px;margin:0"><button id="b${i}">${icon} Open ${i}</button></p>`,
).join('')

type Counts = Record<'styles' | 'boxes' | 'hits', number>
/** Count browser work separately from the time it takes. */
async function counter(page: Page) {
  await page.evaluate(() => {
    const counts = { styles: 0, boxes: 0, hits: 0 }
    const { getComputedStyle } = globalThis
    const { getBoundingClientRect } = Element.prototype
    const { elementsFromPoint } = Document.prototype
    globalThis.getComputedStyle = (...args) => {
      counts.styles++
      return getComputedStyle(...args)
    }
    Element.prototype.getBoundingClientRect = function () {
      counts.boxes++
      return getBoundingClientRect.call(this)
    }
    Document.prototype.elementsFromPoint = function (x, y) {
      counts.hits++
      return elementsFromPoint.call(this, x, y)
    }
    Reflect.set(globalThis, 'counts', counts)
    // An idle scan can run before Playwright gets back to read the counters.
    const create = picking.createPicker
    picking.createPicker = (...args) => {
      const { styles, hits } = counts
      const result = create(...args)
      Reflect.set(globalThis, 'opening', { styles: counts.styles - styles, hits: counts.hits - hits })
      return result
    }
  })
  const read = () => page.evaluate(() => ({ ...(Reflect.get(globalThis, 'counts') as Counts) }))
  return async (action: () => Promise<unknown>): Promise<Counts> => {
    const before = await read()
    await action()
    const { styles, boxes, hits } = await read()
    return { styles: styles - before.styles, boxes: boxes - before.boxes, hits: hits - before.hits }
  }
}

export async function check({ browser }: Context) {
  const { page, open, click, drag, chosen } = await pickingPage(browser.browser()!)
  const count = await counter(page)
  const opening = async (...args: Parameters<typeof open>) => {
    await open(...args)
    return page.evaluate(() => Reflect.get(globalThis, 'opening') as Pick<Counts, 'styles' | 'hits'>)
  }
  const frames = (n: number) =>
    page.evaluate(async (n) => {
      for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve))
    }, n)

  // The browser reads the page for passive elements when it has nothing else to do.
  const settled = async () => {
    for (let quiet = 0; quiet < 3;) {
      const { styles } = await count(() => page.waitForTimeout(60))
      quiet = styles ? 0 : quiet + 1
    }
  }

  await open(html)
  await click('#target')
  const { styles } = await count(() =>
    page.evaluate(() => {
      for (let i = 2; i < 22; i++) {
        document.querySelector('#target')!.textContent = 'Queue ' + i
        picker.invalidate()
        if (!picker.sync()) throw Error('The selection was lost')
      }
    }),
  )
  assert.deepEqual(await chosen(), ['target'])
  assert.ok(styles < size * 2, `20 changes of one element read ${styles} styles of ${size} elements`)

  await open(html, { tool: 'box' })
  const box = await count(async () => {
    await page.mouse.move(2, 100)
    await page.mouse.down()
    await page.mouse.move(800, 690)
    await frames(2)
    await page.mouse.up()
  })
  const many = (await chosen()).length
  assert.ok(many > size / 2, `only ${many} elements were chosen`)
  assert.ok(box.hits < many * 4, `choosing ${many} elements took ${box.hits} hit tests`)
  const again = await count(() =>
    page.evaluate(() => {
      if (!picker.sync()) throw Error('The selection was lost')
      if (!picker.sync(true)) throw Error('The selection was lost')
    }),
  )
  assert.ok(again.hits < many * 2, `two checks of ${many} elements took ${again.hits} hit tests`)

  // Fewer points of each small element must not hide what covers a part of a large one.
  const large =
    '<div id=large style="position:absolute;left:20px;top:20px;width:400px;height:300px">Large</div>'
  const small = Array.from({ length: 400 }, (_, i) => {
    const [x, y] = [440 + (i % 20) * 18, 20 + Math.floor(i / 20) * 15]
    return `<i style="position:absolute;left:${x}px;top:${y}px;width:12px;height:12px"></i>`
  })
  await open(large + small.join(''), { tool: 'box' })
  await drag(5, 5, 815, 340)
  assert.equal((await chosen()).length, 401)
  const kept = await page.evaluate(() => {
    const before = picker.sync()
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div style="position:absolute;left:20px;top:20px;width:150px;height:120px;background:gold">Message</div>',
    )
    picker.invalidate()
    return [before, picker.sync()]
  })
  assert.deepEqual(kept, [true, false])

  // A message can cover the selection and let the pointer through. The pointer may be away.
  await open('<div id=large style="width:400px;height:300px">Large</div>')
  await settled()
  await click('#large')
  const covered = await page.evaluate(() => {
    const before = picker.sync()
    const message = document.createElement('div')
    message.style.cssText =
      'position:absolute;inset:0 0 auto;height:320px;background:gold;pointer-events:none'
    message.textContent = 'Message'
    document.body.append(message)
    picker.invalidate([message])
    return [before, picker.sync()]
  })
  assert.deepEqual(covered, [true, false])

  // A clock elsewhere on the page is no reason to look at the selection again. A change of it is.
  await open(`<p id=clock style="position:absolute;left:500px;top:0;width:80px">1</p>
    <div id=large style="width:400px;height:300px">Large</div>`)
  await click('#large')
  const looks = (id: string) =>
    page.evaluate((id) => {
      const { counts } = globalThis as unknown as { counts: Counts }
      const el = document.getElementById(id)!
      picker.sync()
      const { hits } = counts
      el.append('2')
      picker.invalidate([el])
      if (!picker.sync(true)) throw Error('The selection was lost')
      return counts.hits - hits
    }, id)
  assert.equal(await looks('clock'), 0)
  assert.ok((await looks('large')) > 0)

  // A disabled button lets the pointer through too. It shows up under a pointer that has stopped.
  await open('<button id=off style="width:200px;height:60px;pointer-events:none">Off</button>' + long)
  const marked = () =>
    page.evaluate(() => {
      const canvas = document.querySelector('pinpeck-layer')!.shadowRoot!.querySelector('canvas')!
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      return data.some(Boolean)
    })
  await page.mouse.move(100, 30)
  await eventually(marked, true)

  const { hits } = await opening(html, { frozen: true })
  assert.ok(hits < size * 2, `freezing ${size} separate elements took ${hits} hit tests`)
  await click('i')
  assert.deepEqual(await chosen(), ['i'])

  const live = await opening(long)
  assert.ok(live.styles < size / 10, `opening read ${live.styles} styles of a page of ${size} icons`)
  await settled()
  const clicks = await count(async () => {
    for (let i = 1; i <= 5; i++) await click('#b' + i)
  })
  assert.deepEqual(await chosen(), ['b5'])
  assert.ok(
    clicks.styles < size && clicks.boxes < size,
    `5 clicks read ${clicks.styles} styles and ${clicks.boxes} boxes on a page of ${size} icons`,
  )
  const scrolls = await count(async () => {
    for (let i = 1; i <= 5; i++) {
      await page.evaluate((y) => {
        scrollTo(0, y)
        picker.invalidate('moved')
        picker.follow()
      }, i * 40)
      await frames(2)
      await page.mouse.move(60, 200 + i)
    }
  })
  assert.ok(
    // Everything can be near after a jump, so each scroll may look at every icon once.
    scrolls.styles < size && scrolls.boxes < size * 6,
    `5 scrolls read ${scrolls.styles} styles and ${scrolls.boxes} boxes on a page of ${size} icons`,
  )

  await page.evaluate(() => scrollTo(0, 0))
  await open(long, { tool: 'box' })
  await settled()
  await page.mouse.move(2, 2)
  await page.mouse.down()
  const first = await count(async () => {
    await page.mouse.move(300, 182)
    await frames(2)
  })
  assert.ok(first.styles < size, `the first frame of a drag read ${first.styles} styles of a long page`)
  const next = await count(async () => {
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(300 + i, 182)
      await frames(1)
    }
  })
  await page.mouse.up()
  assert.equal((await chosen()).length, 6)
  assert.ok(
    next.hits < 20 && next.styles + next.boxes < size,
    `20 more frames over the same elements took ${next.hits} hit tests, ${next.styles} styles and ${next.boxes} boxes`,
  )

  // The outline does not wait for a huge page, and the result still has everything.
  await open(long.repeat(5), { tool: 'box' })
  await settled()
  await page.mouse.move(2, 2)
  await page.mouse.down()
  // Reading a hundred boxes takes a millisecond here, however fast the machine is.
  await page.evaluate(() => {
    const { now } = performance
    const counts = Reflect.get(globalThis, 'counts') as Counts
    performance.now = () => counts.boxes / 100
    Object.assign(globalThis, { realTime: () => (performance.now = now) })
  })
  const start = await count(async () => {
    await page.mouse.move(300, 182)
    await frames(2)
  })
  await page.evaluate(() => (Reflect.get(globalThis, 'realTime') as () => void)())
  await page.mouse.up()
  assert.ok(start.boxes < size * 10, `the first frame of a drag read ${start.boxes} boxes of a huge page`)
  assert.equal((await chosen()).length, 6)
}
