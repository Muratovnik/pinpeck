import { t } from '#src/locale/index.ts'
import { editorPort } from '#src/model/native.ts'
import type { StoredDraft, Draft } from '#src/editor/drafts.ts'
import type { FigmaCopy } from '#src/figma/index.ts'
import type { Part } from '#src/figma/masked.ts'
import type { FigmaError } from '#src/figma/error.ts'
import type { BridgeError } from '#src/bridge/errors.ts'
import type { BrowserShortcuts } from '#src/ui/shortcuts.ts'
import type { EditorState, Emit, Left, Preferences, Settings } from '#src/editor/state.ts'
import type { Listing, ListSource, Note, PageNote } from '#src/model/note.ts'
import type { SpeechAction } from '#src/model/speech.ts'
import type { Unfinished } from '#src/bridge/words.ts'

async function request<T = void>(pinpeck: string, ...args: unknown[]): Promise<T> {
  const response = await chrome.runtime.sendMessage({ pinpeck, args })
  if (!response) throw new Error(t('app.disconnected'))
  if (response.problem) {
    const { key, status } = response.problem as BridgeError
    throw Object.assign(
      new Error(key === 'serverError' ? t('app.serverError', { status: status ?? '?' }) : t(`app.${key}`)),
      { key },
    )
  }
  if (response.error) throw new Error(response.error)
  return response.value
}

let panel: chrome.runtime.Port | undefined
const heavy = ['files', 'recordings', 'thumbnails'] as const
/** `kept`: heavy fields that have not changed since the previous message and are left out of this one. */
export type PanelState = {
  visit: number
  state: EditorState
  kept?: (typeof heavy)[number][]
  /** The number of the last action from the panel that this state includes. */
  answered: number
}
let latest: Omit<PanelState, 'answered'> | undefined
let sent: Partial<EditorState> = {}
let answered = 0
function post(port: chrome.runtime.Port, again = false) {
  if (!latest) return
  const state = { ...latest.state }
  const kept = again ? [] : heavy.filter((key) => state[key] && sent[key] === state[key])
  sent = { files: state.files, recordings: state.recordings, thumbnails: state.thumbnails }
  for (const key of kept) delete (state as Partial<EditorState>)[key]
  port.postMessage({
    visit: latest.visit,
    state,
    ...(kept.length && { kept }),
    answered,
  })
}
let disconnected: (() => void) | undefined
let checking: ReturnType<typeof setTimeout> | undefined
function stopChecking() {
  clearTimeout(checking)
  checking = undefined
}

// Chrome can close a loading panel without onClosed, even between two probes. Allow the same
// startup grace as the panel gives a returning page. A present document can load indefinitely.
function checkPanel() {
  let seen = false
  let absentSince: number | undefined
  function schedule(delay: number) {
    const timer = setTimeout(async () => {
      const open = await request<boolean>('panelOpen').catch(() => undefined)
      if (checking !== timer) return
      checking = undefined
      if (open === undefined) return
      if (open) seen = true
      else {
        absentSince ??= Date.now()
        if (seen || Date.now() - absentSince >= 3000) return panelClosed()
      }
      schedule(200)
    }, delay)
    checking = timer
  }
  schedule(0)
}

function releasePanel() {
  stopChecking()
  latest = undefined
  const previous = panel
  panel = undefined
  previous?.disconnect()
}

function panelClosed() {
  if (panel) return
  releasePanel()
  disconnected?.()
}

export const client = {
  connect(
    activate: (freeze: boolean, panelOpened?: boolean, left?: Left) => void,
    receive: Emit,
    detached: () => void,
    isActive: () => 'page' | 'panel' | false = () => false,
    updateNotes?: (notes: Listing[], shortcuts: BrowserShortcuts, local?: ListSource) => void,
  ) {
    if (disconnected) return
    disconnected = detached
    chrome.runtime.onMessage.addListener((message, sender, reply) => {
      if (sender.id !== chrome.runtime.id) return
      if (message?.pinpeck === 'notes') {
        if (message.project === location.origin)
          updateNotes?.(message.notes, message.shortcuts, message.local)
        reply(true)
        return
      }
      if (message?.pinpeck === 'active') {
        reply(isActive())
        return
      }
      if (message?.pinpeck === 'panelClosed') {
        panelClosed()
        reply(true)
        return
      }
      if (message?.pinpeck === 'interact' || message?.pinpeck === 'updated') {
        receive({ type: message.pinpeck })
        reply(true)
        return
      }
      if (message?.pinpeck !== 'activate') return
      const ours = !message.left || message.left.site === location.origin
      reply(ours)
      if (ours) activate(message.freeze === true, message.panelOpened, message.left)
    })
    chrome.runtime.onConnect.addListener((port) => {
      if (
        port.name !== 'pinpeck-panel' ||
        !port.sender?.url?.startsWith(chrome.runtime.getURL('panel.html?tab='))
      )
        return
      stopChecking()
      const previous = panel
      panel = port
      answered = 0
      previous?.disconnect()
      port.onMessage.addListener(({ visit, action, number }) => {
        if (panel !== port) return
        answered = number
        if (latest?.visit === visit) receive(action)
      })
      port.onDisconnect.addListener(() => {
        if (panel !== port) return
        panel = undefined
        panelClosed()
      })
      post(port, true)
    })
    void client.ready().catch(() => {})
  },
  ready: () => request('ready'),
  /** Tells the worker that an editor is open, again after the worker or the browser dropped the port. */
  keepOpen() {
    let port: chrome.runtime.Port | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    function open() {
      try {
        port = chrome.runtime.connect({ name: editorPort })
      } catch {
        // The extension was reloaded. This editor cannot reach the new one.
        return
      }
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError
        if (!closed) timer = setTimeout(open, 1000)
      })
    }
    open()
    return {
      disconnect() {
        closed = true
        clearTimeout(timer)
        port?.disconnect()
      },
    }
  },
  openPanel: () => request('openPanel'),
  closePanel() {
    releasePanel()
    void request('closePanel').catch(() => {})
  },
  /** The document goes and the editor with it. The worker opens it in the next one, the panel stays. */
  leave(left: Left) {
    releasePanel()
    void request('leaving', left).catch(() => {})
  },
  publish(state: EditorState, visit: number) {
    latest = { state, visit }
    if (panel) post(panel)
    else if (checking === undefined) checkPanel()
  },
  /** A picture of the tab, or how long to wait before asking again. */
  capture: () => request<string | number>('capture'),
  async figma(parts: Part[]): Promise<FigmaCopy> {
    if (!globalThis.pinpeckFigma) await request('figma')
    try {
      return await globalThis.pinpeckFigma!.copy(parts)
    } catch (cause) {
      const { key = 'figmaFailed' } = cause as Partial<FigmaError>
      throw Object.assign(new Error(t(`app.${key}`), { cause }), { key })
    }
  },
  preferences: () => request<Preferences>('preferences'),
  settings: (value: Partial<Settings>) => request('settings', value),
  pair: (token: string) => request('pair', token),
  speech: (action: SpeechAction) => request('speech', action),
  hotkeys: () => {
    void request('hotkeys')
  },
  draft: (key: string) => request<StoredDraft | undefined>('draft', key),
  remember: (key: string, value: Draft | null, base: string | null) =>
    request<string | null | false>('remember', key, value, base),
  list: () => request('list'),
  marks: (page: string) => request<PageNote[]>('marks', page),
  load: (id: string) => request<Note>('load', id),
  /** `rest`: what the worker completes, also when the page is gone. */
  save: (note: Note, base?: string, rest?: Unfinished) => request<boolean>('save', note, base, rest),
  /** Files of the components that drew these elements. Only a development build names them. */
  files: (selectors: string[]) => request<string[][]>('files', selectors),
  remove: (id: string, base: string) => request('remove', id, base),
  sync: () => request('sync'),
}
