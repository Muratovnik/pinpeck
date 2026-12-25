import assert from 'node:assert/strict'
import { type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'pair' } }

export async function check({ page, start, root, btn, clearSelection, count }: Context) {
  await start()
  await btn('tool', 'loop').click()
  // An open C-shaped gesture must not paint a chord across the gap.
  await page.mouse.move(260, 100)
  await page.mouse.down()
  for (const [x, y] of [
    [45, 100],
    [45, 335],
    [260, 335],
  ])
    await page.mouse.move(x, y, { steps: 10 })
  const stroke = await root.locator('canvas[aria-label]').evaluate(async (canvas: HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame)
    const ctx = canvas.getContext('2d')!
    const at = (x: number) => {
      const px = ctx.getImageData(
        Math.round(x * devicePixelRatio) - 2,
        Math.round(210 * devicePixelRatio),
        5,
        1,
      ).data
      return Math.max(px[3], px[7], px[11], px[15], px[19])
    }
    return { ink: at(45), gap: at(260) }
  })
  assert.ok(stroke.ink > 100 && stroke.gap === 0, JSON.stringify(stroke))
  await page.mouse.up()
  await btn('clearSelection').click()
  await page.mouse.move(155, 14)
  await page.mouse.down()
  for (let i = 1; i <= 72; i++) {
    const t = (i * Math.PI) / 18 - Math.PI / 2
    await page.mouse.move(155 + 145 * Math.cos(t), 208 + 194 * Math.sin(t))
  }
  await page.mouse.up()
  const before = await count()
  assert.ok(before > 0)
  await page.mouse.click(28, 455)
  assert.ok(await clearSelection.isDisabled())
  assert.equal(await count(), 0)
  await page.keyboard.press('Control+z')
  assert.equal(await count(), before)
  await page.keyboard.down('Control')
  await page.mouse.click(330, 120)
  await page.keyboard.up('Control')
  assert.equal(await count(), before + 1)
  assert.equal(await btn('tool', 'loop').getAttribute('aria-pressed'), 'true')
}
