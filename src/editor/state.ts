import type { AudioClip } from '#src/model/audio.ts'
import type { Edit, EditPart } from '#src/model/edits.ts'
import type { SpeechAction } from '#src/model/speech.ts'
import type { VoiceState } from '#src/voice/recording.ts'
import type { Tool, Operation } from '#src/pick/types.ts'
import type { Box } from '#src/model/geometry.ts'
import type { Clip } from '#src/ui/clipboard.ts'
import type {
  Moment,
  Note,
  Shots,
  View,
  Subject,
  Picture,
  NoteFile,
  Listing,
  ListSource,
  Purpose,
} from '#src/model/note.ts'
export type Placement = 'float' | 'left' | 'right' | 'panel'
export type Preferences = import('#src/ui/shortcuts.ts').BrowserShortcuts & {
  language: import('#src/locale/index.ts').Language
  placement: Placement
  floatPosition?: Pick<Box, 'x' | 'y'>
  /** The user writes in the panel, so no window opens beside a selection. */
  commentInPanel?: boolean
  fitOnResize: boolean
  shots: Shots
  accent: string
  paired: boolean
  native?: boolean
}
export type Row = Subject & { checked: boolean; branch?: boolean }
export type Comparison = { name: string; values: string[] }
export type Analysis = { rows: Comparison[]; summary: string; spacing: string; place?: Note['place'] }
export type Settings = Pick<
  Preferences,
  'placement' | 'floatPosition' | 'commentInPanel' | 'fitOnResize' | 'shots' | 'accent' | 'language'
>
export type EditorState = VoiceState & {
  /** Pictures the user attached. */
  files: NoteFile[]
  readingFiles?: { id: string; panel: boolean }
  preferences: Preferences
  placement: Placement
  mode: 'edit' | 'list' | 'settings'
  tool: Tool
  operation: Operation
  undo: boolean
  redo: boolean
  adjusting: boolean
  adjustable: boolean
  frozen: boolean
  interacting: boolean
  draftStatus?: 'loading' | 'unavailable'
  stale: boolean
  /** The selection is scrolled or covered, not lost. */
  away?: boolean
  /** A newer version waits for the editors to close. */
  updated?: boolean
  busy: boolean
  status: string
  editing: boolean
  savedPictures?: boolean
  bounds: Box | null
  rows: Row[]
  comment: string
  focusRequest?: number
  nearby?: Box
  selectionId?: number
  shot: Shots
  paused?: boolean
  /** The page under a mask has changed, so only a new screenshot can be masked for Figma. */
  retake?: boolean
  canExpand?: boolean
  whole: boolean
  thumbnails: Picture[]
  /** Checked elements whose label is sent as text although a mask covers them. */
  masked: number[]
  preview: string
  analysis: Analysis
  page: string
  /** What an agent answered under the note that is being edited. */
  reply?: string
  notes: Listing[]
  /** Why the list shows the copies kept in the browser instead of the server's notes. */
  localList?: ListSource
  openCount: number
  conflict: boolean
  markupOpen: boolean
  pendingViews: View[]
  canSave: boolean
  styles: Record<string, string>
  /** What the user changed on the page. */
  edits?: Edit[]
  /** The handles over the element are shown. */
  modifying?: boolean
  modifiable?: boolean
  /** The next step back or forth is one of the edits, not of the selection. */
  undoesEdit?: boolean
  redoesEdit?: boolean
  activeRef?: number
  /** The moments of the note when it has or awaits several, and the index of the open one. */
  moments: { comment: string; thumb?: string }[]
  at: number
  /** The page is on its way to the next moment. */
  awaiting?: boolean
  canAddMoment?: boolean
  canAnimate?: boolean
  animationHint?: string
  capturingAnimation?: string
  canLeaveMoment?: boolean
  /** The first moment cannot go when the next one belongs to another address. */
  keepsMoment?: boolean
  /** What led to the open moment. */
  lead?: Pick<Moment, 'steps' | 'changes' | 'unlisted'>
  clipboard?: Clip & { request: string }
}
/** Something of the user's own that would be lost with the draft. */
export const hasContent = ({
  comment,
  recordings,
  files,
}: Pick<EditorState, 'comment' | 'recordings' | 'files'>) =>
  !!comment || recordings.length > 0 || files.length > 0
export function showsAttachments(s: EditorState, panel: boolean) {
  return (
    !s.draftStatus && !s.markupOpen && s.mode === 'edit' && panel === (s.placement === 'panel' && !s.nearby)
  )
}
export type EditorAction =
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'readFiles'; id: string; panel: boolean }
  | { type: 'attachFiles'; id: string; value?: { files: NoteFile[]; recordings?: AudioClip[] } }
  | { type: 'removeFile'; index: number }
  | { type: 'openMoment'; index: number }
  | { type: 'removeAudio' | 'writeWords'; index: number }
  | { type: 'words'; key: string; value: string }
  | { type: 'speech'; value: SpeechAction }
  | { type: 'tool'; value: Tool }
  | { type: 'operation'; value: Operation }
  | { type: 'layout'; value: Placement }
  | { type: 'mode'; value: EditorState['mode'] }
  | { type: 'prefs'; value: Partial<Settings> }
  | { type: 'comment' | 'pair' | 'insert'; value: string }
  | { type: 'shot'; value: Shots }
  | { type: 'dockComment'; once?: true }
  | { type: 'openPicture'; value: View }
  | { type: 'whole' | 'footprint'; value: boolean; view?: View }
  | { type: 'check' | 'highlight' | 'reference' | 'focus'; ref: number }
  | { type: 'purpose'; ref: number; value: Purpose }
  | { type: 'removeEdit'; ref: number; part: EditPart }
  | { type: 'inspectStyle'; ref: number; property: string; value: string }
  | { type: 'editNote' | 'removeNote' | 'resolveNote' | 'locateNote'; id: string }
  | { type: 'copyNote'; id: string; request?: string }
  | { type: 'copy' | 'copyFigma'; request?: string }
  | { type: 'copied'; ok: boolean }
  | {
      type:
        | 'undo'
        | 'redo'
        | 'clearSelection'
        | 'adjust'
        | 'modify'
        | 'close'
        | 'discard'
        | 'recordVoice'
        | 'pauseVoice'
        | 'stopVoice'
        | 'cancelVoice'
        | 'save'
        | 'saveCopy'
        | 'addMoment'
        | 'captureAnimation'
        | 'cancelAnimation'
        | 'captureMoment'
        | 'cancelMoment'
        | 'removeMoment'
        | 'interact'
        | 'updated'
        | 'parent'
        | 'child'
        | 'freeze'
        | 'refresh'
        | 'resetStyles'
        | 'hotkeys'
        | 'retry'
        | 'closePicture'
    }
export type Emit = (action: EditorAction) => void
/** What an editor hands over when its document goes: it opens again in the next one of the tab. */
export type Left = Pick<EditorState, 'placement' | 'tool' | 'interacting' | 'mode'> & {
  collapsed?: boolean
  /** Where the draft is when two tabs have the same page. */
  draft?: string
}
