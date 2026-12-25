import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { call, evaluate, flatten, inject, layers, open, type Layer } from '#scripts/figma-copy.ts'

/**
 * A selected element is copied without what is around it on the page. Here is what that decides
 * about the element: the page's rules, a picture beside it, the box that a part is counted from.
 */
const body = `<!doctype html><title>Shop</title>
<style>
  body { margin: 40px; font: 16px/24px Arial, 'Liberation Sans'; background: white; color: black }
  main { width: 480px }
  main > * { margin: 0 0 24px }
  p, h2 { margin: 0 }
  #zoom { zoom: 1.5; width: 200px }
  #tall img { float: right; width: 160px; height: 200px; margin-left: 20px }
  .rows :is(p, td) { border: 1px solid gray; border-width: 1px 0 }
  #frame { position: relative; width: 400px; height: 200px; padding: 10px; border: 1px solid gray }
  #inner { margin: 30px; padding: 10px }
  .badge { position: absolute; top: 0; right: 0; width: 50%; height: 20%; background: rgb(255, 200, 150) }
  #menu { width: 200px; height: 1500px }
  .drawer { position: fixed; top: 100px; left: 0; width: 180px; height: 60%; background: rgb(200, 220, 240) }
  #row { display: flex; height: 60px }
  #side { width: 120px; max-height: 60px }
  .fill { height: 100%; overflow: auto; background: rgb(230, 240, 220) }
  h2 { font-size: 20px }
  h2 a { opacity: 0; font-size: 28px }
  #icons { font-family: Arial, 'Shop Icons' }
  #icons a { display: inline-block; width: 160px }
  .after { background: rgb(240, 240, 240) }
</style>
<main>
  <div id="zoom"><p id="zoomed">Чашка из белого фарфора подходит к чайнику</p></div>
  <div id="tall"><img alt=""><p id="along">Чашка из белого фарфора подходит к чайнику из того же набора и к блюдцу с синей каймой.</p></div>
  <div class="rows"><p id="ruled">Чашка</p><table id="cells"><tr><td>Чашка</td><td>Блюдце</td></tr></table></div>
  <ol start="3"><li>Чашка</li><li id="fourth">Блюдце</li></ol>
  <div id="frame"><div id="inner">Чашка <span class="badge">Скидка</span></div></div>
  <div id="row"><div id="side"><div class="fill"><p>Чашки</p><p>Блюдца</p><p>Ложки</p></div></div></div>
  <section id="heads"><h2>Посуда<a href="#">#</a></h2><p class="after">Кувшин</p></section>
  <section id="icons"><a href="#">Чашка из белого фарфора и блюдце</a><p class="after">Чайник</p></section>
  <nav id="menu"><div class="drawer"><p>Ложки</p></div></nav>
</main>`

const said = (layer: Layer) => flatten(layer).flatMap(({ text }) => text?.trim() || [])

export async function check({ browser }: Context) {
  const page = await browser.newPage()
  await page.route('https://shop.test/', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body }),
  )
  const { session } = await open(page, 'https://shop.test/')
  const world = await inject(session)
  const copy = async (selected: string) => {
    const result = await evaluate(session, world, call, selected, '')
    assert.equal(result.key, undefined, `${selected}: ${result.key} ${result.cause}`)
    return layers(result)
  }
  const near = (actual: number, expected: number, name: string) =>
    assert.ok(Math.abs(actual - expected) <= 2, `${name}: ${actual} instead of ${expected}`)

  // The styles tell sizes without the zoom of the page.
  const [zoomed] = await copy('#zoomed')
  near(zoomed.rect.width, 200, 'width without zoom')
  const place = (await page.locator('#zoomed').boundingBox())!
  near(zoomed.rect.x, place.x, 'place of what is zoomed')
  near(zoomed.rect.height, place.height / 1.5, 'height without zoom')

  // The number that the page shows, also without the items before.
  const [item] = await copy('#fourth')
  assert.equal(item.attributes!.value, '4')

  // Figma lays the lines out again and has to know that they are shorter.
  const [along] = await copy('#along')
  near(parseFloat(along.styles!.paddingRight), 180, 'room for the picture beside the text')

  // The rule of the page is not there any more, and a border without a width is 3 pixels wide.
  for (const id of ['ruled', 'cells']) {
    const { styles } = (await copy('#' + id)).find(({ tag }) => tag === 'P' || tag === 'TD')!
    assert.deepEqual([styles!.borderTopWidth, styles!.borderRightWidth], ['1px', '0px'], id)
  }

  // A part keeps the size and the place that it has on the page, whatever they are counted from.
  const parts = [
    ['#inner', '.badge', 'Скидка'],
    ['#menu', '.drawer', 'Ложки'],
    ['#side', '.fill', 'Чашки'],
    ['#heads', '.after', 'Кувшин'],
    ['#icons', '.after', 'Чайник'],
  ]
  for (const [selected, part, word] of parts) {
    const [root, ...rest] = await copy(selected)
    const [from, box] = await page
      .locator(`${selected}, ${selected} ${part}`)
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
    const layer = rest.find((one) => one.styles?.backgroundColor && said(one)[0] === word)
    assert.ok(layer, `${selected}: no box says «${word}»`)
    near(layer.rect.x - root.rect.x, box.x - from.x, `${selected}: from the left`)
    near(layer.rect.y - root.rect.y, box.y - from.y, `${selected}: from the top`)
    near(layer.rect.width, box.width, `${selected}: width`)
    near(layer.rect.height, box.height, `${selected}: height`)
  }
}
