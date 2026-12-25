import type { Effects } from '#src/figma/effects.ts'
import { shared } from '#src/figma/pen.ts'
import { coats, draw, odd, type Coat, type Size } from '#src/figma/pattern.ts'
import { clear } from '#src/figma/shadows.ts'
import { box, px } from '#src/figma/split.ts'

type Edges = { top: number; right: number; bottom: number; left: number }

const sides = ['top', 'right', 'bottom', 'left'] as const
const corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'] as const
const none: Edges = { top: 0, right: 0, bottom: 0, left: 0 }
/** The exporter hands over a drawing of an element without text that something cuts. */
const drawn = 'clip-path:inset(0);'

/** The corners in pixels, as the browser makes them fit the box. */
function rounding(style: CSSStyleDeclaration, { w, h }: Size) {
  const all = corners.map((corner) => {
    const [x, y = x] = style[`border${corner}Radius`].split(' ')
    const size = (value: string, side: number) => (value.endsWith('%') ? (px(value) / 100) * side : px(value))
    return { x: size(x, w), y: size(y, h) }
  })
  const [a, b, c, d] = all
  const fit = Math.min(
    1,
    ...[w / (a.x + b.x), w / (c.x + d.x), h / (a.y + d.y), h / (b.y + c.y)].filter(Number.isFinite),
  )
  return all.map(({ x, y }) => ({ x: x * fit, y: y * fit }))
}

/** The same corners further inside. */
function radius(all: { x: number; y: number }[], { top, right, bottom, left }: Edges) {
  const [a, b, c, d] = all
  const less = (value: number, by: number) => `${Math.max(0, value - by)}px`
  const across = [less(a.x, left), less(b.x, right), less(c.x, right), less(d.x, left)]
  const down = [less(a.y, top), less(b.y, top), less(c.y, bottom), less(d.y, bottom)]
  return `border-radius:${across.join(' ')} / ${down.join(' ')};`
}

const visible = (style: CSSStyleDeclaration, side: (typeof sides)[number]) =>
  px(style.getPropertyValue(`border-${side}-width`)) > 0 &&
  !/none|hidden/.test(style.getPropertyValue(`border-${side}-style`)) &&
  !clear(style.getPropertyValue(`border-${side}-color`))

/**
 * What a layer cannot show of a background or a border goes to boxes behind the content. There each
 * background has the part of the element that it fills, and the exporter draws the rest.
 */
async function boxes(style: CSSStyleDeclaration, size: Size) {
  const { w, h } = size
  const edge = (name: string) =>
    Object.fromEntries(
      sides.map((side) => [side, px(style.getPropertyValue(name.replace('*', side)))]),
    ) as Edges
  const [border, padding] = [edge('border-*-width'), edge('padding-*')]
  const inner = { w: w - border.left - border.right, h: h - border.top - border.bottom }
  const layers = await coats(style, inner)
  if (layers.some(({ clip }) => clip === 'text')) return
  const lined = sides.filter((side) => visible(style, side))
  const wide = sides.some((side) => border[side])
  const colored = !clear(style.backgroundColor)
  const around = rounding(style, size)

  const oval =
    around.some(({ x, y }) => Math.abs(x - y) > 0.5) &&
    (lined.length > 0 || colored || layers.some(({ image }) => image !== 'none'))
  const double = lined.some(
    (side) => style.getPropertyValue(`border-${side}-style`) === 'double' && border[side] > 2,
  )
  const pictured = wide && style.borderImageSource.includes('gradient(')
  const colors = new Set(
    sides.filter((side) => border[side]).map((side) => style.getPropertyValue(`border-${side}-color`)),
  )
  const triangle = (inner.w < 1 || inner.h < 1) && lined.length > 0 && colors.size > 1
  const parted = layers.some(
    ({ clip, image: one }, i) =>
      (one !== 'none' || (colored && i === layers.length - 1)) &&
      ((clip === 'content-box' && sides.some((side) => border[side] || padding[side])) ||
        (clip === 'padding-box' && wide && layers.length > 1)),
  )
  const framed = oval || double || pictured || triangle
  if (!framed && !parted && !layers.some(odd)) return
  const cuts = !/visible/.test(style.overflowX + style.overflowY) || style.overflowX !== style.overflowY
  // What the element cuts goes only as far as its border. That one stays where it is.
  const keeps = wide && (cuts || (style.display === 'table-cell' && style.borderCollapse === 'collapse'))
  if (keeps && framed) return

  const insets: Record<string, Edges> = {
    'border-box': none,
    'padding-box': border,
    'content-box': Object.fromEntries(sides.map((side) => [side, border[side] + padding[side]])) as Edges,
  }
  const place = (inset: Edges) =>
    `position:absolute;z-index:-1;pointer-events:none;${sides
      .map((side) => `${side}:${inset[side] - border[side]}px;`)
      .join('')}${radius(around, inset)}`
  const line = lined.length
    ? sides
        .map((side) => {
          const [name, color] = ['width', 'color'].map((what) =>
            style.getPropertyValue(`border-${side}-${what}`),
          )
          return `border-${side}:${name} ${style.getPropertyValue(`border-${side}-style`)} ${color};`
        })
        .join('')
    : ''

  const found: HTMLElement[] = []
  const last = layers.length - 1
  for (let i = last; i >= 0;) {
    const { clip } = layers[i]
    const from = i
    while (i >= 0 && layers[i].clip === clip) i--
    const own = layers.slice(i + 1, from + 1).filter((one) => one.image !== 'none')
    const color = from === last && colored ? style.backgroundColor : 'rgba(0, 0, 0, 0)'
    if (!own.length && clear(color)) continue
    const whole = clip === 'border-box' && !keeps
    const inset = whole ? none : insets[clip === 'border-box' ? 'padding-box' : clip]
    // A picture is counted from the inside of the border, also where it shows below that.
    const inside = whole && wide && own.some(({ origin }) => origin !== 'border-box')
    const both = whole && oval && !double && !pictured
    const edges = both
      ? line
      : inside
        ? sides.map((s) => `border-${s}:${border[s]}px solid transparent;`).join('')
        : ''
    const el = box(place(inset) + edges + (oval ? drawn : ''))
    const each = (name: keyof Coat) => own.map((one) => one[name]).join(', ')
    el.style.backgroundColor = color
    if (own.length) {
      const origin = own.map((one) => (inside && one.origin !== 'border-box' ? 'padding-box' : 'border-box'))
      Object.assign(el.style, {
        backgroundImage: each('image'),
        backgroundSize: each('size'),
        backgroundRepeat: each('repeat'),
        backgroundPositionX: each('x'),
        backgroundPositionY: each('y'),
        backgroundOrigin: origin.join(', '),
      })
    }
    if (own.some(odd)) {
      const room = { w: w - inset.left - inset.right, h: h - inset.top - inset.bottom }
      const picture = await draw(own, room, inside ? border : none, inside ? inner : room)
      if (picture)
        Object.assign(el.style, {
          backgroundImage: `url("${picture}")`,
          backgroundSize: '100% 100%',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: '0 0',
          backgroundOrigin: 'border-box',
          ...(!both && { border: 'none' }),
        })
    }
    found.push(el)
    if (both) return { found, keeps }
  }
  if (pictured) {
    const el = box(place(none))
    const { top, right, bottom, left } = border
    const [x, y] = [w - right, h - bottom].map((value) => `${value}px`)
    el.style.backgroundImage = style.borderImageSource
    el.style.clipPath = `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${left}px ${y}, ${x} ${y}, ${x} ${top}px, ${left}px ${top}px)`
    found.push(el)
  } else if (double) {
    for (const deep of [0, 2 / 3]) {
      const inset = Object.fromEntries(sides.map((side) => [side, border[side] * deep])) as Edges
      const el = box(place(inset) + (oval ? drawn : ''))
      for (const side of lined)
        el.style.setProperty(
          `border-${side}`,
          `${Math.max(1, Math.round(border[side] / 3))}px solid ${style.getPropertyValue(`border-${side}-color`)}`,
        )
      found.push(el)
    }
  } else if (line && !keeps) found.push(box(place(none) + line + (oval || triangle ? drawn : '')))
  return { found, keeps }
}

/** The colours in the copy can be other ones by now. */
const seen = (el: HTMLElement, page: CSSStyleDeclaration, copy: HTMLElement) => {
  const read = (name: string) =>
    (/^(background|border).*(image|color)$/i.test(name) && shared(el.style.getPropertyValue(name), copy)) ||
    page.getPropertyValue(name)
  return new Proxy(page, {
    get(_, name: string) {
      if (name === 'getPropertyValue') return read
      return read(name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()))
    },
  })
}

/** Whether something in the element is counted from above it, and would move if it had a position. */
const loose = (source: Element) =>
  [...source.querySelectorAll('*')].some((el) => /absolute|fixed/.test(getComputedStyle(el).position))

const inlined = /^(inline|contents|none|table|inline-table|table-(row|column|header|footer).*)$/

async function repaint(
  el: HTMLElement,
  source: Element,
  { copy, effects }: { copy: HTMLElement; effects: Effects },
  pseudo?: string,
) {
  const style = seen(el, getComputedStyle(source, pseudo), copy)
  if (
    inlined.test(style.display) ||
    el.matches('img,canvas,video,input,select,textarea,progress,meter,iframe')
  )
    return
  const image = style.backgroundImage
  if (
    image === 'none' &&
    style.borderTopLeftRadius === '0px' &&
    sides.every((side) => !visible(style, side))
  ) {
    if (style.borderTopRightRadius === '0px' && style.borderBottomRightRadius === '0px') return
  }
  const whole = style.boxSizing === 'border-box'
  const outer = (size: string, names: string[]) =>
    px(size) + (whole ? 0 : names.reduce((sum, name) => sum + px(style.getPropertyValue(name)), 0))
  const more = (one: string, two: string) =>
    [one, two].flatMap((side) => [`padding-${side}`, `border-${side}-width`])
  const w = outer(style.width, more('left', 'right'))
  const h = outer(style.height, more('top', 'bottom'))
  if (w < 1 || h < 1) return
  const made = await boxes(style, { w, h })
  if (!made?.found.length) return
  const held = style.position !== 'static' || !/^(static)?$/.test(el.style.position)
  if (!held && !pseudo && loose(source)) return
  el.prepend(...made.found)
  const styles: Record<string, string> = {
    isolation: 'isolate',
    'background-image': 'none',
    'background-color': 'transparent',
    ...(!made.keeps && { 'border-color': 'transparent', 'border-image': 'none' }),
    ...(!held && { position: 'relative', inset: 'auto' }),
  }
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important')
  if (!held) effects.looks.set(el, { ...effects.looks.get(el), position: 'relative' })
}

/** Figma shows a picture only as a whole or cut to the middle of its box. */
function refit(el: HTMLElement, source: HTMLImageElement) {
  const style = getComputedStyle(source)
  const { naturalWidth: w, naturalHeight: h } = source
  const [width, height] = [source.offsetWidth, source.offsetHeight]
  if (!w || !h || !width || !height) return
  const edges = (names: string[]) => names.reduce((sum, name) => sum + px(style.getPropertyValue(name)), 0)
  const across = width - edges(['padding-left', 'padding-right', 'border-left-width', 'border-right-width'])
  const down = height - edges(['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'])
  const same = Math.abs(across / down / (w / h) - 1) < 0.01
  const { objectFit, objectPosition } = style
  const large = w > across + 1 || h > down + 1
  const natural = objectFit === 'none' || (objectFit === 'scale-down' && !large)
  const odd = natural
    ? Math.abs(w - across) > 1 || Math.abs(h - down) > 1
    : !same && (objectFit === 'fill' || objectPosition !== '50% 50%')
  const oval = rounding(style, { w: width, h: height }).some(({ x, y }) => Math.abs(x - y) > 0.5)
  // Figma draws the picture under the border and the padding as well.
  const framed = width - across > 2 || height - down > 2
  if ((odd || oval || framed) && style.clipPath === 'none')
    el.style.setProperty('clip-path', 'inset(0)', 'important')
}

/** The exporter cuts a box, but not its corners. Cut them as those of a box with its own round corners. */
function roundOff(el: HTMLElement, { clipPath }: CSSStyleDeclaration) {
  const [, radii] = clipPath.match(/^inset\(0(?:px|%)?(?: 0(?:px|%)?)* round (.+)\)$/) ?? []
  if (!radii) return
  const styles = { 'clip-path': 'none', overflow: 'hidden', 'border-radius': radii, 'box-shadow': 'none' }
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important')
}

/** The browser draws these by itself. */
const controls = 'input[type=range],input[type=color],progress,meter'

/** Prepare what the exporter has to draw, since Figma would not. `cut` elements show nothing of this. */
export async function paint(
  copy: HTMLElement,
  sources: Map<Element, Element>,
  cut: (source: Element) => boolean,
  effects: Effects,
) {
  for (const [el, source] of sources) {
    if (!(el instanceof HTMLElement) || !(source instanceof HTMLElement) || cut(source)) continue
    roundOff(el, getComputedStyle(source))
    if (source instanceof HTMLImageElement) refit(el, source)
    else if (el.matches(controls)) el.style.setProperty('clip-path', 'inset(0)', 'important')
    else {
      await repaint(el, source, { copy, effects })
      for (const part of el.querySelectorAll<HTMLElement>(':scope > [data-snapdom-pseudo]'))
        await repaint(part, source, { copy, effects }, part.dataset.snapdomPseudo)
    }
  }
}
