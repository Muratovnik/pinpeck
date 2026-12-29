import { pen } from '#src/figma/pen.ts'
import { clear } from '#src/figma/shadows.ts'
import {
  box,
  content,
  cut,
  floats,
  hold,
  inLine,
  isBlock,
  isWhole,
  measured,
  px,
  thin,
  upright,
  type Halved,
} from '#src/figma/split.ts'

/** Figma can end a line after these, and between the letters that follow no spaces. */
const ending = /[\s\-–—/\u200b\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef]$/

type Line = {
  /** Where the line starts, and the letter before that. */
  node: Node
  offset: number
  before: string
  /** The page starts a line here whatever its width is, after so many empty ones. */
  forced: boolean
  empty: number
  left: number
  right: number
  middle: number
  /** `middle` is one of plain text, which can be compared with other lines. */
  plain: boolean
  /** The text that goes on here from the line before, if it started there after a picture or a label. */
  hung: number
}

const edges = ['Top', 'Right', 'Bottom', 'Left'] as const
/** Figma puts such a part of a line on its own, and each text between two of them. */
function isPart(el: Element) {
  const style = getComputedStyle(el)
  return (
    style.verticalAlign !== 'baseline' ||
    !clear(style.backgroundColor) ||
    style.backgroundImage !== 'none' ||
    edges.some((side) => px(style[`padding${side}`]) || px(style[`border${side}Width`]))
  )
}

function linesOf(block: Element) {
  const { fontSize, direction } = getComputedStyle(block)
  const back = direction === 'rtl'
  const known = new Map<Element, boolean>()
  /** Text of the size that the block has, on its base line. */
  const isPlain = (el: Element): boolean => {
    if (el === block) return true
    if (!known.has(el)) {
      const style = getComputedStyle(el)
      const same = style.fontSize === fontSize && style.verticalAlign === 'baseline' && !isWhole(el)
      known.set(el, same && isPlain(el.parentElement!))
    }
    return known.get(el)!
  }
  const parts = new Map<Element, boolean>([[block, false]])
  const inPart = (el: Element): boolean => {
    if (!parts.has(el)) parts.set(el, isPart(el) || inPart(el.parentElement!))
    return parts.get(el)!
  }
  const lines: Line[] = []
  let ended = 0
  let before = ''
  /** The number of the text after the last part, whether that started in the middle of a line. */
  let run = 1
  let hung = false
  let afterPart = false
  const see = (
    { left, right, top, bottom }: DOMRect,
    node: Node,
    offset: number,
    plain: boolean,
    part: boolean,
  ) => {
    const middle = (top + bottom) / 2
    const line = lines.at(-1)
    const goesOn = line && (back ? right <= line.left + 2 : left >= line.right - 2)
    if (line && !ended && (goesOn || middle <= line.middle + 2)) {
      line.left = Math.min(line.left, left)
      line.right = Math.max(line.right, right)
      if (plain && !line.plain) Object.assign(line, { plain, middle })
    } else {
      const start = { node, offset, before, forced: ended > 0, empty: Math.max(0, ended - 1) }
      lines.push({ ...start, left, right, middle, plain, hung: hung ? run : 0 })
      afterPart = false
    }
    ended = 0
    if (part) {
      run++
      hung = false
    } else if (afterPart) hung = true
    afterPart = part
  }
  const range = document.createRange()
  const nodes = content(block, floats)
  while (nodes.nextNode()) {
    const node = nodes.currentNode
    if (node instanceof Element) {
      const [rect] = node.getClientRects()
      if (node.localName === 'br') ended++
      else if ((!node.firstChild || isWhole(node)) && rect?.width) {
        const { marginLeft, marginRight } = getComputedStyle(node)
        const [x, right] = [rect.x - px(marginLeft), rect.right + px(marginRight)]
        see(new DOMRect(x, rect.y, right - x, rect.height), node, 0, false, true)
        before = '\u200b'
      }
    }
    if (!(node instanceof Text)) continue
    const keeps = /^(preserve|break-spaces)/.test(getComputedStyle(node.parentElement!).whiteSpaceCollapse)
    const plain = isPlain(node.parentElement!)
    const part = inPart(node.parentElement!)
    const { data } = node
    const measure = (from: number, to: number) => {
      range.setStart(node, from)
      range.setEnd(node, to)
      const [first, next] = range.getClientRects()
      if (next && to > from + 1) return false
      // The first letter after a hyphen can also have the box of that hyphen on the line above.
      const rect = next && next.top > first.top + 1 ? next : first
      if (rect?.width) see(rect, node, from, plain, part)
      return true
    }
    // A word in one box contributes just its edges. A break inside it needs the exact offset.
    for (const { index, 0: word } of data.matchAll(/\p{L}+|[\s\S]/gu)) {
      if (keeps && word === '\n') {
        ended++
        continue
      }
      const end = index + word.length
      if ((keeps || word.trim()) && !measure(index, end)) {
        for (let i = index; i < end; i++) {
          measure(i, i + 1)
          before = data[i]
        }
      }
      before = data[end - 1]
    }
  }
  return lines
}

/** How much room the first word of a line would need at the end of the one before. */
function wordWidth({ node, offset }: Line) {
  if (!(node instanceof Text)) return (node as Element).getBoundingClientRect().width
  const range = document.createRange()
  const [word] = node.data.slice(offset).match(/^\S+/) ?? ['']
  range.setStart(node, offset)
  range.setEnd(node, offset + word.length)
  return range.getClientRects()[0]?.width ?? 0
}

/** Say where a line ends, with the hyphen that the browser put there. */
function endLine(block: Element, { node, offset, before }: Line, hyphens: boolean) {
  let rest = node instanceof Text && offset ? node.splitText(offset) : (node as ChildNode)
  // An element that starts with the line has its edge there too.
  while (!rest.previousSibling && rest.parentElement !== block) rest = rest.parentElement!
  const ends = document.createElement('br')
  rest.before(ends)
  if (before === '\u00ad' || (hyphens && /\p{L}/u.test(before))) ends.before('-')
}

/**
 * Figma fills a block with its text again: each line as long as it can be, from the same edge and
 * at the same distance. Where the page does it in another way, tell where the lines end. Lines that
 * start at another edge or distance, as beside a floating part, get boxes of their own.
 */
export function settle(block: HTMLElement, halved: Halved, all = false) {
  const range = document.createRange()
  range.selectNodeContents(block)
  const tops = [...range.getClientRects()].filter(({ width }) => width).map(({ top }) => top)
  if (Math.max(...tops) - Math.min(...tops) < 4) return false
  const lines = linesOf(block)
  if (lines.length < 2) return false

  const style = getComputedStyle(block)
  const { textAlign, lineHeight, textWrapMode, hyphens, wordBreak, height, width } = style
  const outer = block.getBoundingClientRect()
  const from = outer.left + px(style.borderLeftWidth) + px(style.paddingLeft)
  const to = outer.right - px(style.borderRightWidth) - px(style.paddingRight)
  const back = style.direction === 'rtl'
  /** The edge that a line starts from. */
  const head = back ? 'right' : 'left'
  const sides: Record<string, 'left' | 'right' | 'center'> = {
    start: head,
    justify: head,
    end: back ? 'left' : 'right',
  }
  const aligned = sides[textAlign] ?? (textAlign.match(/center|left|right/)?.[0] as 'left') ?? head
  /** How far a line starts from there. */
  const indent = (line: Line, [left, right] = [from, to]) => (back ? right - line.right : line.left - left)
  const justified = textAlign === 'justify'
  const space = px(style.fontSize) / 4
  const soft = lines.map((line, i) => {
    if (!i || line.forced || textWrapMode === 'nowrap') return false
    const last = lines[i - 1]
    if (all || !ending.test(line.before)) return true
    // Figma does not see a space between two elements at the end of a line.
    if (line.node instanceof Text && line.offset && !line.node.data.slice(0, line.offset).trim()) return true
    if (justified) return back ? last.left > from + 2 : last.right < to - 2
    const start = aligned === head && i === 1 ? indent(last) : 0
    return start + (last.right - last.left) + space + wordWidth(line) <= to - from - 1
  })

  const edge = ({ left, right }: Line) => ({ left, right, center: (left + right) / 2 })[aligned]
  const wanted = { left: from, right: to, center: (from + to) / 2 }[aligned]
  const steps = lines.slice(1).map(({ middle, empty }, i) => (middle - lines[i].middle) / (empty + 1))
  const step = px(lineHeight) || steps.toSorted((a, b) => a - b)[steps.length >> 1]
  const apart = lines.map((line, i) => {
    if (!i) return true
    const last = lines[i - 1]
    // Only the first line may start further than the others.
    const moved = Math.abs(edge(line) - edge(last)) > 2
    if (moved && !(i === 1 && aligned === head && indent(last) > indent(line))) return true
    const uneven = Math.abs(line.middle - last.middle - step * (line.empty + 1)) > 1.5
    return uneven && line.plain && last.plain
  })
  const [, second] = lines
  const beside = Math.abs(edge(second) - wanted) > 2 && textWrapMode !== 'nowrap'
  const ragged = beside || apart.slice(1).some(Boolean)
  const flows = style.display.startsWith('inline')
  // Figma forgets where a text starts in its line when it is told that a line ends in it, and
  // knows no such start of a text that is not on the left.
  if (!flows)
    for (let i = 1, told = 0; i < lines.length; i++) {
      const { hung, forced } = lines[i]
      if (hung && hung !== told && (ragged || forced || soft[i] || aligned !== 'left')) apart[i] = true
      if (apart[i]) told = hung
    }
  if (!beside && !apart.slice(1).some(Boolean)) {
    const hyphenated = hyphens === 'auto' && wordBreak !== 'break-all'
    for (const [i, line] of [...lines.entries()].reverse()) if (soft[i]) endLine(block, line, hyphenated)
    return false
  }
  // The place of such a box in its own line is that of its last line.
  if (flows) return false

  const putBack = hold(block, floats)
  // Only the lines of the block are kept from ending at their spaces.
  for (const el of block.querySelectorAll('*'))
    if (el instanceof HTMLElement && (isWhole(el) || floats(el)))
      el.style.whiteSpace = getComputedStyle(el).whiteSpace
  const starts = [...apart.keys()].filter((i) => apart[i])
  const boxes = starts.map((start, n) => {
    const own = lines.slice(start, starts[n + 1])
    // Lines that only have to be told apart keep the edges of the block, and end where they did.
    const left = ragged ? Math.min(...own.map((l) => l.left)) : from
    const right = ragged ? Math.max(...own.map((l) => l.right)) : to
    const el = box(
      `position:absolute;width:${ragged ? Math.ceil(right - left) + +!justified : right - left}px`,
    )
    el.style.textIndent = `${aligned === head ? indent(own[0], [left, right]) : 0}px`
    if (!justified && ragged)
      el.style.whiteSpace = getComputedStyle(block).whiteSpace.replace(/normal/, 'nowrap')
    if (justified && n < starts.length - 1 && !lines[starts[n + 1]].forced) el.style.textAlignLast = 'justify'
    return { el, start }
  })
  for (const { el, start } of [...boxes].reverse()) {
    const next = boxes.find((one) => one.start > start)?.start ?? lines.length
    for (let i = next - 1; i > start; i--)
      if (ragged ? !justified && !lines[i].forced : soft[i]) endLine(block, lines[i], hyphens === 'auto')
    const { node, offset } = lines[start]
    el.append(...(start ? cut(block, node, offset, halved) : block.childNodes))
  }
  for (const [name, value] of Object.entries({ height, width }))
    block.style.setProperty(name, value, 'important')
  block.append(...boxes.map(({ el }) => el))
  putBack()
  for (const { el, start } of boxes) {
    const [now] = linesOf(el)
    if (!now) continue
    if (back) el.style.marginRight = `${now.right - lines[start].right}px`
    else el.style.marginLeft = `${lines[start].left - now.left}px`
    el.style.marginTop = `${lines[start].middle - now.middle}px`
  }
  putBack()
  return true
}

/** Signs such as an arrow or a tick, which are pictures only where the text asks for it. */
const signs =
  /(?<!\u200d)(?![\d#*©®™])\p{Emoji}(?<!\p{Emoji_Presentation})(?![\ufe0f\u200d]|\p{Emoji_Modifier})\ufe0e?/gu
/** The fonts that the systems have for them. */
const drawn = ['Segoe UI Symbol', 'Apple Symbols', 'Noto Sans Symbols 2']
const keycap = /[\d#*]\ufe0f?\u20e3/gu
const emoji = ['Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji']

/** Figma shows such a sign as a coloured picture, unless the font of the text has it. Name that font. */
function sign(text: Text) {
  const found = [...text.data.matchAll(signs), ...text.data.matchAll(keycap)].sort(
    (a, b) => b.index - a.index,
  )
  if (!found.length) return
  const style = getComputedStyle(text.parentElement!)
  const letters = pen(style)
  if (!letters) return
  const { font } = letters
  const width = (one: string, family?: string) => {
    letters.font = family ? `${style.fontWeight} ${style.fontSize} "${family}", monospace` : font
    return letters.measureText(one).width
  }
  for (const { 0: one, index } of found) {
    const key = one.endsWith('\u20e3')
    if (!key && style.getPropertyValue('font-variant-emoji') === 'emoji') continue
    const family = key ? undefined : drawn.find((name) => Math.abs(width(one, name) - width(one)) < 0.01)
    if (!key && !family) continue
    const own = text.splitText(index)
    own.splitText(one.length)
    const span = document.createElement('span')
    // The line is as high as the fonts of the page make it.
    span.style.cssText = 'all:unset;line-height:0'
    span.style.fontFamily = (family ? [family] : emoji).map((name) => JSON.stringify(name)).join(', ')
    thin.set(span, style.lineHeight)
    own.replaceWith(span)
    span.append(own)
  }
}

/** A tab is as wide as the page says, and Figma knows only its own width. */
function spell(text: Text) {
  const style = getComputedStyle(text.parentElement!)
  if (style.whiteSpaceCollapse === 'preserve-breaks') {
    const parts = text.data.split('\n').map((line) => line.replace(/[ \t]+/g, ' '))
    if (parts.length < 2) return
    const nodes = parts.flatMap((line, i) => [
      ...(i ? [document.createElement('br')] : []),
      line.slice(i && line.startsWith(' ') ? 1 : 0),
    ])
    text.replaceWith(...nodes)
  } else if (text.data.includes('\t') && /preserve|break-spaces/.test(style.whiteSpaceCollapse)) {
    const space = pen(style)?.measureText(' ').width
    if (!space) return
    const range = document.createRange()
    const spelled = [...text.data].map((letter, i) => {
      if (letter !== '\t') return letter
      range.setStart(text, i)
      range.setEnd(text, i + 1)
      return ' '.repeat(Math.max(1, Math.round(range.getBoundingClientRect().width / space)))
    })
    text.data = spelled.join('')
  }
}

/** A raised or lowered text is a part of its line in Figma, unless it is a box. */
function raise(el: Element) {
  if (!(el instanceof HTMLElement)) return
  const tops = [...el.getClientRects()].map(({ top }) => Math.round(top))
  if (new Set(tops).size !== 1) return
  const { display, verticalAlign } = getComputedStyle(el)
  if (display === 'inline' && verticalAlign !== 'baseline' && el.textContent!.trim())
    el.style.setProperty('display', 'inline-block', 'important')
}

/** Lines beside a block fill no block of their own. Give one to those that need it. */
function settleRuns(el: HTMLElement, halved: Halved, all: boolean) {
  const runs: Node[][] = [[]]
  for (const node of el.childNodes) {
    if (isBlock(node)) runs.push([])
    else if (runs.at(-1)!.length || inLine(node)) runs.at(-1)!.push(node)
  }
  let moved = false
  for (const [i, run] of runs.entries()) {
    if (!run.length) continue
    const own = box(i ? 'text-indent:0' : '')
    ;(run[0] as ChildNode).before(own)
    own.append(...run)
    if (settle(own, halved, all)) moved = true
    else own.replaceWith(...own.childNodes)
  }
  return moved
}

/** A note boxed by raise() can change the order of the words beside it. Keep their original places. */
function separate(block: Element, style: CSSStyleDeclaration) {
  if (!/^(block|flow-root|table-cell|list-item)$/.test(style.display) || !block.childElementCount)
    return false
  const pieces = [...block.querySelectorAll('*')]
  let note = false
  let different = false
  for (const part of pieces) {
    const inner = getComputedStyle(part)
    if (!/^(inline|contents)$/.test(inner.display) || floats(part)) return false
    if (part.matches('sup,sub')) note = true
    else if (isPart(part)) return false
    else if (inner.fontSize !== style.fontSize && !part.closest('sup,sub')) different = true
  }
  const text = block.textContent!
  const mixed = /[\u0590-\u08ff]/.test(text) && /\p{Script=Latin}/u.test(text)
  if (!different && !(note && (style.textAlign === 'justify' || mixed))) return false
  measured.add(block)
  for (const part of pieces) measured.add(part)
  return true
}

/**
 * Tells whether some text has another parent since. The exporter does not see where the lines end in
 * an element that is `turned`.
 */
export function settleLines(root: Element, halved: Halved, turned: Set<Element>) {
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const found: Text[] = []
  while (texts.nextNode()) found.push(texts.currentNode as Text)
  for (const text of found) {
    if (text.parentElement!.closest('svg')) continue
    sign(text)
    spell(text)
  }
  let moved = false
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!(el instanceof HTMLElement) || el.matches('textarea,select,button')) continue
    const nodes = [...el.childNodes]
    const style = getComputedStyle(el)
    const { display } = style
    if (/^(inline|contents|none|flex|grid|table|table-row|inline-flex|inline-grid)$/.test(display)) continue
    if (!nodes.some(inLine)) continue
    if (style.writingMode === 'horizontal-tb' && separate(el, style)) continue
    if (upright(el, root, true))
      moved = (nodes.some(isBlock) ? settleRuns : settle)(el, halved, turned.has(el)) || moved
    // A line can end before a box, but not between a word and its note. So the lines are settled first.
    for (const part of el.querySelectorAll('*')) raise(part)
  }
  return moved
}
