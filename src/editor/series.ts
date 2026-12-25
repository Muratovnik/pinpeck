import { MAX_STEPS } from '#src/editor/steps.ts'
import type { Box } from '#src/model/geometry.ts'
import type { Moment, Note, Step } from '#src/model/note.ts'
import type { Survey } from '#src/inspect/survey.ts'

/**
 * A moment of the note and the page around it, which only this tab knows: before the steps that led
 * to the moment, and after them.
 */
export type Frame = {
  moment: Moment
  before?: Survey
  after?: Survey
  thumb?: string
  /** Unknown for a moment from storage. */
  masks?: Box[]
  /** What was done on the page after it, when the next moment was given up. */
  onward?: Step[]
}
export type Compare = (before: Survey, after: Survey) => Pick<Moment, 'changes' | 'unlisted'>

/** Without one moment the next has the steps of both, and differs from the one before them. */
export function without(frames: Frame[], at: number, compare: Compare): Frame[] {
  const next = frames[at + 1]
  if (!next) return frames.slice(0, at)
  const { steps, changes: _, unlisted: __, ...moment } = next.moment
  const { before } = frames[at]
  const { after } = next
  const joined: Frame = at
    ? {
        ...next,
        before,
        moment: {
          ...moment,
          steps: [...(frames[at].moment.steps ?? []), ...(steps ?? [])].slice(-MAX_STEPS),
          ...(before && after && compare(before, after)),
        },
      }
    : { ...next, before: undefined, moment }
  return [...frames.slice(0, at), joined, ...frames.slice(at + 2)]
}

/** The note as one, with the first moment in its own fields. */
export function joined([first, ...moments]: Moment[]): Omit<
  Moment,
  'page' | 'steps' | 'changes' | 'unlisted'
> &
  Pick<Note, 'moments'> {
  const { page: _, steps: __, changes: ___, unlisted: ____, ...own } = first
  return { ...own, ...(moments.length && { moments }) }
}
