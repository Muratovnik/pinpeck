import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { isDeepStrictEqual } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import type { BrowserContext, Locator, Worker } from 'playwright-core'
import type { Note } from '#src/model/note.ts'
import type { Settings } from '#src/editor/state.ts'

/** The service and MCP client shared by every scenario of one run. */
export type Run = {
  port: number
  key: string
  /** Stands for the site that has the model of the speech. */
  model: Server
  mcp(name: string, args: Record<string, unknown>): Promise<Content[]>
}
export type Content = { text: string; data: string; mimeType: string }
export type Options = {
  /** Saved before the page opens, over Russian and the right dock. `false` leaves a new, unpaired profile. */
  settings?: Partial<Settings> | false
  /** Run after the parallel scenarios, with no other browser open. */
  alone?: boolean
  /** Give the scenario a window and `press`, a keyboard that the browser hears. Windows only. */
  keyboard?: boolean
}
/** A tenth of a second of silence. */
export const wav = Buffer.alloc(844, 128)
wav.write('524946464403000057415645666d74201000000001000100401f0000401f0000010008006461746120030000', 'hex')

export type Scenario = { check(context: Context): Promise<void>; options?: Options }
export type Context = Awaited<ReturnType<typeof createContext>>

const demo = `
  <style>
    body{background:#e5e9f1;margin:40px;font:18px Arial}
    button{padding:10px}main{display:flex;gap:12px}
    section{width:205px;height:340px;padding:12px;background:white;border-radius:8px}
    article{padding:14px;background:#ddd;margin-top:8px;height:75px}
  </style>
  <main>
    <section><button id="titleA">Работа</button><article>Открыть доступ<br><small>Проект</small></article><article>Подписать</article></section>
    <section><button id="titleB">Проверка</button><article>Подготовить отчёт</article></section>
    <section>Завершено</section>
  </main>`

/** Read until the value is the expected one, then report the last difference. */
export async function eventually<T>(read: () => Promise<T>, expected: T, message?: string) {
  const deadline = Date.now() + 5000
  let actual = await read()
  while (!isDeepStrictEqual(actual, expected) && Date.now() < deadline) {
    await sleep(50)
    actual = await read()
  }
  assert.deepEqual(actual, expected, message)
}

/**
 * Open the demo page of a separate site in a new browser profile. The editor is
 * closed and the site has no notes: a scenario creates the ones it needs.
 */
export async function createContext(
  browser: BrowserContext,
  { port, key, model, mcp }: Run,
  project: string,
  { settings = {} }: Options = {},
  press = async (shortcut: string): Promise<void> => {
    throw Error('The scenario has no keyboard for ' + shortcut)
  },
) {
  const page = browser.pages()[0]
  // A browser with a window also has workers of its own extensions.
  const ours = (worker: Worker) => worker.url().endsWith('/worker.js')
  const worker =
    browser.serviceWorkers().find(ours) ||
    (await browser.waitForEvent('serviceworker', { predicate: ours, timeout: 10000 }))
  page.setDefaultTimeout(5000)

  // Playwright observes the worker before Chrome finishes installing the extension.
  await eventually(
    () =>
      worker.evaluate(() => {
        if (!chrome.action.onClicked.hasListeners()) throw Error('Toolbar listener missing')
        return (globalThis as unknown as { serviceWorker: ServiceWorker }).serviceWorker.state
      }),
    'activated',
  )

  /** One request to an extension store; resolves when its transaction is complete. */
  const database = <T = unknown>(
    store: 'settings' | 'drafts' | 'pairing' | 'pending' | 'cache',
    method: 'get' | 'getAllKeys' | 'put' | 'delete',
    ...args: unknown[]
  ) =>
    worker.evaluate(
      ({ store, method, args }) =>
        new Promise<unknown>((resolve, reject) => {
          const open = indexedDB.open('pinpeck')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            const tx = db.transaction(store, 'readwrite')
            const target = tx.objectStore(store)
            const request: IDBRequest = Reflect.apply(target[method], target, args)
            tx.oncomplete = () => resolve(request.result)
            tx.onabort = () => reject(tx.error)
            db.close()
          }
        }),
      { store, method, args },
    ) as Promise<T>

  if (settings) {
    const saved = { language: 'ru', placement: 'right', ...settings }
    await database('settings', 'put', saved, 'editor')
    await database('pairing', 'put', key, 'token')
    await worker.evaluate((placement) => chrome.storage.local.set({ placement }), saved.placement)
  }

  const serve = (url: string, body: string) =>
    page.route(url, (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'Permissions-Policy': 'microphone=()' },
        body: '<meta charset=utf-8><title>Статусы</title>' + body,
      }),
    )
  /** Open a path of this site; `body` replaces the demo markup there. */
  const visit = async (path: string, body?: string) => {
    if (body !== undefined) await serve(project + path, body)
    await page.goto(project + path)
  }
  await serve(project + '/**', demo)
  await visit('/demo')

  const root = page.locator('pinpeck-layer')
  const btn = (action: string, value?: string) =>
    root.locator('[data-action=' + action + ']' + (value ? '[data-value=' + value + ']' : '')).first()
  const comment = root.locator('#comment')
  const shot = root.locator('select#shot')
  const bubble = root.locator('aside.composer')
  const studio = root.locator('pinpeck-studio')
  const output = studio.locator('img')

  const activeTab = () =>
    worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
      return tab.id!
    })
  const session = await browser.browser()!.newBrowserCDPSession()
  const toolbar = async () => {
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] })
    const tab = targetInfos.find((target) => target.url === page.url())
    assert.ok(tab, 'Missing browser tab for the toolbar action')
    await session.send('Extensions.triggerAction', {
      id: new URL(worker.url()).hostname,
      targetId: tab.targetId,
    })
  }
  /** Send protocol commands to an extension page that is not a tab. */
  const attach = async (path: string) => {
    const { href } = new URL(path, worker.url())
    const find = async () =>
      (await session.send('Target.getTargets', { filter: [{}] })).targetInfos.find(({ url }) =>
        url.startsWith(href),
      )
    // Chrome counts a new page as open before it has its address.
    let target = await find()
    for (const deadline = Date.now() + 5000; !target && Date.now() < deadline; target = await find())
      await sleep(50)
    assert.ok(target, 'Missing ' + path)
    const { sessionId } = await session.send('Target.attachToTarget', { targetId: target.targetId })
    let last = 0
    const send = async (method: string, params: object) => {
      const id = ++last
      const reply = new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => {
          session.off('Target.receivedMessageFromTarget', receive)
          reject(Error(path + ' timed out: ' + JSON.stringify(params)))
        }, 5000)
        const receive = (event: { sessionId: string; message: string }) => {
          if (event.sessionId !== sessionId) return
          const { id: to, result, error } = JSON.parse(event.message)
          if (to !== id) return
          clearTimeout(timer)
          session.off('Target.receivedMessageFromTarget', receive)
          const problem = error?.message ?? result.exceptionDetails?.exception.description
          if (problem) reject(Error(problem))
          else resolve(result)
        }
        session.on('Target.receivedMessageFromTarget', receive)
      })
      const message = JSON.stringify({ id, method, params })
      await session.send('Target.sendMessageToTarget', { sessionId, message })
      return reply
    }
    return { send, detach: () => session.send('Target.detachFromTarget', { sessionId }) }
  }
  /** Whether the editor is open or on its way back after a reload. */
  const isOpen = async () => {
    const tab = await activeTab()
    const state = () =>
      worker.evaluate(async (tabId) => {
        if ((await chrome.storage.session.get('left:' + tabId))['left:' + tabId]) return 'waiting'
        return chrome.tabs.sendMessage(tabId, { pinpeck: 'active' }, { frameId: 0 }).catch(() => false)
      }, tab)
    let current = await state()
    while (current === 'waiting') current = await state()
    return !!current
  }
  /** Open the editor, or go on with the one that has come back after a reload. */
  const start = async (freeze = false) => {
    if (await isOpen()) return comment.waitFor()
    if (freeze) {
      await worker.evaluate(
        (id) => chrome.tabs.sendMessage(id, { pinpeck: 'activate', freeze: true }),
        await activeTab(),
      )
    } else await toolbar()
    try {
      await comment.waitFor()
    } catch (cause) {
      const state = await worker.evaluate(
        async (tabId) => ({
          badge: await chrome.action.getBadgeText({ tabId }),
          placement: (await chrome.storage.local.get('placement')).placement,
          registered: chrome.action.onClicked.hasListeners(),
        }),
        await activeTab(),
      )
      const layers = await root.count()
      throw Error('Editor activation failed: ' + JSON.stringify({ layers, ...state }), { cause })
    }
  }
  /** The draft stays, as it does after Escape. */
  const closeEditor = async () => {
    await btn('close').click()
    await root.waitFor({ state: 'detached' })
  }

  const call = (name: string, args: Record<string, unknown> = {}) => mcp(name, { project, ...args })
  const request = (id: string, init: RequestInit = {}) =>
    fetch('http://127.0.0.1:' + port + '/notes/' + id, {
      ...init,
      headers: { Authorization: 'Bearer ' + key },
    })
  const createNote = async (fields: Partial<Note> = {}) => {
    const now = new Date().toISOString()
    // The editor attaches a saved subject only where it still finds it.
    const { x, y, width: w, height: h } = (await page.locator('#titleA').boundingBox())!
    const box = { x, y, w, h }
    const note: Note = {
      id: randomUUID(),
      page: project + '/demo',
      title: 'Статусы',
      created: now,
      updated: now,
      comment: 'Saved note',
      bounds: box,
      subjects: [{ ref: 1, label: 'Работа', tag: 'button', selector: '#titleA', box, purpose: 'change' }],
      viewport: { x: 0, y: 0, w: 1360, h: 820 },
      details: '',
      pictures: [],
      resolved: false,
      ...fields,
    }
    const response = await request(note.id, { method: 'PUT', body: JSON.stringify(note) })
    assert.equal(response.status, 200, await response.text())
    return note
  }

  const drag = async (x: number, y: number, X: number, Y: number) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(X, Y, { steps: 10 })
    await page.mouse.up()
  }

  return {
    browser,
    /** Browser-wide CDP session. */
    session,
    attach,
    page,
    worker,
    /** Origin of this scenario, also the project of its notes. */
    project,
    key,
    model,
    visit,
    /** Click the extension icon. */
    toolbar,
    /** Open the editor and wait for it. */
    start,
    closeEditor,
    activeTab,
    database,
    /** Call an MCP tool for this project. */
    call,
    /** Open notes of this project as an agent lists them. */
    notes: async () => JSON.parse((await call('list_notes'))[0].text).items,
    /** A note as the service has it, with what an agent does not get. */
    stored: async (id: string): Promise<Note> => (await request(id)).json(),
    /** Save a note about the first demo button through the service, without the editor. */
    createNote,
    root,
    editor: root.getByRole('article', { name: 'Pinpeck' }),
    btn,
    comment,
    shot,
    preview: root.locator('[data-preview]'),
    clearSelection: btn('clearSelection'),
    bubble,
    studio,
    mark: (tool: string) => studio.locator('[data-studio=' + tool + ']').first(),
    output,
    /** The finished picture open in the studio, as a data URL. */
    rendered: async () => {
      await output.waitFor()
      return output.evaluate((image: HTMLImageElement) => image.src)
    },
    /** Choose pictures beside a point comment; their placeholders must not move the layout. */
    choosePreviews: async (mode: 'close' | 'pair') => {
      const count = mode === 'pair' ? 2 : 1
      await shot.evaluate((el) => {
        const root = el.getRootNode() as ShadowRoot
        const observer = new MutationObserver(() => {
          const loading = root.querySelectorAll('.pictures .skeleton')
          if (!loading.length) return
          el.setAttribute('data-loading', JSON.stringify([...loading].map((card) => card.clientHeight)))
          observer.disconnect()
        })
        observer.observe(root, { childList: true, subtree: true })
      })
      await shot.selectOption(mode)
      await btn('openPicture', mode === 'pair' ? 'screen' : 'close').waitFor()
      assert.equal(await bubble.locator('[data-action=previewPicture]').count(), count)
      const heights = await root.locator('.picture').evaluateAll((cards) => cards.map((c) => c.clientHeight))
      assert.equal(heights.length, count * 2)
      assert.equal(await shot.getAttribute('data-loading'), JSON.stringify(heights))
    },
    plane: studio.locator('.konvajs-content'),
    /** The number of checked objects in the selection. */
    count: () => root.locator('input[data-action=check]:checked').count(),
    /** Press a shortcut on the keyboard of the option `keyboard`. */
    press,
    drag,
    modifier: process.platform === 'darwin' ? '⌘' : 'Ctrl',
    freezeKey: await worker.evaluate(
      async () => (await chrome.commands.getAll()).find((c) => c.name === 'freeze')?.shortcut,
    ),
    tooltip: async (control: Locator, key?: string) => {
      const label = (await control.getAttribute('aria-label')) ?? (await control.innerText())
      assert.equal(await control.getAttribute('title'), key ? label + ' · ' + key : label)
    },
    /** Wait for the number of open notes on the list tab, then compare the toolbar icon. */
    siteCount: async (total: number) => {
      const expected = total ? String(total) : ''
      const badge = btn('mode', 'list').locator('.count')
      if (total) await badge.filter({ hasText: new RegExp('^' + expected + '$') }).waitFor({ timeout: 8000 })
      else await badge.waitFor({ state: 'detached', timeout: 8000 })
      const tab = await activeTab()
      assert.equal(await worker.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), tab), expected)
    },
    moveComment: async (box: Locator, x: number, y: number) => {
      const before = (await box.boundingBox())!
      const grip = (await box.locator('.comment-grip').boundingBox())!
      const a = grip.x + grip.width / 2
      const b = grip.y + grip.height / 2
      await drag(a, b, a - before.x + x, b - before.y + y)
      const result = (await box.boundingBox())!
      assert.ok(Math.abs(result.x - x) <= 1 && Math.abs(result.y - y) <= 1, JSON.stringify(result))
    },
    /** Observe whether the page overlay is hidden, even for one frame. */
    watchOverlay: () =>
      root.evaluateHandle((el) => {
        let hidden = false
        const observer = new MutationObserver((changes) => {
          hidden ||= changes.some(
            (ch) => ch.oldValue?.includes('opacity: 0') || (el as HTMLElement).style.opacity === '0',
          )
        })
        observer.observe(el, { attributes: true, attributeOldValue: true, attributeFilter: ['style'] })
        return (finish = false) => {
          if (finish) observer.disconnect()
          return hidden
        }
      }),
    draftAudio: async () =>
      (await database<{ audio?: { data: string } } | undefined>('drafts', 'get', page.url()))!.audio!.data,
    inspectRecording: (data: string) =>
      page.evaluate(async (bytes) => {
        const context = new OfflineAudioContext(1, 1, 48000)
        const decoded = await context.decodeAudioData(
          Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)).buffer,
        )
        const signal = decoded.getChannelData(0)
        const audible = (part: Float32Array) => part.some((n) => Math.abs(n) > 0.001)
        return {
          duration: decoded.duration,
          start: audible(signal.slice(0, 7200)),
          end: audible(signal.slice(-7200)),
        }
      }, data),
    /** Make the demo a single-page app: its first button opens a card, the second closes it. */
    setupBoard: () =>
      page.evaluate(() => {
        const open = document.querySelector('#titleA')!
        const close = document.querySelector('#titleB')!
        const board = location.href
        open.addEventListener('click', () => {
          history.pushState(null, '', '?entity=card')
          close.textContent = '×'
        })
        close.addEventListener('click', () => {
          history.replaceState(null, '', board)
          close.textContent = 'Проверка'
        })
      }),
    withDraftReadPaused: async (check: () => Promise<void>) => {
      // Keep a write transaction open so a new visit has to wait for storage.
      await worker.evaluate(
        () =>
          new Promise<void>((resolve, reject) => {
            const request = indexedDB.open('pinpeck')
            request.onerror = () => reject(request.error)
            request.onsuccess = () => {
              const db = request.result
              const tx = db.transaction('drafts', 'readwrite')
              let holding = true
              Reflect.set(globalThis, 'releaseDraft', () => {
                holding = false
              })
              const keep = () => {
                if (holding) tx.objectStore('drafts').get('hold').onsuccess = keep
                else db.close()
              }
              keep()
              resolve()
            }
          }),
      )
      try {
        await check()
      } finally {
        await worker.evaluate(() => {
          Reflect.get(globalThis, 'releaseDraft')()
          Reflect.deleteProperty(globalThis, 'releaseDraft')
        })
      }
    },
  }
}
