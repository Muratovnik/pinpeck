import { startVoice } from '#src/voice/client.ts'
import type { Place } from '#src/model/place.ts'
import { MAX_RECORDINGS, type AudioClip } from '#src/model/audio.ts'
import type { SpokenWords, spokenWords } from '#src/voice/words.ts'

export type VoiceState = {
  recordings: AudioClip[]
  /** What was said in the recordings, by the key of the sound. */
  spoken: SpokenWords
  /** A pause moves `started` forward, so the difference is always the length of the recording. */
  voice?: 'requesting' | 'stopping' | { started: number; paused?: number }
  /** What was said so far in the recording that is being made. */
  heard?: string
  voiceError?: 'microphoneDenied' | 'microphoneMissing' | 'microphoneLost' | 'recordingFailed' | 'audioSize'
}

/** A recording in progress has its place already. */
export const roomForRecordings = ({ recordings, voice }: Pick<VoiceState, 'recordings' | 'voice'>) =>
  MAX_RECORDINGS - recordings.length - (voice ? 1 : 0)

export function recording(
  state: VoiceState,
  words: ReturnType<typeof spokenWords>,
  render: () => void,
  draft?: { place: () => Place; save: () => void },
) {
  let current: ReturnType<typeof startVoice> | undefined
  let disposed = false
  let stopped = false

  async function start() {
    if (disposed || state.voice || roomForRecordings(state) < 1 || document.hidden) return
    state.voiceError = undefined
    state.heard = undefined
    state.voice = 'requesting'
    render()
    let heard = (text: string) => {
      if (disposed) return
      state.heard = text
      render()
    }
    try {
      const own = startVoice(
        {
          recording() {
            if (disposed || state.voice !== 'requesting') return
            state.voice = { started: Date.now() }
            render()
          },
          paused(value) {
            if (disposed || typeof state.voice !== 'object') return
            const { started, paused } = state.voice
            const now = Date.now()
            state.voice = value ? { started, paused: now } : { started: started + now - (paused ?? now) }
            render()
          },
          said: (text) => heard(text),
        },
        draft?.place(),
      )
      current = own
      const recorded = await own.result
      if (!disposed && recorded) {
        state.recordings = [...state.recordings, recorded.clip]
        if (recorded.writing)
          words.follow(
            recorded.clip,
            (said) => {
              heard = said
              return own.text
            },
            state.heard,
          )
        if (recorded.lost) state.voiceError = 'microphoneLost'
        draft?.save()
      }
    } catch (error) {
      const reason = error instanceof Error ? error.name : ''
      state.voiceError =
        reason === 'NotAllowedError'
          ? 'microphoneDenied'
          : reason === 'NotFoundError' || reason === 'OverconstrainedError'
            ? 'microphoneMissing'
            : reason === 'QuotaExceededError'
              ? 'audioSize'
              : 'recordingFailed'
    } finally {
      current = undefined
      stopped = false
      state.voice = undefined
      state.heard = undefined
      if (!disposed) render()
    }
  }

  function finish(cancel: boolean) {
    if (!current || state.voice === 'stopping') return
    state.voice = 'stopping'
    if (cancel) current.cancel()
    else {
      stopped = true
      current.stop()
    }
    render()
  }

  /** The pause shows once the recorder has confirmed that it no longer listens. */
  function pause() {
    if (typeof state.voice === 'object') current?.pause(!state.voice.paused)
  }

  function visibility() {
    if (document.hidden) finish(state.voice === 'requesting')
  }
  document.addEventListener('visibilitychange', visibility)
  return {
    start,
    pause,
    finish,
    // Only an explicit cancel drops speech. The page can finish the file itself
    // unless it is being unloaded, then the worker adds it to the draft.
    destroy(how: 'cancel' | 'keep' | 'leave' = 'cancel'): Promise<AudioClip | undefined> | undefined {
      if (disposed) return
      disposed = true
      document.removeEventListener('visibilitychange', visibility)
      if (how === 'cancel' || !(stopped || typeof state.voice === 'object')) current?.cancel()
      else if (how === 'leave') current?.leave()
      else {
        const last = current
        if (!stopped) last?.stop()
        return last?.result.then(
          (recorded) => {
            last.text.cancel()
            return recorded?.clip
          },
          () => undefined,
        )
      }
    },
  }
}
