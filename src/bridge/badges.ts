import { cachedOpenCount, list } from '#src/bridge/storage.ts'
import { primary } from '#src/ui/palette.ts'
import { browserShortcuts, withShortcut } from '#src/ui/shortcuts.ts'

// New writes invalidate older reads. Share concurrent reads across tabs of a site.
const inflight = new Map<string, { task: Promise<void>; localOnly: boolean }>()

async function badgeData(url: string, project: string, key: string, localOnly: boolean) {
  if (localOnly) {
    const snapshot = (await chrome.storage.local.get(key))[key]
    return { count: await cachedOpenCount(project, Array.isArray(snapshot) ? snapshot : undefined) }
  }
  const { notes, remote, local } = await list(url)
  const open = notes.filter((n) => !n.resolved).map((n) => n.id)
  return { notes, local, count: open.length, snapshot: remote ? open : undefined }
}

export function refreshSite(url?: string, force = false, localOnly = false): Promise<void> {
  if (!url || !/^https?:/.test(url)) return Promise.resolve()
  const project = new URL(url).origin
  const previous = inflight.get(project)
  if (previous && (localOnly || (!force && !previous.localOnly))) return previous.task
  const key = 'open:' + project
  const task = Promise.all([badgeData(url, project, key, localOnly), browserShortcuts()])
    .then(async ([{ notes, local, count, snapshot }, shortcuts]) => {
      const tabs = await chrome.tabs.query({})
      if (inflight.get(project)?.task !== task) return
      if (snapshot) {
        const cache = chrome.storage.local
        await (snapshot.length ? cache.set({ [key]: snapshot }) : cache.remove(key)).catch(() => {})
        if (inflight.get(project)?.task !== task) return
      }
      const text = count ? String(count) : ''
      const label = count ? chrome.i18n.getMessage('openNotes', [text]) : chrome.i18n.getMessage('action')
      const title = withShortcut(label, shortcuts.toggleShortcut)
      await Promise.all(
        tabs.map(async ({ id: tabId, url: current }) => {
          if (tabId === undefined || !current || new URL(current).origin !== project) return
          // The tab may disappear between query and delivery. A badge can exist
          // before a content script has been injected on this tab.
          await Promise.allSettled([
            chrome.action.setBadgeText({ tabId, text }),
            chrome.action.setBadgeBackgroundColor({ tabId, color: primary }),
            chrome.action.setTitle({ tabId, title }),
            notes &&
              chrome.tabs.sendMessage(
                tabId,
                { pinpeck: 'notes', project, notes, shortcuts, local },
                { frameId: 0 },
              ),
          ])
        }),
      )
    })
    .finally(() => {
      if (inflight.get(project)?.task === task) inflight.delete(project)
    })
  inflight.set(project, { task, localOnly })
  return task
}

export async function refreshTabs(localOnly = false) {
  const [tabs, shortcuts] = await Promise.all([chrome.tabs.query({}), browserShortcuts()])
  // Tabs without a host grant use the default action title until the first click.
  await chrome.action.setTitle({
    title: withShortcut(chrome.i18n.getMessage('action'), shortcuts.toggleShortcut),
  })
  await Promise.all(tabs.map((tab) => refreshSite(tab.url, false, localOnly)))
}
