import { clip, type Box } from '#src/model/geometry.ts'
import { client } from '#src/bridge/client.ts'
import { changes } from '#src/editor/changes.ts'

/** An element, and its box on the screenshot that the masks were drawn on. */
type Target = { el: Element; place: DOMRect }
type Move = [x: number, y: number]

const shift = (box: Box, [x, y]: Move): Box => ({ ...box, x: box.x + x, y: box.y + y })
/** How far each element has moved since the screenshot. */
const moved = (targets: Target[]) =>
  targets.map(({ el, place }): Move => {
    const { x, y } = el.getBoundingClientRect()
    return [x - place.x, y - place.y]
  })
const key = (move: Move) => move.map((side) => Math.round(side * 8)).join()
/** Stays the same while the elements move together. */
const spread = (moves: Move[]) => moves.map(([x, y]) => key([x - moves[0][0], y - moves[0][1]])).join(' ')

/**
 * The part of a mask to compare. After a shift by less than a pixel of the screen, the outer row of
 * pixels can be out of the window. Nothing is read from a row, and what was in it is still under the
 * mask. A longer shift hides more, so the whole mask has to stay in view.
 */
function visible(mask: Box, [x, y]: Move) {
  // A half more, since the comparison takes every pixel that the area touches.
  const [pixel, row] = [1 / devicePixelRatio, 1.5 / devicePixelRatio]
  const side = (by: number) => (by && Math.abs(by) < pixel ? (by < 0 ? [row, 0] : [0, row]) : [0, 0])
  const [[left, right], [top, bottom]] = [side(x), side(y)]
  return clip(mask, { x: left, y: top, w: innerWidth - left - right, h: innerHeight - top - bottom })
}

/**
 * Copy elements as layers without what the masks cover. The page goes on living under a mask:
 * only the same picture there proves that the mask still covers what it did, and only a page
 * that stood still since the layers were read proves that they belong to this picture.
 * Without that proof there is no copy.
 */
export async function layers(
  targets: Target[],
  masks: Box[],
  unchanged: (areas: Box[], moves: Move[]) => Promise<boolean>,
) {
  // A mask belongs to the elements whose boxes it touches. It covers the others by chance or not at all.
  const owners = masks.map((mask) => {
    const touched = targets.map(({ place: { x, y, width: w, height: h } }) => !!clip(mask, { x, y, w, h }))
    return touched.includes(true) ? touched : touched.map(() => true)
  })
  // Masks are drawn over the screenshot, so they move with what they cover. A part of one element
  // can also stay under the mask of another, when the two have moved apart.
  const parts = (moves: Move[]) =>
    targets.map(({ el, place: { x, y } }, i) => ({
      el,
      masks: masks.flatMap((mask, m) =>
        moves
          .filter((_, j) => j === i || owners[m][j])
          .map((move) => shift(mask, [move[0] - moves[i][0] - x, move[1] - moves[i][1] - y])),
      ),
    }))
  if (!masks.length) return client.figma(parts(moved(targets)))
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 150))
    const page = changes(targets.map(({ el }) => el))
    try {
      const from = moved(targets)
      const copy = await client.figma(parts(from))
      const moves = moved(targets)
      if (page.changed || spread(from) !== spread(moves)) continue
      // Elements that moved together are compared on one screenshot.
      const areas = new Map<string, { move: Move; seen: Set<Box> }>()
      for (const [i, move] of moves.entries()) {
        const group = areas.get(key(move)) ?? { move, seen: new Set() }
        areas.set(key(move), group)
        for (const [m, mask] of masks.entries()) if (owners[m][i]) group.seen.add(mask)
      }
      let same = true
      for (const { move, seen } of areas.values())
        if (same && seen.size)
          same = await unchanged(
            [...seen].flatMap((mask) => visible(mask, move) ?? []),
            [move],
          )
      if (page.changed) continue
      return same ? copy : undefined
    } finally {
      page.stop()
    }
  }
}
