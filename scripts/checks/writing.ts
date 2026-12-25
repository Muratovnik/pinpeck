import assert from 'node:assert/strict'
import { eventually, type Context } from '#scripts/check-context.ts'

const body = `
  <style>body{margin:0;font:16px/20px Arial}ul{margin:40px;padding:0;width:260px}li{height:44px;list-style:none}</style>
  <ul>${[1, 2, 3, 4, 5, 6].map((n) => `<li><button id="b${n}">Строка ${n}</button></li>`).join('')}</ul>`

type Saved = { id: string; comment: string }
type Heavy = Saved & { files?: object[] }

/** What a person types right after choosing goes into the note, and the comment does not block the next choice. */
export async function check({
  page,
  worker,
  project,
  visit,
  start,
  comment,
  bubble,
  root,
  count,
  notes,
  stored,
  database,
  btn,
  closeEditor,
}: Context) {
  await visit('/list', body)
  await start()
  const cdp = await page.context().newCDPSession(page)
  // Playwright inserts Cyrillic without a key press, which is not what a keyboard does.
  const type = async (text: string) => {
    for (const key of text) {
      const code = { key, windowsVirtualKeyCode: key === ' ' ? 32 : 71 }
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', text: key, unmodifiedText: key, ...code })
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...code })
    }
  }
  const choose = async (id: string) => {
    const box = await page.locator('#' + id).evaluate((el) => el.getBoundingClientRect().toJSON())
    await page.mouse.click(box.x + 10, box.y + 10)
    await bubble.waitFor()
  }
  const texts = ['Ниже на два', 'Жирнее']
  for (const [i, text] of texts.entries()) {
    await choose('b' + (i + 1))
    await type(text)
    assert.equal(await comment.inputValue(), text)
    await page.keyboard.press('Control+Enter')
    await bubble.waitFor({ state: 'detached' })
  }
  await eventually(async () => (await notes()).map((n: Saved) => n.comment).sort(), [...texts].sort())

  // An empty note is questioned once, and the field waits for the answer.
  await choose('b1')
  await page.keyboard.press('Control+Enter')
  await root.locator('[role=status]').filter({ hasText: 'Напишите, что изменить' }).waitFor()
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  assert.equal((await notes()).length, texts.length)
  await type('Да')
  await root.locator('[role=status]').waitFor({ state: 'detached' })
  await comment.fill('')
  await page.keyboard.press('Control+Enter')
  await eventually(async () => (await notes()).length, texts.length + 1)

  // The field has the focus at once, and until something is typed the keys still belong to the choice.
  await choose('b3')
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await type('Правее')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Control+Enter')
  const moved = async () => {
    const note = (await notes()).find((n: Saved) => n.comment === 'Правее')
    return note && (await stored(note.id)).bounds.x
  }
  await eventually(moved, 40 + 3)
  const chosen = async () => (await btn('focus').allTextContents()).map((name) => name.trim())
  await choose('b1')
  await choose('b6')
  await eventually(chosen, ['Строка 6'])
  await page.keyboard.press('Control+z')
  await eventually(chosen, ['Строка 1'])
  await type('Нет')
  await page.keyboard.press('Control+z')
  await eventually(() => comment.inputValue(), '')
  assert.deepEqual(await chosen(), ['Строка 1'], 'after a letter the keys belong to the text')

  // The field goes together with the selection, and the keys stay with the editor.
  await comment.fill('')
  await btn('clearSelection').click()
  await choose('b1')
  await page.keyboard.press('Control+z')
  await bubble.waitFor({ state: 'detached' })
  await page.keyboard.press('Control+Shift+z')
  await eventually(chosen, ['Строка 1'])
  await choose('b6')
  await page.evaluate(() => (document.body.style.height = '3000px'))
  await page.keyboard.press('PageDown')
  await eventually(() => page.evaluate(() => scrollY > 300), true)
  await page.evaluate(() => {
    scrollTo(0, 0)
    document.body.style.height = ''
  })
  await choose('b1')
  await page.keyboard.press('Escape')
  await bubble.waitFor({ state: 'detached' })
  assert.equal(await btn('adjust').getAttribute('aria-pressed'), 'false')
  assert.equal(await count(), 1)
  await page.keyboard.press('Escape')
  await root.waitFor({ state: 'detached' })
  await start()
  await choose('b1')
  await type('Сохранено')
  await page.keyboard.press('Control+Enter')
  await bubble.waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await root.waitFor({ state: 'detached' })
  await start()

  // Escape closes the window for one selection, the cross until it is asked back in the settings.
  await choose('b1')
  assert.equal(await root.locator('article [data-action=dockComment]').count(), 0)
  await comment.press('Escape')
  await bubble.waitFor({ state: 'detached' })
  await choose('b2')
  await bubble.locator('[data-action=dockComment]').click()
  await bubble.waitFor({ state: 'detached' })
  await root.locator('[role=status]').filter({ hasText: 'можно в настройках' }).waitFor()
  await page
    .locator('#b3')
    .evaluate((el) => el.getBoundingClientRect().toJSON())
    .then((b) => page.mouse.click(b.x + 10, b.y + 10))
  await type('В панели')
  assert.equal(await comment.inputValue(), 'В панели')
  assert.equal(await bubble.count(), 0)
  await closeEditor()
  await page.reload()
  await start()
  await comment.waitFor()
  assert.equal(await bubble.count(), 0)
  await btn('mode', 'settings').click()
  const box = root.locator('#comment-place')
  assert.equal(await box.inputValue(), 'panel')
  await box.selectOption('nearby')
  await btn('mode', 'edit').click()
  await bubble.waitFor()
  await btn('discard').click()

  // Arrows still move the frame, and the next rows are right under the comment.
  await choose('b1')
  await page.keyboard.press('ArrowDown')
  assert.equal(await comment.inputValue(), '')
  await choose('b1')
  const around = (await bubble.boundingBox())!
  const covered = await page.locator('li button').evaluateAll(
    (rows, b) =>
      rows
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.y > b.y && r.bottom < b.y + b.height)
        .map((r) => [r.x + 10, r.y + 10]),
    around,
  )
  assert.ok(covered.length >= 2)
  const through = () => bubble.evaluate((el) => el.classList.contains('through'))
  await page.mouse.move(around.x + 60, around.y + 60)
  await page.keyboard.down('ControlOrMeta')
  // The hand shakes a little during Ctrl+C.
  for (const step of [1, 3, 2]) await page.mouse.move(around.x + 60 + step, around.y + 60)
  assert.equal(await through(), false)
  for (const [x, y] of covered) {
    await page.mouse.move(x + 12, y)
    await page.mouse.click(x, y)
  }
  assert.equal(await through(), true)
  // Another window takes the key release.
  await page.evaluate(() => dispatchEvent(new FocusEvent('blur')))
  assert.equal(await through(), false)
  await page.keyboard.up('ControlOrMeta')
  assert.equal(await count(), 1 + covered.length)
  await comment.click()
  assert.ok(await comment.evaluate((el) => el.matches(':focus')))

  // Text is stored a few times, not on every key, and leaving at once loses nothing.
  await worker.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    Reflect.set(globalThis, 'draftWrites', 0)
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'drafts')
        Reflect.set(globalThis, 'draftWrites', Reflect.get(globalThis, 'draftWrites') + 1)
      return put.apply(this, args)
    }
  })
  const text = 'Двадцать букв подряд'
  await type(text)
  await page.evaluate(() => history.replaceState(null, '', '?card=2'))
  const drafted = async () => (await database<Saved | undefined>('drafts', 'get', project + '/list'))?.comment
  await eventually(drafted, text)
  const writes = await worker.evaluate(() => Number(Reflect.get(globalThis, 'draftWrites')))
  assert.ok(writes < text.length / 2, 'Draft writes: ' + writes)

  // Heavy files make every write slow, and the end of the text must not wait behind them.
  await visit('/heavy', body)
  await start()
  // The change of the address above has left the hand active.
  await btn('tool', 'comment').click()
  await choose('b1')
  const noise = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 560
    const context = canvas.getContext('2d')!
    const image = context.createImageData(560, 560)
    for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : Math.random() * 255
    context.putImageData(image, 0, 0)
    return canvas.toDataURL().split(',')[1]
  })
  const files = [1, 2, 3, 4].map((n) => ({
    name: n + '.png',
    mimeType: 'image/png',
    buffer: Buffer.from(noise, 'base64'),
  }))
  await root.locator('#files').setInputFiles(files)
  const heavy = async () => (await database<Heavy>('drafts', 'get', project + '/heavy')) ?? { comment: '' }
  await eventually(async () => (await heavy()).files?.length, 4)
  await comment.click()
  for (const key of 'abcdefghij') await page.keyboard.press(key)
  await page.goto(project + '/elsewhere')
  await eventually(async () => (await heavy()).comment, 'abcdefghij')
  assert.equal((await heavy()).files?.length, 4)
}
