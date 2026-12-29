import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { call, evaluate, inject, open } from '#scripts/figma-copy.ts'

const body = `<!doctype html><html lang="ru"><meta charset=utf-8><style>
body{margin:0;font:18px/24px Arial; color:black}
main{width:380px;padding:8px}
header{height:30px}
nav{position:relative}
aside{position:absolute;background:lime;width:100px;height:46px;top:24px;z-index:5}
main>section{display:flex;gap:12px;height:105px}
li p {margin:0}
</style>
<main><header><nav>Shop<aside>Menu</aside></nav></header>
<p>Black text behind the menu.</p>
<section><div style="writing-mode:vertical-rl">Blue cups and bowls</div><div id="secret" style="writing-mode:vertical-lr;transform:rotate(180deg)">China</div><div style="writing-mode:vertical-rl;text-orientation:upright">XYZ</div></section>
<div>More <bdi dir="rtl">النشرة 23 (A)</bdi> and Tea</div>
<ul dir="rtl"><li>قهوة</li></ul>
<ul style="list-style:square"><li><p>Milk</p></li></ul>
<ul style="list-style:'→ ' inside"><li>Mint</li></ul>
<svg width="320" height="48"><text x="0" y="24">Price <tspan style="font-weight:bold;font-style:italic;letter-spacing:4px">ABC</tspan></text></svg>
<div id="auto" style="width:95px;hyphens:auto">автоматическими переносами</div>
<div style="width:70px">coffee&shy;shop</div>
</main>`

export async function check({ browser }: Context) {
  const page = await browser.newPage()
  await page.route('https://shop.test/', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body }),
  )
  const { session } = await open(page, 'https://shop.test/')
  const world = await inject(session)
  const { svg, key, cause } = await evaluate(session, world, call, 'main', '')
  assert.ok(svg, `${key} ${cause}`)
  const masked = await evaluate(session, world, call, 'main', '#secret')
  assert.equal(masked.masked, true)
  assert.ok(masked.svg?.includes('Menu'))
  assert.doesNotMatch(masked.svg!, /China/)
  const result = await page.evaluate(async (markup) => {
    const main = document.querySelector('main')!
    const view = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement
    document.body.append(view)
    const at = (root: Element, word: string) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode as Text
        const start = node.data.indexOf(word)
        if (start === -1) continue
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + word.length)
        // A word after a soft break can include the preceding line's hyphen as its first box.
        const box = [...range.getClientRects()].at(-1)!
        const from = root.getBoundingClientRect()
        return { x: box.x - from.x, y: box.y - from.y, w: box.width, h: box.height }
      }
      throw Error('Missing ' + word)
    }
    const compare = ['Menu', 'Blue', 'bowls', 'China', 'XYZ', '23', '(A)', 'Milk', 'Mint', 'ABC', 'shop'].map(
      (word) => ({ word, page: at(main, word), svg: at(view, word) }),
    )
    const image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup)
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const ink = (x: number, y: number, w: number, h: number) => {
      const data = context.getImageData(x, y, w, h).data
      return data.some((value, i) => i % 4 === 3 && value > 100 && data[i - 2] < 100)
    }
    const menu = at(main, 'Menu')
    const milk = at(main, 'Milk')
    const coffee = at(main, 'قهوة')
    const price = [...view.querySelectorAll('text,tspan')].find((part) => part.textContent === 'ABC')!
    const { fontStyle, fontWeight, letterSpacing } = getComputedStyle(price)
    const auto = main.querySelector('#auto')!
    const wraps = auto.getBoundingClientRect().height > 48
    const words = [...view.querySelectorAll('text')].map((el) => el.textContent!)
    const edit = [...view.querySelectorAll('text')].find((el) => el.textContent === 'China')
    if (edit) edit.textContent = 'Clay'
    return {
      compare,
      words,
      wraps,
      fontStyle,
      fontWeight,
      letterSpacing,
      edited: edit && at(view, 'Clay').h,
      menu: ink(menu.x, menu.y + 24, 88, 17),
      background: [...context.getImageData(menu.x + 4, menu.y + 30, 1, 1).data],
      square: ink(milk.x - 25, milk.y, 24, milk.h),
      disc: ink(coffee.x + coffee.w + 2, coffee.y, 24, coffee.h),
    }
  }, svg)
  for (const { word, page: expected, svg: actual } of result.compare)
    for (const key of ['x', 'y', 'w', 'h'] as const)
      assert.ok(
        Math.abs(expected[key] - actual[key]) < 3,
        `${word} ${key}: ${actual[key]} instead of ${expected[key]}`,
      )
  assert.ok(result.edited && result.edited > 25)
  assert.equal(result.menu, false, 'no paragraph ink over the menu')
  assert.deepEqual(result.background, [0, 255, 0, 255])
  assert.ok(result.square && result.disc, 'markers outside the first line')
  assert.ok(result.words.some((word) => word.trim() === '→'))
  assert.equal(result.fontStyle, 'italic')
  assert.equal(result.fontWeight, '700')
  assert.equal(result.letterSpacing, '4px')
  assert.ok(result.words.some((word) => /^coffee\u00ad?[-‐]$/.test(word)))
  if (result.wraps) assert.ok(result.words.some((word) => /^авто\p{L}*[-‐]$/u.test(word)))
}
