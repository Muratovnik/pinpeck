import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: false }

export async function check({
  page,
  worker,
  key,
  start,
  closeEditor,
  root,
  editor,
  btn,
  comment,
  drag,
  modifier,
  freezeKey,
  tooltip,
}: Context) {
  await start()
  const commands = await worker.evaluate(() => chrome.commands.getAll())
  assert.equal(commands.find((c) => c.name === 'interact')?.shortcut, 'Alt+Shift+E')
  await btn('freeze').hover()
  await tooltip(btn('freeze'), freezeKey)
  await tooltip(btn('interact'), 'Alt+Shift+E')
  assert.ok(await root.getByRole('button', { name: 'Clear selection', exact: true }).isDisabled())
  await tooltip(btn('save'), modifier + '+Enter')
  await tooltip(btn('close'))
  await tooltip(btn('parent'))
  await btn('mode', 'settings').click()
  const language = root.locator('#language')
  const fitOnResize = root.locator('#fit-on-resize')
  assert.ok(await fitOnResize.isChecked())
  await fitOnResize.uncheck()
  assert.equal(await language.inputValue(), 'en')
  await root.getByText('Editor placement').waitFor()
  await language.selectOption('ru')
  await root.locator('article[lang=ru]').waitFor()
  assert.equal(await language.inputValue(), 'ru')
  await language.click()
  await eventually(() => language.evaluate((el) => el.matches(':open')), true)
  // The pointer and the arrow keys mark one row between them.
  const marked = () =>
    language
      .locator('option')
      .evaluateAll((rows: HTMLOptionElement[]) =>
        rows
          .filter((row) => getComputedStyle(row).backgroundColor !== 'rgba(0, 0, 0, 0)')
          .map((row) => row.value),
      )
  await eventually(marked, ['ru'])
  await language.locator('option[value=en]').hover()
  await eventually(marked, ['en'])
  await page.keyboard.press('ArrowDown')
  await eventually(marked, ['ru'])
  await page.keyboard.press('Escape')
  await eventually(() => language.evaluate((el) => el.matches(':open')), false)
  assert.ok(await language.isVisible(), 'Escape closes the list and leaves the settings open')
  await root.locator('#pair').fill(key)
  await btn('pair').click()
  const done = root.getByText('Сервер подключён')
  await done.waitFor()
  await done.waitFor({ state: 'detached', timeout: 8000 })
  const atStart = (await editor.boundingBox())!
  await drag(atStart.x + 50, atStart.y + 22, 450, 44)
  const moved = (await editor.boundingBox())!
  assert.ok(moved.x > 0 && moved.x < atStart.x)
  await closeEditor()
  await start()
  assert.equal((await editor.boundingBox())!.x, moved.x)
  await btn('mode', 'settings').click()
  assert.ok(!(await fitOnResize.isChecked()), 'manual resize preference survived closing the editor')
  await fitOnResize.check()
  await btn('layout', 'left').click()
  assert.equal((await editor.boundingBox())!.x, 0)
  await btn('layout', 'right').click()
  const docked = (await editor.boundingBox())!
  assert.equal(docked.x + docked.width, await page.evaluate(() => innerWidth))
  // The scrollbar takes its room from the space beside the content, which ends where the footer does.
  const sizes = () =>
    editor.evaluate((card) => {
      const main = card.querySelector('main')!
      const end = (el: Element) => el.getBoundingClientRect().right
      const ends = [...card.querySelectorAll('.entry, .tools, .placement, footer .primary')].map(end)
      return {
        bar: main.offsetWidth > main.clientWidth,
        scrolls: main.scrollHeight > main.clientHeight,
        sideways: main.scrollWidth > main.clientWidth,
        ends: new Set(ends).size,
      }
    })
  await page.setViewportSize({ width: 1200, height: 320 })
  for (const mode of ['settings', 'edit']) {
    await btn('mode', mode).click()
    if (mode === 'edit') await comment.fill('A note to clear')
    await eventually(sizes, { bar: true, scrolls: true, sideways: false, ends: 1 })
  }
  await btn('mode', 'settings').click()
  await page.setViewportSize({ width: 1200, height: 1600 })
  await eventually(async () => (await sizes()).scrolls, false)
  // The page gets its scrollbar in the same layout.
  await page.setViewportSize({ width: 1200, height: 320 })
  const main = editor.locator('main')
  const lane = (await main.boundingBox())!
  const scrolled = async () => {
    await page.mouse.click(lane.x + lane.width - 5, lane.y + lane.height - 25)
    return main.evaluate((el) => el.scrollTop > 0)
  }
  await eventually(scrolled, true)
  await page.setViewportSize({ width: 1200, height: 800 })
  await closeEditor()
  await page.reload()
  await start()
  assert.equal(await editor.getAttribute('class'), 'right')
}
