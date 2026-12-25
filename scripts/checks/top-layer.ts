import assert from 'node:assert/strict'
import type { Context, Options } from '#scripts/check-context.ts'

export const options: Options = { settings: false }

/** Refreshes after which a password manager gives up and shows an alert over the page. */
const LIMIT = 5

// The menu does what a password manager does: another open layer makes it open again above it.
const site = `
  <style>
    [popover]{inset:auto;margin:0;border:0;padding:0;width:120px;height:60px;background:#fc6}
    #menu{left:20px;top:20px}
    #tip{left:20px;top:120px}
  </style>
  <h1>Сайт</h1>
  <div id=menu popover=manual>Menu</div>
  <div id=tip popover=manual>Tip</div>
  <script>
    let refreshes = 0
    let last = 0
    document.addEventListener('toggle', (e) => {
      last = performance.now()
      if (e.target === menu || e.target === tip || e.newState !== 'open') return
      setTimeout(() => {
        if (!menu.matches(':popover-open')) return
        refreshes++
        menu.hidePopover()
        menu.showPopover()
      }, 100)
    }, true)
    // Whether the layers stopped answering each other, and how many times the menu had to.
    function settle() {
      return new Promise((done) => {
        const timer = setInterval(() => {
          if (refreshes <= ${LIMIT} && performance.now() - last < 600) return
          clearInterval(timer)
          done(refreshes)
        }, 50)
      })
    }
  </script>`

/** The editor and a menu that both want to be on top do not raise themselves in turn forever. */
export async function check({ page, visit, start, btn, root }: Context) {
  await visit('/layers', site)
  await start()
  const open = (id: string) =>
    page.evaluate((id) => {
      const el = document.getElementById(id)!
      return new Promise<void>((resolve) => {
        const show = () => {
          el.showPopover()
          resolve()
        }
        if (!el.matches(':popover-open')) return show()
        // The event of closing comes first, or both would arrive as one.
        el.addEventListener('toggle', show, { once: true })
        el.hidePopover()
      })
    }, id)
  const settle = (): Promise<number> => page.evaluate('settle()')
  const top = (x: number, y: number) =>
    page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.localName, [x, y])

  await open('menu')
  const first = await settle()
  assert.ok(first >= 1 && first <= LIMIT, 'refreshes of the menu: ' + first)
  assert.equal(await top(60, 40), 'div', 'the menu stays above the editor')
  // A person moves between fields, and the same menu opens again.
  for (let i = 0; i < 6; i++) await open('menu')
  assert.ok((await settle()) <= LIMIT, 'a menu that opens again starts no new contest')

  await page.evaluate(() => document.getElementById('menu')!.hidePopover())
  for (let i = 0; i < 2; i++) {
    await open('tip')
    await settle()
    assert.equal(await top(60, 140), 'pinpeck-layer', 'the editor stays above a popover of the page')
  }

  await btn('mode', 'settings').click()
  const key = root.getByRole('textbox', { name: 'Pairing key' })
  await key.fill('visible')
  assert.deepEqual(
    await key.evaluate((el: HTMLInputElement) => [
      el.type,
      getComputedStyle(el).getPropertyValue('-webkit-text-security'),
    ]),
    ['text', 'disc'],
    'the key is hidden, but is not offered to password managers as a password',
  )
}
