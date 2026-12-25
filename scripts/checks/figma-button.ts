import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const body = `<!doctype html><title>Shop</title>
  <style>
    body{margin:0;background:white;font:20px/30px Arial}
    #card{position:absolute;left:100px;top:100px;width:300px;height:200px;background:#eef}
    #card>*{position:absolute;left:20px;width:200px;margin:0}
  </style>
  <section id="card" aria-label="Order card">
    <p style="top:10px">Order</p><p style="top:85px" id="secret">Ann Private</p><p style="top:160px">Total</p>
  </section>
  <output></output>
  <script>
    addEventListener('paste', (event) => {
      const read = (type) => event.clipboardData.getData(type)
      window.pasted = { html: read('text/html'), svg: read('text/plain') }
    })
  </script>`

const two = `<!doctype html><title>Shop</title>
  <style>
    body{margin:0;height:500px;background:white;font:20px/30px Arial}
    section{position:absolute;left:100px;width:300px;height:120px;background:#eef}
    p{margin:10px 20px}
    #badge{position:fixed;left:520px;top:130px;margin:0}
  </style>
  <section id="first" style="top:100px;z-index:1"><p>Order</p><p id="badge">Ann Private</p></section>
  <section style="left:500px;top:100px"><p style="margin-top:70px">Total</p></section>
  ${body.slice(body.indexOf('<output>'))}`

/** The button copies the selection as layers, without what a mask hides on the screenshot. */
export async function check(context: Context) {
  const { page, project, start, btn, root, shot, mark, plane, drag, count, watchOverlay, preview } = context
  const { comment, notes, stored } = context
  for (const url of [project + '/shop', 'http://plain.test/shop']) {
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body }))
    await page.goto(url)
    await start()
    assert.ok(await btn('copyFigma').isDisabled())
    await page.mouse.click(380, 290)
    assert.equal(await root.locator('[data-action=focus]').innerText(), 'Order card')
    await btn('openPicture').waitFor()
    assert.match((await preview.textContent())!, /HTML: `<section id="card" aria-label="Order card">/)
    const hidden = await watchOverlay()
    await btn('copyFigma').click()
    await root.locator('[role=status]').filter({ hasText: 'Copied for Figma. ' }).waitFor()
    await page.waitForTimeout(400)
    assert.equal(await hidden.evaluate((read) => read(true)), false, 'The copy took another screenshot')

    const picture = root.locator('[data-action=openPicture] img').first()
    await btn('openPicture').click()
    await mark('mask').click()
    const { x, y, width, height } = (await plane.boundingBox())!
    const [cx, cy] = [x + width / 2, y + height / 2]
    // The secret is in the middle of the card, with free space above and below.
    await drag(cx - 135, cy - 14, cx + 80, cy + 14)
    await mark('done').click()
    await btn('openPicture').waitFor()
    await root.locator('[data-masked]').filter({ hasText: 'A mask covers @1' }).waitFor()
    const shown = (await preview.textContent())!
    assert.match(shown, /@1 · Change · section · x=[^]*HTML: `<section id="card">`/)
    assert.doesNotMatch(shown, /Order card/)

    // A look at the page under the mask must not replace the screenshot with the mask on it.
    const masked = await picture.getAttribute('src')
    await btn('copyFigma').click()
    await root.locator('[role=status]').filter({ hasText: 'Copied for Figma without' }).waitFor()
    assert.equal(await picture.getAttribute('src'), masked)
    assert.equal(await root.locator('[data-action=check]:checked').count(), 1)
    assert.equal(await btn('openPicture').count(), 1)
    // The message is about the previous selection.
    await btn('child').click()
    await root.locator('[role=status]').filter({ hasText: 'Copied for Figma' }).waitFor({ state: 'detached' })

    // The mask is beside this element, but the name of the card around it can be under the mask.
    await page.mouse.click(140, 125)
    const source = async () => (await preview.textContent())!.match(/HTML: `([^`]+)`/)?.[1]
    await eventually(source, '<section id="card"><p>Order</p>')
    assert.equal(await root.locator('[data-masked]').count(), 0)
    // The mark of an element has checksums of its neighbours, and those of a masked one are easy to guess.
    if (url.startsWith(project)) {
      await comment.fill('Beside a mask')
      await btn('save').click()
      await eventually(async () => (await notes()).length, 1)
      const [subject] = (await stored((await notes())[0].id)).subjects
      assert.equal(subject.label, 'Order')
      assert.ok(!('mark' in subject))
    }

    await btn('close').click()
    await root.waitFor({ state: 'detached' })
    await page.keyboard.press('ControlOrMeta+V')
    const { html, svg } = await page.evaluate(() => Reflect.get(window, 'pasted'))
    const layers = Buffer.from(html.split('(figh2d)')[1].split('(/figh2d)')[0], 'base64').toString('utf8')
    for (const [name, text] of Object.entries({ layers, svg })) {
      assert.match(text, /Order/, name)
      assert.match(text, /Total/, name)
      assert.doesNotMatch(text, /Private|plain\.test|localhost/, name)
    }
    assert.match(svg, /^<svg/)
  }

  // The first card moves away from the mask over the second one. Its badge stays under that mask.
  await page.route(project + '/two', (route) => route.fulfill({ contentType: 'text/html', body: two }))
  await page.goto(project + '/two')
  await start()
  await shot.selectOption('screen')
  await page.mouse.click(350, 150)
  await eventually(count, 1)
  await page.keyboard.down('Control')
  await page.mouse.click(780, 200)
  await page.keyboard.up('Control')
  await eventually(count, 2)
  await btn('openPicture').click()
  await mark('mask').click()
  const stage = (await plane.boundingBox())!
  const [w, h] = await page.evaluate(() => [innerWidth, innerHeight])
  const zoom = Math.min((stage.width - 44) / w, (stage.height - 44) / h, 3)
  const at = (x: number, y: number): [number, number] => [
    stage.x + stage.width / 2 + (x - w / 2) * zoom,
    stage.y + stage.height / 2 + (y - h / 2) * zoom,
  ]
  await drag(...at(505, 125), ...at(730, 165))
  await mark('done').click()
  await btn('openPicture').waitFor()
  await page.evaluate(`first.style.top = '40px'`)
  await btn('copyFigma').click()
  await root.locator('[role=status]').filter({ hasText: 'Copied for Figma without' }).waitFor()
  await btn('close').click()
  await root.waitFor({ state: 'detached' })
  await page.keyboard.press('ControlOrMeta+V')
  const { html, svg } = await page.evaluate(() => Reflect.get(window, 'pasted'))
  const layers = Buffer.from(html.split('(figh2d)')[1].split('(/figh2d)')[0], 'base64').toString('utf8')
  for (const [name, text] of Object.entries({ layers, svg })) {
    assert.match(text, /Order/, name)
    assert.match(text, /Total/, name)
    assert.doesNotMatch(text, /Private/, name)
  }
}
