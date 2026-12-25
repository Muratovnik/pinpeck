import assert from 'node:assert/strict'
import { launchExtension } from '#scripts/chromium.ts'

/**
 * Copies an element for Figma with the extension as it is installed. The browser scenarios run a
 * build of their own, so only this shows a file that did not get into the package.
 */
export async function checkExtension(extension: string) {
  const browser = await launchExtension(extension)
  try {
    const page = browser.pages()[0]
    page.setDefaultTimeout(5000)
    const url = 'http://localhost:46999/'
    const body = `<!doctype html><title>Shop</title>
      <section aria-label="Card" style="position:absolute;left:100px;top:100px;width:300px;height:200px;background:#eef">
        <p>Order 17</p>
      </section>
      <script>
        addEventListener('paste', (event) => (window.pasted = event.clipboardData.getData('text/html')))
      </script>`
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body }))
    await page.goto(url)
    const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'))
    const activate = () =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true })
        await chrome.tabs.sendMessage(tab.id!, { pinpeck: 'activate' }, { frameId: 0 })
      })
    const until = async <T>(what: string, read: () => Promise<T | undefined>) => {
      for (let i = 0; i < 100; i++) {
        const value = await read().catch(() => undefined)
        if (value !== undefined) return value
        await page.waitForTimeout(50)
      }
      throw Error('Timed out: ' + what)
    }

    // The editor of a production build is in a closed shadow root, which only the debugger can see.
    const session = await browser.newCDPSession(page)
    type Found = { nodeId: number; text: string; off: boolean }
    const find = async (attribute: string, value: string): Promise<Found | undefined> => {
      const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true })
      const words = (node: typeof root): string =>
        (node.nodeType === 3 ? node.nodeValue : '') + (node.children ?? []).map(words).join('')
      const queue = [root]
      for (let node = queue.pop(); node; node = queue.pop()) {
        const { attributes = [] } = node
        if (attributes.some((name, i) => i % 2 === 0 && name === attribute && attributes[i + 1] === value))
          return { nodeId: node.nodeId, text: words(node), off: attributes.includes('disabled') }
        queue.push(...(node.children ?? []), ...(node.shadowRoots ?? []))
      }
    }
    await until('the content script', () => activate().then(() => true))
    await until('the editor', () => find('data-action', 'copyFigma'))
    await page.mouse.click(300, 250)
    const button = await until('the selection', async () => {
      const found = await find('data-action', 'copyFigma')
      return found && !found.off ? found : undefined
    })
    const { model } = await session.send('DOM.getBoxModel', { nodeId: button.nodeId })
    const [x, y, , , X, Y] = model.content
    await page.mouse.click((x + X) / 2, (y + Y) / 2)
    const said = await until('the answer', async () => {
      const text = (await find('role', 'status'))?.text.trim()
      return text && !text.startsWith('Preparing') ? text : undefined
    })
    assert.match(said, /^Copied for Figma/)
    await page.keyboard.press('Escape')
    const pasted = await until('the layers', async () => {
      await page.keyboard.press('ControlOrMeta+V')
      return page.evaluate(() => Reflect.get(window, 'pasted') as string | undefined)
    })
    const layers = Buffer.from(pasted.split('(figh2d)')[1].split('(/figh2d)')[0], 'base64').toString('utf8')
    assert.match(layers, /Order 17/)
  } finally {
    await browser.close()
  }
}
