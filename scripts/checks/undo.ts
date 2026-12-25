import assert from 'node:assert/strict'
import type { Context, Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

/** A step that cannot return leaves the selection, its screenshot and the mask on it alone. */
export async function check({ page, visit, start, btn, mark, plane, drag, root, count, comment }: Context) {
  await visit(
    '/undo',
    `<style>button{position:absolute;left:100px;width:200px;height:80px;border:0}</style>
     <button id="first" style="top:100px">First</button><button style="top:400px">Second</button>`,
  )
  await start()
  await page.mouse.click(200, 140)
  await btn('openPicture').waitFor()
  await page.mouse.click(200, 440)
  await btn('openPicture').waitFor()
  await comment.fill('Second is the one')
  await btn('openPicture').click()
  await mark('mask').click()
  const { x, y, width, height } = (await plane.boundingBox())!
  await drag(x + width / 2 - 30, y + height / 2 - 15, x + width / 2 + 30, y + height / 2 + 15)
  await mark('done').click()
  await btn('openPicture').waitFor()
  const picture = () => root.locator('[data-action=openPicture] img').getAttribute('src')
  const before = await picture()
  const masked = root.locator('[data-masked]')
  await masked.waitFor()

  await page.evaluate(() => document.querySelector('#first')!.remove())
  await btn('undo').click()
  await root.locator('[role=status]').filter({ hasText: 'This step cannot be restored' }).waitFor()
  assert.equal(await picture(), before)
  assert.equal(await masked.count(), 1)
  assert.equal(await count(), 1)
  assert.equal(await root.locator('[data-action=focus]').innerText(), 'Second')
  assert.equal(await comment.inputValue(), 'Second is the one')
  assert.ok(await btn('save').isEnabled())
}
