import { t } from '#src/locale/index.ts'
import { pinPosition, type Box } from '#src/model/geometry.ts'
import type { Analysis } from '#src/editor/state.ts'
import { recordingsOf } from '#src/model/audio.ts'
import type { Edit } from '#src/model/edits.ts'
import { forAgent, momentsOf } from '#src/model/moments.ts'
import type { Moment, Note, Purpose, Source, Subject } from '#src/model/note.ts'
import { spokenIn } from '#src/model/words.ts'
import { keySelector } from '#src/inspect/key.ts'
import { source } from '#src/inspect/source.ts'
import { changeText, stepText } from '#src/inspect/story.ts'

const names: Record<string, () => string> = {
  color: () => t('inspect.color'),
  'background-color': () => t('inspect.backgroundColor'),
  'font-family': () => t('inspect.fontFamily'),
  'font-size': () => t('inspect.fontSize'),
  'font-weight': () => t('inspect.fontWeight'),
  'line-height': () => t('inspect.lineHeight'),
  'letter-spacing': () => t('inspect.letterSpacing'),
  'border-radius': () => t('inspect.borderRadius'),
  'border-color': () => t('inspect.borderColor'),
  'border-width': () => t('inspect.borderWidth'),
  'border-style': () => t('inspect.borderStyle'),
  padding: () => t('inspect.padding'),
  margin: () => t('inspect.margin'),
  gap: () => t('inspect.gap'),
  'box-shadow': () => t('inspect.boxShadow'),
  opacity: () => t('inspect.opacity'),
  display: () => t('inspect.display'),
  width: () => t('inspect.width'),
  height: () => t('inspect.height'),
  'text-align': () => t('inspect.textAlign'),
}

export function purposeName(purpose: Purpose) {
  return t(`inspect.${purpose}` as const)
}
const num = (x: number) => String(Math.round(x * 100) / 100)
const size = (b: Box) => `${num(b.w)} × ${num(b.h)} px`
const locationText = (b: Box) => `x=${num(b.x)}, y=${num(b.y)}, ${size(b)}`

/** Builds selectors for many elements of an unchanged page without counting shared siblings again. */
export function selectors() {
  const known = new Map<Element, string>()
  const parts = new Map<Element, string>()
  function number(parent: Element) {
    const groups = new Map<string, Element[]>()
    for (const child of parent.children) {
      const group = groups.get(child.localName)
      if (group) group.push(child)
      else groups.set(child.localName, [child])
    }
    for (const [name, group] of groups) {
      const tag = CSS.escape(name)
      group.forEach((el, i) => parts.set(el, group.length > 1 ? `${tag}:nth-of-type(${i + 1})` : tag))
    }
  }
  return function find(el: Element): string {
    let result = known.get(el) ?? keySelector(el)
    if (!result) {
      const parent = el.parentElement
      if (parent && !parts.has(el)) number(parent)
      const part = parts.get(el) ?? CSS.escape(el.localName)
      result = parent ? find(parent) + ' > ' + part : part
    }
    known.set(el, result)
    return result
  }
}
export const selector = (el: Element) => selectors()(el)

function styles(el: Element) {
  const computed = getComputedStyle(el)
  const css = Object.fromEntries(Object.keys(names).map((key) => [key, computed.getPropertyValue(key)]))
  // Chrome lists the variables after hundreds of properties of its own.
  let first = computed.length
  while (computed[first - 1]?.startsWith('--')) first--
  for (let i = first; i < computed.length; i++) {
    const key = computed[i]
    if (!/^--[\w-]{1,60}$/.test(key) || /token|secret|password|key|user/i.test(key)) continue
    const val = computed.getPropertyValue(key).trim()
    if (/^-?[.\d]+(?:px|rem|em|%)$|^#[\da-f]{3,8}$|^(?:rgb|hsl)a?\([\d.,% /]+\)$/i.test(val)) css[key] = val
  }
  return css
}

function rootValue(el: Element, key: string) {
  return getComputedStyle(el.ownerDocument.documentElement).getPropertyValue(key).trim()
}

// Notes keep only the variables that differ from the document root. The full set stays
// here so that comparing frozen elements still shows the omitted values.
const captured = new WeakMap<Record<string, string>, Record<string, string>>()
function savedStyles(el: Element) {
  const full = styles(el)
  const css = Object.fromEntries(
    Object.entries(full).filter(([key, value]) => !key.startsWith('--') || rootValue(el, key) !== value),
  )
  captured.set(css, full)
  return css
}

export const privateElement = 'input,textarea,select,[contenteditable],[data-private],[data-sensitive]'
export function publicText(el: Element): string {
  return Array.from(el.childNodes, (n) =>
    n.nodeType === 3
      ? n.textContent
      : n.nodeType === 1 && !(n as Element).matches(privateElement)
        ? publicText(n as Element)
        : '',
  ).join('')
}
export function identity(el: Element, find = selector) {
  const tag = el.localName
  const path = [tag]
  for (let parent = el.parentElement; parent && path.length < 4; parent = parent.parentElement)
    path.unshift(parent.localName)
  const sensitive = el.closest(privateElement)
  const heading = el.querySelector('h1,h2,h3,h4,[role=heading],header,legend,button,[role=button]')
  const texts = Array.from(el.childNodes, (n) => (n.nodeType === 3 && n.textContent?.trim()) || '')
  const own = texts.find((text) => /[\p{L}\p{N}]/u.test(text))
  const text = sensitive
    ? ''
    : el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      own ||
      (heading && !heading.closest(privateElement) ? publicText(heading) : '') ||
      // The words of a link are often in a child, with an arrow next to it.
      (el.matches('a,button,summary,label,[role=button],[role=link]') ? publicText(el) : '') ||
      texts.find(Boolean) ||
      ''
  // Saved notes find the element by this label, so what it hides from an agent is up to `forAgent`.
  const label = text && !/@|\d{5}|https?:/i.test(text) ? text.trim().replace(/\s+/g, ' ').slice(0, 55) : ''
  return {
    tag,
    selector: find(el),
    label: label || tag,
    path: path.join(' › '),
    source: source(el),
  }
}
export function describe(
  el: Element,
  box: Box,
  ref: number,
  purpose: Purpose,
  original: Pick<Subject, 'tag' | 'label' | 'path' | 'selector' | 'source'> = identity(el),
): Subject {
  return { ref, box, purpose, ...original, css: savedStyles(el) }
}

function separation(a: Box, b: Box) {
  const dx = Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w)
  const dy = Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h)
  return dx || dy
    ? [
        dx && t('inspect.horizontal', { distance: num(dx) }),
        dy && t('inspect.vertical', { distance: num(dy) }),
      ]
        .filter(Boolean)
        .join(', ')
    : a.x + a.w === b.x || b.x + b.w === a.x || a.y + a.h === b.y || b.y + b.h === a.y
      ? t('inspect.touching')
      : t('inspect.overlap')
}

function neighbours(b: Box) {
  const x = b.x + b.w / 2,
    y = b.y + b.h / 2
  // Far from the area a step matters only where the box of some element can be entered.
  const near = 24
  let boxes: DOMRect[] | undefined
  function spans(dx: number, dy: number) {
    boxes ??= Array.from(document.querySelectorAll('*'), (el) => el.getBoundingClientRect())
    return (
      boxes
        .filter(({ width, height }) => width && height)
        // Hit testing snaps boxes to whole pixels.
        .filter((r) => (dx ? r.top - 1 <= y && r.bottom + 1 >= y : r.left - 1 <= x && r.right + 1 >= x))
        .map((r) =>
          dx < 0
            ? [x - r.right, x - r.left]
            : dx > 0
              ? [r.left - x, r.right - x]
              : dy < 0
                ? [y - r.bottom, y - r.top]
                : [r.top - y, r.bottom - y],
        )
        .filter(([from]) => from >= 0)
        .sort((a, b) => a[0] - b[0])
    )
  }
  const result: string[] = []
  for (const [name, dx, dy] of [
    ['inspect.left', -1, 0],
    ['inspect.right', 1, 0],
    ['inspect.above', 0, -1],
    ['inspect.below', 0, 1],
  ] as const) {
    let ahead: number[][] | undefined
    for (let d = 1; d <= Math.max(innerWidth, innerHeight); d++) {
      if (d > near) {
        ahead ??= spans(dx, dy)
        while (ahead[0]?.[1] + 1 < d) ahead.shift()
        if (!ahead.length) break
        d = Math.max(d, Math.floor(ahead[0][0]) - 1)
      }
      const hit = document
        .elementsFromPoint(x + d * dx, y + d * dy)
        .find((el) => el.localName !== 'pinpeck-layer')
      if (!hit) break
      const r = hit.getBoundingClientRect()
      const distance = dx < 0 ? x - r.right : dx > 0 ? r.left - x : dy < 0 ? y - r.bottom : r.top - y
      if (distance < 0 || !r.width || !r.height) continue
      result.push(t('inspect.neighbour', { direction: t(name), tag: hit.localName, distance: num(distance) }))
      break
    }
  }
  return result.length ? t('inspect.fromCenter', { distances: result.join(', ') }) : ''
}

/** The smallest element around an area without elements of its own. */
function surroundings({ x, y, w, h }: Box): Analysis['place'] {
  let el: Element | null | undefined = document
    .elementsFromPoint(x + w / 2, y + h / 2)
    .find((el) => el.localName !== 'pinpeck-layer')
  for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const r = el.getBoundingClientRect()
    // The area is drawn by hand along the edges of the element.
    if (r.left - 1 > x || r.top - 1 > y || r.right + 1 < x + w || r.bottom + 1 < y + h) continue
    const { selector, source } = identity(el)
    return { selector, source }
  }
}

export function analyze(
  items: { el: Element; subject: Subject }[],
  bounds: Box | null,
  frozen: boolean,
): Analysis {
  if (!items.length) {
    const spacing = bounds ? neighbours(bounds) : ''
    return {
      rows: [],
      spacing,
      place: bounds ? surroundings(bounds) : undefined,
      summary: bounds
        ? [t('inspect.area', { location: locationText(bounds) }), spacing].filter(Boolean).join('\n')
        : '',
    }
  }
  const subjects = items.map((i) => i.subject)
  const css = items.map(({ el, subject }) =>
    frozen && subject.css ? (captured.get(subject.css) ?? subject.css) : styles(el),
  )
  const rows: Analysis['rows'] = [{ name: t('inspect.size'), values: subjects.map((s) => size(s.box)) }]
  for (const key of new Set(css.flatMap((c) => Object.keys(c)))) {
    const values = css.map((c, i) => c[key] || (key.startsWith('--') && rootValue(items[i].el, key)) || '—')
    if (new Set(values).size === 1 && (items.length > 1 || key.startsWith('--'))) continue
    rows.push({ name: Object.hasOwn(names, key) ? names[key]() : key, values })
  }
  const spacing = subjects
    .slice(1)
    .map((s, i) => `@${subjects[i].ref} ↔ @${s.ref} · ${separation(subjects[i].box, s.box)}`)
    .join('\n')
  const summary = [
    subjects.map((s) => '@' + s.ref).join(' / '),
    ...rows.map((r) => r.name + ' — ' + r.values.join(' / ')),
    spacing,
  ]
    .filter(Boolean)
    .join('\n')
  return { rows, spacing, summary }
}

function pinText({ box, pin }: Subject) {
  if (!pin) return ''
  const { x, y } = pinPosition(box, pin)
  return ` · ${t('editor.note')} (x=${num(x)}, y=${num(y)})`
}

function sourceText(source?: Source) {
  if (!source) return ''
  const { html, parent, testId, inside, files } = source
  return [
    `\n  HTML: \`${(parent ?? '') + html}\`` + (testId ? ` · test id: \`${testId}\`` : ''),
    inside?.length ? `${t('inspect.inside')}: ${inside.map((tag) => '`' + tag + '`').join(' › ')}` : '',
    files?.length ? `${t('inspect.files')}: ${files.join(' ← ')}` : '',
  ]
    .filter(Boolean)
    .join('\n  ')
}

/** What the page had where the user changed it. The details say what it should be. */
function pageSide({ ref, texts = [], move }: Edit) {
  return [
    ...texts.flatMap(({ from }) =>
      from === undefined ? [] : `- @${ref} · ${t('inspect.textBefore')}: ${JSON.stringify(from)}`,
    ),
    ...(move
      ? [
          `- @${ref} · ${t(move.side === 'after' ? 'inspect.movedAfter' : 'inspect.movedBefore')}: \`${move.neighbour.html}\`\n  CSS: \`${move.neighbour.selector}\``,
        ]
      : []),
  ]
}

/** The place, the elements and the words of one moment. */
const shown = ({ viewport, bounds, subjects, place, comment, details, edits = [] }: Moment) => [
  t('inspect.viewport', { size: size(viewport) }),
  t('inspect.area', { location: locationText(bounds) }),
  ...subjects.map(
    (s) =>
      `- @${s.ref} · ${s.purpose === 'keep' ? t('inspect.keepDetail') : purposeName(s.purpose)} · ${s.covered ? s.tag : `${s.label} (${s.tag})`} · ${locationText(s.box)}${pinText(s)}\n  CSS: \`${s.selector}\`${sourceText(s.source)}`,
  ),
  place && `${t('inspect.place')}\n  CSS: \`${place.selector}\`${sourceText(place.source)}`,
  comment,
  details,
  edits.flatMap(pageSide).join('\n'),
]

export function markdown(note: Note): string {
  const [first, ...later] = momentsOf(note).map(forAgent)
  return [
    '# ' + (first.title || t('inspect.note')),
    note.page,
    ...shown(first),
    spokenIn(recordingsOf(note), note.words),
    ...later.flatMap((moment, i) => [
      '## ' + t('inspect.moment', { number: i + 2 }),
      moment.page,
      moment.steps?.length &&
        t('inspect.steps') + ':\n' + moment.steps.map((s) => '- ' + stepText(s)).join('\n'),
      moment.changes?.length &&
        t('inspect.changes') + ':\n' + moment.changes.map((c) => '- ' + changeText(c)).join('\n'),
      moment.unlisted && t('inspect.unlisted', { count: moment.unlisted }),
      ...shown(moment),
    ]),
    ...(note.files ?? []).map((file) => ('layers' in file ? `Figma · ${file.name}\n\n${file.layers}` : '')),
  ]
    .filter(Boolean)
    .join('\n\n')
}
