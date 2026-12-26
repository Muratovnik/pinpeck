import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '#src/pick/catalog.ts'
import { indexPage } from '#src/pick/dom.ts'
import { createPicker } from '#src/pick/index.ts'
import { passiveList } from '#src/pick/paint.ts'
import { painter } from '#src/pick/render.ts'
import { bounds } from '#src/pick/geometry.ts'
import type { Outline } from '#src/pick/types.ts'

class Tile {
  id = 'tile'
  get ownerDocument() {
    return document
  }
  get parentElement(): Tile | null {
    const tiles = [document.body as unknown as Tile]
    for (const tile of tiles) {
      if (tile.children.includes(this)) return tile
      tiles.push(...tile.children)
    }
    return null
  }
  get isConnected() {
    return document.body.contains(this as unknown as Node)
  }
  querySelectorAll(): Tile[] {
    return this.children.flatMap((tile) => [tile, ...tile.querySelectorAll()])
  }
  get firstElementChild(): Tile | null {
    return this.children.at(0) ?? null
  }
  get nextElementSibling(): Tile | null {
    const siblings = this.parentElement?.children ?? []
    return siblings.at(siblings.indexOf(this) + 1) ?? null
  }
  childNodes: Node[] = []
  closest() {
    return null
  }
  querySelector() {
    return null
  }
  outerHTML = '<div></div>'
  width = 50
  x = 10
  textContent = 'Example'
  childElementCount = 0
  children: Tile[] = []
  localName = 'div'
  matches() {
    return false
  }
  contains(other: Tile): boolean {
    return this === other || this.children.some((child) => child.contains(other))
  }
  getAttribute(key: string): string | null {
    return key === 'id' ? this.id : key === 'aria-label' ? this.textContent : null
  }
  getClientRects() {
    return [this.getBoundingClientRect()]
  }
  getBoundingClientRect() {
    return {
      x: this.x,
      y: 10,
      left: this.x,
      right: this.x + this.width,
      top: 10,
      bottom: 40,
      width: this.width,
      height: 30,
    }
  }
}
class Layer extends EventTarget {
  style = { getPropertyValue: () => '' }
  getRootNode() {
    return { host: new Tile() }
  }
  getContext() {
    return new Proxy({}, { get: () => () => ({ width: 20 }) })
  }
  arrow(key: string, shiftKey = false) {
    return !this.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, shiftKey }))
  }
  focus() {}
  setPointerCapture() {}
  hasPointerCapture() {
    return false
  }
  pointer(type: string, x: number, y: number) {
    this.dispatchEvent(
      Object.assign(new Event(type), { clientX: x, clientY: y, isPrimary: true, pointerId: 1, button: 0 }),
    )
  }
}

test('canvas keeps the lasso open until it settles and shows the settled frame during adjustment', () => {
  const mocks = { window: { devicePixelRatio: 1 }, innerWidth: 400, innerHeight: 300 }
  Object.assign(globalThis, mocks)
  try {
    const layer = new Layer()
    let path: Outline['points'] = []
    let stroke: Outline['points'] = []
    const context = {
      beginPath() {
        path = []
      },
      lineTo(x: number, y: number) {
        path.push([x, y])
      },
      closePath() {
        path.push(path[0])
      },
      stroke() {
        stroke = path
      },
      fill() {
        if (path.length) assert.deepEqual(path[0], path.at(-1))
      },
    }
    const fallback = layer.getContext()
    layer.getContext = () =>
      new Proxy(context, { get: (target, key) => Reflect.get(target, key) ?? Reflect.get(fallback, key) })
    const draw = painter(layer as unknown as HTMLCanvasElement)
    const loop: Outline = {
      tool: 'loop',
      points: [
        [0, 0],
        [100, 0],
        [100, 100],
      ],
    }
    for (const op of ['set', 'add', 'subtract'] as const) {
      stroke = []
      draw([], [], false, undefined, '', { path: loop, op, count: 0 })
      assert.deepEqual(stroke, loop.points)
    }
    const choices = [
      {
        el: new Tile() as unknown as Element,
        active: true,
        region: 1,
        box: { x: 60, y: 20, w: 20, h: 20 },
      },
    ]
    stroke = []
    draw(choices, [loop], true, undefined, '')
    assert.ok(stroke.length > 3)
    assert.deepEqual(stroke[0], stroke.at(-1))
    assert.equal(Math.min(...stroke.map(([x]) => x)), 60)
    stroke = []
    draw(
      choices,
      [
        {
          tool: 'box',
          adjusted: true,
          points: [
            [71, 20],
            [91, 40],
          ],
        },
      ],
      true,
      undefined,
      '',
    )
    assert.equal(Math.min(...stroke.map(([x]) => x)), 71)
    assert.equal(Math.max(...stroke.map(([x]) => x)), 91)
    stroke = []
    draw(choices, [loop], false, undefined, '', undefined, loop.points)
    assert.deepEqual(stroke, loop.points)
    draw(choices, [loop], false, undefined, '')
    assert.ok(stroke.length > 3)
    assert.deepEqual(stroke[0], stroke.at(-1))
  } finally {
    for (const key of Object.keys(mocks)) Reflect.deleteProperty(globalThis, key)
  }
})

function livePage() {
  const selected = new Tile(),
    body = new Tile(),
    other = new Tile(),
    modal = new Tile()
  other.id = 'other'
  other.x = 200
  body.children = [selected, other]
  body.childElementCount = 2
  const overlay = { covered: false, coverFrom: Infinity }
  const passive = new Set<Tile>()
  type Report = { target: Tile; isIntersecting: boolean }
  const pending: Report[] = []
  let report: (entries: Report[]) => void
  let idle: (deadline: Partial<IdleDeadline>) => void
  class Unused {}
  const mocks = {
    matchMedia: () => ({ matches: false }),
    CSS: { escape: (v: string) => v },
    document: {
      querySelector: () => null,
      querySelectorAll(s: string) {
        if (s === 'div:nth-of-type(1)') return [selected]
        return body.children.flatMap((t) => [t, ...t.children]).filter((t) => s === '#' + t.id)
      },
      body,
      elementsFromPoint(x: number, y: number) {
        if (overlay.covered || x >= overlay.coverFrom) return [modal, body]
        const tiles = body.children.flatMap((t) => [...t.children, t])
        return [...tiles.filter((t) => x >= t.x && x < t.x + t.width && y >= 10 && y < 40), body]
      },
    },
    window: { devicePixelRatio: 1, setTimeout: () => 1 },
    innerWidth: 400,
    innerHeight: 300,
    Path2D: Unused,
    HTMLInputElement: Unused,
    HTMLSelectElement: Unused,
    HTMLTextAreaElement: Unused,
    HTMLImageElement: Unused,
    getComputedStyle: (el: Tile) => ({
      ...(passive.has(el) && { pointerEvents: 'none', backgroundColor: 'white' }),
      [Symbol.iterator]: function* () {},
      getPropertyValue: () => '',
      opacity: '1',
      visibility: 'visible',
      overflowX: el.id === 'clip' ? 'hidden' : 'visible',
      overflowY: 'visible',
    }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    requestIdleCallback(callback: typeof idle) {
      idle = callback
      return 1
    },
    cancelIdleCallback: () => {},
    IntersectionObserver: class {
      constructor(callback: typeof report) {
        report = callback
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return pending.splice(0)
      }
    },
  }
  Object.assign(globalThis, mocks)
  return {
    selected,
    other,
    body,
    overlay,
    passive,
    pending,
    deliver: () => report(pending.splice(0)),
    finishScan: () => idle({ timeRemaining: () => 10 }),
    cleanup() {
      for (const key of Object.keys(mocks)) Reflect.deleteProperty(globalThis, key)
    },
  }
}

for (const { report, change, scan } of [
  { report: 'queued', change: 'tooltip', scan: 'gesture' },
  { report: 'delivered', change: 'tooltip', scan: 'idle' },
  { report: 'queued', change: 'parent', scan: 'idle' },
  { report: 'delivered', change: 'unknown', scan: 'idle' },
] as const) {
  test(`a newly shown tooltip is selectable (old report ${report}, ${change} changed, ${scan} scan)`, (t) => {
    const page = livePage()
    const { selected, other, body, passive, pending } = page
    const wrapper = new Tile()
    wrapper.children = [selected]
    body.children = [wrapper, other]
    passive.add(selected)
    passive.add(other)
    const list = passiveList(new Tile() as unknown as Element)
    t.after(() => {
      list.stop()
      page.cleanup()
    })
    list.refresh('gesture')
    const candidates = () => list.near('gesture').map(({ el }) => el.id)
    assert.deepEqual(candidates(), ['tile', 'other'])
    pending.push({ target: selected, isIntersecting: false }, { target: other, isIntersecting: false })
    if (report === 'delivered') {
      page.deliver()
      assert.deepEqual(candidates(), [])
    }
    const root = change === 'parent' ? wrapper : selected
    list.expire(change === 'unknown' ? undefined : [root as unknown as Element])
    if (scan === 'idle') {
      list.refresh('move')
      page.finishScan()
    }
    list.refresh('gesture')
    assert.deepEqual(candidates(), change === 'unknown' ? ['tile', 'other'] : ['tile'])
    pending.push({ target: selected, isIntersecting: false })
    assert.ok(!candidates().includes('tile'))
  })
}

test('resize fits the new active targets once and subsequent adjustments start at the fitted edges', (t) => {
  const { selected, other, cleanup } = livePage()
  const layer = new Layer()
  const refs = catalog()
  const picker = createPicker(
    layer as unknown as HTMLCanvasElement,
    () => refs.rebuild(picker.state.choices),
    () => assert.fail(),
    refs.caption,
    false,
    'loop',
  )
  t.after(() => {
    picker.destroy()
    cleanup()
  })
  const drag = (x: number, y: number, toX: number, toY: number) => {
    layer.pointer('pointerdown', x, y)
    layer.pointer('pointerup', toX, toY)
  }
  const both = { x: 10, y: 10, w: 240, h: 30 }
  const first = { x: 10, y: 10, w: 50, h: 30 }
  layer.pointer('pointerdown', 5, 5)
  layer.pointer('pointermove', 280, 5)
  layer.pointer('pointermove', 280, 80)
  layer.pointer('pointerup', 5, 80)
  drag(130, 10, 130, 18)
  assert.deepEqual(picker.state.bounds, both)
  drag(250, 25, 115, 25)
  assert.deepEqual(picker.state.bounds, first)
  assert.deepEqual(
    picker.state.choices.map((c) => c.el),
    [selected],
  )
  picker.undo()
  assert.deepEqual(picker.state.bounds, both)
  picker.redo()
  assert.deepEqual(picker.state.bounds, first)
  drag(35, 25, 40, 25)
  assert.deepEqual(picker.state.bounds, { ...first, x: 15 })
  picker.undo()
  drag(60, 25, 270, 25)
  assert.deepEqual(picker.state.bounds, both)
  picker.toggle(other as unknown as Element)
  drag(60, 25, 270, 25)
  assert.deepEqual(picker.state.bounds, first)
  const snapshot = structuredClone({
    subjects: refs.subjects(),
    excluded: refs.subjects(false),
    outlines: picker.state.outlines,
    bounds: picker.state.bounds,
    adjustment: refs.adjustment(picker.state),
  })
  picker.reset()
  assert.ok(picker.restore(snapshot))
  assert.deepEqual(picker.state.bounds, first)
  assert.deepEqual(
    picker.state.choices.map((c) => [c.el, c.active]),
    [
      [selected, true],
      [other, false],
    ],
  )
  assert.ok(layer.arrow('ArrowDown'))
  assert.deepEqual(picker.state.bounds, { ...first, y: 11 })
  picker.reset()
  picker.tool('box')
  drag(5, 5, 100, 55)
  assert.deepEqual(picker.state.bounds, { x: 5, y: 5, w: 95, h: 50 })
  drag(100, 30, 80, 30)
  assert.deepEqual(picker.state.bounds, first)
  drag(10, 25, 57, 25)
  assert.equal(picker.state.choices.length, 0)
  assert.deepEqual(picker.state.bounds, { x: 57, y: 10, w: 3, h: 30 })
  picker.reset()
  picker.tool('space')
  drag(5, 5, 100, 55)
  drag(100, 30, 80, 30)
  assert.deepEqual(picker.state.bounds, { x: 5, y: 5, w: 75, h: 50 })
  picker.reset()
  picker.tool('comment')
  drag(20, 20, 20, 20)
  drag(60, 25, 100, 25)
  assert.deepEqual(picker.state.bounds, first)
  assert.ok(picker.state.choices[0].pinned)
  assert.deepEqual(picker.state.choices[0].point, [0.2, 1 / 3])
})

test('an undo step whose element changed or left the screen is refused and keeps the current selection', (t) => {
  const { selected, other, cleanup } = livePage()
  const layer = new Layer()
  const refusals: unknown[] = []
  let changes = 0
  const picker = createPicker(
    layer as unknown as HTMLCanvasElement,
    () => changes++,
    () => refusals.push(picker.state.choices[0].el),
    () => '',
    false,
  )
  t.after(() => {
    picker.destroy()
    cleanup()
  })
  const click = (x: number) => {
    layer.pointer('pointerdown', x, 20)
    layer.pointer('pointerup', x, 20)
  }
  click(20)
  click(210)
  const before = picker.state
  for (const change of [{ width: 80 }, { x: 900 }]) {
    const original = { width: selected.width, x: selected.x }
    Object.assign(selected, change)
    changes = 0
    picker.undo()
    assert.deepEqual(refusals.splice(0), [other])
    assert.equal(changes, 0)
    assert.deepEqual(picker.state, before)
    assert.ok(picker.valid())
    Object.assign(selected, original)
  }
  picker.undo()
  assert.deepEqual(refusals, [])
  assert.equal(picker.state.choices[0].el, selected)
})

test('live boxes follow selected elements beyond the original hit area', (t) => {
  const { selected, other, cleanup } = livePage()
  const layer = new Layer()
  let auto = true
  const picker = createPicker(
    layer as unknown as HTMLCanvasElement,
    () => {},
    () => assert.fail(),
    () => '',
    false,
    'box',
    undefined,
    undefined,
    () => auto,
  )
  t.after(() => {
    picker.destroy()
    cleanup()
  })
  const drag = (x: number, y: number, toX: number, toY: number) => {
    layer.pointer('pointerdown', x, y)
    layer.pointer('pointerup', toX, toY)
  }
  drag(5, 5, 72, 50)
  selected.textContent = 'Queue with more cards'
  selected.width = 110
  assert.ok(picker.sync())
  assert.deepEqual(picker.state.bounds, { x: 10, y: 10, w: 110, h: 30 })
  drag(120, 25, 114, 25)
  selected.width = 50
  selected.x = 30
  assert.ok(picker.sync())
  assert.deepEqual(picker.state.bounds, { x: 30, y: 10, w: 50, h: 30 })
  picker.operation('add')
  drag(190, 5, 270, 55)
  other.width = 70
  selected.width = 83
  assert.ok(picker.sync())
  assert.deepEqual(picker.state.outlines.map(bounds), [
    { x: 30, y: 10, w: 83, h: 30 },
    { x: 200, y: 10, w: 70, h: 30 },
  ])
  assert.ok(layer.arrow('ArrowRight'))
  assert.equal(picker.state.bounds?.x, 30)
  assert.equal(picker.state.bounds?.w, 241)
  picker.undo()
  auto = false
  const before = picker.state.bounds
  other.width = 75
  other.x = 310
  assert.ok(picker.sync())
  assert.equal(picker.state.choices.find((c) => c.el === (other as unknown as Element))?.box.x, 310)
  assert.deepEqual(picker.state.bounds, before)
})

test('resize animates the outline and grips together without delaying the actual selection', (t) => {
  const { cleanup } = livePage()
  const layer = new Layer()
  const ctx = layer.getContext()
  let now = 0
  let top = Infinity
  let grip = Infinity
  let reduced = false
  let pending: FrameRequestCallback | undefined
  t.mock.method(performance, 'now', () => now)
  globalThis.requestAnimationFrame = (fn) => {
    pending = fn
    return 1
  }
  globalThis.matchMedia = () => ({ matches: reduced }) as MediaQueryList
  layer.getContext = () =>
    new Proxy(ctx, {
      get(target, key) {
        if (key === 'lineTo') return (_: number, y: number) => (top = Math.min(top, y))
        if (key === 'fillRect')
          return (_: number, y: number, w: number) => {
            if (w === 8) grip = Math.min(grip, y + 4)
          }
        return Reflect.get(target, key)
      },
    })
  const picker = createPicker(
    layer as unknown as HTMLCanvasElement,
    () => {},
    () => assert.fail(),
    () => '',
    false,
    'box',
  )
  t.after(() => {
    picker.destroy()
    cleanup()
  })
  function draw(ms: number) {
    now += ms
    const render = pending
    pending = undefined
    assert.ok(render)
    top = grip = Infinity
    render(now)
    assert.ok(Math.abs(grip - top) < 0.001)
    return top
  }
  layer.pointer('pointerdown', 5, 5)
  layer.pointer('pointerup', 265, 55)
  layer.pointer('pointerdown', 135, 5)
  layer.pointer('pointermove', 135, 18)
  pending!(now)
  assert.equal(top, Infinity, 'no second frame at the fitted bounds while dragging')
  layer.pointer('pointerup', 135, 18)
  assert.deepEqual(picker.state.bounds, { x: 10, y: 10, w: 240, h: 30 })
  assert.equal(draw(16), 18)
  const early = draw(50)
  const late = draw(50)
  assert.ok(18 > early && early > late && late > 10)
  assert.equal(draw(250), 10)
  assert.equal(pending, undefined)
  // Grab the visible frame again before it reaches its target. Holding still must not finish the fit.
  picker.undo()
  layer.pointer('pointerdown', 135, 5)
  layer.pointer('pointerup', 135, 18)
  assert.equal(draw(16), 18)
  layer.pointer('pointerdown', 135, 18)
  assert.equal(draw(16), 18)
  layer.pointer('pointerup', 135, 14)
  assert.equal(draw(16), 14)
  layer.pointer('pointerdown', 95, 47)
  assert.equal(draw(16), 14)
  layer.pointer('pointerup', 105, 50)
  assert.deepEqual(picker.state.bounds, { x: 15, y: 17, w: 260, h: 41 })
  picker.undo()
  const resize = () => {
    layer.pointer('pointerdown', 130, 10)
    layer.pointer('pointerup', 130, 18)
  }
  resize()
  assert.equal(draw(16), 18)
  layer.pointer('pointerdown', 130, 18)
  layer.pointer('pointerup', 130, 18)
  assert.equal(draw(16), 18)
  assert.equal(draw(300), 10)
  resize()
  assert.equal(draw(16), 18)
  assert.ok(layer.arrow('ArrowDown'))
  assert.equal(draw(16), 11)
  assert.equal(pending, undefined)
  picker.undo()
  reduced = true
  resize()
  assert.equal(draw(16), 10)
  assert.equal(pending, undefined)
})

test('resizing and nudging the last added area does not select elements in the gap', (t) => {
  const { selected, other, body, cleanup } = livePage()
  const gap = new Tile()
  gap.id = 'gap'
  gap.x = 100
  body.children.splice(1, 0, gap)
  body.childElementCount++
  const layer = new Layer()
  const picker = createPicker(
    layer as unknown as HTMLCanvasElement,
    () => {},
    () => assert.fail(),
    () => '',
    false,
    'box',
  )
  t.after(() => {
    picker.destroy()
    cleanup()
  })
  layer.pointer('pointerdown', 5, 5)
  layer.pointer('pointerup', 70, 55)
  const first = structuredClone(picker.state.outlines[0])
  picker.operation('add')
  layer.pointer('pointerdown', 180, 5)
  layer.pointer('pointerup', 270, 55)
  layer.pointer('pointerdown', 225, 5)
  layer.pointer('pointerup', 225, 17)
  assert.ok(layer.arrow('ArrowRight'))
  assert.deepEqual(
    picker.state.choices.map((c) => c.el),
    [selected, other],
  )
  assert.deepEqual(picker.state.outlines, [
    first,
    {
      tool: 'box',
      op: 'add',
      adjusted: true,
      points: [
        [201, 10],
        [251, 40],
      ],
    },
  ])
})

test('live hit validity, unrelated mutation, translated selection and area overlap', () => {
  const { selected, other, body, overlay, cleanup } = livePage()
  try {
    const layer = new Layer()
    const picker = createPicker(
      layer as unknown as HTMLCanvasElement,
      () => {},
      () => assert.fail(),
      () => '',
      false,
      'comment',
      undefined,
      undefined,
      () => false,
    )
    assert.ok(!layer.arrow('ArrowRight'))
    layer.pointer('pointerdown', 20, 20)
    assert.equal(picker.drawing, true)
    layer.pointer('pointerup', 20, 20)
    assert.equal(picker.state.choices[0].el, selected)
    assert.ok(picker.state.adjusting)
    assert.ok(layer.arrow('ArrowRight'))
    assert.deepEqual(picker.state.bounds, { x: 11, y: 10, w: 50, h: 30 })
    picker.undo()
    const clickAway = () => {
      layer.pointer('pointerdown', 320, 100)
      layer.pointer('pointerup', 321, 101)
    }
    layer.pointer('pointerdown', 20, 20)
    layer.pointer('pointerup', 320, 100)
    assert.equal(picker.state.choices[0].el, selected)
    layer.pointer('pointerdown', 320, 100)
    layer.pointer('pointercancel', 320, 100)
    assert.equal(picker.state.choices[0].el, selected)
    clickAway()
    const cleared = picker.state
    assert.equal(cleared.bounds, null)
    clickAway()
    picker.undo()
    assert.equal(picker.state.choices[0].el, selected)
    other.textContent = 'Other changed'
    assert.ok(picker.valid())
    selected.textContent = 'Changed'
    assert.ok(!picker.valid())
    selected.textContent = 'Example'
    selected.x += 20
    assert.ok(!picker.valid())
    assert.ok(picker.reflow())
    assert.equal(picker.state.bounds?.x, 30)
    overlay.covered = true
    assert.ok(!picker.valid())
    overlay.covered = false
    picker.reset()
    picker.tool('loop')
    layer.pointer('pointerdown', 5, 5)
    layer.pointer('pointermove', 280, 5)
    layer.pointer('pointermove', 280, 80)
    layer.pointer('pointerup', 5, 80)
    assert.equal(picker.state.choices.length, 2)
    picker.toggle(other as unknown as Element)
    assert.ok(picker.state.adjusting)
    assert.deepEqual(picker.state.bounds, { x: 30, y: 10, w: 50, h: 30 })
    assert.ok(layer.arrow('ArrowRight'))
    assert.ok(layer.arrow('ArrowRight', true))
    assert.deepEqual(picker.state.bounds, { x: 41, y: 10, w: 50, h: 30 })
    assert.equal(picker.state.choices.find((c) => c.el === (other as unknown as Element))?.active, false)
    picker.undo()
    assert.deepEqual(picker.state.bounds, { x: 31, y: 10, w: 50, h: 30 })
    picker.undo()
    layer.pointer('pointerdown', 80, 25)
    layer.pointer('pointerup', 90, 25)
    assert.deepEqual(picker.state.bounds, { x: 30, y: 10, w: 60, h: 30 })
    assert.ok(picker.abort())
    assert.ok(!layer.arrow('ArrowDown'))
    picker.adjust()
    assert.ok(layer.arrow('ArrowDown'))
    layer.pointer('pointerdown', 190, 5)
    layer.pointer('pointermove', 280, 5)
    layer.pointer('pointermove', 280, 80)
    layer.pointer('pointerup', 190, 80)
    assert.deepEqual(
      picker.state.choices.map((c) => c.el),
      [other],
    )
    picker.reset()
    picker.tool('space')
    layer.pointer('pointerdown', 80, 70)
    layer.pointer('pointerup', 130, 120)
    assert.ok(picker.valid())
    overlay.covered = true
    assert.ok(!picker.valid())
    picker.undo()
    assert.deepEqual(picker.state.bounds, null)
    picker.redo()
    assert.deepEqual(picker.state.bounds, { x: 80, y: 70, w: 50, h: 50 })
    layer.pointer('pointerdown', 90, 90)
    layer.pointer('pointerup', 90, 90)
    layer.pointer('pointerdown', 320, 100)
    layer.pointer('pointerup', 380, 100)
    assert.deepEqual(picker.state.bounds, { x: 80, y: 70, w: 50, h: 50 })
    clickAway()
    assert.equal(picker.state.bounds, null)
    picker.reset()
    overlay.covered = false
    overlay.coverFrom = 50
    picker.tool('box')
    layer.pointer('pointerdown', 40, 10)
    layer.pointer('pointerup', 80, 40)
    assert.equal(picker.state.choices.length, 0)
    assert.ok(picker.state.adjusting)
    picker.clearSelection()
    assert.equal(picker.state.adjusting, false)
    assert.equal(picker.state.outlines.length, 0)
    assert.deepEqual(picker.state.bounds, null)
    picker.clearSelection()
    picker.undo()
    assert.deepEqual(picker.state.bounds, { x: 40, y: 10, w: 40, h: 30 })
    assert.equal(picker.state.tool, 'box')
    picker.redo()
    assert.deepEqual(picker.state.bounds, null)
    picker.undo()
    assert.ok(picker.state.adjusting)
    clickAway()
    assert.equal(picker.state.adjusting, false)
    assert.equal(picker.state.bounds, null)
    overlay.coverFrom = 35
    picker.tool('comment')
    layer.pointer('pointerdown', 31, 20)
    layer.pointer('pointerup', 31, 20)
    assert.ok(picker.valid())
    assert.equal(picker.state.choices[0].el, selected)
    selected.id = 'other'
    other.id = 'tile'
    assert.ok(!picker.valid())
    selected.id = 'tile'
    other.id = 'other'
    overlay.coverFrom = Infinity
    selected.x = 70
    assert.ok(picker.restyle())
    assert.deepEqual(picker.state.bounds, { x: 70, y: 10, w: 50, h: 30 })
    assert.ok(picker.state.undo)
    assert.equal(picker.state.tool, 'comment')
    assert.ok(picker.valid())
    picker.undo()
    picker.redo()
    assert.deepEqual(picker.state.bounds, { x: 70, y: 10, w: 50, h: 30 })
    picker.reset()
    const refs = catalog()
    picker.tool('box')
    layer.pointer('pointerdown', 60, 5)
    layer.pointer('pointerup', 260, 55)
    refs.rebuild(picker.state.choices)
    picker.operation('subtract')
    layer.pointer('pointerdown', 65, 5)
    layer.pointer('pointerup', 125, 50)
    refs.rebuild(picker.state.choices)
    assert.deepEqual(
      refs.subjects().map((s) => s.selector),
      ['#other'],
    )
    const snapshot = structuredClone({
      subjects: refs.subjects(),
      outlines: picker.state.outlines,
      bounds: picker.state.bounds,
      adjustment: refs.adjustment(picker.state),
    })
    picker.reset()
    assert.ok(picker.restore(snapshot))
    assert.ok(picker.state.adjusting)
    layer.pointer('pointerdown', 95, 25)
    layer.pointer('pointerup', 225, 25)
    assert.deepEqual(
      picker.state.choices.map((c) => c.el),
      [selected],
    )
    assert.equal(
      picker.restore({
        ...snapshot,
        subjects: [{ ...snapshot.subjects[0], selector: 'div:nth-of-type(1)' }],
        adjustment: undefined,
      }),
      false,
    )
    picker.destroy()
    const live = createPicker(
      layer as unknown as HTMLCanvasElement,
      (updates) => refs.rebuild(live.state.choices, updates),
      () => assert.fail(),
      refs.caption,
      false,
    )
    refs.clear()
    layer.pointer('pointerdown', 80, 20)
    body.children = [Object.assign(new Tile(), { x: 70, textContent: 'Different' }), other]
    live.invalidate()
    layer.pointer('pointerup', 80, 20)
    assert.equal(live.state.bounds, null)
    body.children = [selected, other]
    live.invalidate()
    layer.pointer('pointerdown', 80, 20)
    const replacement = Object.assign(new Tile(), { x: 70 })
    body.children = [replacement, other]
    live.invalidate()
    layer.pointer('pointerup', 80, 20)
    assert.equal(live.state.choices[0]?.el, replacement)
    refs.purpose(1, 'sample')
    replacement.textContent = 'Counter 2'
    replacement.x = 100
    replacement.width = 70
    assert.ok(live.sync())
    assert.deepEqual(live.state.bounds, { x: 100, y: 10, w: 70, h: 30 })
    assert.equal(refs.subjects()[0].label, 'Counter 2')
    const clone = Object.assign(new Tile(), replacement)
    body.children = [clone, other]
    assert.ok(live.sync())
    assert.equal(refs.el(1), clone)
    assert.equal(refs.subjects()[0].purpose, 'sample')
    assert.equal(refs.adjustment(live.state)?.choices[0].ref, 1)
    overlay.coverFrom = 130
    assert.ok(!live.sync())
    overlay.coverFrom = Infinity
    clone.id = 'different'
    assert.ok(!live.sync())
    clone.id = 'tile'
    assert.ok(live.sync())
    body.children = [Object.assign(new Tile(), { textContent: 'Different' }), other]
    assert.ok(!live.sync())
    assert.equal(refs.el(1), clone)
    live.destroy()
    const group = Object.assign(new Tile(), {
      id: 'group',
      x: 40,
      width: 140,
      children: [selected],
      childElementCount: 1,
    })
    body.children = [group, other]
    let fresh = false
    const refine = createPicker(
      layer as unknown as HTMLCanvasElement,
      (_updates, _keep, start) => {
        fresh = !!start
      },
      () => assert.fail(),
      () => '',
      false,
      'box',
      undefined,
      undefined,
      () => false,
    )
    layer.pointer('pointerdown', 60, 5)
    layer.pointer('pointerup', 130, 55)
    const drawn = refine.state.bounds
    const start = fresh
    refine.parent()
    const expanded = { x: 40, y: 10, w: 140, h: 30 }
    const tight = { x: 70, y: 10, w: 50, h: 30 }
    assert.deepEqual(refine.state.bounds, expanded)
    assert.ok(start && !fresh)
    assert.equal(refine.state.navigationTarget, group)
    refine.child()
    assert.deepEqual(refine.state.bounds, tight)
    assert.equal(refine.state.navigationTarget, selected)
    assert.ok(layer.arrow('ArrowRight'))
    assert.deepEqual(refine.state.bounds, { ...tight, x: 71 })
    refine.undo()
    refine.undo()
    assert.deepEqual(refine.state.bounds, expanded)
    layer.pointer('pointerdown', 180, 25)
    layer.pointer('pointerup', 188, 25)
    assert.deepEqual(refine.state.bounds, { ...expanded, w: 148 })
    refine.undo()
    refine.undo()
    assert.deepEqual(refine.state.bounds, drawn)
    refine.redo()
    refine.child()
    refs.clear()
    refs.rebuild(refine.state.choices)
    const refined = structuredClone({
      subjects: refs.subjects(),
      excluded: refs.subjects(false),
      outlines: refine.state.outlines,
      bounds: refine.state.bounds,
      adjustment: refs.adjustment(refine.state),
    })
    refine.reset()
    assert.ok(refine.restore(refined))
    selected.width = 65
    assert.ok(refine.sync())
    assert.deepEqual(refine.state.bounds, { ...tight, w: 65 })
    selected.width = 50
    refine.reset()
    layer.pointer('pointerdown', 65, 5)
    layer.pointer('pointerup', 260, 55)
    const first = selected as unknown as Element
    refine.parent(first)
    assert.deepEqual(refine.state.bounds, { ...expanded, w: 210 })
    refine.toggle(other as unknown as Element)
    assert.deepEqual(refine.state.bounds, expanded)
    refine.toggle(other as unknown as Element)
    assert.deepEqual(refine.state.bounds, { ...expanded, w: 210 })
    refine.destroy()
    body.children = [selected, other]
    const frozen = indexPage(new Tile() as unknown as Element, true)
    const hit = frozen.point(80, 20)!
    const still = createPicker(
      layer as unknown as HTMLCanvasElement,
      () => {},
      () => assert.fail(),
      () => '',
      true,
      'comment',
    )
    layer.pointer('pointerdown', 80, 20)
    layer.pointer('pointerup', 80, 20)
    assert.ok(still.state.choices[0].pinned)
    layer.arrow('ArrowDown')
    layer.arrow('ArrowDown')
    assert.ok(still.state.choices[0].pinned)
    assert.equal(still.state.bounds?.y, 12)
    clickAway()
    assert.equal(still.state.bounds, null)
    still.destroy()
    selected.id = 'new'
    selected.textContent = 'Updated'
    body.children = [other]
    refs.clear()
    refs.rebuild([{ el: hit.el, active: true, box: hit.box, frozen: hit.frozen }])
    const [original] = refs.subjects()
    assert.equal(original.selector, '#tile')
    assert.equal(original.label, 'Example')
    const clip = Object.assign(new Tile(), {
      id: 'clip',
      x: 60,
      offsetWidth: 25,
      clientLeft: 1,
      clientWidth: 23,
      childElementCount: 1,
      children: [selected],
    })
    body.children = [clip]
    const scaled = indexPage(new Tile() as unknown as Element, false)
    assert.deepEqual(scaled.record(hit.el)?.box, { x: 70, y: 10, w: 38, h: 30 })
  } finally {
    cleanup()
  }
})
