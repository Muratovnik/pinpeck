import { board, listed } from '#src/figma/pen.ts'

/**
 * Sites give the fonts that they host names of their own, and Figma would take another font. The
 * known ways: `Inter Variable`, `InterVariable`, `Inter VF` and the `__Inter_1a2b3c` of Next.js.
 */
export const fontName = (name: string) =>
  name
    .replace(/["']/g, '')
    .trim()
    .replace(/^__(.+)_[\da-f]{6}$/i, (_, family: string) => family.replaceAll('_', ' '))
    .replace(/(?<=\w)[ _-]?(?:Variable|VF)$/i, '')

const generic =
  /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|ui-[\w-]+|-apple-system|BlinkMacSystemFont)$/i
/** Windows has no such fonts and shows others for them. */
const borrowed = /^(helvetica|times|courier)$/i
/** What the systems show for a word that names no font. */
const usual = [
  'Segoe UI',
  'Arial',
  'Times New Roman',
  'Consolas',
  'Courier New',
  'Comic Sans MS',
  'Helvetica',
  'Times',
  'Menlo',
  'Roboto',
  'Ubuntu',
  'Cantarell',
  'Noto Sans',
  'DejaVu Sans',
  'DejaVu Serif',
  'DejaVu Sans Mono',
  'Liberation Sans',
  'Liberation Serif',
  'Liberation Mono',
]
const letters = 'mmMMwwWlli1230 жщЖЩфыЯ'

/**
 * Figma takes the first font of a list that it knows, and has its own idea of the words for the font
 * of the system. Put the font that the browser took first.
 */
export function families() {
  const pen = board()
  const widths = new Map<string, number>()
  const width = (list: string) => {
    if (!widths.has(list) && pen) {
      pen.font = `72px ${list}`
      widths.set(list, pen.measureText(letters).width)
    }
    return widths.get(list) ?? 0
  }
  const quoted = (name: string) => (generic.test(name) ? name : JSON.stringify(name))
  /** Where the browser has no such font, it goes on to the next one. */
  const there = (name: string) =>
    /^(monospace|serif)$/.test(name) ||
    ['monospace', 'serif'].some((next) => width(`${quoted(name)}, ${next}`) !== width(next))
  const seen = (name: string) => {
    const unnamed = generic.test(name) || (borrowed.test(name) && navigator.userAgent.includes('Windows NT'))
    if (!unnamed) return name
    const alike = usual.find(
      (one) => one !== name && there(one) && width(quoted(one)) === width(quoted(name)),
    )
    return alike ?? name
  }
  const known = new Map<string, string>()
  /** The fonts that lists with the same first name turned out to be. */
  const found = new Map<string, Set<string>>()

  return {
    found,
    list(value: string) {
      if (known.has(value)) return known.get(value)!
      const names = listed(value).map((name) => name.replace(/^["']|["']$/g, ''))
      const first = [...names, 'serif'].find(there) ?? names[0]
      const all = [...new Set([seen(first), ...names].map(fontName))]
      const key = fontName(names[0])
      found.set(key, (found.get(key) ?? new Set()).add(all[0]))
      known.set(value, all.join(', '))
      return all.join(', ')
    },
  }
}
export type Families = ReturnType<typeof families>
