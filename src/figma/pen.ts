/** A canvas for letters. The words for the fonts of the system mean others in another language. */
export function board() {
  const canvas = document.createElement('canvas')
  canvas.lang = document.documentElement.lang
  return canvas.getContext('2d')
}

/** A canvas that writes in the font of an element. */
type Lettering = Pick<
  CSSStyleDeclaration,
  'fontStyle' | 'fontWeight' | 'fontSize' | 'fontFamily' | 'letterSpacing'
>
export function pen({ fontStyle, fontWeight, fontSize, fontFamily, letterSpacing }: Lettering) {
  const letters = board()
  if (letters) {
    letters.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
    if (letterSpacing.endsWith('px')) letters.letterSpacing = letterSpacing
  }
  return letters
}

/** The picture behind an address in the copy, once it can be drawn, or nothing. */
export async function loaded(url: string) {
  const picture = new Image()
  if (!url.startsWith('data:')) return
  picture.src = url
  try {
    await picture.decode()
    return picture
  } catch {
    // A picture that is broken on the page as well.
  }
}

/** SnapDOM writes a picture that several elements have only once, as a variable of the copy. */
export const shared = (value: string, copy: HTMLElement) =>
  value.replace(/var\((--snapdom-b\d+)\)/g, (_, name: string) => copy.style.getPropertyValue(name))

/** The parts of a computed value between its commas, without those inside of brackets and quotes. */
export function listed(value: string) {
  const parts = ['']
  let depth = 0
  let quoted = false
  for (const letter of value) {
    if (letter === '"') quoted = !quoted
    else if (!quoted && letter === '(') depth++
    else if (!quoted && letter === ')') depth--
    if (letter === ',' && !depth && !quoted) parts.push('')
    else parts[parts.length - 1] += letter
  }
  return parts.map((part) => part.trim())
}
