import assert from 'node:assert/strict'
import type { Locator } from 'playwright-core'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

const body = `
  <style>
    body{margin:0;font:16px/20px Arial}
    main{position:absolute;left:60px;top:120px;display:flex;gap:20px}
    article{transition:all .4s;width:200px;padding:16px;box-sizing:border-box;background:#eee}
    h2{margin:0 0 12px;font-size:20px;line-height:24px}
    a{display:inline-block;padding:8px 12px;background:#225;color:white}
    ul{position:absolute;left:60px;top:360px;width:240px;margin:0;padding:0;list-style:none}
    li{height:30px;margin-bottom:10px;background:#ddd}
    #fixed{position:absolute;left:60px;top:560px;display:flex;width:300px}
    #fixed div{flex:1 0 0;height:40px;background:#ccd}
  </style>
  <main>
    <article id="one"><h2>Basic</h2><a href="#1"><span>Choose
      basic</span></a></article>
    <article id="two"><h2>Team</h2><a href="#2"><span>Choose team</span></a></article>
    <article id="three" style="margin-top: 4px"><h2>Call +7 900 123 45 67</h2><a href="#3">Ask</a></article>
  </main>
  <ul><li id="tea">Tea</li><li id="cup">Cup</li><li id="pot">Pot</li></ul>
  <div id="fixed"><div id="half">Half</div><div>Half</div></div>`

/** The user edits a text, sizes and the order on the page, and the page itself stays as it was. */
export async function check(context: Context) {
  const { page, visit, start, btn, root, comment, preview, call, notes, stored, drag, closeEditor, count } =
    context
  await visit('/edit', body)
  const markup = () => page.locator('body').evaluate((el) => el.innerHTML)
  const untouched = await markup()
  const centre = async (target: Locator) => {
    const { x, y, width, height } = (await target.boundingBox())!
    return [x + width / 2, y + height / 2] as const
  }
  // A corner has nothing else in it.
  const click = async (selector: string) => {
    const { x, y } = (await page.locator(selector).boundingBox())!
    await page.mouse.click(x + 5, y + 5)
  }
  const twice = async (selector: string) => page.mouse.dblclick(...(await centre(page.locator(selector))))
  const pull = async (name: string, dx: number, dy: number) => {
    const [x, y] = await centre(root.locator(`[data-handle="${name}"]`))
    await drag(x, y, x + dx, y + dy)
  }
  const field = root.locator('textarea.typing')
  const shape = (name: string) => root.locator(`[data-shape=${name}]`)
  const status = root.locator('article [role=status]')
  const edits = root.locator('.edits li')
  const listed = async () => (await edits.allInnerTexts()).map((row) => row.trim().replace(/\s+/g, ' '))
  const width = (selector: string) =>
    page.locator(selector).evaluate((el) => el.getBoundingClientRect().width)
  const left = (selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().x)
  const text = (selector: string) => page.locator(selector).evaluate((el) => el.textContent)
  await start()

  // A double click opens the text under the pointer, although a click takes the link around it.
  await twice('#one span')
  await field.waitFor()
  assert.equal(await field.inputValue(), 'Choose basic')
  assert.equal(await root.locator('[data-action=focus]').innerText(), 'Choose basic')
  await field.fill('Start free')
  await eventually(() => text('#one span'), 'Start free')
  await field.press('Escape')
  await field.waitFor({ state: 'detached' })
  assert.equal(await markup(), untouched)
  assert.equal(await edits.count(), 0)

  await twice('#one span')
  await field.fill('Start free')
  await field.press('Enter')
  await field.waitFor({ state: 'detached' })
  await eventually(listed, ['@2 Text: Start free'])

  // An edited element stays in the note when another one is chosen.
  await click('#two')
  await eventually(count, 2)
  assert.equal(await text('#one span'), 'Start free')
  await pull('width', 60, 0)
  await eventually(() => width('#two'), 260)
  // In a narrow window the bar takes the room that the panel leaves.
  await page.setViewportSize({ width: 560, height: 820 })
  const clear = async () => {
    const bar = (await root.locator('.bar').boundingBox())!
    return bar.x >= 0 && bar.x + bar.width <= (await context.editor.boundingBox())!.x
  }
  await eventually(clear, true)
  await page.setViewportSize({ width: 1360, height: 820 })
  await shape('padding').click()
  await pull('padding-left', 14, 0)
  await eventually(() => page.locator('#two').evaluate((el) => getComputedStyle(el).paddingLeft), '30px')
  await shape('margin').click()
  await root.locator('[data-handle="margin-left"]').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await eventually(() => page.locator('#two').evaluate((el) => getComputedStyle(el).marginLeft), '11px')

  // Several presses of a key are one step.
  await btn('undo').click()
  await eventually(() => page.locator('#two').evaluate((el) => getComputedStyle(el).marginLeft), '0px')
  await eventually(listed, ['@2 Text: Start free', '@3 width: 260px; padding-left: 30px;'])
  await btn('undo').click()
  await btn('redo').click()
  await eventually(() => page.locator('#two').evaluate((el) => getComputedStyle(el).paddingLeft), '30px')

  // The element is dragged past the next one. No node moves in the document.
  const order = () => page.locator('main > article').evaluateAll((all) => all.map(({ id }) => id))
  const [x, y] = await centre(page.locator('#two h2'))
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 100, y, { steps: 4 })
  await root.locator('.ghost').waitFor()
  await page.keyboard.press('Escape')
  await root.locator('.ghost').waitFor({ state: 'detached' })
  await page.mouse.up()
  assert.ok((await left('#two')) < (await left('#three')))
  await drag(x, y, (await left('#three')) + 180, y)
  await eventually(async () => (await left('#two')) > (await left('#three')), true)
  assert.deepEqual(await order(), ['one', 'two', 'three'])

  // The same with the keyboard in a list of the plain flow.
  await click('#tea')
  await eventually(count, 3)
  await shape('move').focus()
  await page.keyboard.press('ArrowDown')
  const tops = () =>
    page
      .locator('body > ul > li')
      .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().y)))
  await eventually(tops, [400, 360, 440])
  assert.equal(await root.locator('.spoken').innerText(), 'Place 2 of 3')

  // The button in the bar moves it with the pointer as well.
  const [gripX, gripY] = await centre(shape('move'))
  await drag(gripX, gripY, 100, 470)
  await eventually(tops, [440, 360, 400])
  await page.keyboard.press('Control+z')
  await eventually(tops, [400, 360, 440])

  // A phone number of the page is shown, but the note does not get it.
  await twice('#three h2')
  await field.fill('Call us: +7 900 123 45 67')
  await field.press('Enter')
  await eventually(() => text('#three h2'), 'Call us: +7 900 123 45 67')

  // The page gives this element its size, so nothing can be shown.
  await click('#half')
  await shape('size').click()
  await pull('width', 40, 0)
  await status.filter({ hasText: 'does not show this change' }).waitFor()
  assert.equal(await width('#half'), 150)
  await eventually(count, 5)
  await root.locator('[data-action=check][data-ref="6"]').click()

  // Everything comes back after a reload and after the page draws the element anew.
  const shown = async () => ({
    text: await text('#one span'),
    width: await width('#two'),
    tops: await tops(),
    swapped: (await left('#two')) > (await left('#three')),
  })
  const expected = { text: 'Start free', width: 260, tops: [400, 360, 440], swapped: true }
  await eventually(shown, expected)
  await comment.fill('Like this')
  await closeEditor()
  assert.equal(await markup(), untouched)
  await page.reload()
  await start()
  await eventually(shown, expected)
  // Even a field that is open over it does not stay behind.
  await twice('#one span')
  await field.fill('Start free')
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('main, ul')) {
      const clean = document.createElement('div')
      clean.innerHTML = el.outerHTML
      const next = clean.firstElementChild!
      for (const styled of [next, ...next.querySelectorAll('[style]')])
        if (styled.id !== 'three') styled.removeAttribute('style')
      next.querySelector('#three')?.setAttribute('style', 'margin-top: 4px')
      const own = next.querySelector('#one span')
      if (own) own.textContent = 'Choose basic'
      const phone = next.querySelector('#three h2')
      if (phone) phone.textContent = 'Call +7 900 123 45 67'
      el.replaceWith(next)
    }
  })
  await field.waitFor({ state: 'detached' })
  await eventually(shown, expected)
  assert.equal(await count(), 4)

  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)
  await eventually(markup, untouched.replace('Choose\n      basic', 'Choose basic'))
  const [{ id }] = await notes()
  const note = await stored(id)
  assert.deepEqual(note.details.split('\n'), [
    '@2 · text: "Start free"',
    '@3 · style: width: 260px; padding-left: 30px;',
    '@3 · move: place 2 → 3 of 3',
    '@4 · move: place 1 → 2 of 3',
    '@5 · text: "Call us: …"',
  ])
  const { aboutEdits, details, pageData } = JSON.parse((await call('read_note', { id }))[0].text)
  assert.equal(details, note.details)
  assert.match(aboutEdits, /live page/)
  assert.deepEqual(
    pageData.edits.map(({ ref, text, after }: any) => ({ ref, text, after: after?.selector })),
    [
      { ref: 2, text: ['Choose basic'], after: undefined },
      { ref: 3, text: undefined, after: '#three' },
      { ref: 4, text: undefined, after: '#cup' },
      { ref: 5, text: ['Call …'], after: undefined },
    ],
  )
  assert.ok(!JSON.stringify([note.details, note.edits]).includes('900 123'))
  // The label keeps the number to find the element again, and only the agent gets it without.
  const label = (subjects: { ref: number; label: string }[]) => subjects.find(({ ref }) => ref === 5)?.label
  assert.equal(label(note.subjects), 'Call +7 900 123 45 67')
  assert.equal(label(pageData.subjects), 'Call …')

  // The saved note shows its edits again, and one of them is taken back.
  await btn('mode', 'list').click()
  await btn('editNote').click()
  await eventually(async () => (await shown()).tops, expected.tops)
  await edits.filter({ hasText: 'Place 1 → 2' }).locator('button').click()
  await eventually(tops, [360, 400, 440])
  await btn('save').click()
  await eventually(async () => (await stored(id)).details.split('\n').length, 4)
  assert.equal((await stored(id)).edits?.length, 3)

  // A click among the handles leaves the pin of the comment where it was put.
  const pin = async () => (await preview.locator('pre').textContent())!.match(/\(x=[\d.]+, y=[\d.]+\)/)?.[0]
  await btn('tool', 'comment').click()
  await click('#two')
  await eventually(count, 1)
  const put = await pin()
  assert.ok(put)
  await btn('modify').click()
  const { x: twoX, y: twoY, height } = (await page.locator('#two').boundingBox())!
  await page.mouse.click(twoX + 20, twoY + height - 5)
  await btn('modify').click()
  assert.equal(await pin(), put)
  assert.equal(await count(), 1)
}
