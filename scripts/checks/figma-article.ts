import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { evaluate, inject, open, texts } from '#scripts/figma-copy.ts'

export async function check({ browser }: Context) {
  const page = await browser.newPage()
  const article = 'Large articles contain many ordinary words. '.repeat(60).trim()
  await page.route('https://shop.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<article style="width: 300px">${article}</article>` }),
  )
  const { session } = await open(page, 'https://shop.test/')
  const world = await inject(session)
  const { copy, reads } = await evaluate(session, world, async () => {
    const original = Range.prototype.getClientRects
    let reads = 0
    Range.prototype.getClientRects = function () {
      if (this.startContainer instanceof Text) reads++
      return original.call(this)
    }
    try {
      const el = document.querySelector('article')!
      const copy = await globalThis.pinpeckFigma!.copy([{ el, masks: [] }])
      return { copy, reads }
    } finally {
      Range.prototype.getClientRects = original
    }
  })
  assert.equal(texts(copy).join(' ').replace(/\s+/g, ' '), article)
  assert.ok(reads < article.length / 2, `${reads} text measurements for ${article.length} characters`)
}
