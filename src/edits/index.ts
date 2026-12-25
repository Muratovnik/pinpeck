import { MAX_TEXT, type Edit, type EditPart, type Neighbour, type TextEdit } from '#src/model/edits.ts'
import { acceptable, createOverrides, isStyled, type Styled } from '#src/edits/overrides.ts'
import { arrangement, layoutOf, placesOf, replay, sameList } from '#src/edits/order.ts'
export { directionOf, slotAt } from '#src/edits/order.ts'

/** What only the editor knows about the page. */
type Page = {
  neighbour(el: Element): Neighbour
  /** The text as a note may keep it. */
  clean(text: string): string
  /** A typed text without the personal data that the page had in `original`. */
  conceal(typed: string, original: string): string
}
type ShownText = { part: number; node: Text; before: string; after: string }
type Shown = { el: Styled; styles: Record<string, string>; texts: ShownText[] }
type Arranged = {
  children: Element[]
  /** The order of the page and the shown one. */
  base: Styled[]
  order: Styled[]
  moves: string
  /** The sizes that the shifts were counted from. An `order` needs none. */
  sizes?: string
}

const sameStyles = (a: Record<string, string> = {}, b: Record<string, string> = {}) =>
  JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b))
const isEmpty = ({ texts, styles, move }: Edit) => !texts && !styles && !move
const sizesOf = (items: Styled[]) =>
  items
    .map((el) => el.getBoundingClientRect())
    .map(({ width, height }) => Math.round(width) + ' ' + Math.round(height))
    .join()
/** The page breaks the lines of its markup as it likes, and a field shows them as one. */
export const oneLine = (text: string) => text.trim().replace(/\s+/g, ' ')

/** Puts the text in place of the one in the node, whose spaces around it belong to the markup. */
const within = (data: string, text: string) => data.replace(data.trim(), () => text)

/**
 * The edits of a note, by the number of their element. They are data: `show` brings the page in line
 * with them again after any change of the edits, of the selection or of the page itself.
 */
export function createEdits(page: Page) {
  let known = new Map<number, Edit>()
  let past: (typeof known)[] = []
  let future: (typeof known)[] = []
  let elements: ReadonlyMap<number, Element> = new Map()
  const overrides = createOverrides()
  const shown = new Map<number, Shown>()
  const arranged = new Map<Element, Arranged>()
  // A text the user has emptied still counts among those of its element.
  const emptied = new WeakSet<Node>()
  // When the page took an edit away. A page that does it over and over has the last word.
  const losses = new Map<number, number[]>()
  const yielded = new Set<number>()

  const textsOf = (el: Element) =>
    Array.from(el.childNodes).filter(
      (node): node is Text => node.nodeType === 3 && (!!node.nodeValue?.trim() || emptied.has(node)),
    )
  function lose(ref: number) {
    const now = performance.now()
    const recent = [...(losses.get(ref) ?? []), now].filter((time) => now - time < 5000)
    losses.set(ref, recent)
    if (recent.length > 3) yielded.add(ref)
  }
  function insist() {
    losses.clear()
    yielded.clear()
  }

  function write(text: ShownText, data: string) {
    text.node.data = data
    if (data.trim()) emptied.delete(text.node)
    else emptied.add(text.node)
  }
  function showTexts(ref: number, item: Shown, wanted: TextEdit[]) {
    let changed = false
    for (const text of item.texts.slice()) {
      const { part, node, before, after } = text
      const edit = wanted.find((one) => one.part === part)
      const ours = node.data === after && item.el.contains(node)
      if (ours && edit && after === within(before, edit.typed ?? edit.to)) continue
      if (ours) write(text, before)
      else {
        // Drawn again with the old text it takes the edit again. A new text of the page stays.
        emptied.delete(node)
        lose(ref)
      }
      item.texts.splice(item.texts.indexOf(text), 1)
      changed = true
    }
    for (const { part, from, to, typed } of yielded.has(ref) ? [] : wanted) {
      if (item.texts.some((text) => text.part === part)) continue
      const node = textsOf(item.el)[part]
      if (!node?.data.trim() || (from !== undefined && page.clean(node.data.trim()) !== page.clean(from)))
        continue
      const before = node.data
      const text = { part, node, before, after: within(before, typed ?? to) }
      write(text, text.after)
      item.texts.push(text)
      changed = true
    }
    return changed
  }

  const movesIn = (parent: Element) =>
    [...known.values()].flatMap(({ ref, move }) => {
      const el = elements.get(ref)
      return move && el?.isConnected && el.parentElement === parent && isStyled(el) ? [{ ref, el, move }] : []
    })
  const signature = (moves: ReturnType<typeof movesIn>) =>
    JSON.stringify(moves.map(({ ref, move: { from, to } }) => [ref, from, to]))
  function release(parent: Element, { order }: Arranged, touched: Set<Element>) {
    for (const el of order) {
      overrides.set(el, 'move', {})
      touched.add(el)
    }
    arranged.delete(parent)
  }
  function arrange(parent: Element, touched: Set<Element>) {
    const moves = movesIn(parent)
    const now = arranged.get(parent)
    const children = Array.from(parent.children)
    const same = now && sameList(now.children, children) && (!now.sizes || now.sizes === sizesOf(now.order))
    const whole = now?.order.every((el) => overrides.intact(el))
    if (same && whole && !touched.size && now.moves === signature(moves)) return
    if (now) release(parent, now, touched)
    if (now && !whole) for (const { ref } of moves) lose(ref)
    if (moves.some(({ ref }) => yielded.has(ref))) return
    const layout = layoutOf(parent)
    if (!layout || !moves.every(({ el }) => layout.items.includes(el))) return
    const { items } = layout
    let order: Styled[]
    if (now && !sameList(now.children, children)) {
      // Items came or went. Each moved one stays beside its neighbour, and its numbers follow.
      const moved = new Set(moves.map(({ el }) => el))
      const anchors = new Map(placesOf(now.base, now.order, moved).map((place) => [place.el, place]))
      order = replay(
        items,
        moves.map(({ el, move }) => {
          const place = anchors.get(el)
          return { el, to: move.to, anchor: place && { side: place.side, el: place.anchor } }
        }),
      )
      note(known, moves, items, order)
    } else {
      // The agent may have moved it already, or the list is another one.
      if (!moves.every(({ el, move }) => move.total === items.length && items.indexOf(el) === move.from))
        return
      order = replay(
        items,
        moves.map(({ el, move }) => ({ el, to: move.to })),
      )
    }
    if (sameList(order, items)) return
    for (const [el, values] of arrangement(layout, order)) {
      overrides.set(el, 'move', values)
      touched.add(el)
    }
    const sizes = layout.way === 'order' ? undefined : sizesOf(order)
    arranged.set(parent, { children, base: items, order, moves: signature(movesIn(parent)), sizes })
  }
  /** Writes down the place of every moved item. */
  function note(into: typeof known, moves: { ref: number; el: Styled }[], base: Styled[], order: Styled[]) {
    const refs = new Map(moves.map(({ ref, el }) => [el, ref]))
    for (const { el, from, to, side, anchor } of placesOf(base, order, new Set(refs.keys()))) {
      const ref = refs.get(el)!
      const move = { from, to, total: base.length, side, neighbour: page.neighbour(anchor) }
      into.set(ref, { ...(into.get(ref) ?? { ref }), move })
    }
  }

  /** Brings the page in line with the edits of these elements. Returns the elements that it changed. */
  function show(next = elements): Element[] {
    elements = next
    const touched = new Set<Element>()
    for (const [ref, item] of shown) {
      const edit = known.get(ref)
      if (elements.get(ref) === item.el && (edit?.texts || edit?.styles)) continue
      showTexts(ref, item, [])
      overrides.set(item.el, 'style', {})
      touched.add(item.el)
      shown.delete(ref)
    }
    for (const [ref, { texts = [], styles = {} }] of known) {
      const el = elements.get(ref)
      if (!el?.isConnected || !isStyled(el)) continue
      const item = shown.get(ref) ?? { el, styles: {}, texts: [] }
      const whole = overrides.intact(el)
      if (!whole) lose(ref)
      const wanted = yielded.has(ref) ? {} : styles
      if (!whole || !sameStyles(item.styles, wanted)) {
        overrides.set(el, 'style', wanted)
        item.styles = wanted
        touched.add(el)
      }
      if (showTexts(ref, item, texts)) touched.add(el)
      if (item.texts.length || Object.keys(item.styles).length) shown.set(ref, item)
      else shown.delete(ref)
    }
    const parents = new Set<Element>(
      [...known.values()].flatMap(({ ref, move }) => (move && elements.get(ref)?.parentElement) || []),
    )
    for (const [parent, now] of arranged)
      if (!parents.has(parent) || !movesIn(parent).length) release(parent, now, touched)
    for (const parent of parents) if (movesIn(parent).length) arrange(parent, touched)
    return [...touched]
  }

  /** `more` continues the last step, as every move of the pointer in one drag does. */
  function commit(next: typeof known, more = false) {
    for (const [ref, edit] of next) if (isEmpty(edit)) next.delete(ref)
    if (!more) {
      past.push(known)
      if (past.length > 80) past.shift()
      future = []
    }
    known = next
    insist()
    return show()
  }
  function change(ref: number, with_: (edit: Edit) => Edit, more?: boolean) {
    return commit(new Map(known).set(ref, with_(known.get(ref) ?? { ref })), more)
  }
  function step(from: typeof past, to: typeof past) {
    const next = from.pop()
    if (!next) return
    to.push(known)
    known = next
    insist()
    return show()
  }
  /** Takes the last step back for good. */
  function cancel() {
    const touched = step(past, future)
    future = []
    return touched
  }
  function orderOf(parent: Element): Pick<Arranged, 'base' | 'order'> | undefined {
    const now = arranged.get(parent)
    if (now) return now
    const items = layoutOf(parent)?.items
    return items && { base: items, order: items }
  }
  /** Takes the edits of a draft or of a saved note. The page changes with the next `show`. */
  function load(edits: Edit[] = []) {
    known = new Map(edits.map((edit) => [edit.ref, edit]))
    past = []
    future = []
    insist()
  }

  return {
    show,
    load,
    /** Forgets everything and gives the page its own look back. */
    clear() {
      load()
      return show(new Map())
    },
    /** Forgets the edits of all other elements, whose numbers can now go to new ones. */
    keep(refs: ReadonlySet<number>) {
      const kept = (edits: typeof known) => new Map([...edits].filter(([ref]) => refs.has(ref)))
      known = kept(known)
      past = past.map(kept)
      future = future.map(kept)
    },
    /** Whether the page shows any of them now. */
    get visible() {
      return shown.size > 0 || arranged.size > 0
    },
    /** The edits of these elements, or all of them. */
    list: (refs?: ReadonlySet<number>): Edit[] =>
      [...known.values()].filter(({ ref }) => !refs || refs.has(ref)).sort((a, b) => a.ref - b.ref),
    has: (ref: number) => known.has(ref),
    styles: (ref?: number) => (ref === undefined ? undefined : known.get(ref)?.styles) ?? {},

    /** Tries these styles, or gives a property back with an empty value. Refuses what cannot be shown. */
    style(ref: number, values: Record<string, string>, more?: boolean) {
      const el = elements.get(ref)
      const entries = Object.entries(values).map(([key, value]) => [key, value.trim()] as const)
      if (!el || !isStyled(el) || !entries.every(([key, value]) => !value || acceptable(key, value))) return
      return change(
        ref,
        ({ styles: before, ...edit }) => {
          const styles = { ...before }
          for (const [key, value] of entries) {
            // The latest one comes last: `padding` after `padding-top` sets all four sides.
            delete styles[key]
            if (value) styles[key] = value
          }
          return Object.keys(styles).length ? { ...edit, styles } : edit
        },
        more,
      )
    },

    /** The own texts of an element as they are shown now. */
    texts: textsOf,
    text(ref: number, part: number, typed: string, more?: boolean) {
      const el = elements.get(ref)
      const node = el && textsOf(el)[part]
      if (!node) return
      const original = (shown.get(ref)?.texts.find((text) => text.part === part)?.before ?? node.data).trim()
      typed = typed.slice(0, MAX_TEXT)
      const to = page.conceal(typed, original)
      return change(
        ref,
        ({ texts = [], ...edit }) => {
          const others = texts.filter((text) => text.part !== part)
          const text = { part, from: page.clean(original), to, ...(to !== typed && { typed }) }
          const back = typed === original || typed === oneLine(original)
          const all = back ? others : [...others, text].sort((a, b) => a.part - b.part)
          return all.length ? { ...edit, texts: all } : edit
        },
        more,
      )
    },

    /** The items around this one in the shown order, or nothing where it cannot be moved. */
    items(el: Element): Styled[] | undefined {
      const items = el.parentElement && isStyled(el) ? orderOf(el.parentElement)?.order : undefined
      return items && (items as Element[]).includes(el) ? items : undefined
    },
    /** Shows the element before another item of its container, or last. `false` says that nothing moved. */
    move(ref: number, before: Element | null): Element[] | false {
      const el = elements.get(ref)
      const parent = el?.parentElement
      const now = parent && orderOf(parent)
      if (!parent || !isStyled(el) || !now?.order.includes(el)) return false
      const order = now.order.filter((item) => item !== el)
      const at = before ? order.indexOf(before as Styled) : order.length
      if (at < 0) return false
      order.splice(at, 0, el)
      if (sameList(order, now.order)) return []
      const others = movesIn(parent).filter((item) => item.ref !== ref)
      const next = new Map(known)
      for (const { ref: moved } of [...others, { ref }]) {
        const { move: _, ...edit } = next.get(moved) ?? { ref: moved }
        next.set(moved, edit)
      }
      if (!sameList(order, now.base)) {
        const rest = replay(
          now.base,
          others.map(({ el, move }) => ({ el, to: move.to })),
        )
        note(next, sameList(rest, order) ? others : [...others, { ref, el }], now.base, order)
      }
      const boxes = () => now.order.map((item) => item.getBoundingClientRect())
      const was = boxes()
      const touched = commit(next)
      if (boxes().some(({ x, y }, i) => Math.abs(x - was[i].x) > 0.5 || Math.abs(y - was[i].y) > 0.5))
        return touched
      // A grid can give each item a place of its own.
      cancel()
      return false
    },

    remove(ref: number, what: EditPart) {
      if (!known.has(ref)) return
      return change(ref, ({ ref, texts, styles, move }) => {
        const rest = texts?.filter(({ part }) => part !== what)
        return {
          ref,
          ...(rest?.length && { texts: rest }),
          ...(styles && what !== 'styles' && { styles }),
          ...(move && what !== 'move' && { move }),
        }
      })
    },
    /** Ends a step of several changes. One that came back to where it began is no step. */
    settle() {
      const last = past.at(-1)
      if (last && JSON.stringify([...last]) === JSON.stringify([...known])) past.pop()
    },
    cancel,
    undo: () => step(past, future),
    redo: () => step(future, past),
    get undoable() {
      return past.length > 0
    },
    get redoable() {
      return future.length > 0
    },
  }
}
export type Edits = ReturnType<typeof createEdits>
