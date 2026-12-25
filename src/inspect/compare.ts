import { clip, type Box } from '#src/model/geometry.ts'
import type { Change, Moment } from '#src/model/note.ts'
import { hidden, safeText } from '#src/model/text.ts'
import { unstable } from '#src/inspect/key.ts'
import { safeClasses } from '#src/inspect/source.ts'
import type { Item, Survey } from '#src/inspect/survey.ts'

/** An agent reads the whole list, so the less telling changes give way. */
const LIMIT = 40
/** This many neighbours are named one by one. */
const NAMED = 3
const LABEL = 55
const TEXT = 160

type Found = Pick<Change, 'what' | 'moved' | 'resized' | 'text' | 'attributes' | 'more'> & {
  item: Item
  side: Survey
}

const still: Box = { x: 0, y: 0, w: 0, h: 0 }
const far = (distance: number) => Math.abs(distance) > 1
const round = (n: number) => Math.round(n * 10) / 10
const cut = (text: string, size: number) => (text.length > size ? text.slice(0, size - 1) + '…' : text)
const words = (text: string) => cut(safeText(text), TEXT)
const above = ({ items }: Survey, { parent }: Item): Item | undefined => items[parent]
const shift = (a: Box, b: Box): Box => ({ x: b.x - a.x, y: b.y - a.y, w: b.w - a.w, h: b.h - a.h })

function families({ items }: Survey) {
  const children = new Map<Item | undefined, Item[]>()
  for (const item of items) {
    const list = children.get(items[item.parent])
    if (list) list.push(item)
    else children.set(items[item.parent], [item])
  }
  return children
}

/** The same elements at both moments. A framework can have drawn one anew in the same place. */
function pairs(before: Survey, after: Survey) {
  const later = new Map<Item, Item>()
  const earlier = new Map<Item, Item>()
  const link = (old: Item, item: Item) => {
    later.set(old, item)
    earlier.set(item, old)
  }
  const current = new Map(after.items.map((item) => [item.el, item]))
  for (const old of before.items) {
    const item = current.get(old.el)
    if (item) link(old, item)
  }
  const children = families(after)
  for (const old of before.items) {
    const parent = above(before, old)
    if (later.has(old) || (parent && !later.has(parent))) continue
    const free = (children.get(parent && later.get(parent)) ?? []).filter(
      (item) => !earlier.has(item) && item.tag === old.tag,
    )
    const alike = free.find(({ id, classes }) => id === old.id && classes.join(' ') === old.classes.join(' '))
    const near = free.find(
      ({ nth, classes }) =>
        nth === old.nth &&
        (!classes.length || !old.classes.length || classes.some((name) => old.classes.includes(name))),
    )
    const item = alike ?? near
    if (item) link(old, item)
  }
  return { later, earlier }
}

function attributes(old: Item, item: Item) {
  const names = (sign: string, a: Item, b: Item) =>
    safeClasses(a.classes.filter((name) => !b.classes.includes(name)).join(' '))
      .split(' ')
      .flatMap((name) => (name ? [sign + name] : []))
  const classes = [...names('-', old, item), ...names('+', item, old)]
  const states = [...new Set([...Object.keys(old.states), ...Object.keys(item.states)])].flatMap((name) => {
    const from = old.states[name]
    const to = item.states[name]
    return from === to ? [] : [`${name}: ${safeText(from ?? '–')} → ${safeText(to ?? '–')}`]
  })
  return [classes.length ? 'class: ' + classes.join(' ') : '', ...states].filter(Boolean).join(' · ')
}

function differences(before: Survey, after: Survey) {
  const { later, earlier } = pairs(before, after)
  // A name that was under a mask is still a secret after the steps.
  for (const [old, item] of later) if (old.covered) item.covered = true
  const gone: Found[] = []
  const rest: Found[] = []
  // A change inside an element explains why its size is another.
  const busy = new Set<Item | undefined>()
  for (const old of before.items) {
    const parent = above(before, old)
    if (later.has(old) || (parent && !later.has(parent))) continue
    if (parent) busy.add(later.get(parent))
    gone.push({ what: 'gone', item: old, side: before })
  }
  for (const item of after.items.toReversed()) {
    const old = earlier.get(item)
    const parent = above(after, item)
    if (!old) {
      busy.add(parent)
      if (!parent || earlier.has(parent)) rest.push({ what: 'appeared', item, side: after })
      continue
    }
    const by = shift(old.box, item.box)
    const from = parent && earlier.get(parent)
    // What an element does together with the one around it is a change of that one.
    const carried = from ? shift(from.box, parent.box) : still
    const moved = (far(by.x) || far(by.y)) && (far(by.x - carried.x) || far(by.y - carried.y))
    const text = old.text !== item.text
    const resized =
      !text &&
      !busy.has(item) &&
      ((far(by.w) && far(by.w - carried.w)) || (far(by.h) && far(by.h - carried.h)))
    const look = attributes(old, item)
    if (text || resized || busy.has(item)) busy.add(parent)
    if (moved || text || resized || look)
      rest.push({
        what: 'changed',
        item,
        side: after,
        ...(moved && { moved: [round(by.x), round(by.y)] }),
        ...(resized && { resized: [round(by.w), round(by.h)] }),
        ...(text && { text: { from: old.text, to: item.text } }),
        ...(look && { attributes: look }),
      })
  }
  // The line around a changed word tells what the word was about, and why its other parts moved.
  const lines = new Set(rest.flatMap(({ item, text }) => (text ? [item] : [])))
  const within = (item: Item) => {
    let parent = above(after, item)
    while (parent && !lines.has(parent)) parent = above(after, parent)
    return !!parent
  }
  const seen = ({ item, side }: Found) => {
    const old = earlier.get(item)
    return !!clip(item.box, side.viewport) || (!!old && !!clip(old.box, before.viewport))
  }
  return [...gone, ...rest.toReversed()].flatMap((entry): Found[] => {
    if (!seen(entry)) return []
    if (entry.what !== 'changed' || !within(entry.item)) return [entry]
    const { what, item, side, attributes } = entry
    return attributes ? [{ what, item, side, attributes }] : []
  })
}

/** Neighbours that moved, came or went together are one change. */
function grouped(found: Found[]) {
  const groups = new Map<string, Found[]>()
  const parents = new Map<Item | undefined, number>()
  const result: Found[][] = []
  for (const entry of found) {
    const { what, item, side, moved, resized, text, attributes } = entry
    const parent = above(side, item)
    if (!parents.has(parent)) parents.set(parent, parents.size)
    const kind = moved ?? [item.tag, ...item.classes]
    const key = text || attributes || resized ? '' : [what, parents.get(parent), ...kind].join('\n')
    const group = key && groups.get(key)
    if (group) group.push(entry)
    else {
      const next = [entry]
      if (key) groups.set(key, next)
      result.push(next)
    }
  }
  return result.flatMap((group) =>
    group.length > (group[0].moved ? 1 : NAMED) ? [{ ...group[0], more: group.length - 1 }] : group,
  )
}

/** What is not the same on the page. `name` gives the selector of an element that is there now, or nothing. */
export function compare(
  before: Survey,
  { items, viewport }: Survey,
  name: (el: object) => string,
): Pick<Moment, 'changes' | 'unlisted'> {
  const after = { items: items.map((item) => ({ ...item })), viewport }
  const children = new Map([before, after].map((side) => [side, families(side)]))
  function label(side: Survey, item: Item): string {
    const own = item.covered ? '' : safeText(item.title || item.text)
    if (own) return cut(own, LABEL)
    for (const child of children.get(side)!.get(item) ?? []) {
      const found = label(side, child)
      if (found) return found
    }
    return ''
  }
  const present = new Set(after.items.map(({ el }) => el))
  /** What was the way to an element that is gone, for a search in the code. */
  function trail(side: Survey, item: Item): string {
    const parent = above(side, item)
    const classes = item.classes.filter((part) => !unstable(part)).slice(0, 3)
    const own =
      item.id && !unstable(item.id)
        ? '#' + item.id
        : classes.length
          ? '.' + classes.join('.')
          : `:nth-of-type(${item.nth})`
    const around = parent && ((present.has(parent.el) && name(parent.el)) || trail(side, parent))
    return (around ? around + ' ' : '') + item.tag + own
  }
  const minor = ({ what, text, attributes }: Found) => what === 'changed' && !text && !attributes
  const all = grouped(differences(before, after))
  const ordered = [...all.filter((entry) => !minor(entry)), ...all.filter(minor)]
  const changes = ordered.slice(0, LIMIT).map(({ item, side, what, text, ...rest }): Change => {
    const { tag, ref, box } = item
    return {
      what,
      ...(ref && { ref }),
      tag,
      label: label(side, item) || tag,
      selector: (what !== 'gone' && name(item.el)) || trail(side, item),
      box: { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) },
      ...rest,
      ...(text && {
        text: item.covered ? { from: hidden, to: hidden } : { from: words(text.from), to: words(text.to) },
      }),
    }
  })
  return { changes, ...(ordered.length > LIMIT && { unlisted: ordered.length - LIMIT }) }
}
