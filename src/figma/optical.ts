import { box, px } from '#src/figma/split.ts'

const lettering = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontStretch',
  'fontVariantCaps',
  'fontFeatureSettings',
  'fontKerning',
  'textTransform',
] as const

/**
 * A font can have narrower letters for headings, which the browser takes by the size of the text.
 * Figma always writes in those for small text, and a heading does not fit in its lines. Tells the
 * letter spacing with which it does.
 */
export function optical(root: Element) {
  const spacing = new Map<Element, string>()
  const board = box('position:absolute;visibility:hidden;white-space:nowrap')
  const probe = (style: CSSStyleDeclaration, text: string) =>
    ['auto', 'none'].map((sizing) => {
      const one = box('width:max-content')
      for (const name of lettering) one.style[name] = style[name]
      one.style.fontOpticalSizing = sizing
      one.textContent = text
      board.append(one)
      return one
    })
  const wider = ([auto, none]: Element[]) =>
    none.getBoundingClientRect().width - auto.getBoundingClientRect().width
  const written = [root, ...root.querySelectorAll('*')].flatMap((el) => {
    const text = [...el.childNodes].map((node) => (node.nodeType === 3 ? node.nodeValue : '')).join('')
    const style = getComputedStyle(el)
    return text.trim() && style.fontOpticalSizing === 'auto' ? [{ el, text, style }] : []
  })
  const fonts = new Map<string, typeof written>()
  for (const one of written) {
    const font = lettering.map((name) => one.style[name]).join()
    const known = fonts.get(font)
    if (known) known.push(one)
    else fonts.set(font, [one])
  }
  // Few pages have such a font at all, and one word tells it.
  root.after(board)
  const words = [...fonts.values()].map((ones) => ({ ones, probes: probe(ones[0].style, 'Hamburgefonstiv') }))
  const found = words.filter(({ probes }) => Math.abs(wider(probes)) > 0.05)
  const texts = found.flatMap(({ ones }) =>
    ones.map((one) => ({ ...one, probes: probe(one.style, one.text.trim()) })),
  )
  for (const { el, text, style, probes } of texts)
    spacing.set(el, `${px(style.letterSpacing) - wider(probes) / [...text.trim()].length}px`)
  board.remove()
  return spacing
}
