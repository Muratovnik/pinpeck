type Styles = Record<string, string>
type Cell = { el: Element; style: CSSStyleDeclaration; box: DOMRect }

const px = (value: string) => parseFloat(value) || 0
const sides = ['Left', 'Top', 'Right', 'Bottom'] as const
type Side = (typeof sides)[number]
const edge = { Left: 'left', Top: 'top', Right: 'right', Bottom: 'bottom' } as const

const isTable = (el: Element) => /^(inline-)?table$/.test(getComputedStyle(el).display)
const lined = (style: CSSStyleDeclaration, side: Side) =>
  !/none|hidden/.test(style[`border${side}Style`]) && px(style[`border${side}Width`]) > 0

function tableOf(cell: Element) {
  let node = cell.parentElement
  while (node && !isTable(node)) node = node.parentElement
  return node
}

/** The cells whose `side` is at the same place, found without comparing each one with all the others. */
function lookup(cells: Cell[], side: Side) {
  const places = new Map<number, Cell[]>()
  for (const cell of cells) {
    const at = Math.round(cell.box[edge[side]])
    places.set(at, [...(places.get(at) ?? []), cell])
  }
  return (at: number) => {
    const near = [-1, 0, 1].flatMap((away) => places.get(Math.round(at) + away) ?? [])
    return near.filter(({ box }) => Math.abs(box[edge[side]] - at) < 1)
  }
}

/**
 * The cells of a table with collapsed borders share the line between them, and each of them tells of
 * it. The layers would draw it twice. Leave it to the cell on the left or above.
 */
export function collapsed(root: Element) {
  const found = new Map<Element, Styles>()
  for (const table of [root, ...root.querySelectorAll('*')]) {
    if (!isTable(table)) continue
    const own = getComputedStyle(table)
    if (own.borderCollapse !== 'collapse') continue
    const cells = [...table.querySelectorAll('*')]
      .filter((el) => getComputedStyle(el).display === 'table-cell' && tableOf(el) === table)
      .map((el) => ({ el, style: getComputedStyle(el), box: el.getBoundingClientRect() }))
    const [ending, above] = [lookup(cells, 'Right'), lookup(cells, 'Bottom')]
    for (const { el, style, box } of cells) {
      const beside = ending(box.left).filter((o) => o.box.top < box.bottom - 1 && o.box.bottom > box.top + 1)
      const over = above(box.top).filter((o) => o.box.left < box.right - 1 && o.box.right > box.left + 1)
      const styles: Styles = {}
      const leave = (side: 'Left' | 'Top', others: Cell[], facing: Side) => {
        if (!lined(style, side) || !others.some((other) => lined(other.style, facing))) return
        styles[`border${side}Width`] = '0px'
        // Half of the line is in each of the cells.
        const room = px(style[`padding${side}`]) + px(style[`border${side}Width`]) / 2
        styles[`padding${side}`] = `${room}px`
      }
      leave('Left', beside, 'Right')
      leave('Top', over, 'Bottom')
      found.set(el, styles)
    }
    // The table tells of the lines at its edges once more.
    const box = table.getBoundingClientRect()
    const styles: Styles = {}
    for (const side of sides) {
      const reach = px(own[`border${side}Width`]) + 1
      const at = box[edge[side]]
      if (cells.some((cell) => Math.abs(cell.box[edge[side]] - at) <= reach && lined(cell.style, side)))
        styles[`border${side}Width`] = '0px'
    }
    found.set(table, styles)
  }
  return found
}
