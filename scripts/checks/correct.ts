import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

const total = 16
const body = `
  <style>body{margin:0;height:4000px;font:16px/20px Arial}button{position:absolute;left:60px;width:200px;height:40px}</style>
  ${Array.from({ length: total }, (_, i) => `<button id="b${i}" style="top:${60 + i * 200}px">Order ${i}</button>`).join('')}
  ${['Tea', 'Cup'].map((name, i) => `<p style="position:absolute;left:400px;top:${60 + i * 60}px;margin:0"><b>${name}</b> <button style="position:static">${i ? 'Sold' : 'Buy'}</button></p>`).join('')}
  <script>
    const gone = JSON.parse(sessionStorage.gone ?? '[]')
    const remove = (i) => document.querySelector('#b' + i)?.remove()
    gone.forEach(remove)
    function drop(i) {
      gone.push(i)
      sessionStorage.gone = JSON.stringify(gone)
      remove(i)
    }
  </script>`

/** The text of a saved note can be corrected wherever its element is, even when it is gone. */
export async function check({
  page,
  project,
  visit,
  start,
  btn,
  root,
  comment,
  count,
  createNote,
  notes,
  shot,
  call,
}: Context) {
  const box = { x: 60, y: 60, w: 200, h: 40 }
  for (let i = 0; i < total; i++) {
    const at = new Date(Date.now() - i * 60000).toISOString()
    await createNote({
      page: project + '/orders',
      comment: 'Note ' + i + '.',
      created: at,
      updated: at,
      bounds: box,
      subjects: [{ ref: 1, label: 'Order ' + i, tag: 'button', selector: '#b' + i, box, purpose: 'change' }],
    })
  }
  const image = await page.screenshot()
  const [width, height] = [image.readUInt32BE(16), image.readUInt32BE(20)]
  await createNote({
    page: project + '/orders',
    comment: 'Note 99.',
    subjects: [{ ref: 1, label: 'Order 99', tag: 'button', selector: '#b99', box, purpose: 'change' }],
    pictures: [{ view: 'screen', width, height, url: 'data:image/png;base64,' + image.toString('base64') }],
  })
  const row1 = 'html > body > p:nth-of-type(1) > button'
  await createNote({
    page: project + '/orders',
    comment: 'Note 88.',
    subjects: [{ ref: 1, label: 'Buy', tag: 'button', selector: row1, box, purpose: 'change' }],
  })
  await visit('/orders', body)
  await start()
  let questions = 0
  page.on('dialog', (dialog) => {
    questions++
    void dialog.accept()
  })
  const row = (i: number) => root.locator('.note').filter({ hasText: 'Note ' + i + '.' })
  const edit = async (i: number) => {
    await btn('mode', 'list').click()
    await row(i).locator('[data-action=editNote]').click()
    await eventually(() => comment.inputValue(), 'Note ' + i + '.')
  }
  await edit(12)
  assert.ok(await btn('save').isEnabled())
  assert.ok((await page.evaluate(() => scrollY)) > 1000)
  assert.equal(await count(), 1)

  // The list is where it was left, and an unchanged note gives way without a question.
  await btn('mode', 'list').click()
  const top = (await row(12).boundingBox())!.y
  assert.ok(top > 0 && top < (await page.evaluate(() => innerHeight)))
  await edit(13)
  assert.equal(questions, 0)
  await comment.fill('Unsaved words')
  await edit(14)
  assert.equal(questions, 1)

  const moved = root.getByText('not on the page now')
  const drop = (i: number) => page.evaluate(`drop(${i})`)
  const save = async (action: 'save' | 'saveCopy' = 'save') => {
    await btn(action).click()
    await root.getByText('Saved', { exact: true }).waitFor()
  }
  const find = async (text: string) => {
    const found = (await notes()).filter((n: { comment: string }) => n.comment === text)
    assert.equal(found.length, 1, text)
    const { pageData } = JSON.parse((await call('read_note', { id: found[0].id }))[0].text)
    return { ...found[0], selector: pageData.subjects[0].selector }
  }
  await drop(3)
  await edit(3)
  await moved.waitFor()
  assert.ok(await btn('copy').isEnabled())
  await comment.fill('Corrected')
  await save()
  assert.equal((await find('Corrected')).selector, '#b3')
  assert.equal((await notes()).length, total + 2)

  // The element goes away during the edit, and the page is reloaded.
  await edit(5)
  await comment.fill('Corrected without it')
  await drop(5)
  await moved.waitFor()
  assert.ok(await btn('save').isEnabled())
  await page.reload()
  await start()
  await moved.waitFor()
  assert.equal(await comment.inputValue(), 'Corrected without it')
  await save()
  assert.equal((await find('Corrected without it')).selector, '#b5')

  // The page shows another product in the same row, and the note does not go over to it.
  await edit(88)
  assert.equal(await count(), 1)
  await page.evaluate(() => (document.querySelector('p b')!.textContent = 'Cup'))
  await moved.waitFor()
  assert.equal(await count(), 0)
  await comment.fill('Corrected about tea')
  await save()
  assert.equal((await find('Corrected about tea')).selector, row1)

  // An agent closes the note meanwhile, and the text goes into a new one about the same element.
  await drop(7)
  await edit(7)
  await comment.fill('Copied without it')
  const { id, updated } = await find('Note 7.')
  await call('resolve_note', { id, updated })
  await btn('save').click()
  await save('saveCopy')
  const copy = await find('Copied without it')
  assert.notEqual(copy.id, id)
  assert.equal(copy.selector, '#b7')

  // A screenshot that is switched off goes away with the save, and not without a question.
  const pictured = async () => {
    await edit(99)
    await shot.selectOption('off')
  }
  await pictured()
  await edit(9)
  assert.equal(questions, 2)
  await pictured()
  await save()
  assert.deepEqual((await find('Note 99.')).views, [])
}
