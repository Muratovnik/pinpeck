import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowed, cropArea, views } from '#src/model/shots.ts'
import { missingRefs } from '#src/model/note.ts'
import type { Shots, Subject } from '#src/model/note.ts'

test('implicit captures only deliver views still allowed by preferences', () => {
  const modes: Shots[] = ['off', 'pair', 'screen', 'close']
  for (const shot of modes)
    for (const pref of modes) {
      assert.deepEqual(
        views(allowed(shot, pref)),
        views(shot).filter((v) => views(pref).includes(v)),
      )
    }
})
test('actual close bounds include padding and honor the document or whole-object choice', () => {
  const viewport = { x: 0, y: 0, w: 300, h: 200 },
    gesture = { x: 10, y: 15, w: 170, h: 170 }
  const objects = [{ ref: 5, box: { x: 0, y: 2, w: 120, h: 48 } } as Subject]
  assert.deepEqual(cropArea(gesture, objects, false, viewport), { x: 2, y: 7, w: 186, h: 186 })
  assert.deepEqual(cropArea(gesture, objects, true, viewport), { x: 0, y: 0, w: 188, h: 193 })
  assert.deepEqual(cropArea(gesture, [], true, viewport), { x: 2, y: 7, w: 186, h: 186 })
  assert.deepEqual(missingRefs('test@12 @5 @2 @2', objects), ['@2'])
})

test('padding and whole objects cannot create a close view without a visible selection', () => {
  const viewport = { x: 0, y: 0, w: 300, h: 200 }
  const area = { x: 300, y: 20, w: 50, h: 30 }
  const objects = [{ box: { ...area, x: 280 } } as Subject]
  assert.equal(cropArea(area, objects, false, viewport), null)
  assert.equal(cropArea(area, objects, true, viewport), null)
  assert.equal(cropArea({ ...area, x: 20, h: 0 }, [], false, viewport), null)
  assert.deepEqual(cropArea({ ...area, x: 299 }, [], false, viewport), { x: 291, y: 12, w: 9, h: 46 })
})
