import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Context } from '#scripts/check-context.ts'
import { call, decode, evaluate, inject, layers, open, texts } from '#scripts/figma-copy.ts'

const body = `<!doctype html><title>Shop</title>
<style>
  body { margin: 40px; font: 16px/24px Arial; background: white; color: black }
  .shop { --ink: rgb(230, 237, 243); --line: rgb(48, 54, 61); width: 640px; font: 32px/1.5 Georgia; color: var(--ink) }
  .shop .card { box-sizing: border-box; width: 400px; height: 200px; padding: 20px; background: rgb(13, 17, 23); border: 2px solid var(--line); border-radius: 12px }
  .shop .card h2 { margin: 0 0 10px; font-size: 40px; line-height: 1.2; font-weight: 400 }
  .shop .card p { margin: 0; font: 16px/24px Arial; font-variant-caps: small-caps }
  .shop .card svg { width: 32px; height: 32px; fill: rgb(88, 166, 255) }
  .shop table { width: 640px; margin-top: 20px; border-collapse: collapse; font: 16px/24px Arial }
  .shop td { padding: 8px 12px }
  .shop tr:nth-child(even) { background: rgb(33, 38, 45) }
  .shop tr { background: rgb(22, 27, 34) }
  article { width: 480px; margin-top: 20px }
  article code { padding: 2px 6px; border: 1px solid; font: 13px/18px monospace }
  article .buy { display: inline-block; padding: 6px 12px; border: 1px solid }
  article blockquote::before { content: '“' }
  .story p::first-letter { float: left; font: 60px/50px Georgia; color: rgb(200, 30, 60) }
  li::before { content: '✓ ' }
  label::after { content: '*' }
  ul { list-style: none; margin: 0; padding: 0 }
  #wrapped div { display: contents }
  #wrapped .new::before { content: 'Новое ' }
</style>
<svg style="display:none"><symbol id="cart" viewBox="0 0 32 32"><path d="M2 2h28v28H2z"/></symbol></svg>
<div class="shop">
  <div class="card" id="card"><h2 id="title">Чашка</h2><p id="text">Белый фарфор</p><svg id="icon"><use href="#cart"/></svg></div>
  <table><tbody>
    <tr><td>Чайник</td><td>2 шт.</td><td>1 200</td></tr>
    <tr id="row"><td>Чашка большая</td><td>12 шт.</td><td>800</td></tr>
    <tr id="next"><td>Блюдце</td><td>6 шт.</td><td>300</td></tr>
  </tbody></table>
</div>
<div class="story" style="width:480px"><p id="story">Чашка из белого фарфора подходит к чайнику из того же набора и к блюдцу с синей каймой.</p></div>
<article id="article">
  <p>Нажмите <span class="buy" id="buy">Купить</span> или введите <code id="code">order --all --with-delivery --to-door</code>, если заказ большой и его нужно привезти домой.</p>
  <label id="name">Имя <input id="field"></label> <label>Город</label>
  <ul><li>Быстро</li><li>Удобно</li></ul>
  <blockquote>Хороший магазин</blockquote>
</article>
<section id="wrapped"><div>Скидка <b id="inner">на чай</b></div><div class="new"><b id="other">Кофе</b></div><b>Какао</b></section>`

/** What the exporter has no layer for, and what the page around the selection decides. */
const parts = `<!doctype html><title>Shop</title>
<style>
  body { margin: 60px; font: 16px/24px Arial; background: white; color: black }
  p { margin: 0 }
  main > * { width: 400px; margin: 0 0 60px }
  .fold { height: 0; overflow: hidden }
  .fold::before { content: 'Скрыто' }
  .fold b { position: absolute; margin: 4px 0 0 40px; color: rgb(200, 30, 60) }
  #far { height: 32px; overflow: hidden; font: 24px/32px Arial }
  #far p { color: transparent; text-indent: -300px; text-shadow: 300px 0 rgb(200, 30, 60) }
  #spoiler { color: transparent; text-shadow: 0 0 8px black }
  #columns, #odd p, #tooltip p { columns: 2; column-gap: 20px }
  #odd h4 { margin: 0 }
  #tooltip { position: relative }
  #tooltip b { position: absolute; left: 8px; top: 80px }
  .pale { opacity: .5 }
  .pale div { opacity: .5; background: rgb(200, 30, 60) }
  #tip { position: relative; background: rgb(18, 52, 86); color: white }
  #tip::after { content: ''; position: absolute; left: 80px; top: 24px; border: 16px solid transparent; border-bottom: 0; border-top-color: rgb(18, 52, 86) }
  #lit { box-shadow: 0 24px 0 rgb(88, 166, 255) }
  #form { box-sizing: border-box; border: 6px solid rgb(200, 30, 60); border-radius: 12px }
  #form legend { padding: 0 20px }
  #right { box-sizing: border-box; border: 6px solid rgb(200, 30, 60); direction: rtl }
  #loose, #label { height: 0 }
  #label { position: relative }
  #label::after { content: 'Закрыто'; position: absolute; left: 0; top: 0 }
  #loose p { position: absolute; width: 120px }
  #loose #late { margin: 40px 0 0 200px }
</style>
<svg style="display:none"><defs>
  <text id="word">Чужое слово</text>
  <g id="tag"><path fill="rgb(88, 166, 255)" d="M0 0h32v32H0z"/><text y="20">Хит</text></g>
</defs></svg>
<main>
  <div id="folded"><p>Заказ</p><div class="fold">Свёрнуто<b>Видно</b><i>Внутри</i></div><p>Итого</p></div>
  <div id="far"><p>Далеко</p></div>
  <p id="spoiler">Развязка</p>
  <div id="sprite"><svg width="32" height="32"><use href="#tag"/></svg></div>
  <div id="file"><svg width="32" height="32" style="color: teal"><use href="/icons.svg#leaf"/></svg></div>
  <div id="photo"><svg width="40" height="40"><image width="40" height="40"/></svg></div>
  <p id="columns">Чашка из белого фарфора подходит <b>к чайнику из того же набора и к блюдцу</b> с синей каймой, а чайник подходит к любой чашке.</p>
  <div id="odd"><p>Раз<br>Два<br>Три</p><h4>После</h4></div>
  <div id="tooltip"><p>Чашка из белого фарфора подходит к чайнику из того же набора <b>Подсказка</b></p></div>
  <div class="pale"><div id="pale">Бледно</div></div>
  <div id="tip">Подсказка</div>
  <div id="lit">С тенью</div>
  <fieldset id="form"><legend>Оплата</legend><label><input type="checkbox"> Картой</label></fieldset>
  <div id="loose"><p id="early">Утро</p><p id="late">Вечер</p><i></i><u style="display:block"></u></div>
  <fieldset id="right"><legend>Доставка</legend>Завтра</fieldset>
  <div id="label"></div><p id="over">Маска</p>
  <span id="inline"><b style="position:absolute">Ночь</b></span>
</main>
<script>
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 40
  const pen = canvas.getContext('2d')
  pen.fillStyle = 'teal'
  pen.fillRect(10, 10, 20, 20)
  document.querySelector('#photo image').setAttribute('href', canvas.toDataURL('image/webp'))
</script>`
const icons = `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="leaf" viewBox="0 0 32 32"><path fill="currentColor" d="M4 4h24v24H4z"/></symbol></svg>`

/** Where the texts of an element are, from its corner. */
function places(el: Element) {
  const corner = el.getBoundingClientRect()
  const range = document.createRange()
  const found: { text: string; x: number; y: number; width: number }[] = []
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (nodes.nextNode()) {
    const text = nodes.currentNode.nodeValue!.trim()
    range.selectNodeContents(nodes.currentNode)
    const { x, y, width } = range.getBoundingClientRect()
    if (text) found.push({ text, x: x - corner.x, y: y - corner.y, width })
  }
  return found
}

type Area = { x: number; y: number; width: number; height: number }

/**
 * The share of pixels that differ between the page and the drawing over the same background, in
 * the element or in an area counted from its corner.
 */
async function difference(page: Page, blank: Page, selector: string, svg: string, area?: Area) {
  const target = page.locator(selector)
  const backdrop = await target.evaluate((el) => {
    let node = el.parentElement
    while (node && getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement
    return getComputedStyle(node!).backgroundColor
  })
  const box = (await target.boundingBox())!
  const { x, y, width, height } = area ?? { ...box, x: 0, y: 0 }
  const clip = { x: box.x + x, y: box.y + y, width: Math.floor(width), height: Math.floor(height) }
  // The drawing starts before the corner when something shows outside of the element.
  const [left, top] = svg
    .match(/viewBox="(\S+) (\S+)/)!
    .slice(1)
    .map(Number)
  const shot = (await page.screenshot({ clip })).toString('base64')
  return blank.evaluate(
    async ([shot, svg, backdrop, x, y]) => {
      const load = async (url: string) => {
        const image = new Image()
        image.src = url
        await image.decode()
        return image
      }
      const live = await load('data:image/png;base64,' + shot)
      const drawing = await load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
      const draw = (image: CanvasImageSource, width: number, height: number, place: number[]) => {
        const canvas = new OffscreenCanvas(width, height)
        const pixels = canvas.getContext('2d')!
        pixels.imageSmoothingQuality = 'high'
        pixels.fillStyle = backdrop
        pixels.fillRect(0, 0, width, height)
        pixels.drawImage(image, place[0], place[1], place[2], place[3])
        return canvas
      }
      // An eighth of the size: the edges of letters differ, their places do not.
      const [w, h] = [Math.ceil(live.width / 8), Math.ceil(live.height / 8)]
      const read = (image: HTMLImageElement, x: number, y: number) =>
        draw(draw(image, live.width, live.height, [x, y, image.width, image.height]), w, h, [0, 0, w, h])
          .getContext('2d')!
          .getImageData(0, 0, w, h).data
      const [a, b] = [read(live, 0, 0), read(drawing, x, y)]
      let different = 0
      for (let i = 0; i < a.length; i += 4)
        if ([0, 1, 2].some((channel) => Math.abs(a[i + channel] - b[i + channel]) > 32)) different++
      return different / (w * h)
    },
    [shot, svg, backdrop, left - x, top - y] as const,
  )
}

/** What the exporter has no layer for is made of others, and stands where it does on the page. */
async function checkParts(page: Page, blank: Page) {
  await page.setViewportSize({ width: 1280, height: 1600 })
  await page.route('https://shop.test/parts', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: parts }),
  )
  await page.route('https://shop.test/icons.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: icons }),
  )
  const { session } = await open(page, 'https://shop.test/parts')
  const world = await inject(session)
  const found: string[] = []
  const same = (name: string, actual: unknown, expected: unknown) => {
    const [a, b] = [actual, expected].map((value) => JSON.stringify(value))
    if (a !== b) found.push(`${name}: ${a} instead of ${b}`)
  }
  const copy = async (selector: string, area?: Area) => {
    const result = await evaluate(session, world, call, selector, '')
    assert.equal(result.key, undefined, `${selector}: ${result.key} ${result.cause}`)
    const share = await difference(page, blank, selector, result.svg!, area)
    if (share > 0.1) found.push(`${selector}: ${(share * 100).toFixed(1)} % of the picture`)
    const [{ rect: from }] = layers(result)
    const inner = layers(result).map(({ rect: { x, y, width, height }, ...layer }) => ({
      ...layer,
      place: [x - from.x, y - from.y, width, height].map(Math.round),
    }))
    return { result, inner, words: inner.filter(({ text }) => text?.trim()) }
  }

  const live = await page.locator('#folded').evaluate(places)
  same(
    'folded block',
    (await copy('#folded')).words.map(({ text, place: [x, y] }) => [text, x, y]),
    live
      .filter(({ text }) => !/Свёрнуто|Внутри/.test(text))
      .map(({ text, x, y }) => [text, Math.round(x), Math.round(y)]),
  )
  same('text seen by its shadow', (await copy('#far')).words[0].place[0], 0)

  // What the page blurs on purpose does not become readable.
  assert.match((await copy('#spoiler')).result.svg!, /<text[^>]* fill-opacity="0"/)

  const { result: icon } = await copy('#sprite')
  same('text of the icon', icon.svg!.split('Хит').length - 1, 1)
  assert.doesNotMatch(icon.svg! + JSON.stringify(decode(icon.html!, 'figh2d')), /Чужое/)

  // An icon from a file of the site, and a picture of a kind that Figma does not show in a drawing.
  await copy('#file')
  const { result: photo } = await copy('#photo')
  const drawing = JSON.stringify(decode(photo.html!, 'figh2d')).replaceAll('%2F', '/')
  assert.ok(drawing.includes('image/png'), 'a kind of picture that Figma shows')
  assert.ok(!drawing.includes('image/webp'))

  // Two columns of 190 with 20 between them. The words stay in their order.
  const { words } = await copy('#columns')
  const across = words.filter(({ place: [x, , width] }) => x < 209 && x + width > 191)
  same(
    'texts across the columns',
    across.map(({ text }) => text),
    [],
  )
  same(
    'text of the columns',
    words.map(({ text }) => text).join(''),
    await page.locator('#columns').textContent(),
  )

  // What stands after the columns or out of them stays where it is.
  for (const [selector, word] of [
    ['#odd', 'После'],
    ['#tooltip', 'Подсказка'],
  ]) {
    const at = (await page.locator(selector).evaluate(places)).find(({ text }) => text === word)!
    const { inner } = await copy(selector)
    same(word, inner.find(({ text }) => text === word)?.place.slice(0, 2), [at.x, at.y].map(Math.round))
  }

  same('opacity', (await copy('#pale')).inner[0].styles!.opacity, '0.25')
  await copy('#tip', { x: 80, y: 24, width: 32, height: 16 })
  await copy('#lit', { x: 0, y: 24, width: 400, height: 24 })

  // The line of the legend is 24 high, and the border of 6 runs through its middle.
  const { inner } = await copy('#form', { x: 0, y: 0, width: 200, height: 24 })
  const [start, , gap] = inner.find(({ tag }) => tag === 'LEGEND')!.place
  same(
    'top border',
    inner
      .filter(({ styles }) => styles?.borderTopColor === 'rgb(200, 30, 60)')
      .map(({ place: [x, y, width] }) => [x, y, width]),
    [
      [0, 9, start],
      [start + gap, 9, 400 - start - gap],
    ],
  )
  await copy('#right', { x: 0, y: 0, width: 400, height: 24 })
  const [box, around] = await Promise.all(
    ['#form input', '#form'].map((selector) => page.locator(selector).boundingBox()),
  )
  same(
    'checkbox',
    inner.find(({ tag }) => tag === 'INPUT')!.place,
    [box!.x - around!.x, box!.y - around!.y, box!.width, box!.height].map(Math.round),
  )

  // A block has no height of its own when all that is in it is absolute.
  const loose = await page.locator('#loose').evaluate(places)
  for (const [selector, area] of [
    ['#loose', '0 0 400 64'],
    ['#early, #late', '0 0 320 64'],
  ]) {
    const result = await evaluate(session, world, call, selector, '')
    assert.equal(result.key, undefined, `${selector}: ${result.key} ${result.cause}`)
    const [{ rect: from }, ...inner] = layers(result)
    same(
      selector,
      inner.flatMap(({ text, rect }) => (text?.trim() ? [[text, rect.x - from.x, rect.y - from.y]] : [])),
      loose.map(({ text, x, y }) => [text, x, y]),
    )
    same(selector + ' drawing', result.svg!.match(/<svg[^>]* viewBox="([^"]*)"/)![1], area)
  }
  same('inline', texts(await evaluate(session, world, call, '#inline', '')), ['Ночь'])
  // The mask lies over what CSS puts out of a block without a size.
  await page.locator('#over').evaluate((el) => (el.style.marginTop = '0'))
  assert.match((await evaluate(session, world, call, '#label', '')).svg!, /Закрыто/)
  const without = await evaluate(session, world, call, '#label', '#over')
  assert.doesNotMatch(
    (without.svg ?? '') + (without.html && JSON.stringify(decode(without.html, 'figh2d'))),
    /Закрыто/,
  )
  for (const selector of ['#loose i', '#loose u'])
    same(selector, (await evaluate(session, world, call, selector, '')).key, 'figmaEmpty')
  assert.deepEqual(found, [])
}

/** The copy looks like the page, and a mask takes nothing but what it covers. */
export async function check({ browser }: Context) {
  const page = await browser.newPage()
  await page.route('https://shop.test/', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body }),
  )
  const { session } = await open(page, 'https://shop.test/')
  const world = await inject(session)
  const copy = async (selected: string, hidden = '') => {
    const result = await evaluate(session, world, call, selected, hidden)
    assert.equal(result.key, undefined, `${selected}: ${result.key} ${result.cause}`)
    return result
  }
  const blank = await browser.newPage()
  const found: string[] = []
  for (const selector of [
    '#card',
    '#title',
    '#text',
    '#icon',
    '#row',
    '#next',
    '#story',
    '.story',
    '#article',
  ]) {
    const result = await copy(selector)
    // The edges of letters alone make up to a half of this.
    const share = await difference(page, blank, selector, result.svg!)
    if (share > 0.1) found.push(`${selector}: ${(share * 100).toFixed(1)} % of the picture`)
    if (/story/.test(selector)) continue
    const [start] = layers(result)
    const copied = layers(result).filter(({ text }) => text?.trim())
    for (const { text, x, y, width } of await page.locator(selector).evaluate(places)) {
      // Its two lines have a layer each, which the check of the layout looks at.
      if (text.startsWith('order')) continue
      const same = copied.some(
        (layer) =>
          layer.text!.trim() === text &&
          Math.abs(layer.rect.x - start.rect.x - x) <= 1 &&
          Math.abs(layer.rect.y - start.rect.y - y) <= 1 &&
          Math.abs(layer.rect.width - width) <= 1,
      )
      if (!same) found.push(`${selector}: «${text}» is not in its place`)
    }
  }
  // What stays keeps its place, down to the marks that CSS puts before and after the text.
  const lines = async (hidden?: string) =>
    layers(await copy('#article', hidden)).flatMap(({ text, rect: { x, y } }) =>
      text?.trim() ? `${text.trim().slice(0, 20)} ${Math.round(x)} ${Math.round(y)}` : [],
    )
  const all = await lines()
  for (const [hidden, word] of [
    ['#buy', /^Купить/],
    // Its two lines have a layer each, and the font decides on which side of the hyphens they break.
    ['#code', /^(order|(--)?to-door)/],
    ['#field', /^$/],
  ] as const) {
    const expected = all.filter((line) => !word.test(line))
    assert.deepEqual(await lines(hidden), expected, 'without ' + hidden)
  }
  // Each piece of text in its turn, without a first letter of another style: once it is under a mask, neither format has it any more.
  const pieces = await page.evaluate(() =>
    [...document.querySelectorAll('.shop *, .story *, #article *')].flatMap((el, i) => {
      const [own] = [...el.childNodes].filter((node) => node.nodeType === 3 && node.nodeValue!.trim())
      if (!own) return []
      el.setAttribute('data-piece', `${i}`)
      return { hidden: `[data-piece="${i}"]`, start: own.nodeValue!.trim().slice(1, 12) }
    }),
  )
  assert.ok(pieces.length > 15)
  const everything = '.shop, .story, #article'
  const count = ({ html, svg }: Awaited<ReturnType<typeof copy>>, start: string) =>
    [JSON.stringify(decode(html!, 'figh2d')), svg!].map((format) => format.split(start).length)
  const before = await copy(everything)
  for (const { hidden, start } of pieces) {
    const [layered, drawn] = count(before, start)
    const after = count(await copy(everything, hidden), start)
    if (after[0] >= layered || after[1] >= drawn) found.push(`«${start}» got past the mask`)
  }
  assert.deepEqual(found, [])

  await checkParts(await browser.newPage(), blank)

  // Wrappers without a box of their own keep what is in them.
  const wrapped = async (selected: string, hidden?: string) => texts(await copy(selected, hidden)).join(' ')
  assert.equal(await wrapped('#wrapped'), 'Скидка на чай Новое Кофе Какао')
  assert.equal(await wrapped('#inner, #other'), 'на чай Кофе')
  assert.equal(await wrapped('#wrapped', '#other'), 'Скидка на чай Какао')
}
