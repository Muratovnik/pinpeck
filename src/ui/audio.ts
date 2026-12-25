import { html, nothing, render, type TemplateResult } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import { live } from 'lit/directives/live.js'
import { Captions, ChevronDown, Mic, Pause, Square, X } from 'lucide'
import { chooseMicrophone, preferredMicrophone, VOICE_SECONDS } from '#src/voice/client.ts'
import { t } from '#src/locale/index.ts'
import type { AudioClip } from '#src/model/audio.ts'
import { writes } from '#src/model/speech.ts'
import { clipKey, MAX_WORDS } from '#src/model/words.ts'
import { roomForRecordings, type VoiceState } from '#src/voice/recording.ts'
import { icon } from '#src/ui/icons.ts'
import { clock, player } from '#src/ui/player.ts'
import { watchSpeech } from '#src/ui/speech.ts'
import type { FileProblem } from '#src/ui/files.ts'

type Action =
  | { type: 'recordVoice' | 'pauseVoice' | 'stopVoice' | 'cancelVoice' }
  | { type: 'removeAudio' | 'writeWords'; index: number }
  | { type: 'words'; key: string; value: string }
type Options = { disabled?: boolean; file?: TemplateResult; error?: FileProblem }
type Player = ReturnType<typeof player>

export function audioControls(send: (action: Action) => void) {
  const element = document.createElement('div')
  element.className = 'audio-controls'
  let players: Player[] = []
  let timer: number | undefined
  let choosing = false
  let source = ''
  let sourceError = false
  let state: VoiceState = { recordings: [], spoken: {} }
  let options: Options = {}
  let hidden = true
  const speech = watchSpeech(() => {
    if (!hidden) update(state, options)
  })
  // The editor changes its state in place, so the last voice shown is kept apart.
  let shown: VoiceState['voice']

  async function microphone() {
    try {
      source = await preferredMicrophone()
      if (!hidden) update(state, options)
    } catch {
      /* The extension may have been reloaded. */
    }
  }
  function onStorage(changes: Record<string, chrome.storage.StorageChange>) {
    if ('microphone' in changes) void microphone()
  }
  async function choose(event: MouseEvent) {
    if (!event.isTrusted || choosing) return
    choosing = true
    sourceError = false
    update(state, options)
    try {
      await chooseMicrophone()
    } catch {
      sourceError = true
    } finally {
      choosing = false
      if (!hidden) update(state, options)
    }
  }
  function showTime() {
    const target = element.querySelector('[role=timer]')
    if (!target || typeof state.voice !== 'object') return
    const { started, paused = Date.now() } = state.voice
    const elapsed = Math.max(0, (paused - started) / 1000)
    target.textContent = clock(Math.min(elapsed, VOICE_SECONDS)) + ' / ' + clock(VOICE_SECONDS)
  }

  /** The panel gets new copies of the same recordings, so they are told apart by content. */
  function show(recordings: AudioClip[]) {
    const old = new Set(players)
    players = recordings.map((clip) => {
      const known = [...old].find((p) => p.clip.data === clip.data && p.clip.mimeType === clip.mimeType)
      if (known) {
        old.delete(known)
        known.update()
        return known
      }
      const next: Player = player(clip, () => {
        for (const other of players) if (other !== next) other.pause()
      })
      return next
    })
    for (const gone of old) gone.destroy()
  }

  function voiceRow(voice: NonNullable<VoiceState['voice']>) {
    const paused = typeof voice === 'object' && !!voice.paused
    const pauseLabel = t(paused ? 'editor.resumeVoice' : 'editor.pauseVoice')
    return html`<div class="row voice" tabindex="-1">
      ${
        typeof voice === 'string'
          ? html`<span class="grow" role="status"
              >${t(voice === 'requesting' ? 'editor.voicePermission' : 'editor.audioLoading')}</span
            >`
          : html`<span class="grow row"
                ><span class="record-dot" ?data-paused=${paused}></span>
                <span role="timer" aria-label=${t('editor.voiceTime')}></span
              ></span>
              <button
                type="button"
                class="icon-button"
                data-action="pauseVoice"
                ?data-paused=${paused}
                aria-label=${pauseLabel}
                title=${pauseLabel}
                @click=${() => send({ type: 'pauseVoice' })}
              >
                ${icon(paused ? Mic : Pause)}
              </button>
              <button
                type="button"
                class="outline"
                data-action="stopVoice"
                @click=${() => send({ type: 'stopVoice' })}
              >
                ${icon(Square)}${t('editor.stopVoice')}
              </button>`
      }
      <button
        type="button"
        class="icon-button"
        data-action="cancelVoice"
        aria-label=${t('editor.cancelVoice')}
        title=${t('editor.cancelVoice') + ' · Esc'}
        ?disabled=${voice === 'stopping'}
        @click=${() => send({ type: 'cancelVoice' })}
      >
        ${icon(X)}
      </button>
    </div>`
  }
  /** The end of what was said stays in view. The model starts with the first recording. */
  function heardText() {
    if (typeof state.voice !== 'object' || !writes(speech.state)) return nothing
    const { heard } = state
    return html`<p class="heard" ?data-waiting=${!heard}>${heard || t('editor.speechStarting')}</p>`
  }
  /** What was said in one recording. It can be corrected once the last words have come. */
  function text(clip: AudioClip, index: number, disabled?: boolean) {
    const key = clipKey(clip)
    const spoken = state.spoken[key]
    if (!spoken) return nothing
    const writing = spoken.state === 'writing'
    return html`<textarea
        class="words"
        rows="1"
        maxlength=${MAX_WORDS}
        aria-label=${t('editor.words', { number: index + 1 })}
        aria-busy=${String(writing)}
        placeholder=${t(writing ? 'editor.writing' : 'editor.noWords')}
        ?readonly=${disabled || writing}
        .value=${live(spoken.text)}
        @input=${(e: Event) => send({ type: 'words', key, value: (e.target as HTMLTextAreaElement).value })}
      ></textarea>
      ${spoken.state === 'failed' ? html`<small role="alert">${t('editor.wordsFailed')}</small>` : nothing}`
  }
  function writeButton(clip: AudioClip, index: number, disabled?: boolean) {
    const spoken = state.spoken[clipKey(clip)]
    if (!writes(speech.state) || (spoken && spoken.state !== 'failed')) return nothing
    const label = t('editor.writeWords', { number: index + 1 })
    return html`<button
      type="button"
      class="icon-button"
      data-action="writeWords"
      ?disabled=${disabled}
      aria-label=${label}
      title=${label}
      @click=${() => send({ type: 'writeWords', index })}
    >
      ${icon(Captions)}
    </button>`
  }
  function recordButtons(disabled?: boolean) {
    const label = t('editor.source') + ' · ' + (source || t('editor.defaultMic'))
    return html`<div class="row record">
      <button
        type="button"
        data-action="recordVoice"
        ?disabled=${disabled || choosing}
        @click=${(event: MouseEvent) => {
          if (event.isTrusted) {
            sourceError = false
            send({ type: 'recordVoice' })
          }
        }}
      >
        ${icon(Mic)}${t(players.length ? 'editor.recordMore' : 'editor.recordVoice')}
      </button>
      <button
        type="button"
        class="icon-button"
        data-action="chooseMicrophone"
        aria-label=${label}
        title=${label}
        ?disabled=${disabled || choosing}
        @click=${choose}
      >
        ${icon(ChevronDown)}
      </button>
    </div>`
  }
  function recordingList(disabled?: boolean) {
    return html`<ul class="recordings" aria-label=${t('editor.recordings')}>
      ${repeat(
        players,
        (item) => item,
        (item, index) => {
          const label = t('editor.removeAudio', { number: index + 1 })
          return html`<li>
            <div class="row">
              ${item.element} ${writeButton(item.clip, index, disabled)}
              <button
                type="button"
                class="icon-button"
                data-action="removeAudio"
                ?disabled=${disabled}
                aria-label=${label}
                title=${label}
                @click=${() => send({ type: 'removeAudio', index })}
              >
                ${icon(X)}
              </button>
            </div>
            ${text(item.clip, index, disabled)}
          </li>`
        },
      )}
    </ul>`
  }
  function content({ voice, voiceError }: VoiceState, { disabled, file, error }: Options) {
    const issue =
      error ?? (sourceError ? 'editor.sourceFailed' : voiceError && (`editor.${voiceError}` as const))
    return html`${players.length ? recordingList(disabled) : nothing}
    ${issue && !voice ? html`<small role="alert">${t(issue)}</small>` : nothing}
    ${
      voice
        ? html`${voiceRow(voice)}${heardText()}`
        : html`<div class="row attachment">
            ${roomForRecordings(state) > 0 ? recordButtons(disabled) : nothing} ${file ?? nothing}
          </div>`
    }`
  }
  function stopClock() {
    clearInterval(timer)
    timer = undefined
  }
  function update(next: VoiceState, opts: Options = {}) {
    hidden = false
    const root = element.getRootNode()
    const focus = root instanceof ShadowRoot ? root.activeElement : null
    const hadFocus = focus?.closest('.voice, [data-action=recordVoice], [data-action=removeAudio]')
    const before = shown
    const count = players.length
    const { voice, recordings } = next
    shown = voice
    state = next
    options = opts
    show(recordings)
    // The microphone would hear them.
    if (voice && !before) for (const item of players) item.pause()
    render(content(state, opts), element)
    const heard = element.querySelector('.heard')
    if (heard) heard.scrollTop = heard.scrollHeight
    showTime()
    if (typeof voice === 'object' && !voice.paused) timer ??= window.setInterval(showTime, 250)
    else stopClock()
    if (!focus || !hadFocus) return
    const lost =
      !focus.isConnected ||
      focus.matches(':disabled') ||
      (typeof before !== 'object' && focus.matches('.voice'))
    if (!lost) return
    const last = [...element.querySelectorAll<HTMLElement>('[data-action=playAudio]')].at(-1)
    const recorded = !voice && before && recordings.length > count
    const control = typeof voice === 'string' ? '.voice' : `[data-action=${voice ? 'stop' : 'record'}Voice]`
    const target = recorded ? last : (element.querySelector<HTMLElement>(control) ?? last)
    target?.focus({ preventScroll: true })
  }
  const changes = chrome.storage.local.onChanged
  function hide() {
    if (hidden) return
    hidden = true
    stopClock()
    shown = undefined
    state = { recordings: [], spoken: {} }
    options = {}
    show([])
    render(nothing, element)
  }
  changes.addListener(onStorage)
  void microphone()
  return {
    element,
    update,
    hide,
    destroy() {
      changes.removeListener(onStorage)
      speech.destroy()
      hide()
    },
  }
}
