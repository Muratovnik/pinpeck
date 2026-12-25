import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commentPosition } from '#src/ui/position.ts'

const viewport = { x: 0, y: 0, w: 1344, h: 715 }
const panel = { x: 972, y: 0, w: 372, h: viewport.h }

test('point comments stay beside the pin even when the panel has more room', () => {
  const pin = { x: 154, y: 177, w: 0, h: 0 }
  for (const height of [39, 196]) {
    const target = { x: 50, y: pin.y - height / 2, w: 208, h: height }
    const box = commentPosition(pin, panel, viewport, 320, 124, target)
    const dx = Math.max(box.x - pin.x, pin.x - box.x - box.w, 0)
    const dy = Math.max(box.y - pin.y, pin.y - box.y - box.h, 0)
    assert.ok(Math.hypot(dx, dy) <= 40)
    if (height === 39) assert.ok(box.y > target.y + height + 8 || box.y + box.h < target.y - 8)
  }
})

test('comment placement leaves room for the editor and handles on either side', () => {
  for (const left of [0, panel.x]) {
    const target = { x: left ? 60 : 520, y: 120, w: 410, h: 250 }
    const box = commentPosition(target, { ...panel, x: left }, viewport, 320, 124, target)
    assert.ok(left ? box.x + box.w <= left : box.x >= panel.w)
    assert.ok(box.x > target.x + target.w + 8 || box.y > target.y + target.h + 8)
    assert.ok(box.x + box.w <= viewport.w && box.y + box.h <= viewport.h)
  }
})
