import assert from 'node:assert/strict'
import { eventually, type Context } from '#scripts/check-context.ts'

const palette = Array.from({ length: 300 }, (_, i) => `--tone-${i}:#${String(100000 + i)};`).join('')
const markup = `
  <style>
    :root{${palette}--gap:12px}
    body{margin:40px;font:16px Arial}
    .actions{--gap:20px;--tone-7:#ffffff;width:420px;padding:90px}
    .actions button{width:60px;height:30px}
    form{margin-top:20px;width:420px;padding:90px}
    form *{display:block;width:300px;height:30px}
  </style>
  <div id="actions-bar" class="actions" data-testid="actions">
    ${'<button type="button" class="btn btn-quiet">Готово</button>'.repeat(20)}
  </div>
  <form class="account">
    <input type="password" name="pin" placeholder="PIN" value="fictional-value">
    <textarea name="about"></textarea>
    <div class="editor" contenteditable></div>
    <a href="/reset?token=fictional-token">Сбросить</a>
  </form>`

export async function check({
  page,
  visit,
  start,
  root,
  btn,
  comment,
  drag,
  count,
  preview,
  call,
  notes,
}: Context) {
  await visit('/context', markup)
  await page.locator('[name=pin]').fill('fictional-pin')
  await page.locator('[name=about]').fill('fictional-about')
  await page.locator('form .editor').fill('fictional-editor')
  await start()

  const save = async (selector: string, text: string) => {
    const area = (await page.locator(selector).boundingBox())!
    await btn('tool', 'box').click()
    await drag(area.x + 84, area.y + 84, area.x + area.width - 84, area.y + area.height - 84)
    await comment.fill(text)
    const shown = await preview.textContent()
    const selected = await count()
    await btn('save').click()
    await root.locator('#comment:placeholder-shown').waitFor()
    await eventually(async () => (await notes()).some((n: { comment: string }) => n.comment === text), true)
    const { id } = (await notes()).find((n: { comment: string }) => n.comment === text)
    const [{ text: reply }] = await call('read_note', { id })
    return { reply, shown, selected, ...JSON.parse(reply).pageData }
  }

  const toolbar = await save('#actions-bar', 'Выровнять кнопки')
  const buttons = toolbar.subjects.filter((s: { tag: string }) => s.tag === 'button')
  assert.equal(buttons.length, 20)
  assert.ok(toolbar.reply.length < 25_000, 'read_note characters: ' + toolbar.reply.length)
  for (const { css, source } of buttons) {
    const variables = Object.entries({ ...toolbar.commonCss, ...css }).filter(([key]) => key.startsWith('--'))
    assert.deepEqual(Object.fromEntries(variables), { '--gap': '20px', '--tone-7': '#ffffff' })
    assert.deepEqual(source, {
      html: '<button type="button" class="btn btn-quiet">Готово</button>',
      testId: 'actions',
    })
  }

  const form = await save('form.account', 'Сделать поля ниже')
  assert.ok(form.selected > 0)
  const tags = form.subjects.map((s: { source: { html: string } }) => s.source.html)
  for (const tag of [
    '<input type="password" name="pin" placeholder="PIN">',
    '<textarea name="about">',
    '<div class="editor">',
    '<a href="/reset?token=…">Сбросить</a>',
  ])
    assert.ok(tags.includes(tag), tag + ' in ' + tags.join(' '))
  for (const text of [form.reply, form.shown]) assert.doesNotMatch(text, /fictional/)
}
