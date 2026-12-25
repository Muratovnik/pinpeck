import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { keyboard: true }

// The tip lives only while the pointer is over its button, which is what freezing is for.
const site = `
  <style>
    body{margin:40px;font:18px Arial}
    #tip{display:none;padding:8px}
    button:hover+#tip{display:block}
  </style>
  <button id=save>Сохранить</button><span id=tip>Подсказка</span>`

/** Shortcuts reach the extension through the browser, as they do from a keyboard. */
export async function check({
  browser,
  page,
  worker,
  visit,
  root,
  btn,
  comment,
  press,
  closeEditor,
  notes,
}: Context) {
  await visit('/keyboard', site)
  await page.bringToFront()
  const shortcuts = () =>
    worker.evaluate(async () =>
      Object.fromEntries((await chrome.commands.getAll()).map(({ name, shortcut }) => [name, shortcut])),
    )
  const { annotate, freeze, interact } = await shortcuts()
  const pressed = (action: string) => () => btn(action).getAttribute('aria-pressed')

  await page.locator('#save').hover()
  await page.locator('#tip').waitFor()
  const tip = (await page.locator('#tip').boundingBox())!
  await press(freeze!)
  await comment.waitFor()
  await eventually(pressed('freeze'), 'true', 'the shortcut freezes the page')
  // The pointer leaves the button, and the tip can still be chosen.
  await page.mouse.click(tip.x + 20, tip.y + 10)
  await eventually(async () => (await btn('focus').textContent())?.trim(), 'Подсказка')
  await closeEditor()

  await press(annotate!)
  await comment.waitFor()
  assert.equal(await pressed('freeze')(), 'false')
  await press(interact!)
  await eventually(pressed('interact'), 'true')
  await press(interact!)
  await eventually(pressed('interact'), 'false')

  // The focus is on the page, so the page hears the keys and not the editor.
  await page.mouse.click(60, 50)
  await comment.fill('Крупнее')
  const surface = root.locator('canvas').nth(1)
  await surface.focus()
  assert.ok(await surface.evaluate((el) => el.matches(':focus')))
  await press('Ctrl+Enter')
  await eventually(async () => (await notes()).map((note: { comment: string }) => note.comment), ['Крупнее'])
  await closeEditor()

  // A person removed the shortcut on the page of Chrome that has them.
  const extensions = await browser.newPage()
  await extensions.goto('chrome://extensions/shortcuts')
  await extensions.evaluate(
    (extensionId) =>
      Reflect.get(chrome, 'developerPrivate').updateExtensionCommand({
        extensionId,
        commandName: 'freeze',
        keybinding: '',
      }),
    new URL(worker.url()).hostname,
  )
  await extensions.close()
  await eventually(async () => (await shortcuts()).freeze, '')
  await page.bringToFront()
  await press(freeze!)
  // Keys arrive in order: the editor that this one opens would find the page frozen.
  await press(annotate!)
  await comment.waitFor()
  assert.equal(await pressed('freeze')(), 'false', 'a removed shortcut freezes nothing')
}
