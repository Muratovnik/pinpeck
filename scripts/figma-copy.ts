import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CDPSession, Page } from 'playwright-core'
import { root } from '#scripts/paths.ts'
import type { FigmaCopy } from '#src/figma/index.ts'

type Point = { x: number; y: number }
export type Layer = {
  tag?: string
  text?: string
  /** `quad` tells the corners of a turned or moved layer. All that is in it is told as if it was not. */
  rect: { x: number; y: number; width: number; height: number; quad?: Record<string, Point> }
  styles?: Record<string, string>
  attributes?: Record<string, string>
  childNodes?: Layer[]
  lineCount?: number
  firstLineOffset?: number
  pseudoElementStyles?: Record<string, Record<string, string>>
}
export type Result = Partial<FigmaCopy> & { key?: string; cause?: string }

export const decode = (html: string, name: string) =>
  JSON.parse(Buffer.from(html.split(`(${name})`)[1].split(`(/${name})`)[0], 'base64').toString('utf8'))

export const flatten = (layer: Layer): Layer[] => [layer, ...(layer.childNodes ?? []).flatMap(flatten)]

type Place = (point: Point) => Point
/** Put each layer where Figma shows it. */
function show(layer: Layer, outer: Place = (point) => point) {
  const { x, y, width: w, height: h, quad } = layer.rect
  let place = outer
  if (quad && w && h) {
    const [a, b, d] = [quad.p1, quad.p2, quad.p4]
    place = (point) => {
      const [across, down] = [(point.x - x) / w, (point.y - y) / h]
      return outer({
        x: a.x + across * (b.x - a.x) + down * (d.x - a.x),
        y: a.y + across * (b.y - a.y) + down * (d.y - a.y),
      })
    }
  }
  const ends = [0, 1, 2, 3].map((i) => place({ x: x + (i % 2) * w, y: y + (i >> 1) * h }))
  const [xs, ys] = [ends.map((end) => end.x), ends.map((end) => end.y)]
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  layer.rect = { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top, quad }
  for (const child of layer.childNodes ?? []) show(child, place)
  return layer
}
export const layers = ({ html }: Result) => flatten(show(decode(html!, 'figh2d')[0].root))
export const texts = (result: Result) => layers(result).flatMap(({ text }) => text?.trim() || [])

/** Runs in the world of the extension. The masks lie over the elements that `hidden` names. */
export const call = async (selected: string, hidden: string): Promise<Result> => {
  const find = (selector: string) => (selector ? [...document.querySelectorAll(selector)] : [])
  try {
    return await globalThis.pinpeckFigma!.copy(
      find(selected).map((el) => {
        const { x, y } = el.getBoundingClientRect()
        const lines = find(hidden).flatMap((part) => [...part.getClientRects()])
        const masks = lines.map((line) => ({ x: line.x - x, y: line.y - y, w: line.width, h: line.height }))
        return { el, masks }
      }),
    )
  } catch (error) {
    const { key, cause } = error as Error & { key?: string }
    return { key, cause: String(cause) }
  }
}

export async function evaluate<A extends unknown[], R>(
  session: CDPSession,
  contextId: number,
  func: (...args: A) => R,
  ...args: A
): Promise<Awaited<R>> {
  const expression = `(${func})(...${JSON.stringify(args)})`
  const options = { expression, contextId, awaitPromise: true, returnByValue: true }
  const { result, exceptionDetails } = await session.send('Runtime.evaluate', options)
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}

/** Open a page and find the world where the converter runs, apart from the page's own scripts. */
export async function open(page: Page, url: string) {
  const session = await page.context().newCDPSession(page)
  const worlds: { id: number; origin: string }[] = []
  session.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context))
  await session.send('Runtime.enable')
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready)
  const extension = worlds.find(({ origin }) => origin.startsWith('chrome-extension:'))
  return { session, world: extension?.id }
}

/** Put the converter into a world of its own on a page where the extension does not run by itself. */
export async function inject(session: CDPSession) {
  const { frameTree } = await session.send('Page.getFrameTree')
  const { executionContextId } = await session.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id,
  })
  const expression = readFileSync(join(root, 'tmp/browser/figma.js'), 'utf8')
  await session.send('Runtime.evaluate', { expression, contextId: executionContextId })
  return executionContextId
}
