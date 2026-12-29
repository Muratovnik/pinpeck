import K from 'konva'
import { html, render, nothing } from 'lit'
import {
  Mic,
  MousePointer2,
  Hand,
  Pen,
  MoveUpRight,
  Square,
  Circle,
  Type,
  ListOrdered,
  Highlighter,
  Copy,
  EyeOff,
  Crop,
  Undo2,
  Redo2,
  Trash2,
  ZoomIn,
  ZoomOut,
  Maximize,
  Check,
  Layers as LayersIcon,
  Frame,
  AtSign,
  Ruler,
  PencilLine,
  Scan,
  Monitor,
  ShieldCheck,
  type IconNode,
} from 'lucide'
import { commentIcon, icon, wordmark } from '#src/ui/icons.ts'
import { focusOption } from '#src/ui/controls.ts'
import { selection, primary } from '#src/ui/palette.ts'
import { language, t } from '#src/locale/index.ts'
import { shortcuts, withShortcut } from '#src/ui/shortcuts.ts'
import { clip, type Box } from '#src/model/geometry.ts'
import { views } from '#src/model/shots.ts'
import { recordingsOf } from '#src/model/audio.ts'
import { spokenIn } from '#src/model/words.ts'
import type { spokenWords } from '#src/voice/words.ts'
import type { Markup, Shots, StudioTarget, View } from '#src/model/note.ts'
import {
  exportPicture,
  loadPictures,
  type Captured,
  type SavedSource,
  type Output,
} from '#src/studio/pictures.ts'
import {
  initial,
  commentMark,
  savedPins,
  commentNumber,
  inView,
  within,
  captureBounds,
  path,
  summary,
  type Kind,
  type Layers,
  type Mark,
  type State,
} from '#src/studio/model.ts'
import { overlay, scene, type Guides } from '#src/studio/scene.ts'
import { commentDialog } from '#src/studio/comment.ts'
import { css } from '#src/studio/style.ts'

type Tool = Kind | 'select' | 'pan' | 'crop'
type Mode = 'edit' | 'result' | 'original'
type Point = { x: number; y: number }
const tools = {
  select: ['studio.select', MousePointer2],
  pan: ['studio.pan', Hand],
  comment: ['studio.comment', commentIcon],
  pen: ['studio.pen', Pen],
  arrow: ['studio.arrow', MoveUpRight],
  box: ['studio.box', Square],
  ellipse: ['studio.ellipse', Circle],
  text: ['studio.text', Type],
  step: ['studio.step', ListOrdered],
  highlight: ['studio.highlight', Highlighter],
  copy: ['studio.copy', Copy],
  mask: ['studio.mask', EyeOff],
  crop: ['studio.crop', Crop],
} as const satisfies Record<Tool, [string, typeof Pen]>
const layers = {
  marks: ['studio.marks', PencilLine],
  sizes: ['studio.sizes', Ruler],
  frames: ['studio.frames', Frame],
  labels: ['studio.labels', AtSign],
} as const satisfies Record<keyof Layers | keyof Guides, [string, IconNode]>
const names = {
  close: 'studio.detail',
  screen: 'studio.viewport',
  edit: 'studio.markup',
  result: 'studio.result',
  original: 'studio.original',
} as const
const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T)[]
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

function slider(
  label: string,
  value: number,
  min: number,
  max: number,
  unit: string,
  commit: (value: number) => void,
) {
  const fill = (n: number) => (100 * (n - min)) / (max - min) + '%'
  return html`<div class="slider">
    <span class="row gap">${label}<output .value=${value + unit}></output></span>
    <input
      type="range"
      min=${min}
      max=${max}
      aria-label=${label}
      .value=${String(value)}
      style=${'--fill:' + fill(value)}
      @input=${(e: Event) => {
        const input = e.currentTarget as HTMLInputElement
        input.style.setProperty('--fill', fill(input.valueAsNumber))
        input.parentElement!.querySelector('output')!.value = input.value + unit
      }}
      @change=${(e: Event) => commit((e.currentTarget as HTMLInputElement).valueAsNumber)}
    />
  </div>`
}

export async function savedStudio(
  host: ShadowRoot,
  note: Captured,
  changed: () => void,
  words: ReturnType<typeof spokenWords>,
) {
  const saved = await loadPictures(note)
  const { bitmap } = saved.frames.values().next().value!
  return createStudio(host, bitmap, note.viewport, changed, words, saved)
}

export function createStudio(
  host: ShadowRoot,
  bitmap: ImageBitmap,
  viewport: Box,
  changed: () => void,
  words: ReturnType<typeof spokenWords>,
  saved?: SavedSource,
) {
  const modal = document.createElement('pinpeck-studio')
  modal.tabIndex = -1
  modal.hidden = true
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  const root = modal.attachShadow({ mode: 'open' })
  root.addEventListener('pointermove', focusOption)
  root.innerHTML =
    '<style>' +
    css +
    '</style><header></header><nav></nav><main><div></div><img hidden></main><aside></aside><footer></footer>'
  host.append(modal)
  const comments = commentDialog(root, words)
  let pendingComment: Mark | undefined
  root.querySelector('dialog')!.addEventListener('close', () => {
    pendingComment = undefined
    if (!modal.hidden && mode === 'edit') refresh()
  })
  const main = root.querySelector('main')!,
    img = root.querySelector('img')!
  const stage = new K.Stage({ container: main.querySelector('div')!, width: 1, height: 1 })
  const layer = new K.Layer()
  stage.add(layer)
  // The host isolates mouseup from the page, including Konva's window listener.
  // Finish the drag inside the same shadow tree before saving the changed mark.
  let dragging: K.Node | undefined
  stage.on('dragstart', ({ target }) => {
    dragging = target
  })
  stage.on('dragend', () => {
    dragging = undefined
  })
  modal.addEventListener('mouseup', (e) => {
    const node = dragging
    dragging = undefined
    node?.stopDrag(e)
  })
  const history: State[] = [],
    future: State[] = []
  const start = initial()
  if (saved) start.marks = (saved.note.markup?.pins ?? []).map(commentMark)
  // Old captures have no crop origin. Never project their local coordinates onto another image.
  const independentViews = saved && (!saved.note.markup || saved.note.markup.independentViews)
  const fixedDetails = independentViews ? (saved.note.markup?.baseDetails ?? saved.note.details) : ''
  let state = start,
    targets: StudioTarget[] = saved && !independentViews ? saved.note.subjects : [],
    shot: Shots = saved ? (saved.frames.size === 2 ? 'pair' : saved.note.pictures[0].view) : 'off',
    base = saved?.frames.get('close')?.area ?? viewport
  let view: View = 'close',
    tool: Tool = 'select',
    mode: Mode = 'edit',
    selected = -1
  let style = { color: '#fb475f', width: 4, alpha: 1 },
    both = false,
    text = '',
    copyRef = 0
  const guides: Guides = { frames: true, labels: true }
  let zoom = 1,
    origin = { x: 0, y: 0 }
  let stroke: number[] | undefined, pan: Point | undefined
  const cache = new Map<View, Output>()
  const crop = () => state.custom ?? base
  const bounds = (v: View) => saved?.frames.get(v)?.area ?? (v === 'close' ? crop() : viewport)
  const area = () => (tool === 'crop' && mode === 'edit' ? viewport : bounds(view))
  const current = (): Mark | undefined => state.marks[selected]
  const point = () => layer.getRelativePointerPosition()!
  const picture = (v: View) => {
    let picture = cache.get(v)
    if (picture) return picture
    if (saved && state === start) {
      return {
        image: saved.note.pictures.find((p) => p.view === v)!,
        area: bounds(v),
        background: saved.note.markup?.frames.find((f) => f.view === v)?.background,
      }
    }
    picture = exportPicture(bitmap, viewport, bounds(v), targets, state, v, saved)
    cache.set(v, picture)
    return picture
  }
  function fit() {
    const b = area()
    zoom = Math.max(0.01, Math.min((stage.width() - 44) / b.w, (stage.height() - 44) / b.h, 3))
    origin = {
      x: (stage.width() - b.w * zoom) / 2 - b.x * zoom,
      y: (stage.height() - b.h * zoom) / 2 - b.y * zoom,
    }
    refresh()
  }
  function layout() {
    layer.position(origin).scale({ x: zoom, y: zoom })
    const inspectPixels = zoom >= 2
    layer.imageSmoothingEnabled(!inspectPixels)
    img.style.imageRendering = inspectPixels ? 'pixelated' : 'auto'
    const b = area()
    img.style.width = b.w * zoom + 'px'
    img.style.height = b.h * zoom + 'px'
    img.style.transform = 'translate(' + (origin.x + b.x * zoom) + 'px,' + (origin.y + b.y * zoom) + 'px)'
  }
  function resize() {
    if (modal.hidden) return
    stage.size({ width: main.clientWidth, height: main.clientHeight })
    fit()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(main)
  function magnify(ratio: number, at: Point = { x: stage.width() / 2, y: stage.height() / 2 }) {
    const next = clamp(zoom * ratio, 0.025, 20)
    origin = { x: at.x + ((origin.x - at.x) * next) / zoom, y: at.y + ((origin.y - at.y) * next) / zoom }
    zoom = next
    layout()
    if (mode !== 'result') paint()
    controls()
  }
  function remember(next: State) {
    history.push(state)
    if (history.length > 100) history.shift()
    future.length = 0
    state = next
    cache.clear()
  }
  function commit(next: State) {
    remember(next)
    refresh()
    changed()
  }
  function undo(redo = false) {
    const next = (redo ? future : history).pop()
    if (!next) return
    ;(redo ? history : future).push(state)
    selected = -1
    state = next
    cache.clear()
    fit()
    changed()
  }
  function replace(patch: Partial<Mark>) {
    commit({ ...state, marks: state.marks.map((m, i) => (i === selected ? { ...m, ...patch } : m)) })
  }
  function remove() {
    if (!current()) return
    const marks = state.marks.filter((_, i) => i !== selected)
    selected = -1
    commit({ ...state, marks })
  }
  function choose(next: Tool) {
    selected = -1
    const refit = next === 'crop' || tool === 'crop'
    tool = next
    if (refit) fit()
    else refresh()
  }
  function switchTo(next: View, display: Mode) {
    view = next
    mode = display
    selected = -1
    tool = 'select'
    controls()
    resize()
  }

  function paint(draft = pendingComment) {
    layer.destroyChildren()
    const original = mode === 'original'
    const visual = original
      ? { marks: state.marks, layers: { marks: false, sizes: false } }
      : draft
        ? { ...state, marks: [...state.marks, draft] }
        : state
    const edit = mode === 'edit' && (tool === 'select' || tool === 'comment')
    const source = saved?.frames.get(view)
    const { group, nodes } = scene(
      source?.bitmap ?? bitmap,
      source?.area ?? viewport,
      area(),
      saved ? [] : targets,
      visual,
      view,
      edit,
      zoom,
    )
    layer.add(group)
    if (mode === 'edit' && !saved) layer.add(overlay(targets, area(), guides, zoom))
    if (tool === 'crop') {
      const b = crop()
      const box = new K.Rect({
        x: b.x,
        y: b.y,
        width: b.w,
        height: b.h,
        stroke: selection,
        strokeWidth: 1,
        strokeScaleEnabled: false,
        fill: selection + '14',
        draggable: true,
      })
      layer.add(box)
      handles(box, b, true)
    } else if (edit) {
      for (const [mark, node] of nodes) {
        if (tool === 'comment' && mark.kind !== 'comment') {
          node.listening(false)
          continue
        }
        node.on('dragstart', () => {
          selected = state.marks.indexOf(mark)
          controls()
        })
        if (mark === current() && mark.kind !== 'comment') handles(node, mark, false)
        else node.on('dragend', () => move(node, mark, false))
      }
    }
    layer.draw()
  }
  function handles(node: K.Node, b: Box, cropping: boolean) {
    const transformer = new K.Transformer({
      nodes: [node],
      rotateEnabled: false,
      flipEnabled: false,
      keepRatio: false,
      anchorSize: 10,
      anchorCornerRadius: 3,
      anchorStroke: primary,
      borderStroke: selection,
      ignoreStroke: true,
      boundBoxFunc: (prev, next) => (next.width < 1 || next.height < 1 ? prev : next),
    })
    layer.add(transformer)
    node.on('transformend dragend', () => move(node, b, cropping))
  }
  function move(node: K.Node, b: Box, cropping: boolean) {
    if (!cropping && current()?.kind === 'comment') {
      const { x, y } = node.position()
      if (!within({ x, y }, area())) return refresh()
      return replace({ x, y })
    }
    const moved = { x: node.x(), y: node.y(), w: b.w * node.scaleX(), h: b.h * node.scaleY() }
    const clipped = clip(moved, cropping ? viewport : area())
    if (!clipped || (cropping && Math.min(clipped.w, clipped.h) < 4)) return refresh()
    if (cropping) commit({ ...state, custom: clipped })
    else replace(moved)
  }
  function refresh() {
    if (modal.hidden) return
    controls()
    layout()
    img.hidden = mode !== 'result'
    stage.container().hidden = !img.hidden
    main.style.cursor =
      mode !== 'edit' || tool === 'pan'
        ? 'grab'
        : tool === 'select' || tool === 'crop'
          ? 'default'
          : 'crosshair'
    if (mode === 'result') img.src = picture(view).image.url
    else paint()
  }
  function createMark(points: number[]): Mark {
    const kind = tool as Kind
    const base = path(kind === 'pen' ? points : [...points.slice(0, 2), ...points.slice(-2)])
    const mark: Mark = { kind, ...base, ...style, scope: both || kind === 'mask' ? 'both' : view }
    if (kind === 'step') {
      mark.text = String(1 + state.marks.filter((m) => m.kind === 'step').length)
      mark.w = mark.h = 36
      mark.x -= 18
      mark.y -= 18
    }
    if (kind === 'text') {
      mark.text = text.trim() || t('studio.text')
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.font = 'bold 24px Arial'
      mark.w = ctx.measureText(mark.text).width
      mark.h = 24
    }
    if (kind === 'copy') {
      const source = targets.find((t) => t.ref === copyRef) ?? targets[0]
      const b = clip(source.box, viewport)!
      mark.source = { ref: source.ref, box: b }
      mark.w = b.w
      mark.h = b.h
      mark.x -= b.w / 2
      mark.y -= b.h / 2
    }
    if (kind === 'highlight') mark.alpha = Math.min(0.38, mark.alpha)
    return mark
  }
  function insert(m: Mark) {
    // These are drawn several in a row.
    if (!['pen', 'mask', 'step'].includes(m.kind)) {
      tool = 'select'
      selected = state.marks.length
    }
    commit({ ...state, marks: [...state.marks, m], layers: { ...state.layers, marks: true } })
    // The new text is there to be typed over.
    if (m.kind === 'text') root.querySelector<HTMLInputElement>('.properties input[type=text]')?.select()
  }
  function editComment(p: Point, existing?: Mark) {
    if (existing && tool !== 'select') choose('select')
    selected = existing ? state.marks.indexOf(existing) : -1
    controls()
    const mark: Mark = existing ?? {
      ...style,
      alpha: 1,
      kind: 'comment',
      number: commentNumber(state, fixedDetails),
      ...p,
      w: 1,
      h: 1,
      scope: view,
    }
    if (!existing) {
      pendingComment = mark
      paint()
    }
    comments.open(
      mark,
      () => {
        const rect = main.getBoundingClientRect()
        return { x: rect.left + origin.x + mark.x * zoom, y: rect.top + origin.y + mark.y * zoom }
      },
      view,
      shot === 'pair' && !independentViews && within(mark, crop()),
      (next) => {
        pendingComment = undefined
        if (!existing && next) return insert(next)
        if (!next) return remove()
        replace(next)
      },
    )
  }
  stage.on('click tap', (e) => {
    if (mode !== 'edit' || (tool !== 'select' && tool !== 'comment') || e.target.findAncestor('Transformer'))
      return
    const target = e.target.findAncestor('.mark', true)
    selected = target ? target.getAttr('indexInState') : -1
    const mark = current()
    if (mark?.kind === 'comment') return editComment(mark, mark)
    if (tool === 'comment') {
      const p = point()
      if (within(p, area())) editComment(p)
      return
    }
    refresh()
  })
  stage.on('pointerdown', (e) => {
    if (
      mode !== 'edit' ||
      tool === 'comment' ||
      tool === 'select' ||
      tool === 'pan' ||
      tool === 'crop' ||
      e.evt.button !== 0
    )
      return
    const p = point()
    if (!clip({ ...p, w: 0.01, h: 0.01 }, area())) return
    main.setPointerCapture(e.evt.pointerId)
    stroke = [p.x, p.y]
  })
  main.addEventListener('pointerdown', (e) => {
    if (mode !== 'edit' || tool === 'pan') {
      pan = { x: e.clientX - origin.x, y: e.clientY - origin.y }
      main.setPointerCapture(e.pointerId)
    }
  })
  function updateStroke(e: PointerEvent) {
    stage.setPointersPositions(e)
    const p = point(),
      b = area()
    stroke!.push(clamp(p.x, b.x, b.x + b.w), clamp(p.y, b.y, b.y + b.h))
  }
  main.addEventListener('pointermove', (e) => {
    if (pan) {
      origin = { x: e.clientX - pan.x, y: e.clientY - pan.y }
      layout()
    } else if (stroke) {
      updateStroke(e)
      paint(createMark(stroke))
    }
  })
  main.addEventListener('pointerup', (e) => {
    pan = undefined
    if (!stroke) return
    updateStroke(e)
    const m = createMark(stroke)
    stroke = undefined
    if (m.w === 1 && m.h === 1 && m.kind !== 'pen') return refresh()
    insert(m)
  })
  main.addEventListener('pointercancel', () => {
    stroke = pan = undefined
    refresh()
  })
  main.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const b = main.getBoundingClientRect()
      magnify(e.deltaY < 0 ? 1.12 : 1 / 1.12, { x: e.clientX - b.left, y: e.clientY - b.top })
    },
    { passive: false },
  )

  function shortcutFor(id: string) {
    if (id === 'undo' || id === 'redo' || id === 'delete') return shortcuts[id]
    if (id === escapeAction()) return shortcuts.escape
  }
  function escapeAction() {
    return selected >= 0 || tool !== 'select' ? 'select' : 'done'
  }
  function button(
    id: string,
    label: string,
    action: () => void,
    pict?: IconNode,
    active?: boolean,
    disabled = false,
  ) {
    const shortcut = shortcutFor(id)
    return html`<button
      class=${pict ? 'icon-button' : ''}
      data-studio=${id}
      title=${withShortcut(label, shortcut)}
      aria-label=${label}
      aria-description=${shortcut || nothing}
      aria-pressed=${active ?? nothing}
      ?disabled=${disabled}
      @click=${action}
    >
      ${pict ? icon(pict, 17) : label}
    </button>`
  }

  function toggle(key: keyof typeof layers, checked: boolean, change: () => void) {
    const [name, pict] = layers[key]
    return html`<label
      >${icon(pict, 15)}${t(name)}
      <input
        type="checkbox"
        role="switch"
        .checked=${checked}
        @change=${() => {
          selected = -1
          change()
        }}
      />
    </label>`
  }
  const drawn = (key: keyof Layers) =>
    toggle(key, state.layers[key], () =>
      commit({ ...state, layers: { ...state.layers, [key]: !state.layers[key] } }),
    )
  const guide = (key: keyof Guides) =>
    toggle(key, guides[key], () => {
      guides[key] = !guides[key]
      refresh()
    })

  function controls() {
    modal.lang = language()
    modal.setAttribute('aria-label', t('studio.editor'))
    img.alt = t('studio.result')
    const edit = mode === 'edit'
    const m = current(),
      config = m ?? style,
      kind = m?.kind ?? tool
    const value = (e: Event) => (e.target as HTMLInputElement).value
    function update(patch: Partial<Mark>) {
      if (m) replace(patch)
      else {
        Object.assign(style, patch)
        controls()
      }
    }
    const masked = mode === 'original' && state.marks.some((mark) => mark.kind === 'mask')
    const pins = state.marks.filter((pin) => pin.kind === 'comment' && inView(pin, view, crop()))
    render(
      html`
        <div class="brand">${wordmark()}</div>
        <div class="views group" role="group" aria-label=${t('studio.screenshot')}>
          ${views(shot).map(
            (v) =>
              html` <button data-studio=${v} aria-pressed=${v === view} @click=${() => switchTo(v, mode)}>
                ${icon(v === 'close' ? Scan : Monitor, 15)}${t(names[v])}
              </button>`,
          )}
        </div>
        <div class="modes group tools-primary" role="group" aria-label=${t('studio.viewMode')}>
          ${(['original', 'edit', 'result'] as const).map((v) => button(v, t(names[v]), () => switchTo(view, v), undefined, v === mode))}
        </div>
        <button
          class="primary"
          data-studio="done"
          title=${withShortcut(t('studio.done'), shortcutFor('done'))}
          aria-description=${shortcutFor('done') || nothing}
          @click=${close}
        >
          ${icon(Check)}${t('studio.done')}
        </button>
      `,
      root.querySelector('header')!,
    )
    const nav = root.querySelector('nav')!,
      aside = root.querySelector('aside')!
    nav.hidden = aside.hidden = !edit
    render(
      html`<div class="rail tools-primary">
        ${keys(tools)
          .filter((id) => !saved || ['select', 'pan', 'comment'].includes(id))
          .map(
            (id) =>
              html` ${['pen', 'copy'].includes(id) ? html`<span class="divider"></span>` : nothing}
              ${button(
                id,
                t(tools[id][0]),
                () => choose(id),
                tools[id][1],
                id === tool,
                (id === 'copy' && !targets.length) || (id === 'crop' && view !== 'close'),
              )}`,
          )}
      </div>`,
      nav,
    )
    render(
      html`
        <section class="stack properties">
          ${independentViews ? html`<small>${t('studio.legacyPins')}</small>` : nothing}
          <strong class="row"
            >${icon(tools[kind][1])}${t(tools[kind][0])}${m?.kind === 'comment' ? ' #' + m.number : nothing}</strong
          >
          ${
            kind === 'crop'
              ? html`
                  ${button('resetCrop', t('studio.reset'), () => commit({ ...state, custom: undefined }), undefined, undefined, !state.custom)}
                  <button class="outline" data-studio="applyCrop" @click=${() => choose('select')}>
                    ${icon(Check)}${t('studio.apply')}
                  </button>
                `
              : kind === 'comment' || saved
                ? m
                  ? nothing
                  : html`<small>${t('studio.placeComment')}</small>`
                : kind === 'mask' || kind === 'pan'
                  ? nothing
                  : html`
                      ${
                        kind === 'copy' && !m
                          ? html` <label class="row gap"
                                >${t('studio.source')}<select
                                  aria-label=${t('studio.source')}
                                  @change=${(e: Event) => (copyRef = +value(e))}
                                >
                                  ${targets.map((t) => html`<option value=${t.ref} ?selected=${t.ref === copyRef}>@${t.ref}</option>`)}
                                </select></label
                              ><small>${t('studio.placeCopy')}</small>`
                          : nothing
                      }
                      ${
                        kind === 'text'
                          ? html`<label class="stack"
                              >${t('studio.text')}<input
                                type="text"
                                aria-label=${t('studio.text')}
                                .value=${m?.text ?? (text || t('studio.text'))}
                                @change=${(e: Event) => {
                                  text = value(e).trim() || t('studio.text')
                                  if (m) replace({ text, w: (m.w * text.length) / m.text!.length })
                                }}
                            /></label>`
                          : nothing
                      }
                      ${
                        kind === 'copy'
                          ? nothing
                          : html` <label class="gap"
                                >${t('studio.color')}<span class="swatch row">
                                  <input
                                    type="color"
                                    aria-label=${t('studio.color')}
                                    .value=${config.color}
                                    @change=${(e: Event) => update({ color: value(e) })}
                                  />
                                  ${config.color.toUpperCase()}</span
                                ></label
                              >
                              ${
                                ['select', 'arrow', 'pen', 'ellipse', 'box'].includes(kind)
                                  ? slider(t('studio.width'), config.width, 1, 22, ' px', (width) =>
                                      update({ width }),
                                    )
                                  : nothing
                              }`
                      }
                      ${slider(t('studio.opacity'), Math.round(config.alpha * 100), 5, 100, '%', (percent) => update({ alpha: percent / 100 }))}
                      <label class="gap"
                        >${t('studio.both')}<input
                          type="checkbox"
                          role="switch"
                          .checked=${m ? m.scope === 'both' : both}
                          @change=${() => {
                            if (m) replace({ scope: m.scope === 'both' ? view : 'both' })
                            else both = !both
                          }}
                      /></label>
                    `
          }
        </section>
        ${
          pins.length && state.layers.marks
            ? html`<section class="stack comment-list">
                ${pins.map((pin) => html`<button aria-pressed=${pin === m} @click=${() => editComment(pin, pin)}><b>#${pin.number}</b>${recordingsOf(pin).length ? html`<span role="img" aria-label=${t('editor.audio')}>${icon(Mic)}</span>` : nothing}<span>${pin.text || spokenIn(recordingsOf(pin), words.of(recordingsOf(pin))) || t('editor.audio')}</span></button>`)}
              </section>`
            : nothing
        }
        <section class="stack layers" ?hidden=${!!saved}>
          <strong class="row">${icon(LayersIcon)}${t('studio.layers')}</strong>
          ${drawn('marks')}${drawn('sizes')}
          <small>${t('studio.onScreen')}</small>
          ${guide('frames')}${guide('labels')}
        </section>
      `,
      aside,
    )
    render(
      html`
        <div class="row history">
          ${
            edit
              ? html`
                  ${button('undo', t('studio.undo'), () => undo(), Undo2, undefined, !history.length)}
                  ${button('redo', t('studio.redo'), () => undo(true), Redo2, undefined, !future.length)}
                  <span class="divider"></span>
                  ${button('delete', t('studio.delete'), remove, Trash2, undefined, !m)}
                `
              : masked
                ? html`<span class="badge">${icon(ShieldCheck, 15)}${t('studio.masksEnabled')}</span>`
                : nothing
          }
        </div>
        <div class="row zoom">
          ${button('out', t('studio.zoomOut'), () => magnify(0.8), ZoomOut)}
          <span>${Math.round(zoom * 100)}%</span>
          ${button('in', t('studio.zoomIn'), () => magnify(1.25), ZoomIn)}
          <span class="divider"></span>
          ${button('fit', t('studio.fit'), fit, Maximize)}
        </div>
        <small>${Math.round(area().w)} × ${Math.round(area().h)} px</small>
      `,
      root.querySelector('footer')!,
    )
  }

  // Typed text counts from here on. The same event later would redraw what the pointer or the key acts on.
  function leaveField() {
    const field = root.activeElement
    if (field instanceof HTMLInputElement) field.blur()
  }
  main.addEventListener('pointerdown', leaveField, true)
  modal.addEventListener('keydown', (e) => {
    e.stopPropagation()
    // It closes the open list and nothing more.
    if (e.key === 'Escape' && root.querySelector('select:open')) return
    if (e.key === 'Escape') {
      e.preventDefault()
      leaveField()
      if (stroke) {
        stroke = undefined
        refresh()
      } else if (escapeAction() === 'select') choose('select')
      else close()
      return
    }
    if (mode !== 'edit' || e.composedPath()[0] instanceof HTMLInputElement) return
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault()
      undo(e.shiftKey || e.code === 'KeyY')
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      remove()
    }
  })
  function close() {
    if (modal.hidden) return
    comments.close()
    modal.hidden = true
    stroke = pan = undefined
    layer.destroyChildren()
    changed()
  }
  return {
    configure(next: Shots, box: Box | null, list: StudioTarget[]) {
      const bounds = captureBounds(next, box, viewport)
      if (!bounds) {
        shot = 'off'
        modal.hidden = true
        cache.clear()
        return
      }
      const valid = list.filter((t) => clip(t.box, viewport))
      if (shot === next && JSON.stringify([base, targets]) === JSON.stringify([bounds, valid])) return
      shot = next
      targets = structuredClone(valid)
      if (next !== 'screen') {
        // A new selection crop supersedes a manual crop, but switching views does not.
        if (state.custom && JSON.stringify(base) !== JSON.stringify(bounds))
          remember({ ...state, custom: undefined })
        base = bounds
      }
      cache.clear()
      if (!targets.some((t) => t.ref === copyRef)) copyRef = targets[0]?.ref ?? 0
      if (!modal.hidden) switchTo(views(shot).includes(view) ? view : views(shot)[0], mode)
    },
    open(v: View) {
      if (shot === 'off') return
      modal.hidden = false
      switchTo(views(shot).includes(v) ? v : views(shot)[0], 'edit')
      modal.focus({ preventScroll: true })
      changed()
    },
    close,
    animationFrame(pixels: ImageBitmap) {
      const masked = { ...initial(), marks: state.marks.filter((mark) => mark.kind === 'mask') }
      return views(shot).map((view) => exportPicture(pixels, viewport, bounds(view), [], masked, view))
    },
    async images() {
      return views(shot).map((v) => picture(v).image)
    },
    markup(baseDetails: string): Markup {
      return {
        independentViews: independentViews || undefined,
        baseDetails,
        pins: savedPins(state, shot, crop()),
        frames: views(shot).map((view) => {
          const { area, background } = picture(view)
          return { view, area, background }
        }),
      }
    },
    destroy() {
      comments.close()
      observer.disconnect()
      stage.destroy()
      if (saved) for (const frame of saved.frames.values()) frame.bitmap.close()
      cache.clear()
      modal.remove()
    },
    get masks(): Box[] {
      return state.marks.filter((m) => m.kind === 'mask').map(({ x, y, w, h }) => ({ x, y, w, h }))
    },
    get edited() {
      return state !== start && JSON.stringify(state) !== JSON.stringify(start)
    },
    get opened() {
      return !modal.hidden
    },
    get summary() {
      return summary(
        { ...state, marks: state.marks.filter((m) => m.kind === 'comment') },
        targets,
        shot,
        crop(),
      )
    },
    get drawingSummary() {
      return summary(
        { ...state, marks: state.marks.filter((m) => m.kind !== 'comment') },
        targets,
        shot,
        crop(),
      )
    },
    get crop() {
      return { ...crop() }
    },
  }
}
