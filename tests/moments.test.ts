import assert from 'node:assert/strict'
import test from 'node:test'
import { joined, without, type Frame } from '#src/editor/series.ts'
import { add, MAX_STEPS } from '#src/editor/steps.ts'
import { compare } from '#src/inspect/compare.ts'
import { cover, type Item, type Survey } from '#src/inspect/survey.ts'
import { maybeMasked, momentsOf, nextRef, unnamed } from '#src/model/moments.ts'
import type { Moment, Step } from '#src/model/note.ts'
import { moment as shown, note } from './browser.ts'

const viewport = { x: 0, y: 0, w: 1000, h: 800 }
type Part = Partial<Omit<Item, 'box' | 'classes'>> & { at?: number[]; cls?: string; in?: object }

/** `in` is the element around this one, and `at` is x, y, width and height. */
function page(...parts: Part[]): Survey {
  const items: Item[] = []
  for (const { at: [x, y, w, h] = [0, 0, 100, 20], cls = '', in: around, ...part } of parts)
    items.push({
      el: {},
      parent: items.findIndex(({ el }) => el === around),
      tag: 'div',
      nth: 1,
      id: '',
      classes: cls ? cls.split(' ') : [],
      text: '',
      title: '',
      states: {},
      box: { x, y, w, h },
      ...part,
    })
  return { items, viewport }
}
const changes = (before: Survey, after: Survey) => compare(before, after, () => 'now').changes!

const [main, card, heading, aside, words, line] = Array.from({ length: 6 }, () => ({}))

test('one switch of a page names what went, what is new and what is different', () => {
  const before = page(
    { el: main, tag: 'main', at: [0, 0, 900, 700] },
    { el: card, in: main, tag: 'section', cls: 'card', at: [20, 20, 600, 300], ref: 1 },
    { el: heading, in: card, tag: 'h2', text: 'Which color?', at: [30, 30, 500, 30] },
    { el: aside, in: card, tag: 'aside', cls: 'terms', at: [430, 80, 180, 200] },
    { el: words, in: aside, tag: 'h3', text: 'Terms', at: [440, 90, 100, 20] },
    { el: line, in: main, tag: 'p', text: 'Question 1 of 2', at: [120, 340, 200, 20] },
  )
  // The framework drew the heading anew.
  const after = page(
    { el: main, tag: 'main', at: [0, 0, 900, 700] },
    { el: card, in: main, tag: 'section', cls: 'card wide', at: [20, 20, 800, 300], ref: 1 },
    { in: card, tag: 'h2', text: 'How long?', at: [30, 30, 700, 30] },
    { el: line, in: main, tag: 'p', text: 'Question 2 of 2', at: [20, 340, 200, 20] },
    { in: main, tag: 'button', text: 'Back', at: [20, 400, 80, 30] },
  )
  assert.deepEqual(changes(before, after), [
    {
      what: 'gone',
      tag: 'aside',
      label: 'Terms',
      selector: 'now aside.terms',
      box: { x: 430, y: 80, w: 180, h: 200 },
    },
    {
      what: 'changed',
      ref: 1,
      tag: 'section',
      label: 'How long?',
      selector: 'now',
      box: { x: 20, y: 20, w: 800, h: 300 },
      attributes: 'class: +wide',
    },
    {
      what: 'changed',
      tag: 'h2',
      label: 'How long?',
      selector: 'now',
      box: { x: 30, y: 30, w: 700, h: 30 },
      text: { from: 'Which color?', to: 'How long?' },
    },
    {
      what: 'changed',
      tag: 'p',
      label: 'Question 2 of 2',
      selector: 'now',
      box: { x: 20, y: 340, w: 200, h: 20 },
      moved: [-100, 0],
      text: { from: 'Question 1 of 2', to: 'Question 2 of 2' },
    },
    {
      what: 'appeared',
      tag: 'button',
      label: 'Back',
      selector: 'now',
      box: { x: 20, y: 400, w: 80, h: 30 },
    },
  ])
  assert.deepEqual(changes(before, before), [])
  // A component of the page can put anything in its state.
  const chosen = (state: string) => page({ el: main, states: { 'data-state': state } })
  assert.equal(changes(chosen('closed'), chosen('+7 900 123 45 67'))[0].attributes, 'data-state: closed → …')
})

test('elements that move or come together are one change, and what nobody saw is none', () => {
  const rows = Array.from({ length: 6 }, () => ({}))
  const list = (top: number, extra: Part[] = []) =>
    page(
      { el: main, at: [0, 0, 900, 5000] },
      ...rows.map((el, i) => ({ el, in: main, tag: 'li', nth: i + 1, at: [0, top + i * 30, 300, 30] })),
      ...extra,
    )
  const [moved, ...others] = changes(list(0), list(50))
  assert.equal(others.length, 0)
  assert.deepEqual([moved.moved, moved.more], [[0, 50], 5])

  const fresh = (y: number) =>
    Array.from({ length: 5 }, (_, i) => ({ in: main, tag: 'p', nth: i + 1, at: [400, y + i * 30, 100, 20] }))
  const [appeared, ...rest] = changes(list(0), list(0, fresh(0)))
  assert.equal(rest.length, 0)
  assert.deepEqual([appeared.what, appeared.more], ['appeared', 4])
  assert.deepEqual(changes(list(0), list(0, fresh(2000))), [])
})

test('a name under a mask of either page is not told by what changed', () => {
  const [name, other] = [{}, {}]
  const mask = [{ x: 0, y: 0, w: 50, h: 10 }]
  const first = page(
    { el: main, at: [0, 100, 900, 600] },
    { el: name, tag: 'b', text: 'Ann', at: [0, 0, 100, 20] },
    { el: other, tag: 'i', text: 'Bob', at: [0, 5, 100, 20] },
  )
  const second = page(
    { el: main, at: [0, 100, 900, 600] },
    // It has left the place of the mask.
    { el: name, tag: 'b', text: 'Ann, 2', at: [0, 200, 100, 20] },
  )
  const told = changes(cover(first, mask), second)
  assert.deepEqual(
    told.map(({ what, label, text }) => [what, label, text]),
    [
      ['gone', 'i', undefined],
      ['changed', 'b', { from: '…', to: '…' }],
    ],
  )
  assert.doesNotMatch(JSON.stringify(changes(first, cover(second, [{ x: 0, y: 200, w: 9, h: 9 }]))), /Ann/)
  // The page itself is not changed by a comparison.
  assert.match(JSON.stringify(changes(first, second)), /Ann.*Bob|Bob.*Ann/)
})

test('a moment from storage counts as masked unless its marks say that it was not', () => {
  const [subject] = note('one').subjects
  const mark = { text: 1, names: [], forms: [], values: [], shared: [], others: [], up: 0 }
  assert.ok(maybeMasked(moment('')))
  assert.ok(maybeMasked(moment('', { subjects: [] })))
  assert.ok(!maybeMasked(moment('', { subjects: [{ ...subject, mark }] })))
  assert.ok(!maybeMasked(moment('', { pictures: [] })))
})

test('a long list of changes keeps the telling ones and counts the rest', () => {
  const parts = Array.from({ length: 60 }, () => ({}))
  const grid = (step: number, text: string) =>
    page(
      { el: main, at: [0, 0, 900, 700] },
      ...parts.map((el, i) => ({
        el,
        in: main,
        nth: i + 1,
        at: [i * (10 + step), 0, 10, 10],
        text: i === 59 ? text : 'same',
      })),
    )
  const { changes: listed, unlisted } = compare(grid(0, 'old'), grid(5, 'new'), () => 'now')
  assert.equal(listed![0].text?.to, 'new')
  assert.equal(listed!.length + unlisted!, 59)
  assert.ok(unlisted)
})

const moment = (comment: string, change: Partial<Moment> = {}): Moment => ({
  ...shown(note('one')),
  comment,
  ...change,
})
const click = (label: string, change: Partial<Step> = {}): Step => ({
  kind: 'click',
  tag: 'button',
  label,
  selector: '#' + label,
  ...change,
})

test('a repeated action is one step, and only the last steps stay', () => {
  const collect = (all: Step[]) => all.reduce<Step[]>((steps, step) => add(steps, step), [])
  const input: Step = { kind: 'input', selector: '#q' }
  assert.deepEqual(collect([click('a'), click('a'), click('b'), input, input]), [
    click('a', { times: 2 }),
    click('b'),
    input,
  ])
  // A search field that puts every letter into the address.
  const address: Step = { kind: 'address', value: 'https://example.test/?q=…' }
  const typing = [click('a'), input, address, input, address, input, address]
  assert.deepEqual(collect(typing), [click('a'), input, address])
  const next = { ...address, value: 'https://example.test/next' }
  assert.deepEqual(collect([address, next, click('a'), address]), [next, click('a'), address])
  const many = collect(Array.from({ length: MAX_STEPS + 5 }, (_, i) => click('n' + i)))
  assert.equal(many.length, MAX_STEPS)
  assert.equal(many.at(-1)!.label, 'n' + (MAX_STEPS + 4))
})

test('a removed moment leaves its steps to the next one, which differs from the one before both', () => {
  const [start, middle, end] = [page(), page(), page()]
  const frames: Frame[] = [
    { moment: moment('first'), after: start },
    { moment: moment('second', { steps: [click('a')], changes: [] }), before: start, after: middle },
    {
      moment: moment('third', { steps: [click('b')], changes: [], unlisted: 3 }),
      before: middle,
      after: end,
    },
  ]
  const compared: Survey[][] = []
  const difference = (...pair: [Survey, Survey]) => {
    compared.push(pair)
    return { changes: [] }
  }
  const shorter = without(frames, 1, difference)
  assert.deepEqual(
    shorter.map((frame) => frame.moment),
    [moment('first'), moment('third', { steps: [click('a'), click('b')], changes: [] })],
  )
  assert.equal(compared.length, 1)
  assert.ok(compared[0][0] === start && compared[0][1] === end)

  // The page of a note opened again is not known any more, so its changes are not either.
  const reopened = frames.map((frame) => ({ moment: frame.moment }))
  assert.equal(without(reopened, 1, difference)[1].moment.changes, undefined)
  const [lead] = without(frames, 0, difference)
  assert.deepEqual(lead, { ...frames[1], before: undefined, moment: moment('second') })
  assert.deepEqual(without(frames, 2, difference), frames.slice(0, 2))
  assert.equal(compared.length, 1)
})

test('a note is its first moment with the later ones beside it', () => {
  const later = moment('second', { steps: [click('a')], subjects: [{ ...note('one').subjects[0], ref: 4 }] })
  const saved = { ...note('one'), moments: [later] }
  const moments = momentsOf(saved)
  assert.deepEqual(
    moments.map(({ comment }) => comment),
    ['first', 'second'],
  )
  assert.equal(nextRef(moments), 5)
  assert.deepEqual(JSON.parse(JSON.stringify({ ...note('one'), ...joined(moments) })), saved)
  const alone = joined([later])
  assert.ok(!('moments' in alone) && !('steps' in alone))
})

test('what a mask covers has no name in the steps and changes', () => {
  const box = { x: 100, y: 0, w: 50, h: 20 }
  const change = { what: 'changed', tag: 'td', selector: 'td', label: 'Salary', box } as const
  const open = moment('', {
    steps: [click('secret', { box }), click('open', { box: { ...box, y: 300 } })],
    changes: [
      { ...change, text: { from: '1', to: '2' } },
      // Before the steps it was under the mask.
      { ...change, box: { ...box, y: 300 }, moved: [0, 300] },
      { ...change, box: { ...box, y: 300 } },
    ],
  })
  const { steps, changes } = unnamed(open, [{ x: 90, y: 0, w: 20, h: 40 }])
  assert.deepEqual(
    steps!.map(({ label }) => label),
    ['button', 'open'],
  )
  assert.deepEqual(
    changes!.map(({ label }) => label),
    ['td', 'td', 'Salary'],
  )
  assert.deepEqual(changes![0].text, { from: '…', to: '…' })
  assert.deepEqual(unnamed(open, []), open)
})
