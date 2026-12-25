import { html, nothing, render } from 'lit'
import { Trash2 } from 'lucide'
import { commentMove } from '#src/ui/move.ts'
import { withinViewport } from '#src/ui/position.ts'
import { icon } from '#src/ui/icons.ts'
import { audioControls } from '#src/ui/audio.ts'
import { recording, type VoiceState } from '#src/voice/recording.ts'
import type { spokenWords } from '#src/voice/words.ts'
import { t } from '#src/locale/index.ts'
import { asRecordings, recordingsOf } from '#src/model/audio.ts'
import { clipKey, type Words } from '#src/model/words.ts'
import type { Mark } from '#src/studio/model.ts'
import type { View } from '#src/model/note.ts'

export function commentDialog(root: ShadowRoot, words: ReturnType<typeof spokenWords>) {
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby', 'pin-title')
  root.append(dialog)
  // The second click of a double one lands beside the dialog and would take the focus from its field.
  dialog.addEventListener('mousedown', (event) => {
    if (event.target === dialog) event.preventDefault()
  })
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.isComposing &&
      event.target instanceof HTMLTextAreaElement
    ) {
      event.preventDefault()
      event.target.form!.requestSubmit()
    }
  })
  return {
    close: () => dialog.close(),
    open(
      mark: Mark,
      anchor: () => { x: number; y: number },
      view: View,
      paired: boolean,
      apply: (next: Mark | null) => void,
    ) {
      const state: VoiceState = { recordings: recordingsOf(mark), spoken: words.all }
      const editing = !!(mark.text || state.recordings.length)
      const mover = commentMove(() => dialog, place)
      const voice = recording(state, words, refresh)
      const unlisten = words.listen(refresh)
      // They count once the comment is applied.
      const corrected: Words = {}
      const controls = audioControls((action) => {
        if (action.type === 'recordVoice') return void voice.start()
        if (action.type === 'pauseVoice') return voice.pause()
        if (action.type === 'words') {
          corrected[action.key] = action.value
          return refresh()
        }
        if (action.type === 'writeWords') {
          const clip = state.recordings[action.index]
          delete corrected[clipKey(clip)]
          return words.write(clip)
        }
        if (action.type === 'removeAudio') {
          state.recordings = state.recordings.filter((_, i) => i !== action.index)
          refresh()
          return
        }
        voice.finish(action.type === 'cancelVoice')
      })
      function canSubmit() {
        return !state.voice && (state.recordings.length || field.value.trim())
      }
      function validate() {
        dialog.querySelector('button[type=submit]')!.toggleAttribute('disabled', !canSubmit())
      }
      function refresh() {
        const own = Object.entries(corrected).map(([key, text]) => [key, { text }])
        state.spoken = { ...words.all, ...Object.fromEntries(own) }
        controls.update(state)
        validate()
      }
      function escape(event: Event) {
        if (!state.voice) return
        event.preventDefault()
        voice.finish(true)
      }
      function submit(event: SubmitEvent) {
        event.preventDefault()
        if (!canSubmit()) return
        dialog.close()
        for (const [key, text] of Object.entries(corrected)) words.edit(key, text)
        apply({
          ...mark,
          // The caller merges this into the old comment, so what was removed is named as well.
          audio: undefined,
          moreAudio: undefined,
          ...asRecordings(state.recordings),
          text: field.value.trim(),
          scope: paired ? (both?.checked ? 'both' : view) : mark.scope,
        })
      }
      render(
        html` <form @submit=${submit}>
          ${mover.handle(mark.number)}
          <div class="entry">
            <textarea
              rows="3"
              autofocus
              aria-labelledby="pin-title"
              placeholder=${t('editor.prompt')}
              @input=${validate}
            ></textarea>
            ${controls.element}
          </div>
          ${paired ? html`<label><input type="checkbox" />${t('studio.both')}</label>` : nothing}
          <div class="row">
            ${
              editing
                ? html`<button
                    type="button"
                    class="danger icon-button"
                    aria-label=${t('studio.delete')}
                    title=${t('studio.delete')}
                    @click=${() => {
                      dialog.close()
                      apply(null)
                    }}
                  >
                    ${icon(Trash2)}
                  </button>`
                : nothing
            }
            <button type="button" @click=${() => dialog.close()}>${t('studio.dismiss')}</button>
            <button type="submit" class="primary">
              ${editing ? t('studio.apply') : t('studio.addComment')}
            </button>
          </div>
        </form>`,
        dialog,
      )
      const field = dialog.querySelector('textarea')!
      field.value = mark.text ?? ''
      field.style.height = ''
      const both = dialog.querySelector<HTMLInputElement>('input[type=checkbox]')
      if (both) both.checked = mark.scope === 'both'
      refresh()
      dialog.addEventListener('cancel', escape)
      dialog.showModal()
      function place() {
        const { x, y } = anchor()
        const { width, height } = dialog.getBoundingClientRect()
        const left = x + 36 + width <= innerWidth - 8 ? x + 36 : x - width - 36
        const point = withinViewport(mover.position ?? { x: left, y: y - 42 }, width, height, {
          x: 0,
          y: 0,
          w: innerWidth,
          h: innerHeight,
        })
        dialog.style.left = point.x + 'px'
        dialog.style.top = point.y + 'px'
      }
      const observer = new ResizeObserver(place)
      observer.observe(dialog)
      observer.observe(root.querySelector('main')!)
      dialog.addEventListener(
        'close',
        () => {
          observer.disconnect()
          dialog.removeEventListener('cancel', escape)
          unlisten()
          voice.destroy()
          controls.destroy()
        },
        { once: true },
      )
      place()
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    },
  }
}
