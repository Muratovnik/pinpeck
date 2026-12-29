import { keepLoose } from '#src/figma/context.ts'
import { above } from '#src/figma/scope.ts'

const list = (names: string) => names.trim().split(/\s+/)

/** What a layer shows. Pictures are missing: SnapDOM embeds them itself. */
const looks = list(`
  display position float clear z-index order box-sizing visibility opacity object-fit object-position
  border-top-width border-right-width border-bottom-width border-left-width
  border-top-style border-right-style border-bottom-style border-left-style
  border-top-color border-right-color border-bottom-color border-left-color
  border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius
  outline-width outline-style outline-color outline-offset box-shadow
  background-color background-image background-size background-repeat background-clip background-origin
  background-position-x background-position-y background-blend-mode
  flex-direction flex-wrap flex-grow flex-shrink align-items align-content align-self
  justify-content justify-items justify-self
  grid-template-areas grid-auto-columns grid-auto-rows grid-auto-flow
  grid-column-start grid-column-end grid-row-start grid-row-end
  overflow-x overflow-y clip-path filter backdrop-filter mix-blend-mode isolation
  transform transform-origin translate rotate scale
  color font-family font-weight font-style font-stretch font-kerning font-optical-sizing
  font-variant-caps font-variant-numeric font-variant-ligatures font-variant-position
  font-feature-settings font-variation-settings
  letter-spacing word-spacing text-align text-transform text-shadow text-overflow text-box-trim text-box-edge
  text-decoration-line text-decoration-style text-decoration-color text-decoration-thickness
  text-underline-offset text-underline-position -webkit-text-stroke-width -webkit-text-stroke-color
  -webkit-text-fill-color white-space-collapse text-wrap-mode word-break overflow-wrap hyphens tab-size
  direction writing-mode -webkit-line-clamp -webkit-box-orient column-count
  list-style-type list-style-position border-collapse border-spacing table-layout caption-side
  fill fill-opacity stroke stroke-width stroke-opacity stroke-dasharray stroke-linecap stroke-linejoin
  text-anchor dominant-baseline stop-color stop-opacity
`)
const sizes = list('width height min-width min-height max-width max-height aspect-ratio')
/** What the page tells in pixels after the layout, so that the same number can mean another rule. */
const measures = [
  ...sizes,
  ...list(`
    top right bottom left margin-top margin-right margin-bottom margin-left
    padding-top padding-right padding-bottom padding-left flex-basis row-gap column-gap column-width
    grid-template-columns grid-template-rows line-height text-indent vertical-align
  `),
]

function inCell(source: Element) {
  for (let node = above(source); node; node = above(node))
    if (getComputedStyle(node).display === 'table-cell') return true
  return false
}

/** How much of the element shows through everything that it lies in. */
function dimmed(el: Element) {
  let opacity = 1
  for (let node: Element | undefined = el; node; node = above(node))
    opacity *= +getComputedStyle(node).opacity
  return opacity
}

/**
 * The exporter lays the copy out alone at the end of the page. There it loses every style that
 * came from the parents or neighbours of the selection: a theme, an inherited font, a rule for
 * a list inside of a card. Compare each element with its source and write down what is lost.
 */
export function restyle(root: Element, sources: Map<Element, Element>) {
  const compare = (el: HTMLElement | SVGElement, names: string[]) => {
    const lost: [typeof el, string, string][] = []
    const pseudo = el.dataset.snapdomPseudo
    const source = sources.get(pseudo ? el.parentElement! : el)
    if (!source) return lost
    const [page, copy] = [getComputedStyle(source, pseudo), getComputedStyle(el)]
    const [asked, now] = pseudo ? [] : [source.computedStyleMap(), el.computedStyleMap()]
    for (const name of names) {
      // In an automatic table a fixed width plus padding sets a new minimum for the column.
      // Keep the percentage even when SnapDOM has written the measured width inline.
      if (el.style.getPropertyValue(name)) {
        if (name === 'width' && el !== root) {
          const width = asked?.get(name)?.toString()
          if (width?.includes('%') && page.display !== 'table-cell' && inCell(source))
            lost.push([el, name, width])
        }
        continue
      }
      const rule = asked && measures.includes(name)
      let value = rule ? asked.get(name)?.toString() : page.getPropertyValue(name)
      if (rule && name === 'width' && page.display === 'table-cell') value = page.width
      // The exporter lays generated content out by rules of its own, so that it tells nothing here.
      // A border without a style has no width, but gets one of its own together with the style.
      const drawn = /^(border|outline).*-width$/.test(name) && name.replace('width', 'style')
      const wakes =
        drawn && copy.getPropertyValue(drawn) === 'none' && page.getPropertyValue(drawn) !== 'none'
      const same =
        !pseudo && !wakes && value === (rule ? now?.get(name)?.toString() : copy.getPropertyValue(name))
      // The exporter gives the root its size.
      if (!value || same || value.includes('url(')) continue
      if (el !== root || !sizes.includes(name)) lost.push([el, name, value])
    }
    return lost
  }
  const original = sources.get(root) as HTMLElement
  const host = document.createElement('div')
  host.style.cssText = `all:revert;position:fixed;left:-99999px;top:0;width:${original.offsetWidth}px`
  host.append(root)
  document.body.append(host)
  // The rules of the page would change slowly what is changed here at once.
  for (const el of [root, ...root.querySelectorAll('*')])
    if (el instanceof HTMLElement || el instanceof SVGElement)
      if (/[1-9]/.test(getComputedStyle(el).transitionDuration))
        el.style.setProperty('transition', 'none', 'important')
  // The copy has its first letter apart, and the page's own rule would restyle the next one.
  // Nothing is a first letter after an inline block.
  for (const letter of root.querySelectorAll('[data-snapdom-pseudo="::first-letter"]')) {
    const stop = document.createElement('span')
    stop.style.cssText = 'all:initial;display:inline-block;width:0;height:0'
    letter.parentElement!.prepend(stop)
  }
  try {
    // Level by level: a value that is set again reaches the elements below by itself.
    for (let level = [root]; level.length; level = level.flatMap((el) => [...el.children])) {
      const elements = level.filter((el) => el instanceof HTMLElement || el instanceof SVGElement)
      // Other values are counted from the size of the font.
      for (const names of [['font-size'], [...looks, ...measures]]) {
        const lost = elements.flatMap((el) => compare(el, names))
        for (const [el, name, value] of lost) el.style.setProperty(name, value, 'important')
      }
    }
    // The exporter drops this property, and what is inside would be counted from something above.
    for (const [el, source] of sources) {
      const { contentVisibility, position } = getComputedStyle(source)
      if (contentVisibility !== 'visible' && position === 'static' && el instanceof HTMLElement)
        el.style.cssText += ';position:relative!important;inset:auto!important'
    }
    // Without offsets this stands where the text ends, and the copy would start a line for it.
    for (const generated of root.querySelectorAll<HTMLElement>('[data-snapdom-pseudo]')) {
      const source = sources.get(generated.parentElement!)
      const placed = source && getComputedStyle(source, generated.dataset.snapdomPseudo)
      if (placed?.position !== 'absolute') continue
      const { top, left, right, bottom } = placed
      for (const [name, value] of Object.entries({ top, left, right, bottom }))
        generated.style.setProperty(name, value, 'important')
    }
    // The page can size the root by the window or by its neighbours, and what is inside by the root.
    for (const name of ['width', 'height'] as const)
      (root as HTMLElement).style.setProperty(name, getComputedStyle(original)[name], 'important')
    keepLoose(sources)
    // A part of a size that the page knows by rules around the root is no part of anything here.
    const lost = [...sources].flatMap(([el, source]) => {
      if (!(el instanceof HTMLElement) || el === root) return []
      const [page, copy] = [getComputedStyle(source), getComputedStyle(el)]
      const asked = source.computedStyleMap()
      return (['width', 'height'] as const)
        .filter((name) => asked.get(name)?.toString().includes('%'))
        .filter((name) => Math.abs(parseFloat(page[name]) - parseFloat(copy[name])) > 0.5)
        .map((name) => [el, name, page[name]] as const)
    })
    for (const [el, name, value] of lost) el.style.setProperty(name, value, 'important')
    const opacity = dimmed(original)
    if (opacity < 1) (root as HTMLElement).style.setProperty('opacity', `${opacity}`, 'important')
  } finally {
    root.remove()
    host.remove()
  }
}
