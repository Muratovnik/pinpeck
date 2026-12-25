import { recordingsOf, type Recordings } from '#src/model/audio.ts'
import type { Edit } from '#src/model/edits.ts'
import type { Box } from '#src/model/geometry.ts'
import { spokenIn, type Words } from '#src/model/words.ts'
export type View = 'close' | 'screen'
export type Shots = 'off' | 'pair' | View
export type Purpose = 'change' | 'sample' | 'keep'
export type Picture = { view: View; url: string; width: number; height: number }
export type SavedPin = Recordings & {
  number: number
  x: number
  y: number
  scope: View | 'both'
  text: string
}
export type SavedFrame = { view: View; area: Box; background?: string }
export type Markup = { frames: SavedFrame[]; pins: SavedPin[]; baseDetails: string; independentViews?: true }
// The opening tag with a short text, that of the closest named ancestor when the element has no name
// of its own, and the closest ancestor's test ID, for finding the element in source code.
export type Source = {
  html: string
  parent?: string
  testId?: string
  /** What was under the click inside a web component or a frame, the outer first. */
  inside?: string[]
  /** Files of the components that drew the element, the closest first. Only a development build has them. */
  files?: string[]
}
/**
 * What tells one repeated item (a list row, a card) from the others around it. Page text is
 * kept only as hashes, and agents don't get them.
 */
export type Mark = {
  key?: number
  /** A part of the checksum of a key that can be personal, or new on every load. */
  hint?: number
  text: number
  /** The names no neighbour has, such as that of a product, and the same without digits. */
  names: number[]
  forms: number[]
  /** The prices, dates and addresses no neighbour has. */
  values: number[]
  /** The other texts of the item, such as those of its buttons. */
  shared: number[]
  /** The names of the items around. */
  others: number[]
  /** How many items of the list have the same texts, or 0 when their order cannot be checked. */
  twins?: number
  /** The markup of an item with twins. */
  look?: number
  /**
   * How many elements of its kind the item has, and what no other of them has. Only the first item
   * knows it, that of the element.
   */
  cell?: { peers: number; text?: number; look?: number }
  /** Steps up to this item from the element, or from the item inside. */
  up: number
  /** The item around this one, when this one does not tell itself apart. */
  outer?: Mark
}
export type Subject = {
  ref: number
  label: string
  tag: string
  selector: string
  box: Box
  pin?: [number, number]
  purpose: Purpose
  parent?: number
  path?: string
  source?: Source
  css?: Record<string, string>
  /** A mask covers it. The label only finds the element again, and an agent gets the tag instead. */
  covered?: true
  /** Finds the element again among similar ones. */
  mark?: Mark
}
/** What the user did on the page between two moments of a note. What they typed is left out. */
export type Step = {
  kind: 'click' | 'input' | 'key' | 'address'
  tag?: string
  label?: string
  selector?: string
  /** Where the element was in the window. */
  box?: Box
  /** The key, or the address the page went to. */
  value?: string
  /** How many times in a row, when it is more than one. */
  times?: number
}
/** An element that is not the same after the steps as before them. */
export type Change = {
  what: 'appeared' | 'gone' | 'changed'
  ref?: number
  tag: string
  label: string
  selector: string
  /** Where it is after the steps, or where the one that is gone was. */
  box: Box
  moved?: [number, number]
  resized?: [number, number]
  text?: { from: string; to: string }
  /** The classes and the ARIA states that differ. */
  attributes?: string
  /** How many more elements beside it changed in the same way. */
  more?: number
}
/** The page after something was done on it. The first moment is the note itself. */
export type Moment = Pick<
  Note,
  | 'title'
  | 'comment'
  | 'bounds'
  | 'subjects'
  | 'place'
  | 'edits'
  | 'viewport'
  | 'details'
  | 'pictures'
  | 'markup'
> & {
  /** Only when it is not the address of the note. */
  page?: string
  steps?: Step[]
  /** What the steps changed. Absent when it is not known. */
  changes?: Change[]
  /** How many more changes there were. */
  unlisted?: number
}
/** A picture the user attached, such as a mockup of the result, not a capture of the page. */
export type NotePicture = {
  name: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  data: string
  width: number
  height: number
}
/** Layers the user copied in Figma, written out as text. `count` of `total` layers fit. */
export type NoteLayers = { name: string; layers: string; count: number; total: number }
export type NoteFile = NotePicture | NoteLayers
export type Note = Recordings & {
  markup?: Markup
  files?: NoteFile[]
  id: string
  page: string
  title: string
  created: string
  updated: string
  comment: string
  bounds: Box
  subjects: Subject[]
  /** The smallest element around an area that has no elements of its own. */
  place?: { selector: string; source: Source }
  /** For the editor, which shows them again. `details` tells an agent about them. */
  edits?: Edit[]
  viewport: Box
  details: string
  pictures: Picture[]
  resolved: boolean
  /** The moments after the first one, in order. */
  moments?: Moment[]
  /** The recordings in writing. */
  words?: Words
  /** What an agent answered. The service keeps it apart from the note and ignores it in a saved one. */
  reply?: { text: string; at: string }
}
/**
 * A smaller file with the same pixels for one picture of a note or for the background under its pins.
 * `moment` is the index in the later moments, and the first one has none.
 */
export type Smaller = { view: View; part: 'picture' | 'background'; url: string; moment?: number }
type Pictured = Pick<Note, 'pictures' | 'markup'>
export function withSmaller<T extends Pictured & { moments?: Pictured[] }>(note: T, all: Smaller[]): T {
  const { moments } = note
  return {
    ...smallerPictures(
      note,
      all.filter(({ moment }) => moment === undefined),
    ),
    ...(moments && {
      moments: moments.map((item, i) =>
        smallerPictures(
          item,
          all.filter(({ moment }) => moment === i),
        ),
      ),
    }),
  }
}
function smallerPictures<T extends Pictured>(note: T, images: Smaller[]): T {
  if (!images.length) return note
  const url = (view: View, part: Smaller['part']) =>
    images.find((image) => image.view === view && image.part === part)?.url
  const { pictures, markup } = note
  return {
    ...note,
    pictures: pictures.map((picture) => ({ ...picture, url: url(picture.view, 'picture') ?? picture.url })),
    ...(markup && {
      markup: {
        ...markup,
        frames: markup.frames.map((frame) => {
          const background = url(frame.view, 'background')
          return background ? { ...frame, background } : frame
        }),
      },
    }),
  }
}
export type Entry = Omit<
  Note,
  'pictures' | keyof Recordings | 'markup' | 'files' | 'place' | 'edits' | 'moments' | 'words'
> & {
  views: View[]
  pending?: boolean
  hasAudio?: boolean
  /** Absent for one recording. */
  audioCount?: number
  fileCount?: number
  /** With the first one, so absent or two and more. */
  momentCount?: number
  /** What was said in the recordings of the note itself, not of its pins. */
  spoken?: string
}
export function entry({
  pictures,
  audio,
  moreAudio,
  markup,
  files,
  moments,
  words,
  place: _,
  edits: __,
  ...note
}: Note): Entry {
  const recordings = recordingsOf({ audio, moreAudio })
  const { length } = recordings
  const spoken = spokenIn(recordings, words)
  return {
    ...note,
    views: pictures.map((p) => p.view),
    ...(length && { hasAudio: true }),
    ...(length > 1 && { audioCount: length }),
    ...(files?.length && { fileCount: files.length }),
    ...(moments?.length && { momentCount: moments.length + 1 }),
    ...(spoken && { spoken }),
  }
}
/** What shows on the page that an element has a note. */
export type PageNote = Pick<Note, 'id' | 'comment' | 'updated'> & {
  subjects: Pick<Subject, 'selector' | 'label' | 'tag' | 'mark'>[]
}
export type ListSource = 'notPaired' | 'wrongKey' | 'unreachable'
export type Listing = Pick<
  Entry,
  | 'id'
  | 'page'
  | 'title'
  | 'comment'
  | 'updated'
  | 'resolved'
  | 'views'
  | 'pending'
  | 'hasAudio'
  | 'audioCount'
  | 'fileCount'
  | 'momentCount'
  | 'spoken'
  | 'reply'
> & {
  label: string
  failed?: boolean
}
export type StudioTarget = Pick<Subject, 'ref' | 'box' | 'pin'>
export function missingRefs(comment: string, subjects: Subject[]): string[] {
  const refs = new Set(subjects.map((s) => '@' + s.ref))
  return [
    ...new Set(Array.from(comment.matchAll(/(?<![\p{L}\p{N}_@])@\d+(?![\p{L}\p{N}_])/gu), (m) => m[0])),
  ].filter((s) => !refs.has(s))
}
