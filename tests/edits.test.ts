import test from 'node:test'
import assert from 'node:assert/strict'
import { directionOf, placesOf, replay, slotAt } from '#src/edits/order.ts'
import { editLines, notedEdits, type Edit } from '#src/model/edits.ts'
import type { Box } from '#src/model/geometry.ts'
import { conceal, safeText as text } from '#src/model/text.ts'

const neighbour = { tag: 'li', label: 'Ann', selector: '#ann', html: '<li id="ann">Ann</li>' }
const edits: Edit[] = [
  { ref: 1, texts: [{ part: 0, from: 'Old "name"', to: 'New\n"name"', typed: 'New\n"name" 5' }] },
  {
    ref: 2,
    styles: { width: '40px', 'padding-top': '8px' },
    move: { from: 0, to: 2, total: 3, side: 'after', neighbour },
  },
]

test('the lines of edits take one line each and leave out what the page had', () => {
  assert.deepEqual(editLines(edits), [
    String.raw`@1 · text: "New\n\"name\""`,
    '@2 · style: width: 40px; padding-top: 8px;',
    '@2 · move: place 1 → 3 of 3',
  ])
})

test('a note gets neither what was typed over personal data nor what a mask can cover', () => {
  const plain = notedEdits(edits, false, () => false)
  assert.deepEqual(plain[0], { ref: 1, texts: [{ part: 0, from: 'Old "name"', to: 'New\n"name"' }] })
  assert.deepEqual(plain[1], edits[1])
  const masked = notedEdits(edits, true, (ref) => ref === 1)
  assert.deepEqual(masked[0].texts, [{ part: 0, to: 'New\n"name"' }])
  assert.deepEqual(masked[1].move?.neighbour, { tag: 'li', label: 'li', selector: '#ann', html: '<li>' })
})

test('personal data of the page stays hidden in a text that was typed over it', () => {
  const original = 'Call +7 900 123 45 67 or write to ann@example.test'
  assert.equal(text(original), 'Call … or write to …')
  assert.equal(
    conceal('Write to ann@example.test, or call +7 900 123 45 67', original),
    'Write to …, or call …',
  )
  // A site can use the hyphen that does not break a line.
  assert.equal(text('Call 8\u2011800\u2011555\u201135\u201135'), 'Call …')
  // The user's own words are the task, also when they look like contacts.
  assert.equal(conceal('Call 8 800 555 35 35', original), 'Call 8 800 555 35 35')
})

test('an agent that repeats the moves one by one gets the shown order', () => {
  const base = [...'abcdef']
  for (const moved of ['b', 'be', 'fa', 'abc', 'cdef', 'abcdef']) {
    const items = [...moved]
    // Every third permutation is enough to put moved items first, last and beside each other.
    for (let turn = 0; turn < 6; turn++) {
      const next = base.toSorted(
        (a, b) => ((a.charCodeAt(0) * (turn + 2)) % 7) - ((b.charCodeAt(0) * (turn + 2)) % 7),
      )
      const stays = base.filter((item) => !moved.includes(item))
      let i = 0
      const order = next.map((item) => (moved.includes(item) ? item : stays[i++]))
      const places = placesOf(base, order, new Set(items))
      assert.equal(places.length, items.length)
      const list = base.slice()
      for (const { el, side, anchor } of places) {
        list.splice(list.indexOf(el), 1)
        list.splice(list.indexOf(anchor) + (side === 'after' ? 1 : 0), 0, el)
      }
      if (stays.length) assert.deepEqual(list, order, `${moved} ${turn}`)
      assert.deepEqual(
        replay(
          base,
          places.map(({ el, to }) => ({ el, to })),
        ),
        order,
      )
    }
  }
})

test('a drop goes before or after the nearest item on the axis of the list', () => {
  const row = (xs: number[], y = 0): Box[] => xs.map((x) => ({ x, y, w: 90, h: 40 }))
  const index = (boxes: Box[], x: number, y: number) => slotAt(boxes, [x, y]).index
  const across = row([0, 100, 200])
  assert.deepEqual(directionOf(across), { across: true, reversed: false })
  assert.deepEqual([index(across, 10, 20), index(across, 80, 20), index(across, 999, 20)], [0, 1, 3])
  // In a reversed row the first item stands last.
  const back = row([200, 100, 0])
  assert.deepEqual(directionOf(back), { across: true, reversed: true })
  assert.deepEqual([index(back, 290, 20), index(back, 210, 20), index(back, -9, 20)], [0, 1, 3])
  const down = [0, 50, 100].map((y) => ({ x: 0, y, w: 300, h: 40 }))
  assert.deepEqual(directionOf(down), { across: false, reversed: false })
  assert.deepEqual([index(down, 150, 5), index(down, 150, 85), index(down, 150, 999)], [0, 2, 3])
  const grid = [...row([0, 100, 200]), ...row([0, 100], 50)]
  assert.deepEqual([index(grid, 10, 70), index(grid, 180, 70)], [3, 5])
})
