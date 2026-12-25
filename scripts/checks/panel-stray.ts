import { eventually, type Context } from '#scripts/check-context.ts'

/** Another tab moved the editor to the side panel. Closing the one open here leaves no empty panel. */
export async function check({ start, toolbar, root, worker }: Context) {
  const panels = () =>
    worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length)
  await start()
  await worker.evaluate(() => chrome.storage.local.set({ placement: 'panel' }))
  await toolbar()
  await root.waitFor({ state: 'detached' })
  await eventually(panels, 0)
  // The next click opens the editor where the person now wants it.
  await toolbar()
  await eventually(panels, 1)
}
