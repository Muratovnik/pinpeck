import { board } from '#src/figma/pen.ts'

export type Shadow = { color: string; x: number; y: number; blur: number; spread: number }

/** The computed colour has no paint in it. */
export const clear = (color: string) => /^rgba.*, 0\)$|\/ 0\)$/.test(color)

/** The shadows that a computed `filter` draws of everything in the element. */
export const dropped = (filter: string) =>
  [...filter.matchAll(/drop-shadow\(((?:[^()]|\([^)]*\))*)\)/g)].flatMap(([, one]) => shadows(one))

/** The shadows of a computed `box-shadow` or `text-shadow` that show, without those inside of a box. */
export const shadows = (value: string): Shadow[] =>
  value.split(/,(?![^(]*\))/).flatMap((one) => {
    const [x, y, blur = 0, spread = 0] = [...one.matchAll(/(-?[\d.e-]+)px/g)].map(([, size]) => +size)
    const color = one.replace(/-?[\d.e-]+px/g, '').trim()
    return y === undefined || one.includes('inset') || clear(color) ? [] : [{ color, x, y, blur, spread }]
  })

/** Give every line of an effect its own text run. Adjacent runs can still reflow. */
export function splitInk(el: Element) {
  const range = document.createRange()
  const texts = [...el.childNodes].filter((node) => node instanceof Text)
  for (const node of texts) {
    if (!node.data.trim()) continue
    range.selectNodeContents(node)
    const rects = [...range.getClientRects()].filter((r) => r.width)
    if (rects.length < 2) continue
    const ends: number[] = []
    let start = 0
    for (const rect of rects.slice(1)) {
      if (rect.top < rects[0].bottom) continue
      let low = start,
        high = node.length
      while (low < high) {
        const at = Math.floor((low + high) / 2)
        range.setStart(node, at)
        range.setEnd(node, at + 1)
        if (range.getBoundingClientRect().top < rect.top - 1) low = at + 1
        else high = at
      }
      if (low > start && low < node.length) ends.push(low)
      start = low
    }
    for (const end of ends.reverse()) node.splitText(end)
  }
}

/** Draw only the ink behind an editable run, using the text that survived masking. */
export function underlay(text: string, width: number, height: number, styles: Record<string, string>) {
  const stroke = parseFloat(styles.webkitTextStrokeWidth) || 0
  const shade = shadows(styles.textShadow ?? '')
  if (!(stroke || shade.length) || !width || !height || clear(styles.color ?? '')) return
  const margin = Math.ceil(
    Math.max(stroke, ...shade.map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + 2 * s.blur)),
  )
  const w = width + margin * 2,
    h = height + margin * 2
  const scale = Math.min(2, 2048 / Math.max(w, h))
  const ctx = board()
  if (!ctx || !scale) return
  ctx.canvas.width = Math.ceil(w * scale)
  ctx.canvas.height = Math.ceil(h * scale)
  ctx.scale(scale, scale)
  ctx.font = [
    styles.fontStyle ?? 'normal',
    styles.fontWeight ?? '400',
    styles.fontSize ?? '16px',
    styles.fontFamily ?? 'serif',
  ].join(' ')
  if (styles.letterSpacing?.endsWith('px')) ctx.letterSpacing = styles.letterSpacing
  const visible = styles.whiteSpace?.startsWith('pre') ? text : text.replace(/[\n\t ]+/g, ' ').trim()
  const run =
    styles.textTransform === 'uppercase'
      ? visible.toUpperCase()
      : styles.textTransform === 'lowercase'
        ? visible.toLowerCase()
        : visible
  const measured = ctx.measureText(run)
  const baseline = margin + (height + measured.fontBoundingBoxAscent - measured.fontBoundingBoxDescent) / 2
  ctx.translate(margin, baseline)
  if (measured.width > 0) ctx.scale(width / measured.width, 1)
  for (const { color, x, y, blur } of shade.reverse()) {
    ctx.fillStyle = color
    ctx.filter = blur ? 'blur(' + (blur * scale) / 2 + 'px)' : 'none'
    ctx.fillText(run, x, y)
  }
  if (stroke) {
    ctx.filter = 'none'
    ctx.lineWidth = stroke
    ctx.strokeStyle = styles.webkitTextStrokeColor
    ctx.strokeText(run, 0, 0)
  }
  return { url: ctx.canvas.toDataURL(), margin, w, h }
}
