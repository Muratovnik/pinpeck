import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'
import { call, evaluate, flatten, inject, layers, open, type Layer } from '#scripts/figma-copy.ts'

/**
 * Figma fills each text again by itself. Here is what the lines of a page depend on and the pasted
 * layers do not show by themselves: each block is one reason.
 */
const body = `<!doctype html><title>Shop</title>
<style>
  body { margin: 40px; font: 16px/24px Arial, 'Liberation Sans'; background: white; color: black }
  main { width: 480px }
  main > * { margin: 0 0 24px }
  sup { font-size: 11px; line-height: 11px }
  .tag { padding: 2px 8px; background: rgb(220, 230, 255) }
  #beside img { float: right; width: 160px; height: 60px; margin-left: 20px }
  #beside p { margin: 0 }
  #tall img { float: right; width: 160px; height: 200px; margin-left: 20px }
  @font-face { font-family: Heads; src: local('Sitka Text') }
  #heading { font: 60px/60px Heads, Arial; letter-spacing: -1px; white-space: nowrap }
  table { border-spacing: 0 }
  td { padding: 0 8px }
</style>
<main>
  <p id="picture"><svg width="20" height="20"><circle cx="10" cy="10" r="9"/></svg> Чашка из фарфора<br>Блюдце<br>Ложка</p>
  <p id="field"><input type="checkbox"> Доставка до двери<br>и подъём на этаж</p>
  <p id="tagged"><span class="tag">Новинка</span> Чайник на два литра<br>с ситечком</p>
  <p id="note">Чашка<sup>[1]</sup> и <u>блюдце</u> с тонкой каймой<sup>[12]</sup>, белые и синие</p>
  <p id="middle" style="text-align: center">Чашка<sup>[1]</sup> и блюдце из тонкого белого фарфора с синей каймой, а к ним чайник</p>
  <p id="back" dir="rtl">فنجان<sup>[1]</sup> من الخزف الأبيض<br>وصحن أزرق<sup>[2]</sup> مع ملعقة<br>وإبريق</p>
  <table id="table" dir="rtl"><tr><td>أول</td><td>ثان</td><td>ثالث</td></tr></table>
  <div id="beside"><img alt=""><p id="around">Чашка из белого фарфора подходит к чайнику из того же набора и к блюдцу с синей каймой, а ещё к сахарнице и к молочнику.</p><p id="next">Чайник вмещает два литра</p></div>
  <div id="tall"><img alt=""><p id="along">Чашка из белого фарфора подходит к чайнику из того же набора и к блюдцу с синей каймой.</p></div>
  <h1 id="heading">Чашка и блюдце</h1>
  <ul id="rows" style="line-height:17.3px"><li>Blue</li><li>White</li></ul>
  <p id="mixed" dir="rtl">מקור ABC<sup>[1]</sup> DEF<sup>[2]</sup> סוף</p>
  <p id="arabic" dir="rtl">مصدر ABC<sup><a href="#">[1]</a></sup> DEF<sup>[2]</sup> كتاب</p>
  <h2 id="odd" style="font:24px/30px Arial">Title</h2>
  <p id="justify" style="text-align:justify;width:240px">Hello one<sup>[3]</sup> long words with another name</p>
  <p id="sizes" style="font:30px/38px Arial">Big <small style="font-size:12px">small</small></p>
  <ol id="ordered" dir="rtl" start="3"><li>أول</li><li>ثان</li></ol>
  <input id="hint" dir="rtl" placeholder="مرحبا" value="PRIVATE-HINT">
  <p id="keys">1️⃣ #️⃣ 2</p>
</main>
<script>
  // The word goes to the next line only because of the note that belongs to it.
  const note = document.querySelector('#note')
  const [text] = [...note.childNodes].filter((node) => node.nodeValue?.includes('каймой'))
  const range = document.createRange()
  const at = (from, to) => {
    range.setStart(text, from)
    range.setEnd(text, to)
    return [...range.getClientRects()].at(-1)
  }
  const start = text.data.indexOf('каймой')
  for (let width = 300; width > 120; width--) {
    note.style.width = width + 'px'
    const [before, word] = [at(0, start - 1), at(start, text.data.length)]
    const room = note.getBoundingClientRect().right - before.right
    if (word.top > before.top + 4 && room > word.width + 6) break
  }
</script>`

/** Where the page has the texts of an element. */
function places(el: Element) {
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const found: { text: string; x: number; y: number }[] = []
  while (nodes.nextNode()) {
    const text = nodes.currentNode as Text
    for (const { index, 0: word } of text.data.matchAll(/\S+/g)) {
      range.setStart(text, index)
      range.setEnd(text, index + word.length)
      const { x, y } = range.getBoundingClientRect()
      found.push({ text: word, x, y })
    }
  }
  return found
}

const pictured = ({ tag }: Layer) => tag === 'IMG' || tag === 'INPUT' || tag === 'SVG'
/** The texts between two boxes in a line, which Figma makes one text of. */
function runs(block: Layer) {
  const found: Layer[][] = [[]]
  const walk = (layer: Layer) => {
    const { display = '', backgroundColor = 'transparent' } = layer.styles ?? {}
    const apart = layer.tag && (pictured(layer) || display !== 'inline' || backgroundColor !== 'transparent')
    if (apart) found.push([])
    else if (!layer.tag || layer.tag === 'BR') found.at(-1)!.push(layer)
    else layer.childNodes!.forEach(walk)
  }
  block.childNodes!.forEach(walk)
  return found
}

export async function check({ browser }: Context) {
  const page = await browser.newPage()
  await page.route('https://shop.test/', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body }),
  )
  const { session } = await open(page, 'https://shop.test/')
  const world = await inject(session)
  const copy = async (selected: string) => {
    const result = await evaluate(session, world, call, selected, '')
    assert.equal(result.key, undefined, `${selected}: ${result.key} ${result.cause}`)
    return layers(result)
  }
  const near = (actual: number, expected: number, name: string) =>
    assert.ok(Math.abs(actual - expected) <= 2, `${name}: ${actual} instead of ${expected}`)

  for (const name of ['picture', 'field', 'tagged', 'note', 'middle', 'back', 'around', 'next', 'along']) {
    const all = await copy('#' + name)
    const blocks = all.filter(({ childNodes }) => childNodes?.some((one) => !one.tag && one.text!.trim()))
    const startOf = ({ rect }: Layer) => (name === 'back' ? rect.x + rect.width : rect.x)
    for (const run of blocks.flatMap(runs)) {
      const [start] = run.filter(({ text }) => text?.trim())
      const last = run.findLastIndex(({ text }) => text?.trim())
      const block = blocks.find((one) => flatten(one).includes(start))
      // Figma forgets where such a text starts when a line ends in it.
      if (block && run.slice(0, last).some(({ tag }) => tag === 'BR'))
        near(startOf(start), startOf(block), `${name}: start of «${start.text}»`)
    }
    // The first word of every layer, and with it the end of the line before.
    const words = await page.locator('#' + name).evaluate(places)
    for (const { text, rect, lineCount = 1, firstLineOffset = 0 } of all) {
      const [first] = text?.trim().split(/\s+/) ?? []
      if (!first || lineCount > 1) continue
      const same = words.filter((word) => word.text === first || word.text.includes(first))
      const x = rect.x + firstLineOffset
      assert.ok(
        name === 'back' || same.some((word) => Math.abs(word.x - x) <= 40 && Math.abs(word.y - rect.y) <= 6),
        `${name}: «${first}» at ${x}, ${rect.y}, not at ${JSON.stringify(same)}`,
      )
    }
  }

  // The word and its note stay together, and Figma is told so: the word would fit in the line before.
  const note = await copy('#note')
  const at = (all: Layer[], word: RegExp) => all.find(({ text }) => word.test(text ?? ''))!
  near(at(note, /^каймой/).rect.x, note[0].rect.x, 'the word with the note')
  assert.ok(Math.abs(at(note, /^каймой/).rect.y - at(note, /\[12\]/).rect.y) < 12)

  // Figma puts the cells of a row from the left to the right.
  const cells = (await copy('#table')).filter(({ tag }) => tag === 'TD').map(({ rect }) => rect.x)
  assert.deepEqual(
    cells,
    cells.toSorted((a, b) => a - b),
  )
  assert.equal(cells.length, 3)

  // Figma writes in the wide letters for small text. Only some systems have a font to see that with.
  const widths = await page.locator('#heading').evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return ['auto', 'none'].map((sizing) => {
      el.style.fontOpticalSizing = sizing
      return range.getBoundingClientRect().width
    })
  })
  await page.locator('#heading').evaluate((el) => el.removeAttribute('style'))
  const [{ styles: heading }] = await copy('#heading')
  const closer = (widths[1] - widths[0]) / 'Чашка и блюдце'.length
  assert.ok(Math.abs(parseFloat(heading!.letterSpacing) + 1 + closer) < 0.1, `letters by ${closer} closer`)

  const rows = (await copy('#rows')).filter(({ tag }) => tag === 'LI')
  assert.equal(rows.length, 2)
  for (const { styles, rect } of rows) {
    assert.ok(!styles!.height || styles!.height === 'auto')
    const advance = Math.ceil(rect.height) + parseFloat(styles!.marginBottom ?? '0')
    assert.ok(Math.abs(advance - rect.height) < 0.02, `list step ${advance}`)
  }
  const [title] = await copy('#odd')
  const titleText = at(flatten(title), /^Title$/)
  const titleTop = titleText.rect.y - title.rect.y
  const gap = title.rect.height - titleText.rect.height
  const line = title.childNodes![0]
  const above = line.tag ? parseFloat(line.styles!.marginTop) : gap / 2
  assert.ok(Math.abs(above - titleTop) < 0.05, `heading top ${above} instead of ${titleTop}`)
  for (const id of ['mixed', 'arabic', 'justify', 'sizes']) {
    const [block] = await copy('#' + id)
    const words = await page.locator('#' + id).evaluate(places)
    for (const { text, x, y } of words) {
      const part = block.childNodes!.find((child) =>
        child.childNodes?.some((one) => one.text?.trim() === text),
      )
      assert.equal(part?.styles?.position, 'absolute', `${id} ${text}`)
      near(block.rect.x + parseFloat(part!.styles!.left), x, text)
      near(block.rect.y + parseFloat(part!.styles!.top), y, text)
    }
  }
  const list = await copy('#ordered')
  const items = list.filter(({ tag }) => tag === 'LI')
  assert.equal(items.length, 2)
  for (const [i, item] of items.entries()) {
    const mark = at(flatten(item), new RegExp(`^${i + 3}\\.`))
    assert.ok(mark.rect.x >= item.rect.x + item.rect.width)
  }
  assert.ok(at(await copy('#ordered li:last-child'), /^4\.$/))
  const hint = await copy('#hint')
  const field = hint[0].rect
  const label = at(hint, /^مرحبا$/).rect
  near(label.x + label.width, field.x + field.width - 4, 'right edge of hint')
  assert.doesNotMatch(JSON.stringify(hint), /PRIVATE-HINT/)
  const masked = await evaluate(session, world, call, 'main', '#hint')
  assert.ok(masked.masked)
  const kept = JSON.stringify(layers(masked))
  assert.match(kept, /Blue/)
  assert.doesNotMatch(kept, /مرحبا|PRIVATE-HINT/)
  const keys = await copy('#keys')
  for (const key of ['1️⃣', '#️⃣']) {
    const span = keys.find(({ childNodes }) => childNodes?.some(({ text }) => text === key))
    assert.match(span!.styles!.fontFamily, /Emoji/)
  }
}
