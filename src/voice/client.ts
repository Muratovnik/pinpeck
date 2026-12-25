import { language } from '#src/locale/index.ts'
import type { AudioClip } from '#src/model/audio.ts'
import type { Place } from '#src/model/place.ts'
import { microphonePreference, type Recorded, type VoiceEvent, type WordsEvent } from '#src/voice/protocol.ts'

export { VOICE_SECONDS } from '#src/voice/protocol.ts'

/** The text of one recording: it comes in versions until the last one. */
function writing(said: (text: string) => void) {
  let done: (text: string) => void = () => {}
  let failed: (error: Error) => void = () => {}
  const written = new Promise<string>((resolve, reject) => ([done, failed] = [resolve, reject]))
  // It also fails when the recording was cancelled and nobody waits for the text.
  written.catch(() => {})
  return {
    written,
    failed: () => failed(new Error('Not written down')),
    receive(event: WordsEvent) {
      if ('unwritten' in event) return failed(new Error(event.unwritten))
      if (event.done) done(event.words)
      else said(event.words)
    },
  }
}

type Events = {
  recording(): void
  paused(value: boolean): void
  /** What was said so far, also after the end of the recording. */
  said(text: string): void
}
/** With a `place`, the worker adds the recording to that draft if the page is unloaded. */
export function startVoice(on: Events, place?: Place) {
  let port: chrome.runtime.Port | undefined
  let leave: () => void = () => {}
  const text = writing(on.said)
  const disconnect = () => {
    port?.disconnect()
    port = undefined
  }
  const result = new Promise<Recorded | undefined>((resolve, reject) => {
    port = chrome.runtime.connect({ name: 'voice-' + language() })
    if (place) port.postMessage(place)
    leave = () => {
      resolve(undefined)
      text.failed()
      disconnect()
    }
    port.onDisconnect.addListener(() => {
      port = undefined
      text.failed()
      reject(new Error(chrome.runtime.lastError?.message ?? 'Recorder disconnected'))
    })
    let recorded = false
    port.onMessage.addListener((event: VoiceEvent) => {
      if (!port) return
      if ('recording' in event) return on.recording()
      if ('paused' in event) return on.paused(event.paused)
      if ('words' in event || 'unwritten' in event) {
        text.receive(event)
        if (recorded && ('unwritten' in event || event.done)) disconnect()
        return
      }
      if ('error' in event) reject(new DOMException(event.error, event.error))
      else resolve('clip' in event ? event : undefined)
      recorded = 'clip' in event && !!event.writing
      if (!recorded) disconnect()
    })
  })
  function cancel() {
    port?.postMessage('cancel')
    leave()
  }
  return {
    stop: () => port?.postMessage('stop'),
    pause: (value: boolean) => port?.postMessage(value ? 'pause' : 'resume'),
    cancel,
    leave,
    result,
    /** After a recording that ends with `writing`. */
    text: { written: text.written, cancel: leave },
  }
}

/** Writes down a finished recording. */
export function writeDown(clip: AudioClip, said: (text: string) => void) {
  const text = writing(said)
  const port = chrome.runtime.connect({ name: 'words' })
  port.onMessage.addListener((event: WordsEvent) => {
    text.receive(event)
    if ('unwritten' in event || event.done) port.disconnect()
  })
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError
    text.failed()
  })
  port.postMessage(clip)
  return {
    written: text.written,
    cancel() {
      text.failed()
      port.disconnect()
    },
  }
}

export async function preferredMicrophone(): Promise<string> {
  return (await microphonePreference())?.label ?? ''
}

export function chooseMicrophone(): Promise<void> {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'microphone-' + language() })
    const heartbeat = setInterval(() => port.postMessage('alive'), 20_000)
    port.onDisconnect.addListener(() => {
      clearInterval(heartbeat)
      reject(new Error(chrome.runtime.lastError?.message ?? 'Microphone settings disconnected'))
    })
    port.onMessage.addListener(() => {
      clearInterval(heartbeat)
      port.disconnect()
      resolve()
    })
  })
}
