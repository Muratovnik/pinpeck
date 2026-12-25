import test from 'node:test'
import assert from 'node:assert/strict'
import K from 'konva'
import { commentBubble, commentMarker } from '#src/ui/comment-marker.ts'
import type { Choice, Outline } from '#src/pick/types.ts'
import { bounds, groups, mask, resize } from '#src/pick/geometry.ts'
import { loopBox, loopTransition } from '#src/pick/loop.ts'
import { empty, fitAdjustment, limits, merge, rebind, refine, shape } from '#src/pick/model.ts'

const path: Outline = {
  tool: 'box',
  points: [
    [10, 10],
    [100, 80],
  ],
}
function item(x: number): Choice {
  return { el: {} as Element, active: true, box: { x, y: 20, w: 40, h: 15 } }
}
test('a lasso tightens around the active group from either direction without changing its editable path', () => {
  const points: Outline['points'] = [
    [0, 0],
    [200, 0],
    [200, 55],
    [0, 55],
    [0, 0],
  ]
  for (const stroke of [points, points.toReversed()]) {
    const original = structuredClone(stroke)
    const frame = shape(empty(), { tool: 'loop', points: stroke }, [item(20), item(140)], 'set', false)
    const box = loopBox(frame.paths, [...frame.choices, { ...item(190), active: false }])
    assert.deepEqual(box, { x: 20, y: 20, w: 160, h: 15 })
    const at = loopTransition(stroke, box)
    const extent = (t: number) => bounds({ tool: 'loop', points: at(t) })
    assert.deepEqual(extent(0), { x: 0, y: 0, w: 200, h: 55 })
    const halfway = extent(0.5)
    assert.ok(halfway.x > 0 && halfway.x < 20 && halfway.y > 0 && halfway.y < 20)
    assert.ok(halfway.w > 160 && halfway.w < 200 && halfway.h > 15 && halfway.h < 55)
    assert.deepEqual(extent(1), box)
    assert.deepEqual(frame.paths[0].points, original)
  }
})

test('open lasso closes for hits but its two ends meet only at the end of the animation', () => {
  const points: Outline['points'] = [
    [0, 0],
    [100, 0],
    [100, 100],
  ]
  for (const stroke of [points, points.toReversed()]) {
    const hit = mask({ tool: 'loop', points: stroke })
    assert.ok(hit(70, 30))
    assert.ok(!hit(30, 70))
    const box = { x: 60, y: 20, w: 20, h: 20 }
    const at = loopTransition(stroke, box)
    const start = at(0)
    assert.ok(start.some(([x, y]) => x === 100 && y === 0))
    assert.ok(start.every(([x, y]) => y === 0 || x === 100))
    const gap = (t: number) => {
      const path = at(t)
      const [x, y] = path[0]
      const [u, v] = path.at(-1)!
      return Math.hypot(u - x, v - y)
    }
    assert.equal(gap(0), Math.hypot(100, 100))
    assert.equal(gap(1), 0)
    for (let i = 1; i <= 20; i++) assert.ok(gap(i / 20) < gap((i - 1) / 20))
    assert.ok(gap(0) - gap(0.1) < gap(0.4) - gap(0.5))
    assert.ok(gap(0.9) < gap(0.5) - gap(0.6))

    const corner = start.findIndex(([x, y]) => x === 100 && y === 0)
    const [x, y] = at(0.5)[corner]
    const [u, v] = at(1)[corner]
    const remaining = Math.hypot(x - u, y - v) / Math.hypot(100 - u, v)
    assert.ok(remaining < gap(0.5) / gap(0) - 0.1)
    assert.deepEqual(bounds({ tool: 'loop', points: at(1) }), box)
  }
})

test('both laps of a lasso tighten around the selection without folding through the middle', () => {
  const points: Outline['points'] = Array.from({ length: 97 }, (_, i) => {
    const angle = (i * Math.PI) / 24
    return [170 + 160 * Math.cos(angle), 150 + 140 * Math.sin(angle)]
  })
  for (const stroke of [points, points.toReversed()]) {
    const at = loopTransition(stroke, { x: 45, y: 40, w: 250, h: 220 })
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const path = at(t)
      assert.ok(path.every(([x, y]) => Math.hypot(x - 170, y - 150) > 90))
    }
  }
})

test('a rough edge relaxes before the whole lasso has contracted', () => {
  const at = loopTransition(
    [
      [0, 0],
      [90, 0],
      [100, -12],
      [110, 0],
      [200, 0],
      [200, 160],
      [0, 160],
      [0, 0],
    ],
    { x: 30, y: 30, w: 140, h: 100 },
  )
  const edge = at(0.25)
    .filter(([x, y]) => x >= 80 && x <= 120 && y < 80)
    .map(([, y]) => y)
  assert.ok(edge.length >= 3)
  assert.ok(Math.max(...edge) < 15)
  assert.ok(Math.max(...edge) - Math.min(...edge) < 6)
})

test('loop closes for hits, preserves concavities and retraced interior', () => {
  const loop: Outline = {
    tool: 'loop',
    points: [
      [0, 0],
      [90, 0],
      [90, 40],
      [40, 40],
      [40, 90],
      [0, 90],
      [0, 0],
    ],
  }
  const hit = mask({ ...loop, points: [...loop.points, ...loop.points.toReversed()] })
  assert.equal(hit(20, 20), true)
  assert.equal(hit(25, 60), true)
  assert.equal(hit(75, 75), false)
  assert.equal(hit(-1, 30), false)
})
test('all handles resize around opposite edge, preserving original path', () => {
  const expected = [
    [15, 16, 85, 64],
    [10, 16, 90, 64],
    [10, 16, 95, 64],
    [10, 10, 95, 70],
    [10, 10, 95, 76],
    [10, 10, 90, 76],
    [15, 10, 85, 76],
    [15, 10, 85, 70],
  ]
  expected.forEach((box, i) => assert.deepEqual(Object.values(bounds(resize(path, i, 5, 6))), box))
  assert.deepEqual(path.points, [
    [10, 10],
    [100, 80],
  ])
})
test('drag and grip deltas stay within the viewport and allow shrinking from its edge', () => {
  assert.deepEqual(bounds(resize(path, -1, 200, -200, [120, 80])), { x: 30, y: 0, w: 90, h: 70 })
  assert.deepEqual(bounds(resize(path, 4, 50, 50, [120, 80])), { x: 10, y: 10, w: 110, h: 70 })
  assert.deepEqual(bounds(resize(path, 0, 10, 5, [100, 80])), { x: 20, y: 15, w: 80, h: 65 })
})
test('adjustment keeps manual removals and additions; earlier state untouched', () => {
  const a = item(10),
    b = item(55),
    c = item(120)
  const base = shape(empty(), path, [a, b], 'set', false)
  const manual = [{ ...a, active: false }, c]
  const edited = { ...base, manual, choices: merge(base.choices, manual, 'add') }
  const next = shape(edited, resize(path, 3, -40, 0), [a], 'set', true)
  assert.deepEqual(next.choices, manual)
  assert.deepEqual(limits(next), { x: 10, y: 10, w: 150, h: 70 })
  assert.deepEqual(
    base.choices.map((c) => c.box),
    [a.box, b.box],
  )
})
test('resizing a refined selection fits manually enabled targets found by the new outline', () => {
  const a = item(10),
    b = item(55)
  const initial = shape(empty(), path, [a, b], 'set', false)
  const refined = refine(refine(initial, [{ ...a, active: false }]), [a])
  const next = shape(refined, { ...path, adjusted: true }, [a, b], 'set', true)
  assert.deepEqual(limits(fitAdjustment(next)), limits(refined))
})
test('adjusting subtraction starts from before the stroke', () => {
  const a = item(10),
    b = item(55)
  const base = shape(empty(), path, [a, b], 'set', false)
  const del = shape(base, path, [a], 'subtract', false)
  assert.deepEqual(
    del.choices.map((c) => c.box),
    [b.box],
  )
  const moved = shape(del, resize(path, -1, 50, 0), [b], 'subtract', true)
  assert.deepEqual(
    moved.choices.map((c) => c.box),
    [a.box],
  )
})
test('consistent translations preserve drawn paths; ambiguous movement fails', () => {
  const a = item(10),
    b = item(55)
  const base = shape(empty(), path, [a, b], 'set', false)
  const next = rebind(base, (e) => ({ ...(e === a.el ? a.box : b.box), y: 120 }))
  assert.deepEqual(next?.paths, [resize(base.paths[0], -1, 0, 100)])
  assert.equal(
    rebind(base, (e) => (e === a.el ? a.box : { ...b.box, y: 120 })),
    null,
  )
  assert.equal(
    rebind(base, () => undefined),
    null,
  )
})
test('space bounds survive with no elements; group adjacent outlines only', () => {
  const box = shape(empty(), { ...path, tool: 'space' }, [], 'set', false)
  assert.deepEqual(limits(box), bounds(path))
  assert.deepEqual(groups([item(10).box, item(55).box, item(110).box]), [
    { x: 10, y: 20, w: 85, h: 15 },
    item(110).box,
  ])
})

test('only positive contours and direct picks determine capture bounds', () => {
  const remote = resize(path, -1, 150, 40)
  const cut = shape(empty(), remote, [], 'subtract', false)
  assert.deepEqual(cut, empty())
  const large = item(-15)
  const direct = shape({ ...empty(), choices: [large] }, path, [large], 'add', false)
  assert.deepEqual(limits(direct), { x: -15, y: 10, w: 115, h: 70 })
  const base = shape(empty(), path, [large], 'set', false)
  assert.deepEqual(limits(base), bounds(path))
  const next = shape(base, { ...remote, tool: 'space' }, [], 'subtract', false)
  assert.deepEqual(limits(next), bounds(path))
})

test('comment tips stay on the selected pixel when the bubble flips at crop edges', () => {
  for (const w of [320, 1360]) {
    const crop = { x: 17, y: 29, w, h: 240 }
    for (const u of [0, 1]) {
      for (const v of [0, 1]) {
        const x = u ? 17 + w : 17
        const y = v ? 269 : 29
        const marker = commentMarker(crop, [u, v], crop)
        const zoomed = { x, y, ...commentBubble(x, y, crop, 14) }
        for (const config of [marker, zoomed]) {
          const path = new K.Path(config)
          const tip = path.getAbsoluteTransform().point(path.getPointAtLength(0)!)
          assert.deepEqual(tip, { x, y })
          const rect = path.getClientRect({ skipStroke: true })
          assert.ok(rect.x >= 17 - 0.1 && rect.x + rect.width <= 17 + w + 0.1)
          assert.ok(rect.y >= 29 - 0.1 && rect.y + rect.height <= 269 + 0.1)
        }
      }
    }
  }
})
