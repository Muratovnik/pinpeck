import assert from 'node:assert/strict'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', commentInPanel: true } }

const head = `<!doctype html><meta charset=utf-8><title>Отчёт</title>
  <style>body{margin:40px;font:18px Arial}#stage{width:300px;height:60px;padding:12px;background:gold}</style>
  <button id=before>Начало</button><div id=stage>Загрузка отчёта</div>`
const rest = `<script>stage.textContent = 'Отчёт готов'; stage.style.background = 'lightgreen'</script>
  <button id=after style="margin-top:20px">Отправить</button>`

/** The editor stays with the tab: a reload is a part of what a person looks at, its beginning included. */
export async function check({
  attach,
  page,
  worker,
  root,
  btn,
  comment,
  count,
  toolbar,
  start,
  closeEditor,
  activeTab,
}: Context) {
  // A site that sends the end of the page only when it is told to.
  let slow = false
  let finish = () => {}
  const server = createServer((request, response: ServerResponse) => {
    if (request.url === '/favicon.ico') return response.writeHead(404).end()
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.write(head)
    if (!slow) return response.end(rest)
    finish = () => void response.end(rest)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const site = 'http://localhost:' + port
  const handedOver = () =>
    worker.evaluate(async () =>
      Object.keys(await chrome.storage.session.get()).filter((k) => k.startsWith('left:')),
    )
  const pressed = (action: string, value?: string) =>
    root
      .locator(`[data-action=${action}]${value ? `[data-value=${value}]` : ''}[aria-pressed=true]`)
      .first()
      .waitFor()
  const ready = () => root.locator('.workspace:not([inert])').waitFor()
  /** As the shortcut does, at the first moment when the page can hear it. */
  const freeze = async () => {
    const tab = await activeTab()
    const ask = (id: number) =>
      chrome.tabs.sendMessage(id, { pinpeck: 'activate', freeze: true }).catch(() => false)
    await eventually(() => worker.evaluate(ask, tab), true)
  }
  try {
    await page.goto(site + '/report')
    await start()
    await page.mouse.click(300, 90)
    await eventually(count, 1)
    await comment.fill('Почему жёлтый?')
    await btn('tool', 'box').click()

    // The page is still coming, and the editor is there with the same tool and text.
    slow = true
    await page.reload({ waitUntil: 'commit' })
    await ready()
    assert.equal(await page.evaluate(() => document.readyState), 'loading')
    await pressed('tool', 'box')
    assert.equal(await comment.inputValue(), 'Почему жёлтый?')
    assert.deepEqual(await handedOver(), [])
    // The selected element still says something else, and there is nothing wrong with that yet.
    assert.equal(await count(), 0)
    assert.equal(await root.getByText('Исходные объекты переместились').count(), 0)
    finish()
    await eventually(count, 1)
    await btn('discard').click()

    // What the page shows on its way can be frozen and chosen after it has gone.
    await page.reload({ waitUntil: 'commit' })
    await ready()
    await freeze()
    await pressed('freeze')
    finish()
    await page.waitForLoadState('load')
    await eventually(() => page.locator('#stage').textContent(), 'Отчёт готов')
    await btn('tool', 'comment').click()
    await page.mouse.click(300, 90)
    await btn('focus').filter({ hasText: 'Загрузка отчёта' }).waitFor()
    await btn('openPicture', 'close').waitFor()
    await btn('discard').click()
    await btn('freeze').click()

    // Asked for before the editor is ready, freezing waits for it. The icon does not wait for the page.
    await closeEditor()
    await page.reload({ waitUntil: 'commit' })
    await toolbar()
    await freeze()
    await pressed('freeze')
    assert.equal(await page.evaluate(() => document.readyState), 'loading')
    finish()
    await page.waitForLoadState('load')
    await btn('freeze').click()

    // Two reloads in a row, the hand and the list come back as they were.
    slow = false
    await btn('interact').click()
    await page.reload({ waitUntil: 'commit' })
    await page.reload()
    await ready()
    await pressed('interact')
    await page.locator('#before').click()
    await btn('mode', 'list').click()
    await page.reload()
    await pressed('mode', 'list')

    // A link to another page of the site takes the editor along, another site does not.
    await page.goto(site + '/other')
    await pressed('mode', 'list')
    await page.goto(`http://127.0.0.1:${port}/report`)
    await eventually(handedOver, [])
    assert.equal(await root.count(), 0)
    await page.goto(site + '/report')
    assert.equal(await root.count(), 0)

    // An editor that a person has closed stays closed.
    await start()
    await closeEditor()
    await page.reload()
    assert.deepEqual(await handedOver(), [])
    assert.equal(await root.count(), 0)

    // The browser shows a page of its own while the server restarts.
    await start()
    await page.route(site + '/**', (route) => route.abort('connectionrefused'))
    await page.reload().catch(() => {})
    await eventually(async () => (await handedOver()).length, 1)
    await page.unroute(site + '/**')
    await page.reload()
    await ready()

    // A collapsed window stays collapsed.
    await btn('mode', 'settings').click()
    await btn('layout', 'float').click()
    await root.locator('[data-action=minimize]').click()
    await page.reload()
    await root.locator('article.collapsed').waitFor()
    await root.locator('[data-action=minimize]').click()

    // The panel of the browser stays where it is, with the same document.
    await btn('mode', 'settings').click()
    await btn('layout', 'panel').click()
    const panels = () =>
      worker.evaluate(
        async () =>
          (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.SIDE_PANEL] }))
            .length,
      )
    await eventually(panels, 1)
    const panel = await attach('panel.html?')
    const inPanel = async (inspect: string) => {
      const expression = `new Promise((resolve) => {
        const look = () => {
          const root = document.querySelector('div')?.shadowRoot
          const result = root?.querySelector('.workspace:not([inert])') && (${inspect})(root)
          if (result) resolve(result)
          else requestAnimationFrame(look)
        }
        look()
      })`
      const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true }
      return (await panel.send('Runtime.evaluate', params)).result.value
    }
    await inPanel(`(root) => {
      window.stayed = true
      root.querySelector('[data-action=mode][data-value=edit]').click()
      return true
    }`)
    await inPanel(`(root) => {
      const input = root.querySelector('#comment')
      if (!input) return
      input.value = 'Из панели'
      input.dispatchEvent(new Event('input'))
      return true
    }`)
    slow = true
    await page.reload({ waitUntil: 'commit' })
    await root.waitFor({ state: 'attached' })
    assert.ok(
      await inPanel(`(root) => window.stayed && root.querySelector('#comment')?.value === 'Из панели'`),
    )
    assert.equal(await page.evaluate(() => document.readyState), 'loading')
    finish()
    slow = false
    await panel.detach()
    assert.equal(await panels(), 1)
    await page.goto(`http://127.0.0.1:${port}/report`)
    await eventually(panels, 0)
    assert.equal(await root.count(), 0)

    // Away from this computer the extension has only the access that the click on the icon gave.
    await page.route('https://pinpeck.example/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: head + rest }),
    )
    await worker.evaluate(() => chrome.storage.local.set({ placement: 'right' }))
    await page.goto('https://pinpeck.example/report')
    await toolbar()
    await root.waitFor({ state: 'attached' })
    await page.reload()
    await ready()
    await freeze()
    await pressed('freeze')
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
