import { t, setLanguage } from '#src/locale/index.ts'
import { createEditor } from '#src/ui/index.ts'
import type { PanelState } from '#src/bridge/client.ts'
import type { Emit } from '#src/editor/state.ts'

const tab = new URL(location.href).searchParams.get('tab')
if (!tab || !/^\d+$/.test(tab)) throw new Error(t('app.tabMissing'))
const tabId = Number(tab)

// The panel can load before a first-time content script. Subscribe before
// probing so an injection between those two events cannot be missed.
function waitForPage() {
  return new Promise<void>((resolve) => {
    function ready() {
      chrome.runtime.onMessage.removeListener(listen)
      resolve()
    }
    function listen(message: { pinpeck?: string }, sender: chrome.runtime.MessageSender) {
      if (sender.tab?.id === tabId && sender.frameId === 0 && message?.pinpeck === 'ready') ready()
    }
    chrome.runtime.onMessage.addListener(listen)
    void chrome.tabs.sendMessage(tabId, { pinpeck: 'active' }, { frameId: 0 }).then(ready, () => {})
  })
}

const notice = document.createElement('p')
notice.style.padding = '16px'
document.body.style.margin = '0'
const host = document.createElement('div')
document.body.append(host)
let editor: ReturnType<typeof createEditor> | undefined
let emit: Emit = () => {}
let ending: ReturnType<typeof setTimeout> | undefined
void waitForPage().then(connect)
function connect() {
  const port = chrome.tabs.connect(tabId, { name: 'pinpeck-panel', frameId: 0 })
  let visit: number
  let last: Partial<PanelState['state']> = {}
  let number = 0
  // A state from before the last letters would take them back.
  const typed = new Map<string, { number: number; show(state: PanelState['state']): void }>()
  emit = (action) => {
    number++
    if (action.type === 'comment') typed.set('', { number, show: (state) => (state.comment = action.value) })
    else if (action.type === 'words')
      typed.set(action.key, { number, show: ({ spoken }) => (spoken[action.key] = { text: action.value }) })
    port.postMessage({ visit, action, number })
  }
  port.onMessage.addListener((message: PanelState) => {
    const { state, kept = [], answered } = message
    for (const key of kept) Object.assign(state, { [key]: last[key] })
    for (const [field, own] of typed)
      if (own.number <= answered || message.visit !== visit) typed.delete(field)
      else own.show(state)
    last = state
    visit = message.visit
    clearTimeout(ending)
    notice.remove()
    setLanguage(state.preferences.language)
    document.documentElement.lang = state.preferences.language
    editor ??= createEditor(host, (action) => emit(action), true)
    editor.update(state)
  })
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError
    emit = () => {}
    // After a reload the editor is back in a moment. Its last view waits for that without taking input.
    if (last.preferences) editor?.update({ ...(last as PanelState['state']), draftStatus: 'loading' })
    clearTimeout(ending)
    ending = setTimeout(end, 3000)
    // Chrome can reuse this panel document across a full navigation. The old
    // port belongs to the previous page, even when the tab id is unchanged.
    void waitForPage().then(connect)
  })
}
/** The page has gone and its next document has no editor. */
function end() {
  editor?.destroy()
  editor = undefined
  notice.textContent = t('app.sessionEnded')
  document.body.append(notice)
}
