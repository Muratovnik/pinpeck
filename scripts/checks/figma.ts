import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import type { Context } from '#scripts/check-context.ts'
import { root } from '#scripts/paths.ts'
import {
  call,
  decode,
  evaluate,
  inject,
  layers,
  open,
  texts,
  type Layer,
  type Result,
} from '#scripts/figma-copy.ts'

type Copy = (selected: string, hidden?: string) => Promise<Result>

const dir = join(root, 'tmp/browser')
const font = readFileSync(join(process.env.WINDIR ?? 'C:/Windows', 'Fonts/arial.ttf'))

// Every string that must stay on the page contains this word.
const body = (
  cdn: string,
) => `<!doctype html><html lang="ru"><meta charset="utf-8"><title>SECRET-title</title>
<style>
  @font-face { font-family: 'Shop Sans'; src: url(/shop.ttf) }
  @font-face { font-family: 'Material Symbols Outlined'; src: url(/icons.ttf) }
  body { margin: 40px; font: 16px/24px 'Shop Sans'; color: rgb(20, 30, 40); background: white }
  #grid { display: grid; grid-template-columns: repeat(3, 240px); gap: 20px }
  .card { box-sizing: border-box; height: 260px; padding: 16px; border-radius: 12px; background: rgb(18, 52, 86); color: rgb(250, 240, 230) }
  .card::before { content: 'Новинка'; display: block; color: rgb(255, 200, 0) }
  .card img { display: block; width: 64px; height: 48px }
  .card button { border: 0; border-radius: 6px; background: rgb(200, 30, 60); color: white; font: inherit; padding: 4px 12px }
  .card a { color: rgb(120, 200, 255) }
  .material-symbols-outlined { font-family: 'Material Symbols Outlined'; font-variation-settings: 'FILL' 1 }
  #form > * { display: block; margin: 8px 0 }
  .tip::after { content: 'SECRET-tooltip'; opacity: 0 }
  .note::before { content: 'SECRET-generated'; visibility: hidden }
  .spoken::after { content: 'SECRET-spoken'; position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0) }
  .reader { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0) }
  #outer { background: url(${cdn}/tea.png?outer) }
  #outer::before { content: 'Снаружи ' }
  .theme { --ink: rgb(7, 8, 9); container-type: inline-size; width: 500px; color: rgb(200, 210, 220); font-size: 20px; line-height: 30px }
  .theme > .tile { box-sizing: border-box; width: 240px; height: 120px; padding: 12px; border: 3px solid var(--ink); border-radius: 8px }
  .theme .tile:nth-child(2) { background: rgb(33, 44, 55) }
  .theme .tile b { display: block; font-size: 28px; font-weight: 400 }
  .theme svg path { fill: rgb(9, 99, 199) }
  @container (min-width: 400px) { .tile i { letter-spacing: 4px } }
</style>
<div id="grid">
  <div class="card SECRET-class" id="SECRET-id" data-user="SECRET-data" onclick="'SECRET-handler'">
    <h3>Чайник «Гжель»</h3><img src="${cdn}/tea.png?SECRET-query" alt="SECRET-alt">
    <a href="/item?token=SECRET-href">Подробнее о товаре</a><br><button type="button" title="SECRET-tooltip">В корзину</button>
  </div>
  <div class="card" id="second"><h3>Чашка</h3><span id="price">SECRET-price</span></div>
  <div class="card" id="third"><h3>Блюдце</h3></div>
</div>
<p id="line">SECRET-before <b id="one">первое</b> SECRET-between <b id="two">второе</b> <i>SECRET-after</i></p>
<div id="form">
  <input value="SECRET-attribute"><input type="password" value="SECRET-password"><input id="typed" placeholder="Ваше имя">
  <input type="date" value="2031-07-19"><input type="submit" value="Отправить">
  <textarea id="area">SECRET-area</textarea><select><option>SECRET-option</option></select>
  <select multiple><option selected>SECRET-many</option></select>
  <div contenteditable>Обычный правленый текст</div>
  <iframe srcdoc="<p>SECRET-frame</p>"></iframe>
</div>
<p id="icon"><span class="material-symbols-outlined">home</span></p>
<svg id="drawing" width="60" height="40" data-owner="SECRET-owner" aria-label="SECRET-label"><title>SECRET-svg</title><!-- SECRET-note --><a href="/SECRET-link"><circle cx="20" cy="20" r="15" fill="rgb(1, 130, 60)"/></a></svg>
<div id="pictures">
  <svg width="40" height="40"><image href="${cdn}/tea.png?svg" width="40" height="40"/></svg>
  <input type="image" src="${cdn}/tea.png?button" width="40" height="40">
  <video poster="${cdn}/tea.png?poster" width="60" height="40"></video>
  <picture><source srcset="${cdn}/tea.png?source 2x, ${cdn}/tea.png?source1 1x"><img width="40" height="40"></picture>
  <i style="display:block;width:40px;height:40px;background:url(${cdn}/tea.png?background)"></i>
  <i style="display:block;width:40px;height:40px;border:4px solid;border-image:url(${cdn}/tea.png?border) 4;background:red"></i>
  <i style="display:block;width:40px;height:40px;mask-image:url(${cdn}/tea.png?mask);background:blue"></i>
  <ul style="list-style-image:url(${cdn}/tea.png?list);cursor:url(${cdn}/tea.png?cursor),auto"><li>Пункт</li></ul>
</div>
<div id="unseen">
  <p class="spoken">Видно</p><p style="visibility:hidden">SECRET-hidden</p><p style="opacity:0">SECRET-faded <b>SECRET-inner</b></p>
  <p class="tip">Подсказка</p><p class="note" id="note"><b>Примечание</b></p><span class="reader">SECRET-reader</span>
  <div style="height:0;overflow:hidden"><p>SECRET-folded</p></div>
  <div style="display:flex"><i style='height:20px;background:url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22%3E%3Ctext%3ESECRET-narrow%3C/text%3E%3C/svg%3E")'></i></div>
  <div id="around" style="visibility:hidden;background:rgb(9, 8, 7)">SECRET-around <b style="visibility:visible">Внутри</b></div>
</div>
<p id="outer"><b id="left">Слева</b> <b id="right">Справа</b></p>
<div class="theme"><div class="tile">Первая</div><div class="tile" id="tile"><b>Тёмная</b><i>тема</i><svg width="20" height="20"><path d="M0 0h20v20z"/></svg></div></div>
<div id="host"></div><div id="flat" style="display:none">нет</div>
<pinpeck-layer style="position:fixed;inset:0;pointer-events:none">SECRET-pinpeck</pinpeck-layer>
<script>
  typed.value = 'SECRET-typed'
  area.value = 'SECRET-written'
  host.attachShadow({ mode: 'open' }).innerHTML = '<p>Из компонента</p><input value="SECRET-shadow">'
</script>`

const drawn = ({ svg }: Result) =>
  [...svg!.matchAll(/<text[^>]*>(.*?)<\/text>/gs)].map(([, text]) => text.replace(/<[^>]+>/g, '').trim())

/** Everything a recipient could read, including the text inside embedded files. */
function readable(result: Result) {
  const html = JSON.stringify([decode(result.html!, 'figmeta'), decode(result.html!, 'figh2d')])
  return [html, result.svg!].map((text) => {
    const files = [...text.matchAll(/base64,([A-Za-z0-9+/=]+)/g)].map(([, data]) =>
      Buffer.from(data, 'base64').toString('utf8'),
    )
    const inline = [...text.matchAll(/data:image\/svg\+xml[^"]*/g)].map(([data]) =>
      data.replace(/%[0-9a-f]{2}/gi, (code) => String.fromCharCode(parseInt(code.slice(1), 16))),
    )
    return [text, ...files, ...inline].join('\n')
  })
}
function assertPrivate(result: Result, name: string) {
  for (const [i, text] of readable(result).entries()) {
    const found = text.match(/SECRET-\w+/g) ?? []
    assert.deepEqual([...new Set(found)], [], `${name}: ${i ? 'svg' : 'html'}`)
    assert.ok(!text.includes('•'), name + ': password dots')
    assert.ok(!/shop\.test|localhost/.test(text), name + ': address')
  }
}

const themed = new Set(
  'color fontSize fontWeight lineHeight letterSpacing backgroundColor borderTopColor borderTopWidth borderTopLeftRadius paddingTop'.split(
    ' ',
  ),
)
const near = (actual: number, expected: number, name: string) =>
  assert.ok(Math.abs(actual - expected) <= 1, `${name}: ${actual} instead of ${expected}`)

async function examine(page: Page, copy: Copy, requests: { url: string; cookie?: string }[]) {
  const markup = await page.content()
  const loaded = new Set(requests.map(({ url }) => new URL(url).host))
  const contacted: string[] = []
  page.on('request', (request) => contacted.push(request.url()))
  assert.ok(
    requests.some(({ cookie }) => cookie),
    'the page itself sends the cookie',
  )
  requests.length = 0
  let result: Result
  const box = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    })
  const place = async (layer: Layer, selector: string, origin: string) => {
    const [live, from] = [await box(selector), await box(origin)]
    const [start] = layers(result)
    near(layer.rect.x - start.rect.x, live.x - from.x, selector + ' x')
    near(layer.rect.y - start.rect.y, live.y - from.y, selector + ' y')
    near(layer.rect.width, live.width, selector + ' width')
    near(layer.rect.height, live.height, selector + ' height')
  }
  const tagged = (tag: string) => layers(result).filter((layer) => layer.tag === tag)

  // One card: shapes, colours and text as on the page.
  result = await copy('#SECRET-id')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assertPrivate(result, 'card')
  const words = ['Новинка', 'Чайник «Гжель»', 'Подробнее о товаре', 'В корзину']
  assert.deepEqual(texts(result), words)
  assert.deepEqual(drawn(result).toSorted(), words.toSorted())
  const [card] = tagged('DIV')
  assert.equal(card.styles!.backgroundColor, 'rgb(18, 52, 86)')
  assert.equal(card.styles!.borderTopLeftRadius, '12px')
  assert.equal(card.styles!.fontFamily, 'Shop Sans')
  assert.equal(tagged('SPAN')[0].styles!.color, 'rgb(255, 200, 0)')
  assert.equal(tagged('BUTTON')[0].styles!.backgroundColor, 'rgb(200, 30, 60)')
  await place(card, '#SECRET-id', '#SECRET-id')
  await place(tagged('BUTTON')[0], '#SECRET-id button', '#SECRET-id')
  await place(tagged('IMG')[0], '#SECRET-id img', '#SECRET-id')
  // Figma stretches no picture to the shape of its box, so the layer has a drawing of the stretched one.
  assert.match(tagged('IMG')[0].attributes!.currentSrc, /^data:image\/svg\+xml.*data%3Aimage%2Fpng%3Bbase64/)
  assert.match(result.svg!, /<rect[^>]*width="240" height="260" rx="12" ry="12" fill="#123456"/)
  assert.match(result.svg!, /<image[^>]*data:image\/png/)
  assert.doesNotMatch(result.svg!, /@font-face|textLength|lengthAdjust/)

  // Two of three cards: their distance stays, the one between does not come along.
  result = await copy('#SECRET-id, #third')
  assert.deepEqual(texts(result), [...words, 'Новинка', 'Блюдце'])
  assertPrivate(result, 'two cards')
  const blue = layers(result).filter(({ styles }) => styles?.backgroundColor === 'rgb(18, 52, 86)')
  assert.equal(blue.length, 2)
  await place(blue[1], '#third', '#grid')

  // Words inside a sentence: the sentence loses its text, and they keep their distance.
  result = await copy('#one, #two')
  assert.deepEqual(texts(result), ['первое', 'второе'])
  assertPrivate(result, 'words')
  const bold = tagged('B')
  await place(bold[0], '#one', '#one')
  await place(bold[1], '#two', '#one')

  // Fields keep their boxes and placeholders, but nothing that was typed or chosen.
  result = await copy('#grid, #form, #drawing, #host', '#price')
  assertPrivate(result, 'everything')
  assert.ok(!readable(result).join().includes('2031'), 'date')
  assert.ok(texts(result).includes('Обычный правленый текст'))
  assert.ok(texts(result).includes('Из компонента'))
  assert.ok(drawn(result).includes('Ваше имя'))
  assert.ok(layers(result).some(({ attributes }) => attributes?.placeholder === 'Ваше имя'))
  assert.match(result.svg!, /<circle/)
  const lists = tagged('SELECT')
  assert.equal(lists.length, 2)
  near(lists[0].rect.width, (await box('#form select:not([multiple])')).width, 'list width')

  // Every way to show a picture, whose host must not learn who is copying.
  result = await copy('#pictures')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assertPrivate(result, 'pictures')
  assert.ok(texts(result).includes('Пункт'))
  assert.equal(result.svg!.match(/<image/g)?.length, 5, 'pictures in the drawing')
  const { assets } = decode(result.html!, 'figh2d')[0]
  for (const { attributes } of tagged('IMG')) assert.ok(assets[attributes!.currentSrc], 'bytes of a picture')

  // What the page does not show, although it takes room there.
  result = await copy('#unseen')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assertPrivate(result, 'unseen')
  const visible = ['Видно', 'Подсказка', 'Примечание', 'Внутри']
  assert.deepEqual(texts(result), visible)
  assert.deepEqual(drawn(result), visible)
  assert.ok(!readable(result).join().includes('rgb(9, 8, 7)'), 'paint of a hidden container')
  await place(tagged('B')[0], '#note b', '#unseen')
  await place(tagged('B')[1], '#around b', '#unseen')

  // The common parent is not selected: neither its generated text nor its picture comes along.
  result = await copy('#left, #right')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assertPrivate(result, 'parent')
  assert.deepEqual(texts(result), ['Слева', 'Справа'])
  assert.ok(!readable(result).join().includes('data:image'), 'picture of the parent')
  await place(tagged('B')[0], '#left', '#left')
  await place(tagged('B')[1], '#right', '#left')

  // Most styles of a selection come from outside of it: a theme, a container, a place in a list.
  result = await copy('#tile')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  for (const [tag, selector] of [
    ['DIV', '#tile'],
    ['B', '#tile b'],
    ['I', '#tile i'],
  ]) {
    const [layer] = tagged(tag)
    await place(layer, selector, '#tile')
    const styles = Object.fromEntries(Object.entries(layer.styles!).filter(([name]) => themed.has(name)))
    const live = await page.locator(selector).evaluate((el) => ({ ...getComputedStyle(el) }))
    assert.deepEqual(
      styles,
      Object.fromEntries(Object.keys(styles).map((name) => [name, live[name as 'color']])),
    )
    assert.ok(styles.color && styles.fontSize, 'inherited styles of ' + selector)
  }
  assert.equal(tagged('DIV')[0].styles!.backgroundColor, 'rgb(33, 44, 55)')
  assert.equal(tagged('I')[0].styles!.letterSpacing, '4px')
  for (const text of readable(result)) assert.match(text, /rgb\(9, 99, 199\)|#0963c7/)

  // The whole page: neither the hidden parts nor Pinpeck's own layer.
  result = await copy('body', '#price, #line')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assertPrivate(result, 'page')

  // A filled icon must not make the converter fetch a font that the page never asked for.
  result = await copy('#icon')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assert.ok(requests.length, 'the copy reads the pictures again')
  for (const { url, cookie } of requests) assert.ok(!cookie, 'cookie sent to ' + url)
  const strangers = contacted.filter((url) => url.startsWith('http') && !loaded.has(new URL(url).host))
  assert.deepEqual(strangers, [], 'requests to hosts the page does not use')

  for (const [selected, hidden] of [
    ['', ''],
    ['#flat', ''],
    ['#unseen [style*=opacity] b', ''],
    ['#second', '#grid'],
  ])
    assert.equal((await copy(selected, hidden)).key, 'figmaEmpty', selected)
  assert.equal(await page.content(), markup, 'the page is left as it was')
}

export async function check({ browser }: Context) {
  // Built just before the scenarios run.
  const picture = readFileSync(join(dir, 'icon-128.png'))
  const requests: { url: string; cookie?: string }[] = []
  // A real server: request interception would switch off the browser's cache and add requests.
  const server = createServer(({ url, headers }, response) => {
    requests.push({ url: `http://${headers.host}${url}`, cookie: headers.cookie })
    response.setHeader('access-control-allow-origin', '*')
    response.setHeader('cache-control', 'no-store')
    if (url!.endsWith('.ttf')) return response.setHeader('content-type', 'font/ttf').end(font)
    if (url!.startsWith('/tea.png')) return response.setHeader('content-type', 'image/png').end(picture)
    if (url !== '/') return response.writeHead(404).end()
    const cdn = headers.host!.replace('localhost', 'cdn.localhost')
    response.setHeader(
      'content-security-policy',
      `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src 'self'; img-src ${cdn}`,
    )
    response.setHeader('content-type', 'text/html').end(body('http://' + cdn))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as AddressInfo
    const cookie = { name: 'session', value: 'SECRET-cookie', domain: 'cdn.localhost', path: '/' }
    await browser.addCookies([{ ...cookie, sameSite: 'None', secure: true }])
    const page = await browser.newPage()
    const { session, world } = await open(page, `http://localhost:${port}/`)
    await evaluate(session, world!, () => chrome.runtime.sendMessage({ pinpeck: 'figma', args: [] }))
    await examine(
      page,
      (selected, hidden = '') => evaluate(session, world!, call, selected, hidden),
      requests,
    )
  } finally {
    server.close()
    server.closeAllConnections()
  }

  // Plain HTTP has no clipboard to write to, and the copy must not need it.
  const page = await browser.newPage()
  await page.route('http://shop.test/**', (route) =>
    route.request().url().endsWith('/')
      ? route.fulfill({ contentType: 'text/html', body: body('') })
      : route.abort(),
  )
  const { session } = await open(page, 'http://shop.test/')
  const world = await inject(session)
  assert.equal(await evaluate(session, world, () => isSecureContext), false)
  const result = await evaluate(session, world, call, '#second h3', '')
  assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
  assert.deepEqual(texts(result), ['Чашка'])
  assert.deepEqual(drawn(result), ['Чашка'])
}
