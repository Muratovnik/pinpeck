import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const body = `
  <style>
    body{margin:0;font:16px/20px Arial}
    section{position:absolute;left:60px;top:120px;width:400px;padding:20px;background:#eee}
    h2{margin:0 0 12px;font-size:20px;line-height:24px}
    button{position:absolute;top:40px;height:30px}
    #next{left:60px}#hint{left:200px}
  </style>
  <button id="next">Next</button><button id="hint">Hint</button>
  <section id="card"><h2>First question</h2><p>Answer it</p></section>
  <script>
    next.onclick = () => (document.querySelector('h2').textContent = 'Second question')
    hint.onclick = () => card.insertAdjacentHTML('beforeend', '<small>Take your time</small>')
  </script>`

/** What the user edits belongs to the state it was made in and is not a change of the page. */
export async function check({ page, visit, start, btn, root, comment, call, notes, count }: Context) {
  await visit('/states', body)
  await start()
  const title = () => page.locator('h2').textContent()
  const field = root.locator('textarea.typing')
  const edits = root.locator('.edits li')
  const list = root.locator('[data-changes]')
  const tile = (index: number) => root.locator(`[data-action=openMoment][data-index="${index}"]`)
  const pictured = () => btn('openPicture', 'close').waitFor()
  const retitle = async (text: string) => {
    const { x, y } = (await page.locator('h2').boundingBox())!
    await page.mouse.dblclick(x + 20, y + 12)
    await field.fill(text)
    await field.press('Enter')
    await field.waitFor({ state: 'detached' })
    await edits.filter({ hasText: text }).waitFor()
    await eventually(title, text)
  }

  await retitle('Which color?')
  await pictured()
  await comment.fill('@1 is a question')
  await btn('addMoment').click()
  await btn('captureMoment').waitFor()
  assert.equal(await title(), 'First question', 'the page keeps an edit while it goes to the next state')
  assert.equal(await edits.count(), 0)
  await page.locator('#next').click()
  await btn('captureMoment').click()
  await pictured()
  assert.equal(await count(), 1)
  await list.locator('summary').click()
  const changed = list.locator('li').filter({ hasText: '«First question» → «Second question»' })
  await changed.waitFor()

  await retitle('How long?')
  await pictured()
  await comment.fill('@1 as well')
  // More is done on the page with the edit in place.
  await btn('interact').click()
  await page.locator('#hint').click()
  await btn('interact').click()
  await list.locator('li').filter({ hasText: 'Take your time' }).waitFor()
  await changed.waitFor()
  assert.equal(await title(), 'How long?')
  assert.doesNotMatch(await list.innerText(), /How long/)
  await pictured()

  // The page has gone on, so the first state only tells about its edit.
  await tile(0).click()
  await edits.filter({ hasText: 'Which color?' }).waitFor()
  assert.equal(await edits.count(), 1)
  assert.equal(await title(), 'Second question')
  await tile(1).click()
  await edits.filter({ hasText: 'How long?' }).waitFor()

  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)
  assert.equal(await title(), 'Second question')
  const [{ id }] = await notes()
  const [{ text }] = await call('read_note', { id })
  const { details, pageData, states, aboutEdits } = JSON.parse(text)
  assert.ok(aboutEdits)
  assert.match(details, /@1 · text: "Which color\?"/)
  assert.deepEqual(pageData.edits, [{ ref: 1, text: ['First question'] }])
  assert.equal(states.length, 1)
  assert.match(states[0].details, /@1 · text: "How long\?"/)
  assert.doesNotMatch(states[0].details, /Which color/)
  assert.deepEqual(states[0].pageData.edits, [{ ref: 1, text: ['Second question'] }])
  const { changes, steps } = states[0].pageData
  assert.deepEqual(
    steps.map(({ label }: { label: string }) => label),
    ['Next', 'Hint'],
  )
  assert.deepEqual(changes.find(({ tag }: { tag: string }) => tag === 'h2').text, {
    from: 'First question',
    to: 'Second question',
  })
}
