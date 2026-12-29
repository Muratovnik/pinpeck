import type {
  Choice,
  Operation,
  Outline,
  PickerState,
  SelectionIntent,
  Snapshot,
  Tool,
} from '#src/pick/types.ts'
import { selectors } from '#src/inspect/index.ts'
import { inside as insideOf } from '#src/inspect/source.ts'
import { indexPage, type Hit } from '#src/pick/dom.ts'
import { anchors, clip, inside, pinPosition, sameBox, type Point, type Box } from '#src/model/geometry.ts'
import { bounds, resize } from '#src/pick/geometry.ts'
import {
  editable,
  empty,
  fitAdjustment,
  limits,
  refine,
  rebind,
  resizeTransition,
  shape,
  visibleRegions,
  type Frame,
} from '#src/pick/model.ts'
import { locate, memory, reader } from '#src/pick/recognize.ts'
import { passiveList, type Reading } from '#src/pick/paint.ts'
import { painter } from '#src/pick/render.ts'
import { loopBox, loopTransition } from '#src/pick/loop.ts'
import { selectionArrow } from '#src/ui/shortcuts.ts'

type Seen = ReturnType<typeof memory>
type Gesture = {
  target?: { el: Element; seen?: ReturnType<Seen['read']> }
  id: number
  start: Point
  dragged: boolean
  path: Outline
  original?: Outline
  grip: number
  op: Operation
  toggle: boolean
}

export function createPicker(
  canvas: HTMLCanvasElement,
  changed: (updates?: Map<Element, Element>, keepFrame?: boolean, intent?: SelectionIntent) => void,
  // An undo or redo step cannot return. The current selection stays as it is.
  unavailable: () => void,
  caption: (el: Element) => string,
  frozen: boolean,
  initialTool: Tool = 'comment',
  onComment?: () => void,
  canAdjust?: () => boolean,
  fitOnResize: () => boolean = () => true,
  /** While the page is edited, the handles belong to its elements. `held` ones stay selected. */
  editing: { on(): boolean; held(el: Element): boolean } = { on: () => false, held: () => false },
) {
  const host = (canvas.getRootNode() as ShadowRoot).host ?? canvas
  const draw = painter(canvas)
  const width = innerWidth,
    height = innerHeight
  const events = new AbortController()
  let dirty = false
  // Where the pointer rests.
  let resting: PointerEvent | undefined
  const hidden = passiveList(host, () => {
    dirty = true
    if (resting && !gesture) point(resting, 'check')
  })
  // A check of the selection runs as often as the page changes. Only the pointer asks to look
  // for passive elements all over the page again.
  function read(why: Reading = 'move') {
    hidden.refresh(why)
    return indexPage(host, frozen, () => hidden.near(why))
  }
  // A live page is read for passive elements in idle time, or when the first gesture needs them.
  let page = read(frozen ? 'gesture' : 'move')
  let frame = empty(),
    past: Frame[] = [],
    future: Frame[] = []
  let tool = initialTool,
    operation: Operation = 'set',
    adjusting = false
  let hover: Element | undefined, focus: Element | undefined
  let gesture: Gesture | undefined,
    raf = 0
  const children = new WeakMap<Element, Element>()
  type Transition =
    | { loop: ReturnType<typeof loopTransition> }
    | { at: (t: number) => Outline; current: Outline }
  let settling: ({ frame: Frame; start?: number; duration: number } & Transition) | undefined
  const choice = (hit: Hit): Choice => ({ el: hit.el, box: hit.box, active: true, frozen: hit.frozen })
  function refresh(why: Reading = 'move') {
    if (gesture) return
    if (!dirty) {
      if (why === 'move') hidden.refresh(why)
      return
    }
    dirty = false
    page = read(why)
  }
  const seen = memory()
  function resolve(...args: Parameters<Seen['current']>) {
    const el = seen.current(...args)
    return el && page.record(el) ? el : undefined
  }
  /** How many points of each element to look at. Together many of them cover their area densely. */
  function density(choices: Choice[]) {
    const areas = choices.map(({ box }) => box.w * box.h)
    const total = areas.reduce((sum, area) => sum + area, 0)
    return areas.map((area) => (choices.length > 40 ? Math.ceil((360 * area) / total) || 1 : 9))
  }
  function stamp(f: Frame, remember = false, points = density(f.choices)) {
    const checks: unknown[] = []
    const coverage: unknown[] = []
    const selector = selectors()
    function sample(box: Box, owner?: Element, count?: number) {
      for (const el of page.samples(box, count)) {
        checks.push(el)
        coverage.push(owner && el && owner.contains(el) ? true : el)
        if (el && !owner) {
          const rect = el.getBoundingClientRect()
          // Moving an outline together with the page leaves rounding noise.
          for (const n of [rect.x - box.x, rect.y - box.y, rect.width, rect.height])
            checks.push(Math.round(n * 100))
        }
      }
    }
    if (remember) {
      const others = [...f.manual, ...f.base].filter(({ el }) => !seen.knows(el))
      seen.remember(new Set([...f.choices, ...others].map(({ el }) => el)))
    }
    for (const [i, { el, box }] of f.choices.entries()) {
      checks.push(selector(el), el.textContent, el.getAttribute('aria-label'), el.getAttribute('title'))
      if (el instanceof HTMLInputElement) checks.push(el.value, el.checked)
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) checks.push(el.value)
      if (el instanceof HTMLImageElement) checks.push(el.currentSrc)
      const style = getComputedStyle(el)
      checks.push(
        style.visibility,
        style.opacity,
        style.color,
        style.backgroundColor,
        style.backgroundImage,
        style.font,
      )
      sample(box, el, points[i])
    }
    for (const path of f.paths)
      if (path.op !== 'subtract' && (path.tool === 'space' || !f.choices.some((c) => c.active)))
        sample(bounds(path))
    return { checks, coverage, points }
  }
  let evidence = stamp(frame)
  // Where everything was when the selection was last checked. Scrolling moves,
  // covers or hides the elements without changing which ones are selected.
  let confirmed = { frame, places: places(frame), at: performance.now() }
  function places(f: Frame) {
    const known = new Map<Element, DOMRect>()
    for (const { el } of [...f.choices, ...f.manual, ...f.base]) known.set(el, el.getBoundingClientRect())
    const area = f.choices.length ? undefined : f.paths[0]
    const under = area && page.samples(bounds(area)).find((el) => el)
    if (under) known.set(under, under.getBoundingClientRect())
    return known
  }
  // Whether the page reported a change near the selection since then. Reading the page again does
  // not answer it.
  let touched = false
  /** Whether these changes could cover the selection or move it. A clock elsewhere on the page does not. */
  function near(changes?: Iterable<Element> | 'moved') {
    const area = limits(frame)
    // Something may have been removed, and nobody asks later about a check of so long ago.
    if (!area || !changes || changes === 'moved' || !recently()) return true
    const elements = [...changes]
    return (
      !elements.length ||
      elements.length > 20 ||
      elements.some((el) => {
        const { x, y, width: w, height: h } = el.getBoundingClientRect()
        return !w || !h || !!clip({ x, y, w, h }, area)
      })
    )
  }
  function confirm() {
    confirmed = { frame, places: places(frame), at: performance.now() }
    touched = false
  }
  // Nothing was reported since the last check a moment ago, and nothing has moved.
  const recently = () => performance.now() - confirmed.at <= 300
  function steady() {
    if (touched || gesture || frame !== confirmed.frame || !recently()) return false
    return [...confirmed.places].every(([el, { x, y, width, height }]) => {
      const now = el.getBoundingClientRect()
      return now.x === x && now.y === y && now.width === width && now.height === height
    })
  }
  function scrolled(verify: boolean) {
    const { frame: from, places } = confirmed
    const shift = (el: Element): [number, number] | undefined => {
      const before = places.get(el)
      if (!before || !el.isConnected) return
      const now = el.getBoundingClientRect()
      return [now.x - before.x, now.y - before.y]
    }
    if (!from.choices.length) {
      const by = [...places.keys()].map(shift)[0]
      return by ? { ...from, paths: from.paths.map((path) => resize(path, -1, ...by)) } : null
    }
    const now = reader()
    const move = (el: Element, { box }: Choice) => {
      const by = !verify || seen.current(el, now) === el ? shift(el) : undefined
      return by && { ...box, x: box.x + by[0], y: box.y + by[1] }
    }
    return rebind(from, move) ?? rebind(from, move, liveMode())
  }
  function equal(a: unknown[], b: unknown[]) {
    return a.length === b.length && a.every((entry, i) => entry === b[i])
  }
  function sameContent(next: Frame) {
    const now = reader()
    return (
      next.choices.every(({ el }) => resolve(el, now) === el) &&
      equal(stamp(next, false, evidence.points).checks, evidence.checks)
    )
  }

  function render() {
    raf = 0
    if (gesture?.dragged && gesture.path.tool !== 'comment') {
      const { path, op, original } = gesture
      // The outline follows the pointer while a large page is still being read.
      if (path.tool !== 'space' && !page.visitAll(performance.now() + 4)) {
        draw(original ? frame.choices : [], [], !!original, undefined, '', { path, op })
        return paint()
      }
      const hits = page.area(path, original ? frame.choices : []).map(choice)
      const active = new Set((original ? frame.base : frame.choices).filter((c) => c.active).map((c) => c.el))
      const count = hits.filter((c) => op === 'set' || active.has(c.el) === (op === 'subtract')).length
      draw(hits, [], !!original, undefined, '', { path, op, count })
    } else {
      // The handles show which element is being edited.
      const el = hover ?? (editing.on() ? undefined : focus)
      let preview = gesture?.original?.adjusted ? gesture.original : undefined
      let stroke: Point[] | undefined
      let opacity = 1
      if (settling && settling.frame !== frame) settling = undefined
      if (settling) {
        const now = performance.now()
        settling.start ??= now
        const progress = (now - settling.start) / settling.duration
        if (progress >= 1) settling = undefined
        else if ('loop' in settling) {
          stroke = settling.loop(progress)
          opacity = Math.max(0, (progress - 0.76) / 0.24)
        } else {
          // Only the canvas interpolates. History, keyboard adjustments and captures use the fitted frame.
          settling.current = settling.at(progress)
          preview = settling.current
        }
      }
      draw(
        frame.choices,
        preview ? [...frame.paths.slice(0, -1), preview] : frame.paths,
        adjusting,
        el ? page.record(el)?.box : undefined,
        el ? caption(el) : '',
        undefined,
        stroke,
        opacity,
        editing.on(),
      )
      if (settling) paint()
    }
  }
  function paint() {
    if (!raf) raf = requestAnimationFrame(render)
  }
  function stop() {
    settling = undefined
    if (gesture && canvas.hasPointerCapture(gesture.id)) canvas.releasePointerCapture(gesture.id)
    gesture = undefined
    hover = undefined
    paint()
  }
  const framed = () => !editing.on() && !!editable(frame.paths, frame.choices)
  function activate(next: Frame) {
    frame = next
    adjusting = framed()
    canvas.style.cursor = 'crosshair'
    refresh()
    if (!frozen) evidence = stamp(frame, true)
    confirm()
  }
  function change(next: Frame, options: { history?: boolean; fresh?: boolean; target?: Element } = {}) {
    stop()
    if (!options.history) {
      past.push(frame)
      if (past.length > 80) past.shift()
      future = []
    }
    activate(next)
    focus = options.target
    changed(undefined, undefined, options.fresh ? 'replace' : undefined)
  }
  function toggle(el: Element) {
    const current = frame.choices.find((c) => c.el === el)
    if (!current) return
    change(refine(frame, [{ ...current, active: !current.active }]))
  }
  /** A selection of only what must stay in it. */
  function kept(except?: Element): Frame {
    const choices = frame.choices.filter(({ el, active }) => active && el !== except && editing.held(el))
    return { ...empty(), choices: choices.map((c) => ({ ...c, region: undefined })) }
  }
  function select(hit: Hit, op: Operation, ctrl: boolean, e: PointerEvent) {
    const { x, y, w, h } = hit.box
    const direct = choice(hit)
    direct.point = [(e.clientX - x) / w, (e.clientY - y) / h]
    direct.inside = insideOf(hit.el, e.clientX, e.clientY)
    const old = frame.choices.find((c) => c.el === hit.el)
    // While the page is edited, a click only moves the handles. A pin stays where it was put.
    if (tool === 'comment' && !editing.on()) direct.pinned = true
    else if (old?.pinned) Object.assign(direct, { pinned: true, point: old.point })
    if (ctrl && old) return toggle(hit.el)
    if (op === 'set') {
      // Reopening the same pin focuses its editor without adding an undo step.
      if (
        old?.active &&
        frame.choices.length === 1 &&
        !frame.paths.length &&
        !frame.manual.length &&
        !!old.pinned === !!direct.pinned &&
        sameBox(old.box, direct.box) &&
        old.point?.[0] === direct.point[0] &&
        old.point[1] === direct.point[1] &&
        (frozen || sameContent(frame))
      )
        return changed(undefined, false, 'repeat')
      const others = kept(hit.el)
      others.choices.push(direct)
      return change(others, { fresh: true, target: others.choices.length > 1 ? hit.el : undefined })
    }
    if (op === 'subtract' && !old?.active) return
    const update = [{ ...direct, active: op === 'add' }]
    change(refine(frame, update), { target: op === 'add' ? hit.el : undefined })
  }
  // The child under the clicked point, else the one navigation came from, else the first visible one.
  function childOf(el: Element, at?: Point) {
    const nearest = (parent: Element): Hit[] =>
      Array.from(parent.children).flatMap((child) => page.record(child) ?? nearest(child))
    const hits = nearest(el)
    const under = at && hits.findLast((hit) => inside(hit.box, ...at) && page.exposed(hit))
    if (under) return under.el
    const known = children.get(el)
    if (known && el.contains(known) && page.record(known)) return known
    return hits.find((hit) => page.exposed(hit))?.el
  }
  function navigate(up: boolean, active?: Element) {
    refresh()
    const el = focus ?? active ?? frame.choices.findLast((c) => c.active)?.el
    if (!el) return
    const current = frame.choices.find((c) => c.el === el)
    const spot = current?.point && pinPosition(current.box, current.point)
    let target: Element | undefined
    if (up) {
      for (let p = el.parentElement; p; p = p.parentElement)
        if (page.record(p)) {
          children.set(p, el)
          target = p
          break
        }
    } else target = childOf(el, spot && [spot.x, spot.y])
    const hit = target && page.record(target)
    if (!hit || !page.exposed(hit)) return
    const replacement = choice(hit)
    const b = hit.box
    if (spot && inside(b, spot.x, spot.y)) {
      replacement.point = [(spot.x - b.x) / b.w, (spot.y - b.y) / b.h]
      replacement.pinned = current?.pinned
    }
    const update = current ? [{ ...current, active: editing.held(el) }, replacement] : [replacement]
    change(refine(frame, update), { target: hit.el })
  }
  function gripAt(path: Outline, [x, y]: Point) {
    const b = bounds(path)
    const index = anchors.findIndex(([u, v]) => Math.hypot(x - b.x - u * b.w, y - b.y - v * b.h) <= 8)
    return index >= 0 ? index : (frame.paths.length || frame.manual.length) && inside(b, x, y) ? -1 : -2
  }
  function adjustmentPath(e: PointerEvent) {
    if (!adjusting || e.ctrlKey || e.metaKey) return
    if (settling?.frame === frame && 'current' in settling && settling.start !== undefined)
      return settling.current
    return editable(frame.paths, frame.choices)
  }
  function down(e: PointerEvent) {
    if (gesture || e.button !== 0 || !e.isPrimary) return
    if (!frozen) dirty = true
    refresh('gesture')
    const start: Point = [e.clientX, e.clientY]
    const ctrl = e.ctrlKey || e.metaKey
    const path = adjustmentPath(e)
    settling = undefined
    const grip = path ? gripAt(path, start) : -1
    const original = grip === -2 ? undefined : path
    const hit = tool === 'comment' ? page.point(...start) : undefined
    gesture = {
      target: hit && { el: hit.el, seen: frozen ? undefined : seen.read(hit.el) },
      id: e.pointerId,
      start,
      dragged: false,
      grip: original ? grip : -1,
      original,
      toggle: ctrl,
      op: original ? frame.op : ctrl ? 'add' : operation,
      path: original ?? { tool, points: [start] },
    }
    hover = focus = undefined
    canvas.setPointerCapture(e.pointerId)
    canvas.focus({ preventScroll: true })
    e.preventDefault()
  }
  const onPage = (e: PointerEvent): Point => [
    Math.max(0, Math.min(innerWidth, e.clientX)),
    Math.max(0, Math.min(innerHeight, e.clientY)),
  ]
  /** Shows what a press would take. */
  function point(e: PointerEvent, why: Reading = 'move') {
    const p = onPage(e)
    refresh(why)
    const path = adjustmentPath(e)
    const grip = path ? gripAt(path, p) : -2
    canvas.style.cursor =
      grip === -2
        ? 'crosshair'
        : grip === -1
          ? 'move'
          : ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'][grip % 4]
    const target = grip === -2 && tool === 'comment' ? page.point(...p)?.el : undefined
    const next =
      target &&
      frame.choices.length === 1 &&
      frame.choices[0].active &&
      frame.choices[0].el === target &&
      operation === 'set' &&
      !e.ctrlKey &&
      !e.metaKey
        ? undefined
        : target
    if (next !== hover) {
      hover = next
      paint()
    }
  }
  function move(e: PointerEvent) {
    resting = e
    if (!gesture) return point(e)
    const p = onPage(e)
    if (e.pointerId !== gesture.id) return
    const { start, path, grip } = gesture
    if (Math.max(Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1])) >= 3) gesture.dragged = true
    if (gesture.original)
      gesture.path = resize(gesture.original, grip, p[0] - start[0], p[1] - start[1], [
        innerWidth,
        innerHeight,
      ])
    else if (tool === 'loop') {
      const [x, y] = path.points.at(-1)!
      if (Math.hypot(x - p[0], y - p[1]) >= 1) path.points.push(p)
    } else path.points = [start, p]
    paint()
  }
  function onSelection(p: Point) {
    const group = loopBox(frame.paths, frame.choices)
    if (group) return inside(group, ...p)
    const active = frame.choices.filter((c) => c.active)
    return (
      active.some((c) => inside(c.box, ...p)) ||
      visibleRegions(frame.paths, active.length > 0).some((region) => inside(region, ...p))
    )
  }
  function up(e: PointerEvent) {
    if (!gesture || gesture.id !== e.pointerId) return
    move(e)
    const { path, op, toggle, target, dragged, original, start, grip } = gesture
    stop()
    refresh()
    const plainClick = !dragged && !toggle && !e.shiftKey && !e.altKey
    if (!dragged && original?.adjusted && original !== frame.paths.at(-1)) return animateFit(original, frame)
    if ((!original || !dragged) && tool === 'comment') {
      const hit = page.point(e.clientX, e.clientY)
      if (!target && !hit && plainClick && op === 'set') return clearSelection()
      if (!frozen && (!target || resolve(target.el, undefined, target.seen) !== hit?.el)) return
      if (hit) {
        select(hit, op, toggle, e)
        if (!editing.on() && frame.choices.some((c) => c.el === hit.el && c.active)) onComment?.()
      }
      return
    }
    if (original) {
      if (dragged) adjustPath(path, grip)
      return
    }
    const b = bounds(path)
    if (b.w < 3 || b.h < 3) {
      if (toggle) {
        const hit = page.point(e.clientX, e.clientY)
        if (hit) select(hit, op, true, e)
      } else if (plainClick && op === 'set' && !onSelection(start)) clearSelection()
      return
    }
    const others = op === 'set' ? kept() : empty()
    const next = others.choices.length
      ? shape(others, path, page.area(path).map(choice), 'add', false)
      : shape(frame, path, page.area(path).map(choice), op, false)
    if (next === frame) return
    change(next, { fresh: op === 'set' })
    if (path.tool === 'loop' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const box = loopBox(next.paths, next.choices)
      if (box) settling = { frame: next, duration: 280, loop: loopTransition(path.points, box) }
    }
  }
  function finishAdjustment() {
    adjusting = false
    canvas.style.cursor = 'crosshair'
  }
  function clearSelection() {
    if (!frame.choices.length && !frame.paths.length) return
    change(empty())
  }
  function abort() {
    if (gesture) {
      stop()
      return true
    }
    if (!adjusting) return false
    finishAdjustment()
    paint()
    changed(undefined, true)
    return true
  }
  function adjustPath(path: Outline, grip = -1) {
    const hits = page.area(path, frame.choices).map(choice)
    const direct = new Map(frame.choices.filter((c) => c.point).map((c) => [c.el, c]))
    for (const hit of hits) {
      const previous = direct.get(hit.el)
      if (previous) {
        hit.point = previous.point
        hit.pinned = previous.pinned
      }
    }
    const next = shape(frame, { ...path, adjusted: true }, hits, frame.op, true)
    const fitted = grip >= 0 && hits.length && fitOnResize() ? fitAdjustment(next) : next
    change(fitted)
    if (fitted !== next) animateFit(path, fitted)
  }
  function animateFit(path: Outline, fitted: Frame) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const transition = resizeTransition(path, fitted.paths.at(-1)!)
    if (transition) settling = { frame: fitted, current: path, ...transition }
  }
  function key(e: KeyboardEvent) {
    const delta = selectionArrow(e)
    if (!delta || !nudge(delta.dx, delta.dy)) return
    e.preventDefault()
    e.stopPropagation()
  }
  function nudge(dx: number, dy: number) {
    if (!adjusting || gesture || canvas.inert || canvas.hidden || canAdjust?.() === false) return false
    const original = editable(frame.paths, frame.choices)
    if (!original) return false
    refresh()
    const path = resize(original, -1, dx, dy, [innerWidth, innerHeight])
    if (path.points.some(([x, y], i) => x !== original.points[i][0] || y !== original.points[i][1]))
      adjustPath(path)
    return true
  }
  const liveMode = () => (fitOnResize() ? 'follow' : 'fixed')
  function bind(f: Frame, restyle = false) {
    const next = rebind(
      f,
      (el, c) => {
        const hit = page.record(el)
        return hit && page.exposed(hit, c.point) ? hit.box : undefined
      },
      restyle ? liveMode() : 'strict',
    )
    return next?.paths.every((path) =>
      path.points.every(([x, y]) => x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight),
    )
      ? next
      : null
  }
  /** Learns how these elements and those around them look now, so that an edit is not a change of the page. */
  function relearn(edited: Element[]) {
    const known = new Set(
      [frame, ...past, ...future]
        .flatMap(({ choices, manual, base }) => [...choices, ...manual, ...base])
        .map(({ el }) => el),
    )
    seen.remember(
      [...known].filter(
        (el) => el.isConnected && edited.some((one) => seen.item(el).contains(one) || one.contains(el)),
      ),
    )
  }
  const placeOf = (el: Element) => {
    const { x, y, width: w, height: h } = el.getBoundingClientRect()
    return page.record(el)?.box ?? (w && h ? { x, y, w, h } : undefined)
  }
  function updateHistory(replace: (old: Frame) => Frame) {
    const update = (old: Frame) => {
      const current = replace(old)
      return rebind(current, (el) => page.record(el)?.box, liveMode()) ?? current
    }
    past = past.map(update)
    future = future.map(update)
  }
  // Every element of a step as it is now, or nothing when one of them is no longer itself.
  function follow({ choices, manual, base }: Frame) {
    const updates = new Map<Element, Element>()
    const now = reader()
    for (const { el } of [...choices, ...manual, ...base]) {
      if (updates.has(el)) continue
      const current = resolve(el, now)
      if (!current) return
      updates.set(el, current)
    }
    return updates
  }
  function transfer(old: Frame, updates: Map<Element, Element>): Frame {
    const move = (c: Choice) => ({ ...c, el: updates.get(c.el) ?? c.el })
    return { ...old, choices: old.choices.map(move), base: old.base.map(move), manual: old.manual.map(move) }
  }
  function reconcile() {
    if (gesture || !frame.choices.length || frame.paths.some((p) => p.tool === 'space')) return false
    const updates = follow(frame)
    if (!updates) return false
    const replace = (old: Frame) => transfer(old, updates)
    const next = bind(replace(frame), true)
    if (!next || !equal(stamp(next, false, evidence.points).coverage, evidence.coverage)) return false
    // The outline is a hit test for a new gesture. On reflow we already verified
    // identity and visibility, and a manual outline may no longer cover its targets.
    if (
      next.choices.some(({ box }, i) => !sameBox(frame.choices[i].box, box)) ||
      [...updates].some(([from, to]) => from !== to)
    )
      updateHistory(replace)
    frame = next
    if (focus) focus = updates.get(focus) ?? focus
    if (hover) hover = updates.get(hover)
    evidence = stamp(frame, true)
    confirm()
    paint()
    changed(updates)
    return true
  }
  function history(from: Frame[], to: Frame[]) {
    if (!from.length) return
    if (!frozen) dirty = true
    refresh()
    const step = from.at(-1)!
    const updates = frozen ? new Map<Element, Element>() : follow(step)
    const next = updates && bind(transfer(step, updates))
    if (!next) return unavailable()
    to.push(frame)
    from.pop()
    change(next, { history: true })
  }
  function reset() {
    stop()
    finishAdjustment()
    focus = undefined
    frame = empty()
    evidence = stamp(frame)
    confirm()
    past = []
    future = []
    cancelAnimationFrame(raf)
    render()
  }
  /** `resized` says that the elements had other sizes when the snapshot was taken. */
  function restore(snapshot: Snapshot, resized = false) {
    if (!frozen) dirty = true
    refresh('gesture')
    const byRef = new Map<number, Choice>()
    const saved = snapshot.adjustment
    const taken = new Set<Element>()
    const all = [...snapshot.subjects, ...(snapshot.excluded ?? []), ...(saved?.removed ?? [])]
    const now = reader(),
      name = selectors()
    for (const subject of all) {
      const { el } = locate(subject, now, name)
      if (!el || !page.record(el) || taken.has(el) || byRef.has(subject.ref)) return false
      taken.add(el)
      byRef.set(subject.ref, {
        el,
        box: subject.box,
        active: snapshot.subjects.includes(subject),
        point: subject.pin,
        pinned: !!subject.pin,
      })
    }
    const restored = { ...empty(), paths: snapshot.outlines, choices: [...byRef.values()] }
    restored.op = restored.paths.at(-1)?.op ?? 'set'
    if (saved) {
      for (const key of ['choices', 'base', 'manual'] as const) {
        restored[key] = []
        for (const { ref, active, point, region, pinned } of saved[key]) {
          const c = byRef.get(ref)
          if (!c) return false
          restored[key].push({ ...c, active, point, region, pinned })
        }
      }
    }
    const next = bind(restored, resized)
    if (!next) return false
    const path = next.paths.at(-1)
    if (path && !saved) {
      const hits = new Set(page.area(path).map((h) => h.el))
      next.manual = next.choices.filter((c) => !c.active || !hits.has(c.el))
    }
    reset()
    activate(next)
    render()
    return true
  }
  const opts = { signal: events.signal }
  canvas.addEventListener('pointerdown', down, opts)
  canvas.addEventListener('pointermove', move, opts)
  canvas.addEventListener('pointerup', up, opts)
  canvas.addEventListener('pointercancel', stop, opts)
  canvas.addEventListener(
    'lostpointercapture',
    () => {
      if (gesture) stop()
    },
    opts,
  )
  canvas.addEventListener(
    'pointerleave',
    () => {
      resting = hover = undefined
      paint()
    },
    opts,
  )
  canvas.addEventListener('keydown', key, opts)
  canvas.style.cursor = 'crosshair'
  render()
  return {
    get drawing() {
      return !!gesture
    },
    invalidate(changes?: Parameters<typeof hidden.expire>[0]) {
      if (frozen) return
      dirty = true
      touched ||= near(changes)
      hidden.expire(changes)
    },
    get state(): PickerState {
      return {
        navigationTarget: focus,
        tool,
        operation,
        choices: frame.choices,
        base: frame.base,
        manual: frame.manual,
        bounds: limits(frame),
        outlines: frame.paths,
        adjusting,
        undo: !!past.length,
        redo: !!future.length,
      }
    },
    tool(value: Tool) {
      stop()
      tool = value
      finishAdjustment()
      changed(undefined, true)
    },
    operation(value: Operation) {
      finishAdjustment()
      paint()
      operation = value
      changed(undefined, true)
    },
    adjust() {
      if (!editable(frame.paths, frame.choices)) return
      stop()
      adjusting = !adjusting
      canvas.style.cursor = adjusting ? 'move' : 'crosshair'
      canvas.focus({ preventScroll: true })
      changed(undefined, true)
    },
    add(el: Element) {
      refresh()
      const hit = page.record(el)
      if (!hit || !page.exposed(hit)) return 'invalid'
      const old = frame.choices.find((c) => c.el === el)
      if (old?.active) return 'selected'
      change(refine(frame, [{ ...old, ...choice(hit) }]), { target: el })
      return 'added'
    },
    toggle,
    nudge,
    highlight(el: Element | null) {
      hover = el ?? undefined
      paint()
    },
    focus(el: Element) {
      focus = el
      paint()
    },
    parent: (active?: Element) => navigate(true, active),
    child: (active?: Element) => navigate(false, active),
    undo: () => history(past, future),
    redo: () => history(future, past),
    clearSelection,
    abort,
    reset,
    restore,
    /** Takes the handles away or gives them back after `editing` has changed. */
    modify() {
      adjusting = framed()
      canvas.style.cursor = 'crosshair'
      paint()
      changed(undefined, true)
    },
    /** Selects this very element, also inside a link or a button that a click takes whole. */
    choose(el: Element) {
      refresh()
      const hit = page.record(el)
      if (!hit) return false
      const others = kept(el)
      others.choices.push(choice(hit))
      change(others, { fresh: true, target: el })
      return true
    },
    /** Takes the page as it is after an edit: these are the same elements, whatever they show now. */
    restyle(edited: Element[] = []) {
      if (frozen || gesture) return false
      dirty = true
      refresh()
      if (edited.length) relearn(edited)
      const next = bind(frame, true) ?? rebind(frame, placeOf, liveMode())
      if (!next) return false
      frame = next
      updateHistory((old) => old)
      evidence = stamp(frame, true)
      confirm()
      paint()
      return true
    },
    reflow() {
      cancelAnimationFrame(raf)
      if (frozen) {
        render()
        return width === innerWidth && height === innerHeight
      }
      dirty = false
      page = read()
      const next = bind(frame)
      if (!next || !sameContent(next)) {
        render()
        return false
      }
      frame = next
      confirm()
      render()
      return true
    },
    /** Whether the selection is still itself. `recent` accepts the answer of a moment ago. */
    sync(recent = false) {
      if (frozen) return this.valid()
      if (recent && steady()) return true
      const shown = frame
      frame = confirmed.frame
      const same = this.valid()
      if (same || reconcile()) {
        const back = same && shown !== frame
        confirm()
        if (back) {
          paint()
          changed(new Map())
        }
        return true
      }
      frame = shown
      // An area has no element to follow, only what is under it.
      if (frame === confirmed.frame || !this.valid()) return false
      confirm()
      changed(new Map())
      return true
    },
    /** Moves the outline with a scrolled page. `verify` also proves that the elements are the same. */
    follow(verify = false) {
      if (frozen || gesture) return false
      const next = scrolled(verify)
      if (!next) return false
      frame = next
      paint()
      if (verify) changed(new Map())
      return true
    },
    /** The selection is on the page, but not in full view. */
    get away() {
      return frame !== confirmed.frame
    },
    valid() {
      if (frozen) return width === innerWidth && height === innerHeight
      if (!frame.choices.length && !frame.paths.length) return true
      dirty = true
      refresh('check')
      const next = bind(frame)
      return (
        !!next && next.choices.every(({ box }, i) => sameBox(frame.choices[i].box, box)) && sameContent(next)
      )
    },
    destroy() {
      events.abort()
      stop()
      hidden.stop()
      cancelAnimationFrame(raf)
    },
  }
}
