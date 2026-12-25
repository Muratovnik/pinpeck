import { FigmaError } from '#src/figma/error.ts'
import type { Box } from '#src/model/geometry.ts'

export function decodeText(base64: string) {
  const binary = atob(base64)
  // `Uint8Array.from` makes an object of every letter, which takes minutes for a copy with many pictures.
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function encodeText(text: string) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(binary)
}

/** Remove text that no part of the drawing refers to, such as the other icons of a shared sprite. */
function cleanDefs(svg: Element, users: Element[]) {
  const links = new Map<string, Element[]>()
  for (const el of users.flatMap((user) => [user, ...user.querySelectorAll('*')])) {
    const values = el.localName === 'style' ? [el.textContent!] : [...el.attributes].map(({ value }) => value)
    for (const [, id] of values.join(' ').matchAll(/#([^\s"')]+)/g))
      links.set(id, [...(links.get(id) ?? []), el])
  }
  const used = (part: Element) =>
    [part, ...part.querySelectorAll('[id]')].some(({ id }) =>
      links.get(id)?.some((el) => !part.contains(el) && users.some((user) => user.contains(el))),
    )
  for (let left = -1; left;) {
    const spare = [...svg.querySelectorAll('defs > :not(style), symbol')].filter(
      (part) => part.textContent!.trim() && !used(part),
    )
    for (const part of spare) part.remove()
    left = spare.length
  }
}

/** Remove from vector markup everything that neither it nor its `users` need to be drawn. */
export function cleanSvg(svg: Element, users: Element[] = [svg]) {
  const notes = svg.ownerDocument.createNodeIterator(svg, NodeFilter.SHOW_COMMENT)
  for (let note = notes.nextNode(); note; note = notes.nextNode()) (note as Comment).remove()
  cleanDefs(svg, users)
  const markup = users.map((user) => user.outerHTML).join('')
  const named = new Set([...markup.matchAll(/#([\w-]+)/g)].map(([, id]) => id))
  // A page can have thousands of names, and a search for each would take seconds.
  const isNamed = (id: string) => (/^[\w-]+$/.test(id) ? named.has(id) : markup.includes('#' + id))
  const styled = svg.querySelector('style')
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    if (/^(title|desc|metadata|script)$/.test(el.localName)) {
      el.remove()
      continue
    }
    for (const name of el.getAttributeNames()) {
      const value = el.getAttribute(name)!
      const link = /^(xlink:)?href$/.test(name)
      const unused = name === 'id' ? !isNamed(value) : name === 'class' && !styled
      if (unused || /^(on|data-|aria-)/.test(name) || (link && !/^(#|data:)/.test(value)))
        el.removeAttribute(name)
      else if (link) el.setAttribute(name, cleanPicture(value))
    }
  }
}

/** How much lower than other programs Figma has to put a text of a drawing. */
export const lowered = 'data-pinpeck-lower'
function lower(svg: Element) {
  for (const text of svg.querySelectorAll<SVGElement>(`[${lowered}]`)) {
    const by = text.getAttribute(lowered)
    text.setAttribute('transform', `${text.getAttribute('transform') ?? ''} translate(0 ${by})`.trim())
    const { transform } = text.style
    if (transform && transform !== 'none') text.style.transform = `${transform} translate(0px, ${by}px)`
  }
}

/** The exporter puts a drawing of the page where it is, and its own rules would move it once more. */
export const placed = 'data-pinpeck-placed'
function settle(svg: Element) {
  for (const el of [svg, ...svg.querySelectorAll<SVGElement>('svg')])
    if (el instanceof SVGElement && el.hasAttribute(placed))
      for (const name of ['transform', 'translate', 'rotate', 'scale']) el.style.removeProperty(name)
}

/** `forFigma` is a drawing that Figma reads as a part of its own format. */
export function cleanSvgText(text: string, forFigma = false) {
  const { documentElement } = new DOMParser().parseFromString(text, 'image/svg+xml')
  if (documentElement.localName !== 'svg' || documentElement.querySelector('parsererror'))
    throw new FigmaError('figmaFormat')
  settle(documentElement)
  if (forFigma) lower(documentElement)
  cleanSvg(documentElement)
  // Figma does not understand a rule with this word, and takes the usual value instead.
  for (const el of [documentElement, ...documentElement.querySelectorAll('[style]')])
    if (el.hasAttribute('style'))
      el.setAttribute('style', el.getAttribute('style')!.replace(/\s*!important/g, ''))
  return new XMLSerializer().serializeToString(documentElement)
}

/** Show this area of the drawing. The exporter shows the root, whatever is drawn or selected there. */
export const frame = (svg: string, { x, y, w, h }: Box) =>
  svg.replace(/^<svg[^>]*>/, (tag) => {
    const [left, top] = [Math.floor(x), Math.floor(y)]
    const [width, height] = [Math.ceil(x + w) - left, Math.ceil(y + h) - top]
    return tag
      .replace(/ width="[^"]*"/, ` width="${width}"`)
      .replace(/ height="[^"]*"/, ` height="${height}"`)
      .replace(/viewBox="[^"]*"/, `viewBox="${left} ${top} ${width} ${height}"`)
  })

/** Figma takes fonts by name. Leave out the site's font files and the widths tied to them. */
export function withoutFonts(svg: string) {
  return svg
    .replace(/@font-face\s*\{[^}]*\}/g, '')
    .replace(/<(?:text|tspan)\b[^>]*>/g, (tag) => tag.replace(/ (?:textLength|lengthAdjust)="[^"]*"/g, ''))
}

/** The markup of a drawing that is written into its address. */
export function markupOf(url: string) {
  const [, type, data] = url.match(/^data:image\/svg\+xml([^,]*),(.*)$/s) ?? []
  if (data !== undefined) return type.endsWith(';base64') ? decodeText(data) : decodeURIComponent(data)
}

/** The exporter nests drawings of its own, each signed with the address of the page. */
export function cleanPicture(url: string) {
  try {
    const markup = markupOf(url)
    if (markup === undefined) return url
    const text = cleanSvgText(withoutFonts(markup), true)
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text)
  } catch {
    // A picture that is broken on the page as well.
    return 'data:,'
  }
}
