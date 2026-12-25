const rules = ['transform', 'translate', 'rotate', 'scale'] as const

/** What the element's own rules do with its box, counted from the corner of the box, or nothing in 3D. */
function turn(el: HTMLElement | SVGSVGElement, style: CSSStyleDeclaration) {
  const { transform, rotate, scale, transformOrigin } = style
  const own = new DOMMatrix(transform === 'none' ? '' : transform)
  const [across, down = across, deep] = scale === 'none' ? [1] : scale.split(' ').map(Number)
  const angle = rotate === 'none' ? 0 : +rotate.replace('deg', '')
  // Nothing shows of a box without a size, and nobody should get to see it.
  if (!own.is2D || deep !== undefined || Number.isNaN(angle) || !across || !down) return
  if (Math.abs(own.a * own.d - own.b * own.c) < 1e-6) return
  const [x, y] = transformOrigin.split(' ').map(parseFloat)
  const set = (name: (typeof rules)[number], value: string) => el.style.setProperty(name, value, 'important')
  el.style.setProperty('transition', 'none', 'important')
  for (const name of ['rotate', 'scale'] as const) set(name, 'none')
  // Absolute parts are still counted from the box.
  set('transform', 'translate(0)')
  const moved = el.getBoundingClientRect()
  set('translate', 'none')
  const at = el.getBoundingClientRect()
  const zoom = el.currentCSSZoom ?? 1
  return new DOMMatrix()
    .translate((moved.x - at.x) / zoom + x, (moved.y - at.y) / zoom + y)
    .rotate(angle)
    .scale(across, down)
    .multiply(own)
    .translate(-x, -y)
}

/**
 * The exporter asks a turned part for its place before the turn, which a drawing cannot tell. Read
 * the places while nothing is turned, and give them to the drawings later.
 */
export function drawingPlaces(root: Element, turns: Map<Element, DOMMatrix>) {
  const places = new Map<Element, object>()
  for (const svg of root.querySelectorAll('svg')) {
    let turned = turns.has(svg)
    let holder: HTMLElement | undefined
    for (let node = svg.parentElement; node && node !== root.parentElement; node = node.parentElement) {
      turned ||= turns.has(node)
      if (!holder && node instanceof HTMLElement && getComputedStyle(node).display !== 'inline') holder = node
    }
    if (svg.ownerSVGElement || !turned || !holder) continue
    const [at, from] = [svg, holder].map((el) => el.getBoundingClientRect())
    places.set(svg, {
      offsetParent: holder,
      offsetLeft: at.left - from.left - holder.clientLeft,
      offsetTop: at.top - from.top - holder.clientTop,
      offsetWidth: at.width,
      offsetHeight: at.height,
    })
  }
  return (inside = root) => {
    for (const [svg, place] of places) if (inside.contains(svg)) Object.assign(svg, place)
  }
}

/** The exporter makes one drawing of such an element and all that is in it, unless there is text. */
export function drawn(root: Element): Element[] {
  const { backgroundImage, filter, clipPath, maskImage, borderImageSource } = getComputedStyle(root)
  const odd =
    backgroundImage.includes('conic-gradient') ||
    [filter, clipPath, maskImage, borderImageSource].some((value) => value !== 'none')
  if (odd && !root.textContent!.trim()) return [root]
  return root.localName === 'svg' ? [] : [...root.children].flatMap(drawn)
}

/**
 * Figma lays out what is in a turned layer as if it was not turned, and takes its corners apart from
 * that. Lay the copy out in the same way. Tells what turned each element, and how to turn all back.
 */
export function straighten(root: Element) {
  const turns = new Map<Element, DOMMatrix>()
  const written: [HTMLElement | SVGSVGElement, string][] = []
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!(el instanceof HTMLElement || (el instanceof SVGSVGElement && !el.ownerSVGElement))) continue
    const style = getComputedStyle(el)
    const boxless = style.display === 'inline' && !el.matches('img,svg,canvas,video')
    if (boxless || style.display === 'contents' || rules.every((name) => style[name] === 'none')) continue
    const css = el.style.cssText
    const matrix = turn(el, style)
    if (!matrix) continue
    written.push([el, css])
    if (!matrix.isIdentity) turns.set(el, matrix)
  }
  return {
    turns,
    /** Turn everything in this element back already. */
    leave(outer: Element) {
      for (const one of written.filter(([el]) => el !== outer && outer.contains(el))) {
        const [el, css] = one
        el.style.cssText = css
        turns.delete(el)
        written.splice(written.indexOf(one), 1)
      }
    },
    restore() {
      for (const [el, css] of written.reverse()) el.style.cssText = css
    },
  }
}
