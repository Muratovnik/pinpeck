import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

const site = 'http://plain.test'

/** Plain HTTP pages have neither `crypto.randomUUID` nor `navigator.clipboard`. */
export async function check({ page, start, btn, comment, root, call }: Context) {
  await page.route(site + '/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Plain</title><textarea id="paste"></textarea>' }),
  )
  await page.goto(site + '/page')
  assert.equal(await page.evaluate(() => isSecureContext), false)
  await start()
  await page.mouse.click(60, 30)
  await comment.fill('Saved over HTTP')
  await root.locator('footer [data-action=copy]').click()
  await root.locator('[role=status]').filter({ hasText: 'Copied' }).waitFor()
  await btn('save').click()
  await eventually(
    async () =>
      JSON.parse((await call('list_notes', { project: site }))[0].text).items.map(
        (note: { comment: string }) => note.comment,
      ),
    ['Saved over HTTP'],
  )
  await btn('close').click()
  await root.waitFor({ state: 'detached' })
  await page.locator('#paste').focus()
  await page.keyboard.press('ControlOrMeta+V')
  assert.match(await page.locator('#paste').inputValue(), /Saved over HTTP/)
}
