import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { call, evaluate, flatten, inject, layers, open, texts, type Layer } from '#scripts/figma-copy.ts'

/**
 * Figma lays the pasted layers out again by their styles. Here is what made it move, cut or cover
 * them: each block is one reason.
 */
const body = `<!doctype html><title>Shop</title>
<style>
  @font-face { font-family: 'Shop Variable'; src: local('Arial'), local('Liberation Sans') }
  @font-face { font-family: 'Shop Variable'; font-weight: 700; src: local('Arial Bold'), local('Liberation Sans Bold') }
  *, ::before, ::after { box-sizing: border-box; border: 0 solid gray }
  body { margin: 40px; font: 16px/24px 'Shop Variable', Arial; background: white; color: black }
  main { width: 480px }
  main > * { margin: 0 0 24px }
  p, ul { margin: 0; padding: 0 }
  u span { color: rgb(200, 30, 60) }
  code { padding: 2px 6px; border-radius: 4px; background: rgb(220, 230, 255); font: 13px/18px monospace }
  #grid { display: grid; grid-template-columns: 100px 1fr; gap: 8px 16px }
  #grid i { opacity: 0; grid-column: 1 / -1 }
  #marked :is(b, span)::after { content: '*' }
  .label { text-box: trim-both cap alphabetic; overflow: clip visible; font-size: 14px }
  #labels { display: grid; gap: 12px; justify-items: start }
  #cut { width: 90px; white-space: nowrap; text-overflow: ellipsis }
  ul { list-style: none }
  ol { margin: 0; color: rgb(200, 30, 60); font-family: 'Shop Missing', 'Shop Variable' }
  #scroller { width: 300px; height: 60px; overflow-y: scroll }
  #scroller p { width: 200px; margin: 0 auto }
  #stuck { height: 60px; overflow: auto }
  #stuck p { position: sticky; top: 0; height: 24px }
  #stuck div { height: 200px }
  #held { transform: translate(0); height: 40px }
  #held b { position: fixed; right: 0; bottom: 4px }
  #scrolled { width: 200px; height: 60px; overflow-y: auto; font: 20px/40px Arial }
  #scrolled div { display: flex; flex-direction: column; font: 16px/20px Arial; text-align: right }
  #around { position: relative; height: 200px; padding: 20px; background: rgb(18, 52, 86) }
  #first { position: absolute; left: 180px; top: 60px; width: 120px; padding: 8px }
  #shop { padding: 8px }
  #shop p { height: 24px }
  #shop .open { position: relative }
  #shop .menu { position: absolute; left: 20px; top: 100%; z-index: 10; height: 60px; background: white }
  #shop .top { position: relative; z-index: 20 }
  #switch { display: flex; width: 200px }
  #switch i { width: 40px; height: 20px; margin: auto; transform: scale(0.8); background: gray }
  #row { display: flex; justify-content: flex-end; margin-top: 70px; border-left: 4px solid }
  #percent div { height: 50%; background: silver }
  #canvas { transform: scale(.6); transform-origin: 0 0 }
  #canvas div { width: 300px; padding: 8px }
  #canvas p { scale: 1.5 }
  #large { scale: 1.25; transform-origin: 0 0; width: 120px }
  #badge { font-family: Arial, 'Shop Icons' }
  #badge::before { content: '+' }
  #badge::after { content: 'шт.' }
  #cleared::before, #cleared::after { content: ' '; display: table }
  #cleared::after { clear: both }
  #sizes { width: 300px; border-collapse: collapse }
  #sizes td { padding: 0 }
</style>
<main>
  <div id="grid"><b>Чашка</b><span>Белая</span><i>Скрытая строка</i><b>Блюдце</b><span>Синее</span></div>
  <p id="marked"><b>Доставка</b> <b>Возврат</b> <span>Обмен</span> <span>Ремонт</span></p>
  <p id="run">Чашка из белого фарфора подходит <b>к чайнику из того же набора и к блюдцу с синей каймой</b>.</p>
  <p id="framed">Введите в строке заказа <code>order --all --with-delivery --to-door --before-noon</code> и отправьте.</p>
  <p id="spaced" style="width: 200px"><b>Чашка, блюдце и чайник</b> и ложка, <u><span>как на фото</span></u></p>
  <div id="labels"><div class="label">Цена</div><div class="label" id="cut">Доставка до двери</div><div>Итого</div></div>
  <ul><li>Быстро</li></ul>
  <ol><li>Удобно</li></ol>
  <div id="scroller"><p>Чашка, блюдце, чайник, сахарница, молочник, ложка и салфетка</p></div>
  <div id="scrolled"><div><span>Заварка</span><span>Сахарница</span><span>Молочник</span><span>Ложка</span><span>Щипцы</span></div></div>
  <div id="closed"><div hidden="until-found">Закрыто <b>совсем</b></div><details><summary>Состав</summary><p>Закрытый состав</p>Закрытая строка</details><p>После</p></div>
  <div id="stuck"><p>Липкая</p><div>Список</div></div>
  <div id="held"><b>Кнопка</b></div>
  <div id="shop"><div><span class="open">Каталог<span class="menu">Чашки</span></span></div><p>Первый</p><p class="top">Второй</p><p>Третий</p></div>
  <div id="switch"><b>Да</b><i></i><b>Нет</b></div>
  <div id="around"><p>Чужое</p><p id="first">Первое</p><div id="row"><i>Рядом</i><p id="second">Второе</p></div></div>
</main>
<div id="percent"><div>Половина</div></div>
<div id="canvas"><div><p><span>Крупнее</span></p></div></div>
<p style="width: 200px">Набор: <span id="part">две тарелки, две чашки и два блюдца</span></p>
<div id="large"><span>Крупнее</span></div>
<div id="badge">10</div>
<div id="cleared"><div style="float: left">Подпись</div></div>
<div id="gap"><p>Выше</p><div style="height: 0; overflow: hidden; margin: 16px 0"></div><p>Ниже</p></div>
<table id="sizes"><tr><td><div style="box-sizing: content-box; width: 100%; padding: 0 18px">Малый</div></td><td>Средний</td></tr></table>
<script>document.querySelector('#scrolled').scrollTop = 24</script>`

type Rect = { x: number; y: number; width: number; height: number }

/** Where each text that shows is on the page. */
const places = (el: Element) => {
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const found: { text: string; rect: Rect }[] = []
  while (nodes.nextNode()) {
    const parent = nodes.currentNode.parentElement!
    const text = nodes.currentNode.nodeValue!.trim()
    if (
      !text ||
      !parent.checkVisibility({ opacityProperty: true }) ||
      parent.closest('code,#cut') ||
      parent.matches('[hidden],details')
    )
      continue
    range.selectNodeContents(nodes.currentNode)
    const { x, y, width, height } = range.getBoundingClientRect()
    if (height) found.push({ text, rect: { x, y, width, height } })
  }
  return found
}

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
  const near = (actual: number, expected: number, name: string) =>
    assert.ok(Math.abs(actual - expected) <= 1, `${name}: ${actual} instead of ${expected}`)
  const box = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    })

  // A percentage of an automatic height starts to count when the copy gets a fixed height.
  const [, fraction] = layers(await copy('#percent'))
  near(fraction.rect.height, (await box('#percent div')).height, 'percentage height')

  const part = await page.locator('#part').evaluate((el) => {
    const rects = [...el.getClientRects()]
    return { lines: rects.length, indent: rects[0].x - el.getBoundingClientRect().x, text: el.textContent }
  })
  assert.ok(part.lines > 1 && part.indent > 0)
  const selected = await copy('#part')
  assert.deepEqual(texts(selected), [part.text])
  const words = layers(selected).find((one) => one.text === part.text)!
  assert.equal(words.lineCount, part.lines)
  near(words.firstLineOffset!, part.indent, 'start of the selection')

  for (const selector of ['#canvas div', '#canvas p', '#canvas span', '#large span']) {
    const live = await box(selector)
    const result = await copy(selector)
    const [frame] = layers(result)
    for (const side of ['x', 'y', 'width', 'height'] as const)
      near(frame.rect[side], live[side], selector + ' ' + side)
    assert.deepEqual(texts(result), ['Крупнее'])
  }

  assert.deepEqual(texts(await copy('#badge')), ['+', '10', 'шт.'])
  const cleared = layers(await copy('#cleared'))
  assert.deepEqual(
    cleared.flatMap(({ text }) => text ?? []),
    ['Подпись'],
  )
  near(cleared[0].rect.height, (await box('#cleared')).height, 'clearing floats')

  const below = layers(await copy('#gap')).filter(({ tag }) => tag === 'P')[1]
  near(below.rect.y, (await box('#gap p:last-child')).y, 'margins around an empty block')

  const cells = layers(await copy('#sizes')).filter(({ tag }) => tag === 'TD')
  assert.equal(cells.length, 2)
  near(cells[0].rect.width, (await box('#sizes td:first-child')).width, 'padded content')
  near(cells[1].rect.x, (await box('#sizes td:last-child')).x, 'next column')

  const whole = await copy('main')
  const all = layers(whole)
  const holding = (text: string, inside = all) =>
    inside.findLast((layer) => layer.tag && flatten(layer).some((one) => one.text?.trim() === text))!
  const at = (text: string) => all.find((layer) => layer.text?.trim() === text)!

  // Every text is where the page has it, also after what is left out or added by CSS, and in a scrolled box.
  const moved = (await page.locator('main').evaluate(places)).filter(
    ({ text, rect }) =>
      !all.some(
        (layer) =>
          layer.text?.trim() === text &&
          Math.abs(layer.rect.x - rect.x) <= 1 &&
          Math.abs(layer.rect.y - rect.y) <= 1 &&
          // Several lines get a little room, or a full one would lose its last word in Figma.
          Math.abs(layer.rect.width - rect.width - (layer.lineCount! > 1 ? 2 : 0)) <= 1,
      ),
  )
  assert.deepEqual(moved, [], 'texts that moved')

  // The name that Figma knows the font by, and first the one that the page was drawn with.
  assert.equal(all[0].styles!.fontFamily, 'Shop, Arial')
  assert.equal(all.find(({ tag }) => tag === 'OL')!.styles!.fontFamily, 'Shop, Shop Missing')

  // A run that starts in the middle of a line tells where, or it would lie over the text before it.
  const [run] = all.filter(({ text }) => text?.startsWith('к чайнику'))
  const start = await page.locator('#run b').evaluate((el) => {
    const [first, ...rest] = [...el.getClientRects()].map(({ left }) => left)
    return first - Math.min(...rest)
  })
  assert.equal(run.lineCount, 2)
  near(run.firstLineOffset!, start, 'start of the first line')

  // Figma would show the space between two lines, and draws a line only under the text of the layer that has it.
  const [spoon] = all.filter(({ text }) => text?.includes('и ложка'))
  assert.equal(await page.locator('#spaced b').evaluate((el) => el.getClientRects().length), 1)
  assert.ok(spoon.rect.y > at('Чашка, блюдце и чайник').rect.y + 12, 'the text after starts a line')
  assert.equal(spoon.text, 'и ложка, ')
  assert.equal(holding('как на фото').styles!.textDecorationLine, 'underline')

  // A frame around wrapped words is one box in each line, not one around all of them.
  const frames = await page
    .locator('code')
    .evaluate((el) => [...el.getClientRects()].map(({ x, y, width, height }) => ({ x, y, width, height })))
  assert.equal(frames.length, 2)
  const pieces = all.filter(({ tag }) => tag === 'CODE')
  assert.equal(pieces.length, frames.length)
  for (const [i, frame] of frames.entries())
    for (const side of ['x', 'y', 'width', 'height'] as const)
      near(pieces[i].rect[side], frame[side], `line ${i} of the frame, ${side}`)
  assert.equal(
    pieces
      .flatMap(flatten)
      .map(({ text }) => text ?? '')
      .join(''),
    await page.locator('code').textContent(),
  )

  // A box cut to the height of its capitals neither cuts the letters nor pushes what is under it.
  for (const text of ['Цена', at('Цена') && texts(whole).find((one) => one.startsWith('Доставка д'))!]) {
    const lines = holding(text)
    const [label] = all.filter(({ childNodes }) => childNodes?.includes(lines))
    const { height } = at(text).rect
    assert.ok(label.rect.height < height, text + ': the box is lower than its letters')
    assert.ok(lines.rect.height >= height, text + ': room for the letters')
    assert.equal(label.styles!.overflow ?? 'visible', 'visible', text)
    const [above, below] = ['marginTop', 'marginBottom'].map((name) => parseFloat(lines.styles![name]))
    near(lines.rect.height + above + below, label.rect.height, text + ': height with the margins')
    near(label.rect.y + above, lines.rect.y, text + ': top of the lines')
  }

  assert.equal(holding('Быстро').styles!.listStyleType, 'none')
  const { marker } = holding('Удобно').pseudoElementStyles!
  assert.equal(marker.color, 'rgb(200, 30, 60)')
  assert.match(marker.fontFamily, /^Shop,/)

  // Figma has no scrollbar that would take a part of the width.
  const gutter = await page
    .locator('#scroller')
    .evaluate((el: HTMLElement) => el.offsetWidth - el.clientWidth)
  assert.ok(gutter > 0, 'the page has a scrollbar')
  const scroller = all.find(({ childNodes }) =>
    childNodes?.includes(holding('Чашка, блюдце, чайник, сахарница, молочник, ложка и салфетка')),
  )!
  assert.equal(scroller.styles!.paddingRight, `${gutter}px`)

  // Figma keeps a window of its own for these two, outside of the fragment.
  assert.ok(all.every(({ styles }) => !/sticky|fixed/.test(styles?.position ?? '')))
  assert.deepEqual([holding('Липкая').styles!.left, holding('Липкая').styles!.top], ['0px', '0px'])
  const [held, button] = [await box('#held'), await box('#held b')]
  near(parseFloat(holding('Кнопка').styles!.left), button.x - held.x, 'place of a fixed element, x')
  near(parseFloat(holding('Кнопка').styles!.top), button.y - held.y, 'place of a fixed element, y')

  // The browser gives places to what is closed, over what comes next, and does not show it.
  for (const format of [texts(whole).join(' '), whole.svg!]) assert.doesNotMatch(format, /Закрыт|совсем/)
  const details = all.find(({ tag }) => tag === 'DETAILS')!
  assert.deepEqual(
    details.childNodes!.filter(({ tag }) => tag).map(({ tag }) => tag),
    ['SUMMARY'],
  )

  // Of what is around the selected elements only the part between them stays, and they keep their places.
  const pair = await copy('#first, #second')
  const [frame, ...inner] = layers(pair)
  assert.deepEqual(texts(pair), ['Первое', 'Второе'])
  const [first, second] = [await box('#first'), await box('#second')]
  const area = {
    x: first.x,
    y: first.y,
    width: second.x + second.width - first.x,
    height: second.y + second.height - first.y,
  }
  for (const side of ['width', 'height'] as const) near(frame.rect[side], area[side], 'area ' + side)
  const [, , width, height] = pair
    .svg!.match(/viewBox="([^"]*)"/)![1]
    .split(' ')
    .map(Number)
  near(width, area.width, 'drawing width')
  near(height, area.height, 'drawing height')
  // Added up from the places that Figma counts from.
  const placed = (layer: Layer, x = 0, y = 0): [Layer, number, number][] => [
    [layer, x, y],
    ...(layer.childNodes ?? []).flatMap((child) => {
      const { left = '0', top = '0' } = child.styles ?? {}
      const { borderLeftWidth = '0' } = layer.styles ?? {}
      return placed(child, x + parseFloat(left) + parseFloat(borderLeftWidth), y + parseFloat(top))
    }),
  ]
  // Figma goes by the order of the layers: the open menu lies over the lines after it, but for one.
  const shop = await copy('#shop')
  assert.deepEqual(texts(shop), ['Каталог', 'Первый', 'Третий', 'Чашки', 'Второй'])
  const [shelf, ...lifted] = layers(shop)
  const from = await box('#shop')
  for (const [text, selector] of [
    ['Чашки', '#shop .menu'],
    ['Второй', '#shop .top'],
  ]) {
    const live = await box(selector)
    const [, x, y] = placed(shelf).find(([one]) => one === holding(text, lifted))!
    near(x, live.x - from.x, text + ' x')
    near(y, live.y - from.y, text + ' y')
  }

  // What is scaled gets no share of the room from Figma.
  const scaled = layers(await copy('#switch')).find(({ tag }) => tag === 'I')!
  near(parseFloat(scaled.styles!.marginLeft), parseFloat(scaled.styles!.marginRight), 'the switch')
  assert.ok(parseFloat(scaled.styles!.marginLeft) > 20, 'the switch stands between its words')

  for (const [text, live] of [
    ['Первое', first],
    ['Второе', second],
  ] as const) {
    const layer = holding(text, inner)
    assert.equal(layer.styles!.position, 'absolute', text)
    const [, x, y] = placed(frame).find(([one]) => one === layer)!
    near(x, live.x - first.x, text + ' x')
    near(y, live.y - first.y, text + ' y')
  }
}
