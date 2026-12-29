import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { call, decode, evaluate, inject, layers, open } from '#scripts/figma-copy.ts'

const body = `<!doctype html><style>
body {font:20px/26px Arial;width:300px}
p::first-letter {float:left;font-size:32px}
p::first-line {font-variant:small-caps;color:#236}
</style>
<main>
<div style="color:white;-webkit-text-stroke:1px #234">Outline</div>
<div style="text-shadow:2px 2px 4px #0008">Shadow</div>
<div style="background:yellow"><div style="background:cyan;mix-blend-mode:multiply">Blend</div></div>
<div style="word-spacing:12px">More space here</div>
<p>First phrase<br>Next one</p>
<math display="block"><mfrac><mi>x</mi><msqrt><mi>y</mi><mo>+</mo><mn>2</mn></msqrt></mfrac></math>
<div style="clip-path:inset(8px round 12px);background:teal;padding:14px">Cut</div>
<div id="wrapped" style="text-shadow:1px 3px 4px #0008;width:90px">Orange Purple</div>
</main>`

export async function check({ browser }: Context) {
  const page = await browser.newPage()
  await page.route('https://shop.test/', (route) => route.fulfill({ contentType: 'text/html', body }))
  const { session } = await open(page, 'https://shop.test/')
  const world = await inject(session)
  const result = await evaluate(session, world, call, 'main', '')
  assert.ok(result.html, result.cause)
  const all = layers(result)
  const parent = (value: string) => all.find((n) => n.childNodes?.some((c) => c.text === value))!
  for (const value of ['Outline', 'Shadow']) {
    const image = parent(value).childNodes?.find((c) => c.tag === 'IMG')
    const url = image?.attributes?.currentSrc
    assert.ok(url, value)
    assert.ok(url.startsWith('data:image/png'), value)
    assert.ok(decode(result.html, 'figh2d')[0].assets[url], value)
    const ink = await page.evaluate(async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data
      let alpha = 0,
        blue = 0
      for (let i = 3; i < pixels.length; i += 4) {
        alpha = Math.max(alpha, pixels[i])
        if (pixels[i] > 80) blue = Math.max(blue, pixels[i - 1])
      }
      return { alpha, blue }
    }, url)
    if (value === 'Outline') assert.ok(ink.alpha > 200 && ink.blue >= 67)
    else assert.ok(ink.alpha > 10 && ink.alpha <= 136 && ink.blue === 0)
  }
  assert.equal(parent('Blend').styles?.backgroundColor, 'rgb(0, 255, 0)')
  assert.equal(
    all.filter((c) => c.styles?.letterSpacing === '12px' && c.childNodes?.[0]?.text === ' ').length,
    2,
  )
  assert.equal(parent('irst').styles?.textTransform, 'uppercase')
  assert.equal(parent('irst').styles?.fontSize, '14px')
  assert.equal(parent('irst').styles?.color, 'rgb(34, 51, 102)')
  assert.equal(parent('Next one').styles?.color, 'rgb(0, 0, 0)')
  assert.ok(all.some((c) => c.text === '√'))
  assert.equal(
    all.filter((c) => c.styles?.backgroundColor === 'rgb(0, 0, 0)' && c.rect.height === 1).length,
    2,
  )
  assert.ok(parent('x').rect.y < parent('y').rect.y)
  assert.ok(parent('y').rect.x < parent('+').rect.x)
  const cut = parent('Cut')
  const frame = all.find((c) => c.childNodes?.includes(cut))!
  assert.equal(frame.styles?.overflow, 'hidden')
  assert.equal(frame.styles?.borderTopLeftRadius, '12px')
  assert.equal(frame.rect.width, cut.rect.width - 16)
  assert.equal(frame.rect.x, cut.rect.x + 8)
  const wrapped = all.find((c) => c.childNodes?.some((n) => n.text?.trim() === 'Orange'))
  assert.equal(wrapped?.childNodes?.filter((c) => c.tag === 'IMG').length, 2)
  assert.ok(wrapped?.childNodes?.some((c) => c.text === 'Purple'))
  const masked = await evaluate(session, world, call, 'main', 'main>div:nth-child(-n+2),#wrapped')
  assert.ok(masked.masked)
  assert.deepEqual(decode(masked.html!, 'figh2d')[0].assets, {})
  assert.ok(!layers(masked).some((c) => c.tag === 'IMG' || c.text === 'Shadow' || c.text === 'Outline'))
  assert.ok(layers(masked).some((c) => c.text === 'Blend'))
  await page.close()
}
