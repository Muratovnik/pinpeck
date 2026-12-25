import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Context } from '#scripts/check-context.ts'
import { call, evaluate, layers, open, texts, type Result } from '#scripts/figma-copy.ts'

const font = readFileSync(join(process.env.WINDIR ?? 'C:/Windows', 'Fonts/arial.ttf'))
const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0h20v20z"/></svg>'
const goods = Array.from({ length: 90 }, (_, i) => 'Tea ' + i)

/** Components inside of a component. Each has an icon that is cut out of a color, as documentation sites do. */
const body = `<!doctype html><title>Shop</title>
<style>
  @font-face { font-family: 'Shop Sans'; src: url(/shop.ttf) }
  body { margin: 40px; font: 16px/24px 'Shop Sans' }
</style>
<shop-list></shop-list><p id="next">Next</p>
<script>
  const define = (name, markup) =>
    customElements.define(name, class extends HTMLElement {
      connectedCallback() {
        // The exporter moves its copy of the element.
        if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).innerHTML = markup
      }
    })
  define('shop-icon', \`<style>
    i { display: inline-block; width: 20px; height: 20px; background: rgb(1, 130, 60); mask: url(/icon.svg) center / contain no-repeat }
  </style><i></i>\`)
  define('shop-list', \`<style>
    p { margin: 0; border: 4px solid; border-image: url(/icon.svg?border) 4; background: url(/icon.svg?background) }
  </style>${goods.map((name) => `<p>${name} <shop-icon></shop-icon></p>`).join('')}\`)
</script>`

/** A copy of a page made of components comes to its end, also when the site stops answering. */
export async function check({ browser }: Context) {
  let silent = false
  const server = createServer(({ url }, response) => {
    if (url === '/') return response.setHeader('content-type', 'text/html').end(body)
    response.setHeader('cache-control', 'no-store')
    if (url === '/shop.ttf') return response.setHeader('content-type', 'font/ttf').end(font)
    if (!url!.startsWith('/icon.svg')) return response.writeHead(404).end()
    if (!silent) response.setHeader('content-type', 'image/svg+xml').end(icon)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as AddressInfo
    for (const later of [false, true]) {
      // The page itself has always got its pictures.
      silent = false
      const { session, world } = await open(await browser.newPage(), `http://localhost:${port}/`)
      silent = later
      await evaluate(session, world!, () => chrome.runtime.sendMessage({ pinpeck: 'figma', args: [] }))
      const copy = async (selected: string): Promise<Result> => {
        const result = await Promise.race([evaluate(session, world!, call, selected, ''), sleep(20000)])
        assert.ok(result, `${selected} is never copied${silent ? ' without pictures' : ''}`)
        assert.equal(result.key, undefined, `${result.key} ${result.cause}`)
        return result
      }
      const list = await copy('shop-list')
      assert.deepEqual(texts(list), goods)
      const icons = layers(list).filter(({ attributes }) => attributes?.currentSrc?.includes('svg'))
      assert.equal(icons.length, silent ? 0 : goods.length)
      assert.ok(!/icon\.svg|localhost/.test(list.svg!), 'an address of the page')
      assert.deepEqual(texts(await copy('#next')), ['Next'])
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
