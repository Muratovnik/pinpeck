import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const body = `
  <style>
    body{margin:0;font:16px/20px Arial}
    section{position:absolute;left:60px;top:120px;width:400px;padding:20px;background:#eee}
    h2{margin:0 0 12px;font-size:20px;line-height:24px}
    button{position:absolute;top:40px;height:30px;left:60px}
  </style>
  <button id="next">Next</button>
  <section><h2>Question 1</h2><p>Answer it</p></section>
  <script>
    let number = 1
    next.onclick = () => (document.querySelector('h2').textContent = 'Question ' + ++number)
  </script>`

/** The way to the next state is left and taken again: by closing, cancelling and other addresses. */
export async function check({
  page,
  project,
  visit,
  start,
  closeEditor,
  btn,
  root,
  comment,
  call,
  notes,
  worker,
  database,
}: Context) {
  const home = project + '/return'
  await visit('/return', body)
  await start()
  const steps = root.locator('[data-steps]')
  const list = root.locator('[data-changes]')
  const tile = (index: number) => root.locator(`[data-action=openMoment][data-index="${index}"]`)
  const pictured = () => btn('openPicture', 'close').waitFor()
  const begin = async (text: string) => {
    const { x, y } = (await page.locator('h2').boundingBox())!
    await page.mouse.click(x + 20, y + 12)
    await pictured()
    await comment.fill(text)
    await btn('addMoment').click()
    await btn('captureMoment').waitFor()
  }
  const capture = async () => {
    await btn('captureMoment').click()
    await pictured()
    await tile(1).and(root.locator('[aria-pressed=true]')).waitFor()
  }
  const saved = async (text: string) => {
    const find = async () => (await notes()).filter((item: { comment: string }) => item.comment === text)
    await eventually(async () => (await find()).length, 1)
    const [{ text: answer }] = await call('read_note', { id: (await find())[0].id })
    return JSON.parse(answer).states[0]
  }

  // Nobody saw the page before the editor was opened again, so what has changed is not known.
  await begin('closed')
  await page.locator('#next').click()
  await steps.filter({ hasText: 'Next' }).waitFor()
  await comment.fill('typed on the way')
  await closeEditor()
  await start()
  await btn('captureMoment').waitFor()
  assert.equal(await comment.inputValue(), 'typed on the way')
  await steps.filter({ hasText: 'Next' }).waitFor()
  await capture()
  assert.equal(await list.count(), 0)
  await btn('save').click()
  const { comment: text, pageData } = await saved('closed')
  assert.equal(text, 'typed on the way')
  assert.equal(pageData.steps.length, 1)
  assert.ok(!('changes' in pageData))

  // The words for the next state go only with a yes. The next attempt knows what was done before.
  await begin('cancelled')
  await page.locator('#next').click()
  await comment.fill('do not lose me')
  assert.ok(await tile(0).isDisabled())
  let answer = false
  page.on('dialog', (dialog) => void (answer ? dialog.accept() : dialog.dismiss()))
  await btn('cancelMoment').click()
  assert.equal(await comment.inputValue(), 'do not lose me')
  answer = true
  await btn('cancelMoment').click()
  await btn('captureMoment').waitFor({ state: 'detached' })
  assert.equal(await comment.inputValue(), 'cancelled')
  await btn('addMoment').click()
  await steps.filter({ hasText: 'Next' }).waitFor()
  await capture()
  await list.locator('summary').click()
  await list.locator('li').filter({ hasText: '«Question 2» → «Question 3»' }).waitFor()
  await btn('save').click()
  await saved('cancelled')

  // The address changes twice before the editor has arrived at the first of them.
  await begin('moved')
  await page.evaluate(() => {
    history.pushState(null, '', '?step=first')
    history.replaceState(null, '', '?step=second')
    document.querySelector<HTMLElement>('#next')!.click()
  })
  await steps.filter({ hasText: 'address /return?step=…' }).waitFor()
  await comment.fill('after both')
  await capture()

  // The service answers after the page has gone on. The saved note does not come back as a draft.
  await worker.evaluate(() => {
    const { fetch } = globalThis
    const held = Object.assign(globalThis, { held: { asked: false, answer: () => {} } }).held
    globalThis.fetch = async (input, init) => {
      if (init?.method !== 'PUT') return fetch(input, init)
      globalThis.fetch = fetch
      held.asked = true
      await new Promise<void>((resolve) => (held.answer = resolve))
      return fetch(input, init)
    }
  })
  const held = (action: 'asked' | 'answer') =>
    worker.evaluate((name) => {
      const { held } = globalThis as unknown as { held: { asked: boolean; answer: () => void } }
      return name === 'asked' ? held.asked : (held.answer(), true)
    }, action)
  await btn('save').click()
  await eventually(() => held('asked'), true)
  await page.evaluate(() => history.pushState(null, '', '/elsewhere'))
  await root.locator('#comment:placeholder-shown').waitFor()
  await held('answer')
  const { page: address, pageData: moved } = await saved('moved')
  assert.equal(address, home + '?step=second')
  assert.deepEqual(
    moved.steps.map(({ kind, value }: { kind: string; value?: string }) => [kind, value]),
    [['address', home + '?step=…']],
  )
  assert.equal(moved.changes.find(({ tag }: { tag: string }) => tag === 'h2').text.to, 'Question 4')
  assert.equal(await tile(0).count(), 0)
  await eventually(() => database('drafts', 'get', home), undefined)
}
