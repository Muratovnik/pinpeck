import { clip, type Box } from '#src/model/geometry.ts'
import type { Change, Moment, Note, Step } from '#src/model/note.ts'
import { hidden, safeText } from '#src/model/text.ts'

/** Moments of one note together with the first. */
export const MAX_MOMENTS = 8

/** The first moment of a note, which is the note without what belongs to all of them. */
export const firstOf = ({
  title,
  comment,
  bounds,
  subjects,
  place,
  edits,
  viewport,
  details,
  pictures,
  markup,
}: Note): Moment => ({ title, comment, bounds, subjects, place, edits, viewport, details, pictures, markup })

export const momentsOf = (note: Note): Moment[] => [firstOf(note), ...(note.moments ?? [])]

/**
 * A moment as an agent gets it, from the service or by a copy. The note keeps the page's words as they
 * are, because the label finds the element again. The words of the user stay as they are here too.
 */
export function forAgent(moment: Moment): Moment {
  const { title, subjects, steps, changes, edits } = moment
  const named = <T extends { label?: string }>(item: T): T =>
    item.label ? { ...item, label: safeText(item.label) } : item
  return {
    ...moment,
    title: safeText(title),
    // A mask hides the name of an element as well.
    subjects: subjects.map((item) => (item.covered ? { ...item, label: item.tag } : named(item))),
    ...(steps && { steps: steps.map(named) }),
    ...(changes && { changes: changes.map(named) }),
    ...(edits && {
      edits: edits.map((edit) =>
        edit.move ? { ...edit, move: { ...edit.move, neighbour: named(edit.move.neighbour) } } : edit,
      ),
    }),
  }
}

/** The next number for an element: one number means one element in all moments. */
export const nextRef = (moments: Moment[]) =>
  1 + Math.max(0, ...moments.flatMap(({ subjects }) => subjects.map(({ ref }) => ref)))

/**
 * Whether the pictures of a moment from storage can have masks, which are a part of them by then. The
 * marks of the elements are not kept beside a mask.
 */
export const maybeMasked = ({ pictures, subjects }: Moment) =>
  pictures.length > 0 && !(subjects.length && subjects.every(({ mark }) => mark))

/** What a mask covers on a picture leaves the steps and the changes as well. */
export function unnamed<T extends Pick<Moment, 'steps' | 'changes'>>(moment: T, masks: Box[]): T {
  if (!masks.length) return moment
  const covered = (box: Box) => masks.some((mask) => clip(box, mask))
  const step = (item: Step): Step => (item.box && covered(item.box) ? { ...item, label: item.tag } : item)
  const change = (item: Change): Change => {
    const { box, moved: [x, y] = [0, 0], tag, text } = item
    if (!covered(box) && !covered({ ...box, x: box.x - x, y: box.y - y })) return item
    return { ...item, label: tag, ...(text && { text: { from: hidden, to: hidden } }) }
  }
  return {
    ...moment,
    ...(moment.steps && { steps: moment.steps.map(step) }),
    ...(moment.changes && { changes: moment.changes.map(change) }),
  }
}
