import assert from 'node:assert/strict'
import type { Context, Options } from '#scripts/check-context.ts'
import { card, copyMasked, page, picture, type MaskCase } from '#scripts/masked-copy.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const names = ['Order', 'Ann Private', 'Total', 'Date', 'Shop', 'Address', 'Phone', 'Note']
const rows = (build: (name: string) => string) => names.map(build).join('')
const people = rows((name) => `<p class="row">${name}</p>`)
const list = `#card{overflow:auto}.row{height:40px;margin:0;padding-left:20px;box-sizing:border-box;width:200px}`
/** Two rows change places without moving an element. */
const swap = (attribute: string) =>
  `const [a, b] = document.querySelectorAll('.row')
   const kept = a.${attribute}
   a.${attribute} = b.${attribute}
   b.${attribute} = kept`

const secret: MaskCase['mask'] = [110, 142, 280, 178]
const changed = 'Not copied'
const two =
  '#a,#b{position:absolute;left:100px;width:200px;height:60px;background:#eef}#b{top:200px}#a{top:100px}#a,#b{margin:0}'
const shadow = `<div id="b"></div><script>
  b.attachShadow({ mode: 'open' }).innerHTML =
    '<style>div{overflow:auto;height:120px}p{margin:0;height:40px}</style><div>${rows((name) => `<p>${name}</p>`)}</div>'
</script>`

/** The card goes on below the window, and so does the mask over its second row. */
const low = card(`${list}#card{top:640px}`, people)
const atEdge: Pick<MaskCase, 'view' | 'select' | 'mask'> = {
  view: 'screen',
  select: [[380, 650]],
  mask: [110, 682, 280, 790],
}

const cases: Record<string, MaskCase> = {
  scrolled: {
    body: card(list, people),
    mask: secret,
    change: `document.querySelector('#card').scrollBy(0, 40)`,
    refused: changed,
  },
  returned: {
    body: card(list, people),
    mask: secret,
    change: `card.scrollBy(0, 40); card.scrollBy(0, -40)`,
    kept: /Order/,
  },
  'moved with the page': {
    body: card(list, people),
    mask: secret,
    change: 'scrollBy(0, 30)',
    kept: /Order/,
  },
  // A part of a pixel is out of the window, and there is nothing to read in it.
  'moved a little over the edge': {
    body: low,
    ...atEdge,
    change: `card.style.top = '640.6px'`,
    kept: /Order/,
  },
  'moved far over the edge': { body: low, ...atEdge, change: `card.style.top = '660px'`, refused: changed },
  'changed at the edge': {
    body: low,
    ...atEdge,
    change: `card.style.top = '640.6px'; ${swap('textContent')}`,
    refused: changed,
  },
  inserted: {
    body: card(list, people),
    mask: secret,
    change: `document.querySelector('.row').before(document.querySelectorAll('.row')[5].cloneNode(true))`,
    refused: changed,
  },
  // A virtual list shows other rows in the same elements.
  'swapped texts': { body: card(list, people), mask: secret, change: swap('textContent'), refused: changed },
  'swapped pictures': {
    body: card(
      `${list}.row{background-size:contain}`,
      ['red', 'teal']
        .map((c) => `<p class="row" style='background-image:url("${picture(c)}")'></p>`)
        .join(''),
    ),
    mask: secret,
    change: swap('style.backgroundImage'),
    refused: changed,
  },
  'swapped attributes': {
    body: card(
      `${list}.row::before{content:attr(data-name)}`,
      rows((name) => `<p class="row" data-name="${name}"></p>`),
    ),
    mask: secret,
    change: swap('dataset.name'),
    refused: changed,
  },
  'swapped drawings': {
    body: card(
      `${list}svg{display:block}`,
      rows((name) => `<svg class="row"><text y="25">${name}</text></svg>`),
    ),
    mask: secret,
    change: swap('innerHTML'),
    refused: changed,
  },
  // The layers are read right after the click, and the rows change meanwhile.
  'swapped while copying': {
    body: card(list, people),
    mask: secret,
    during: swap('textContent'),
    refused: changed,
  },
  // The same picture all along, made of new elements or put back in time.
  'rendered again while copying': {
    body: card(list, people),
    mask: secret,
    change: `const timer = setInterval(() => (card.innerHTML = card.innerHTML), 5)
      setTimeout(() => clearInterval(timer), 250)`,
    kept: /Order/,
  },
  'swapped and returned while copying': {
    body: card(list, people),
    mask: secret,
    change: `let turns = 0
      const timer = setInterval(() => {
        ${swap('textContent')}
        if (++turns === 24) clearInterval(timer)
      }, 10)`,
    kept: /Order/,
  },
  // Pinpeck's own layer moves into an open dialog, and that is not a change of the page.
  'in a dialog': {
    body: page(
      `#card{margin:0;padding:0;border:0}${list}`,
      `<dialog id="card" aria-label="Card">${people}</dialog><script>card.showModal()</script>`,
    ),
    mask: secret,
    kept: /Order/,
  },
  'rendered without a pause': {
    body: card(list, people),
    mask: secret,
    change: `setInterval(() => (card.innerHTML = card.innerHTML), 5)`,
    refused: changed,
  },
  // Both places are empty on the first screenshot, so the same pixels prove nothing.
  zoomed: {
    body: card(
      `#card{background:white}p{position:absolute;margin:0;left:20px;top:45px}@media(max-width:1000px){p{top:120px}}`,
      '<p>Ann Private</p>',
    ),
    mask: secret,
    zoom: 1.5,
    refused: changed,
  },
  frozen: {
    body: card(list, people),
    mask: secret,
    freeze: true,
    change: `document.querySelector('#card').scrollBy(0, 40)`,
    refused: 'since you froze it',
  },
  // The editor shows the frozen picture. A shot that still has it would compare that picture with itself.
  'frozen and still covered on the first shot': {
    body: card(list, people),
    mask: secret,
    freeze: true,
    change: `document.querySelector('#card').scrollBy(0, 40)`,
    late: true,
    refused: 'since you froze it',
  },
  'frozen and still covered on the first shot, unchanged': {
    body: card(list, people),
    mask: secret,
    freeze: true,
    late: true,
    kept: /Order/,
  },
  'frozen under a slow transition of the page': {
    body: card(`*{transition:all 1s steps(1,end)}${list}`, people),
    mask: secret,
    freeze: true,
    change: `document.querySelector('#card').scrollBy(0, 40)`,
    refused: 'since you froze it',
  },
  // The proof that the editor was away lies in this corner.
  'under a mask in the corner': {
    body: card(`#card{left:0;top:0}${list}`, people),
    view: 'screen',
    select: [[280, 190]],
    mask: [0, 0, 280, 78],
    kept: /Total/,
  },
  // Selected after the screenshot, when the page had already changed.
  'added after a move': {
    body: page(two, '<p id="a">Order</p><p id="b">Ann Private</p>'),
    view: 'screen',
    select: [[150, 130]],
    mask: [90, 198, 310, 262],
    change: `b.style.top = '400px'`,
    add: [150, 430],
    refused: changed,
  },
  'added after a scroll in a shadow tree': {
    body: page(`${two}#b{height:120px}`, `<p id="a">Order</p>${shadow}`),
    view: 'screen',
    select: [[150, 130]],
    mask: [90, 242, 260, 278],
    change: `b.shadowRoot.querySelector('div').scrollBy(0, 40)`,
    add: [150, 210],
    refused: changed,
  },
  // The screenshot with the mask is gone, although nobody asked for a copy without it.
  'after an interaction': { body: card(list, people), mask: secret, lost: 'interact', refused: changed },
  'after a reload': { body: card(list, people), mask: secret, lost: 'reload', refused: changed },
}

/** The page changes after the screenshot, in every way a mask could miss. */
export async function check(context: Context) {
  await copyMasked(context, cases)
  // The scale of Windows that puts the page between the pixels of the screen.
  const session = await context.page.context().newCDPSession(context.page)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 0,
    height: 0,
    deviceScaleFactor: 1.25,
    mobile: false,
  })
  const scaled = Object.entries(cases).filter(([name]) => name.includes('the edge'))
  assert.equal(scaled.length, 3)
  await copyMasked(context, Object.fromEntries(scaled.map(([name, item]) => [name + ' at 125 %', item])))
}
