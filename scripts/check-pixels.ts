import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright-core'
import { build } from 'vite'
import { browserPath } from '#scripts/chromium.ts'

type Pictures = typeof import('#src/studio/pictures.ts')

async function bundle(entry: string, name: string) {
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      lib: { entry: fileURLToPath(import.meta.resolve(entry)), formats: ['iife'], name },
      write: false,
    },
  })
  assert.ok(Array.isArray(result))
  return result[0].output[0].code
}

/** A copy of a partly masked object must not show what the mask hides in the original. */
async function checkRedactedCopy(browser: Browser) {
  const code = await bundle('#src/studio/pictures.ts', 'pictures')
  for (const deviceScaleFactor of [1, 1.25, 2]) {
    const page = await browser.newPage({ deviceScaleFactor })
    await page.addScriptTag({ content: code })
    const { results, clean, sized } = await page.evaluate(async () => {
      const { pictures } = window as Window & typeof globalThis & { pictures: Pictures }
      const viewport = { x: 0, y: 0, w: 200, h: 100 }
      const scale = devicePixelRatio
      const source = new OffscreenCanvas(viewport.w * scale, viewport.h * scale)
      const ctx = source.getContext('2d')!
      ctx.scale(scale, scale)
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 200, 100)
      ctx.fillStyle = 'red'
      ctx.fillRect(10, 10, 20, 20)
      ctx.fillStyle = 'blue'
      ctx.fillRect(30, 10, 20, 20)
      const style = { color: '', width: 1, alpha: 1, scope: 'both' as const }
      const box = { x: 10, y: 10, w: 40, h: 20 }
      const state = {
        layers: { marks: true, sizes: false },
        marks: [
          { ...style, kind: 'copy' as const, source: { ref: 1, box }, x: 100, y: 40, w: 80, h: 40 },
          { ...style, kind: 'mask' as const, x: 10, y: 10, w: 20, h: 20 },
        ],
      }
      const bitmap = source.transferToImageBitmap()
      const results = []
      for (const view of ['close', 'screen'] as const) {
        const { image } = pictures.exportPicture(bitmap, viewport, viewport, [], state, view)
        const picture = await createImageBitmap(await (await fetch(image.url)).blob())
        const output = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!
        output.drawImage(picture, 0, 0)
        const { data } = output.getImageData(0, 0, picture.width, picture.height)
        let hidden = 0
        let shown = 0
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 100 && data[i + 1] < 100 && data[i + 2] < 100) hidden++
          if (data[i + 2] > 200 && data[i] < 100) shown++
        }
        results.push({ view, hidden, shown: shown / scale ** 2 })
      }
      // The frame and the label of an element are only for the editor, its dimensions are asked for.
      const exported = (targets: { ref: number; box: typeof box; pin: [number, number] }[], sizes: boolean) =>
        pictures.exportPicture(
          bitmap,
          viewport,
          viewport,
          targets,
          { layers: { marks: true, sizes }, marks: [] },
          'close',
        ).image.url
      const plain = exported([], false)
      const target = { ref: 1, box, pin: [0.5, 0.5] as [number, number] }
      return {
        results,
        clean: exported([target], false) === plain,
        sized: exported([target], true) !== plain,
      }
    })
    assert.ok(clean && sized)
    assert.equal(results.length, 2)
    for (const result of results) {
      assert.equal(result.hidden, 0, 'masked pixels in a copy: ' + JSON.stringify(result))
      // The uncovered half is 400 square pixels in the original and 1600 in the copy.
      assert.ok(result.shown > 1700, 'the rest of the copy is visible: ' + JSON.stringify(result))
    }
    await page.close()
  }
}

export async function checkPixels(browser: Browser) {
  await checkRedactedCopy(browser)
  const code = await bundle('#src/studio/index.ts', 'studio')
  const results = []
  for (const deviceScaleFactor of [1, 1.25, 2]) {
    const page = await browser.newPage({ viewport: { width: 201, height: 99 }, deviceScaleFactor })
    await page.setContent(`<body style="font:11px Arial;color:red">Pinpeck 1Il0O
      <div style="height:25px;background:repeating-linear-gradient(90deg,red 0 1px,blue 1px 2px)"></div>
      <span style="color:blue">RGB 0123456789</span>`)
    const png = await page.screenshot()
    await page.addScriptTag({ content: code })
    const result = await page.evaluate(
      async (data) => {
        const source = await createImageBitmap(await (await fetch(data)).blob())
        const { studio } = window as Window &
          typeof globalThis & { studio: typeof import('#src/studio/index.ts') }
        const editor = studio.createStudio(
          document.body.attachShadow({ mode: 'open' }),
          source,
          { x: 0, y: 0, w: innerWidth, h: innerHeight },
          () => {},
          // No pin is opened here, so nothing is ever said.
          {} as Parameters<typeof studio.createStudio>[4],
        )
        editor.configure('pair', { x: 5.4, y: 4.4, w: 120, h: 64 }, [])
        const read = (image: ImageBitmap, x: number, y: number, w: number, h: number) => {
          const ctx = new OffscreenCanvas(w, h).getContext('2d')!
          ctx.drawImage(image, -x, -y)
          return ctx.getImageData(0, 0, w, h).data
        }
        const outputs = []
        for (const pic of await editor.images()) {
          const blob = await (await fetch(pic.url)).blob()
          const image = await createImageBitmap(blob)
          const x = pic.view === 'screen' ? 0 : Math.round(5.4 * devicePixelRatio)
          const y = pic.view === 'screen' ? 0 : Math.round(4.4 * devicePixelRatio)
          const w = pic.view === 'screen' ? source.width : 120 * devicePixelRatio
          const h = pic.view === 'screen' ? source.height : 64 * devicePixelRatio
          const expected = read(source, x, y, w, h)
          const actual = read(image, 0, 0, w, h)
          let differences = 0
          for (let i = 0; i < actual.length; i += 4)
            if (actual.subarray(i, i + 4).some((value, j) => value !== expected[i + j])) differences++
          outputs.push({
            view: pic.view,
            dimensions: [image.width, image.height],
            expected: [w, h],
            type: blob.type,
            differences,
          })
        }
        editor.destroy()
        return outputs
      },
      'data:image/png;base64,' + png.toString('base64'),
    )
    assert.deepEqual(
      result.map((pic) => pic.view),
      ['close', 'screen'],
    )
    results.push(...result)
    await page.close()
  }
  for (const result of results) {
    assert.equal(result.differences, 0, JSON.stringify(result))
    assert.equal(result.type, 'image/png')
    assert.deepEqual(result.dimensions, result.expected)
  }
}

if (import.meta.main) {
  const browser = await chromium.launch({ executablePath: browserPath() })
  try {
    await checkPixels(browser)
  } finally {
    await browser.close()
  }
}
