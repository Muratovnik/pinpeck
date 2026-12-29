import assert from 'node:assert/strict'
import { eventually, type Context } from '#scripts/check-context.ts'

export async function check({
  attach,
  activeTab,
  page,
  worker,
  project,
  createNote,
  toolbar,
  start,
  root,
  editor,
  btn,
  comment,
  bubble,
  moveComment,
  setupBoard,
  withDraftReadPaused,
}: Context) {
  await createNote()
  await start()
  await btn('mode', 'settings').click()
  const originalWidth = await page.evaluate(() => innerWidth)
  const tab = await activeTab()
  await worker.evaluate(async (tabId) => {
    const events: string[] = []
    Reflect.set(globalThis, 'panelEvents', events)
    chrome.sidePanel.onOpened?.addListener((info) => {
      if (info.tabId === tabId) events.push('opened')
    })
    chrome.sidePanel.onClosed?.addListener((info) => {
      if (info.tabId === tabId) events.push('closed')
    })
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const ports: string[] = []
        Reflect.set(globalThis, 'panelPorts', ports)
        chrome.runtime.onConnect.addListener((port) => {
          if (port.name !== 'pinpeck-panel') return
          ports.push('connected')
          port.onDisconnect.addListener(() => ports.push('disconnected'))
        })
      },
    })
  }, tab)
  await btn('layout', 'panel').click()
  const panels = () =>
    worker.evaluate(async (tabId) => {
      const expected = chrome.runtime.getURL('panel.html?tab=' + tabId)
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })
      return contexts.map(({ documentUrl }) => documentUrl === expected)
    }, tab)
  const checkPanel = async () => {
    await page.waitForFunction((width) => innerWidth < width, originalWidth)
    await root.locator('canvas').first().waitFor({ state: 'attached' })
    await editor.waitFor({ state: 'hidden' })
    // The document of a panel that is closing can still be listed for a moment.
    await eventually(panels, [true])
  }
  const closePanel = async () => {
    await worker.evaluate((tabId) => chrome.sidePanel.close({ tabId }), tab)
    try {
      await root.waitFor({ state: 'detached' })
      await page.waitForFunction((width) => innerWidth === width, originalWidth)
      await eventually(panels, [])
    } catch (cause) {
      const width = await page.evaluate(() => innerWidth)
      const contexts = await panels()
      const state = await worker.evaluate(async (tabId) => {
        const active = await chrome.tabs.sendMessage(tabId, { pinpeck: 'active' }, { frameId: 0 })
        const [page] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => Reflect.get(globalThis, 'panelPorts'),
        })
        return { active, ports: page.result, events: Reflect.get(globalThis, 'panelEvents') }
      }, tab)
      throw Error('Panel close failed: ' + JSON.stringify({ originalWidth, width, contexts, ...state }), {
        cause,
      })
    }
    assert.equal(
      await worker.evaluate(async () => (await chrome.storage.local.get('placement')).placement),
      'panel',
    )
  }
  await checkPanel()
  await closePanel()
  await toolbar()
  await checkPanel()
  await toolbar()
  await root.waitFor({ state: 'detached' })
  await page.waitForFunction((width) => innerWidth === width, originalWidth)
  await page.reload()
  await toolbar()
  await checkPanel()
  // The panel document may survive navigation even though the old editor port
  // is gone. Check the actual panel contents, not just its width or existence.
  await page.goto(project + '/panel-navigation')
  await toolbar()
  await checkPanel()
  const panel = await attach('panel.html?')
  /** Repeat a look at the panel until it returns something. Its clicks count as a person's. */
  const inPanel = async (inspect: string | ((root: ShadowRoot) => string | undefined)): Promise<string> => {
    const expression = `new Promise(resolve => {
      const inspect = () => {
        const root = document.querySelector('div')?.shadowRoot
        const result = root?.querySelector('#comment') && (${inspect})(root)
        if (result !== undefined && result !== null) resolve(result)
        else requestAnimationFrame(inspect)
      }
      inspect()
    })`
    const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true }
    return (await panel.send('Runtime.evaluate', params)).result.value
  }
  try {
    assert.equal(await inPanel((root) => root.querySelector('.count')?.textContent ?? undefined), '1')
    await setupBoard()
    await inPanel((root) => {
      root.host.setAttribute('data-session', 'board')
      const input = root.querySelector<HTMLTextAreaElement>('#comment')!
      input.value = 'Panel draft'
      input.dispatchEvent(new Event('input'))
      root.querySelector<HTMLButtonElement>('[data-action=interact]')!.click()
      return 'sent'
    })
    const panelDraft = () =>
      inPanel((root) => {
        if (root.querySelector('.workspace[inert]')) return
        if (root.querySelector<HTMLTextAreaElement>('#comment')!.value !== 'Panel draft') return
        if (root.querySelector('[data-action=interact][aria-pressed=true]'))
          return (
            root.host.getAttribute('data-session') +
            '/' +
            root.querySelector<HTMLTextAreaElement>('#comment')!.value
          )
      })
    assert.equal(await panelDraft(), 'board/Panel draft')
    const layer = await root.elementHandle()
    await withDraftReadPaused(async () => {
      await page.locator('#titleA').click()
      assert.equal(
        await inPanel((root) => {
          const workspace = root.querySelector('.workspace[inert]')
          if (!workspace) return
          const hint = workspace.querySelector('.draft-loading')
          if (!hint || getComputedStyle(hint).visibility !== 'visible') return
          const input = root.querySelector<HTMLTextAreaElement>('#comment')!
          input.focus()
          return JSON.stringify({
            locked: root.activeElement !== input,
            opacity: getComputedStyle(workspace).opacity,
            count: workspace.querySelector('.count')?.textContent,
            text: input.value,
          })
        }),
        JSON.stringify({ locked: true, opacity: '1', count: '1', text: 'Panel draft' }),
      )
    })
    assert.equal(await panelDraft(), 'board/Panel draft')
    await inPanel((root) => {
      const input = root.querySelector<HTMLTextAreaElement>('#comment')!
      input.focus()
      if (root.activeElement !== input) throw Error('Input remained locked')
      input.value = 'Card only'
      input.dispatchEvent(new Event('input'))
      return 'sent'
    })
    await page.locator('#titleB').click()
    await checkPanel()
    assert.ok(await layer.evaluate((el) => el.isConnected))
    assert.equal(await panelDraft(), 'board/Panel draft')
    await page.locator('#titleA').click()
    assert.equal(
      await inPanel((root) => {
        const input = root.querySelector<HTMLTextAreaElement>('#comment')!
        if (input.value === 'Card only' && !input.closest('[inert]')) return input.value
      }),
      'Card only',
    )
    // Letters that come faster than the page answers stay.
    await inPanel((root) => {
      const input = root.querySelector<HTMLTextAreaElement>('#comment')!
      input.focus()
      input.select()
      return 'selected'
    })
    for (const text of 'Card typed fast') await panel.send('Input.insertText', { text })
    await page.evaluate(() => {})
    assert.equal(
      await inPanel((root) => root.querySelector<HTMLTextAreaElement>('#comment')!.value),
      'Card typed fast',
    )
    await inPanel((root) => {
      root.querySelector<HTMLButtonElement>('[data-action=tool][data-value=comment]')!.click()
      return 'sent'
    })
    await root.locator('canvas[tabindex]:visible').waitFor()
    await page.mouse.click(82, 68)
    await bubble.waitFor()
    assert.equal(await comment.inputValue(), 'Card typed fast')
    // The element goes away during typing. The panel is another document, so the letters stop here:
    // the site must not take them for its shortcuts.
    await page.evaluate(() => {
      document.addEventListener('keydown', ({ key }) => (document.body.dataset.heard = key))
      document.querySelector('#titleA')!.remove()
    })
    await bubble.waitFor({ state: 'detached' })
    await page.keyboard.type('x')
    assert.equal(await page.locator('body').getAttribute('data-heard'), null)
    await inPanel((root) => {
      root.querySelector<HTMLButtonElement>('[data-action=refresh]:enabled')?.click()
      return root.querySelector('[data-action=refresh]:enabled') ? undefined : 'live'
    })
    await root.locator('canvas[tabindex]:visible').waitFor()
    await page.mouse.click(400, 123)
    await bubble.waitFor()
    await comment.fill('Beside the pin')
    await moveComment(bubble, 420, 211)
    await bubble.locator('[data-action=dockComment]').click()
    assert.equal(
      await inPanel((root) => {
        const value = root.querySelector<HTMLTextAreaElement>('#comment')!.value
        if (value === 'Beside the pin') return value
      }),
      'Beside the pin',
    )
    // The keys go to the page after a click there, so the field in the panel has no caret.
    const other = (await page.getByText('Подписать').boundingBox())!
    await page.mouse.click(other.x + 5, other.y + 5)
    assert.equal(
      await inPanel((root) => {
        if (root.querySelector('.tree [data-action=focus]')?.textContent?.trim() !== 'Подписать') return
        return root.activeElement?.id || 'nothing'
      }),
      'nothing',
    )
    // The panel is another document than the page: it writes to the clipboard itself.
    await page.evaluate(() =>
      addEventListener('paste', ({ clipboardData }) => {
        const read = (type: string) => clipboardData!.getData(type)
        Object.assign(window, { pasted: { text: read('text/plain'), html: read('text/html') } })
      }),
    )
    const pasted = async () => {
      await page.keyboard.press('ControlOrMeta+V')
      return page.evaluate(() => Reflect.get(window, 'pasted') as { text: string; html: string })
    }
    const copy = (action: string, status: string) =>
      inPanel(
        `(root) => {
          const status = root.querySelector('[role=status]')?.textContent.trim()
          if (status === ${JSON.stringify(status)}) return status
          if (!root.host.dataset.${action}) root.querySelector('footer [data-action=${action}]').click()
          root.host.dataset.${action} = 'clicked'
        }`,
      )
    await copy('copy', 'Текст скопирован')
    assert.match((await pasted()).text, /Beside the pin/)
    await copy('copyFigma', 'Скопировано для Figma. Вставьте на холст.')
    const { text, html } = await pasted()
    assert.match(text, /^<svg/)
    assert.match(html, /figh2d/)
  } finally {
    await panel.detach()
  }
  await closePanel()
  // No preloaded content script here. The toolbar must grant activeTab and inject it.
  await page.route('https://pinpeck.example/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<button>Example</button>' }),
  )
  await page.goto('https://pinpeck.example/board')
  await toolbar()
  await checkPanel()
  await closePanel()
}
