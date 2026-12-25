import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { pickingPage } from '#scripts/check-picking.ts'

const list = (...items: string[]) => `<ul>${items.map((text) => `<li>${text}</li>`).join('')}</ul>`
const cards = (...names: string[]) =>
  names.map((name) => `<div class=card><h3>${name}</h3><p>In stock</p><button>Buy</button></div>`).join('')

const offers = (...names: string[]) =>
  names
    .map((name) => `<div class=card><h3>${name}</h3><button>Buy</button><button>Compare</button></div>`)
    .join('')
const prices = (...rows: string[]) =>
  rows
    .map((row) => row.split(' | '))
    .map(([name, price, state]) => `<div class=card><h3>${name}</h3><p>${price}<p>${state}</div>`)
    .join('')
const table = (...rows: string[]) =>
  `<table>${rows.map((row) => `<tr><td>${row.split(' | ').join('<td>')}`).join('')}</table>`
const goods = (...rows: string[]) => table(...rows.map((row) => row + ' | <button>Buy</button>'))

/** The page changes under a live selection. `kept` says whether it is still the same element. */
const changes: { name: string; html: string; pick: string; change: () => void; kept: boolean }[] = [
  {
    name: 'a list without keys gets sorted',
    html: list('Order Ivanov', 'Order Petrov', 'Order Sidorov'),
    pick: 'li',
    change() {
      const items = [...document.querySelectorAll('li')]
      const texts = items.map((li) => li.textContent)
      items.forEach((li, i) => (li.textContent = texts[(i + 2) % 3]))
    },
    kept: false,
  },
  {
    name: 'a list without keys shows its next page',
    html: list('Order Ivanov', 'Order Petrov'),
    pick: 'li',
    change: () =>
      document
        .querySelectorAll('li')
        .forEach((li, i) => (li.textContent = ['Order Orlov', 'Order Belov'][i])),
    kept: false,
  },
  {
    name: 'numbered rows without keys move up by one',
    html: list('Order 1001', 'Order 1002', 'Order 1003'),
    pick: 'li',
    change() {
      const items = [...document.querySelectorAll('li')]
      items.forEach((li, i) => (li.textContent = `Order ${1002 + i}`))
      items.at(-1)!.remove()
    },
    kept: false,
  },
  {
    name: 'the button now belongs to another product',
    html: cards('Lamp', 'Chair'),
    pick: 'button',
    change: () => document.querySelectorAll('h3').forEach((h, i) => (h.textContent = ['Chair', 'Lamp'][i])),
    kept: false,
  },
  {
    name: 'one of two buttons now belongs to another product',
    html: offers('Lamp', 'Chair'),
    pick: 'button',
    change: () => document.querySelectorAll('h3').forEach((h, i) => (h.textContent = ['Chair', 'Lamp'][i])),
    kept: false,
  },
  {
    name: 'rows of numbers show the next page',
    html: table('1 | 345', '2 | 289', '3 | 170'),
    pick: 'td',
    change: () =>
      document
        .querySelectorAll('tr')
        .forEach((tr, i) => (tr.innerHTML = `<td>${i + 4}<td>${[120, 95, 60][i]}`)),
    kept: false,
  },
  {
    name: 'numbered rows with a status show the next page',
    html: table('Order 1001 | Paid', 'Order 1002 | New', 'Order 1003 | New'),
    pick: 'td',
    change: () =>
      document.querySelectorAll('td:first-child').forEach((td, i) => (td.textContent = `Order ${1004 + i}`)),
    kept: false,
  },
  {
    name: 'rows of numbers are sorted while one of them changes',
    html: table('345 | 20', '289 | 31', '170 | 44'),
    pick: 'td',
    change: () =>
      document
        .querySelectorAll('tr')
        .forEach((tr, i) => (tr.innerHTML = ['<td>170<td>44', '<td>289<td>31', '<td>345<td>21'][i])),
    kept: false,
  },
  {
    name: 'a number ticks in a row of numbers',
    html: table('345 | 20', '289 | 31', '170 | 44'),
    pick: 'td',
    change: () => (document.querySelector('td')!.textContent = '346'),
    kept: true,
  },
  {
    name: 'every number of a named row changes together with the others',
    html: table('Lamp | 20', 'Chair | 31', 'Desk | 44'),
    pick: 'td',
    change: () =>
      document.querySelectorAll('td:last-child').forEach((td, i) => (td.textContent = String(50 + i))),
    kept: true,
  },
  {
    name: 'the price of a product with two buttons changes',
    html: offers('Lamp', 'Chair').replace('</h3>', '</h3><p>10 €</p>'),
    pick: 'button',
    change: () => (document.querySelector('p')!.textContent = '12 €'),
    kept: true,
  },
  {
    name: 'every row says how long ago it came',
    html: goods('2 minutes ago | Ann', '5 minutes ago | Bob', '9 minutes ago | Eve'),
    pick: 'button',
    change: () =>
      document
        .querySelectorAll('td:first-child')
        .forEach((td, i) => (td.textContent = `${3 + 4 * i} minutes ago`)),
    kept: true,
  },
  {
    name: 'a product with a price gets another name',
    html: prices('Lamp | 20 € | New', 'Chair | 31 € | Paid'),
    pick: 'p',
    change: () => (document.querySelector('h3')!.textContent = 'Floor lamp'),
    kept: true,
  },
  {
    name: 'an order without a key gets the status of its only neighbour',
    html: goods('Order 1001 | New', 'Order 1002 | Paid'),
    pick: 'button',
    change: () => (document.querySelectorAll('td')[1].textContent = 'Paid'),
    kept: true,
  },
  {
    name: 'an order with the same status takes its place',
    html: goods('Paid | Order 1001', 'New | Order 1002', 'New | Order 1003'),
    pick: 'button',
    change: () =>
      document.querySelectorAll('td:nth-child(2)').forEach((td, i) => (td.textContent = `Order ${1004 + i}`)),
    kept: false,
  },
  {
    name: 'the framework renders another card in its place',
    html: cards('Lamp', 'Chair'),
    pick: 'button',
    change: () => (document.body.innerHTML = document.body.innerHTML.replace('Lamp', 'Desk')),
    kept: false,
  },
  {
    name: 'the link leads to another record',
    html: '<nav><a href="/a">Details</a></nav>',
    pick: 'a',
    change: () => document.querySelector('a')!.setAttribute('href', '/b'),
    kept: false,
  },
  {
    name: 'a counter ticks inside a row',
    html: list('Queue 5', 'Errors 6'),
    pick: 'li',
    change: () => (document.querySelector('li')!.textContent = 'Queue 6'),
    kept: true,
  },
  {
    name: 'a counter reaches the value of its neighbour',
    html: '<div class=card>5</div><div class=card>6</div>',
    pick: '.card',
    change: () => (document.querySelector('.card')!.textContent = '6'),
    kept: true,
  },
  {
    name: 'a relative time replaces the status inside a card',
    html: cards('Lamp', 'Chair'),
    pick: 'button',
    change: () => (document.querySelector('p')!.textContent = 'Sold a minute ago'),
    kept: true,
  },
  {
    name: 'the status cell of the same row changes',
    html: '<table><tr><td>Ivanov<td id=status>Pending<tr><td>Petrov<td>Pending</table>',
    pick: '#status',
    change: () => (document.querySelector('#status')!.textContent = 'Done'),
    kept: true,
  },
  {
    name: 'a heading that stands alone finishes loading',
    html: '<main><h1>Loading</h1></main>',
    pick: 'h1',
    change: () => (document.querySelector('h1')!.textContent = 'Overview'),
    kept: true,
  },
  {
    name: 'keyed rows are reordered as nodes',
    html: list('Order Ivanov', 'Order Petrov', 'Order Sidorov'),
    pick: 'li',
    change: () => document.querySelector('ul')!.append(document.querySelector('li')!),
    kept: true,
  },
  {
    name: 'a new row appears above',
    html: list('Order Ivanov', 'Order Petrov'),
    pick: 'li',
    change: () => document.querySelector('ul')!.insertAdjacentHTML('afterbegin', '<li>Order Orlov</li>'),
    kept: true,
  },
  {
    name: 'keyed rows are reordered as new nodes',
    html: '<ul><li data-key=a>Ivanov</li><li data-key=b>Petrov</li></ul>',
    pick: 'li',
    change: () =>
      (document.querySelector('ul')!.innerHTML = '<li data-key=b>Petrov</li><li data-key=a>Ivanov</li>'),
    kept: true,
  },
  {
    name: 'the same card is rendered as new nodes with another generated id',
    html: cards('Lamp', 'Chair').replace('<button', '<button id="radix-:r1:"'),
    pick: 'button',
    change: () => (document.body.innerHTML = document.body.innerHTML.replace(':r1:', ':r7:')),
    kept: true,
  },
  {
    name: 'rows say when they were updated, and all of them tick',
    html: goods(
      'Lamp | Updated 5 minutes ago',
      'Chair | Updated 7 minutes ago',
      'Desk | Updated 9 minutes ago',
    ),
    pick: 'button',
    change: () => {
      for (const el of document.querySelectorAll('td:nth-of-type(2)'))
        el.textContent = el.textContent!.replace(/\d+/, (n) => String(+n + 1))
    },
    kept: true,
  },
  {
    name: 'tabs with counters tick together',
    html: list('Inbox (5)', 'Sent (3)', 'Spam (9)'),
    pick: 'li',
    change: () => {
      for (const el of document.querySelectorAll('li'))
        el.textContent = el.textContent!.replace(/\d+/, (n) => String(+n + 2))
    },
    kept: true,
  },
  {
    name: 'a product with a long key gets another name',
    html: `<ul><li data-id=1734959901><b>Lamp</b><button>Buy</button><li data-id=1734959902><b>Chair</b><button>Buy</button></ul>`,
    pick: 'button',
    change: () => (document.querySelector('b')!.textContent = 'Floor lamp'),
    kept: true,
  },
  {
    name: 'most of a product stays when its badge changes and another one appears above',
    html: table('Sale | 4.8 | Lamp | 20 € | Buy', 'New | 4.5 | Chair | 31 € | Buy'),
    pick: 'tr',
    change: () => {
      const [row, other] = document.querySelectorAll('tr')
      row.cells[0].textContent = 'Hit'
      const above = other.cloneNode(true) as HTMLTableRowElement
      for (const [i, text] of ['Soon', '4.1', 'Desk', '44 €'].entries()) above.cells[i].textContent = text
      row.before(above)
    },
    kept: true,
  },
]
/** The page changes in steps. `kept` says whether it is still the same element after the last one. */
const drifts: { name: string; html: string; pick: string; steps: (() => void)[]; kept?: boolean }[] = [
  {
    name: 'a list narrows to one task, which then gets another status',
    html: table('Fix login | New | Ann', 'Add search | Sent | Bob'),
    pick: 'td',
    steps: [
      () => document.querySelectorAll('tr')[1].remove(),
      () => (document.querySelectorAll('td')[1].textContent = 'Paid'),
    ],
    kept: true,
  },
  {
    name: 'a neighbour takes the status that a product had, and the product gets a third one',
    html: table('Lamp | 40 € | Late | Buy', 'Chair | 33 € | Sent | Buy'),
    pick: 'td',
    steps: [
      () => (document.querySelectorAll('td')[6].textContent = 'Late'),
      () => (document.querySelectorAll('td')[2].textContent = 'Sent'),
      () => (document.querySelectorAll('td')[2].textContent = 'New'),
    ],
    kept: true,
  },
  {
    name: 'a list narrows to one card, which then becomes another',
    html: cards('Lamp', 'Chair', 'Desk'),
    pick: 'button',
    steps: [
      () => document.querySelectorAll('.card ~ .card').forEach((el) => el.remove()),
      () => (document.querySelector('h3')!.textContent = 'Sofa'),
    ],
  },
  {
    name: 'a list drawn again with one card, which then becomes another',
    html: cards('Lamp', 'Chair', 'Desk'),
    pick: 'button',
    steps: [
      () => (document.body.innerHTML = document.querySelector('.card')!.outerHTML),
      () => (document.querySelector('h3')!.textContent = 'Sofa'),
    ],
  },
  {
    name: 'a card is filled with another product text by text',
    html: prices('Lamp | Oak wood | Berlin', 'Chair | Steel | Paris', 'Desk | Glass | Rome'),
    pick: 'h3',
    steps: [
      () => (document.querySelectorAll('p')[1].textContent = 'Madrid'),
      () => (document.querySelectorAll('p')[0].textContent = 'Copper'),
      () => (document.querySelector('h3')!.textContent = 'Sofa'),
    ],
  },
]

export async function check({ browser }: Context) {
  const { page, open, click, chosen } = await pickingPage(browser.browser()!)
  for (const { name, html, pick, change, kept } of changes) {
    await open(html)
    await click(pick)
    assert.equal((await chosen()).length, 1, name)
    await page.evaluate(change)
    assert.equal(await page.evaluate(() => picker.sync()), kept, name)
  }

  for (const { name, html, pick, steps, kept = false } of drifts) {
    await open(html)
    await click(pick)
    let same = true
    for (const step of steps) {
      await page.evaluate(step)
      same = await page.evaluate(() => picker.sync())
    }
    assert.equal(same, kept, name)
  }

  // Counters without names tick one after another, and each is still the same one.
  await open('<div class=card>5</div><div class=card>6</div><div class=card>7</div>')
  await click('.card')
  for (const i of [1, 2, 0]) {
    await page.evaluate((i) => (document.querySelectorAll('.card')[i].textContent = String(20 + i)), i)
    assert.ok(await page.evaluate(() => picker.sync()), 'counter ' + i)
  }

  // A row without a key is drawn again under a new one.
  await open(list('Order Ivanov', 'Order Petrov'))
  await click('li')
  await page.evaluate(
    (html) => (document.querySelector('ul')!.innerHTML = html),
    '<li>Order Orlov</li><li>Order Ivanov</li><li>Order Petrov</li>',
  )
  assert.ok(await page.evaluate(() => picker.sync()), 'a row drawn again')
  assert.deepEqual(await page.evaluate(() => picker.state.choices.map(({ el }) => el.textContent)), [
    'Order Ivanov',
  ])

  /** The item that a stored selection finds on the page as it is later. */
  const restored = async (before: string, after: string, { marks = true, pick = 'button,li' } = {}) => {
    await open(before)
    await click(pick)
    return page.evaluate(
      ({ after, marks }) => {
        const saved = draft()
        if (!marks) for (const subject of saved.subjects) delete subject.mark
        picker.reset()
        document.body.innerHTML = after
        picker.invalidate()
        refs.clear(saved)
        if (!picker.restore(saved)) return
        const [{ el }] = picker.state.choices
        const item = el.closest('li,tr,.card,.swatch')!
        return [...item.parentElement!.children].indexOf(item) + ' ' + item.textContent
      },
      { after, marks },
    )
  }
  const shop = cards('Lamp', 'Chair')
  const orders = list('Order Ivanov', 'Order Petrov')
  const lamp = 'LampIn stockBuy'
  const filler = Array.from(
    { length: 30 },
    (_, i) => 'Task ' + 'abcdefghij'[i % 10] + 'xyz'[Math.floor(i / 10)],
  )
  const swatch = (colour: string) => `<button class=swatch style="background:${colour}">&nbsp;</button>`
  const numbered = (...names: string[]) =>
    `<ul>${names.map((name, i) => `<li id=row-${i}><b>${name}</b> <button>Buy</button></li>`).join('')}</ul>`
  const keyed = (attribute: string, ...rows: string[]) =>
    `<ul>${rows
      .map((row) => row.split(' | '))
      .map(([key, name]) => `<li ${attribute}=${key}><b>${name}</b> <button>Buy</button></li>`)
      .join('')}</ul>`
  const tools = (name: string, ...kinds: string[]) =>
    `<div class=card><h3>${name}</h3>${kinds.map((kind) => `<button class=${kind}></button>`).join('')}</div>`
  const people = (sign: string) =>
    `<ul>${['Ann', 'Bob'].map((name) => `<li><img alt="" src="/${name}?${sign}"><b>${name}</b> <button>Call</button></li>`).join('')}</ul>`
  const found: [name: string, before: string, after: string, expected?: string, pick?: string][] = [
    ['an unchanged page', shop, shop, '0 ' + lamp],
    [
      'a phone number in a sorted list',
      list('Call +7 900 123 45 67', 'Call +7 900 765 43 21'),
      list('Call +7 900 765 43 21', 'Call +7 900 123 45 67'),
      '1 Call +7 900 123 45 67',
    ],
    ['a new count', list('Queue 5', 'Errors 6'), list('Queue 7', 'Errors 6'), '0 Queue 7'],
    ['a product above it', shop, cards('Desk', 'Lamp', 'Chair'), '1 ' + lamp],
    ['one of two buttons', offers('Lamp', 'Chair'), offers('Chair', 'Lamp'), '1 LampBuyCompare'],
    ['a row above it', orders, list('Order Orlov', 'Order Ivanov', 'Order Petrov'), '1 Order Ivanov'],
    ['a sorted list', orders, list('Order Petrov', 'Order Ivanov'), '1 Order Ivanov'],
    ['a list that has grown from one row', list('Order Ivanov'), orders, '0 Order Ivanov'],
    ['a product that is gone', shop, cards('Desk', 'Chair')],
    ['another order in the same row', list('Order 1001', 'Order 1002'), list('Order 1002', 'Order 1003')],
    ['equal rows as before', list('Free', 'Free', 'Busy'), list('Free', 'Free', 'Away'), '0 Free'],
    ['equal rows sorted', list('Free', 'Busy', 'Free', 'Away'), list('Free', 'Away', 'Free', 'Busy')],
    ['one of equal rows is left', list('Free', 'Free', 'Busy'), list('Busy', 'Free')],
    ['one more equal row', list('Free', 'Free'), list('Free', 'Free', 'Free')],
    [
      'the price of a product in a sorted list',
      prices('Lamp | 20 € | New', 'Chair | 31 € | Paid', 'Desk | 44 € | New'),
      prices('Desk | 44 € | New', 'Chair | 31 € | Paid', 'Lamp | 20 € | New'),
      '2 Lamp20 €New',
      'p',
    ],
    [
      'the price of a product that is gone',
      prices('Lamp | 20 € | New', 'Chair | 31 € | Paid'),
      prices('Desk | 44 € | New', 'Chair | 31 € | Paid'),
      undefined,
      'p',
    ],
    [
      'the next page has an order with the same status',
      list('Order 1001 Paid', 'Order 1002 New', 'Order 1003 Sent'),
      list('Order 1004 Paid', 'Order 1005 New', 'Order 1006 Sent'),
    ],
    [
      'another order with the same status in another place',
      list('Order 1001 Paid', 'Order 1002 New', 'Order 1003 Sent'),
      list('Order 1004 New', 'Order 1005 Paid', 'Order 1006 Sent'),
    ],
    [
      'an order found alone and then others',
      list('Order 1001 Paid'),
      list('Order 1004 Paid', 'Order 1005 New'),
    ],
    [
      'an order with another status',
      table('Order 1001 | New', 'Order 1002 | Paid'),
      table('Order 1001 | Refunded', 'Order 1002 | Paid'),
      '0 Order 1001Refunded',
      'td',
    ],
    [
      'a column before the number',
      table('Lamp | 20 | 5', 'Chair | 31 | 7'),
      table('Lamp | 99 | 20 | 5', 'Chair | 98 | 31 | 7'),
      undefined,
      'td:nth-of-type(2)',
    ],
    [
      'an equal row far away, when the row itself is gone',
      list('Free', ...filler, 'Free', 'Busy'),
      list(...filler, 'Free', 'Busy'),
    ],
    [
      'rows with fields sorted',
      '<ul><li><input value=Lamp> <li><input value=Chair></ul>',
      '<ul><li><input value=Chair> <li><input value=Lamp></ul>',
    ],
    ['colours sorted', swatch('red') + swatch('blue'), swatch('blue') + swatch('red'), undefined, '.swatch'],
    [
      'colours as before',
      swatch('red') + swatch('blue'),
      swatch('red') + swatch('blue'),
      '0 \u00a0',
      '.swatch',
    ],
    [
      'a numbered table sorted',
      goods('1 | Lamp', '2 | Chair', '3 | Desk'),
      goods('1 | Desk', '2 | Chair', '3 | Lamp'),
      '2 3LampBuy',
    ],
    [
      'the next page of a numbered table',
      goods('1 | Lamp', '2 | Chair', '3 | Desk'),
      goods('1 | Rug', '2 | Vase', '3 | Sofa'),
    ],
    [
      'another failed task',
      goods('Failed | Backup', 'Done | Import', 'Done | Export'),
      goods('Failed | Cleanup', 'Done | Import', 'Done | Export'),
    ],
    [
      'another order of the same customer',
      goods('Order 1001 | Ivanov | Moscow', 'Order 1002 | Petrov | Tver'),
      goods('Order 1011 | Ivanov | Moscow', 'Order 1012 | Orlov | Kazan'),
    ],
    [
      'the first of two icons is gone',
      tools('Lamp', 'approve', 'edit') + tools('Chair', 'approve', 'edit'),
      tools('Lamp', 'edit') + tools('Chair', 'approve', 'edit'),
    ],
    [
      'a column with the same answer before it',
      table('Lamp | Yes | No', 'Chair | Yes | No'),
      table('Lamp | Yes | Yes | No', 'Chair | No | Yes | No'),
      undefined,
      'td:nth-of-type(2)',
    ],
    [
      'loads that all change',
      goods('45 % | CPU', '60 % | RAM', '70 % | Disk'),
      goods('47 % | CPU', '61 % | RAM', '72 % | Disk'),
      '0 47 %CPUBuy',
    ],
    ['pictures with a new address on every load', people('a1'), people('b2'), '0 Ann Call'],
    [
      'rows with a new long id on every load',
      keyed('id', 'row-1734959901 | Lamp', 'row-1734959902 | Chair'),
      keyed('id', 'row-1734963301 | Lamp', 'row-1734963302 | Chair'),
      '0 Lamp Buy',
    ],
    [
      'another name under a key that ends in the number of the place',
      keyed('data-id', 'b7f0 | Lamp', 'c81 | Chair'),
      keyed('data-id', 'b7f0 | Floor lamp', 'c81 | Chair'),
      '0 Floor lamp Buy',
    ],
    [
      'rows with the number of their place as the key, sorted',
      keyed('data-key', '0 | Lamp', '1 | Chair'),
      keyed('data-key', '0 | Chair', '1 | Lamp'),
    ],
    [
      'another product in the place of one whose name begins with a number',
      goods('4K monitor | New', 'Lamp | New', 'Chair | Sold'),
      goods('8 port hub | New', 'Lamp | New', 'Chair | Sold'),
    ],
    [
      'a product whose name begins with a number under another one',
      goods('4K monitor | New', 'Lamp | New', 'Chair | Sold'),
      goods('Desk | New', '4K monitor | New', 'Lamp | New', 'Chair | Sold'),
      '1 4K monitorNewBuy',
    ],
    [
      'another product with a name of one character',
      goods('灯 | New', '椅 | New', '桌 | Sold'),
      goods('床 | New', '椅 | New', '桌 | Sold'),
    ],
    [
      'another product under another long key',
      keyed('data-id', '1734959901 | Lamp', '1734959902 | Chair', '1734959903 | Desk'),
      keyed('data-id', '1734959907 | Sofa', '1734959902 | Chair', '1734959903 | Desk'),
    ],
    [
      'another name under the same long key',
      keyed('data-id', '1734959901 | Lamp', '1734959902 | Chair'),
      keyed('data-id', '1734959901 | Floor lamp', '1734959902 | Chair'),
      '0 Floor lamp Buy',
    ],
    ['rows numbered by their place sorted', numbered('Lamp', 'Chair'), numbered('Chair', 'Lamp')],
    [
      'a container with a new id on every load',
      '<div class=card id=form-1734959901><button>Save</button></div>',
      '<div class=card id=form-1734963333><button>Save</button></div>',
      '0 Save',
    ],
  ]
  for (const [name, before, after, expected, pick] of found)
    assert.equal(await restored(before, after, { pick }), expected, name)
  const paid = table('Order 1001 | Paid', 'Order 1002 | New', 'Order 1003 | New')
  const next = table('Order 1004 | Paid', 'Order 1005 | New', 'Order 1006 | New')
  assert.equal(await restored(paid, next, { pick: 'td' }), undefined, 'another order with the same status')
  /** What a note keeps to tell the item apart. */
  const kept = async (html: string) => {
    await open(html)
    await click('li')
    return page.evaluate(() => draft().subjects[0].mark)
  }
  assert.equal(await kept(orders.replace('<ul', '<ul data-private')), undefined, 'nothing of a private part')
  assert.equal(await kept(orders.replace('<ul', '<ul contenteditable')), undefined, 'nothing of a typed text')
  const phone = await kept(keyed('data-id', '79990000001 | Ann', '79990000002 | Bob'))
  assert.ok(phone && phone.key === undefined, 'no key that can be a phone number')
  // A note without marks names only the position and the label.
  assert.equal(await restored(shop, shop, { marks: false }), undefined, 'equal buttons cannot be told apart')
  assert.equal(await restored(orders, orders, { marks: false }), '0 Order Ivanov', 'a label no neighbour has')
}
