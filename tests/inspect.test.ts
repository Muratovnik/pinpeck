import test from 'node:test'
import assert from 'node:assert/strict'
import { identity, analyze, describe, markdown } from '#src/inspect/index.ts'
import { bare } from '#src/inspect/source.ts'
import type { Note, Subject } from '#src/model/note.ts'
import { catalog } from '#src/pick/catalog.ts'
import { language, setLanguage } from '#src/locale/index.ts'

const box = { x: 10, y: 15, w: 100, h: 50 }
const sample: Subject = {
  ref: 3,
  label: 'Записать',
  tag: 'button',
  purpose: 'sample',
  selector: '#save',
  box,
  css: { color: 'red', padding: '8px', '--radius': '12px' },
}
const target: Subject = {
  ...sample,
  ref: 6,
  selector: '#edit',
  purpose: 'change',
  box: { ...box, x: 122.5 },
  css: { ...sample.css, color: 'blue', '--radius': '20px' },
}
const compare = (...items: Subject[]) =>
  analyze(
    items.map((subject) => ({ subject, el: {} as Element })),
    box,
    true,
  )

test('frozen styles, CSS variables and edge distances use reference order', () => {
  const { spacing, summary, rows } = compare(target, sample)
  assert.match(spacing, /@6 ↔ @3 .*12\.5 px/)
  assert.match(summary, /blue \/ red/)
  assert.deepEqual(rows.find((r) => r.name === '--radius')?.values, ['20px', '12px'])
  assert.doesNotMatch(summary, /padding|8px/)
  assert.match(compare(target, target).spacing, /overlapping/)
  assert.match(compare(sample, { ...target, box: { ...box, y: 65 } }).spacing, /0 px/)
})

test('saved styles omit root variables while live and frozen comparisons still show them', (ctx) => {
  const palette = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['--color-' + i, '#aabbcc']))
  const root = { ...palette, '--radius': '12px' }
  const page = { documentElement: {} }
  const themed = { ownerDocument: page } as unknown as Element
  const plain = { ownerDocument: page } as unknown as Element
  const styles = new Map<unknown, Record<string, string>>([
    [page.documentElement, root],
    [themed, { color: 'red', ...root, '--color-7': '#112233', '--radius': '20px', '--local': '4px' }],
    [plain, { color: 'red', ...root }],
  ])
  Object.assign(globalThis, {
    getComputedStyle: (el: unknown) => {
      const values = styles.get(el)!
      return Object.assign(Object.keys(values), { getPropertyValue: (key: string) => values[key] ?? '' })
    },
  })
  ctx.after(() => {
    Reflect.deleteProperty(globalThis, 'getComputedStyle')
  })
  const [first, second] = [plain, themed].map((el, i) => describe(el, box, i + 1, 'change', sample))
  const variables = (css = {}) => Object.entries(css).filter(([key]) => key.startsWith('--'))
  assert.deepEqual(variables(first.css), [])
  assert.deepEqual(variables(second.css), [
    ['--color-7', '#112233'],
    ['--radius', '20px'],
    ['--local', '4px'],
  ])
  const items = [
    { el: plain, subject: first },
    { el: themed, subject: second },
  ]
  const expected = [
    { name: '--color-7', values: ['#aabbcc', '#112233'] },
    { name: '--radius', values: ['12px', '20px'] },
    { name: '--local', values: ['—', '4px'] },
  ]
  const compared = (frozen: boolean, list = items) =>
    analyze(list, box, frozen).rows.filter((r) => r.name.startsWith('--'))
  assert.deepEqual(compared(false), expected)
  const reopened = structuredClone(items.map((i) => i.subject)).map((subject, i) => ({
    ...items[i],
    subject,
  }))
  assert.deepEqual(compared(true, reopened), expected)
  styles.set(page.documentElement, { '--radius': '1px' })
  styles.set(plain, {})
  assert.deepEqual(compared(true), expected)
})

test('switching languages updates measurements and Markdown while preserving note content', (ctx) => {
  const initial = language()
  ctx.after(() => setLanguage(initial))
  const note: Note = {
    id: '1',
    created: '',
    updated: '',
    resolved: false,
    page: 'https://example.org/',
    title: 'Форма',
    comment: 'Как @3',
    bounds: box,
    viewport: box,
    subjects: [sample, target],
    details: 'Изменить цвет',
    pictures: [{ url: 'data:image/png;base64,private', view: 'close', width: 10, height: 10 }],
  }
  const english = markdown(note)
  assert.match(english, /Viewport 100 × 50 px/)
  assert.match(english, /@3 · Reference · Записать/)
  assert.match(english, /@6 · Change/)
  assert.match(english, /Как @3/)
  assert.match(english, /Изменить цвет/)
  assert.doesNotMatch(english, /base64|private/)
  assert.match(compare(target, sample).summary, /Color — blue \/ red/)
  assert.match(compare(target, sample).spacing, /horizontal gap 12\.5 px/)

  setLanguage('ru')
  assert.match(compare(target, sample).summary, /Цвет — blue \/ red/)
  assert.match(compare(target, sample).spacing, /по горизонтали 12\.5 px/)
  assert.match(compare(target, target).spacing, /перекрываются/)
  const output = markdown(note)
  for (const term of [
    'https://example.org/',
    '@3 · Образец',
    '@6 · Изменить',
    '#edit',
    'Как @3',
    'Изменить цвет',
  ])
    assert.ok(output.includes(term))
  assert.doesNotMatch(output, /base64|private/)
})

test('a copied note keeps the phone numbers of the page out and the words of the user as they are', () => {
  const pagePhones = ['+7 900 123 45 67', '8 (495) 123-45-67', '8-800-555-35-35', '+7 (900) 765-43-21']
  const [a, b, c, d] = pagePhones
  const own = '+7 911 222 33 44'
  const neighbour = { tag: 'li', label: 'Row ' + d, selector: '#row', html: '<li id="row">' }
  const state = {
    title: 'Contacts ' + a,
    comment: 'Replace with ' + own,
    bounds: box,
    viewport: box,
    subjects: [{ ...sample, label: 'Call ' + b }],
    details: '@3 · text: ' + JSON.stringify(own),
    pictures: [],
  }
  const note: Note = {
    ...state,
    id: '1',
    created: '',
    updated: '',
    resolved: false,
    page: 'https://example.org/',
    moments: [
      {
        ...state,
        steps: [{ kind: 'click', tag: 'button', label: 'Call ' + c }],
        changes: [{ what: 'gone', tag: 'p', label: 'Ask ' + d, selector: 'p', box }],
        edits: [{ ref: 3, move: { from: 0, to: 1, total: 2, side: 'after', neighbour } }],
      },
    ],
  }
  const saved = structuredClone(note)
  const output = markdown(note)
  for (const phone of pagePhones) assert.ok(!output.includes(phone), phone)
  for (const text of ['# Contacts …', '· Call … (button) ·', 'button «Call …»', 'p «Ask …»'])
    assert.ok(output.includes(text), text)
  assert.equal(output.split(own).length - 1, 4)
  // The label as it was finds the element on the page.
  assert.deepEqual(note, saved)
})

test('nested private heading text stays out of selected ancestor labels', (ctx) => {
  Object.assign(globalThis, { CSS: { escape: (v: string) => v } })
  ctx.after(() => {
    Reflect.deleteProperty(globalThis, 'CSS')
  })
  const heading = {
    closest: () => null,
    childNodes: [
      { nodeType: 3, textContent: 'Public ' },
      {
        nodeType: 1,
        matches: (selector: string) => selector.includes('[data-private]'),
        childNodes: [{ nodeType: 3, textContent: 'Secret' }],
      },
    ],
  }
  const ancestor = {
    localName: 'div',
    childNodes: [],
    getAttribute: () => null,
    closest: () => null,
    querySelector: () => heading,
  }
  assert.equal(identity(ancestor as unknown as Element).label, 'Public')
})

type Attributes = Record<string, string>
function element(localName: string, attributes: Attributes, parentElement: Element | null = null): Element {
  const el = {
    localName,
    parentElement,
    childNodes: [],
    children: [],
    ownerDocument: { querySelectorAll: () => [] },
    getAttribute: (name: string) => attributes[name] ?? null,
    querySelector: () => null,
    matches: (selector: string) => selector.split(',').includes(localName),
    closest(selector: string): unknown {
      const matches = selector.split(',').some((part) => {
        const name = /^\[([\w-]+)\]$/.exec(part)?.[1]
        return name ? name in attributes : part === localName
      })
      return matches ? el : (parentElement?.closest(selector) ?? null)
    },
  }
  return el as unknown as Element
}

test('a link is named by its words, not by the arrow next to them', () => {
  const text = (textContent: string) => ({ nodeType: 3, textContent })
  const words = { nodeType: 1, matches: () => false, childNodes: [text('View trail')] }
  const secret = { nodeType: 1, matches: () => true, childNodes: [text('Secret')] }
  const named = (tag: string, ...childNodes: object[]) =>
    identity(Object.assign(element(tag, {}), { childNodes }) as Element, () => '').label
  assert.equal(named('a', words, text(' →')), 'View trail →')
  assert.equal(named('a', secret, text(' →')), '→')
  assert.equal(named('span', words, text(' →')), '→')
  assert.equal(named('span', text('→ '), text('Next')), 'Next')
})

test('source data finds an element without carrying field values or link secrets', (ctx) => {
  Object.assign(globalThis, { CSS: { escape: (v: string) => v } })
  ctx.after(() => {
    Reflect.deleteProperty(globalThis, 'CSS')
  })
  const read = (el: Element) => identity(el).source!
  // A saved note finds its element by the exact label, so this one is hidden only from an agent.
  assert.equal(identity(element('a', { title: 'Call +7 900 123-45-67' })).label, 'Call +7 900 123-45-67')
  const form = element('form', { 'data-testid': 'checkout' })
  assert.deepEqual(read(element('button', { class: 'btn  btn-primary\n md:p-2', type: 'submit' }, form)), {
    html: '<button type="submit" class="btn btn-primary md:p-2">',
    testId: 'checkout',
  })
  assert.deepEqual(read(element('img', { alt: 'Mirror "Lake" & hills', src: '/img/lake.webp' })), {
    html: '<img alt="Mirror &quot;Lake&quot; & hills" src="/img/lake.webp">',
  })

  const card = element('ul', { class: 'card' }, form)
  assert.deepEqual(read(element('li', {}, element('div', {}, card))), {
    html: '<li>',
    parent: '<ul class="card">',
    testId: 'checkout',
  })

  const typed = 'HUNTER-typed'
  const values = {
    value: typed,
    title: typed,
    'aria-label': typed,
    style: `--v: '${typed}'`,
    'data-value': typed,
    checked: '',
  }
  const editable = element('div', { contenteditable: 'true', class: 'editor', placeholder: typed, ...values })
  for (const [el, html] of [
    [
      element('input', { type: 'password', name: 'pin', placeholder: 'PIN', ...values }),
      '<input type="password" name="pin" placeholder="PIN">',
    ],
    [element('input', { type: 'hidden', name: 'csrf', ...values }), '<input type="hidden" name="csrf">'],
    [element('textarea', { class: 'note', ...values }), '<textarea class="note">'],
    [element('option', values, element('select', { class: 's', ...values })), '<option>'],
    [editable, '<div class="editor">'],
    [element('img', { alt: typed, src: '/' + typed, class: 'pic' }, editable), '<img class="pic">'],
    [element('a', { href: '/' + typed, title: typed }, element('p', { 'data-private': '' })), '<a>'],
    [element('i', { title: typed }, element('p', { 'data-sensitive': '' })), '<i>'],
  ] as const) {
    assert.equal(read(el).html, html)
    const subject = { ...sample, ...identity(el) }
    assert.ok(!JSON.stringify(subject).includes(typed), html)
  }

  for (const [href, expected] of [
    ['/trails?sort=name&token=abc#top', '/trails?sort=…&token=…#top'],
    ['?eyJhbGciOiJIUzI1NiJ9', '?…'],
    ['https://ann:pw@example.org/a', 'https://…/a'],
    ['https://3f2a9c1be07d4456.example.org:43317/a', 'https://….example.org:43317/a'],
    ['https://example.org/reset/f3A9kQ2z/next', 'https://example.org/reset/…/next'],
    ['/cb#access_token=abc', '/cb#…'],
    ['/orders/1234567/edit', '/orders/…/edit'],
    ['/s/3f2a9c1be07d4456', '/s/…'],
    ['/call/8-900-123-45-67', '/call/…'],
    ['/call/%2B7%20900%20123%2045%2067', '/call/%…'],
    ['/blog/2026-12-25-lake', '/blog/2026-12-25-lake'],
    ['mailto:ann@example.org', 'mailto:…'],
    ['javascript:run("abc")', 'javascript:…'],
    ['data:text/plain,abc', 'data:…'],
    ['/trails/mirror-lake.html', '/trails/mirror-lake.html'],
    ['/en-US/docs/v2/es6?tab=code', '/en-US/docs/v2/es6?tab=…'],
    ['/assets/logo-BxK9a2.png', '/assets/logo-….png'],
    ['/rooms/x7Kp2', '/rooms/…'],
    ['/rooms/KQXZPT', '/rooms/…'],
    ['/invite/qwhale', '/invite/…'],
    ['https://example.org/r/lake', 'https://example.org/r/…'],
    ['#/rooms/x7Kp2/edit', '#/rooms/…/edit'],
  ])
    assert.equal(read(element('a', { href })).html, `<a href="${expected}">`)
  for (const [title, expected] of [
    ['Write to ann@example.org today', 'Write to … today'],
    ['Call +7 900 123-45-67', 'Call …'],
    ['Call 8–900–123–45–67', 'Call …'],
    ['Order 1234567', 'Order …'],
    ['See https://example.org/?t=abc', 'See …'],
    ['Удалить черновик', 'Удалить черновик'],
  ])
    assert.equal(read(element('span', { title })).html, `<span title="${expected}">`)

  // A mask takes away what it can cover and leaves what names the element in the code.
  const link = element('a', { class: 'user', href: '/people/ann', title: 'Ann > "Bob"', 'aria-label': 'Ann' })
  const { html } = read(link)
  assert.deepEqual(bare({ html: html + 'Ann</a>', parent: '<p id="x" title="Ann">', files: ['src/A.vue'] }), {
    html: '<a class="user">',
    parent: '<p id="x">',
    files: ['src/A.vue'],
  })

  const output = markdown({
    id: '1',
    created: '',
    updated: '',
    resolved: false,
    page: 'https://example.org/',
    title: '',
    comment: '',
    bounds: box,
    viewport: box,
    subjects: [{ ...sample, source: { html: '<b>', parent: '<p class="btn">', testId: 'checkout' } }],
    details: '',
    pictures: [],
  })
  assert.match(output, /HTML: `<p class="btn"><b>` · test id: `checkout`/)
})

test('child picked first still follows parent in comparison order', (ctx) => {
  const parent = {} as Element
  const child = { parentElement: parent } as Element
  Object.assign(globalThis, {
    document: { querySelectorAll: (s: string) => [s === sample.selector ? parent : child] },
  })
  ctx.after(() => {
    Reflect.deleteProperty(globalThis, 'document')
  })
  const refs = catalog()
  refs.clear({ subjects: [target, sample], bounds: box, outlines: [] })
  const tree = refs.rebuild([child, parent].map((el) => ({ el, box, active: true })))
  assert.deepEqual(
    tree.map((r) => r.ref),
    [3, 6],
  )
  assert.deepEqual(
    refs.subjects().map((r) => r.ref),
    [3, 6],
  )
  assert.equal(refs.subjects()[1].parent, 3)
  refs.rebuild([
    { el: child, box, active: true },
    { el: parent, box, active: false },
  ])
  assert.equal(refs.subjects()[0].parent, undefined)
  Object.assign(parent, {
    getAttribute: () => 'Group',
    getBoundingClientRect: () => ({ ...box, width: box.w, height: box.h }),
  })
  assert.equal(refs.rebuild([{ el: child, box, active: true }])[0].branch, true)
  assert.equal(refs.subjects()[0].parent, undefined)
})
