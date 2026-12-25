import assert from 'node:assert/strict'
import test from 'node:test'
import { client } from '#src/bridge/client.ts'
import { arrange } from '#src/figma/arrange.ts'
import { FigmaError } from '#src/figma/error.ts'
import { fontName, type Families } from '#src/figma/families.ts'
import type { Layer } from '#src/figma/layer.ts'
import type { Layout } from '#src/figma/layout.ts'
import { cleanHtml } from '#src/figma/payload.ts'
import { clipboard, ClipboardItem, intercept } from '#src/figma/sink.ts'
import { turns } from '#src/figma/turns.ts'

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64')

test('a changed exporter is reported instead of an empty or unreadable copy', async () => {
  const item = new ClipboardItem({ 'text/html': Promise.resolve(new Blob(['<span>'])) })
  assert.equal(await intercept(() => clipboard.write([item])), '<span>')
  await assert.rejects(
    intercept(async () => {}),
    { key: 'figmaFormat' },
  )
  assert.throws(() => cleanHtml('<span>another format</span>', []), { key: 'figmaFormat' })
  const empty = `(figmeta)${encoded({ dataType: 'h2d' })}(/figmeta)(figh2d)${encoded([])}(/figh2d)`
  assert.throws(() => cleanHtml(empty, []), { key: 'figmaFormat' })
})

test('a copy that never ends is given up, and its late result does not get into the next one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const inTurn = turns(1000)
  const write = (html: Promise<string>) =>
    intercept(() =>
      clipboard.write([new ClipboardItem({ 'text/html': html.then((text) => new Blob([text])) })]),
    )
  const results = ['everything', 'masked'].map((text) => {
    let end = () => {}
    const html = new Promise<string>((resolve) => (end = () => resolve(text)))
    return { copy: inTurn(() => write(html)), end }
  })
  const [first, next] = results
  const refused = assert.rejects(first.copy, { key: 'figmaFailed' })
  await new Promise(setImmediate)
  t.mock.timers.tick(1000)
  await refused
  await new Promise(setImmediate)
  next.end()
  first.end()
  assert.equal(await next.copy, 'masked')
})

test('a font has the name that Figma knows it by', () => {
  for (const [name, known] of [
    ['Inter Variable', 'Inter'],
    ['"Inter Variable"', 'Inter'],
    ['InterVariable', 'Inter'],
    ['Inter VF', 'Inter'],
    ['__Open_Sans_1a2b3c', 'Open Sans'],
    ['Inter', 'Inter'],
    ['Variable', 'Variable'],
    ['sans-serif', 'sans-serif'],
  ])
    assert.equal(fontName(name), known)
})

const fonts: Families = { found: new Map(), list: (names) => names }
const layer = (index: number, rect: number[], styles = {}, childNodes?: Layer[]): Layer => {
  const [x, y, width, height] = rect
  return {
    nodeType: 1,
    id: `${index}`,
    tag: 'DIV',
    attributes: { 'data-pinpeck-layer': `${index}` },
    rect: { x, y, width, height },
    styles,
    childNodes,
  }
}

test('what stands out of the elements around the selection keeps its place', () => {
  const copy = (overflow: string) => {
    const inner = layer(2, [150, 20, 100, 40], { marginLeft: '50px' })
    const around = layer(1, [100, 0, 100, 100], { overflow, borderLeftWidth: '2px' }, [inner])
    const root = layer(0, [0, 0, 200, 100], { backgroundColor: 'red', paddingLeft: '100px' }, [around])
    const layouts: Layout[] = [
      { styles: {}, texts: [], part: 'around' },
      { styles: {}, texts: [], part: 'around' },
      { styles: {}, texts: [] },
    ]
    arrange(root, layouts, fonts)
    return { root, around, inner }
  }
  const open = copy('visible')
  assert.deepEqual(open.root.rect, { x: 150, y: 20, width: 100, height: 40 })
  assert.equal(open.root.styles!.backgroundColor, undefined, 'it never was behind all of this')
  assert.deepEqual(open.around.rect, { x: 150, y: 20, width: 50, height: 40 })
  assert.equal(open.inner.rect.width, 100)
  assert.equal(open.inner.styles!.left, '0px')
  assert.equal(open.inner.styles!.marginLeft, undefined)

  const cut = copy('hidden')
  assert.deepEqual(cut.root.rect, { x: 150, y: 20, width: 50, height: 40 })
  assert.equal(cut.root.styles!.backgroundColor, 'red')
})

test('layers that Figma would lose or put elsewhere are told in another way', () => {
  const inline = { display: 'inline-block' }
  const space = (x: number, text = ' '): Layer => ({
    nodeType: 3,
    id: `space-${x}`,
    text,
    rect: { x, y: 0, width: 4, height: 10 },
  })
  const plain = (count: number): Layout[] => Array.from({ length: count }, () => ({ styles: {}, texts: [] }))
  const line = (text: string, block: string) => {
    const [first, second] = [layer(1, [0, 0, 20, 10], inline), layer(2, [24, 0, 20, 10], inline)]
    const last = layer(3, [0, 10, 100, 10], { display: block })
    const root = layer(0, [0, 0, 100, 20], { display: 'block' }, [first, space(20, text), second, last])
    arrange(root, plain(4), fonts)
    return { left: root.childNodes!.map(({ id }) => id), margin: first.styles!.marginRight }
  }
  assert.deepEqual(line(' ', 'block'), { left: ['1', '2', '3'], margin: '4px' })
  assert.deepEqual(line('or', 'block'), { left: ['1', 'space-20', '2', '3'], margin: undefined })
  assert.deepEqual(line(' ', 'inline-block'), { left: ['1', 'space-20', '2', '3'], margin: undefined })

  const cells = [1, 2, 3].map((i) => layer(i, [i, 0, 1, 1], { display: 'table-cell' }))
  const row = (direction: string) => {
    const styles = { display: 'table-row', direction }
    const root = layer(0, [0, 0, 10, 1], styles, [...cells])
    arrange(root, plain(4), fonts)
    return root.childNodes!.map(({ id }) => id)
  }
  assert.deepEqual(row('ltr'), ['1', '2', '3'])
  assert.deepEqual(row('rtl'), ['3', '2', '1'])

  const shown = layer(2, [5, 5, 30, 10], { position: 'absolute' })
  const point = layer(1, [0, 0, 0, 0], { display: 'block' }, [shown])
  arrange(layer(0, [0, 0, 100, 100], {}, [point]), plain(3), fonts)
  assert.ok(point.rect.height > 0 && point.rect.height < 0.1, 'Figma puts nothing into a point')
})

test('the converter is loaded on the first copy only and its failure is explained', async (t) => {
  const messages: unknown[] = []
  const copied = { html: '<span>', svg: '<svg/>', masked: false }
  let failure: unknown
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome')
    globalThis.pinpeckFigma = undefined
  })
  Object.assign(globalThis, {
    chrome: {
      runtime: {
        async sendMessage(message: unknown) {
          messages.push(message)
          globalThis.pinpeckFigma = {
            async copy() {
              if (failure) throw failure
              return copied
            },
          }
          return {}
        },
      },
    },
  })
  assert.equal(await client.figma([]), copied)
  assert.equal(await client.figma([]), copied)
  assert.deepEqual(messages, [{ pinpeck: 'figma', args: [] }])
  failure = new FigmaError('figmaEmpty')
  await assert.rejects(client.figma([]), {
    key: 'figmaEmpty',
    message: /^Nothing to copy for Figma/,
  })
  failure = new TypeError('unexpected')
  await assert.rejects(client.figma([]), {
    key: 'figmaFailed',
    message: /^Could not convert/,
  })
})
