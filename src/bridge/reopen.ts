import type { Left } from '#src/editor/state.ts'

/**
 * A reload takes the editor away together with the document. What it left opens it again in the
 * next document of the tab. Access to the tab, given by the click on the icon, lasts on one site.
 */
type Departure = Left & { site: string; document?: string }
const key = (tabId: number) => 'left:' + tabId
const site = (url?: string) => URL.parse(url ?? '')?.origin

async function departure(tabId: number) {
  const { [key(tabId)]: record } = await chrome.storage.session.get(key(tabId))
  return record as Departure | undefined
}
export const forget = (tabId: number) => chrome.storage.session.remove(key(tabId))

/** Whether the panel of the tab is still there. Closing it closes the editor as well. */
export async function panelOpen(tabId: number) {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.SIDE_PANEL],
    documentUrls: [chrome.runtime.getURL('panel.html?tab=' + tabId)],
  })
  return contexts.length > 0
}

export async function leave(tabId: number, left: Left, sender: chrome.runtime.MessageSender) {
  const record: Departure = { ...left, site: site(sender.url)!, document: sender.documentId }
  await chrome.storage.session.set({ [key(tabId)]: record })
  await reopen(tabId)
}

/** Runs with each sign of a new document, since the first of them can come before it is there. */
export async function reopen(tabId: number) {
  const left = await departure(tabId)
  if (!left) return
  const target = { tabId, frameIds: [0] }
  const panel = left.placement === 'panel'
  try {
    const [injected] = await chrome.scripting.executeScript({
      target,
      files: ['main.js'],
      injectImmediately: true,
    })
    if (injected.documentId === left.document) return
    if (panel && !(await panelOpen(tabId))) return await forget(tabId)
    const taken = await chrome.tabs.sendMessage(
      tabId,
      { pinpeck: 'activate', freeze: false, left },
      { documentId: injected.documentId },
    )
    // The next document may have gone as well by now and left a record of its own.
    if ((await departure(tabId))?.document === left.document) await forget(tabId)
    if (taken) return
  } catch {
    // A server that restarts answers with a page of the browser first. The next one can be its own.
    const tab = await chrome.tabs.get(tabId).catch(() => undefined)
    if (tab && site(tab.url) === left.site) return
    await forget(tabId)
  }
  if (panel) await chrome.sidePanel.close({ tabId }).catch(() => {})
}
