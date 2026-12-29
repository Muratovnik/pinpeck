import { html, nothing, render } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import { live } from 'lit/directives/live.js'
import {
  FileAudio,
  Paperclip,
  SquareDashed,
  SquareDashedX,
  Ruler,
  Plus,
  Minus,
  Replace,
  Reply,
  Undo2,
  Redo2,
  ArrowUp,
  ArrowDown,
  Scaling,
  Snowflake,
  RefreshCw,
  Copy,
  Save,
  Settings,
  List,
  PenLine,
  PencilRuler,
  Trash2,
  Check,
  LocateFixed,
  RotateCcw,
  Keyboard,
  Hand,
  PanelLeft,
  PanelRight,
  PanelsRightBottom,
  AppWindow,
  TextCursorInput,
  Image,
  Images,
  X,
  Eraser,
  Link2,
  Maximize2,
  NotebookPen,
  CloudUpload,
  ChevronRight,
  Layers,
  SlidersHorizontal,
  FileText,
  ScanSearch,
  GripVertical,
  ArrowLeft,
  CircleAlert,
  type IconNode,
} from 'lucide'
import {
  hasContent,
  showsAttachments,
  type EditorState,
  type Emit,
  type EditorAction,
  type Placement,
  type Row,
} from '#src/editor/state.ts'
import type { Shots, Purpose, View } from '#src/model/note.ts'
import { t } from '#src/locale/index.ts'
import { uuid } from '#src/model/id.ts'
import { MAX_FILES } from '#src/model/files.ts'
import { roomForRecordings } from '#src/voice/recording.ts'
import { audioControls } from '#src/ui/audio.ts'
import { speechSettings } from '#src/ui/speech.ts'
import { attachedFiles, pasted, readFiles, type FileProblem, type Reading } from '#src/ui/files.ts'
import { writeClipboard } from '#src/ui/clipboard.ts'
import { delta, scrollUnder, takes } from '#src/editor/wheel.ts'
import { modifier, selectionArrow, shortcuts, withShortcut } from '#src/ui/shortcuts.ts'
import type { en } from '#src/locale/editor.ts'
import { cssText, type Edit, type EditPart } from '#src/model/edits.ts'
import { theme } from '#src/ui/theme.ts'
import { commentPosition, withinViewport } from '#src/ui/position.ts'
import { focusOption } from '#src/ui/controls.ts'
import { commentMove, startMove } from '#src/ui/move.ts'
import { differences, firstMoment, moments } from '#src/ui/moments.ts'
import { pictures, shots } from '#src/ui/pictures.ts'
import { commentIcon, figmaIcon, icon, lassoIcon, wordmark } from '#src/ui/icons.ts'

type Button = {
  pressed?: boolean
  disabled?: boolean
  text?: string
  cls?: string
  count?: number
  shortcut?: string
}
const target = (event: Event) => (event.currentTarget as HTMLInputElement | HTMLSelectElement).value
type Label = `editor.${keyof typeof en}`
const roles = {
  change: 'editor.change',
  sample: 'editor.reference',
  keep: 'editor.keep',
} as const satisfies Record<Purpose, Label>
const placements = [
  ['float', 'editor.floating', AppWindow],
  ['left', 'editor.left', PanelLeft],
  ['right', 'editor.right', PanelRight],
  ['panel', 'editor.panel', PanelsRightBottom],
] as const satisfies [Placement, Label, IconNode][]
const properties = [
  'color',
  'background-color',
  'border-color',
  'border-radius',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'width',
  'height',
  'padding',
  'margin',
  'gap',
  'opacity',
]

function nesting(rows: Row[]) {
  const parents = new Map(rows.map((row) => [row.ref, row.parent]))
  return (row: Row) => {
    let count = 0,
      parent = row.parent
    while (parent && parents.has(parent) && count < 4) {
      count++
      parent = parents.get(parent)
    }
    return count
  }
}

export function createEditor(host: HTMLElement, emit: Emit, nativePanel = false, collapsed = false) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  root.addEventListener('pointermove', focusOption)
  let state: EditorState
  let position: { x: number; y: number } | undefined
  let hovering = false,
    highlighted = 0
  let pictureTrigger: { view: View; popup: boolean } | undefined
  const comment = () => root.querySelector<HTMLTextAreaElement>('#comment')
  let copying: string | undefined
  // The field got the focus from a click on the page, and nothing has been typed in it since.
  let handed = false
  function focusComment() {
    if (collapsed && !state.nearby) {
      collapsed = false
      update(state)
    }
    comment()?.focus({ preventScroll: true })
  }
  const card = () => root.querySelector('article')!
  let popup: HTMLElement | null = null
  const mover = commentMove(() => popup, place)
  function place() {
    if (!state || host.hidden) return
    const box = card()
    if (position && state.placement === 'float' && box.offsetWidth) {
      position.x = Math.min(Math.max(0, innerWidth - box.offsetWidth), Math.max(0, position.x))
      position.y = Math.min(Math.max(0, innerHeight - box.offsetHeight), Math.max(0, position.y))
      box.style.left = position.x + 'px'
      box.style.top = position.y + 'px'
    }
    if (!popup || !state.nearby) return
    const { x, y, width: w, height: h } = box.getBoundingClientRect()
    const viewport = { x: 0, y: 0, w: innerWidth, h: innerHeight }
    if (
      innerWidth - w >= popup.offsetWidth + 16 &&
      (state.placement === 'right' || state.placement === 'left')
    ) {
      viewport.w -= w
      if (state.placement === 'left') viewport.x = w
    }
    const point = mover.position
      ? withinViewport(mover.position, popup.offsetWidth, popup.offsetHeight, viewport)
      : commentPosition(
          state.nearby,
          { x, y, w, h },
          viewport,
          popup.offsetWidth,
          popup.offsetHeight,
          state.adjustable ? state.bounds : null,
        )
    popup.style.left = point.x + 'px'
    popup.style.top = point.y + 'px'
  }
  const observer = new ResizeObserver(place)
  function resized() {
    place()
    // Chrome leaves this scrollbar out when the page gets its own in the same layout. The next layout adds it.
    const main = root.querySelector('main')
    if (!main) return
    main.style.overflow = 'hidden'
    void main.offsetHeight
    main.style.overflow = ''
  }
  window.addEventListener('resize', resized)
  // Ctrl adds elements, and the next one is often right under the comment. A shaky hand during
  // Ctrl+C moves the pointer too, so it has to go some way first.
  let reach: { x: number; y: number } | undefined
  function letThrough(e: PointerEvent | KeyboardEvent | FocusEvent) {
    if (!('ctrlKey' in e) || !(e.ctrlKey || e.metaKey)) {
      reach = undefined
      popup?.classList.remove('through')
    } else if (popup && e.type === 'pointermove' && !(e as PointerEvent).buttons) {
      const { clientX: x, clientY: y } = e as PointerEvent
      reach ??= { x, y }
      if (e.composedPath().includes(popup) && Math.hypot(x - reach.x, y - reach.y) >= 8)
        popup.classList.add('through')
    }
  }
  window.addEventListener('pointermove', letThrough, true)
  window.addEventListener('keyup', letThrough, true)
  window.addEventListener('blur', letThrough)
  function start(e: PointerEvent) {
    if (state.placement !== 'float') return
    startMove(
      e,
      card(),
      (point) => {
        position = point
        place()
      },
      () => {
        if (position) emit({ type: 'prefs', value: { floatPosition: { ...position } } })
      },
    )
  }
  function footprint(value: boolean, view?: View) {
    if (hovering === value) return
    hovering = value
    emit({ type: 'footprint', value, view })
  }
  function highlight(ref: number) {
    if (highlighted === ref) return
    highlighted = ref
    emit({ type: 'highlight', ref })
  }
  function send(action: EditorAction) {
    if (action.type === 'removeNote' && !confirm(t('editor.confirmDelete'))) return
    if (action.type === 'removeMoment' && !confirm(t('editor.confirmRemoveMoment', { number: state.at + 1 })))
      return
    if (action.type === 'openPicture' || action.type === 'mode') footprint(false)
    if (action.type === 'copy' || action.type === 'copyNote' || action.type === 'copyFigma')
      action = { ...action, request: (copying = uuid()) }
    emit(action)
    if (action.type === 'insert' || action.type === 'reference') focusComment()
  }
  function stopClickGuard() {
    root.removeEventListener('mousedown', finishStudioClick, true)
    root.removeEventListener('click', finishStudioClick, true)
  }
  function finishStudioClick(event: Event) {
    if (event instanceof MouseEvent && event.detail > 1) {
      event.preventDefault()
      event.stopPropagation()
    } else stopClickGuard()
  }
  function button(action: EditorAction, label: string, node: IconNode, b: Button = {}) {
    return html`<button
      title=${withShortcut(label, b.shortcut)}
      aria-label=${label}
      aria-description=${b.shortcut || nothing}
      class=${[b.cls, b.text ? '' : 'icon-button'].filter(Boolean).join(' ')}
      aria-pressed=${b.pressed === undefined ? nothing : String(b.pressed)}
      ?disabled=${b.disabled}
      data-action=${action.type}
      data-ref=${'ref' in action ? action.ref : nothing}
      data-value=${'value' in action ? action.value : nothing}
      data-id=${'id' in action ? action.id : nothing}
      @click=${() => send(action)}
    >
      ${icon(node)}${b.text ?? nothing}
      ${b.count ? html`<span aria-hidden="true" class="count">${b.count}</span>` : nothing}
    </button>`
  }
  function key(e: KeyboardEvent) {
    const inField = e.target instanceof HTMLTextAreaElement && e.target === comment()
    if (
      state.adjusting &&
      !state.interacting &&
      e.target instanceof HTMLElement &&
      (inField
        ? handed && !state.comment
        : e.target.matches('[data-action=check], [data-action=focus], .tools.secondary button'))
    ) {
      const delta = selectionArrow(e)
      if (delta) {
        e.preventDefault()
        e.stopPropagation()
        send({ type: 'nudge', ...delta })
        return
      }
    }
    // It closes the open list and nothing more.
    if (e.key === 'Escape' && root.querySelector('select:open')) return e.stopPropagation()
    if (e.key === 'Escape' && state.capturingAnimation) {
      e.preventDefault()
      e.stopPropagation()
      send({ type: 'cancelAnimation' })
      return
    }
    if (e.key === 'Escape' && state.voice) {
      e.preventDefault()
      e.stopPropagation()
      send({ type: 'cancelVoice' })
      return
    }
    if (!e.isComposing && e.currentTarget === popup && e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      const refining = handed && state.adjusting
      send({ type: 'dockComment', once: true })
      if (refining) send({ type: 'adjust' })
      return
    }
    if (e.isComposing || !(e.ctrlKey || e.metaKey) || state.mode !== 'edit') return
    if (
      (e.target instanceof HTMLButtonElement || (inField && handed)) &&
      (e.code === 'KeyZ' || e.code === 'KeyY')
    ) {
      e.preventDefault()
      e.stopPropagation()
      const type = e.shiftKey || e.code === 'KeyY' ? 'redo' : 'undo'
      if (state[type] || state[`${type}esEdit`]) send({ type })
      return
    }
    if (e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    if (state.canSave && !state.busy && !reading && !e.repeat) send({ type: 'save' })
  }
  function navigation(s: EditorState) {
    return html`<header>
      <div class="brand row grow" @pointerdown=${start}>
        ${s.placement === 'float' ? icon(GripVertical, 14) : nothing}${wordmark()}
      </div>
      <nav class="row" aria-label=${t('editor.sections')} ?inert=${!!s.voice}>
        ${button({ type: 'mode', value: 'edit' }, t('editor.editor'), NotebookPen, { pressed: s.mode === 'edit', shortcut: s.mode !== 'edit' && s.placement !== 'panel' ? shortcuts.escape : undefined })}
        ${button({ type: 'mode', value: 'list' }, s.openCount ? t('editor.siteNotes', { total: s.openCount }) : t('editor.notes'), List, { pressed: s.mode === 'list', count: s.openCount })}
        ${button({ type: 'mode', value: 'settings' }, t('editor.settings'), Settings, { pressed: s.mode === 'settings' })}
      </nav>
      <span class="divider"></span>
      ${
        s.placement === 'float'
          ? html`<button
              class="icon-button"
              data-action="minimize"
              ?disabled=${!!s.voice || !!s.readingFiles}
              title=${collapsed ? t('editor.expand') : t('editor.collapse')}
              aria-label=${collapsed ? t('editor.expand') : t('editor.collapse')}
              @click=${() => {
                collapsed = !collapsed
                update(state)
              }}
            >
              ${icon(collapsed ? Maximize2 : Minus)}
            </button>`
          : nothing
      }
      ${button({ type: 'close' }, t('editor.close'), X, { disabled: s.busy })}
    </header>`
  }
  function shotChoice(value: Shots, defaults = false, saved = false) {
    return html`<label
      class="row gap"
      @pointerenter=${() => !defaults && footprint(true)}
      @pointerleave=${() => footprint(false)}
    >
      <span class="row">${defaults ? nothing : icon(Image)}${t('editor.screenshots')}</span>
      <select
        aria-label=${t('editor.screenshots')}
        id=${defaults ? 'shots' : 'shot'}
        .value=${saved ? 'saved' : value}
        @change=${(e: Event) => {
          const shot = target(e) as Shots
          emit(defaults ? { type: 'prefs', value: { shots: shot } } : { type: 'shot', value: shot })
        }}
      >
        ${saved ? html`<option value="saved" selected disabled>${t('editor.savedPictures')}</option>` : nothing}
        ${Object.entries(shots).map(([v, name]) => html`<option value=${v} ?selected=${!saved && value === v}>${t(name)}</option>`)}
      </select>
    </label>`
  }
  const speech = speechSettings((value) => emit({ type: 'speech', value }))
  function settings(s: EditorState) {
    const p = s.preferences
    speech.update()
    return html`<section class="stack settings">
        <strong>${t('editor.placement')}</strong>
        <div class="placement group" role="group" aria-label=${t('editor.placement')}>
          ${placements.map(([value, name, node]) => button({ type: 'layout', value }, t(name), node, { text: t(name), pressed: s.placement === value }))}
        </div>
        <label class="row gap">
          ${t('editor.commentPlace')}
          <select
            id="comment-place"
            @change=${(e: Event) => emit({ type: 'prefs', value: { commentInPanel: target(e) === 'panel' } })}
          >
            <option value="nearby" ?selected=${!p.commentInPanel}>${t('editor.commentNearby')}</option>
            <option value="panel" ?selected=${p.commentInPanel}>${t('editor.commentInPanel')}</option>
          </select>
        </label>
        <label class="row gap"
          >${t('editor.color')}
          <input
            type="color"
            .value=${p.accent}
            @change=${(e: Event) => emit({ type: 'prefs', value: { accent: target(e) } })}
          />
        </label>
        ${shotChoice(p.shots, true)}
        <label>
          ${t('editor.fitOnResize')}
          <input
            type="checkbox"
            role="switch"
            id="fit-on-resize"
            .checked=${live(p.fitOnResize)}
            @change=${(e: Event) => emit({ type: 'prefs', value: { fitOnResize: (e.currentTarget as HTMLInputElement).checked } })}
          />
        </label>
        <label class="row gap">
          ${t('editor.language')}
          <select
            id="language"
            .value=${p.language}
            @change=${(e: Event) => {
              const language = target(e)
              if (language === 'en' || language === 'ru') emit({ type: 'prefs', value: { language } })
            }}
          >
            <option lang="en" value="en" ?selected=${p.language === 'en'}>English</option>
            <option lang="ru" value="ru" ?selected=${p.language === 'ru'}>Русский</option>
          </select>
        </label>
      </section>
      ${speech.element}
      <section class="stack settings">
        <div class="row gap">
          <strong>${t('editor.shortcuts')}</strong
          >${button({ type: 'hotkeys' }, t('editor.configureShortcuts'), Keyboard)}
        </div>
        <div class="row gap">
          ${t('editor.openEditor')}<kbd>${p.toggleShortcut || t('editor.unset')}</kbd>
        </div>
        <div class="row gap">${t('editor.toggleSelection')}<kbd>${modifier}+${t('editor.click')}</kbd></div>
        <div class="row gap">${t('editor.undo')}<kbd>${shortcuts.undo}</kbd></div>
        <div class="row gap">${t('editor.redo')}<kbd>${shortcuts.redo}</kbd></div>
        <div class="row gap">
          ${t('editor.freezePage')}<kbd>${p.freezeShortcut || t('editor.unset')}</kbd>
        </div>
        <div class="row gap">${t('editor.save')}<kbd>${shortcuts.save}</kbd></div>
        <div class="row gap">
          ${t('editor.interact')}<kbd>${p.interactShortcut || t('editor.unset')}</kbd>
        </div>
      </section>
      <section class="stack settings">
        <div class="row gap">
          <strong>${t('editor.server')}</strong
          ><span class="badge"
            >${p.native ? t('editor.onDemand') : p.paired ? t('editor.paired') : t('editor.disconnected')}</span
          >
        </div>
        ${
          p.native
            ? html`<small>${t('editor.nativeHint')}</small>`
            : html`<form
                class="row"
                @submit=${(e: SubmitEvent) => {
                  e.preventDefault()
                  const input = root.querySelector<HTMLInputElement>('#pair')!
                  const value = input.value.trim()
                  if (value) {
                    input.value = ''
                    emit({ type: 'pair', value })
                  }
                }}
              >
                <input
                  class="grow"
                  id="pair"
                  type="text"
                  spellcheck="false"
                  placeholder=${t('editor.pairingKey')}
                  aria-label=${t('editor.pairingKey')}
                  autocomplete="off"
                  required
                />
                <button class="primary" data-action="pair" ?disabled=${s.busy}>
                  ${icon(Link2)}${t('editor.pair')}
                </button>
              </form>`
        }
        ${button({ type: 'retry' }, t('editor.retry'), CloudUpload, { text: t('editor.retry'), disabled: s.busy })}
      </section>`
  }
  const localLists = {
    notPaired: 'editor.localNotPaired',
    wrongKey: 'editor.localWrongKey',
    unreachable: 'editor.localUnreachable',
  } as const
  // A closed note stays under the pointer until the list is left: moving it down
  // would put its neighbour there for a second click.
  const order = new Map<string, number>()
  let listTop = 0
  function listed(s: EditorState) {
    const incoming = s.notes
      .filter((n) => !order.has(n.id))
      .sort((a, b) => Number(a.resolved) - Number(b.resolved))
    const first = Math.min(0, ...order.values()) - (order.size ? incoming.length : 0)
    incoming.forEach((n, i) => order.set(n.id, first + i))
    const away = (n: { page: string }) => Number(n.page !== s.page)
    return [...s.notes].sort((a, b) => away(a) - away(b) || order.get(a.id)! - order.get(b.id)!)
  }
  const answer = (text: string) =>
    html`<p class="reply small" role="note">
      ${icon(Reply, 13)}<span><b>${t('editor.reply')}</b> ${text}</span>
    </p>`
  function list(s: EditorState) {
    return html`<section>
      <div class="row gap">
        <strong class="row">${t('editor.siteNotes', { total: s.openCount })}</strong>
        ${button({ type: 'retry' }, t('editor.retry'), CloudUpload, { disabled: s.busy })}
      </div>
      ${s.localList ? html`<small role="note" data-local>${t(localLists[s.localList])}</small>` : nothing}
      ${
        !s.notes.length
          ? html`<div class="empty stack">
              ${icon(commentIcon, 24)}${t('editor.empty')}
              ${button({ type: 'mode', value: 'edit' }, t('editor.newNote'), Plus, { text: t('editor.newNote'), cls: 'outline' })}
            </div>`
          : nothing
      }
      ${repeat(
        listed(s),
        (n) => n.id,
        (n) =>
          html`<div class=${'note stack' + (n.resolved ? ' resolved' : '')}>
            <div class="row small about">
              ${
                n.page === s.page
                  ? html`<span class="clip" title=${n.page}>${n.title || n.page}</span>`
                  : html`<a
                      class="clip"
                      href=${n.page}
                      rel="noreferrer noopener"
                      target="_blank"
                      title=${t('editor.openPage') + ' · ' + n.page}
                      >${n.title || n.page} ↗</a
                    >`
              }
              <time datetime=${n.updated}
                >${new Date(n.updated).toLocaleString(s.preferences.language, { dateStyle: 'short', timeStyle: 'short' })}</time
              >
            </div>
            <p>${n.comment || n.spoken || n.label || t('editor.area')}</p>
            ${n.reply ? answer(n.reply.text) : nothing}
            <div class="row foot">
              <div class="row grow marks">
                ${n.views.length ? html`<span class="badge">${icon(Image, 13)}${n.views.length}</span>` : nothing}
                ${n.momentCount ? html`<span class="badge" title=${t('editor.moments')}>${icon(Images, 13)}${n.momentCount}</span>` : nothing}
                ${n.hasAudio ? html`<span class="badge">${icon(FileAudio, 13)}${t('editor.audio')}${n.audioCount ? ' · ' + n.audioCount : nothing}</span>` : nothing}
                ${n.fileCount ? html`<span class="badge" title=${t('editor.files')}>${icon(Paperclip, 13)}${n.fileCount}</span>` : nothing}
                ${n.pending ? html`<span class="badge">${t(n.failed ? 'editor.localCopy' : 'editor.queued')}</span>` : nothing}
                ${n.resolved ? html`<span class="badge">${icon(Check, 13)}${t('editor.resolved')}</span>` : nothing}
              </div>
              <div class="row">
                ${
                  n.page === s.page
                    ? html`${button({ type: 'editNote', id: n.id }, t('editor.edit'), PenLine)}
                      ${button({ type: 'locateNote', id: n.id }, t('editor.locate'), LocateFixed)}`
                    : nothing
                }
                ${button({ type: 'copyNote', id: n.id }, t('editor.copyNote'), Copy)}
                ${button({ type: 'resolveNote', id: n.id }, n.resolved ? t('editor.reopen') : t('editor.resolve'), Check, { pressed: n.resolved })}
                ${button({ type: 'removeNote', id: n.id }, t('editor.delete'), Trash2, { cls: 'danger', disabled: s.busy })}
              </div>
            </div>
          </div>`,
      )}
    </section>`
  }
  function tools(s: EditorState) {
    const disabled = !s.bounds
    const activeTool = s.interacting ? 'interact' : s.tool
    const interact = s.interacting ? t('editor.resume') : t('editor.interact')
    return html`<section class="toolbar" aria-label=${t('editor.selection')}>
      <div class="tools">
        <div class="group tools-primary" role="group" aria-label=${t('editor.tool')}>
          ${button({ type: 'tool', value: 'comment' }, t('editor.pin'), commentIcon, { pressed: activeTool === 'comment', shortcut: t('editor.toggleSelection') + ' · ' + modifier + '+' + t('editor.click') })}
          ${button({ type: 'interact' }, interact, Hand, { pressed: activeTool === 'interact', shortcut: s.preferences.interactShortcut })}
          ${button({ type: 'tool', value: 'box' }, t('editor.rectangle'), SquareDashed, { pressed: activeTool === 'box' })}
          ${button({ type: 'tool', value: 'loop' }, t('editor.lasso'), lassoIcon, { pressed: activeTool === 'loop' })}
          ${button({ type: 'tool', value: 'space' }, t('editor.distance'), Ruler, { pressed: activeTool === 'space' })}
        </div>
        <div class="group switches">
          ${button({ type: 'freeze' }, s.frozen ? t('editor.unfreeze') : t('editor.freeze'), Snowflake, { disabled: !!s.voice, pressed: s.frozen, shortcut: s.preferences.freezeShortcut })}
          ${button({ type: 'refresh' }, t('editor.refresh'), RefreshCw, { disabled: disabled || s.stale })}
        </div>
      </div>
      <div class="tools secondary">
        <div class="group" role="group" aria-label=${t('editor.selectionMode')}>
          ${button({ type: 'operation', value: 'set' }, t('editor.replace'), Replace, { pressed: s.operation === 'set' })}
          ${button({ type: 'operation', value: 'add' }, t('editor.add'), Plus, { pressed: s.operation === 'add', shortcut: modifier + '+' + t('editor.drag') })}
          ${button({ type: 'operation', value: 'subtract' }, t('editor.subtract'), Minus, { pressed: s.operation === 'subtract' })}
        </div>
        <div class="group switches">
          ${button({ type: 'adjust' }, t('editor.adjust'), Scaling, { disabled: !s.adjustable, pressed: s.adjusting, shortcut: t('editor.nudge') + (s.adjusting ? ' · ' + shortcuts.escape : '') })}
          ${s.modifiable === undefined ? nothing : button({ type: 'modify' }, t('editor.modifyHint'), PencilRuler, { disabled: !s.modifiable && !s.modifying, pressed: !!s.modifying })}
          ${button({ type: 'parent' }, t('editor.parent'), ArrowUp, { disabled })}
          ${button({ type: 'child' }, t('editor.child'), ArrowDown, { disabled })}
        </div>
        <div class="group switches">
          ${button({ type: 'undo' }, t(s.undoesEdit ? 'editor.undoEdit' : 'editor.undo'), Undo2, { disabled: !s.undo && !s.undoesEdit, shortcut: shortcuts.undo })}
          ${button({ type: 'redo' }, t(s.redoesEdit ? 'editor.redoEdit' : 'editor.redo'), Redo2, { disabled: !s.redo && !s.redoesEdit, shortcut: shortcuts.redo })}
          ${button({ type: 'clearSelection' }, t('editor.clearSelection'), SquareDashedX, { disabled: !s.rows.length && !s.adjustable })}
        </div>
      </div>
    </section>`
  }
  const folded = new Set<number>()
  function tree(s: EditorState, checked: Row[]) {
    const visible = new Set<number>()
    const hasChildren = new Set(s.rows.map((row) => row.parent))
    const list = s.rows.filter((row) => {
      if (row.parent && (!visible.has(row.parent) || folded.has(row.parent))) return false
      visible.add(row.ref)
      return true
    })
    const disclosure = (r: Row) =>
      hasChildren.has(r.ref)
        ? html`<button
            class="disclosure"
            aria-label=${t('editor.nested')}
            aria-expanded=${!folded.has(r.ref)}
            @click=${() => {
              if (folded.has(r.ref)) folded.delete(r.ref)
              else folded.add(r.ref)
              update(s)
            }}
          >
            ${icon(ChevronRight, 14)}
          </button>`
        : nothing
    const depth = nesting(s.rows)
    return html`<details open @toggle=${() => highlight(0)}>
      <summary>
        ${icon(Layers)}${t('editor.elements')}
        <small>${checked.length} / ${s.rows.filter((r) => !r.branch).length}</small>${icon(ChevronRight, 15)}
      </summary>
      <div class="scroll">
        ${repeat(
          list,
          (r) => r.ref,
          (r) =>
            html` <div
              class=${'tree ' + (r.ref === s.activeRef ? 'active' : '')}
              style=${'padding-left:' + (3 + depth(r) * 10) + 'px'}
              @pointerenter=${() => highlight(r.ref)}
              @pointerleave=${() => highlight(0)}
            >
              ${disclosure(r)}
              ${
                r.branch
                  ? html`<small class="clip" title=${r.label}>${r.label}</small>`
                  : html` <input
                        type="checkbox"
                        aria-label=${t('editor.include', { ref: r.ref })}
                        .checked=${live(r.checked)}
                        data-action="check"
                        ?disabled=${s.savedPictures}
                        data-ref=${r.ref}
                        @change=${() => emit({ type: 'check', ref: r.ref })}
                      />
                      <button
                        class="grow"
                        data-action="focus"
                        data-ref=${r.ref}
                        title=${[r.label, r.selector].filter(Boolean).join('\n')}
                        @click=${() => emit({ type: 'focus', ref: r.ref })}
                      >
                        <span class="clip">${r.label || r.tag}</span>
                      </button>
                      <select
                        data-action="purpose"
                        data-ref=${r.ref}
                        aria-label=${t('editor.role', { ref: r.ref })}
                        @change=${(e: Event) => emit({ type: 'purpose', ref: r.ref, value: target(e) as Purpose })}
                      >
                        ${Object.entries(roles).map(([v, name]) => html`<option value=${v} ?selected=${v === r.purpose}>${t(name)}</option>`)}
                      </select>
                      <button
                        data-action="reference"
                        data-ref=${r.ref}
                        class="ref"
                        title=${t('editor.insertReference')}
                        @click=${() => send({ type: 'reference', ref: r.ref })}
                      >
                        @${r.ref}
                      </button>`
              }
            </div>`,
        )}
      </div>
    </details>`
  }
  /** Each edit with a way to take it back alone. */
  function changes(s: EditorState, edits: Edit[]) {
    const row = (ref: number, part: EditPart, text: string) =>
      html`<li class="row small" @pointerenter=${() => highlight(ref)} @pointerleave=${() => highlight(0)}>
        <span class="ref">@${ref}</span><span class="grow clip" title=${text}>${text}</span>
        ${
          s.savedPictures
            ? nothing
            : button({ type: 'removeEdit', ref, part }, t('editor.removeEdit', { ref }), X, {
                disabled: s.frozen || s.busy || s.stale,
              })
        }
      </li>`
    return html`<div class="stack edits">
      <strong>${t('editor.edits')}</strong>
      <ul>
        ${edits.flatMap(({ ref, texts = [], styles, move }) => [
          ...texts.map(({ part, to }) => row(ref, part, t('editor.editedText', { value: to }))),
          ...(styles ? [row(ref, 'styles', cssText(styles))] : []),
          ...(move
            ? [
                row(
                  ref,
                  'move',
                  t('editor.editedPlace', { from: move.from + 1, to: move.to + 1, total: move.total }),
                ),
              ]
            : []),
        ])}
      </ul>
      <small>${t('editor.editsHint')}</small>
    </div>`
  }
  function insert(value: string) {
    return button({ type: 'insert', value }, t('editor.insert'), TextCursorInput, { disabled: !value })
  }
  function inspect(s: EditorState, checked: Row[]) {
    const { summary, spacing, rows } = s.analysis
    const insertAll = t('editor.insertAll')
    const subject = checked.find((r) => r.ref === s.activeRef) ?? checked[0]
    return html`<details>
        <summary>
          ${icon(ScanSearch)}${checked.length > 1 ? t('editor.comparison') : t('editor.inspector')}${icon(ChevronRight, 15)}
        </summary>
        <div class="stack">
          ${spacing ? html`<p class="small">${spacing}</p>` : nothing}
          ${
            rows.length
              ? html`<div class="table">
                  <table>
                    <thead>
                      <tr>
                        <th>${t('editor.property')}</th>
                        ${checked.map((r) => html`<th>@${r.ref}</th>`)}
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${rows.map(
                        (r) =>
                          html`<tr>
                            <th>${r.name}</th>
                            ${r.values.map((value) => html`<td>${value}</td>`)}
                            <td>
                              ${insert(r.name + ' — ' + r.values.map((v, i) => '@' + checked[i]?.ref + ' ' + v).join(', '))}
                            </td>
                          </tr>`,
                      )}
                    </tbody>
                  </table>
                </div>`
              : nothing
          }
          ${button({ type: 'insert', value: summary }, insertAll, TextCursorInput, { text: insertAll, cls: 'outline' })}
        </div>
      </details>
      ${
        subject && !s.savedPictures
          ? html`<details>
              <summary>
                ${icon(SlidersHorizontal)}${t('editor.styles')}
                <small>@${subject.ref}</small>${icon(ChevronRight, 15)}
              </summary>
              <div class="stack">
                <div>
                  ${repeat(
                    properties,
                    (property) => subject.ref + property,
                    (property) =>
                      html`<label class="row field">
                        <span class="grow">${property}</span>
                        <input
                          aria-label=${property}
                          class="grow"
                          .value=${s.styles[property] ?? ''}
                          placeholder=${subject.css?.[property] ?? '—'}
                          @change=${(e: Event) => emit({ type: 'inspectStyle', ref: subject.ref, property, value: target(e) })}
                        />
                      </label>`,
                  )}
                </div>
                <div class="row gap">
                  ${button({ type: 'resetStyles' }, t('editor.resetStyles'), RotateCcw, { text: t('editor.reset') })}
                  ${insert(
                    Object.entries(s.styles)
                      .map(([key, v]) => key + ': ' + v + ';')
                      .join('\n'),
                  )}
                </div>
              </div>
            </details>`
          : nothing
      }`
  }
  let reading: string | undefined
  const controls = audioControls((action) => {
    if (action.type === 'recordVoice') fileError = undefined
    send(action)
  })
  let fileError: FileProblem | undefined
  async function attach(read: Reading) {
    if (state.busy || state.readingFiles || reading) return
    const id = uuid()
    reading = id
    fileError = undefined
    emit({ type: 'readFiles', id, panel: nativePanel })
    const room = { files: MAX_FILES - state.files.length, recordings: roomForRecordings(state) }
    const { value, problem } = await read(room)
    if (reading !== id) return
    reading = undefined
    fileError = problem
    emit({ type: 'attachFiles', id, value })
  }
  function pick({ target }: Event) {
    const input = target as HTMLInputElement
    const list = [...(input.files ?? [])]
    input.value = ''
    if (list.length) void attach((room) => readFiles(list, room))
  }
  function paste(event: ClipboardEvent) {
    const read = pasted(event.clipboardData)
    if (!read) return
    event.preventDefault()
    event.stopPropagation()
    void attach(read)
  }
  function attachment(s: EditorState) {
    if (!showsAttachments(s, nativePanel) || (collapsed && !s.nearby)) return nothing
    const loading = !!s.readingFiles || !!reading
    controls.update(s, {
      disabled: s.busy || loading,
      error: fileError,
      file: html`<input
          hidden
          multiple
          type="file"
          id="files"
          accept=".png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.webm"
          @change=${pick}
        />
        <button
          data-action="attachFiles"
          aria-label=${t('editor.attachFiles')}
          title=${t('editor.attachFiles') + ' · ' + t('editor.fileHint')}
          ?disabled=${s.busy || loading}
          @click=${() => root.querySelector<HTMLInputElement>('#files')?.click()}
        >
          ${icon(Paperclip)}<span>${t(loading ? 'editor.fileLoading' : 'editor.file')}</span>
        </button>`,
    })
    return controls.element
  }
  const attached = (s: EditorState) => attachedFiles(s, (index) => send({ type: 'removeFile', index }))
  function field(s: EditorState) {
    return html`<textarea
      id="comment"
      ?readonly=${s.busy}
      aria-label=${t('editor.note')}
      placeholder=${s.moments.length ? t('editor.momentPrompt', { number: s.at + 1 }) : t('editor.prompt')}
      rows=${s.nearby ? 2 : 3}
      .value=${live(s.comment)}
      @pointerdown=${() => (handed = false)}
      @input=${(e: Event) => {
        handed = false
        emit({ type: 'comment', value: target(e) })
      }}
      @paste=${paste}
    ></textarea>`
  }
  // The bubble follows its element under the pointer, so it must not stop the page there.
  function wheel(e: WheelEvent) {
    const own = [e.target, e.currentTarget].some((el) => el instanceof Element && takes(el, delta(e)))
    if (own || e.ctrlKey || state.frozen) return
    const layer = document.querySelector('pinpeck-layer')
    if (layer) scrollUnder(e, layer, false)
  }
  function openPicture(view: View, popup: boolean) {
    pictureTrigger = { view, popup }
    send({ type: 'openPicture', value: view })
  }
  function composer(s: EditorState, disabled: boolean) {
    const label = t(s.conflict ? 'editor.saveCopy' : 'editor.save')
    return html`<aside
      class="composer stack"
      tabindex="-1"
      aria-label=${t('editor.note')}
      @keydown=${key}
      @wheel=${wheel}
    >
      <div class="row comment-bar">
        ${mover.handle(undefined, s.moments.length ? t('editor.openMoment', { number: s.at + 1 }) : undefined)}
        ${button({ type: 'dockComment' }, t('editor.dockComment'), X)}
      </div>
      <div class="entry">
        ${field(s)} ${attached(s)}
        <div class="row">
          <div class="grow">${attachment(s)}</div>
          <button
            class="primary icon-button"
            data-action="sendComment"
            aria-label=${label}
            title=${withShortcut(label, s.conflict ? undefined : shortcuts.save)}
            ?disabled=${disabled}
            @click=${() => send({ type: s.conflict ? 'saveCopy' : 'save' })}
          >
            ${icon(ArrowUp)}
          </button>
        </div>
      </div>
      ${pictures(s, true, footprint, openPicture)}
    </aside>`
  }
  /** What is missing when there is something to save but the button is off. */
  function missing(s: EditorState) {
    if (s.canSave || s.busy || s.stale || s.draftStatus || s.markupOpen) return
    if (!hasContent({ ...s, comment: s.comment.trim() }) && !s.voice && !s.bounds && !s.moments.length) return
    if (s.voice) return t('editor.saveAfterVoice')
    if (s.awaiting) return t('editor.saveAfterMoment', { number: s.at + 1 })
    if (!s.bounds) return t('editor.saveNeedsPlace')
    if (s.shot !== 'off' && !s.status && !s.pendingViews.length && !s.thumbnails.length)
      return t('editor.saveNeedsShot')
  }
  function edit(s: EditorState) {
    const checked = s.rows.filter((r) => r.checked)
    return html`${s.savedPictures || s.awaiting ? nothing : tools(s)}
      <section class="stack compose">
        <div class="row draft-label">
          <label for="comment"
            ><strong>${s.editing ? t('editor.editNote') : t('editor.newNote')}</strong></label
          >
          <small
            >${s.bounds ? Math.round(s.bounds.w) + ' × ' + Math.round(s.bounds.h) + ' px' : t('editor.noSelection')}</small
          >
          ${
            s.draftStatus === 'loading' && (hasContent(s) || s.bounds || s.editing)
              ? html`<span class="draft-loading">${t('editor.previousDraft')}</span>`
              : nothing
          }
          ${
            s.draftStatus !== 'unavailable' &&
            (hasContent(s) || s.voice || s.bounds || s.editing || s.moments.length)
              ? button({ type: 'discard' }, t('editor.discard'), Eraser, {
                  cls: 'danger',
                  disabled: s.busy || !!s.draftStatus,
                })
              : nothing
          }
        </div>
        ${s.reply ? answer(s.reply) : nothing} ${moments(s, button, send)}
        ${s.nearby ? nothing : html`<div class="entry">${field(s)}${attached(s)}${attachment(s)}</div>`}
      </section>
      ${s.awaiting ? nothing : captured(s, checked)}`
  }
  function captured(s: EditorState, checked: Row[]) {
    const resumeShots = t('editor.resumeShots') + ' · ' + t(shots[s.preferences.shots])
    return html`<section class="stack captures" aria-busy=${!!s.pendingViews.length}>
        ${shotChoice(s.shot, false, s.savedPictures)}
        ${s.savedPictures ? html`<small>${t('editor.savedTargets')}</small>` : nothing}
        ${
          (s.paused || s.retake) && !s.stale
            ? button({ type: 'shot', value: s.preferences.shots }, resumeShots, Image, {
                cls: 'outline',
                text: resumeShots,
              })
            : nothing
        }
        ${
          s.shot !== 'off' && s.shot !== 'screen' && s.canExpand && !s.savedPictures
            ? html`<label
                class="row gap"
                title=${t('editor.wholeHint')}
                @pointerenter=${() => footprint(true)}
                @pointerleave=${() => footprint(false)}
              >
                ${t('editor.whole')}
                <input
                  type="checkbox"
                  role="switch"
                  data-action="whole"
                  .checked=${live(s.whole)}
                  @change=${(e: Event) => emit({ type: 'whole', value: (e.target as HTMLInputElement).checked })}
                />
              </label>`
            : nothing
        }
        ${pictures(s, false, footprint, openPicture)}
        ${s.masked.length ? html`<small role="note" data-masked>${t('editor.maskedElements', { refs: s.masked.map((ref) => '@' + ref).join(', ') })}</small>` : nothing}
        ${firstMoment(s, button)}
      </section>
      <section class="details">
        ${s.edits?.length ? changes(s, s.edits) : nothing} ${differences(s)}
        ${s.rows.length ? tree(s, checked) : nothing}
        ${
          checked.length
            ? inspect(s, checked)
            : s.bounds
              ? html`<div class="row">
                  <p class="grow small">${s.analysis.summary}</p>
                  ${insert(s.analysis.summary)}
                </div>`
              : nothing
        }
        ${
          s.preview
            ? html`<details data-preview>
                <summary>${icon(FileText)}${t('editor.noteText')}${icon(ChevronRight, 15)}</summary>
                <pre>${s.preview}</pre>
                ${button({ type: 'copy' }, t('editor.copy'), Copy, { text: t('editor.copy') })}
              </details>`
            : nothing
        }
      </section>`
  }
  function update(s: EditorState) {
    // Keep the last view inert until the destination draft is ready. This
    // snapshot is for display only and never feeds the new page's draft.
    if (s.draftStatus === 'loading' && state && !state.markupOpen && state.draftStatus !== 'unavailable')
      s = { ...state, draftStatus: 'loading' }
    const focused = root.activeElement
    const first = !state
    const changed = !first && s.placement !== state.placement
    const returning = state?.markupOpen && !s.markupOpen
    const focusRequested = s.focusRequest && s.focusRequest !== state?.focusRequest
    if (
      !s.bounds ||
      s.page !== state?.page ||
      s.selectionId !== state?.selectionId ||
      (s.mode === 'edit' && !s.nearby && !s.markupOpen && !s.interacting)
    )
      mover.reset()

    if (changed || s.draftStatus === 'unavailable') collapsed = false
    const visible = showsAttachments(s, nativePanel)
    if (first && nativePanel && s.readingFiles?.panel) emit({ type: 'attachFiles', id: s.readingFiles.id })
    if (!visible || s.busy || s.page !== state?.page) {
      reading = undefined
      fileError = undefined
    }
    if (!visible || (collapsed && !s.nearby)) controls.hide()
    state = { ...s }
    if (s.clipboard && s.clipboard.request === copying) {
      copying = undefined
      void writeClipboard(s.clipboard).then((ok) => emit({ type: 'copied', ok }))
    }
    const disabled = s.busy || !s.canSave || !!reading
    const pageOnly = s.placement === 'panel' && !nativePanel
    const hint = missing(s)
    const stale = s.stale && s.mode === 'edit'
    // Under the tools: a message that comes and goes must not move them from under the pointer.
    const notice =
      !stale &&
      (s.status || (s.away && s.mode === 'edit' && t('editor.away')) || (s.updated && t('editor.updated')))
    if (s.mode !== 'list') order.clear()
    const checked = !s.savedPictures && s.rows.some((r) => r.checked)
    const main = root.querySelector('main')
    if (main && root.querySelector('.note')) listTop = main.scrollTop
    const listOpened = s.mode === 'list' && !root.querySelector('.note')
    render(
      html`<style>${theme}</style>
        <article
          ?hidden=${pageOnly}
          class=${s.placement + (collapsed ? ' collapsed' : '')}
          aria-label="Pinpeck"
          lang=${s.preferences.language}
          @keydown=${key}
        >
          ${
            s.markupOpen
              ? html`<div class="markup row gap">
                  <strong>${t('editor.screenshotEditor')}</strong>
                  ${button({ type: 'closePicture' }, t('editor.back'), ArrowLeft, { text: t('editor.back'), cls: 'outline' })}
                </div>`
              : nothing
          }
          ${
            s.draftStatus === 'unavailable'
              ? html`<div role="alert" class="notice warning row gap">
                  ${icon(CircleAlert)}<span class="grow">${t('editor.draftUnavailable')}</span>
                  ${button({ type: 'retry' }, t('editor.readAgain'), RefreshCw, { text: t('editor.readAgain') })}
                  ${button({ type: 'close' }, t('editor.close'), X)}
                </div>`
              : nothing
          }
          <div
            class="workspace"
            ?inert=${s.markupOpen || !!s.draftStatus}
            aria-busy=${s.draftStatus === 'loading'}
          >
            ${navigation(s)}
            ${
              stale
                ? html`<div role="status" class="notice warning row">
                    ${icon(CircleAlert)}<span class="grow"
                      >${t(s.shot === 'off' ? 'editor.stale' : 'editor.staleShots')}</span
                    >
                    ${button({ type: 'refresh' }, t('editor.reselect'), RefreshCw, { text: t('editor.reselect'), cls: 'outline' })}
                  </div>`
                : nothing
            }
            <main>
              ${pageOnly ? nothing : s.mode === 'edit' ? edit(s) : s.mode === 'list' ? list(s) : settings(s)}
            </main>
            ${notice ? html`<div role="status" class="notice">${notice}</div>` : nothing}
            ${
              s.mode === 'edit'
                ? html`${hint ? html`<p class="hint small" role="note" data-missing>${hint}</p>` : nothing}
                    <footer>
                      ${button({ type: 'copy' }, t('editor.copyNote'), Copy, { cls: 'outline', disabled: !s.preview })}
                      ${button({ type: 'copyFigma' }, t(checked ? 'editor.copyFigma' : 'editor.copyFigmaEmpty'), figmaIcon, { cls: 'outline', disabled: !checked || s.busy || s.stale })}
                      ${button({ type: s.conflict ? 'saveCopy' : 'save' }, t(s.conflict ? 'editor.saveCopy' : 'editor.save'), Save, { disabled, shortcut: s.conflict ? undefined : shortcuts.save, text: s.busy && !s.capturingAnimation ? t('editor.saving') : t(s.conflict ? 'editor.saveCopy' : 'editor.save'), cls: 'primary grow' })}
                    </footer>`
                : nothing
            }
          </div>
        </article>
        ${s.nearby && !nativePanel ? composer(s, disabled) : nothing}`,
      root,
    )

    if (listOpened && s.notes.length) root.querySelector('main')!.scrollTop = listTop
    if (focused instanceof HTMLButtonElement && focused.disabled) {
      const action = focused.dataset.action
      if (action === 'clearSelection' || action === 'undo' || action === 'redo') {
        const next = action === 'undo' ? 'redo' : 'undo'
        root.querySelector<HTMLButtonElement>(`[data-action=${next}]:enabled`)?.focus({ preventScroll: true })
      }
    }
    if (first) {
      if (s.preferences.floatPosition) position = { ...s.preferences.floatPosition }
      observer.observe(card())
      place()
    }
    if (changed) {
      card().style.left = ''
      card().style.top = ''
      place()
    }
    const next = root.querySelector('aside')
    if (popup !== next) {
      if (popup) observer.unobserve(popup)
      popup = next
      if (popup) observer.observe(popup)
    }
    if (popup) place()
    if (focusRequested && s.mode === 'edit' && !s.draftStatus) {
      focusComment()
      handed = true
    }
    if (!returning && !pictureTrigger) return
    const pictureFallback =
      pictureTrigger?.popup && popup ? popup : root.querySelector<HTMLSelectElement>('#shot')
    if (returning) {
      root.addEventListener('mousedown', finishStudioClick, true)
      root.addEventListener('click', finishStudioClick, true)
      pictureFallback?.focus({ preventScroll: true })
    }
    if (pictureTrigger && !s.markupOpen && !s.pendingViews.length) {
      if (pictureFallback && root.activeElement === pictureFallback) {
        const scope = pictureFallback === popup ? popup : card()
        scope.querySelector<HTMLButtonElement>(`.picture[data-value=${pictureTrigger.view}]`)?.focus()
      }
      pictureTrigger = undefined
    }
  }
  function destroy() {
    reading = undefined
    controls.destroy()
    speech.destroy()
    stopClickGuard()
    observer.disconnect()
    window.removeEventListener('resize', resized)
    window.removeEventListener('pointermove', letThrough, true)
    window.removeEventListener('keyup', letThrough, true)
    window.removeEventListener('blur', letThrough)
    render(nothing, root)
  }
  return {
    update,
    destroy,
    focusComment,
    /** The field has the focus from a click on the page and is still empty. */
    get untouched() {
      return handed && !state.comment && !!comment()?.matches(':focus')
    },
    get collapsed() {
      return collapsed
    },
  }
}
