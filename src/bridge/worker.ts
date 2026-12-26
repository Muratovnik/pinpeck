import { BridgeError } from '#src/bridge/errors.ts'
import * as storage from '#src/bridge/storage.ts'
import { lossless } from '#src/bridge/lossless.ts'
import { refreshSite, refreshTabs } from '#src/bridge/badges.ts'
import { forget, leave, panelOpen, reopen } from '#src/bridge/reopen.ts'
import { connectVoice, recordingKept } from '#src/voice/worker.ts'
import { finish, type Unfinished } from '#src/bridge/words.ts'
import { speech, watchSpeech } from '#src/voice/speech.ts'
import type { SpeechAction } from '#src/model/speech.ts'
import { editorPort } from '#src/model/native.ts'
import { followUpdate, host, nativeMode } from '#src/bridge/native.ts'
import { componentFiles } from '#src/bridge/components.ts'
import type { Note } from '#src/model/note.ts'
import type { Left } from '#src/editor/state.ts'

chrome.runtime.onConnect.addListener((port) =>
  connectVoice(port, async (place, clip) => {
    own(place.page, port.sender?.url)
    await storage.keepRecording(place, clip, port.sender?.documentId)
  }),
)
void watchSpeech()
if (nativeMode)
  chrome.runtime.onConnect.addListener((port) => {
    if (
      port.name !== editorPort ||
      port.sender?.id !== chrome.runtime.id ||
      port.sender.frameId !== 0 ||
      !port.sender.tab
    )
      return
    host.attach(port)
    // Retry queued changes on the next visit, even after an offline browser exit.
    void storage
      .sync()
      .then((count) => {
        if (count) return refreshSite(port.sender?.url, true)
      })
      .catch(() => {})
  })

const backgroundSite = (url?: string) => refreshSite(url, false, nativeMode)
const backgroundTabs = () => refreshTabs(nativeMode)

chrome.runtime.onInstalled.addListener(() => void backgroundTabs())
chrome.runtime.onStartup.addListener(() => void backgroundTabs())
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then(
    (tab) => backgroundSite(tab.url),
    () => {},
  )
})
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url || change.status) void reopen(tabId)
  if (change.url || change.status === 'complete') void backgroundSite(tab.url)
})
chrome.tabs.onRemoved.addListener((tabId) => void forget(tabId))

function openPanel(tabId: number) {
  // Dispatch both calls in order in the same gesture, including on a brand new tab.
  const options = chrome.sidePanel.setOptions({ tabId, path: 'panel.html?tab=' + tabId, enabled: true })
  return Promise.all([options, chrome.sidePanel.open({ tabId })]).then(() => undefined)
}

// Chrome preserves the gesture through this native callback, but not through
// a message to the page, script injection or a second asynchronous callback.
function restorePanel(tabId: number) {
  return new Promise<boolean | undefined>((resolve) => {
    chrome.storage.local.get('placement', (result) => {
      if (chrome.runtime.lastError || result.placement !== 'panel') return resolve(undefined)
      openPanel(tabId).then(
        () => resolve(true),
        () => resolve(false),
      )
    })
  })
}

async function activate(tab: chrome.tabs.Tab, freeze: boolean) {
  const tabId = tab.id
  if (tabId === undefined) return
  let opening: ReturnType<typeof restorePanel> | undefined
  try {
    if (!tab.url || !/^https?:/.test(tab.url)) throw new Error('Unsupported page')
    opening = restorePanel(tabId)
    const active = await chrome.tabs
      .sendMessage(tabId, { pinpeck: 'active' }, { frameId: 0 })
      .catch(() => undefined)
    if (active === undefined) {
      // Without this Chrome waits until the page has loaded, and what it shows meanwhile is lost.
      const injectImmediately = true
      await chrome.scripting.executeScript({ target: { tabId }, files: ['main.js'], injectImmediately })
    }
    let panelOpened = await opening
    // Another tab may have moved the editor to the panel. The one open here stays
    // where it is, so the panel would remain empty beside it.
    if (panelOpened && active === 'page') {
      await chrome.sidePanel.close({ tabId }).catch(() => {})
      panelOpened = undefined
    }
    await chrome.tabs.sendMessage(tabId, { pinpeck: 'activate', freeze, panelOpened }, { frameId: 0 })
    void backgroundSite(tab.url)
  } catch {
    if (await opening) await chrome.sidePanel.close({ tabId }).catch(() => {})
    await chrome.action.setBadgeText({ tabId, text: '!' }).catch(() => {})
    await chrome.action.setTitle({ tabId, title: chrome.i18n.getMessage('unavailable') }).catch(() => {})
  }
}

chrome.action.onClicked.addListener((tab) => void activate(tab, false))
// A fast close can precede the panel's connection. Chrome 141 only has the
// port disconnect event, which remains the fallback for an attached editor.
chrome.sidePanel.onClosed?.addListener(({ tabId }) => {
  if (tabId !== undefined)
    void chrome.tabs.sendMessage(tabId, { pinpeck: 'panelClosed' }, { frameId: 0 }).catch(() => {})
})
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'interact' && tab?.id !== undefined) {
    void chrome.tabs.sendMessage(tab.id, { pinpeck: 'interact' }, { frameId: 0 }).catch(() => {})
    return
  }
  if (tab && (command === 'annotate' || command === 'freeze')) void activate(tab, command === 'freeze')
})

// captureVisibleTab permits two calls per second across all tabs and editors. An editor waits
// for its turn itself, on the screen.
let nextSlot = 0
async function capture(tabId: number, windowId: number) {
  const wait = nextSlot - performance.now()
  if (wait > 0) return wait
  nextSlot = performance.now() + 550
  async function check() {
    const [active] = await chrome.tabs.query({ active: true, windowId })
    if (active?.id !== tabId) throw new BridgeError('originalTab')
  }
  await check()
  const url = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
  await check()
  return url
}

/** What an editor may ask of the storage. Everything else stays inside the worker. */
const requests = {
  preferences: storage.preferences,
  settings: storage.settings,
  pair: storage.pair,
  draft: storage.draft,
  remember: storage.remember,
  marks: storage.marks,
  load: storage.load,
  save: storage.save,
  remove: storage.remove,
  sync: storage.sync,
}
const site = (page: unknown) => URL.parse(String(page))?.origin
function own(page: unknown, url?: string) {
  if (!url || site(page) !== site(url)) throw new BridgeError('badRequest')
}

/** Drafts and notes belong to a site: a page never reads or changes those of another. */
async function guarded(name: string, args: unknown[], { url, documentId }: chrome.runtime.MessageSender) {
  if (!Object.hasOwn(requests, name) || !Array.isArray(args)) throw new BridgeError('badRequest')
  if (name === 'draft' || name === 'remember' || name === 'marks') own(args[0], url)
  if (name === 'remember') args = [...args.slice(0, 3), documentId]
  if (name === 'save') own((args[0] as Note | undefined)?.page, url)
  // A note that cannot be read now has nothing to compare. Its deletion waits in the queue.
  if (name === 'remove') own((await storage.load(String(args[0])).catch(() => ({ page: url }))).page, url)
  const handler = requests[name as keyof typeof requests] as (...args: unknown[]) => Promise<unknown>
  const value = await handler(...args)
  if (name === 'load') own((value as Note).page, url)
  return value
}

async function route(
  { pinpeck, args }: { pinpeck: string; args: unknown[] },
  tabId: number,
  windowId: number,
  sender: chrome.runtime.MessageSender,
) {
  const { url } = sender
  switch (pinpeck) {
    case 'ready':
      void backgroundSite(url)
      return
    case 'list':
      return refreshSite(url)
    case 'openPanel':
      return openPanel(tabId)
    case 'panelOpen':
      return panelOpen(tabId)
    case 'closePanel':
      return chrome.sidePanel.close({ tabId })
    case 'leaving':
      return leave(tabId, args[0] as Left, sender)
    case 'capture':
      return capture(tabId, windowId)
    case 'draft':
      await recordingKept(String(args[0]))
      break
    case 'figma':
      await chrome.scripting.executeScript({ target: { tabId }, files: ['figma.js'] })
      return
    case 'files':
      return componentFiles(tabId, args[0])
    case 'speech':
      return speech(args[0] as SpeechAction)
    case 'hotkeys':
      await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })
      return
  }
  if (['save', 'remove', 'sync', 'pair'].includes(pinpeck)) {
    try {
      if (pinpeck === 'sync' && nativeMode) await host.request('/ready')
      const value = await guarded(pinpeck, args, sender)
      if (pinpeck === 'save' && args[2])
        void finish(args[0] as Note, args[2] as Unfinished).then(() => refreshSite(url, true))
      return value
    } finally {
      void refreshSite(url, true)
    }
  }
  return guarded(pinpeck, args, sender)
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const tab = sender.tab
  // What a page says last, its draft included, can come when another process already shows the next
  // one. Chrome then no longer counts it as the main frame. Editors do not run in other frames.
  const top = sender.frameId === 0 || sender.documentLifecycle === 'pending_deletion'
  if (sender.id !== chrome.runtime.id || !top || tab?.id === undefined || !message?.pinpeck) return
  route(message, tab.id, tab.windowId, sender).then(
    (value) => reply({ value }),
    (error) =>
      reply(
        error instanceof BridgeError
          ? { problem: { key: error.key, status: error.status } }
          : error instanceof Error
            ? { error: error.message }
            : { problem: { key: 'requestFailed' } },
      ),
  )
  return true
})

/** Only the person can close an editor with an unfinished note. */
async function tellEditors() {
  for (const { id } of await chrome.tabs.query({}))
    if (id !== undefined)
      void chrome.tabs.sendMessage(id, { pinpeck: 'updated' }, { frameId: 0 }).catch(() => {})
}

let compressing = false
/** Without an answer the pictures stay as they are until the next alarm. */
async function compress() {
  if (compressing) return
  compressing = true
  await storage.compress(lossless).catch(() => {})
  compressing = false
}

const alarm = 'retry-pending'
const cleanup = 'prune-synced-cache'
void chrome.alarms.get(cleanup).then((existing) => {
  if (!existing) return chrome.alarms.create(cleanup, { delayInMinutes: 1, periodInMinutes: 24 * 60 })
})
void chrome.alarms.get(alarm).then((existing) => {
  if (!existing) return chrome.alarms.create(alarm, { periodInMinutes: 1 })
})
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === cleanup) void storage.pruneCache()
  if (name === alarm && nativeMode)
    void followUpdate()
      .then((waits) => (waits ? tellEditors() : undefined))
      .catch(() => {})
  if (name === alarm && (!nativeMode || host.active))
    void storage
      .sync()
      .catch(() => {})
      .then(backgroundTabs)
      .then(compress)
})
