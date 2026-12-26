import RBush from 'rbush'

const controls = 'button,input,textarea,select,a[href],[role=button],[role=checkbox],[role=tab],[role=link]'
const media = 'img,video,svg,canvas,iframe'
const silent = 'script,style,template,noscript,link,meta'
const decoration = '[aria-hidden=true],[role=presentation],[role=none],img[alt=""]'
const set = (value?: string) => !!value && value !== 'none' && value !== 'normal'

/** Whether the element lies above the page: an open popover or dialog, or a full screen. */
export const raised = (el: Element, position: string) =>
  (position === 'fixed' || position === 'absolute') && el.matches(':popover-open,:modal,:fullscreen')

/** Whether fixed descendants are placed, and clipped, by this element instead of the viewport. */
export function holdsFixed(style: CSSStyleDeclaration) {
  return (
    [style.transform, style.translate, style.rotate, style.scale].some(set) ||
    [style.perspective, style.filter, style.backdropFilter].some(set) ||
    /transform|translate|rotate|scale|perspective|filter/.test(style.willChange) ||
    /paint|layout|strict|content/.test(style.contain) ||
    style.contentVisibility === 'auto'
  )
}

type Step = { el: Element; z: number }
/** Units the element is painted in, from the root stacking context down (CSS 2.2, appendix E). */
function steps(el: Element) {
  const result: Step[] = []
  let placed = false
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (raised(node, style.position)) {
      result.unshift({ el: node, z: Infinity })
      break
    }
    const ordered =
      style.zIndex !== 'auto' &&
      (style.position !== 'static' ||
        /flex|grid/.test(node.parentElement ? getComputedStyle(node.parentElement).display : ''))
    const context =
      ordered ||
      style.position === 'fixed' ||
      style.position === 'sticky' ||
      +style.opacity < 1 ||
      holdsFixed(style) ||
      set(style.mixBlendMode) ||
      set(style.clipPath) ||
      set(style.maskImage) ||
      style.isolation === 'isolate'
    // A positioned descendant without a z-index escapes to the surrounding context.
    if (context || (style.position !== 'static' && !placed)) {
      result.unshift({ el: node, z: ordered ? +style.zIndex : 0 })
      placed = true
    }
  }
  return result
}
function above(a: Element, b: Element) {
  const [x, y] = [steps(a), steps(b)]
  const later = (p: Element, q: Element) => !!(q.compareDocumentPosition(p) & 4)
  for (let i = 0; ; i++) {
    const [p, q] = [x[i], y[i]]
    if (p && q && p.el === q.el) continue
    if (p && q) return p.z === q.z ? later(p.el, q.el) : p.z > q.z
    // The background of a context lies under everything painted in it.
    if (p) return p.z >= 0 || y[i - 1]?.el === b
    if (q) return q.z < 0 && x[i - 1]?.el !== a
    return later(a, b)
  }
}

function opaque(style: CSSStyleDeclaration) {
  const alpha = /^rgba\(.*,\s*([\d.]+)\)$|\/\s*([\d.]+)\)$/.exec(style.backgroundColor)
  return (
    !!style.backgroundColor &&
    style.backgroundColor !== 'transparent' &&
    +(alpha?.[1] ?? alpha?.[2] ?? 1) >= 0.5
  )
}
const ownText = (el: Element) =>
  Array.from(el.childNodes).filter((node) => node.nodeType === 3 && node.nodeValue?.trim())

export type Passive = { el: Element; shows: 'box' | 'text' | 'media' }
/**
 * How an element shows that the browser leaves out of hit tests: `pointer-events: none`, as on
 * many disabled buttons and tooltips, or `inert`. A layer without content of its own is decoration.
 */
function passive(el: Element, inert: boolean): Passive['shows'] | undefined {
  const style = getComputedStyle(el)
  const through = style.pointerEvents === 'none'
  if (!through && !(inert && style.getPropertyValue('interactivity') === 'inert')) return
  // An inert part of the page is often hidden from screen readers too, and is still content.
  if (el.matches(silent) || (through && el.closest(decoration))) return
  // What is inside a picture belongs to it.
  if (el.parentElement?.closest(media)) return
  if (el.matches(controls)) return 'box'
  if (el.matches(media)) return 'media'
  if (opaque(style) && el.textContent?.trim()) return 'box'
  if (ownText(el).length) return through ? 'text' : 'box'
}
/** Most pages have nothing inert, and asking every element about it takes tens of milliseconds. */
const someInert = () => !!document.querySelector('[inert]')
const elements = (root: Element) => [root, ...root.querySelectorAll('*')]

/** Every passive element of the page as it is now. */
export function passiveNow(host: Element) {
  const result: Passive[] = []
  const inert = someInert()
  for (const el of elements(document.body)) {
    const shows = el === host ? undefined : passive(el, inert)
    if (shows) result.push({ el, shows })
  }
  return result
}

/** What asks: a press of the pointer, its movement or a check of the selection. */
export type Reading = 'gesture' | 'move' | 'check'

/**
 * Finding passive elements reads the style of the whole page. A page that keeps changing is
 * read again bit by bit, while the browser has nothing else to do, and `updated` tells that it
 * is done. A gesture does not wait for that: it reads only what the page has changed since. A
 * check does the same when that is little, and never has the whole page read.
 */
export function passiveList(host: Element, updated = () => {}) {
  let found = new Map<Element, Passive['shows']>()
  // Changes are numbered by the scan that will notice them.
  let scans = 0,
    complete = 0,
    changed = 1,
    unknown = 1
  const touched = new Map<Element, number>()
  let timer = 0,
    idle = 0,
    asked = false
  // Pages have thousands of passive icons, nearly all of them far from the window. The browser
  // tells which ones, but not in every frame: that alone takes milliseconds of each.
  const far = new Set<Element>()
  let moved = -Infinity
  function sort(entries: IntersectionObserverEntry[]) {
    for (const { target, isIntersecting } of entries)
      if (isIntersecting) far.delete(target)
      else far.add(target)
  }
  const options: IntersectionObserverInit & { delay: number } = { rootMargin: '100%', delay: 100 }
  const watch = new IntersectionObserver(sort, options)
  // Unobserving an element leaves its old reports in the queue. Read them before resetting it.
  const collect = () => sort(watch.takeRecords())
  function forget(el: Element) {
    watch.unobserve(el)
    far.delete(el)
  }
  // An element that has changed counts as near until the browser reports it again.
  function add(el: Element) {
    forget(el)
    if (resting) watch.observe(el)
  }
  // Watching thousands of elements costs the page milliseconds of each of its frames, so it
  // stops when the pointer rests.
  let resting = 0
  function rest() {
    resting = 0
    watch.disconnect()
    watch.takeRecords()
    far.clear()
  }
  function wake() {
    if (resting) clearTimeout(resting)
    else for (const el of found.keys()) watch.observe(el)
    resting = window.setTimeout(rest, 2000)
  }
  function near(why: Reading) {
    if (why !== 'check') wake()
    collect()
    const reported = performance.now() - moved > 200
    const result: Passive[] = []
    for (const [el, shows] of found) if (!reported || !far.has(el)) result.push({ el, shows })
    return result
  }
  function cancel() {
    clearTimeout(timer)
    if (idle) cancelIdleCallback(idle)
    timer = idle = 0
  }
  function affected(el: Element) {
    if (unknown > complete) return true
    if (!touched.size) return false
    for (let node: Element | null = el; node; node = node.parentElement) if (touched.has(node)) return true
    return false
  }
  function scan() {
    const number = ++scans
    asked = false
    const next: typeof found = new Map()
    const all = elements(document.body)
    const inert = someInert()
    let at = 0,
      spent = 0
    return function part(deadline?: IdleDeadline) {
      const start = performance.now()
      for (let i = 1; ; i++) {
        const el = all[at++]
        if (!el) break
        // The page may have removed it since the scan began.
        const shows = el !== host && el.isConnected && passive(el, inert)
        if (shows) next.set(el, shows)
        if (!deadline || i % 32) continue
        const time = performance.now() - start
        if (time < 3 || (time < 8 && deadline.timeRemaining() > 1)) continue
        spent += time
        idle = requestIdleCallback(part, { timeout: 200 })
        return
      }
      idle = 0
      collect()
      for (const el of found.keys()) if (!next.has(el)) forget(el)
      for (const el of next.keys()) if (!deadline || !found.has(el) || (far.has(el) && affected(el))) add(el)
      found = next
      wake()
      complete = number
      for (const [el, at] of touched) if (at <= number) touched.delete(el)
      if (!deadline) return
      spent += performance.now() - start
      timer = window.setTimeout(() => {
        timer = 0
        if (asked) refresh('move')
      }, 30 * spent)
      updated()
    }
  }
  function refresh(why: Reading) {
    if (changed <= complete) return
    if (why === 'gesture' && unknown > complete) {
      cancel()
      return scan()()
    }
    if (why === 'gesture' || (why === 'check' && touched.size <= 100)) {
      collect()
      const seen = new Set<Element>()
      const inert = someInert()
      for (const root of touched.keys())
        if (root.isConnected)
          for (const el of elements(root)) {
            if (seen.has(el)) continue
            seen.add(el)
            const shows = el !== host && passive(el, inert)
            if (shows) {
              found.set(el, shows)
              add(el)
            } else if (found.delete(el)) forget(el)
          }
    }
    if (why === 'check') return
    asked = true
    if (!timer && !idle) idle = requestIdleCallback(scan(), { timeout: 200 })
  }
  return {
    refresh,
    near,
    stop() {
      cancel()
      clearTimeout(resting)
      watch.disconnect()
    },
    /** The page changed these elements, or something unknown. It may as well only have moved. */
    expire(changes?: Iterable<Element> | 'moved') {
      if (changes === 'moved') {
        moved = performance.now()
        return
      }
      changed = scans + 1
      if (!changes) unknown = changed
      // A change of the whole page, such as a class of its body, waits for idle time.
      else
        for (const el of changes)
          if (el !== document.body && el !== document.documentElement) touched.set(el, changed)
      // Nobody has asked for a long time. Reading the whole page is cheaper than all of these.
      if (touched.size > 2000) {
        touched.clear()
        unknown = changed
      }
    },
  }
}

function textAt(el: Element, x: number, y: number) {
  const range = document.createRange()
  return ownText(el).some((node) => {
    range.selectNodeContents(node)
    return Array.from(range.getClientRects()).some(
      (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
    )
  })
}
// An empty layer over other content, such as a backdrop that waits for a click.
function clear(el: Element, below?: Element) {
  if (!below || below.contains(el) || el.childNodes.length || el.matches(controls + ',' + media)) return false
  const style = getComputedStyle(el)
  return (
    (style.position === 'absolute' || style.position === 'fixed') &&
    /^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(style.backgroundColor) &&
    ![style.backgroundImage, style.boxShadow].some(set) &&
    !['Top', 'Right', 'Bottom', 'Left'].some((side) =>
      parseFloat(style.getPropertyValue(`border-${side}-width`)),
    ) &&
    !['::before', '::after'].some((part) => set(getComputedStyle(el, part).content))
  )
}

type Range = { minX: number; minY: number; maxX: number; maxY: number }
/** What the user sees at a point, front to back. */
export function sight(host: Element, hidden: () => Passive[], visible: (el: Element) => Range | undefined) {
  let tree: RBush<Range & Passive> | undefined
  function index() {
    const boxes = hidden().flatMap((item) => {
      const { left: minX, top: minY, right: maxX, bottom: maxY } = item.el.getBoundingClientRect()
      const near = maxX > 0 && maxY > 0 && minX < innerWidth && minY < innerHeight
      return near ? [{ ...item, minX, minY, maxX, maxY }] : []
    })
    return new RBush<Range & Passive>().load(boxes)
  }
  // Every icon can ignore the pointer, so only those under it are worth a closer look.
  function shown({ el, shows }: Passive, x: number, y: number) {
    const box = visible(el)
    if (!box || x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) return false
    // An effect drawn over the whole page is not a picture someone would point at.
    if (shows === 'media') return box.maxX - box.minX < innerWidth || box.maxY - box.minY < innerHeight
    return shows !== 'text' || textAt(el, x, y)
  }
  return function stack(x: number, y: number) {
    const result = document.elementsFromPoint(x, y).filter((el) => el !== host && !host.contains(el))
    while (result.length && clear(result[0], result[1])) result.shift()
    tree ??= index()
    // A picture shows only over what holds it, so a holder that is passive too goes first.
    const under = tree
      .search({ minX: x, minY: y, maxX: x, maxY: y })
      .sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1))
    for (const item of under) {
      if (!shown(item, x, y)) continue
      const { el, shows } = item
      const at = result.findIndex((other) => above(el, other))
      if (at < 0 || (shows === 'media' && !result[at].contains(el))) continue
      result.splice(at, 0, el)
    }
    return result
  }
}
