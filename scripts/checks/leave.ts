import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

type Draft = { comment: string; audio?: { data: string } } | undefined

/** Closing the editor or leaving the page keeps the draft and what was recorded so far. */
export async function check({
  browser,
  page,
  project,
  visit,
  start,
  btn,
  comment,
  root,
  toolbar,
  database,
  attach,
}: Context) {
  await browser.grantPermissions(['microphone'])
  const leave: Record<string, () => Promise<unknown>> = {
    close: () => btn('close').click(),
    icon: () => toolbar(),
    address: () => page.evaluate(() => history.replaceState(null, '', '?tab=2')),
    navigation: () => page.goto(project + '/elsewhere'),
  }
  const draft = (path: string) => database<Draft>('drafts', 'get', project + path)
  const speak = async () => {
    await btn('recordVoice').click()
    await btn('stopVoice').waitFor()
    await root.getByRole('timer').filter({ hasText: '0:01' }).first().waitFor()
  }
  const record = async (path: string) => {
    await visit(path)
    await start()
    await comment.fill(path)
    await speak()
  }
  for (const [name, action] of Object.entries(leave)) {
    await record('/' + name)
    await action()
    await eventually(async () => !!(await draft('/' + name))?.audio?.data, true, name)
    assert.equal((await draft('/' + name))!.comment, '/' + name)
  }
  // An app shows another card at a new address without loading the page again.
  await visit('/app')
  await page.evaluate(() => history.pushState(null, '', '?card=1'))
  await start()
  await comment.fill('Card 1')
  await speak()
  await page.goto(project + '/elsewhere')
  await eventually(async () => !!(await draft('/app?card=1'))?.audio?.data, true, 'app')
  assert.equal((await draft('/app?card=1'))!.comment, 'Card 1')
  assert.equal(await draft('/app'), undefined)
  // Another site shows its page in another process, and the last letters come from the old one.
  await browser.route('https://pinpeck.example/**', (route) => route.fulfill({ body: 'Example' }))
  await visit('/letters')
  await start()
  await comment.fill('Last letters')
  await page.goto('https://pinpeck.example/')
  await eventually(async () => (await draft('/letters'))?.comment, 'Last letters')
  // The browser ends the track of an unplugged microphone.
  await record('/unplugged')
  const recorder = await attach('recorder.html')
  const { result } = await recorder.send('Runtime.evaluate', { expression: 'MediaStreamTrack.prototype' })
  const { objects } = await recorder.send('Runtime.queryObjects', { prototypeObjectId: result.objectId })
  await recorder.send('Runtime.callFunctionOn', {
    objectId: objects.objectId,
    functionDeclaration: `function () { for (const track of this) track.dispatchEvent(new Event('ended')) }`,
  })
  await root.getByText('The microphone disconnected.').first().waitFor()
  await btn('playAudio').waitFor()
  await eventually(async () => !!(await draft('/unplugged'))?.audio?.data, true)

  await visit('/close')
  await start()
  assert.equal(await comment.inputValue(), '/close')
  await btn('playAudio').waitFor()

  // Discarding is the one deliberate way to lose them.
  await btn('discard').click()
  await eventually(async () => await draft('/close'), undefined)
  assert.equal(await comment.inputValue(), '')
  await record('/discard')
  await btn('discard').click()
  await btn('recordVoice').waitFor()
  await btn('close').click()
  await eventually(async () => await draft('/discard'), undefined)
}
