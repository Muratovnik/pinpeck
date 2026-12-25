import { html, nothing } from 'lit'
import { PenLine } from 'lucide'
import type { EditorState } from '#src/editor/state.ts'
import { t } from '#src/locale/index.ts'
import type { Shots, View } from '#src/model/note.ts'
import { icon } from '#src/ui/icons.ts'

export const shots = {
  pair: 'editor.both',
  close: 'editor.detail',
  screen: 'editor.viewport',
  off: 'editor.off',
} as const satisfies Record<Shots, string>

export function pictures(
  s: EditorState,
  popup: boolean,
  footprint: (visible: boolean, view?: View) => void,
  open: (view: View, popup: boolean) => void,
) {
  const loading = !!s.pendingViews.length
  const slots = loading ? s.pendingViews : s.thumbnails.map((p) => p.view)
  if (!slots.length) return nothing
  return html`<div class="pictures" aria-busy=${loading}>
    ${slots.map((view) => {
      const label = t(shots[view])
      const p = s.thumbnails.find((p) => p.view === view)
      const caption = html`<span class="caption"
        ><span>${label}</span> <small>${p ? p.width + '×' + p.height : '…'}</small>${icon(PenLine, 14)}</span
      >`
      if (!p)
        return html`<div
          class="picture skeleton"
          role="status"
          aria-label=${label + ' · ' + t('editor.preparing')}
        >
          <span class="thumbnail"></span>${caption}
        </div>`
      const title = t('editor.annotate', { view: label })
      return html`<button
        class="picture"
        data-action=${popup ? 'previewPicture' : 'openPicture'}
        data-value=${view}
        aria-label=${title}
        title=${title + ' · ' + p.width + '×' + p.height + ' px'}
        @pointerenter=${() => footprint(true, view)}
        @pointerleave=${() => footprint(false)}
        @click=${() => open(view, popup)}
        ?disabled=${loading || !!s.voice}
      >
        <img class="thumbnail" src=${p.url} alt="" />${caption}
      </button>`
    })}
  </div>`
}
