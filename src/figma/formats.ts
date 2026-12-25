import { listed, loaded, shared } from '#src/figma/pen.ts'
import { markupOf } from '#src/figma/svg.ts'

const links = /url\("(data:image\/(?:webp|avif|bmp|x-icon|vnd\.microsoft\.icon)[^"]*)"\)/g
const odd = /^data:image\/(?:webp|avif|bmp|x-icon|vnd\.microsoft\.icon)/

/** The largest side of a picture that is written anew. */
const most = 4096

/** Inside of a drawing Figma reads only the oldest formats. Write the other pictures of the copy in them. */
export async function plain(copy: HTMLElement) {
  const canvas = document.createElement('canvas')
  const board = canvas.getContext('2d', { willReadFrequently: true })
  if (!board) return
  const known = new Map<string, string>()
  const written = async (url: string) => {
    if (known.has(url)) return known.get(url)!
    const picture = await loaded(url)
    const { naturalWidth: w = 0, naturalHeight: h = 0 } = picture ?? {}
    if (!picture || !w || !h) return url
    const scale = Math.min(1, most / Math.max(w, h))
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    board.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const { data } = board.getImageData(0, 0, canvas.width, canvas.height)
    let whole = true
    for (let i = 3; whole && i < data.length; i += 4) whole = data[i] === 255
    known.set(url, whole ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL())
    return known.get(url)!
  }
  const rewrite = async (value: string) => {
    // Every other piece is the address of a picture.
    const pieces = value.split(links)
    for (let i = 1; i < pieces.length; i += 2) pieces[i] = `url("${await written(pieces[i])}")`
    return pieces.join('')
  }

  for (const name of copy.style)
    if (name.startsWith('--snapdom-b')) {
      const value = copy.style.getPropertyValue(name)
      const now = await rewrite(value)
      if (now !== value) copy.style.setProperty(name, now)
    }
  for (const el of [copy, ...copy.querySelectorAll('*')]) {
    if (el instanceof HTMLImageElement && odd.test(el.src)) el.src = await written(el.src)
    else if (el instanceof SVGImageElement && odd.test(el.href.baseVal)) {
      const url = await written(el.href.baseVal)
      el.removeAttribute('xlink:href')
      el.setAttribute('href', url)
    }
    if (!(el instanceof HTMLElement) || !el.style.backgroundImage.includes('data:image/')) continue
    const value = shared(el.style.backgroundImage, copy)
    const now = await rewrite(value)
    if (now !== value)
      el.style.setProperty('background-image', now, el.style.getPropertyPriority('background-image'))
  }
}

/** A drawing with a shape of its own, but no size. */
function unsized(image: string) {
  const [, url = ''] = image.match(/^url\("?(data:image\/svg[^"]*)"?\)$/s) ?? []
  try {
    const [tag = ''] = markupOf(url)?.match(/<svg[^>]*>/) ?? []
    return tag.includes('viewBox=') && !/\s(width|height)=/.test(tag)
  } catch {
    return false
  }
}

/** The browser fits such a drawing into the element, and the exporter gives it a size. Tell that one. */
export function size(copy: HTMLElement, sources: Map<Element, Element>) {
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    if (!(el instanceof HTMLElement)) continue
    const pseudo = el.dataset.snapdomPseudo
    const source = sources.get(pseudo ? el.parentElement! : el)
    if (!source) continue
    for (const kind of ['mask', 'background']) {
      const images = shared(el.style.getPropertyValue(`${kind}-image`), copy)
      if (!images.includes('data:image/svg')) continue
      const sizes = listed(getComputedStyle(source, pseudo).getPropertyValue(`${kind}-size`))
      const now = listed(images).map((image, i) => {
        const one = sizes[i % sizes.length]
        return /^auto( auto)?$/.test(one) && unsized(image) ? 'contain' : one
      })
      if (now.includes('contain')) el.style.setProperty(`${kind}-size`, now.join(', '), 'important')
    }
  }
}
