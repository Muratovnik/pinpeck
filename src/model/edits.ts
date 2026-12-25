/** An element beside the new place of a moved one, as the page names it. */
export type Neighbour = { tag: string; label: string; selector: string; html: string }
export type Move = {
  /** Places in the container before and after, counted from 0. */
  from: number
  to: number
  total: number
  side: 'before' | 'after'
  neighbour: Neighbour
}
/** One text of an element. `part` counts its own texts: one with a link in the middle has two. */
export type TextEdit = {
  part: number
  /** What the page said, without personal data. A mask hides all of it. */
  from?: string
  to: string
  /** What is shown when `to` leaves out personal data that the page had. It never enters a note. */
  typed?: string
}
/** What the user changed on the page to show the result they want. The code is for an agent to change. */
export type Edit = {
  ref: number
  texts?: TextEdit[]
  styles?: Record<string, string>
  move?: Move
}
/** A part of an edit that can be taken back alone. A number is the `part` of a text. */
export type EditPart = 'styles' | 'move' | number

export const MAX_TEXT = 4000

export const cssText = (styles: Record<string, string>) =>
  Object.entries(styles)
    .map(([key, value]) => `${key}: ${value};`)
    .join(' ')

/**
 * The edits as lines for the details of a note. They hold only what the user did, never a text of the
 * page. They are the same in every language, so that the editor finds its own again in a saved note,
 * and the agent gets them as they are.
 */
export const editLines = (edits: Edit[]) =>
  edits.flatMap(({ ref, texts = [], styles, move }) => [
    ...texts.map(({ to }) => `@${ref} · text: ${JSON.stringify(to)}`),
    ...(styles ? [`@${ref} · style: ${cssText(styles)}`] : []),
    ...(move ? [`@${ref} · move: place ${move.from + 1} → ${move.to + 1} of ${move.total}`] : []),
  ])

/** Nobody knows where the neighbour was on the picture, so any mask can be on it. */
const unnamed = ({ tag, selector }: Neighbour) => ({ tag, selector, label: tag, html: `<${tag}>` })

/** The edits as a note keeps them. Under a mask the page's own words are left out. */
export const notedEdits = (edits: Edit[], masked: boolean, covered: (ref: number) => boolean): Edit[] =>
  edits.map(({ ref, texts, styles, move }) => ({
    ref,
    ...(texts && {
      texts: texts.map(({ part, from, to }) => ({
        part,
        ...(from !== undefined && !covered(ref) && { from }),
        to,
      })),
    }),
    ...(styles && { styles }),
    ...(move && { move: masked ? { ...move, neighbour: unnamed(move.neighbour) } : move }),
  }))
