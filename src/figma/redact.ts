import type { SnapdomPlugin } from '@zumer/snapdom'
import type { Effects } from '#src/figma/effects.ts'
import { anonymous, release } from '#src/figma/pictures.ts'
import { keepContext } from '#src/figma/context.ts'
import { paint as repaint } from '#src/figma/paint.ts'
import { plain, size } from '#src/figma/formats.ts'
import { tint } from '#src/figma/tint.ts'
import { forReader } from '#src/figma/omit.ts'
import { besideScrollbars } from '#src/figma/layout.ts'
import { listed, pen } from '#src/figma/pen.ts'
import { cut, within } from '#src/figma/scope.ts'
import { restyle } from '#src/figma/restyle.ts'
import { embed } from '#src/figma/sprites.ts'
import { cleanSvg } from '#src/figma/svg.ts'

const buttons = new Set(['button', 'submit', 'reset', 'image'])

function clearField(el: Element, source?: Element) {
  if (el instanceof HTMLSelectElement) {
    // The options gave the list its size.
    const { offsetWidth, offsetHeight } = source as HTMLElement
    el.replaceChildren()
    el.style.cssText += `;box-sizing:border-box;width:${offsetWidth}px;height:${offsetHeight}px`
  } else if (el instanceof HTMLTextAreaElement) {
    el.textContent = ''
    el.value = ''
  } else if (el instanceof HTMLInputElement && !buttons.has(el.type)) {
    for (const name of ['value', 'checked']) el.removeAttribute(name)
    el.checked = false
    if (el.type !== 'file') el.value = ''
  }
}

/** Keep the room that a line of unselected text takes, without the text. */
function blank(source: Element, copy: Element) {
  const texts = (el: Element) => [...el.childNodes].filter((node) => node instanceof Text)
  const range = document.createRange()
  const originals = texts(source)
  const flow = !/flex|grid/.test(getComputedStyle(source).display)
  for (const [i, text] of texts(copy).entries()) {
    if (!text.data.trim()) continue
    const spacers: Element[] = []
    if (originals[i]) {
      range.selectNodeContents(originals[i])
      for (const box of flow ? range.getClientRects() : [range.getBoundingClientRect()]) {
        const spacer = document.createElement('span')
        spacer.style.cssText = `display:inline-block;width:${box.width}px;height:${flow ? 0 : box.height}px`
        spacers.push(spacer)
      }
    }
    text.replaceWith(...spacers)
  }
}

const shown = (el: Element) => getComputedStyle(el).visibility === 'visible' && !cut(el)
/** Without a width or a height there is no place for a picture. */
const flat = (el: Element) => {
  const { width, height } = el.getBoundingClientRect()
  return !width || !height
}

/** What else decides about the room of an element with a known size. */
const places = ['margin', 'float', 'clear', 'order', 'gridArea', 'overflow'] as const
/** The part of a line that text with such styles takes, as the height of a box and its place. */
function line(style: CSSStyleDeclaration) {
  const letters = pen(style)
  if (!letters || style.verticalAlign !== 'baseline') return { height: '0' }
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = letters.measureText('')
  const [up, down] = [fontBoundingBoxAscent, fontBoundingBoxDescent].map(Math.round)
  const height = parseFloat(style.lineHeight) || up + down
  return { height: `${height}px`, verticalAlign: `${-down - (height - up - down) / 2}px` }
}

/** SnapDOM leaves room for an excluded element, but not where its rules put it, and the rest would move. */
function keepPlaces(source: Element, spacers: HTMLElement[], excluded: (el: Element) => boolean) {
  const styles = [...source.children].filter(excluded).map((el) => getComputedStyle(el))
  const flow = styles.filter(
    ({ display, position }) => display !== 'none' && !/absolute|fixed/.test(position),
  )
  if (flow.length !== spacers.length) return
  for (const [i, style] of flow.entries()) {
    const spacer = spacers[i].style
    for (const name of places) spacer[name] = style[name]
    spacer.flex = 'none'
    // Without its letters it would stand on the line, and the line would become higher.
    const isText = style.display === 'inline' && style.height === 'auto'
    if (style.display.startsWith('inline')) spacer.verticalAlign = 'top'
    if (style.display === 'inline' && !isText) spacer.verticalAlign = style.verticalAlign
    if (isText) Object.assign(spacer, { marginTop: '0', marginBottom: '0', ...line(style) })
  }
}

/**
 * The exporter puts what is scrolled into an inline block and moves that. Lines can be longer there,
 * without the scrollbar, and the baseline of the line that holds the block can push it down.
 */
function keepScrolled(source: Element, copy: Element) {
  if (!(source instanceof HTMLElement && copy instanceof HTMLElement)) return
  if (!source.scrollTop && !source.scrollLeft) return
  const [moved] = copy.children
  if (copy.childElementCount === 1 && moved instanceof HTMLElement && moved.style.transform)
    moved.style.verticalAlign = 'top'
  const paddings = besideScrollbars(source)
  if (!Object.keys(paddings).length) return
  Object.assign(copy.style, paddings)
  if (getComputedStyle(source).boxSizing === 'border-box') return
  const [width, height] = [`${source.offsetWidth}px`, `${source.offsetHeight}px`]
  Object.assign(copy.style, { boxSizing: 'border-box', width, height })
}

/**
 * Where a list of fonts has one for icons, SnapDOM lets a prop make the height of the line. Only the
 * first line of the text has it, and the others would lie on each other.
 */
function unprop(clone: Element, sources: Map<Element, Element>) {
  for (const prop of clone.querySelectorAll('span')) {
    const holder = prop.parentElement!
    if (sources.has(prop) || prop.style.width !== '0px' || holder.style.lineHeight !== '0') continue
    prop.remove()
    holder.style.removeProperty('line-height')
  }
}

/** SnapDOM treats even a fallback icon font as the font of the text. */
function keepGenerated(copy: HTMLElement, source: Element, silent: (source: Element) => boolean) {
  for (const side of ['before', 'after'] as const) {
    const pseudo = '::' + side
    const child = side === 'before' ? copy.firstElementChild : copy.lastElementChild
    const generated = child?.getAttribute('data-snapdom-pseudo') === pseudo ? child : null
    if (!generated && copy.hasAttribute('data-snapdom-has-' + side)) continue
    const style = getComputedStyle(source, pseudo)
    if (
      generated &&
      (style.display === 'table' || (style.display === 'block' && style.clear !== 'none')) &&
      style.whiteSpaceCollapse === 'collapse' &&
      !generated.childElementCount &&
      /^[ \t\r\n]*$/.test(generated.textContent ?? '')
    ) {
      generated.textContent = ''
      continue
    }
    if (!/icon/i.test(style.fontFamily) || /icon/i.test(listed(style.fontFamily)[0])) continue
    const text = /^"([^"\\]+)"$/.exec(style.content)?.[1]
    if (!text || /\p{Co}/u.test(text) || style.display === 'none' || silent(source)) continue
    const span = generated ?? document.createElement('span')
    span.textContent = text
    if (!generated) {
      span.setAttribute('data-snapdom-pseudo', pseudo)
      copy.setAttribute('data-snapdom-has-' + side, '1')
      if (side === 'before') copy.prepend(span)
      else copy.append(span)
    }
  }
}

/** The page has been drawn again, or it is in a tab that nobody sees. */
const painted = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    setTimeout(resolve, 200)
  })

const pictures = { 'background-image': 'none', 'border-image': 'none' }
const paint = {
  ...pictures,
  'background-color': 'transparent',
  'border-color': 'transparent',
  'box-shadow': 'none',
}
/** Without the picture that cuts out an icon, its fill would show as a box. */
const cutOut = (source: Element) =>
  getComputedStyle(source).maskImage.includes('url(')
    ? { ...pictures, 'mask-image': 'none', 'background-color': 'transparent' }
    : pictures
/**
 * SnapDOM leaves the address of a picture that it could not load in time, and the exporter would wait
 * for that picture without an end.
 */
function dropUnloaded(copy: Element, source: Element) {
  if (!(copy instanceof HTMLElement || copy instanceof SVGElement)) return
  const page = getComputedStyle(source)
  for (const name of ['background-image', 'border-image-source', 'mask-image']) {
    const value = copy.style.getPropertyValue(name) || page.getPropertyValue(name)
    if (!/url\("(?!data:|#)/.test(value)) continue
    copy.style.setProperty(name, 'none', 'important')
    if (name === 'mask-image') copy.style.setProperty('background-color', 'transparent', 'important')
  }
}
function style(copy: Element, styles: Record<string, string>) {
  if (copy instanceof HTMLElement)
    for (const [name, value] of Object.entries(styles)) copy.style.setProperty(name, value, 'important')
}

/** The exporter passes over an element without a box of its own, together with all that is in it. */
function unwrap(copy: Element) {
  for (const node of copy.childNodes) {
    if (!(node instanceof Text) || !node.data.trim()) continue
    const line = copy.cloneNode() as HTMLElement
    line.style.setProperty('display', 'inline', 'important')
    node.replaceWith(line)
    line.append(node)
  }
  copy.replaceWith(...copy.childNodes)
}

/**
 * `hidden` is under a mask, and `bare` are containers that masks touch: they lose their own
 * pictures. `left` is there when something is masked and receives what is taken out for that.
 * `ancestors` are not selected and lose their pictures and text, and `closed` elements their text.
 * `sources` receives what each copy was made from.
 */
export function redact(
  { ancestors, closed }: { ancestors: Set<Element>; closed: Set<Element> },
  {
    hidden,
    pictures: bare,
    left,
  }: { hidden: Set<Element>; pictures: Set<Element>; left: Set<Element> | null },
  sources: Map<Element, Element>,
  effects: Effects,
): SnapdomPlugin {
  const silent = (source: Element) =>
    ancestors.has(source) || !shown(source) || closed.has(source) || within(hidden, source)
  return {
    name: 'pinpeck-redact',
    resolveNode: anonymous,
    async afterClone({ clone, nodeMap, shouldExclude }) {
      if (!clone) return
      await embed(clone)
      const nodes = nodeMap as Map<Node, Element>
      const drawings = [clone, ...clone.querySelectorAll('svg')].filter((el) => el.localName === 'svg')
      for (const el of [clone, ...clone.querySelectorAll('*')]) {
        const source = nodes.get(el)
        if (source) {
          sources.set(el, source)
          release(source)
          const spacers = [...el.children].filter(
            (child): child is HTMLElement =>
              child instanceof HTMLElement && !nodes.has(child) && child.style.visibility === 'hidden',
          )
          if (spacers.length) keepPlaces(source, spacers, shouldExclude)
        }
        // SnapDOM embeds other pictures, but would let the browser fetch these with cookies.
        if (el instanceof HTMLElement)
          for (const name of ['list-style-image', 'cursor'])
            el.style.setProperty(name, name === 'cursor' ? 'auto' : 'none', 'important')
        if (source && silent(source) && !el.matches('textarea,select')) blank(source, el)
        if (el instanceof SVGSVGElement && !el.ownerSVGElement) cleanSvg(el, drawings)
        else clearField(el, source)
      }
      keepContext(sources)
    },
    // SnapDOM puts background pictures into the copy after the hook above.
    async beforeRender({ clone }) {
      // SnapDOM has just shown such parts and put them back. They have no size until the next frame.
      if ([...sources.values()].some((el) => getComputedStyle(el).contentVisibility === 'auto'))
        await painted()
      if (!left)
        for (const [el, source] of sources) if (el instanceof HTMLElement) keepGenerated(el, source, silent)
      // A rule such as `span::after` would add its content once more, to the element that already has it.
      for (const generated of clone?.querySelectorAll('[data-snapdom-pseudo]') ?? [])
        for (const side of ['before', 'after']) generated.setAttribute('data-snapdom-has-' + side, '1')
      if (clone) unprop(clone, sources)
      if (clone) restyle(clone, sources)
      for (const [el, source] of sources) {
        if (getComputedStyle(source).display !== 'contents' || within(hidden, source)) continue
        // What CSS adds to the wrapper is judged by its owner, which is about to go. Under a mask
        // nothing would prove where that is.
        for (const generated of el.querySelectorAll(':scope > [data-snapdom-pseudo]')) {
          const unseen = forReader(source, generated.getAttribute('data-snapdom-pseudo')!)
          if (!unseen && !left) continue
          if (!unseen && !ancestors.has(source)) left!.add(generated)
          generated.remove()
        }
        unwrap(el)
        sources.delete(el)
      }
      const bared = (source: Element) => ancestors.has(source) || bare.has(source) || flat(source)
      for (const [el, source] of sources) {
        keepScrolled(source, el)
        dropUnloaded(el, source)
        // An effect that has no layers of its own is drawn as a picture of everything in it.
        if (hidden.has(source)) style(el, { opacity: '0' })
        if (!shown(source)) style(el, { ...cutOut(source), ...paint })
        else if (bared(source)) style(el, cutOut(source))
      }
      if (clone instanceof HTMLElement) {
        const cut = (source: Element) => hidden.has(source) || !shown(source) || bared(source)
        size(clone, sources)
        await plain(clone)
        await tint(clone, sources)
        await repaint(clone, sources, cut, effects)
      }
      effects.find(!!left)
      effects.take()
    },
  }
}
