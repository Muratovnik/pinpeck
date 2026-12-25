import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { pickingPage } from '#scripts/check-picking.ts'

const html = `
  <style>a,button,x-card{position:absolute;display:block;width:200px;height:90px;background:#eee}</style>
  <a id=card href="#" style="left:20px;top:20px">
    <span style="display:contents"><b id=title style="display:block;height:30px">Lamp</b></span>
    <i id=price style="display:block;height:30px">19 USD</i>
  </a>
  <button id=save style="left:300px;top:20px"><b id=text>Save</b></button>
  <x-card id=component style="left:600px;top:20px"></x-card>
  <a id=picture href="#" style="left:20px;top:200px"><svg id=chart width=80 height=60><rect width=80 height=60 /></svg></a>`

export async function check({ browser }: Context) {
  const { page, open, click, drag, chosen } = await pickingPage(browser.browser()!)
  await page.evaluate(() =>
    customElements.define(
      'x-card',
      class extends HTMLElement {
        constructor() {
          super()
          this.attachShadow({ mode: 'open' }).innerHTML = '<button id=inner>Inside</button>'
        }
      },
    ),
  )
  const go = async (way: 'parent' | 'child') => {
    await page.evaluate((way) => picker[way](), way)
    return chosen()
  }
  for (const frozen of [false, true]) {
    const mode = frozen ? 'frozen' : 'live'
    await open(html, { frozen })
    for (const part of ['title', 'price']) {
      await page.evaluate(() => picker.reset())
      await click('#' + part)
      assert.deepEqual(await chosen(), ['card'], mode)
      assert.deepEqual(await go('child'), [part], mode)
      assert.ok(await page.evaluate(() => picker.sync()), mode)
      // Moving the frame around a chosen part must not swap it for the whole link.
      assert.ok(await page.evaluate(() => picker.nudge(1, 0)), mode)
      assert.deepEqual(await chosen(), [part], mode)
      assert.deepEqual(await go('parent'), ['card'], mode)
      assert.deepEqual(await go('child'), [part], mode)
    }
    for (const [id, inside] of [
      ['save', 'text'],
      ['picture', 'chart'],
    ]) {
      await page.evaluate(() => picker.reset())
      await click('#' + id)
      assert.deepEqual(await chosen(), [id], mode)
      assert.deepEqual(await go('child'), [inside], mode)
    }
    assert.deepEqual(await go('child'), ['chart'], 'a drawing is one target, ' + mode)
    await page.evaluate(() => picker.reset())
    await click('#component')
    assert.deepEqual(await go('child'), ['component'], 'an open shadow root is one target, ' + mode)

    for (const tool of ['box', 'loop'] as const) {
      await page.evaluate((tool) => {
        picker.reset()
        picker.tool(tool)
      }, tool)
      if (tool === 'box') await drag(10, 10, 510, 120)
      else {
        await page.mouse.move(10, 10)
        await page.mouse.down()
        for (const [x, y] of [
          [510, 10],
          [510, 120],
          [10, 120],
        ])
          await page.mouse.move(x, y, { steps: 5 })
        await page.mouse.up()
      }
      assert.deepEqual(await chosen(), ['card', 'save'], `${tool}, ${mode}`)
      assert.ok(
        (
          await page.evaluate(() => {
            picker.child(document.querySelector('#card')!)
            return picker.state.choices.filter((c) => c.active).map(({ el }) => el.id)
          })
        ).includes('price'),
        'back to the part chosen before',
      )
    }
  }
}
