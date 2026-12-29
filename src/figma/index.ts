import '#src/figma/fonts.ts'
import { snapdom } from '@zumer/snapdom'
import { vector } from '@zumer/snapdom-vector'
import { effects as effectsOf } from '#src/figma/effects.ts'
import { FigmaError } from '#src/figma/error.ts'
import { masked, type Part } from '#src/figma/masked.ts'
import { omission } from '#src/figma/omit.ts'
import { cleanHtml } from '#src/figma/payload.ts'
import { redact } from '#src/figma/redact.ts'
import { scope } from '#src/figma/scope.ts'
import { intercept } from '#src/figma/sink.ts'
import { cleanSvgText, frame, withoutFonts } from '#src/figma/svg.ts'
import { standalone } from '#src/figma/standalone.ts'
import { turns } from '#src/figma/turns.ts'

/**
 * `html` is Figma's own paste format, `svg` the same layers as a standalone drawing.
 * `masked` tells that something was left out because of the masks.
 */
export type FigmaCopy = { html: string; svg: string; masked: boolean }

/** The browser has no size between this and nothing. */
const smallest = 1 / 64

/**
 * The exporter refuses a root without a size, such as a block where all is absolute. Give it the
 * smallest one. The page's own scripts do not see this.
 */
function measurable(root: Element) {
  root.getBoundingClientRect = () => {
    const { x, y, width, height } = Element.prototype.getBoundingClientRect.call(root)
    return new DOMRect(x, y, width || smallest, height || smallest)
  }
  return () => Reflect.deleteProperty(root, 'getBoundingClientRect')
}

async function convert(parts: Part[]): Promise<FigmaCopy> {
  const covered = masked(parts)
  const { hidden, pictures } = covered
  const { root, excluded, ...scoped } = scope(
    parts.map(({ el }) => el),
    hidden,
  )
  const restore = measurable(root)
  const sources = new Map<Element, Element>()
  const effects = effectsOf(sources)
  let written = ''
  const {
    left,
    exclude,
    reach,
    layouts,
    restore: putBack,
  } = omission(parts, hidden, scoped, sources, effects)
  const exporter = vector({ exclude })
  try {
    const shot = await snapdom(root, {
      exclude: excluded,
      plugins: [
        redact(
          scoped,
          { ...covered, left: parts.some(({ masks }) => masks.length) ? left : null },
          sources,
          effects,
        ),
        {
          ...exporter,
          async defineExports(context) {
            const { figma, ...others } = await exporter.defineExports!(context)
            return {
              ...others,
              figma: async (...options) => {
                written = await intercept(async () => figma(...options))
              },
            }
          },
        },
      ],
    })
    await shot.toFigma()
    const html = cleanHtml(written, layouts())
    putBack()
    const area = reach()
    if (Math.min(area.w, area.h) <= smallest) throw new FigmaError('figmaEmpty')
    const [[top]] = sources
    const draw = parts.some(({ masks }) => masks.length) ? exclude : standalone(top, exclude)
    const svg = frame(withoutFonts(cleanSvgText(await shot.toVector({ exclude: draw }))), area)
    return { html, svg, masked: left.size + hidden.size + pictures.size > 0 }
  } catch (error) {
    throw error instanceof FigmaError ? error : new FigmaError('figmaFailed', error)
  } finally {
    restore()
  }
}

// Copies take turns, since the exporter changes the page for a moment. The copy of a long article
// takes a few seconds. Something the exporter waits for in vain must not stop the next copies.
const inTurn = turns(30000)
export const copy = (parts: Part[]): Promise<FigmaCopy> => inTurn(() => convert(parts))

declare global {
  var pinpeckFigma: { copy: typeof copy } | undefined
}
globalThis.pinpeckFigma ??= { copy }
