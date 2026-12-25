import { html, nothing, render } from 'lit'
import { Move, Type } from 'lucide'
import { directionOf, oneLine, slotAt, type Edits } from '#src/edits/index.ts'
import { privateElement } from '#src/inspect/index.ts'
import { t } from '#src/locale/index.ts'
import { MAX_TEXT } from '#src/model/edits.ts'
import { inside, type Box, type Point } from '#src/model/geometry.ts'
import { controls, surface } from '#src/ui/controls.ts'
import { icon } from '#src/ui/icons.ts'
import { primary } from '#src/ui/palette.ts'
import { selectionArrow, withShortcut } from '#src/ui/shortcuts.ts'

type Target = { ref: number; el: Element }
/** One of the texts of an element. */
type Spot = { el: Element; part: number }
type Kind = 'size' | 'padding' | 'margin'
type Values = Record<string, string>
type Actions = {
  /** An edit starts, so a picture taken before it is of no use. */
  begin(): void
  /** Takes in what an edit has changed. `false` says that nothing is left of the element to show. */
  follow(touched: Element[]): boolean
  end(): void
  /** The page does not show an edit, so it was taken back. */
  refuse(): void
  /** Ends what the pointer has begun on the canvas. */
  release(): void
  open(spot: Spot): void
}

const kinds = {
  size: 'editor.sizeHandles',
  padding: 'editor.paddingHandles',
  margin: 'editor.marginHandles',
} as const satisfies Record<Kind, string>
const sides = ['top', 'right', 'bottom', 'left'] as const
const GAP = 10

const css = `
:host{pointer-events:none}
:host([hidden]){display:none!important}
${controls}
.bar,.typing{all:initial;${surface}box-sizing:border-box}
.bar{position:absolute;left:0;top:0;display:flex;flex-wrap:wrap;width:max-content;align-items:center;gap:2px;padding:4px;pointer-events:auto;
  border:1px solid var(--border);border-radius:10px;box-shadow:0 6px 20px #0005;white-space:nowrap}
.bar button{height:26px;padding-inline:8px;font-size:12px}
.bar button.icon-button{width:26px;padding:0}
.bar .move{cursor:grab;touch-action:none}
.bar output{min-width:74px;padding-inline:6px;text-align:center;font-size:12px;color:var(--muted)}
.handle,.zone,.ghost,.line{position:absolute;left:0;top:0}
.handle{display:grid;place-items:center;pointer-events:auto;touch-action:none;background:white;color:#1b1b1b;
  border:1.5px solid ${primary};border-radius:5px;box-shadow:0 1px 4px #0005;font:600 10px/1 system-ui;user-select:none}
.handle::before{content:'';position:absolute;inset:-6px}
.handle:hover,.handle:focus-visible{background:#dbe8f4}
.handle:focus-visible{outline:2px solid ${primary};outline-offset:2px}
/* The pointer may still be held by a button in it. */
.faded{opacity:0}
.faded *{pointer-events:none!important}
.outline{position:absolute;left:0;top:0;border:1.5px solid ${primary}}
.zone{border-style:solid}
.padding.zone{border-color:#4caf6a59}
.margin.zone{border-color:#e08a3c59}
.ghost{border:1.5px dashed ${primary};background:${primary}33;border-radius:4px}
.line{background:${primary};border-radius:2px;box-shadow:0 0 0 1px white}
.typing{position:absolute;left:0;top:0;pointer-events:auto;padding:3px 6px;border-radius:5px;overflow:hidden;
  field-sizing:content;resize:none;user-select:text;white-space:pre-wrap;overflow-wrap:anywhere;
  outline:2px solid var(--accent);box-shadow:0 6px 20px #0006;cursor:text}
.spoken{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
`

function boxOf(el?: Element | null): Box {
  const { x = 0, y = 0, width: w = 0, height: h = 0 } = el?.getBoundingClientRect() ?? {}
  return { x, y, w, h }
}
const placed = ({ x, y, w, h }: Box) => `translate:${x}px ${y}px;width:${w}px;height:${h}px`
const pixels = (value: string) => parseFloat(value) || 0

/** Handles over the element that is being edited, and a field over its text. */
export function pageEditor(
  { host, canvas, shape, editor }: Record<'host' | 'canvas' | 'shape' | 'editor', HTMLElement>,
  edits: Edits,
  act: Actions,
  signal: AbortSignal,
) {
  // The layer stays when the address of the page changes.
  const root = shape.shadowRoot ?? shape.attachShadow({ mode: 'open' })
  let target: Target | undefined
  let kind: Kind = 'size'
  /** The pointer holds something. `stop` lets go of it, with or without the result. */
  let gesture: { id: number; stop: (keep: boolean) => void } | undefined
  let press: { id: number; at: Point } | undefined
  let carried: { box: Box; line?: Box } | undefined
  let typing: (Spot & { ref: number; value: string; box: Box; touched: boolean }) | undefined
  // Several presses of an arrow key are one step.
  let nudged: { name: string; timer: number } | undefined
  let spoken = ''
  let frame = 0
  let last = ''

  /** Follows one pointer until it is released or Escape is pressed. */
  function track(
    { pointerId: id }: PointerEvent,
    holder: HTMLElement,
    move: (e: PointerEvent) => void,
    done: (keep: boolean) => void,
  ) {
    const events = new AbortController()
    const options = { signal: events.signal }
    const stop = (keep: boolean) => {
      if (!gesture) return
      gesture = undefined
      events.abort()
      if (holder.hasPointerCapture(id)) holder.releasePointerCapture(id)
      done(keep)
    }
    gesture = { id, stop }
    holder.setPointerCapture(id)
    holder.addEventListener('pointermove', (e) => e.pointerId === id && move(e), options)
    holder.addEventListener('pointerup', (e) => e.pointerId === id && stop(true), options)
    holder.addEventListener('pointercancel', (e) => e.pointerId === id && stop(false), options)
    holder.addEventListener('lostpointercapture', (e) => e.pointerId === id && stop(true), options)
  }
  /** Lets the page and the frame around the element follow an edit, or takes the edit back. */
  function followed(touched?: Element[]) {
    if (touched && act.follow(touched)) return true
    if (touched) act.follow(edits.cancel() ?? [])
    return false
  }

  function measure(el: Element) {
    const style = getComputedStyle(el)
    const box = boxOf(el)
    const wide = el instanceof HTMLElement && el.offsetWidth ? box.w / el.offsetWidth : 1
    const high = el instanceof HTMLElement && el.offsetHeight ? box.h / el.offsetHeight : 1
    const values = (name: Kind) => sides.map((side) => pixels(style.getPropertyValue(`${name}-${side}`)))
    return {
      box,
      scale: { x: wide || 1, y: high || 1 },
      // A line of text has no width of its own.
      sizable: !Number.isNaN(parseFloat(style.width)),
      width: pixels(style.width),
      height: pixels(style.height),
      padding: values('padding'),
      margin: values('margin'),
      border: sides.map((side) => pixels(style.getPropertyValue(`border-${side}-width`))),
    }
  }
  type Measured = ReturnType<typeof measure>
  const px = (value: number, least = -Infinity) => Math.max(least, Math.round(value)) + 'px'
  /** What the handle on these axes sets after the pointer has gone this far. */
  const resized =
    (axes: string) =>
    ({ width, height }: Measured, dx: number, dy: number): Values => ({
      ...(axes.includes('x') && { width: px(width + dx, 4) }),
      ...(axes.includes('y') && { height: px(height + dy, 4) }),
    })
  type Change = ReturnType<typeof resized>
  const spaced =
    (name: 'padding' | 'margin', i: number, grown: (dx: number, dy: number) => number): Change =>
    (measured, dx, dy) => ({
      [`${name}-${sides[i]}`]: px(measured[name][i] + grown(dx, dy), name === 'padding' ? 0 : -Infinity),
    })
  /** Padding grows into the element under the pointer, and margin away from it. */
  const pulled = (name: 'padding' | 'margin', i: number) =>
    spaced(name, i, (dx, dy) => [dy, -dx, -dy, dx][i] * (name === 'padding' ? 1 : -1))
  // On every side the same keys mean more, as on any slider.
  const keyed = (name: 'padding' | 'margin', i: number) => spaced(name, i, (dx, dy) => dx || -dy)

  /** Takes back a size that the layout of the page does not let through. */
  function check(ref: number, el: Element, before: Measured, earlier: Values, values: Values) {
    const { box } = measure(el)
    const ignored = (['width', 'height'] as const).filter((name) => {
      const side = name === 'width' ? 'w' : 'h'
      return (
        values[name] &&
        Math.abs(pixels(values[name]) - before[name]) >= 2 &&
        Math.abs(box[side] - before.box[side]) < 0.5
      )
    })
    if (!ignored.length) return true
    const back = Object.fromEntries(ignored.map((name) => [name, earlier[name] ?? '']))
    followed(edits.style(ref, back, true))
    return false
  }
  function pull(e: PointerEvent, change: Change) {
    if (!target || gesture || e.button !== 0 || !e.isPrimary) return
    flush()
    const { ref, el } = target
    const before = measure(el)
    const earlier = edits.styles(ref)
    let values: Values | undefined
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).focus({ preventScroll: true })
    act.begin()
    track(
      e,
      e.currentTarget as HTMLElement,
      ({ clientX, clientY }) => {
        const next = change(
          before,
          (clientX - e.clientX) / before.scale.x,
          (clientY - e.clientY) / before.scale.y,
        )
        if (!followed(edits.style(ref, next, !!values))) return gesture?.stop(true)
        values = next
        draw()
      },
      (keep) => {
        if (values && !keep) followed(edits.cancel())
        const shown = !values || !keep || check(ref, el, before, earlier, values)
        if (values && keep) edits.settle()
        act.end()
        if (!shown) act.refuse()
      },
    )
  }
  function nudge(e: KeyboardEvent, name: string, change: Change) {
    const by = selectionArrow(e)
    if (!by || !target || gesture) return
    e.preventDefault()
    e.stopPropagation()
    const { ref, el } = target
    const again = nudged?.name === name + ref
    if (!again) {
      flush()
      act.begin()
    }
    clearTimeout(nudged?.timer)
    const before = measure(el)
    const earlier = edits.styles(ref)
    const values = change(before, by.dx, by.dy)
    const shown = followed(edits.style(ref, values, again)) && check(ref, el, before, earlier, values)
    nudged = { name: name + ref, timer: window.setTimeout(flush, 600) }
    if (shown) return draw()
    flush()
    act.refuse()
  }
  /** Ends a series of key presses. */
  function flush() {
    if (!nudged) return
    clearTimeout(nudged.timer)
    nudged = undefined
    edits.settle()
    act.end()
  }

  /** Shows the element before another item of its container, or last. */
  function shift(ref: number, before: Element | null) {
    act.begin()
    const touched = edits.move(ref, before)
    const moved = !!touched && followed(touched)
    act.end()
    if (!moved) act.refuse()
    return moved
  }
  function carry(e: PointerEvent, [x, y]: Point, holder: HTMLElement) {
    if (!target || gesture) return
    flush()
    const { ref, el } = target
    const from = boxOf(el)
    let before: Element | null | undefined
    track(
      e,
      holder,
      ({ clientX, clientY }) => {
        const items: Element[] = edits.items(el) ?? []
        if (!items.length) return gesture?.stop(false)
        const { index, line } = slotAt(items.map(boxOf), [clientX, clientY])
        const at = items.indexOf(el)
        const stays = index === at || index === at + 1
        before = stays ? undefined : (items[index] ?? null)
        const box = { ...from, x: from.x + clientX - x, y: from.y + clientY - y }
        carried = { box, line: stays ? undefined : line }
        draw()
      },
      (keep) => {
        carried = undefined
        if (keep && before !== undefined) shift(ref, before)
        draw()
      },
    )
  }
  function step(e: KeyboardEvent) {
    const by = selectionArrow(e)
    if (!by || !target || gesture) return
    e.preventDefault()
    e.stopPropagation()
    flush()
    const { ref, el } = target
    const items: Element[] = edits.items(el) ?? []
    const { across, reversed } = directionOf(items.map(boxOf))
    // The keys follow the axis on which the items stand. In a grid they stand on both.
    const forward = across ? by.dx || by.dy : by.dy
    if (!forward) return
    const at = items.indexOf(el)
    const to = at + (forward > 0 !== reversed ? 1 : -1)
    if (to < 0 || to >= items.length) return
    if (!shift(ref, items[to > at ? to + 1 : to] ?? null)) return
    spoken = t('editor.movedTo', { place: to + 1, total: items.length })
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    draw()
  }

  /** The text of an element that a person would edit here: its own, or the only one inside of it. */
  function textIn(el: Element, at?: Point): Spot | undefined {
    if (el.closest(privateElement)) return
    const own = edits.texts(el)
    if (own.length) {
      const away = (node: Text) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return Math.min(
          ...Array.from(range.getClientRects(), ({ left, right, top, bottom }) =>
            at
              ? Math.hypot(Math.max(left - at[0], 0, at[0] - right), Math.max(top - at[1], 0, at[1] - bottom))
              : 0,
          ),
        )
      }
      const distances = own.map(away)
      const part = Math.max(0, distances.indexOf(Math.min(...distances)))
      return own[part].data.length > MAX_TEXT ? undefined : { el, part }
    }
    const inner = Array.from(el.querySelectorAll('*')).filter(
      (one) => !one.matches('script,style,template,noscript') && edits.texts(one).length,
    )
    return inner.length === 1 && edits.texts(inner[0]).length === 1 ? textIn(inner[0]) : undefined
  }
  function type({ el, part }: Spot) {
    if (!target || target.el !== el || gesture) return
    finish()
    const node = edits.texts(el)[part]
    if (!node) return
    const range = document.createRange()
    range.selectNodeContents(node)
    const { x, y, width: w, height: h } = range.getBoundingClientRect()
    const from = boxOf(el)
    const raw = getComputedStyle(el).whiteSpace.startsWith('pre') ? node.data.trim() : oneLine(node.data)
    // The field stays with the element when the page scrolls.
    const box = { x: x - from.x, y: y - from.y, w, h }
    typing = { ref: target.ref, el, part, value: raw, box, touched: false }
    act.begin()
    draw()
    const field = root.querySelector('textarea')!
    field.value = raw
    field.focus({ preventScroll: true })
    field.select()
  }
  function typed(e: Event) {
    if (!typing) return
    const { ref, part, touched } = typing
    typing.value = (e.currentTarget as HTMLTextAreaElement).value
    if (followed(edits.text(ref, part, typing.value, touched))) typing.touched = true
    draw()
  }
  function finish(keep = true) {
    flush()
    if (!typing) return
    const { touched } = typing
    const focused = root.activeElement?.localName === 'textarea'
    typing = undefined
    if (touched && !keep) act.follow(edits.cancel() ?? [])
    if (touched && keep) edits.settle()
    if (focused) canvas.focus({ preventScroll: true })
    act.end()
  }
  function typeKey(e: KeyboardEvent) {
    if (e.isComposing) return e.stopPropagation()
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault()
      finish(e.key === 'Enter')
      // With Ctrl the note is saved as well.
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) return
    }
    e.stopPropagation()
  }

  function handle(
    name: string,
    box: Box,
    value: number,
    cursor: string,
    change: Change,
    text = '',
    keys = change,
  ) {
    return html`<div
      class="handle"
      role="slider"
      tabindex="0"
      data-handle=${name}
      aria-label=${name}
      aria-valuemin="-9999"
      aria-valuemax="9999"
      aria-valuenow=${value}
      aria-valuetext=${value + 'px'}
      title=${withShortcut(name, t('editor.nudge'))}
      style=${placed(box) + ';cursor:' + cursor}
      @pointerdown=${(e: PointerEvent) => pull(e, change)}
      @keydown=${(e: KeyboardEvent) => nudge(e, name, keys)}
    >
      ${text}
    </div>`
  }
  function handles({ box: { x, y, w, h }, ...measured }: Measured) {
    if (kind === 'size') {
      if (!measured.sizable) return nothing
      const [width, height] = [Math.round(measured.width), Math.round(measured.height)]
      return html`${handle('width', { x: x + w - 5, y: y + h / 2 - 11, w: 10, h: 22 }, width, 'ew-resize', resized('x'))}
        ${handle('height', { x: x + w / 2 - 11, y: y + h - 5, w: 22, h: 10 }, height, 'ns-resize', resized('y'))}
        <div
          class="handle"
          data-handle="both"
          aria-hidden="true"
          style=${placed({ x: x + w - 6, y: y + h - 6, w: 12, h: 12 }) + ';cursor:nwse-resize'}
          @pointerdown=${(e: PointerEvent) => pull(e, resized('xy'))}
        ></div>`
    }
    const name = kind
    const values = measured[name].map((value) => Math.round(value))
    const [top, right, bottom, left] = measured[name].map((value) => Math.max(0, value))
    const edge = name === 'padding' ? measured.border : [-top, -right, -bottom, -left]
    const zone = {
      x: x + edge[3],
      y: y + edge[0],
      w: Math.max(0, w - edge[1] - edge[3]),
      h: Math.max(0, h - edge[0] - edge[2]),
    }
    const size = { w: 26, h: 16 }
    const middle = { x: x + w / 2 - 13, y: y + h / 2 - 8 }
    const spots = [
      { ...size, x: middle.x, y: y - 8 },
      { ...size, x: x + w - 13, y: middle.y },
      { ...size, x: middle.x, y: y + h - 8 },
      { ...size, x: x - 13, y: middle.y },
    ]
    return html`<div
        class=${name + ' zone'}
        style=${placed(zone) + `;border-width:${top}px ${right}px ${bottom}px ${left}px`}
      ></div>
      ${sides.map((side, i) =>
        handle(
          `${name}-${side}`,
          spots[i],
          values[i],
          i % 2 ? 'ew-resize' : 'ns-resize',
          pulled(name, i),
          String(values[i]),
          keyed(name, i),
        ),
      )}`
  }
  function bar({ box, sizable, ...measured }: Measured, el: Element) {
    const movable = !!edits.items(el)
    const spot = textIn(el)
    const value =
      kind === 'size'
        ? Math.round(box.w) + ' × ' + Math.round(box.h)
        : measured[kind].map((side) => Math.round(side)).join(' ')
    return html`<div class="bar" role="toolbar" aria-label=${t('editor.modify')}>
      <button
        class="icon-button move"
        data-shape="move"
        ?disabled=${!movable}
        aria-label=${t('editor.move')}
        title=${t(movable ? 'editor.moveHint' : 'editor.notMovable')}
        @pointerdown=${(e: PointerEvent) => {
          if (e.button || !e.isPrimary) return
          carry(e, [e.clientX, e.clientY], e.currentTarget as HTMLElement)
        }}
        @keydown=${step}
      >
        ${icon(Move, 15)}
      </button>
      <button
        class="icon-button"
        data-shape="text"
        ?disabled=${!spot}
        aria-label=${t('editor.editText')}
        title=${t(spot ? 'editor.editTextHint' : 'editor.chooseText')}
        @click=${() => spot && act.open(spot)}
      >
        ${icon(Type, 15)}
      </button>
      <span class="divider"></span>
      ${Object.entries(kinds).map(
        ([name, label]) =>
          html`<button
            data-shape=${name}
            aria-pressed=${String(name === kind)}
            ?disabled=${name === 'size' && !sizable}
            @click=${() => {
              flush()
              kind = name as Kind
              draw()
            }}
          >
            ${t(label)}
          </button>`,
      )}
      <output>${value}</output>
    </div>`
  }
  function field({ el, box }: NonNullable<typeof typing>) {
    const { x, y } = boxOf(el)
    const { fontFamily, fontSize, fontWeight, fontStyle, lineHeight, letterSpacing, textAlign, direction } =
      getComputedStyle(el)
    const width = Math.min(innerWidth - 16, Math.max(box.w + 14, 120))
    const start = x + box.x - 6
    const spare = width - box.w - 12
    const shift = textAlign === 'center' ? spare / 2 : /^(?:right|end)$/.test(textAlign) ? spare : 0
    const left = Math.max(8, Math.min(innerWidth - width - 8, start - shift))
    const top = Math.max(8, Math.min(innerHeight - box.h - 14, y + box.y - 3))
    const lines = box.h > pixels(fontSize) * 2.2
    const style = Object.entries({
      translate: `${left}px ${top}px`,
      'min-width': width + 'px',
      'max-width': (lines ? width : innerWidth - left - 8) + 'px',
      'max-height': innerHeight - top - 8 + 'px',
      'font-family': fontFamily,
      'font-size': fontSize,
      'font-weight': fontWeight,
      'font-style': fontStyle,
      'line-height': lineHeight,
      'letter-spacing': letterSpacing,
      'text-align': textAlign,
      direction,
    })
    return html`<textarea
      class="typing"
      rows="1"
      maxlength=${MAX_TEXT}
      aria-label=${t('editor.editText')}
      style=${style.map(([key, value]) => `${key}:${value}`).join(';')}
      @input=${typed}
      @keydown=${typeKey}
      @blur=${() => finish()}
    ></textarea>`
  }
  function draw() {
    if (signal.aborted) return
    shape.hidden = !target
    if (!target) return render(nothing, root)
    const measured = measure(target.el)
    render(
      html`<style>
          ${css}
        </style>
        ${
          carried
            ? html`<div class="ghost" style=${placed(carried.box)}></div>
                ${carried.line ? html`<div class="line" style=${placed(carried.line)}></div>` : nothing}`
            : typing
              ? nothing
              : html`<div class="outline" style=${placed(measured.box)}></div>
                  ${handles(measured)}`
        }
        <div class=${carried || typing ? 'faded' : ''}>${bar(measured, target.el)}</div>
        ${typing ? field(typing) : nothing}
        <span class="spoken" role="status">${spoken}</span>`,
      root,
    )
    if (carried || typing) return
    const tools = root.querySelector<HTMLElement>('.bar')!
    const { box, margin } = measured
    const [over, under] = [margin[0], margin[2]].map((side) =>
      kind === 'margin' ? GAP + Math.max(0, side) : GAP,
    )
    const panel = boxOf(editor.shadowRoot?.querySelector('article'))
    /** Beside the element between these edges of the window. A bar that does not fit takes more lines. */
    const settle = (from: number, to: number) => {
      tools.style.maxWidth = to - from + 'px'
      const [w, h] = [tools.offsetWidth, tools.offsetHeight]
      const above = box.y - h - over
      const below = box.y + box.h + under
      const y = above >= 4 ? above : below + h <= innerHeight - 4 ? below : Math.max(4, box.y + GAP + 8)
      const x = Math.max(from, Math.min(to - w, box.x))
      tools.style.translate = `${x}px ${y}px`
      return x < panel.x + panel.w && panel.x < x + w && y < panel.y + panel.h && panel.y < y + h
    }
    if (!settle(4, innerWidth - 4)) return
    const [before, after] = [panel.x - 4, panel.x + panel.w + 4]
    if (before > innerWidth - after) settle(4, before)
    else settle(after, innerWidth - 4)
  }
  /** Follows the element while it moves. A page can animate it long after the change. */
  function place() {
    if (!target || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!target || signal.aborted) return
      const now = JSON.stringify(boxOf(target.el))
      draw()
      if (now === last) return
      last = now
      place()
    })
  }

  const early = { signal, capture: true }
  // The picker listens to the same canvas. A drag of the element that is being edited is not for it.
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      press = undefined
      if (!target || e.button || !e.isPrimary || e.ctrlKey || e.metaKey) return
      const at: Point = [e.clientX, e.clientY]
      if (inside(boxOf(target.el), ...at) && edits.items(target.el)) press = { id: e.pointerId, at }
    },
    early,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (gesture) return e.stopImmediatePropagation()
      if (!press || press.id !== e.pointerId) return
      const { at } = press
      if (Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 5) return
      press = undefined
      e.stopImmediatePropagation()
      act.release()
      carry(e, at, shape)
    },
    early,
  )
  canvas.addEventListener('pointerup', () => (press = undefined), early)
  for (const event of ['transitionend', 'animationend'])
    document.addEventListener(event, place, { signal, capture: true, passive: true })
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(nudged?.timer)
      cancelAnimationFrame(frame)
      render(null, root)
    },
    { once: true },
  )

  return {
    /** An edit is going on, and the page is not to be checked before it ends. */
    get busy() {
      return !!gesture || !!typing || !!nudged
    },
    update(next?: Target) {
      if (gesture && next?.el !== target?.el) gesture.stop(false)
      // It ends with an update of its own.
      if (typing && next?.el !== typing.el) return finish()
      if (next?.el !== target?.el) spoken = ''
      target = next
      draw()
    },
    place,
    finish,
    /** Ends an edit whose element the page has taken away. */
    release() {
      if (!target || target.el.isConnected) return
      gesture?.stop(false)
      finish()
    },
    type,
    focus: () => root.querySelector<HTMLElement>('.bar button:enabled')?.focus({ preventScroll: true }),
    /** Gives up what is going on. */
    escape() {
      if (!gesture) return false
      gesture.stop(false)
      return true
    },
    textAt([x, y]: Point) {
      const el = document.elementsFromPoint(x, y).find((one) => one !== host && !host.contains(one))
      return el && textIn(el, [x, y])
    },
  }
}
