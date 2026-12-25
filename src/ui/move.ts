import { html, nothing } from 'lit'
import { GripHorizontal } from 'lucide'
import { icon } from '#src/ui/icons.ts'
import { t } from '#src/locale/index.ts'
import { selectionArrow } from '#src/ui/shortcuts.ts'
import type { Box } from '#src/model/geometry.ts'

type Position = Pick<Box, 'x' | 'y'>

// Capture only the title strip. Keep the current text selection and keyboard focus.
export function startMove(
  e: PointerEvent,
  box: HTMLElement,
  move: (point: Position) => void,
  commit?: () => void,
) {
  if (!e.isPrimary || e.button !== 0) return
  const handle = e.currentTarget as HTMLElement
  const rect = box.getBoundingClientRect()
  const x = e.clientX - rect.x
  const y = e.clientY - rect.y
  const events = new AbortController()
  const { signal } = events
  e.preventDefault()
  handle.setPointerCapture(e.pointerId)
  handle.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId === e.pointerId) move({ x: event.clientX - x, y: event.clientY - y })
    },
    { signal },
  )
  handle.addEventListener(
    'lostpointercapture',
    (event) => {
      if (event.pointerId !== e.pointerId) return
      events.abort()
      commit?.()
    },
    { signal },
  )
}

export function commentMove(target: () => HTMLElement | null, place: () => void) {
  let manual: Position | undefined
  function move(point?: Position) {
    manual = point
    place()
  }
  function start(e: PointerEvent) {
    const box = target()
    if (box) startMove(e, box, move)
  }
  function key(e: KeyboardEvent) {
    const delta = selectionArrow(e)
    const box = target()
    if (!delta || !box) return
    e.preventDefault()
    e.stopPropagation()
    const { x, y } = box.getBoundingClientRect()
    move({ x: x + delta.dx, y: y + delta.dy })
  }
  return {
    reset() {
      manual = undefined
    },
    get position() {
      return manual
    },
    handle(number?: number, title = t('studio.comment') + (number === undefined ? '' : ' #' + number)) {
      return html`<button
        type="button"
        class="comment-grip"
        title=${t('editor.moveComment')}
        @pointerdown=${start}
        @keydown=${key}
        @click=${(e: MouseEvent) => {
          if (!e.detail || e.detail === 2) move()
        }}
      >
        ${icon(GripHorizontal, 18)}
        <strong id=${number === undefined ? nothing : 'pin-title'}>${title}</strong>
      </button>`
    },
  }
}
