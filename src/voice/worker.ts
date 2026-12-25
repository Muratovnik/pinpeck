import { draftPage, type Place } from '#src/model/place.ts'
import type { AudioClip } from '#src/model/audio.ts'
import { speechState, writes } from '#src/model/speech.ts'
import { attach, session } from '#src/voice/document.ts'
import { microphonePreference, type VoiceEvent } from '#src/voice/protocol.ts'

let connectPermission: ((window: chrome.runtime.Port) => boolean) | undefined
const leaving = new Map<string, Promise<void>>()

// A page that comes straight back must not read its draft before the recording is in it.
export const recordingKept = (key: string) => leaving.get(draftPage(key))

const editors = /^voice-(en|ru)$/

export function connectVoice(
  port: chrome.runtime.Port,
  keep: (place: Place, clip: AudioClip) => Promise<void>,
) {
  if (port.sender?.id !== chrome.runtime.id) return
  if (port.name === 'voice-host') {
    if (!attach(port) && !connectPermission?.(port)) port.disconnect()
    return
  }
  if (port.name === 'microphone-en' || port.name === 'microphone-ru') return settings(port)
  if (port.name === 'words') return write(port)
  const [, language] = editors.exec(port.name) ?? []
  if (!language) return
  if (connectPermission) {
    port.postMessage({ error: 'InvalidStateError' })
    return
  }

  const permissionUrl = chrome.runtime.getURL('microphone.html?lang=' + language + '#' + crypto.randomUUID())
  let deviceId: string | undefined
  let permission: chrome.runtime.Port | undefined
  let closed = false
  let recording = false
  let left: ((clip?: AudioClip) => void) | undefined
  // The sender's address stays that of the first load, so the editor names its own page.
  let place: Place | undefined
  const { tab } = port.sender

  function activated({ tabId, windowId }: chrome.tabs.OnActivatedInfo) {
    if (windowId !== tab?.windowId || tabId === tab.id) return
    if (recording) host.send({ press: 'stop' })
    else close({ cancelled: true })
  }

  function close(event?: VoiceEvent) {
    if (closed) return
    closed = true
    chrome.tabs.onActivated.removeListener(activated)
    connectPermission = undefined
    permission?.disconnect()
    const clip = event && 'clip' in event ? event : undefined
    // The last words follow the recording, if there is still a page to show them.
    if (!clip?.writing || left) host.drop()
    if (left) left(clip?.clip)
    else if (event) port.postMessage(event)
  }
  function failed() {
    if (closed) port.postMessage({ unwritten: 'AbortError' })
    else close({ error: 'AbortError' })
  }
  const host = session((event) => {
    if (event === 'prompt') {
      void chrome.windows
        .create({ type: 'popup', focused: true, url: permissionUrl, width: 440, height: 300 })
        .catch(failed)
    } else if ('words' in event || 'unwritten' in event) {
      if (!left) port.postMessage(event)
      if (closed && !('words' in event && !event.done)) host.end()
    } else if ('recording' in event) {
      recording = true
      permission?.disconnect()
      port.postMessage(event)
    } else if ('paused' in event) {
      if (!left) port.postMessage(event)
    } else close(event)
  }, failed)

  chrome.tabs.onActivated.addListener(activated)
  port.onDisconnect.addListener(() => {
    if (closed) return host.drop()
    if (!recording || !place) return close()
    const kept = place
    const recorded = new Promise<AudioClip | undefined>((resolve) => (left = resolve))
    const saving = recorded
      .then((clip) => clip && keep(kept, clip))
      .catch(() => {})
      .finally(() => {
        if (leaving.get(kept.page) === saving) leaving.delete(kept.page)
      })
    leaving.set(kept.page, saving)
    host.send({ press: 'stop' })
  })
  port.onMessage.addListener((command: 'stop' | 'pause' | 'resume' | 'cancel' | Place) => {
    if (typeof command === 'object') place = command
    else if (command === 'cancel') close()
    else host.send({ press: command })
  })

  connectPermission = (window) => {
    if (window.sender?.url !== permissionUrl || permission) return false
    permission = window
    window.onDisconnect.addListener(() => close({ cancelled: true }))
    window.onMessage.addListener((event) => {
      if (event === 'granted') host.send({ press: 'start' })
      else close(event)
    })
    window.postMessage({ deviceId })
    return true
  }
  void Promise.all([microphonePreference(), speechState()]).then(([microphone, speech]) => {
    deviceId = microphone?.id
    if (!closed) host.send({ record: { deviceId, write: writes(speech) } })
  }, failed)
}

/** The text of a finished recording, for a note whose page may be gone. */
export function writtenDown(clip: AudioClip) {
  return new Promise<string>((resolve, reject) => {
    const failed = (reason = 'AbortError') => reject(new DOMException('', reason))
    const host = session((event) => {
      if (event === 'prompt' || !('unwritten' in event || ('words' in event && event.done))) return
      host.end()
      if ('unwritten' in event) failed(event.unwritten)
      else resolve(event.words)
    }, failed)
    host.send({ write: clip })
  })
}

/** Writes down a recording that the page already has. */
function write(port: chrome.runtime.Port) {
  const host = session(
    (event) => {
      if (event === 'prompt') return
      port.postMessage(event)
      if ('unwritten' in event || ('words' in event && event.done)) host.end()
    },
    () => port.postMessage({ unwritten: 'AbortError' }),
  )
  port.onDisconnect.addListener(host.drop)
  port.onMessage.addListener((clip: AudioClip) => host.send({ write: clip }))
}

function settings(port: chrome.runtime.Port) {
  const url = chrome.runtime.getURL('microphone.html?mode=settings&lang=' + port.name.slice(-2))
  let closed = false
  let popup: number | undefined
  function removed(id: number) {
    if (id !== popup) return
    chrome.windows.onRemoved.removeListener(removed)
    port.postMessage('closed')
  }
  port.onDisconnect.addListener(() => {
    closed = true
    chrome.windows.onRemoved.removeListener(removed)
  })
  void chrome.windows.create({ type: 'popup', focused: true, url, width: 440, height: 300 }).then(
    (window) => {
      if (closed) return
      popup = window?.id
      if (popup === undefined) port.disconnect()
      else chrome.windows.onRemoved.addListener(removed)
    },
    () => port.disconnect(),
  )
}
