import assert from 'node:assert/strict'
import { eventually, type Context } from '#scripts/check-context.ts'

/** Save the open note and return the color in the middle of its screenshot. */
export async function saved({ page, btn, comment, notes, call }: Context, name: string) {
  await comment.fill(name)
  await btn('save').click()
  const find = async () => (await notes()).find((note: { comment: string }) => note.comment === name)?.id
  await eventually(async () => !!(await find()), true, name)
  const content = await call('read_note', { id: await find(), views: ['close'] })
  const image = content.find((part) => part.mimeType?.startsWith('image/'))
  assert.ok(image, 'Missing screenshot of ' + name)
  return page.evaluate(
    async (url) => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const pixels = canvas.getContext('2d')!
      pixels.drawImage(bitmap, 0, 0)
      return Array.from(pixels.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data.slice(0, 3))
    },
    'data:' + image.mimeType + ';base64,' + image.data,
  )
}
