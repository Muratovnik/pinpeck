import { identity, selectors } from '#src/inspect/index.ts'
import type { Mark, Subject } from '#src/model/note.ts'
import { dataKeys, ownKeys, unique, unstable, type Key } from '#src/inspect/key.ts'

export type Refusal = 'missing' | 'ambiguous' | 'changed'
export type Located =
  // `moved` says that the selector now leads to another element.
  | { el: Element; reason?: undefined; moved?: boolean }
  // `similar` stands where the described element stood, among others that look the same.
  | { el?: undefined; reason: Refusal; similar?: Element; moved?: undefined }

type Described = Pick<Subject, 'selector' | 'label' | 'tag' | 'mark'>
type Namer = ReturnType<typeof selectors>

const rows = 'li,tr,[role=listitem],[role=row],[role=option]'
const secret = '[data-private],[data-sensitive]'
const hidden = `[contenteditable],${secret}`
// Two letters, or one character of a writing where one is a word.
const word = String.raw`(?:\p{L}{2}|[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}])`
const named = { anywhere: new RegExp(word, 'u'), first: new RegExp(String.raw`^\P{N}*?` + word, 'u') }
const numberOnly = /^[^\p{L}\p{N}]*\d+[^\p{L}\p{N}]*$/u
const skipped = `script,style,template,noscript,input,textarea,select,[contenteditable],${secret}`
// What these show is not in the markup, or has to stay out of a note.
const opaque = `input,textarea,select,canvas,video,iframe,object,embed,[contenteditable],${secret}`
const limits = { nodes: 80, pieces: 12, neighbours: 20, counterparts: 50, list: 1000 }

function hash(text: string) {
  let n = 0x811c9dc5
  for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 0x01000193)
  return n >>> 0
}
// Digits tick in counters and timers without making the element a different one.
const steady = (text: string) => text.replace(/\d+(?:[.,:]\d+)*/g, '#')

type Piece = { text: string; address?: boolean }
function pieces(root: Element) {
  const result: Piece[] = []
  let left = limits.nodes
  function visit(el: Element) {
    if (left-- <= 0 || result.length >= limits.pieces || el.matches(skipped)) return
    const link = el.getAttribute('href')
    if (link && link !== '#') result.push({ text: link, address: true })
    const name = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt')
    const image = !name && el.localName === 'img' ? el.getAttribute('src') : null
    if (name) result.push({ text: name })
    else if (image && !image.startsWith('data:')) result.push({ text: image, address: true })
    for (const node of el.childNodes) {
      if (node.nodeType === 1) visit(node as Element)
      else if (node.nodeType === 3 && node.nodeValue?.trim()) result.push({ text: node.nodeValue })
    }
  }
  if (!root.closest(secret)) visit(root)
  return result.slice(0, limits.pieces).map((p) => ({ ...p, text: p.text.trim().replace(/\s+/g, ' ') }))
}

function signature(texts: number[]) {
  let n = 0x811c9dc5
  for (const text of texts) n = Math.imul(n ^ text, 0x01000193)
  return n >>> 0
}
const count = (list: number[], n: number) => list.filter((entry) => entry === n).length

const kindOf = (el: Element) => ({
  tag: el.localName,
  first: el.firstElementChild?.localName,
  classes: (el.getAttribute('class')?.match(/\S+/g) ?? []) as string[],
})
type Kind = ReturnType<typeof kindOf>
function alike(a: Kind, b: Kind) {
  if (a.tag !== b.tag || a.first !== b.first) return false
  const [x, y] = [a.classes, b.classes]
  return x.length && y.length ? x.some((name) => y.includes(name)) : x.length === y.length
}

/** The markup of an item with its icons and colours, or undefined when that is not all it shows. */
function drawn(node: Element) {
  const plain = [node, ...node.querySelectorAll('*')].every(
    (el) => !el.shadowRoot && !el.localName.includes('-') && !el.matches(opaque),
  )
  return plain && !node.closest(secret)
    ? hash(node.outerHTML.replace(/ (?:id|for|aria-[a-z]+)="[^"]*"/g, ''))
    : undefined
}

/** Reads items of a page that does not change meanwhile. Elements of one list share the reads. */
export function reader() {
  function once<K extends object, T>(read: (key: K) => T) {
    const known = new Map<K, T>()
    return (key: K): T => {
      if (!known.has(key)) known.set(key, read(key))
      return known.get(key)!
    }
  }
  const raw = once(pieces)
  const content = once((root: Element) =>
    raw(root).flatMap(({ text, address }, i) => {
      if (numberOnly.test(text) && ordinal(root, (el) => raw(el)[i]?.text)) return []
      const form = address ? text : steady(text)
      return {
        text,
        exact: hash(text),
        form: hash(form),
        digits: !address && /\d/.test(text),
        head: hash(/^\D*/.exec(text)![0]),
        word: named.anywhere.test(form),
        // "Lamp" or "Order 17", but not "20 €" or "2 minutes ago".
        first: !address && named.first.test(text),
        address,
      }
    }),
  )
  // Saved notes hold these numbers.
  const digest = once((root: Element) =>
    hash(
      content(root)
        .map(({ text }) => text)
        .join('\n'),
    ),
  )
  /** Changes with any text of an item or of those around it. */
  const vicinity = once((node: Element) => signature([node, ...neighbours(node)].map(digest)))
  const form = once((root: Element) =>
    hash(
      content(root)
        .map((piece) => piece.form)
        .join(),
    ),
  )
  const texts = once((root: Element) => content(root).map(({ exact }) => exact))
  const words = once((root: Element) => content(root).flatMap(({ word, form }) => (word ? [form] : [])))
  const kind = once(kindOf)
  const inside = once((parent: ParentNode) => Array.from(parent.children))
  // A list can have thousands of rows, and only the closest ones are compared.
  const neighbours = once((node: Element) => {
    const beside = (side: 'previousElementSibling' | 'nextElementSibling') => {
      const result: Element[] = []
      for (let el = node[side]; el && result.length < limits.neighbours; el = el[side]) result.push(el)
      return result
    }
    return [...beside('previousElementSibling').reverse(), ...beside('nextElementSibling')].filter((other) =>
      alike(kind(node), kind(other)),
    )
  })
  const places = once((parent: ParentNode) => new Map(inside(parent).map((el, i) => [el, i])))
  /** Whether a list numbers its items here, so that another item gets the same number in this place. */
  function ordinal(node: Element, read: (el: Element) => string | null | undefined) {
    const others = neighbours(node)
    const parse = (el: Element) => {
      const [, name, number] = /^(\D*)(\d{1,6})\D*$/.exec(read(el) ?? '') ?? []
      return number && name + (+number - places(el.parentNode!).get(el)!)
    }
    const first = others.length ? parse(node) : undefined
    return !!first && /^\D*[01]$/.test(first) && others.every((other) => parse(other) === first)
  }
  const keys = once((node: Element) =>
    (node.matches(rows) ? dataKeys(node) : ownKeys(node)).filter(({ part }) => unique(node, part)),
  )
  const numbered = (node: Element, { name }: Key) => ordinal(node, (el) => el.getAttribute(name))
  const key = once((node: Element) => keys(node).find((one) => !numbered(node, one)))
  // The nearest repeated or keyed ancestor. A cell is told apart by its column, so its row decides.
  function item(el: Element) {
    for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
      if (node.matches('td,th')) continue
      if (node.matches(rows) || key(node) || neighbours(node).length) return node
    }
  }
  /** How many neighbours have each text. */
  const holders = once((node: Element) => {
    const result = new Map<number, number>()
    for (const other of neighbours(node))
      for (const text of new Set(texts(other))) result.set(text, (result.get(text) ?? 0) + 1)
    return result
  })
  /** The texts of an item that no neighbour has. */
  const own = once((node: Element) => content(node).filter(({ exact }) => !holders(node).has(exact)))
  const forms = once((node: Element) => new Set(neighbours(node).flatMap(words)))
  type Content = ReturnType<typeof content>[number]
  /** Whether other items have the same words with other numbers here, as in "Order 17" or "2 minutes ago". */
  const counted = (node: Element, { digits, form }: Content) => digits && forms(node).has(form)
  const heads = once(
    (node: Element) =>
      new Set(
        neighbours(node).flatMap((el) => content(el).flatMap(({ digits, head }) => (digits ? [head] : []))),
      ),
  )
  /** Whether the number says which one of several it is, as in "Order 17 paid" beside "Order 18 sent". */
  const serial = (node: Element, { digits, first, head }: Content) => digits && first && heads(node).has(head)
  /** Whether a text can be what the item is called, such as "Lamp", "Order 17" or "4K screen". */
  const naming = (node: Element, piece: Content) =>
    piece.first || (piece.word && !piece.address && !counted(node, piece))
  /** What an item is called: its own texts with a word. */
  const names = once((node: Element) => own(node).filter((piece) => naming(node, piece)))
  /** An item by its names, without numbers that change on their own, or by all it has. */
  function sign(node: Element, known = names(node)) {
    const steady = known.filter((piece) => !counted(node, piece) && !serial(node, piece))
    if (!known.length) return digest(node)
    return signature(steady.length ? steady.map(({ form }) => form) : known.map(({ exact }) => exact))
  }
  /**
   * What the items around are called. A text that this item shares with only one of them is a name
   * there if it was: this item had it before, or took it since.
   */
  const signs = (node: Element, saved?: { had: number[]; others: number[] }) =>
    neighbours(node).map((other) => {
      const plain = sign(other)
      if (!saved || saved.others.includes(plain)) return plain
      const call = (shared: boolean) =>
        sign(
          other,
          content(other).filter((piece) => {
            const { exact } = piece
            const held = holders(other).get(exact)
            return (
              naming(other, piece) &&
              (!held || (shared && held === 1 && texts(node).includes(exact))) &&
              !saved.had.includes(exact)
            )
          }),
        )
      const taken = call(true)
      return saved.others.includes(taken) ? taken : call(false)
    })
  /** Whether an item beside `outer` holds the same as `node` in the same place, except for numbers. */
  function repeated(node: Element, outer: Element) {
    const path: string[] = []
    for (let el = node; el !== outer; el = el.parentElement!) path.unshift(el.localName)
    return neighbours(outer).some((other) => {
      let found = [other]
      for (const name of path)
        found = found
          .flatMap((el) => inside(el).filter((child) => child.localName === name))
          .slice(0, limits.counterparts)
      return found.some((el) => form(el) === form(node))
    })
  }
  /** A lone price or icon does not say what it belongs to. */
  const nameless = (node: Element) => content(node).length < 2 && !own(node).some(({ word }) => word)
  /** The item of an element, and those around it as long as the inner one does not tell itself apart. */
  const items = once((el: Element): Element[] => {
    const node = item(el)
    if (!node) return []
    const around = node.parentElement && !key(node) ? items(node.parentElement) : []
    return around.length && (nameless(node) || repeated(node, around[0])) ? [node, ...around] : [node]
  })
  const mark = once((node: Element) => {
    // The item around has the last word, so inside of it only a real name counts.
    const nested = items(node).length > 1
    const known = names(node).filter(({ digits }) => !nested || !digits)
    const rest = nested ? [] : content(node).filter((piece) => !known.includes(piece))
    return {
      text: digest(node),
      names: known.map(({ exact }) => exact),
      forms: known.map((piece) => piece.form),
      values: rest.filter((piece) => own(node).includes(piece)).map(({ exact }) => exact),
      shared: rest.filter((piece) => !own(node).includes(piece)).map(({ exact }) => exact),
      others: signs(node),
    }
  })
  const groups = once((parent: ParentNode) => {
    const known = new Map<string, Element[]>()
    for (const el of inside(parent)) {
      const name = el.localName + digest(el)
      const group = known.get(name)
      if (group) group.push(el)
      else known.set(name, [el])
    }
    return known
  })
  const look = once(drawn)
  /** How many items of the list have the same texts, if there is more than one. */
  function twins(node: Element) {
    const parent = node.parentNode as ParentNode | null
    if (!parent) return
    if (parent.childElementCount > limits.list)
      return neighbours(node).some((other) => digest(other) === digest(node)) ? 0 : undefined
    const group = groups(parent).get(node.localName + digest(node))!
    return group.some((other) => other !== node && alike(kind(node), kind(other))) ? group.length : undefined
  }
  /** What `read` says about each item of an element, or undefined when nothing repeats around it. */
  function chain<T>(el: Element, read: (node: Element) => T) {
    type Link = T & { up: number; outer?: Link }
    let from = el
    const links = items(el).map((node): Link => {
      let up = 0
      for (; from !== node; from = from.parentElement!) up++
      return { ...read(node), up }
    })
    return links.reduceRight<Link | undefined>(
      (outer, link) => ({ ...link, ...(outer && { outer }) }),
      undefined,
    )
  }
  /** Which of the elements of its kind inside its item this one is. */
  function cell(el: Element) {
    const node = items(el).at(-1)
    if (!node || node === el) return
    const peers = Array.from(node.querySelectorAll(el.localName)).slice(0, limits.nodes)
    const alone = (read: (el: Element) => number | undefined) =>
      peers.every((peer) => peer === el || read(peer) !== read(el)) ? read(el) : undefined
    return { peers: peers.length, ...(texts(el).length && { text: alone(digest) }), look: alone(look) }
  }
  /** What tells the items of this element apart, on the page while it is `open` or in a note. */
  function recall(el: Element, open = true): Mark | undefined {
    const first = chain(el, (node) => {
      const [own, equal] = [key(node), twins(node)]
      const id = own && hash(own.part)
      const shape = equal === undefined ? undefined : look(node)
      return {
        ...(own && (open || !unstable(own.value) ? { key: id } : { hint: id! & 0xfff })),
        ...mark(node),
        ...(equal !== undefined && (shape === undefined ? { twins: 0 } : { twins: equal, look: shape })),
      }
    })
    const place = cell(el)
    return first && { ...first, ...(place && { cell: place }) }
  }
  return {
    item,
    key,
    keys,
    neighbours,
    sign,
    signs,
    vicinity,
    cell,
    digest,
    texts,
    words,
    items,
    twins,
    look,
    recall: (el: Element) => recall(el),
    /** What a note keeps: nothing of a private part. */
    mark: (el: Element) => (el.closest(hidden) ? undefined : recall(el, false)),
    numbered,
  }
}
type Reader = ReturnType<typeof reader>

const keyed = (node: Element, key: number, bits = 0xffffffff) =>
  ownKeys(node).some(({ part }) => (hash(part) & bits) >>> 0 === key)

/** Whether the saved item left for a neighbour, or this one came from there. */
function swapped({ text, names, others }: Mark, around: number[], node: Element, now: Reader) {
  const sign = now.sign(node)
  return (
    count(around, text) > count(others, text) ||
    count(others, sign) > count(around, sign) ||
    (names.length > 0 &&
      now.neighbours(node).some((other) => names.every((name) => now.texts(other).includes(name))))
  )
}

/**
 * Whether the item in the old place is the saved one. Some of it may have changed since. `lone` tells
 * whether nothing around has the label of the element. Without it the element itself is still there.
 */
function kept(saved: Mark, node: Element, now: Reader, lone?: () => boolean) {
  if (saved.key) {
    if (keyed(node, saved.key)) return true
    // A container that is not one of many can get a new id on every load.
    if (saved.others.length || node.matches(rows)) return saved.text === now.digest(node)
  }
  if (saved.text === now.digest(node)) return true
  if (saved.hint !== undefined && keyed(node, saved.hint, 0xfff)) return true
  const texts = now.texts(node)
  const has = (text: number) => texts.includes(text)
  // The item around it decides.
  if (saved.outer) return saved.names.every(has)

  const { names, forms, values, shared } = saved
  const own = names.length + values.length
  const valued = values.filter(has).length
  // With nothing around, any text could be the name.
  const most = (names.filter(has).length + valued) * 2 > own
  if (!saved.others.length) return !own || most
  const around = now.neighbours(node)
  const others = now.signs(node, { had: [...names, ...values, ...shared], others: saved.others })
  if (swapped(saved, others, node, now)) return false
  if (!lone && !around.length && most) return true
  const same = others.length === saved.others.length && others.every((other, i) => other === saved.others[i])
  const calm = saved.others.filter((other) => others.includes(other)).length * 2 >= saved.others.length
  // Another number in the same words is a counter only while the items around are still those.
  const sure = names[0] === forms[0] && has(names[0])
  const ticked = (form: number) =>
    same &&
    now.words(node).includes(form) &&
    (sure || !around.some((other) => now.words(other).includes(form)))
  const named = names.filter((name, i) => has(name) || ticked(forms[i])).length
  if (named === names.length) {
    if (valued) return true
    if (named && ((calm && (!lone || !values.length)) || (!lone && !around.length))) return true
  }
  if (same) {
    const stayed = shared.filter(has).length
    if (names.length ? named * 2 > names.length : stayed * 2 >= shared.length && (!lone || stayed))
      return true
    if ((valued && (named + valued) * 2 >= own) || now.keys(node).some((key) => now.numbered(node, key)))
      return true
  }
  // One of two names is enough when it is the first one, which seldom is a status or a button.
  if (!lone)
    return (
      calm &&
      named > 0 &&
      (named * 2 > names.length ||
        (named * 2 === names.length && has(names[0])) ||
        (named + valued) * 2 > own)
    )
  // Nothing else here has the label. It counts only when the names do not speak against it.
  return (named === names.length || (calm && named * 2 >= names.length)) && lone()
}

/** Whether an item in any place has all that told the saved one from the others. */
function proven(saved: Mark, node: Element, now: Reader) {
  if (saved.key) return keyed(node, saved.key)
  if (saved.text === now.digest(node)) return true
  const texts = now.texts(node)
  const own = [...saved.names, ...saved.values]
  const shared = saved.shared.filter((text) => texts.includes(text)).length
  return (
    own.length > 0 &&
    own.every((text) => texts.includes(text)) &&
    (own.length + shared) * 2 > own.length + saved.shared.length
  )
}

/** Whether an element is still where it was inside its item. */
function inCell({ cell }: Mark, el: Element, now: Reader) {
  const found = now.cell(el)
  if (!cell || !found || cell.peers === found.peers) return true
  return (['text', 'look'] as const).some((what) => cell[what] !== undefined && cell[what] === found[what])
}

/** Whether an item is still in its place among those that look the same. */
function ordered(saved: Mark, node: Element, now: Reader) {
  const { text, twins, others } = saved
  if (twins === undefined || now.digest(node) !== text) return true
  if (!twins || now.twins(node) !== twins || now.look(node) !== saved.look) return false
  // One of them may have changed. When more have, the list was sorted or shows other rows.
  const around = now.signs(node)
  return around.length === others.length && around.filter((other, i) => other !== others[i]).length <= 1
}

/** The items of an element now, each with what is known about it. */
function pairs(el: Element, first: Mark, known: Element[] = []) {
  const result: [link: Mark, node: Element][] = []
  let from: Element = el
  for (let link: Mark | undefined = first; link; link = link.outer) {
    let node: Element | null | undefined = known[result.length]
    if (!node?.contains(el)) {
      node = from
      for (let up = link.up; node && up; up--) node = node.parentElement
    }
    if (!node) return
    result.push([link, node])
    from = node
  }
  return result
}
type Test = (link: Mark, node: Element, now: Reader) => boolean
const compare = (el: Element, first: Mark, now: Reader, test: Test, known?: Element[]): boolean =>
  !!pairs(el, first, known)?.every(([link, node]) => test(link, node, now))

/** Finds the element whose item now stands in another place of its list. */
function moved({ selector, label, tag }: Described, saved: Mark, now: Reader, name: Namer) {
  const parts = selector.split(' > ')
  let at = parts.length - 1
  for (let mark: Mark | undefined = saved; mark; mark = mark.outer) {
    at -= mark.up
    if (at < 0) break
    // Which one of several equal items it was, only their order says.
    if (mark.twins === undefined) parts[at] = parts[at].replace(/:nth-of-type\(\d+\)$/, '')
  }
  const all = document.querySelectorAll(parts.join(' > '))
  if (all.length > limits.list) return
  const found = Array.from(all).filter(
    (el) =>
      el.localName === tag.toLowerCase() &&
      compare(el, saved, now, proven) &&
      compare(el, saved, now, ordered) &&
      inCell(saved, el, now) &&
      identity(el, name).label === label,
  )
  return found.length === 1 ? found[0] : undefined
}
/**
 * The element with this mark: `el`, which stands in the old place, unless it has another item now or
 * a surer one stands elsewhere.
 */
function seek(subject: Described, saved: Mark, el: Element | undefined, now: Reader, name: Namer) {
  const items = el && inCell(saved, el, now) ? pairs(el, saved) : undefined
  const lone = () => {
    const { label } = identity(el!, name)
    return label === subject.label && lonely(el!, items!.at(-1)![1], label, now, name)
  }
  const similar = items?.every(([link, node]) => kept(link, node, now, lone)) ? el : undefined
  if (similar && compare(similar, saved, now, proven)) return similar
  return moved(subject, saved, now, name) ?? similar
}

function find(selector: string): Located {
  let matches: NodeListOf<Element>
  try {
    matches = document.querySelectorAll(selector)
  } catch {
    return { reason: 'missing' }
  }
  if (!matches.length) return { reason: 'missing' }
  return matches.length === 1 ? { el: matches[0] } : { reason: 'ambiguous' }
}

/** The latest mark with the first names, or an item could turn into another one step by step. */
const since = (now: Mark | undefined, first: Mark | undefined): Mark | undefined =>
  now && first?.names.length
    ? { ...now, names: first.names, forms: first.forms, outer: since(now.outer, first.outer) }
    : now

/** Remembers live elements and answers whether each is still the same one. */
export function memory() {
  const attributes = (el: Element) =>
    [
      ...['role', 'href', 'type', 'name'].map((key) => el.getAttribute(key)),
      ...ownKeys(el).map(({ part }) => part),
    ].join('\n')
  const marks = (el: Element, now: Reader) => ({
    items: now.items(el),
    mark: now.recall(el),
    vicinity: now.items(el).map(now.vicinity).join(),
  })
  const read = (el: Element, now = reader(), find = selectors()) => ({
    ...identity(el, find),
    attributes: attributes(el),
    ...marks(el, now),
  })
  type Known = ReturnType<typeof read>
  const known = new WeakMap<Element, Known>()
  /** What to know after a change. A list that shows nothing else for a while still has its others. */
  const later = ({ mark, items, vicinity }: Known, next: ReturnType<typeof marks>) =>
    mark?.others.length && !next.mark?.others.length
      ? { mark, items, vicinity }
      : { ...next, mark: since(next.mark, mark) }
  return {
    read,
    remember(elements: Iterable<Element>, now = reader(), find = selectors()) {
      for (const el of elements) {
        const before = known.get(el)
        const next = read(el, now, find)
        known.set(el, before && this.current(el, now) === el ? { ...next, ...later(before, next) } : next)
      }
    },
    knows: (el: Element) => known.has(el),
    /** The repeated part of the page that the element belongs to, or the element itself. */
    item: (el: Element) => known.get(el)?.items.at(-1) ?? el,
    /** The element itself, or the node a framework rendered in its place. */
    current(el: Element, now = reader(), before = known.get(el)): Element | undefined {
      if (!before) return
      const { mark, items, vicinity } = before
      if (el.isConnected) {
        if (attributes(el) !== before.attributes) return
        if (
          !mark ||
          (items.every((node) => node.contains(el)) && items.map(now.vicinity).join() === vicinity)
        )
          return el
        if (!compare(el, mark, now, (link, node) => kept(link, node, now), items)) return
        // What is around it changes piece by piece, and the next change is compared with the latest.
        Object.assign(before, later(before, marks(el, now)))
        return el
      }
      const { el: here } = find(before.selector)
      const next = mark ? seek(before, mark, here, now, selectors()) : here
      if (!next || attributes(next) !== before.attributes) return
      const found = read(next, now)
      if (found.path !== before.path || steady(found.label) !== steady(before.label)) return
      const nodes = mark ? pairs(next, mark)!.map(([, node]) => node) : []
      known.set(next, { ...found, ...later({ ...before, items: nodes }, found) })
      return next
    },
  }
}

/** Whether nothing in the items around has the label of this element. */
const lonely = (el: Element, node: Element, label: string, now: Reader, name: Namer) =>
  !now
    .neighbours(node)
    .some((other) =>
      [other, ...other.querySelectorAll(el.localName)].some(
        (e) => e.localName === el.localName && identity(e, name).label === label,
      ),
    )

/**
 * Finds the element a saved subject describes. Whether it is visible is for the caller to check.
 * Without a mark, a position among items with the same label cannot prove which one was meant.
 */
export function locate(subject: Described, now = reader(), name = selectors()): Located {
  const found = find(subject.selector)
  const { el } = found
  const { mark } = subject
  const label = el && identity(el, name).label
  const similar =
    !!el && el.localName === subject.tag.toLowerCase() && steady(label!) === steady(subject.label)
  if (mark) {
    const next = seek(subject, mark, similar ? el : undefined, now, name)
    if (!next) return el ? { reason: 'changed' } : found
    if (next !== el) return { el: next, moved: true }
    return compare(el, mark, now, ordered) ? found : { reason: 'ambiguous', similar: el }
  }
  if (!el) return found
  if (!similar) return { reason: 'changed' }
  const node = now.item(el)
  if (!node || now.key(node)) return found
  if (label !== subject.label) return { reason: 'changed' }
  return lonely(el, node, label, now, name) ? found : { reason: 'ambiguous', similar: el }
}

/** The element with this mark or, without one, the only element with this selector. */
export const trace = (subject: Described, now?: Reader, name?: Namer): Located =>
  subject.mark ? locate(subject, now, name) : find(subject.selector)
