import type { Box } from '#src/model/geometry.ts'
import type { Subject } from '#src/model/note.ts'
export type Tool = 'comment' | 'box' | 'loop' | 'space'
export type Operation = 'set' | 'add' | 'subtract'
export type SelectionIntent = 'replace' | 'repeat'
export type Outline = { adjusted?: boolean; op?: Operation; tool: Tool; points: [number, number][] }
type SavedChoice = Pick<Choice, 'active' | 'region' | 'point' | 'pinned' | 'inside'> & { ref: number }
export type Snapshot = {
  adjustment?: {
    choices: SavedChoice[]
    base: SavedChoice[]
    manual: SavedChoice[]
    removed: Subject[]
  }
  outlines: Outline[]
  subjects: Subject[]
  excluded?: Subject[]
  bounds: Box | null
}
export type Choice = {
  /** The outline that picked the element, counted from one. */
  region?: number
  point?: [number, number]
  pinned?: boolean
  // What the click showed inside a component. A choice that was not made by a click has none.
  inside?: string[]
  frozen?: Pick<Subject, 'selector' | 'label' | 'path' | 'tag'>
  el: Element
  box: Box
  active: boolean
}
export type PickerState = {
  navigationTarget?: Element
  base: Choice[]
  manual: Choice[]
  choices: Choice[]
  bounds: Box | null
  outlines: Outline[]
  adjusting: boolean
  tool: Tool
  operation: Operation
  undo: boolean
  redo: boolean
}
