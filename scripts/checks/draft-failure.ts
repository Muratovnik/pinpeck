import { eventually, type Context } from '#scripts/check-context.ts'

export async function check({ page, worker, start, root, comment, database }: Context) {
  await start()
  const saved = () => database<{ comment: string } | undefined>('drafts', 'get', page.url())
  await page.mouse.click(100, 65)
  // The write after the click must not take the failure meant for the text.
  await eventually(async () => !!(await saved()), true)
  await worker.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name !== 'drafts') return put.call(this, value, key)
      IDBObjectStore.prototype.put = put
      throw Error('Write unavailable')
    }
  })
  await comment.fill('lost once')
  const status = root.locator('[role=status]')
  await eventually(() => status.allInnerTexts(), ['Не удалось сохранить черновик.'])
  await comment.fill('stored')
  await eventually(async () => (await saved())?.comment, 'stored')
  await eventually(() => status.count(), 0, 'The failure is still shown after a successful write')
}
