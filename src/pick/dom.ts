import { identity, selectors } from '#src/inspect/index.ts'
import RBush from 'rbush'
import { inside, type Box } from '#src/model/geometry.ts'
import type { Choice, Outline } from '#src/pick/types.ts'
import { bounds, mask } from '#src/pick/geometry.ts'
import { holdsFixed, passiveNow, raised, sight, type Passive } from '#src/pick/paint.ts'

type Range = { minX: number; minY: number; maxX: number; maxY: number }
export type Hit = Range & {
  el: Element
  box: Box
  // The link or button around this element. Picking takes it whole; navigation goes inside.
  owner?: Element
  frozen?: ReturnType<typeof identity>
  order: number
  control: boolean
  leaf: boolean
  layout: boolean
}
const range = ({ x, y, w, h }: Box): Range => ({ minX: x, minY: y, maxX: x + w, maxY: y + h })
const controls =
  'button,input,label,textarea,select,a[href],video,img,svg,canvas,iframe,[role=button],[role=checkbox],[role=tab],[role=link]'
const opaque = 'input,textarea,select,video,img,svg,canvas,iframe'
type Spot = readonly [u: number, v: number]
// The middle goes first: it answers for most elements.
const spots: Spot[] = [
  [0.5, 0.5],
  [0.1, 0.1],
  [0.9, 0.9],
  [0.9, 0.1],
  [0.1, 0.9],
  [0.5, 0.1],
  [0.5, 0.9],
  [0.1, 0.5],
  [0.9, 0.5],
]
function lazily<T>(find: () => T) {
  let value: T | undefined
  return () => (value ??= find())
}

// Where descendants may show, by their position. An absolute or fixed element is not
// clipped by the scrolling ancestors between it and its containing block. Such elements are
// few, and what holds them takes many styles to tell, so nothing is read until one asks.
type Clips = { flow: Range; absolute: () => Range; fixed: () => Range; faded: boolean; owner?: Element }
type Measured = { hit?: Hit; inner?: Clips }

/**
 * The page as it is now. A live page measures only the elements it is asked about and visits
 * the whole document for an area. A frozen page records everything at once, before it changes.
 */
export function indexPage(host: Element, frozen: boolean, hidden: () => Passive[] = () => passiveNow(host)) {
  const measured = new Map<Element, Measured | undefined>()
  const parents = new Map<Element, Element>()
  const viewport = { minX: 0, minY: 0, maxX: innerWidth, maxY: innerHeight }
  const root: Clips = { flow: viewport, absolute: () => viewport, fixed: () => viewport, faded: false }
  function measure(el: Element): Measured | undefined {
    if (measured.has(el)) return measured.get(el)
    const parent = el === document.body ? root : el.parentElement && measure(el.parentElement)?.inner
    const result = parent ? read(el, parent) : undefined
    measured.set(el, result)
    return result
  }
  function read(el: Element, parent: Clips): Measured | undefined {
    if (el === host || el.matches('script,style,template,noscript,link,meta')) return
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.contentVisibility === 'hidden') return
    const { position } = style
    const above = raised(el, position)
    const faded = (!above && parent.faded) || +style.opacity === 0
    const clip = above
      ? viewport
      : position === 'fixed'
        ? parent.fixed()
        : position === 'absolute'
          ? parent.absolute()
          : parent.flow
    const rect = el.getBoundingClientRect()
    const minX = Math.max(clip.minX, rect.left),
      minY = Math.max(clip.minY, rect.top)
    const maxX = Math.min(clip.maxX, rect.right),
      maxY = Math.min(clip.maxY, rect.bottom)
    const control = el.matches(controls)
    let hit: Hit | undefined
    if (el !== document.body && !faded && maxX > minX && maxY > minY && style.visibility === 'visible') {
      const leaf =
        control ||
        !el.childElementCount ||
        Array.prototype.some.call(el.childNodes, (n: Node) => n.nodeType === 3 && n.nodeValue?.trim())
      // A repeated row of panes is usually a layout boundary, not the user's
      // target. Leave the panes individually addressable inside one outline.
      const layout =
        el.localName === 'main' ||
        (!control &&
          maxY - minY >= 160 &&
          el.childElementCount > 1 &&
          /flex|grid/.test(style.display) &&
          Array.from(el.children).filter((child) => {
            const rect = child.getBoundingClientRect()
            return rect.width > 0 && rect.height >= (maxY - minY) * 0.82 && rect.width < (maxX - minX) * 0.92
          }).length >= 2)
      hit = {
        el,
        order: 0,
        owner: parent.owner,
        control,
        leaf,
        layout,
        minX,
        minY,
        maxX,
        maxY,
        box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
      }
    }
    if (!el.childElementCount || el.matches(opaque)) return { hit }
    let flow = clip
    if (el !== document.body && style.display !== 'contents') {
      const x = style.overflowX !== 'visible',
        y = style.overflowY !== 'visible'
      if (x || y) {
        const scaleX = 'offsetWidth' in el && el.offsetWidth ? rect.width / Number(el.offsetWidth) : 1,
          scaleY = 'offsetHeight' in el && el.offsetHeight ? rect.height / Number(el.offsetHeight) : 1
        const left = rect.left + el.clientLeft * scaleX,
          top = rect.top + el.clientTop * scaleY
        flow = {
          minX: x ? Math.max(clip.minX, left) : clip.minX,
          minY: y ? Math.max(clip.minY, top) : clip.minY,
          maxX: x ? Math.min(clip.maxX, left + el.clientWidth * scaleX) : clip.maxX,
          maxY: y ? Math.min(clip.maxY, top + el.clientHeight * scaleY) : clip.maxY,
        }
      }
    }
    const holds = lazily(() => holdsFixed(style))
    const inner = {
      flow,
      absolute: lazily(() => (position !== 'static' || holds() ? flow : parent.absolute())),
      fixed: lazily(() => (holds() ? flow : above ? viewport : parent.fixed())),
      faded,
      owner: parent.owner ?? (control ? el : undefined),
    }
    return { hit, inner }
  }
  // Most of a long page lies outside the window, and a box alone tells that. The styles of an
  // element, and of what surrounds it, are read only when it can be seen.
  const found: Hit[] = []
  let left: Element | null = document.body
  /** Whether what is inside may show. */
  function visit(el: Element) {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    if (right <= 0 || bottom <= 0 || left >= viewport.maxX || top >= viewport.maxY)
      return el.localName !== 'svg'
    const result = measure(el)
    if (result?.hit) {
      result.hit.order = found.length
      found.push(result.hit)
    }
    return !!result?.inner
  }
  /** Goes on with the whole page and tells whether it is done. A large one takes many frames. */
  function visitAll(until = Infinity) {
    for (let i = 1; left; i++) {
      const el: Element = left
      let next = visit(el) ? el.firstElementChild : null
      if (frozen && next) for (const child of el.children) parents.set(child, el)
      for (let up: Element | null = el; !next && up && up !== document.body; up = up.parentElement)
        next = up.nextElementSibling
      left = next
      if (i % 32 === 0 && performance.now() > until) break
    }
    return !left
  }
  function everything() {
    visitAll()
    return found
  }
  const recorded = new Map<Element, Hit>()
  const record = (el: Element) => (frozen ? recorded.get(el) : measure(el)?.hit)
  const stack = sight(host, hidden, (el) => measure(el)?.hit)
  function front(x: number, y: number) {
    return stack(x, y).at(0)
  }
  // Every frame of a drag, and then the check of its result, ask about the same nine points of
  // the same elements. Hit tests take most of their time.
  const answers = new Map<string, Element | undefined>()
  function frontAt({ x, y, w, h }: Box, [u, v]: Spot) {
    const [left, top] = [x + u * w, y + v * h]
    const key = left + ' ' + top
    if (!answers.has(key)) answers.set(key, front(left, top))
    return answers.get(key)
  }
  function visibleAt(hit: Hit, spot: Spot) {
    const el = frontAt(hit.box, spot)
    return !!el && hit.el.contains(el)
  }
  const visible = new Map<Hit, Set<Spot>>()
  function exposed(hit: Hit, point?: Spot) {
    if (frozen) return visible.has(hit)
    return (point && visibleAt(hit, point)) || spots.some((spot) => visibleAt(hit, spot))
  }
  // Nothing overlaps most elements, so one point answers for all nine of them.
  function visiblePoints(hit: Hit, all: RBush<Hit>) {
    const clear =
      hit.el.getClientRects().length === 1 &&
      visibleAt(hit, [0.5, 0.5]) &&
      !all
        .search(hit)
        .some(
          (other) =>
            Math.min(hit.maxX, other.maxX) > Math.max(hit.minX, other.minX) &&
            Math.min(hit.maxY, other.maxY) > Math.max(hit.minY, other.minY) &&
            !hit.el.contains(other.el) &&
            !other.el.contains(hit.el),
        )
    return new Set(spots.filter((spot) => clear || visibleAt(hit, spot)))
  }
  if (frozen) {
    const hits = everything()
    const all = new RBush<Hit>().load(hits)
    const find = selectors()
    for (const hit of hits) {
      const points = visiblePoints(hit, all)
      if (!points.size) continue
      visible.set(hit, points)
      hit.frozen = identity(hit.el, find)
      recorded.set(hit.el, hit)
    }
  }
  let tree: RBush<Hit> | undefined
  function targets() {
    if (!tree) {
      const hits = frozen ? Array.from(recorded.values()) : everything()
      tree = new RBush<Hit>().load(hits.filter((hit) => !hit.owner))
    }
    return tree
  }

  // DOM order alone loses a tooltip painted above a later sibling. Resolve
  // intersecting branches while the real popup still exists, before focus moves.
  const behind = new Map<Hit, Set<Hit>>()
  if (frozen)
    for (const a of targets().all()) {
      for (const b of targets().search(a)) {
        if (a.order >= b.order || a.el.contains(b.el)) continue
        const x = Math.max(a.minX, b.minX),
          y = Math.max(a.minY, b.minY)
        const right = Math.min(a.maxX, b.maxX),
          bottom = Math.min(a.maxY, b.maxY)
        if (right <= x || bottom <= y) continue
        const layers = stack((x + right) / 2, (y + bottom) / 2)
        const first = layers.indexOf(a.el),
          second = layers.indexOf(b.el)
        if (first < 0 || (second >= 0 && second < first)) continue
        if (!behind.has(a)) behind.set(a, new Set())
        behind.get(a)!.add(b)
      }
    }

  function frontHit(x: number, y: number) {
    if (frozen) {
      const hits = targets()
        .search({ minX: x, minY: y, maxX: x, maxY: y })
        .sort((a, b) => b.order - a.order)
      return hits.find((hit) => !hits.some((other) => behind.get(other)?.has(hit)))
    }
    for (let el = front(x, y); el; el = el.parentElement ?? undefined) {
      const hit = record(record(el)?.owner ?? el)
      if (hit && inside(hit.box, x, y)) return hit
    }
  }

  function point(x: number, y: number) {
    const hit = frontHit(x, y)
    if (!hit || hit.leaf) return hit
    const { x: left, y: top, w, h } = hit.box
    if (!hit.layout && !(left === 0 && top === 0 && w === viewport.maxX && h === viewport.maxY)) return hit
  }

  function area(path: Outline, previous: Choice[] = []) {
    if (path.tool === 'space') return []
    const test = mask(path),
      b = bounds(path)
    function qualifies(hit: Hit) {
      const { x, y, w, h } = hit.box
      const within = spots.filter(([u, v]) => test(x + w * u, y + h * v))
      // A dragged edge often lands in the final column's padding. Compare
      // overlap per axis so a wide sweep cannot compensate for a shallow one.
      const crossed = (start: number, size: number, lo: number, span: number) =>
        Math.min(start + size, lo + span) - Math.max(start, lo) >= 0.85 * size
      const covered =
        within.length >= (path.tool === 'box' ? 6 : 9) && crossed(x, w, b.x, b.w) && crossed(y, h, b.y, b.h)
      return (
        (covered || (hit.leaf && within.length >= 3)) &&
        within.some((spot) => (frozen ? visible.get(hit)!.has(spot) : visibleAt(hit, spot)))
      )
    }
    // Area scans visit parents first. Keep a directly picked child ahead of
    // enclosing wrappers while the adjusted frame still covers that child.
    const direct = new Set<Element>()
    const wrappers = new Set<Element>()
    const parent = (el: Element) => (frozen ? parents.get(el) : el.parentElement)
    const inner: Hit[] = []
    for (const { el, point, active } of previous) {
      const hit = record(el)
      if (!active || !hit || !(point || hit.owner) || !qualifies(hit)) continue
      direct.add(el)
      if (hit.owner) inner.push(hit)
      for (let ancestor = parent(el); ancestor; ancestor = parent(ancestor)) wrappers.add(ancestor)
    }
    const hits: Hit[] = []
    let selected: Element | undefined
    for (const hit of [...targets().search(range(b)), ...inner].sort((a, b) => a.order - b.order)) {
      if (
        !direct.has(hit.el) &&
        (hit.layout || wrappers.has(hit.el) || selected?.contains(hit.el) || !qualifies(hit))
      )
        continue
      hits.push(hit)
      selected = hit.el
    }
    return hits
  }
  function samples(b: Box, count = spots.length) {
    return spots.slice(0, count).map((spot) => frontAt(b, spot))
  }
  return { record, point, area, exposed, samples, visitAll }
}
