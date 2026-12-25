import assert from 'node:assert/strict'
import test from 'node:test'
import { card, fragment, kiwi, packedSchema } from '#scripts/figma-fragment.ts'
import { hasLayers, readLayers } from '#src/layers/clipboard.ts'
import { decode } from '#src/layers/kiwi.ts'
import { outline } from '#src/layers/outline.ts'
import { MAX_LAYERS_TEXT } from '#src/model/files.ts'

test('the schema that comes with the data is read the way the reference decoder reads it', () => {
  const bytes = kiwi.encodeMessage(card)
  assert.deepEqual(
    JSON.stringify(decode(packedSchema, bytes, 'Message'), (_, value) =>
      typeof value === 'bigint' ? String(value) : value,
    ),
    JSON.stringify(kiwi.decodeMessage(bytes), (_, value) =>
      typeof value === 'bigint' ? String(value) : value,
    ),
  )
})

test('a copied fragment becomes an indented list with its layout, colors and components', async () => {
  for (const compression of ['zstd', 'deflate'] as const) {
    const html = fragment(card, compression)
    assert.ok(hasLayers(html))
    const { name, layers, count, total } = await readLayers(html)
    assert.equal(name, 'Route card')
    assert.deepEqual([count, total], [12, 12])
    assert.equal(
      layers,
      `- Route card [frame] 360 × 200 hug · column gap 12 padding 16 · fill #FFFFFF · variables stack-spacing = space/md
  - Description [text] 328 fill × 20 hug · "Вдоль берега, 6 км" · Inter Regular 14/20 · #6B7280 · "6 км" in Inter Bold 14/20
  - Tags [frame] 328 fill × 56 hug · row wrap gap 8 between lines 4
    - [text] 22 hug × 16 hug · "Лес" · Inter Regular 12/16 · color/primary #2F6FED
  - Actions [frame] 328 fill × 40 hug · row gap 8
    - Button [instance of Button / Variant=Primary, Label="Открыть маршрут"] 208 fill × 40 hug
    - Button [instance of Button / Variant=Secondary, Label="Сохранить"] 112 hug × 40 hug · radius 20
      - Label [changed here] Inter Semi Bold 16/20
  - Hidden note [text] hidden

Components
- Button / Variant=Primary [component] 83 hug × 40 hug · row gap 8 padding 10 16 justify center align center · fill color/primary #2F6FED · radius 8
  - Label [text] 51 hug × 20 hug · "Кнопка" · Inter Semi Bold 14/20 · #FFFFFF · text from property "Label"
- Button / Variant=Secondary [component] 83 hug × 40 hug · row gap 8 padding 10 16 justify center align center · border 1 inside color/primary #2F6FED · radius 8
  - Label [text] 51 hug × 20 hug · "Кнопка" · Inter Semi Bold 14/20 · color/primary #2F6FED · text from property "Label"`,
    )
  }
})

test('a fragment that does not fit says how much is missing and keeps the order', () => {
  const [, page, , , frame] = card.nodeChanges
  const rows = Array.from({ length: 3000 }, (_, i) => ({
    guid: { sessionID: 2, localID: i },
    parentIndex: { guid: frame.guid, position: String(i).padStart(5, '0') },
    type: 'FRAME',
    name: 'Row ' + i,
    size: { x: 10, y: 10 },
  }))
  const { layers, count, total } = outline({ nodeChanges: [page, frame, ...rows] })
  assert.equal(total, 3001)
  assert.ok(count > 200 && count < total)
  assert.ok(layers.length <= MAX_LAYERS_TEXT)
  const lines = layers.split('\n')
  assert.match(lines[count - 1], new RegExp(`^  - Row ${count - 2} `))
  assert.equal(lines[count], `… ${total - count} more layers did not fit`)
})

test('frames copied together all name the attachment', () => {
  const [, page, , , frame] = card.nodeChanges
  const second = {
    ...frame,
    guid: { sessionID: 2, localID: 1 },
    parentIndex: { guid: page.guid, position: '"' },
    name: 'Button',
  }
  assert.equal(outline({ nodeChanges: [page, second, frame] }).name, 'Route card, Button')
})

test('damaged data and another format are refused', async () => {
  const html = fragment(card)
  const data = html.slice(html.indexOf('(figma)') + 7, html.indexOf('(/figma)'))
  for (const wrong of [
    data.slice(0, data.length / 2),
    Buffer.from('fig-jam.' + 'x'.repeat(40)).toString('base64'),
    '%%%',
    '',
  ])
    await assert.rejects(readLayers(html.replace(data, () => wrong)))
  await assert.rejects(readLayers(fragment({ nodeChanges: [] })))
  assert.ok(!hasLayers('<b>(figma)</b>'))
})
