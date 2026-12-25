import assert from 'node:assert/strict'
import { eventually, wav, type Context } from '#scripts/check-context.ts'
import { card, fragment } from '#scripts/figma-fragment.ts'

export async function check({
  page,
  start,
  call,
  notes,
  root,
  btn,
  comment,
  preview,
  database,
  project,
}: Context) {
  const mockup = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } })
  const image = (name: string) => ({ name, mimeType: 'image/png', buffer: mockup })
  const input = root.locator('#files')
  const names = () => root.locator('.files li .clip').allTextContents()
  const remove = (index: number) => root.locator('[data-action=removeFile]').nth(index).click()
  const problem = root.locator('.audio-controls [role=alert]')
  /** What the page would see of a paste: whether the browser still inserts the text itself. */
  const paste = (text: string, html = '') =>
    comment.evaluate(
      (el, { text, html, data }) => {
        const clipboardData = new DataTransfer()
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        if (html) clipboardData.setData('text/html', html)
        else clipboardData.items.add(new File([bytes], 'image.png', { type: 'image/png' }))
        if (text) clipboardData.setData('text/plain', text)
        return el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true, composed: true }),
        )
      },
      { text, html, data: mockup.toString('base64') },
    )

  /** Copy as Figma does and press the keys: the browser itself carries the data. */
  const pasteLayers = async (html: string) => {
    await page.evaluate((html) => {
      const copy = (event: ClipboardEvent) => {
        event.preventDefault()
        event.clipboardData!.setData('text/html', html)
        event.clipboardData!.setData('text/plain', 'Лес')
      }
      addEventListener('copy', copy, { capture: true, once: true })
    }, html)
    await comment.press('ControlOrMeta+C')
    await comment.press('ControlOrMeta+V')
  }

  await start()
  await btn('tool', 'comment').click()
  await page.mouse.click(82, 68)
  await comment.fill('Сделать как в макете')

  const chooser = page.waitForEvent('filechooser')
  await btn('attachFiles').click()
  await (
    await chooser
  ).setFiles([image('card.png'), { name: 'note.wav', mimeType: 'audio/wav', buffer: wav }])
  await root.locator('[data-action=playAudio][aria-disabled=false]').waitFor()
  await eventually(names, ['card.png'])

  assert.equal(await paste('Текст из таблицы'), true, 'text copied with its picture stays text')
  assert.equal(await paste(''), false)
  await eventually(names, ['card.png', 'image.png'])
  assert.equal(await comment.inputValue(), 'Сделать как в макете')

  await input.setInputFiles({ ...image('broken.png'), buffer: mockup.subarray(0, 40) })
  await problem.waitFor()
  await input.setInputFiles(['three.png', 'four.png', 'five.png'].map(image))
  await problem.filter({ hasText: 'до четырёх' }).waitFor()
  await eventually(names, ['card.png', 'image.png', 'three.png', 'four.png'])
  await remove(3)
  await remove(2)
  await eventually(names, ['card.png', 'image.png'])

  // Figma puts the text of the layers beside them.
  const layers = fragment(card)
  assert.equal(await paste('Лес', '<b>Лес</b>'), true, 'other formatted text stays text')
  await pasteLayers(layers.replace('ZmlnLWtpd2', 'ZmlnLWphbS'))
  await problem.filter({ hasText: 'слои Figma' }).waitFor()
  await pasteLayers(layers)
  await eventually(names, ['card.png', 'image.png', 'Route card'])
  assert.equal(await problem.count(), 0)
  await root.locator('.files li').nth(2).filter({ hasText: 'Слоёв: 12' }).waitFor()
  assert.equal(await comment.inputValue(), 'Сделать как в макете')
  await preview.locator('summary').click()
  await preview.locator('pre').filter({ hasText: 'Figma · Route card' }).waitFor()

  // A heavy picture is stored compressed, in its own size.
  const heavy = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(900, 700)
    const context = canvas.getContext('2d')!
    const image = context.createImageData(900, 700)
    for (let i = 0; i < image.data.length; i++)
      image.data[i] = i % 4 === 3 ? 255 : 120 + 60 * Math.sin(i / 9000) + Math.random() * 12
    context.putImageData(image, 0, 0)
    const reader = new FileReader()
    reader.readAsDataURL(await canvas.convertToBlob())
    await new Promise((done) => (reader.onload = done))
    return String(reader.result).split(',')[1]
  })
  assert.ok(heavy.length * 0.75 > 1024 * 1024, 'the picture must be too heavy to keep as it is')
  await input.setInputFiles({ ...image('heavy.png'), buffer: Buffer.from(heavy, 'base64') })
  const last = root.locator('.files li').nth(3)
  await last.filter({ hasText: '900×700' }).waitFor()
  const stored = (await last.locator('img').getAttribute('src'))!
  assert.ok(stored.startsWith('data:image/webp;'))
  assert.ok(stored.length < heavy.length / 2)
  await pasteLayers(layers)
  await problem.filter({ hasText: 'до четырёх' }).waitFor()
  await remove(3)

  // The draft of this page is written before it goes.
  await eventually(
    async () => (await database<{ files?: object[] }>('drafts', 'get', project + '/demo'))?.files?.length,
    3,
  )
  await page.reload()
  await start()
  await eventually(names, ['card.png', 'image.png', 'Route card'])
  await eventually(() => btn('save').isEnabled(), true)
  await btn('save').click()
  await root.locator('#comment:placeholder-shown').waitFor()
  assert.deepEqual(await names(), [])

  await eventually(async () => (await notes()).length, 1)
  const [row] = await notes()
  assert.equal(row.fileCount, 3)
  const metadata = await call('read_note', { id: row.id })
  assert.equal(metadata.length, 1)
  assert.deepEqual(JSON.parse(metadata[0].text).files, [
    { name: 'card.png', width: 300, height: 200 },
    { name: 'image.png', width: 300, height: 200 },
    { name: 'Route card', layers: 12 },
  ])
  const [, first, second, outline] = await call('read_note', { id: row.id, files: true })
  for (const { mimeType, data } of [first, second])
    assert.deepEqual({ mimeType, data }, { mimeType: 'image/png', data: mockup.toString('base64') })

  assert.ok(outline.text.startsWith('Figma · Route card\n\n- Route card [frame] 360 × 200'))

  await btn('mode', 'list').click()
  await btn('editNote').click()
  await eventually(names, ['card.png', 'image.png', 'Route card'])
  await remove(0)
  await comment.fill('Макет обновлён')
  await btn('save').click()
  await eventually(
    async () => {
      const [{ comment, fileCount }] = await notes()
      return { comment, fileCount }
    },
    { comment: 'Макет обновлён', fileCount: 2 },
  )
}
