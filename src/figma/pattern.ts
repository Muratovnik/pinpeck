import { listed, loaded } from '#src/figma/pen.ts'

export type Size = { w: number; h: number }
/** One background picture of an element, with the rules for it. */
export type Coat = {
  image: string
  clip: string
  origin: string
  size: string
  repeat: string
  x: string
  y: string
  /** Set when a picture does not fill the box alone. */
  tile?: Size & { across: boolean; down: boolean }
}

const address = (image: string) => image.match(/^url\("(.*)"\)$/s)?.[1]
/** A length from the rules, which can count a part of a side. */
const length = (value: string, side: number) =>
  [...value.matchAll(/([+-]?)\s*(-?[\d.]+)(px|%)/g)].reduce(
    (sum, [, sign, size, unit]) =>
      sum + (sign === '-' ? -1 : 1) * (unit === '%' ? (+size / 100) * side : +size),
    0,
  )

/** How large one picture is, and in which directions there are more of it. */
async function measure({ image, size, repeat }: Coat, { w, h }: Size): Promise<Coat['tile']> {
  if (image === 'none' || repeat === 'no-repeat' || size === 'cover') return
  const [wide, high = 'auto'] = size.split(' ')
  const known = size !== 'contain'
  const one = {
    w: known && wide !== 'auto' ? length(wide, w) : w,
    h: known && high !== 'auto' ? length(high, h) : h,
  }
  const url = address(image)
  if (url && (!known || wide === 'auto' || high === 'auto')) {
    const picture = await loaded(url)
    if (!picture?.naturalWidth || !picture.naturalHeight) return
    const { naturalWidth, naturalHeight } = picture
    const [across, down] = [one.w / naturalWidth, one.h / naturalHeight]
    const scale = !known ? Math.min(across, down) : wide !== 'auto' ? across : high !== 'auto' ? down : 1
    Object.assign(one, { w: naturalWidth * scale, h: naturalHeight * scale })
  }
  const [over, under = over] =
    { 'repeat-x': ['repeat', 'no-repeat'], 'repeat-y': ['no-repeat', 'repeat'] }[repeat] ?? repeat.split(' ')
  const tile = { ...one, across: over !== 'no-repeat', down: under !== 'no-repeat' }
  const more = (tile.across && one.w < w - 1) || (tile.down && one.h < h - 1)
  return more && one.w > 0 && one.h > 0 ? tile : undefined
}

/** The backgrounds of an element, the upper ones first. `area` is what they are counted from. */
export function coats(style: CSSStyleDeclaration, area: Size): Promise<Coat[]> {
  const lists = [
    style.backgroundClip,
    style.backgroundOrigin,
    style.backgroundSize,
    style.backgroundRepeat,
    style.backgroundPositionX,
    style.backgroundPositionY,
  ].map(listed)
  return Promise.all(
    listed(style.backgroundImage).map(async (image, i) => {
      const [clip, origin, size, repeat, x, y] = lists.map((list) => list[i % list.length])
      const coat = { image, clip, origin, size, repeat, x, y }
      return { ...coat, tile: await measure(coat, area) }
    }),
  )
}

/** Figma has no picture that repeats, and shows many colours in one gradient without sharp edges. */
export const odd = ({ image, tile }: Coat) => !!tile || /^(repeating-|conic-)/.test(image)

/** The largest picture, in pixels, that is made of a background. */
const most = 6e6

/** The backgrounds of a box as one picture. `from` is how far inside of the box they are counted. */
export async function draw(layers: Coat[], { w, h }: Size, from: { left: number; top: number }, area: Size) {
  const canvas = document.createElement('canvas')
  const board = canvas.getContext('2d')
  const scale = Math.min(2, Math.sqrt(most / (w * h)))
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  if (!board || !canvas.width || !canvas.height) return
  board.scale(canvas.width / w, canvas.height / h)
  for (const { image, size, repeat, x, y, tile } of layers.toReversed()) {
    const url = address(image)
    if (url && tile) {
      const picture = await loaded(url)
      if (!picture) continue
      const one = document.createElement('canvas')
      one.width = Math.max(1, Math.round(tile.w * scale))
      one.height = Math.max(1, Math.round(tile.h * scale))
      one.getContext('2d')?.drawImage(picture, 0, 0, one.width, one.height)
      const pattern = board.createPattern(one, 'repeat')
      const left = from.left + length(x, area.w - tile.w)
      const top = from.top + length(y, area.h - tile.h)
      pattern?.setTransform(
        new DOMMatrix().translate(left, top).scale(tile.w / one.width, tile.h / one.height),
      )
      if (pattern) board.fillStyle = pattern
      const [start, width] = tile.across ? [0, w] : [left, tile.w]
      const [above, height] = tile.down ? [0, h] : [top, tile.h]
      board.fillRect(start, above, width, height)
      continue
    }
    // The browser draws the others itself, as a page of its own.
    const page = document.createElement('div')
    page.style.cssText = `box-sizing:border-box;width:${w}px;height:${h}px;padding:${from.top}px 0 0 ${from.left}px`
    const inside = document.createElement('div')
    inside.style.cssText = `width:${area.w}px;height:${area.h}px`
    Object.assign(inside.style, {
      backgroundImage: image,
      backgroundSize: size,
      backgroundRepeat: repeat,
      backgroundPositionX: x,
      backgroundPositionY: y,
    })
    // What repeats goes on below the border.
    if (from.left || from.top) {
      const [right, bottom] = [w - area.w - from.left, h - area.h - from.top]
      inside.style.cssText += `;box-sizing:content-box;margin:${-from.top}px 0 0 ${-from.left}px;border:solid transparent;border-width:${from.top}px ${right}px ${bottom}px ${from.left}px`
    }
    page.append(inside)
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(page)}</foreignObject></svg>`
    const picture = await loaded('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup))
    if (picture) board.drawImage(picture, 0, 0, w, h)
  }
  return canvas.toDataURL()
}
