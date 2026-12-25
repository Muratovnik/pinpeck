import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { pickingPage } from '#scripts/check-picking.ts'

const place = (x: number, y: number, w: number, h: number) =>
  `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;`
const html = `
  <div id=panel style="${place(10, 10, 200, 80)}background:#eee">
    <button id=disabled disabled style="pointer-events:none;width:120px;height:30px"><span>Save</span></button>
  </div>
  <div style="${place(250, 10, 100, 40)}"><div style="height:40px;overflow:hidden">
    <div id=menu style="position:fixed;left:250px;top:100px;width:100px;height:40px;background:#fcc">Menu</div>
    <div id=dropdown style="${place(0, 150, 100, 40)}background:#fcc">Dropdown</div>
    <div id=tip popover=manual style="inset:auto;margin:0;left:250px;top:220px;width:100px;height:40px">Tip</div>
    <div id=clipped style="margin-top:60px;height:40px">Clipped</div>
  </div></div>
  <div style="${place(400, 10, 100, 40)}overflow:hidden;transform:translateX(0)">
    <div id=trapped style="position:fixed;left:0;top:90px;width:100px;height:40px;background:#fcc">Trapped</div>
  </div>
  <div id=card style="${place(10, 300, 200, 80)}background:#eee">Card</div>
  <div id=shade style="${place(10, 300, 200, 80)}pointer-events:none;background:linear-gradient(#0000,#0008)"></div>
  <div id=confetti style="position:fixed;inset:0;pointer-events:none"><canvas width=1000 height=700></canvas></div>
  <div id=below style="${place(250, 300, 200, 80)}background:#eee">Below</div>
  <div id=catcher style="${place(250, 300, 200, 80)}"></div>
  <div id=covered style="${place(500, 300, 200, 80)}background:#eee">Covered</div>
  <div id=hint style="${place(500, 300, 200, 80)}pointer-events:none;background:#fff">Hint</div>
  <div id=label style="${place(500, 400, 200, 80)}pointer-events:none;z-index:-1;background:#fff">Under</div>
  <div id=over style="${place(500, 400, 200, 80)}background:#eee">Over</div>
  <div id=raised style="${place(750, 300, 200, 80)}z-index:1;background:#fff">Raised</div>
  <div id=later style="${place(750, 300, 200, 80)}background:#eee">Later</div>
  <div id=empty style="${place(750, 400, 200, 80)}"></div>
  <div id=behind style="${place(10, 500, 480, 80)}background:#eee">Behind</div>
  <section inert aria-hidden=true style="${place(10, 500, 200, 80)}">
    <button id=closed style="width:120px;height:30px">Save</button><p id=note style="margin:10px 0">Saved</p>
  </section>
  <div inert style="${place(250, 500, 200, 80)}opacity:0;background:#fff">Hidden drawer</div>`

const points: [name: string, x: number, y: number, expected: string[]][] = [
  ['a disabled button that ignores the pointer', 70, 25, ['disabled']],
  ['a fixed menu inside a clipped block', 300, 120, ['menu']],
  ['an absolute dropdown placed outside its clipped parent', 300, 180, ['dropdown']],
  ['an element its parent clips', 300, 90, []],
  ['a popover inside a clipped block', 300, 240, ['tip']],
  ['a fixed element clipped by its transformed container', 450, 120, []],
  ['a card under a decorative gradient and a canvas over the page', 110, 340, ['card']],
  ['a card under an empty layer that takes clicks', 350, 340, ['below']],
  ['a tooltip that ignores the pointer', 600, 340, ['hint']],
  ['a passive element painted under its neighbour', 600, 440, ['over']],
  ['an earlier element raised above a later one', 850, 340, ['raised']],
  ['an empty block with nothing under it', 850, 440, ['empty']],
  ['a button in an inert section', 30, 510, ['closed']],
  ['a text in an inert section', 20, 548, ['note']],
  ['what is seen between the parts of an inert section', 180, 515, ['behind']],
  ['what is seen through a transparent inert layer', 350, 540, ['behind']],
]

// The list of elements that ignore the pointer is kept between gestures and follows the page.
const changing = `
  <div id=card style="${place(10, 10, 200, 80)}background:#eee">Card</div>
  <div id=hint style="${place(10, 10, 200, 80)}display:none;pointer-events:none;background:#fff">Hint</div>
  <button id=far disabled style="${place(10, 3000, 200, 80)}pointer-events:none">Buy</button>
  <div style="height:6000px"></div>`
const changes: [name: string, change: () => void, expected: string][] = [
  ['a hidden tooltip', () => {}, 'card'],
  [
    'a tooltip that the page has just shown',
    () => {
      const hint = document.querySelector<HTMLElement>('#hint')!
      hint.style.display = 'block'
      picker.invalidate([hint])
    },
    'hint',
  ],
  [
    'a tooltip that has just left the page',
    () => {
      document.querySelector('#hint')!.remove()
      picker.invalidate([])
    },
    'card',
  ],
  [
    'a tooltip that the page has just added',
    () => {
      const added = document.querySelector('#card')!.cloneNode(true) as HTMLElement
      added.id = 'added'
      added.style.pointerEvents = 'none'
      document.body.append(added)
      picker.invalidate([added])
    },
    'added',
  ],
  [
    'a disabled button far down the page',
    () => {
      scrollTo(0, 2990)
      picker.invalidate('moved')
    },
    'far',
  ],
]

export async function check({ browser }: Context) {
  const { page, open, chosen, drag } = await pickingPage(browser.browser()!)
  for (const frozen of [false, true]) {
    const mode = frozen ? ' on a frozen page' : ''
    await open(html, { frozen })
    for (const [name, x, y, expected] of points) {
      await page.evaluate(() => picker.reset())
      await page.mouse.click(x, y)
      assert.deepEqual(await chosen(), expected, name + mode)
      assert.ok(await page.evaluate(() => picker.valid()), name + mode)
    }
    await page.evaluate(() => {
      picker.reset()
      picker.tool('box')
    })
    await drag(245, 95, 355, 145)
    assert.deepEqual(await chosen(), ['menu'], 'an area around the fixed menu' + mode)
  }

  await open(changing)
  for (const [name, change, expected] of changes) {
    await page.evaluate(() => picker.reset())
    await page.evaluate(change)
    await page.mouse.click(110, 50)
    assert.deepEqual(await chosen(), [expected], name)
  }
}
