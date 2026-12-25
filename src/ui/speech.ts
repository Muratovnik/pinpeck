import { html, nothing, render } from 'lit'
import { live } from 'lit/directives/live.js'
import { RotateCcw, Trash2 } from 'lucide'
import { t } from '#src/locale/index.ts'
import { MODEL_MEGABYTES, speechState, type Speech, type SpeechAction } from '#src/model/speech.ts'
import { icon } from '#src/ui/icons.ts'

/** Follows the state in the storage: the background worker loads the model for all pages at once. */
export function watchSpeech(changed: () => void) {
  let state: Speech = { on: false }
  async function read() {
    try {
      state = await speechState()
      changed()
    } catch {
      /* The extension may have been reloaded. */
    }
  }
  function onStorage(changes: Record<string, chrome.storage.StorageChange>) {
    if ('speech' in changes) void read()
  }
  const { onChanged } = chrome.storage.local
  onChanged.addListener(onStorage)
  void read()
  return {
    get state() {
      return state
    },
    destroy: () => onChanged.removeListener(onStorage),
  }
}

/** The choice to have recordings written down. Nothing is downloaded before it. */
export function speechSettings(send: (value: SpeechAction) => void) {
  const element = document.createElement('section')
  element.className = 'stack settings'
  const speech = watchSpeech(update)

  function update() {
    const { on, model, done = 0 } = speech.state
    const megabytes = Math.min(MODEL_MEGABYTES, Math.floor(done / 1e6))
    const loaded = t('editor.speechLoading', { done: megabytes, total: MODEL_MEGABYTES })
    render(
      html`<strong>${t('editor.voiceNotes')}</strong>
        <label>
          ${t('editor.speech')}
          <input
            type="checkbox"
            role="switch"
            id="speech"
            aria-describedby="speech-hint"
            .checked=${live(on)}
            @change=${(e: Event) => send((e.currentTarget as HTMLInputElement).checked ? 'on' : 'off')}
          />
        </label>
        <small id="speech-hint"
          >${t(model === 'ready' ? 'editor.speechReady' : 'editor.speechHint', { size: MODEL_MEGABYTES })}</small
        >
        ${
          model === 'loading'
            ? html`<progress max=${MODEL_MEGABYTES} value=${megabytes} aria-label=${loaded}></progress>
                <small>${loaded}</small>`
            : nothing
        }
        ${
          on && model === 'failed'
            ? html`<small role="alert">${t('editor.speechFailed')}</small>
                <button type="button" class="outline" data-action="speechRetry" @click=${() => send('retry')}>
                  ${icon(RotateCcw)}${t('editor.speechRetry')}
                </button>`
            : nothing
        }
        ${
          !on && model === 'ready'
            ? html`<button
                type="button"
                class="outline"
                data-action="speechRemove"
                @click=${() => send('remove')}
              >
                ${icon(Trash2)}${t('editor.speechRemove', { size: MODEL_MEGABYTES })}
              </button>`
            : nothing
        }`,
      element,
    )
  }
  return { element, update, destroy: speech.destroy }
}
