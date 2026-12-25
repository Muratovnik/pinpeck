import WaveSurfer from 'wavesurfer.js'
import { html, render } from 'lit'
import { Pause, Play } from 'lucide'
import type { AudioClip } from '#src/model/audio.ts'
import { t } from '#src/locale/index.ts'
import { icon } from '#src/ui/icons.ts'

export function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function player(clip: AudioClip, onPlay: () => void) {
  const element = document.createElement('div')
  element.className = 'row grow playback'
  // Pinpeck keeps pointerup inside its shadow root. A native range owns its
  // drag locally, so the player never waits for a release on the page window.
  const graph = document.createElement('div')
  const wave = document.createElement('input')
  wave.type = 'range'
  wave.className = 'waveform'
  wave.step = 'any'
  wave.value = '0'
  wave.disabled = true
  const time = document.createElement('small')
  const audio = WaveSurfer.create({
    container: graph,
    backend: 'WebAudio',
    height: 28,
    barWidth: 2,
    barGap: 1,
    barRadius: 2,
    waveColor: '#768ca1',
    progressColor: '#bfd6eb',
    cursorColor: '#fff',
    interact: false,
    dragToSeek: false,
  })
  let ready = false,
    failed = false
  function update() {
    const playing = audio.isPlaying()
    const label = t(playing ? 'editor.pauseAudio' : 'editor.playAudio')
    wave.setAttribute('aria-label', t('editor.seekAudio'))
    render(
      html`<button
          type="button"
          class="icon-button"
          data-action="playAudio"
          title=${label}
          aria-label=${label}
          aria-disabled=${String(!ready)}
          @click=${() => {
            if (ready) void audio.playPause().catch(error)
          }}
        >
          ${icon(playing ? Pause : Play)}
        </button>
        ${
          failed
            ? html`<small role="alert">${t('editor.playbackFailed')}</small>`
            : html`<div class="grow scrub">${graph}${wave}</div>
                ${time}`
        }`,
      element,
    )
  }
  function error() {
    ready = false
    failed = true
    update()
  }
  function progress(now: number) {
    const total = audio.getDuration()
    const duration = Math.max(1, Math.round(total))
    const label = clock(now >= total ? duration : now) + ' / ' + clock(duration)
    if (time.textContent !== label) {
      time.textContent = label
      wave.setAttribute('aria-valuetext', label)
    }
    if (Math.abs(wave.valueAsNumber - now) > 0.05 || now === total || now === 0) wave.valueAsNumber = now
  }
  wave.oninput = () => audio.setTime(wave.valueAsNumber)
  wave.onkeydown = (event) => {
    const end = audio.getDuration()
    const step = event.shiftKey ? 10 : 1
    const next = {
      ArrowLeft: -step,
      ArrowRight: step,
      ArrowDown: -step,
      ArrowUp: step,
      Home: -end,
      End: end,
    }[event.key]
    if (!ready || next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    audio.setTime(Math.min(end, Math.max(0, audio.getCurrentTime() + next)))
  }
  audio.on('ready', (duration) => {
    ready = true
    wave.max = String(duration)
    wave.disabled = false
    update()
    progress(0)
  })
  audio.on('timeupdate', progress)
  audio.on('pause', update)
  audio.on('play', () => {
    onPlay()
    update()
  })
  audio.on('finish', update)
  // The Web Audio backend reports undecodable bytes here, not by rejecting the load.
  audio.on('error', error)
  update()
  const bytes = Uint8Array.from(atob(clip.data), (c) => c.charCodeAt(0))
  void audio.loadBlob(new Blob([bytes], { type: clip.mimeType })).catch(error)
  return { element, clip, update, pause: () => audio.pause(), destroy: () => audio.destroy() }
}
