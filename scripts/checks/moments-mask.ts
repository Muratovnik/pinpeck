import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

const people = ['Ann Private', 'Bob Hidden', 'Cid Secret', 'Dan Open']
const body = `
  <style>
    body{margin:0;font:16px/20px Arial}
    section{position:absolute;left:60px;top:120px;width:400px;height:200px;padding:20px;background:#eee}
    #person{display:block;width:200px;height:30px;padding:0;border:0;text-align:left}
    #next{position:absolute;top:40px;left:60px}
  </style>
  <button id="next">Next</button>
  <section id="card"><div id="slot"></div><p>Balance</p></section>
  <script>
    const people = ${JSON.stringify(people)}
    let at = 0
    const draw = () => (slot.innerHTML = '<button id="person">' + people[at] + '</button>')
    next.onclick = () => (at++, draw())
    draw()
  </script>`

/** A name that a mask covers in one state does not come back through what is told about the next. */
export async function check({
  page,
  visit,
  start,
  btn,
  root,
  comment,
  call,
  notes,
  mark,
  plane,
  drag,
}: Context) {
  await visit('/people', body)
  await start()
  const tile = (index: number) => root.locator(`[data-action=openMoment][data-index="${index}"]`)
  const steps = root.locator('[data-steps]')
  const pictured = () => btn('openPicture', 'close').waitFor()
  /** Covers the upper half of the picture, where the name is. */
  const cover = async () => {
    await btn('openPicture', 'close').click()
    await mark('mask').click()
    const { x, y, width, height } = (await plane.boundingBox())!
    const middle = y + height / 2
    await drag(x + width * 0.1, middle - 200, x + width * 0.9, middle - 10)
    await mark('done').click()
    await pictured()
  }
  const { x, y } = (await page.locator('#card').boundingBox())!
  await page.mouse.click(x + 300, y + 180)
  await pictured()
  await comment.fill('one')
  await cover()
  for (const [number, text] of [
    [2, 'two'],
    [3, 'three'],
    [4, 'four'],
  ] as const) {
    await btn('addMoment').click()
    await btn('captureMoment').waitFor()
    // The user opens the hidden person first.
    await page.locator('#person').click()
    await steps.filter({ hasText: 'click button' }).waitFor()
    await page.locator('#next').click()
    await btn('captureMoment').click()
    await tile(number - 1)
      .and(root.locator('[aria-pressed=true]'))
      .waitFor()
    await pictured()
    await comment.fill(text)
    if (number < 4) await cover()
  }
  // The state after a removed one is compared with the one before both.
  await tile(1).click()
  await eventually(() => comment.inputValue(), 'two')
  page.once('dialog', (dialog) => void dialog.accept())
  await btn('removeMoment').click()
  await tile(3).waitFor({ state: 'detached' })
  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)
  const [{ id }] = await notes()
  const [{ text }] = await call('read_note', { id })
  const { states } = JSON.parse(text)
  assert.deepEqual(
    states.map((state: { comment: string }) => state.comment),
    ['three', 'four'],
  )
  for (const { pageData } of states) {
    const person = pageData.changes.find(({ selector }: { selector: string }) => selector.endsWith('#person'))
    assert.deepEqual([person.label, person.text], ['button', { from: '…', to: '…' }])
    assert.ok(pageData.steps.some(({ label }: { label: string }) => label === 'Next'))
    assert.ok(pageData.steps.some(({ label }: { label: string }) => label === 'button'))
  }
  for (const name of people.slice(0, 3)) assert.ok(!text.includes(name), name)
}
