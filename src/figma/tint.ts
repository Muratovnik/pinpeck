import { loaded, shared } from '#src/figma/pen.ts'

const functions = /([a-z-]+)\(((?:[^()]|\([^)]*\))*)\)/g
/** Takes the functions of a filter that only change colours apart from the others. */
function split(filter: string) {
  const all = [...filter.matchAll(functions)]
  const pick = (names: RegExp) =>
    all
      .filter(([, name]) => names.test(name))
      .map(([one]) => one)
      .join(' ')
  const opacity = all.reduce((sum, [, name, value]) => (name === 'opacity' ? sum * +value : sum), 1)
  const colors = pick(/^(brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia)$/)
  return { colors, opacity, rest: pick(/^(blur|drop-shadow)$/) }
}

const painted = [
  'color',
  'background-color',
  'background-image',
  ...['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-color`),
  'outline-color',
  'box-shadow',
  'text-shadow',
  'text-decoration-color',
  '-webkit-text-fill-color',
  'fill',
  'stroke',
  'stop-color',
]
const color = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\((?:[^()]|\([^)]*\))*\)/g
const links = /url\("(data:[^"]*)"\)/g

/** The largest side of a picture that is drawn again. */
const most = 2048

/**
 * Figma knows no filter that changes colours. Give everything in such an element the colours that it
 * has on the page. `sources` tells what each part of the copy was made from.
 */
export async function tint(copy: HTMLElement, sources: Map<Element, Element>) {
  const canvas = document.createElement('canvas')
  const board = canvas.getContext('2d', { willReadFrequently: true })
  if (!board) return
  const known = new Map<string, string>()
  const flat = (value: string, filter: string) => {
    const key = filter + value
    if (known.has(key)) return known.get(key)!
    canvas.width = canvas.height = 1
    board.filter = filter
    board.fillStyle = value
    board.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = board.getImageData(0, 0, 1, 1).data
    known.set(key, `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`)
    return known.get(key)!
  }
  const drawn = async (url: string, filter: string, size = 0) => {
    const picture = await loaded(url)
    if (!picture) return url
    const { naturalWidth: w, naturalHeight: h } = picture
    if (!w || !h) return url
    // A drawing has as many pixels as it is asked for.
    const large = url.startsWith('data:image/svg') ? Math.max(1, (2 * size) / Math.max(w, h)) : 1
    const scale = Math.min(large, most / Math.max(w, h))
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    board.filter = filter
    board.drawImage(picture, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL()
  }

  const filtered = [...sources].flatMap(([el, source]) => {
    if (!(el instanceof HTMLElement || el instanceof SVGSVGElement)) return []
    const parts = split(getComputedStyle(source).filter)
    return parts.colors || parts.opacity !== 1 ? [{ el, source, ...parts }] : []
  })
  // What is deeper changes first.
  for (const { el, source, colors, opacity, rest } of filtered.reverse()) {
    el.style.setProperty('filter', rest || 'none', 'important')
    if (opacity !== 1)
      el.style.setProperty('opacity', `${+getComputedStyle(source).opacity * opacity}`, 'important')
    if (!colors) continue
    for (const part of [el, ...el.querySelectorAll('*')]) {
      if (!(part instanceof HTMLElement || part instanceof SVGElement)) continue
      const pseudo = part.dataset.snapdomPseudo
      const from = sources.get(pseudo ? part.parentElement! : part)
      if (!from) continue
      const page = getComputedStyle(from, pseudo)
      const size = from instanceof HTMLElement ? Math.max(from.offsetWidth, from.offsetHeight) : 0
      for (const name of painted) {
        const now = shared(part.style.getPropertyValue(name), copy) || page.getPropertyValue(name)
        // Every other piece is the address of a picture.
        const pieces = now.split(links)
        for (const [i, one] of pieces.entries())
          pieces[i] =
            i % 2 ? `url("${await drawn(one, colors, size)}")` : one.replace(color, (c) => flat(c, colors))
        if (pieces.join('') !== now) part.style.setProperty(name, pieces.join(''), 'important')
      }
      if (part instanceof HTMLImageElement && part.src.startsWith('data:'))
        part.src = await drawn(part.src, colors, size)
      // The exporter hands over the picture of the page, unless it has to draw the element.
      if (part instanceof HTMLImageElement && page.clipPath === 'none')
        part.style.setProperty('clip-path', 'inset(0)', 'important')
    }
  }
}
