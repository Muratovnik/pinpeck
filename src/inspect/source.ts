import { testNames, unstable } from '#src/inspect/key.ts'
import type { Source } from '#src/model/note.ts'
import { hidden, safeText, secret } from '#src/model/text.ts'

const keyNames = [...testNames, 'id']

// Text inside an editable or private area can belong to a person, attributes included.
const personal = '[contenteditable],[data-private],[data-sensitive]'
const field = 'input,textarea,select'
const plain = ['type', 'role', 'name', 'data-slot', 'data-component']

function identifier(value: string) {
  return unstable(value) ? hidden : value
}

export function safeClasses(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((name) => (/\d{7}|[a-f\d]{12}/i.test(name) ? hidden : name))
    .join(' ')
}

// What a person writes in an address: words, short numbers and versions. Anything else can be a code.
const word = /^(?:\d{1,4}|v\d{1,2}|[A-Z]{1,4}|[A-Z]?[a-z]+\d{0,2}|[A-Z]?[a-z]{2,}(?:[A-Z][a-z]{2,})+)$/
const pronounced = (part: string) =>
  part.length < 5 || (/[aeiouy]/i.test(part) && !/[^aeiouy\d]{6}/i.test(part))
// Even a code made of letters alone can follow these.
const beforeCode =
  /^(?:invites?|invitations?|join|joinchat|reset|verify|confirm|activate|magic|unsubscribe|tokens?|shared?|[rs])$/i

// Ten digits are a phone number. A date has eight, and an address with one leads to the code.
const phone = /\d(?:[-_.~+%]?\d){9,}/g

function segment(part: string, i: number, parts: string[]) {
  if (part && i && beforeCode.test(parts[i - 1])) return hidden
  if (/%40|@|[a-f\d]{12}|[a-f\d]{8}-[a-f\d]{4}-/i.test(part)) return hidden
  return part
    .replace(phone, hidden)
    .split(/([-_.~+:%])/)
    .map((piece, i) => (i % 2 || !piece || (word.test(piece) && pronounced(piece)) ? piece : hidden))
    .join('')
}
const segments = (path: string) => path.split('/').map(segment).join('/')

/** An address without what a person typed into it or what opens something. */
export function safeUrl(value: string) {
  const link = value.trim()
  const scheme = /^([a-z][\w+.-]*):/i.exec(link)?.[1]
  if (scheme && !/^https?$/i.test(scheme)) return scheme + ':' + hidden
  const [address, hash] = link.split('#', 2)
  const [path, query] = address.split('?', 2)
  const [, origin, rest] = /^((?:https?:)?\/\/[^/]*)?(.*)$/i.exec(path)!
  const names = query?.split('&').map((pair) => {
    const [name, value] = pair.split('=', 2)
    return (secret(name) || value === undefined ? hidden : name + '=') + (value ? hidden : '')
  })
  // A name before the domain can be the only secret of a tunnel or a preview.
  const site = origin?.includes('@')
    ? origin.replace(/\/\/.*/, '//' + hidden)
    : origin?.replace(/(?<=\/\/|\.)[^/.:]+/g, (label) => (secret(label) ? hidden : label))
  return (
    (site ?? '') +
    segments(rest) +
    (names ? '?' + names.join('&') : '') +
    (hash === undefined ? '' : '#' + (/[=&]/.test(hash) ? hidden : segments(hash)))
  )
}

const cleaned = new Map<string, (value: string) => string>([
  ...[...keyNames, ...plain].map((name) => [name, identifier] as const),
  ['class', safeClasses],
  ['placeholder', safeText],
  ['alt', safeText],
  ['title', safeText],
  ['aria-label', safeText],
  ['href', safeUrl],
  ['src', safeUrl],
])
const contents = new Set(['placeholder', 'alt', 'title', 'aria-label', 'href', 'src'])

// The opening tag as an agent can search for it. Only the listed attributes are read,
// so a value, an inline style or an unknown data attribute never reaches a note.
function openingTag(el: Element) {
  const owned = !!el.closest(personal)
  const filled = !!el.closest(field)
  let html = '<' + el.localName
  for (const [name, clean] of cleaned) {
    if (contents.has(name) && (owned || (filled && name !== 'placeholder'))) continue
    const raw = el.getAttribute(name)
    if (!raw) continue
    const value = clean(raw)
    const limit = name === 'class' ? 600 : 160
    const short = value.length > limit ? value.slice(0, limit) + hidden : value
    html += ` ${name}="${short.replaceAll('"', '&quot;').replaceAll('`', "'")}"`
  }
  return html + '>'
}

const silent = `script,style,template,noscript,${field},${personal}`

const longest = 55

/** The first words to look for in the code. A container with more text around them has none. */
function words(el: Element): string {
  const own = Array.from(el.childNodes).find((node) => node.nodeType === 3 && node.textContent?.trim())
  if (own) return own.textContent!
  if ((el.textContent ?? '').trim().length > longest) return ''
  for (const child of el.childNodes) {
    const found = child.nodeType === 1 && !(child as Element).matches(silent) ? words(child as Element) : ''
    if (found) return found
  }
  return ''
}

function element(el: Element) {
  const found = el.closest(silent) ? '' : safeText(words(el))
  const short = found.length > longest ? found.slice(0, longest) + hidden : found
  return openingTag(el) + (short && `${short.replaceAll('`', "'")}</${el.localName}>`)
}

/** What a mask covers on the picture leaves the source as well: texts and links. */
export function bare({ html, parent, testId, files }: Source): Source {
  const tag = (value: string) =>
    (/^<[^\s>]+(?: [\w-]+="[^"]*")*>/.exec(value)?.[0] ?? '').replace(
      / (?:placeholder|alt|title|aria-label|href|src)="[^"]*"/g,
      '',
    )
  return {
    html: tag(html),
    ...(parent && { parent: tag(parent) }),
    ...(testId && { testId }),
    ...(files && { files }),
  }
}

function shadow(el: Element) {
  try {
    return chrome.dom.openOrClosedShadowRoot(el as HTMLElement)
  } catch {
    return el.shadowRoot
  }
}

/**
 * What a click showed inside a web component or a frame of the same site. For the picker the whole
 * component is one target, but the code to change is that of the part under the pointer.
 */
export function inside(target: Element, x: number, y: number): string[] {
  const found: string[] = []
  let el = document.elementsFromPoint(x, y).find((candidate) => target.contains(candidate))
  while (el && found.length < 5 && !el.closest(personal)) {
    let root: Document | ShadowRoot | null = shadow(el)
    if (!root && el.localName === 'iframe') {
      // Chrome gives no document of another site.
      root = (el as HTMLIFrameElement).contentDocument
      const { left, top } = el.getBoundingClientRect()
      x -= left + el.clientLeft
      y -= top + el.clientTop
    }
    if (!root) break
    el = root.elementsFromPoint(x, y).find((candidate) => candidate.getRootNode() === root)
    if (el && el !== (root as Document).documentElement) found.push(element(el))
  }
  return found
}

function searchable(el: Element) {
  return (
    !!el.getAttribute('class') ||
    keyNames.some((name) => {
      const value = el.getAttribute(name)
      return !!value && !unstable(value)
    })
  )
}
export function source(el: Element): Source {
  // A bare tag cannot be searched for, so name the closest ancestor that can.
  let parent = searchable(el) ? null : el.parentElement
  while (parent && !searchable(parent)) parent = parent.parentElement
  const ancestor = el.parentElement?.closest(testNames.map((name) => `[${name}]`).join())
  const testId = testNames.map((name) => ancestor?.getAttribute(name)).find((value) => value)
  return {
    html: element(el),
    ...(parent && { parent: openingTag(parent) }),
    ...(testId && !unstable(testId) && { testId: testId.slice(0, 80) }),
  }
}
