import test from 'node:test'
import assert from 'node:assert/strict'
import { clip } from '#src/model/geometry.ts'
import { views } from '#src/model/shots.ts'
import {
  captureBounds,
  commentMark,
  commentNumber,
  initial,
  path,
  pixelCrop,
  projected,
  savedPins,
  summary,
  visible,
  type Mark,
} from '#src/studio/model.ts'

const source = { ref: 7, box: { x: 10, y: 15, w: 40, h: 60 } }
const style = { color: '#000000', width: 1, alpha: 1 }
const copy: Mark = { ...style, kind: 'copy', source, scope: 'close', x: 110, y: 215, w: 80, h: 30 }
const mask: Mark = { ...style, kind: 'mask', scope: 'both', x: 0, y: 30, w: 30, h: 90 }

test('masks remain above marks in both views and independent of layer visibility', () => {
  const state = { ...initial(), marks: [mask, copy] }
  assert.deepEqual(visible(state, 'screen'), { marks: [], masks: [mask] })
  assert.deepEqual(visible(state, 'close'), { marks: [copy], masks: [mask] })
  state.layers.marks = false
  assert.deepEqual(visible(state, 'close'), { marks: [], masks: [mask] })
  assert.equal(summary(state, [source], 'pair'), '')
})

test('intersections project through nonuniform fragment resizing and clip at the source', () => {
  assert.deepEqual(projected(copy, [mask]), [{ x: 110, y: 222.5, w: 40, h: 22.5 }])
  assert.deepEqual(projected(copy, [source.box]), [{ x: 110, y: 215, w: 80, h: 30 }])
  assert.deepEqual(projected(copy, [{ ...mask, x: 50 }]), [])
  assert.equal(clip(mask, { ...mask, y: 120 }), null)
})

test('arrow references respect direction, nested targets, scope and resizing', () => {
  const arrow: Mark = { ...style, kind: 'arrow', scope: 'both', ...path([100, 50, 20, 50]) }
  const targets = [{ ref: 1, box: { x: 0, y: 0, w: 150, h: 100 } }, source]
  const state = { ...initial(), marks: [copy, arrow] }
  assert.equal(summary(state, targets, 'pair'), 'Offset of @7 along X, Y: 100, 200 px\n@1 → @7')
  arrow.w = 180
  assert.equal(summary(state, targets, 'screen'), '(200, 50) → @7')
  assert.equal(summary(state, targets, 'off'), '')
  assert.deepEqual(views('pair'), ['close', 'screen'])
})

test('freehand path retains points and stays finite for vertical strokes', () => {
  assert.deepEqual(path([10, 20, 10, 30, 10, 10]), {
    x: 10,
    y: 10,
    w: 1,
    h: 20,
    points: [0, 0.5, 0, 1, 0, 0],
  })
})

test('numbered comments follow their view, crop and drawing visibility', () => {
  const pin: Mark = {
    ...style,
    kind: 'comment',
    x: 25,
    y: 30,
    w: 1,
    h: 1,
    number: 2,
    scope: 'close',
    text: 'More space',
  }
  const state = { ...initial(), marks: [pin], custom: source.box }
  assert.equal(commentNumber(state), 3)
  assert.match(summary(state, [source], 'pair'), /#2 .*@7 .*More space/)
  assert.equal(summary(state, [source], 'screen'), '')
  state.custom = { ...source.box, x: 26 }
  assert.equal(summary(state, [source], 'pair'), '')
  assert.deepEqual(visible(state, 'close', state.custom).marks, [])
  pin.scope = 'both'
  assert.match(summary(state, [], 'pair'), /#2 .*\(25, 30\) .*More space/)
  state.layers.marks = false
  assert.equal(summary(state, [], 'pair'), '')
})

test('fractional crops keep the exported pixel grid across paired pin edits', () => {
  const frame = { x: 0, y: 0, w: 200, h: 150 }
  const crop = { x: 10.4, y: 4.8, w: 100, h: 50 }
  const pin = { number: 1, scope: 'both' as const, text: 'a', x: 14.6, y: 15 }
  const state = { ...initial(), marks: [commentMark(pin), commentMark({ ...pin, number: 2, x: 82.2 })] }
  const pixels = { width: 200, height: 150 }
  const close = pixelCrop(pixels, frame, crop, state)
  assert.deepEqual(close.area, { x: 10, y: 5, w: 100, h: 50 })
  assert.equal(Math.round(pin.x - close.area.x), 5)
  state.marks[0].text = 'edited'
  assert.deepEqual(pixelCrop(close, close.area, close.area, state).area, close.area)
  assert.deepEqual(pixelCrop(pixels, frame, frame, state).area, frame)

  const edge = { ...pin, x: 110.39, y: crop.y }
  const outside = { ...pin, number: 2, x: 110.5 }
  state.marks = [commentMark(edge), commentMark(outside)]
  assert.deepEqual(pixelCrop(pixels, frame, crop, state).area, { x: 10, y: 4, w: 101, h: 51 })
  assert.deepEqual(savedPins(state, 'pair', crop), [edge, { ...outside, scope: 'screen' }])
  const retina = pixelCrop({ width: 400, height: 300 }, frame, crop, state)
  assert.deepEqual(retina.area, { x: 10.5, y: 4.5, w: 100, h: 50.5 })
  assert.deepEqual([retina.width, retina.height], [200, 101])
})

test('stored pins keep screenshot coordinates and only the views actually exported', () => {
  const inside = { number: 3, x: 12.25, y: 18.75, text: 'Line one\nLine two', scope: 'both' as const }
  const outside = { ...inside, number: 4, x: 50 }
  const state = { ...initial(), marks: [mask, commentMark(inside), commentMark(outside)] }
  const pins = savedPins(state, 'pair', source.box)
  assert.deepEqual(pins, [inside, { ...outside, scope: 'screen' }])
  const restored = { ...initial(), marks: pins.map(commentMark) }
  assert.deepEqual(savedPins(restored, 'pair', source.box), pins)
  assert.equal(commentNumber(restored), 5)
  assert.equal(
    commentNumber(restored, 'Comment #5 · Detail · (2, 4) — A\nКомментарий #8 · Экран · @2 — B'),
    9,
  )
  assert.deepEqual(savedPins(state, 'close', source.box), [{ ...inside, scope: 'close' }])
  state.layers.marks = false
  assert.deepEqual(savedPins(state, 'pair', source.box), [])
})

test('the recordings follow a paired comment through cropping, hiding and removal', () => {
  const audio = { mimeType: 'audio/webm' as const, data: 'private' }
  const moreAudio = [{ ...audio, data: 'second' }]
  const pin = { number: 7, x: 25, y: 30, scope: 'both' as const, text: '', audio, moreAudio }
  const mark = commentMark(pin)
  const state = { ...initial(), marks: [mark], custom: source.box }
  assert.deepEqual(savedPins(state, 'pair', source.box), [pin])
  const details = summary(state, [], 'pair')
  assert.match(details, /#7 .*\(25, 30\) — .+/)
  assert.ok(!details.includes(audio.data))
  state.layers.marks = false
  assert.deepEqual(savedPins(state, 'pair', source.box), [])
  assert.equal(summary(state, [], 'pair'), '')
  state.layers.marks = true
  mark.x = 55
  mark.text = 'moved'
  assert.deepEqual(savedPins(state, 'pair', source.box), [{ ...pin, x: 55, text: 'moved', scope: 'screen' }])
  delete mark.audio
  delete mark.moreAudio
  assert.deepEqual(savedPins(state, 'pair', source.box), [
    { number: 7, x: 55, y: 30, text: 'moved', scope: 'screen' },
  ])
  mark.text = ''
  assert.deepEqual(savedPins(state, 'pair', source.box), [])
  assert.equal(summary(state, [], 'pair'), '')
})

test('a missing or empty detail blocks both outputs of a pair without changing screen-only bounds', () => {
  const viewport = { x: 0, y: 0, w: 200, h: 150 }
  for (const box of [
    null,
    { ...source.box, w: 0 },
    { ...source.box, y: 150 },
    { ...source.box, w: Infinity },
  ]) {
    assert.equal(captureBounds('close', box, viewport), null)
    assert.equal(captureBounds('pair', box, viewport), null)
    assert.deepEqual(captureBounds('screen', box, viewport), viewport)
  }
  assert.deepEqual(captureBounds('pair', source.box, viewport), source.box)
  assert.equal(captureBounds('off', source.box, viewport), null)
})
