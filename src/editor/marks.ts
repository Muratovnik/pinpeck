import { html, render } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import { client } from '#src/bridge/client.ts'
import { t } from '#src/locale/index.ts'
import { selectors } from '#src/inspect/index.ts'
import { anchors, clip, pinPosition, type Box } from '#src/model/geometry.ts'
import type { Listing, PageNote } from '#src/model/note.ts'
import { locate, memory, reader } from '#src/pick/recognize.ts'
import { commentIcon, icon } from '#src/ui/icons.ts'
import { primary, selection } from '#src/ui/palette.ts'

const SIZE = 20
const GAP = 2
const HANDLE = 6
// Rounded corners leave the very corner of an element to what is under it.
const INSET = 6
// The longest one part of the search keeps the page waiting, unless a single note takes longer.
const SLICE = 8

type Group = { el: Element; notes: PageNote[] }
type View = {
  rows: Listing[]
  /** The note in the editor needs no mark: its element is selected. */
  editing?: string
  accent: string
  /** The selection whose corners and sides can be dragged. */
  adjusted: Box | null
  shown: boolean
  /** The picture on the screen no longer moves with the page. */
  frozen: boolean
}

function boxOf(el?: Element | null): Box {
  const { x = 0, y = 0, width: w = 0, height: h = 0 } = el?.getBoundingClientRect() ?? {}
  return { x, y, w, h }
}
/** The window without its scrollbars. */
function screen(): Box {
  const { clientWidth, clientHeight } = document.documentElement
  return { x: 0, y: 0, w: Math.min(innerWidth, clientWidth), h: Math.min(innerHeight, clientHeight) }
}
/** How far a mark reaches over an element. A small button stays free to be chosen. */
const over = (side: number) => Math.min(SIZE * 0.6, side / 4)
const words = ({ comment, subjects }: PageNote) => comment || subjects[0].label
const short = (text: string, length: number) =>
  text.length > length ? text.slice(0, length).trimEnd() + '…' : text
// A page can change without end. The marks leave it most of the time.
const pause = (spent: number, share: number, least: number, most: number) =>
  Math.min(most, Math.max(least, share * spent))

/** Ancestors that cut off what does not fit into them. */
function clippers(el: Element) {
  const result: Element[] = []
  let { position } = getComputedStyle(el)
  for (let up = el.parentElement; up && up !== document.body && position !== 'fixed'; up = up.parentElement) {
    const style = getComputedStyle(up)
    // An absolute element is cut off only from the ancestor it is positioned in.
    if (position === 'absolute' && style.position === 'static' && style.transform === 'none') continue
    position = style.position
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') result.push(up)
  }
  return result
}

/** Shows on the page which of its elements already have an open note. */
export function noteMarks(
  { host, marks, editor }: { host: HTMLElement; marks: HTMLElement; editor: HTMLElement },
  open: (id: string) => void,
  signal: AbortSignal,
) {
  let view: View | undefined
  let revision = ''
  let notes: PageNote[] = []
  let groups: Group[] = []

  const elements = memory()
  const found = new Map<string, Element>()
  // Notes nobody has looked for yet, and those whose element was not there the last time.
  const fresh = new Set<string>()
  const missing = new Set<string>()
  // What the searches have read of a page that has not changed since.
  let known: { reader: ReturnType<typeof reader>; name: ReturnType<typeof selectors> } | undefined
  let touched: Set<Element> | 'everything' = new Set()

  const near = new Set<Element>()
  const covered = new Map<Element, boolean>()
  const cutting = new Map<Element, Element[]>()
  const buttons = new Map<Element, HTMLButtonElement>()
  let corners: { el: Element; x: number; y: number }[] = []
  let searching = 0,
    checking = 0,
    placing = 0,
    testing = 0
  let searchTime = 0,
    checkTime = 0,
    testTime = 0

  // The browser tells which elements are near the window, so the others are never measured.
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        if (isIntersecting) near.add(target)
        else {
          near.delete(target)
          covered.delete(target)
        }
      place()
    },
    { rootMargin: '200px' },
  )
  const sizes = new ResizeObserver(() => place())
  const following = () => !!view?.shown && !view.frozen && !signal.aborted

  async function load(expected: string) {
    // Without an answer the page keeps the marks it has.
    const loaded = await client.marks(location.href).catch(() => undefined)
    if (!loaded || signal.aborted || revision !== expected) return
    const targets = new Map(notes.map(({ id, subjects }) => [id, JSON.stringify(subjects)]))
    notes = loaded
    const ids = new Set(notes.map(({ id }) => id))
    for (const id of found.keys()) if (!ids.has(id)) found.delete(id)
    // An edited note can be about another element.
    for (const { id, subjects } of notes) if (targets.get(id) !== JSON.stringify(subjects)) found.delete(id)
    missing.clear()
    fresh.clear()
    for (const id of ids) if (!found.has(id)) fresh.add(id)
    arrange()
    clearTimeout(searching)
    searching = 0
    search()
  }
  function search() {
    if (searching || !(fresh.size || missing.size)) return
    searching = window.setTimeout(find, fresh.size ? 0 : pause(searchTime, 50, 200, 5000))
  }
  function find() {
    searching = 0
    if (!following()) return
    const start = performance.now()
    known ??= { reader: reader(), name: selectors() }
    for (const id of [...fresh, ...missing]) {
      if (performance.now() - start > SLICE) break
      // Until the page changes, another search would end the same.
      fresh.delete(id)
      missing.delete(id)
      for (const subject of notes.find((note) => note.id === id)?.subjects ?? []) {
        const { el } = locate(subject, known.reader, known.name)
        if (!el) continue
        elements.remember([el], known.reader, known.name)
        found.set(id, el)
        break
      }
    }
    if (!fresh.size && !missing.size) known = undefined
    searchTime = performance.now() - start
    arrange()
    search()
  }

  /** Looks at the marked elements again after the page has changed. */
  function check() {
    checking = 0
    if (!following()) return
    const start = performance.now()
    const changes = touched === 'everything' ? undefined : [...touched]
    touched = new Set()
    cutting.clear()
    const now = reader()
    let moved = false
    for (const [id, el] of found) {
      const item = elements.item(el)
      if (el.isConnected && changes && !changes.some((change) => item.contains(change))) continue
      const current = elements.current(el, now)
      if (current === el) continue
      moved = true
      if (current) {
        elements.remember([current])
        found.set(id, current)
      } else found.delete(id)
    }
    for (const { id } of notes) if (!found.has(id) && !fresh.has(id)) missing.add(id)
    checkTime = performance.now() - start
    if (moved) arrange()
    else place()
    search()
  }

  function arrange() {
    const next = new Map<Element, Group>()
    for (const note of notes) {
      const el = found.get(note.id)
      if (!el || note.id === view?.editing) continue
      const group = next.get(el)
      if (group) group.notes.push(note)
      else next.set(el, { el, notes: [note] })
    }
    const before = new Set(groups.map(({ el }) => el))
    for (const el of before)
      if (!next.has(el)) {
        watcher.unobserve(el)
        sizes.unobserve(el)
        for (const kept of [near, covered, cutting]) kept.delete(el)
      }
    groups = [...next.values()]
    draw()
    for (const { el } of groups)
      if (!before.has(el)) {
        watcher.observe(el)
        sizes.observe(el)
      }
    place()
  }
  function draw() {
    render(
      repeat(
        groups,
        ({ el }) => el,
        ({ notes }) => {
          const [newest] = notes
          const text = short(words(newest), 60)
          const total = notes.length
          return html`<button
            tabindex="-1"
            hidden
            aria-label=${total > 1 ? t('editor.openMarks', { total, text }) : t('editor.openMark', { text })}
            title=${notes.map((note) => short(words(note), 300)).join('\n\n')}
            @mousedown=${(e: Event) => e.preventDefault()}
            @click=${() => open(newest.id)}
          >
            ${total > 1 ? total : icon(commentIcon, 13)}
          </button>`
        },
      ),
      marks,
    )
    buttons.clear()
    const drawn = marks.querySelectorAll('button')
    groups.forEach(({ el }, i) => buttons.set(el, drawn[i]))
  }

  function place() {
    if (!placing && groups.length && following()) placing = requestAnimationFrame(move)
  }
  /** The part of an element that is in the window and in its scrolling containers. */
  function visible(el: Element) {
    if (!near.has(el) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
    let parents = cutting.get(el)
    if (!parents) cutting.set(el, (parents = clippers(el)))
    let box = clip(boxOf(el), screen())
    for (const parent of parents) box &&= clip(box, boxOf(parent))
    return box
  }
  function move() {
    placing = 0
    if (!following()) return
    // An open modal dialog takes the layer in, and the page around it is out of reach.
    const modal = host.closest('dialog')
    const panel = boxOf(editor.shadowRoot?.querySelector('article'))
    const comment = boxOf(editor.shadowRoot?.querySelector('aside'))
    const { w, h } = screen()
    // Marks make room for the handles of the selection and for each other.
    const taken = anchors.flatMap((anchor) => {
      if (!view?.adjusted) return []
      const { x, y } = pinPosition(view.adjusted, anchor)
      return [{ x: x - HANDLE, y: y - HANDLE, w: 2 * HANDLE, h: 2 * HANDLE }]
    })
    const places = groups.map(({ el }) => {
      const box = !modal || modal.contains(el) ? visible(el) : null
      if (!box) return
      const mark = {
        x: Math.max(GAP, Math.min(w - SIZE - GAP, box.x + box.w - over(box.w))),
        y: Math.max(GAP, Math.min(h - SIZE - GAP, box.y + over(box.h) - SIZE)),
        w: SIZE,
        h: SIZE,
      }
      // The right end of a wide element is often behind the panel.
      if (clip(mark, panel)) mark.x = panel.x - SIZE - GAP
      for (let other; (other = taken.find((one) => clip(one, mark)));) mark.x = other.x - SIZE - GAP
      if (mark.x < Math.max(GAP, box.x - SIZE)) return
      taken.push(mark)
      return { mark, box }
    })
    corners = []
    groups.forEach(({ el }, i) => {
      const button = buttons.get(el)!
      const spot = places[i]
      button.hidden = !spot || covered.get(el) !== false || !!clip(spot.mark, comment)
      if (!spot) return
      const { mark, box } = spot
      button.style.translate = mark.x + 'px ' + mark.y + 'px'
      const x = Math.min(INSET, box.w / 2)
      corners.push({
        el,
        x: Math.max(box.x + x, Math.min(box.x + box.w - x, mark.x + SIZE * 0.6 - x)),
        y: box.y + Math.min(INSET, box.h / 2),
      })
    })
    const waiting = corners.some(({ el }) => !covered.has(el))
    if (waiting) clearTimeout(testing)
    else if (testing || !corners.length) return
    testing = window.setTimeout(test, waiting ? 0 : pause(testTime, 100, 200, 2000))
  }
  /** A fixed header or a window of the page can lie over a marked element. */
  function test() {
    testing = 0
    if (!following()) return
    const start = performance.now()
    let changed = false
    const waiting = corners.filter(({ el }) => !covered.has(el))
    for (const { el, x, y } of waiting.length ? waiting : corners) {
      const top = document.elementsFromPoint(x, y).find((one) => one !== host && !host.contains(one))
      const hidden = !!top && !el.contains(top) && !top.contains(el)
      if (covered.get(el) === hidden || !near.has(el)) continue
      covered.set(el, hidden)
      changed = true
    }
    testTime = performance.now() - start
    if (changed) place()
  }

  for (const event of ['transitionend', 'transitioncancel', 'animationend'])
    document.addEventListener(event, place, { signal, capture: true })
  window.addEventListener('resize', place, { signal })
  // The comment window can be dragged off a mark.
  editor.addEventListener('pointerup', place, { signal })
  signal.addEventListener(
    'abort',
    () => {
      for (const timer of [searching, checking, testing]) clearTimeout(timer)
      cancelAnimationFrame(placing)
      watcher.disconnect()
      sizes.disconnect()
      render(null, marks)
    },
    { once: true },
  )

  return {
    update(next: View) {
      const previous = view
      view = next
      marks.hidden = !next.shown
      marks.style.setProperty('--pin-color', next.accent === selection ? primary : next.accent)
      if (previous?.rows !== next.rows) {
        const rows = next.rows.filter(({ page, resolved }) => page === location.href && !resolved)
        const current = rows.map(({ id, updated }) => id + updated).join()
        if (current !== revision) {
          revision = current
          const ids = new Set(rows.map(({ id }) => id))
          notes = notes.filter(({ id }) => ids.has(id))
          arrange()
          if (rows.length) void load(current)
        }
      }
      if (previous && previous.editing !== next.editing) arrange()
      if (!previous || !following()) return
      if (previous.shown && !previous.frozen) return place()
      // Nobody followed the page meanwhile.
      touched = 'everything'
      check()
    },
    changed(changes: Iterable<Element> | 'moved' = []) {
      if (changes !== 'moved') known = undefined
      if (!notes.length || !following()) return
      place()
      if (changes === 'moved') return
      if (touched !== 'everything') for (const el of changes) touched.add(el)
      checking ||= window.setTimeout(check, pause(checkTime, 10, 200, 2000))
    },
  }
}
