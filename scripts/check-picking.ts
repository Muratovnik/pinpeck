import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import type { Browser } from 'playwright-core'
import { build } from 'vite'
import type { Snapshot, Tool } from '#src/pick/types.ts'

type Picking = typeof import('#src/pick/index.ts') & typeof import('#src/pick/catalog.ts')
declare global {
  // The page side of the picking checks. The extension has none of these.
  var picking: Picking
  var picker: ReturnType<Picking['createPicker']>
  var refs: ReturnType<Picking['catalog']>
  var draft: () => Snapshot
}

async function bundle(module: string) {
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      lib: {
        entry: fileURLToPath(import.meta.resolve(`#src/pick/${module}.ts`)),
        formats: ['iife'],
        name: 'part',
      },
      write: false,
    },
  })
  assert.ok(Array.isArray(result))
  return result[0].output[0].code + ';globalThis.picking = { ...globalThis.picking, ...part }'
}

/** A page that runs the picker alone, without the editor around it. */
export async function pickingPage(browser: Browser) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
  await page.setContent('<!doctype html><style>body{margin:0;font:14px Arial}</style>')
  for (const module of ['index', 'catalog']) {
    await page.addScriptTag({ content: `{${await bundle(module)}}` })
  }
  return {
    page,
    /** Replace the page and start picking on it. Popovers in the markup are shown first. */
    open: (html: string, { tool = 'comment' as Tool, frozen = false } = {}) =>
      page.evaluate(
        ({ html, tool, frozen }) => {
          globalThis.picker?.destroy()
          document.querySelector('pinpeck-layer')?.remove()
          document.body.innerHTML = html
          for (const el of document.querySelectorAll<HTMLElement>('[popover]')) el.showPopover()
          const host = document.createElement('pinpeck-layer')
          host.style.cssText = 'position:fixed;inset:0;z-index:2147483647'
          host.popover = 'manual'
          host.style.cssText += ';width:100vw;height:100vh;padding:0;border:0;margin:0;background:none'
          const canvas = document.createElement('canvas')
          canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh'
          host.attachShadow({ mode: 'open' }).append(canvas)
          document.documentElement.append(host)
          host.showPopover()
          globalThis.refs = picking.catalog()
          globalThis.picker = picking.createPicker(
            canvas,
            (updates) => refs.rebuild(picker.state.choices, updates),
            () => {},
            refs.caption,
            frozen,
            tool,
          )
          globalThis.draft = () =>
            JSON.parse(
              JSON.stringify({
                outlines: picker.state.outlines,
                bounds: picker.state.bounds,
                subjects: refs.subjects(),
                excluded: refs.subjects(false),
                adjustment: refs.adjustment(picker.state),
              }),
            )
        },
        { html, tool, frozen },
      ),
    async click(selector: string) {
      const { x, y, width, height } = (await page.locator(selector).first().boundingBox())!
      await page.mouse.click(x + width / 2, y + height / 2)
    },
    async drag(x: number, y: number, X: number, Y: number) {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(X, Y, { steps: 4 })
      await page.mouse.up()
    },
    /** Ids of the checked targets, or tag names where there is no id. */
    chosen: () =>
      page.evaluate(() =>
        picker.state.choices.filter((c) => c.active).map(({ el }) => el.id || el.localName),
      ),
  }
}
