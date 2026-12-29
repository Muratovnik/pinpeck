import { sampleAnimations } from '#src/editor/animation.ts'
import { observePage } from '#src/editor/observe.ts'
import { language, setLanguage, t } from '#src/locale/index.ts'
import { client } from '#src/bridge/client.ts'
import { recording, roomForRecordings } from '#src/voice/recording.ts'
import { spokenWords, type SpokenWords } from '#src/voice/words.ts'
import {
  hasContent,
  showsAttachments,
  type EditorAction,
  type EditorState,
  type Left,
  type Placement,
  type Preferences,
} from '#src/editor/state.ts'
import { draftNotices, drafts, draftStatus, type Draft } from '#src/editor/drafts.ts'
import type { BrowserShortcuts } from '#src/ui/shortcuts.ts'
import type { createEditor } from '#src/ui/index.ts'
import type { layer } from '#src/editor/layer.ts'
import { createPicker } from '#src/pick/index.ts'
import { uuid } from '#src/model/id.ts'
import { analyze, describe, identity, markdown, selectors } from '#src/inspect/index.ts'
import { compare } from '#src/inspect/compare.ts'
import { cover, survey, type Survey } from '#src/inspect/survey.ts'
import { bare, safeUrl } from '#src/inspect/source.ts'
import { createEdits } from '#src/edits/index.ts'
import { editLines, notedEdits } from '#src/model/edits.ts'
import { pageEditor } from '#src/editor/shaping.ts'
import { catalog } from '#src/pick/catalog.ts'
import { CaptureError, captures, miniature, pinched, shoot, viewport } from '#src/editor/capture.ts'
import { joined, without, type Frame } from '#src/editor/series.ts'
import { add, recordSteps } from '#src/editor/steps.ts'
import { layers } from '#src/editor/figma.ts'
import { noteMarks } from '#src/editor/marks.ts'
import { captureFrame } from '#src/editor/frame.ts'
import { scrollUnder } from '#src/editor/wheel.ts'
import { locate, reader } from '#src/pick/recognize.ts'
import { allowed, CROP_MARGIN, cropArea } from '#src/model/shots.ts'
import {
  missingRefs,
  type Listing,
  type ListSource,
  type Moment,
  type Note,
  type Source,
  type Step,
  type Subject,
} from '#src/model/note.ts'
import { firstOf, MAX_MOMENTS, maybeMasked, momentsOf, nextRef, unnamed } from '#src/model/moments.ts'
import { workerIsOlder } from '#src/model/version.ts'
import { asRecordings, recordingsOf, type AudioClip } from '#src/model/audio.ts'
import { clipKey, clipsOf, wordsOf } from '#src/model/words.ts'
import { MAX_FILES } from '#src/model/files.ts'
import { clip, pinPosition, union } from '#src/model/geometry.ts'
import { draftKeys } from '#src/model/place.ts'
import { conceal, safeText } from '#src/model/text.ts'
import type { SelectionIntent, Snapshot } from '#src/pick/types.ts'

const journal = drafts(client)
const finishing = new Map<string, Promise<void>>()
let visits = 0
type Lead = Pick<Moment, 'steps' | 'changes' | 'unlisted'>
/** A note with several moments goes on where the page has changed its address. */
type Series = Pick<EditorState, 'at' | 'comment' | 'files' | 'recordings' | 'conflict'> & {
  home: string
  frames: Frame[]
  loaded: Frame[]
  editing?: Note
  lead: Lead
  before?: Survey
  words: SpokenWords
  /** The end of a recording that the change of the address has stopped. */
  spoken?: Promise<AudioClip | undefined>
}
export type Continuation = Left & Pick<EditorState, 'comment' | 'notes'> & { series?: Series }

const locateFeedback = [
  'app.locateMissing',
  'app.locateChanged',
  'app.locateHidden',
  'app.locateSimilar',
  'app.locateArea',
] as const
const feedback = [
  'app.saved',
  'app.copied',
  'app.figmaCopied',
  'app.figmaMasked',
  'app.figmaMoved',
  'app.figmaFrozen',
  'app.empty',
  'app.queued',
  'app.offline',
  'app.commentDocked',
  'app.editRefused',
  'app.noText',
  ...locateFeedback,
] as const

export function workspace(
  preferences: Preferences,
  surface: ReturnType<typeof layer>,
  ui: ReturnType<typeof createEditor>,
  end: () => void,
  navigate: (next: Continuation) => void,
  previous?: Continuation,
) {
  setLanguage(preferences.language)
  const page = location.href
  const visit = ++visits
  const { host, root, still, canvas, editor, mount } = surface
  const scope = new AbortController()
  const refs = catalog()
  const edits = createEdits({
    neighbour(el) {
      const { tag, label, selector, source } = identity(el)
      return { tag, label: safeText(label), selector, html: source.html }
    },
    clean: safeText,
    conceal,
  })
  let picker: ReturnType<typeof createPicker>, photos: ReturnType<typeof captures>
  let editing: Note | undefined, bitmap: ImageBitmap | undefined
  // What the open moment was when it was opened. A new one has nothing.
  let opened: Moment | undefined
  // The page of the note, which can be another one while its next moment is awaited.
  let home = page
  // The finished moments, with an earlier version of the open one. A note with one moment has none.
  let frames: Frame[] = []
  let loaded = frames
  let lead: Lead = {}
  // The page before the steps that led to the open moment, and after them.
  let before: Survey | undefined, after: Survey | undefined
  let stopSteps: (() => void) | undefined
  let finished = false
  let saving = false
  let animation: AbortController | undefined
  // The page when it was frozen. What is under the picture goes on.
  let frozen: Survey | undefined
  let deferredResize = false
  let notes = previous?.notes ?? []
  const openCount = () => notes.filter((n) => !n.resolved).length
  let selected: Subject[] = []
  const image = captureFrame()
  // Where the selected elements were on the screenshot.
  const places = new Map<Element, DOMRect>()

  let lastSaved = '',
    storing = 0
  let deferred: Snapshot | undefined
  // The page came with the editor open, so it can still be on its way.
  const arriving = document.readyState !== 'complete'
  // Freezing was asked for before the editor was ready.
  let freezing = false
  let borrowed = previous?.comment ?? ''
  let realigned = false
  // Whether the selection was checked since the last scroll, and when that was.
  let scrolled = false,
    scrolledAt = -Infinity,
    settling = 0
  let located: Element[] = []
  let copied: 'app.figmaCopied' | 'app.figmaMasked' = 'app.figmaCopied'
  function footprint(...frame: Parameters<typeof surface.footprint>) {
    located = []
    surface.footprint(...frame)
  }
  let checking = 0,
    checkTime = 0,
    sizing = 0,
    started = false,
    live = true,
    explicit = false
  // When the page drew edited elements anew. One that does it over and over has the last word.
  let redrawn: number[] = []
  let preservePictures = false
  let protectedDraft = false
  let maskLost = false
  // The user has chosen other elements for the note that is being edited.
  let retargeted = false
  // The window with the comment was closed for the current selection only.
  let docked = false
  // Saving an empty note was questioned once. The next press saves it.
  let asked = false
  let selecting = false
  // The section the user asked for while the editor was busy.
  let waiting: EditorAction | undefined
  // The picture is older than the selection, though nothing near the selection has changed since.
  let earlier = false
  const state: EditorState = {
    preferences,
    placement: previous?.placement ?? preferences.placement,
    mode: 'edit',
    tool: previous?.tool ?? 'comment',
    operation: 'set',
    undo: false,
    redo: false,
    adjusting: false,
    adjustable: false,
    frozen: false,
    interacting: !!previous?.interacting,
    stale: false,
    busy: false,
    status: '',
    editing: false,
    bounds: null,
    rows: [],
    comment: borrowed,
    shot: preferences.shots,
    whole: false,
    thumbnails: [],
    files: [],
    recordings: [],
    spoken: {},
    preview: '',
    analysis: { rows: [], summary: '', spacing: '' },
    notes: [],
    page,
    openCount: openCount(),
    conflict: false,
    markupOpen: false,
    pendingViews: [],
    masked: [],
    canSave: false,
    styles: {},
    moments: [],
    at: 0,
  }
  const active = () => live && location.href === page && host.isConnected
  const marks = noteMarks(surface, (id) => dispatch({ type: 'editNote', id }), scope.signal)
  const words = spokenWords(() => {
    state.spoken = words.all
    render()
    persistSoon()
  })
  const voice = recording(state, words, render, {
    place: () => journal.place(home),
    save: () => void persist(),
  })
  function snapshot(): Snapshot {
    return {
      outlines: picker.state.outlines,
      bounds: state.bounds,
      subjects: selected,
      excluded: refs.subjects(false),
      adjustment: refs.adjustment(picker.state),
    }
  }
  let printed: { of?: Note; print: string } = { print: '' }
  /** Tells whether two revisions of a note have the same pictures, with the pins and masks on them. */
  function print(item: Note) {
    if (printed.of === item) return printed.print
    let n = 0x811c9dc5
    const text = JSON.stringify([item.pictures, item.markup])
    for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 0x01000193)
    printed = { of: item, print: text.length + ':' + (n >>> 0) }
    return printed.print
  }
  function draft(): Draft {
    if (frames.length) {
      const moments = series(finished)
      return {
        page: home,
        comment: state.comment,
        audio: null,
        ...asRecordings(state.recordings),
        files: state.files,
        shot: 'off',
        editId: editing?.id,
        editRevision: editing?.updated,
        restricted: false,
        selection: { outlines: [], subjects: [], bounds: null },
        moments,
        at: Math.min(state.at, moments.length),
        words: words.finished(clipsOf({ ...asRecordings(state.recordings), moments })),
        ...(state.awaiting && lead.steps && { steps: lead.steps }),
      }
    }
    return {
      page,
      comment: state.comment,
      audio: null,
      ...asRecordings(state.recordings),
      files: state.files,
      // The pins of a saved note come back with it.
      words: words.finished(clipsOf({ ...asRecordings(state.recordings), markup: editing?.markup })),
      shot: state.shot,
      editId: editing?.id,
      editRevision: editing?.updated,
      preservePictures,
      pictured: preservePictures && editing ? print(editing) : undefined,
      edits: edits.list(),
      restricted:
        protectedDraft ||
        photos.sensitive ||
        state.whole ||
        state.frozen ||
        state.stale ||
        edits.list().length > 0,
      masked: maskLost || photos.masks.length > 0,
      selection:
        state.frozen || state.stale ? { outlines: [], subjects: [], bounds: null } : (deferred ?? snapshot()),
    }
  }
  function openSecond(second: Draft, first: Draft) {
    const text = ({ comment }: Draft) => comment.trim().slice(0, 80) || t('app.draftNoText')
    return confirm(t('app.twoDrafts', { second: text(second), first: text(first) }))
  }
  /** After a reload the tab goes on with the draft it had. */
  function continued(second: Draft, first: Draft) {
    const known = draftKeys(page).indexOf(previous?.draft ?? '')
    return known < 0 ? openSecond(second, first) : known > 0
  }
  /** A draft carries its files, too heavy to store on every key. */
  function persistSoon() {
    storing ||= window.setTimeout(() => void persist(), 300)
  }
  /** Drafts wait while the editor is busy, so the text typed just before is stored first. */
  function occupy() {
    if (storing) void persist()
    state.busy = true
  }
  /** The section asked for meanwhile opens now, after the caller has finished. */
  function release() {
    state.busy = false
    const action = waiting
    waiting = undefined
    if (action) queueMicrotask(() => dispatch(action))
  }
  async function persist(clear = false) {
    clearTimeout(storing)
    storing = 0
    if (!started || !live) return
    if (!clear && state.busy) return persistSoon()
    // Let plain text follow the user without creating a draft on every
    // intermediate URL. A local edit or selection gives this page its own copy.
    const own =
      !!state.bounds || !!state.recordings.length || !!state.files.length || !!editing || !!frames.length
    if (!clear && borrowed && state.comment === borrowed && !own) return
    borrowed = ''
    const data: Draft | null = clear || (!own && !deferred && !state.comment) ? null : draft()
    const value = JSON.stringify(data)
    if (!clear && value === lastSaved) return
    lastSaved = value
    const result = await journal.remember(home, data)
    if (!live) return
    if (result === 'failed' || result === 'full' || result === 'uncleared') lastSaved = ''
    const status = draftStatus(state.status, result, t)
    if (status === state.status) return
    state.status = status
    render()
  }
  /** A note whose element is not on the page now can still have its text corrected. */
  const kept = (): Moment | undefined =>
    preservePictures
      ? opened
      : opened && deferred?.bounds && !state.bounds
        ? { ...opened, subjects: deferred.subjects, bounds: deferred.bounds }
        : undefined
  const sameItems = <T>(a: T[], b: T[] = []) => a.length === b.length && a.every((item, i) => item === b[i])
  /** The words, the recordings and the files are still those of the saved note. */
  const same = (note: Note) =>
    state.comment.trim() === opened?.comment.trim() &&
    sameItems(state.recordings, recordingsOf(note)) &&
    sameItems(state.files, note.files) &&
    JSON.stringify(words.of(clipsOf(note))) === JSON.stringify(wordsOf(clipsOf(note), note.words)) &&
    frames === loaded
  /** The open moment is as it was when it was opened. */
  const intact = () =>
    !!opened &&
    preservePictures &&
    !photos.edited &&
    state.comment.trim() === opened.comment.trim() &&
    selected.every(({ ref, purpose }) => opened!.subjects.find((s) => s.ref === ref)?.purpose === purpose)
  /** A saved note that was opened and not changed can give way to another without a question. */
  const untouched = () =>
    !!editing &&
    !state.conflict &&
    !photos.edited &&
    // Undo starts over after a reload, so the selection and the pictures are compared too.
    !state.undo &&
    state.shot === 'off' &&
    !!opened &&
    preservePictures === (!!opened.pictures.length || !!frames.length) &&
    (!!deferred || selected.length === opened.subjects.length) &&
    editLines(edits.list()).join() === editLines(opened.edits ?? []).join() &&
    same(editing) &&
    selected.every(({ ref, purpose }) => opened!.subjects.find((s) => s.ref === ref)?.purpose === purpose)
  // Component files by selector, as the page names them.
  const files = new Map<string, string[]>()
  const withFiles = <T extends { selector: string; source?: Source }>(item: T): T => {
    const found = files.get(item.selector)
    return item.source && found?.length ? { ...item, source: { ...item.source, files: found } } : item
  }
  let naming: Promise<void> | undefined
  /** Asks a development build for the files of the selected components. Another build has none. */
  function nameFiles() {
    const { place } = state.analysis
    const wanted = [...selected.map(({ selector }) => selector), ...(place ? [place.selector] : [])]
      .filter((selector) => !files.has(selector))
      .slice(0, 50)
    if (!wanted.length || preservePictures) return
    for (const selector of wanted) files.set(selector, [])
    naming = client.files(wanted).then(
      (found) => {
        wanted.forEach((selector, i) => files.set(selector, found[i] ?? []))
        if (live && found.some(({ length }) => length)) render()
      },
      // The note is as good without them.
      () => {},
    )
  }
  /** The edits of the selected elements. The others wait until their element is selected again. */
  const chosen = () => edits.list(new Set(selected.map(({ ref }) => ref)))
  function moment(): Moment {
    const saved = kept()
    const pictured = preservePictures && !photos.edited ? opened : undefined
    const frame = saved ?? (state.shot !== 'off' && photos.images.length ? image.current : undefined)
    const purposes = new Map(selected.map((s) => [s.ref, s.purpose]))
    const masks = saved || state.shot !== 'off' ? photos.masks : []
    const known = (subject: Subject): Subject => {
      if (!masks.length) return subject
      // Its checksums cover the items around, and those of a number are easy to guess.
      const { mark: _, ...plain } = subject
      const { source, box } = plain
      if (masks.some((mask) => clip(box, mask)))
        return { ...plain, covered: true, source: source && bare(source) }
      // The ancestor is larger than the element, and what names it can be under a mask.
      return source?.parent ? { ...plain, source: { ...source, parent: bare(source).parent } } : plain
    }
    const around = saved ? saved.place : selected.length ? undefined : state.analysis.place
    const place = around && masks.length ? { ...around, source: bare(around.source) } : around
    const auto = selected.length ? '' : state.analysis.summary
    const made = saved ? [] : chosen()
    const earlierLines = editLines(opened?.edits ?? [])
    const baseDetails = saved
      ? (saved.markup?.baseDetails ?? saved.details)
      : [
          auto && !state.comment.includes(auto) ? auto : '',
          ...editLines(made),
          ...(opened?.markup?.baseDetails ?? opened?.details ?? '')
            .split('\n')
            .filter((line) => !earlierLines.includes(line))
            .filter((line) => !opened?.pictures.length || /@\d+ · /.test(line)),
          state.shot === 'off' ? '' : photos.drawingSummary,
        ]
          .filter((line, i, lines) => line && lines.indexOf(line) === i)
          .join('\n')
    const details = pictured?.details ?? [baseDetails, photos.summary].filter(Boolean).join('\n')
    const subjects = (
      frame?.subjects.map((s) => ({ ...s, purpose: purposes.get(s.ref) ?? s.purpose })) ?? selected
    ).map((subject) => withFiles(known(subject)))
    const covered = (ref: number) => !!subjects.find((s) => s.ref === ref)?.covered
    const address = saved ? saved.page : page === home ? undefined : page
    const item: Moment = {
      ...(address && { page: address }),
      title: saved?.title ?? document.title,
      bounds: frame?.bounds ?? state.bounds!,
      subjects,
      place: place && withFiles(place),
      edits: saved ? saved.edits : made.length ? notedEdits(made, !!masks.length, covered) : undefined,
      viewport: frame?.viewport ?? viewport(),
      comment: state.comment.trim(),
      details,
      pictures: pictured?.pictures ?? photos.images,
      markup: photos.markup(baseDetails),
      ...lead,
    }
    if (item.changes) item.changes = numbered(item.changes, item.subjects)
    return unnamed(item, masks)
  }
  /** An element selected after the comparison has its number in the list as well. */
  const numbered = (changes: NonNullable<Moment['changes']>, subjects: Subject[]) =>
    changes.map((change) => {
      const ref = change.ref ?? subjects.find(({ selector }) => selector === change.selector)?.ref
      return ref ? { ...change, ref } : change
    })
  /** The moments in order. The open one takes part when it is `ready`. */
  function series(ready = !!kept() || (!!state.bounds && !state.stale)): Moment[] {
    const list = frames.map((frame) => frame.moment)
    if (ready) {
      list[state.at] = moment()
      const next = list[state.at + 1]
      // The steps and the changes that follow tell about the elements under a mask of this one.
      if (next) list[state.at + 1] = unnamed(next, photos.masks)
    } else if (list[state.at]) list[state.at] = { ...list[state.at], comment: state.comment.trim() }
    return list
  }
  function note(): Note {
    const own = joined(series())
    const time = new Date(Math.max(Date.now(), editing ? Date.parse(editing.updated) + 1 : 0)).toISOString()
    const recorded = asRecordings(state.recordings)
    const texts = words.of(clipsOf({ ...own, ...recorded }))
    return {
      id: editing?.id || '',
      page: home,
      created: editing?.created || time,
      updated: time,
      ...own,
      resolved: editing?.resolved || false,
      ...recorded,
      ...(texts && { words: texts }),
      files: state.files.length ? state.files : undefined,
      // Without its text the answer is one that the user has read before asking for something else.
      reply: editing?.reply && {
        ...editing.reply,
        text: same(editing) && own.details === editing.details ? editing.reply.text : '',
      },
    }
  }
  function render() {
    if (!active()) return
    if (language() !== preferences.language) {
      setLanguage(preferences.language)
      state.status = ''
      if (!state.stale) updateAnalysis()
      picker.highlight(null)
    }
    canvas.setAttribute('aria-label', t('app.choose'))
    host.lang = language()
    canvas.style.setProperty('--pin-color', preferences.accent)
    state.styles = edits.styles(state.activeRef)
    state.edits = kept()?.edits ?? (preservePictures ? [] : chosen())
    state.modifiable = modifiable()
    state.undoesEdit = !!state.modifying && edits.undoable
    state.redoesEdit = !!state.modifying && edits.redoable
    state.markupOpen = photos.opened
    state.notes = state.mode === 'list' ? notes : []
    state.editing = !!editing
    state.reply = editing?.reply?.text
    state.savedPictures = preservePictures
    state.pendingViews = photos.pendingViews
    state.thumbnails = photos.thumbnails
    state.retake = state.status === t('app.figmaMoved')
    const masks = state.shot === 'off' ? [] : photos.masks
    state.masked = (masks.length && image.current ? image.current.subjects : [])
      .filter(({ ref, label, box }) => label && refs.el(ref) && masks.some((mask) => clip(box, mask)))
      .map(({ ref }) => ref)
    const pinned = selected.find((r) => r.ref === state.activeRef && r.pin)
    state.nearby =
      !docked &&
      !preferences.commentInPanel &&
      state.bounds &&
      !state.stale &&
      !state.interacting &&
      !preservePictures &&
      // The bar and the handles need the place around the element.
      !state.modifying &&
      state.mode === 'edit' &&
      !state.markupOpen &&
      !state.draftStatus &&
      clip(state.bounds, viewport())
        ? pinned?.pin
          ? { ...pinPosition(pinned.box, pinned.pin), w: 0, h: 0 }
          : state.bounds
        : undefined
    state.preview = kept() || (state.bounds && !state.stale) ? markdown(note()) : ''
    if (state.readingFiles && !showsAttachments(state, state.readingFiles.panel))
      state.readingFiles = undefined
    finished =
      !state.paused &&
      (!!kept() || (!!state.bounds && !state.stale)) &&
      !sizing &&
      !state.pendingViews.length &&
      (photos.images.length > 0 || (state.shot === 'off' && (!preservePictures || !photos.edited)))
    state.canSave = finished && !state.awaiting && !state.voice && !state.readingFiles && !state.markupOpen
    state.canAddMoment = state.canSave && !state.conflict && Math.max(1, frames.length) < MAX_MOMENTS
    const animationAvailable =
      state.canAddMoment &&
      !state.busy &&
      !frames.length &&
      !state.frozen &&
      !preservePictures &&
      !maskLost &&
      !state.interacting
    const previous = photos.resizedFrom
    state.canAnimate = animationAvailable && photos.images.length > 0 && !previous
    state.animationHint = !animationAvailable
      ? undefined
      : state.shot === 'off'
        ? t('editor.animationNeedsShot')
        : previous && t('editor.animationNeedsSize', previous)
    state.canLeaveMoment = finished && !state.voice && !state.markupOpen
    state.keepsMoment = !state.at && !!frames[1]?.moment.page
    state.lead = state.at ? lead : undefined
    state.moments = tiles()
    canvas.hidden = preservePictures || state.stale || state.interacting
    still.hidden = !state.frozen || !bitmap || state.interacting
    canvas.inert = !!state.draftStatus || state.markupOpen || state.busy || canvas.hidden
    const display = state.stale
      ? { ...state, bounds: null, rows: [], adjustable: false, adjusting: false, undo: false, redo: false }
      : state
    present(display)
    marks.update({
      rows: notes,
      editing: editing?.id,
      accent: preferences.accent,
      adjusted: state.adjusting ? state.bounds : null,
      // A recording belongs to the note it was started in, so another one does not open meanwhile.
      shown:
        !state.interacting && !state.markupOpen && !state.draftStatus && !state.voice && !state.modifying,
      frozen: state.frozen,
    })
    const ref = state.activeRef ?? 0
    const el = refs.el(ref)
    const shaped =
      state.modifying && modifiable() && state.mode === 'edit' && !state.interacting && !canvas.inert
    shaper.update(shaped && el ? { ref, el } : undefined)
  }
  const modifiable = () =>
    selected.length > 0 && !!state.bounds && !state.frozen && !state.stale && !preservePictures
  // The field or the layer over the page went away with the focus in it. The keys must not go to the
  // site, so the layer takes them as soon as it can. It is hidden once the element is lost: then the
  // text goes on in the panel, or stops at the marks if the panel is another document.
  let unheld = false
  function present(display: EditorState) {
    const panel = display.placement === 'panel'
    const hide = !editor.hidden && panel && !display.nearby
    const focused = root.activeElement === editor
    editor.hidden = panel && !display.nearby
    editor.inert = display.markupOpen || display.draftStatus === 'loading'
    if (panel) client.publish(display, visit)
    if (!editor.hidden || hide) ui.update(display)
    if (focused && !root.activeElement) unheld = true
    if (!unheld || (canvas.inert && !display.stale)) return
    unheld = false
    if (document.activeElement !== document.body) return
    if (display.stale && !editor.hidden) ui.focusComment()
    else (display.stale ? surface.marks : canvas).focus({ preventScroll: true })
  }
  function refreshImages({ reuse = false, fresh = false } = {}) {
    if (preservePictures) return
    if (!(reuse && image.current) && !state.frozen) {
      // Markup keeps its screenshot only while the page still matches it.
      if (shifted() || (fresh && !photos.sensitive && photos.outdated(restless))) discardFrame()
      else if (fresh && !photos.sensitive) {
        forgetFrame()
        earlier = photos.taken
      }
    }
    const mode = state.paused ? 'off' : state.shot
    const bounds = !state.stale && !state.interacting ? state.bounds : null
    const plan = image.plan(mode, bounds, selected, viewport(), state.whole, reuse)
    state.canExpand = plan.canExpand
    if (!plan.canExpand) state.whole = false
    if (mode !== 'off' && plan.crop)
      for (const { ref } of selected) {
        const el = refs.el(ref)!
        if (!places.has(el)) places.set(el, el.getBoundingClientRect())
      }
    photos.set(mode, plan.crop, plan.targets)
  }
  function restless() {
    const near = state.shot === 'close' && state.bounds && cropArea(state.bounds, selected, true, viewport())
    return observation.restless(near || viewport())
  }
  const shifted = (tolerance?: number) =>
    image.shifted(
      selected.map(({ ref, box }) => ({ ref, box, el: refs.el(ref)! })),
      state.bounds,
      tolerance,
    )
  function realign() {
    clearTimeout(settling)
    // Another attempt during the same scroll would fail as well.
    const wait = scrolledAt + 150 - performance.now()
    if (wait > 0) {
      settling = window.setTimeout(realign, wait)
      return
    }
    if (!active() || state.frozen || state.stale) return
    if (lost()) return stale()
    discardFrame()
    if (!realigned) {
      realigned = true
      refreshImages()
    } else {
      state.paused = true
      state.status = t('app.moving')
    }
    render()
  }
  async function copyFigma(request?: string) {
    if (preservePictures || !request) return
    if (lost()) return stale()
    const moved = () => {
      state.status = t(state.frozen && !maskLost ? 'app.figmaFrozen' : 'app.figmaMoved')
    }
    if (maskLost) {
      moved()
      return render()
    }
    const targets = selected.map(({ ref }) => {
      const el = refs.el(ref)!
      return { el, place: places.get(el) ?? el.getBoundingClientRect() }
    })
    occupy()
    state.status = t('app.figmaCopying')
    render()
    try {
      const copy = await layers(targets, photos.masks, photos.unchanged)
      if (!copy) return moved()
      if (!live) return
      state.status = ''
      // Figma reads its own format first. Other editors get the same layers as SVG.
      state.clipboard = { request, text: copy.svg, html: copy.html }
      copied = copy.masked ? 'app.figmaMasked' : 'app.figmaCopied'
    } finally {
      release()
      render()
    }
  }
  function updateAnalysis() {
    state.analysis = analyze(
      selected.map((subject) => ({ el: refs.el(subject.ref)!, subject })),
      state.bounds,
      state.frozen,
    )
  }
  /** A message about a finished action goes once it no longer describes what is on the screen. */
  function clearFeedback(keys: readonly (typeof feedback)[number][] = feedback) {
    if (keys.some((key) => state.status.startsWith(t(key)))) state.status = ''
  }
  let fading = 0
  /** Word of what is done needs no more than a look. Everything else stays until it is dealt with. */
  function done(key: 'app.saved' | 'app.copied' | 'app.connected') {
    const text = t(key)
    state.status = text
    clearTimeout(fading)
    fading = window.setTimeout(() => {
      if (!live || state.status !== text) return
      state.status = ''
      render()
    }, 5000)
  }
  const targets = () => new Map(selected.map(({ ref }) => [ref, refs.el(ref)!]))
  /** Puts back what the page has taken from the edits. `false` says that an element cannot be shown so. */
  function reapply() {
    if (state.frozen || preservePictures || picker.drawing || shaper.busy) return true
    const touched = edits.show(targets())
    if (!touched.length) return true
    if (!picker.restyle(touched)) return false
    discardFrame()
    selectionChanged()
    return true
  }
  /** Takes in a step back or forth, or an edit that was taken away. */
  function revise(touched?: Element[]) {
    if (!touched) return
    if (touched.length && !picker.restyle(touched)) return stale()
    discardFrame()
    selectionChanged()
  }
  const shaper = pageEditor(
    surface,
    edits,
    {
      begin() {
        footprint()
        discardFrame()
      },
      follow: (touched) => !touched.length || picker.restyle(touched),
      end() {
        discardFrame()
        selectionChanged()
        recheck()
      },
      refuse() {
        state.status = t('app.editRefused')
        render()
      },
      release: () => picker.abort(),
      open: openText,
    },
    scope.signal,
  )
  function modify(on: boolean) {
    if (on === !!state.modifying) return
    shaper.finish()
    state.modifying = on
    state.interacting = false
    if (on && picker.state.tool !== 'comment') picker.tool('comment')
    picker.modify()
    canvas.focus({ preventScroll: true })
  }
  /**
   * Opens a field over a text. Its element is selected first. A click may have taken the link around
   * it, and that one leaves the selection again.
   */
  function openText(spot: NonNullable<ReturnType<typeof shaper.textAt>>, clicked = false) {
    const { el } = spot
    const others = selected.filter(({ ref }) => refs.el(ref) !== el)
    const unchosen =
      others.length === selected.length || (clicked && others.some(({ ref }) => !edits.has(ref)))
    if (unchosen && !picker.choose(el)) return false
    modify(true)
    state.activeRef = refs.refOf(el)
    render()
    shaper.type(spot)
    return true
  }
  function selectionChanged(
    updates?: Map<Element, Element>,
    keepFrame = !!updates,
    intent?: SelectionIntent,
  ) {
    if (!live) return
    const s = picker.state
    observation.observeTargets(state.frozen || preservePictures ? [] : s.choices)
    if (s.bounds) {
      deferred = undefined
      if (state.status === t('app.moved') || state.status === t('app.editMoved')) state.status = ''
    }
    const shows = !state.frozen && !preservePictures
    // A new element is described as the page has it, also where an edit shows in it or beside it.
    if (shows && edits.visible && s.choices.some(({ el }) => !refs.refOf(el))) edits.show(new Map())
    state.rows = refs.rebuild(s.choices, updates, edits.has)
    selected = refs.subjects()
    if (updates && !state.frozen) image.observe(selected)
    if (intent) {
      retargeted = true
      docked = false
      realigned = false
      if (intent === 'replace') state.selectionId = (state.selectionId ?? 0) + 1
      if (!protectedDraft && !editing && state.paused) {
        state.paused = false
        state.shot = preferences.shots
        explicit = false
        if (state.status === t('app.restored')) state.status = ''
      }
    }
    if (s.navigationTarget) {
      const current = selected.find((r) => refs.el(r.ref) === s.navigationTarget)
      if (current) state.activeRef = current.ref
    }
    if (!selected.some((r) => r.ref === state.activeRef)) state.activeRef = selected[0]?.ref
    const touched = preservePictures ? [] : edits.show(targets())
    if (touched.length && shows) {
      if (!picker.restyle(touched)) return stale()
      discardFrame()
      return selectionChanged(undefined, false, intent)
    }
    state.bounds = s.bounds
    state.away = !state.frozen && picker.away
    // With `updates` it is the page that changed, and the message must stay long enough to read.
    if (s.bounds && !updates) clearFeedback()
    Object.assign(state, {
      tool: s.tool,
      operation: s.operation,
      adjusting: s.adjusting,
      adjustable: !!s.bounds || !!s.outlines.length,
      undo: s.undo,
      redo: s.redo,
    })
    if (!selected.length) state.whole = false
    updateAnalysis()
    nameFiles()
    footprint()
    // The new pictures are asked for in the same pass, so the panel is drawn once.
    selecting = true
    try {
      if (!keepFrame || (!image.current && !state.interacting && !updates)) refreshImages({ fresh: !!intent })
    } finally {
      selecting = false
    }
    render()
    void persist()
  }
  function forgetFrame() {
    image.clear()
    places.clear()
  }
  function discardFrame() {
    forgetFrame()
    if (preservePictures) return
    earlier = false
    maskLost ||= photos.masks.length > 0
    const restricted = photos.clear()
    if (restricted) {
      protectedDraft = true
      state.paused = state.shot !== 'off'
      explicit = true
      state.status = t('app.frameChanged')
    }
  }
  /** A selection that scrolling moved out of view is still the same selection. */
  function lost(recent = false) {
    if (!recent && !reapply()) return true
    if (picker.sync(recent)) {
      scrolled = false
      return false
    }
    // An edit can put the element behind another one or out of view as well.
    return !(scrolled || edits.visible) || !picker.follow(true)
  }
  function showLocated() {
    const boxes = located
      .filter((el) => el.isConnected)
      .map((el) => el.getBoundingClientRect())
      .filter(({ width, height }) => width && height)
      .map(({ x, y, width: w, height: h }) => ({ x, y, w, h }))
    surface.footprint(union(boxes) ?? undefined, t('editor.note'))
  }
  function reveal(el: Element) {
    const { x, y, right, bottom } = el.getBoundingClientRect()
    if (x < 0 || y < 0 || right > innerWidth || bottom > innerHeight)
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  }
  // The page may have scrolled or changed since, so its saved coordinates only fit an area.
  function locateNote({ subjects, bounds }: Note) {
    const found = subjects.map((subject) => locate(subject))
    const exact = found.flatMap(({ el }) => el ?? [])
    const targets = exact.length ? exact : found.flatMap((item) => ('similar' in item && item.similar) || [])
    const visible = targets.filter((el) => el.checkVisibility({ visibilityProperty: true }))
    state.status = !subjects.length
      ? t('app.locateArea')
      : visible.length
        ? exact.length
          ? ''
          : t('app.locateSimilar')
        : targets.length
          ? t('app.locateHidden')
          : t(found.some(({ reason }) => reason === 'changed') ? 'app.locateChanged' : 'app.locateMissing')
    if (!subjects.length) return footprint(bounds, t('editor.note'))
    if (!visible.length) return footprint()
    reveal(visible[0])
    located = visible
    showLocated()
  }
  /** The page has drawn edited elements anew. They are found by what they were before the edits. */
  function redraw() {
    const now = performance.now()
    redrawn = [...redrawn, now].filter((time) => now - time < 5000)
    discardFrame()
    restore(snapshot(), redrawn.length > 3)
    selectionChanged()
  }
  /** The page may only be drawing the edited elements again, or not have come to them yet. */
  const awaited = () => !!deferred && (arriving || (!editing && edits.list().length > 0))
  function stale(): void {
    if (state.stale || state.frozen || !active()) return
    picker.abort()
    if (selected.length && !preservePictures && chosen().length) return redraw()
    // The note that is being edited keeps its own targets, as when it is opened without them. The
    // picker knew them better than the note does, so another search could only find a wrong one.
    if (opened && !preservePictures && !retargeted && selected.length && state.shot === 'off') {
      restore(snapshot(), true)
      return selectionChanged()
    }
    state.stale = true
    if (root.activeElement === canvas) {
      canvas.blur()
      unheld = true
    }
    discardFrame()
    state.status = ''
    canvas.inert = true
    footprint()
    render()
    void persist()
  }
  function bind(frozen: boolean) {
    picker = createPicker(
      canvas,
      selectionChanged,
      () => {
        state.status = t('app.stepUnavailable')
        render()
      },
      refs.caption,
      frozen,
      state.tool,
      () => {
        state.mode = 'edit'
        // A folded panel stays folded until there is something to type. The side panel of the browser
        // would show a caret while the keys still go to the page.
        if (state.nearby || !(ui.collapsed || state.placement === 'panel'))
          state.focusRequest = (state.focusRequest ?? 0) + 1
        render()
      },
      () =>
        state.mode === 'edit' &&
        !preservePictures &&
        !photos.opened &&
        !state.interacting &&
        !state.busy &&
        !state.stale &&
        !state.draftStatus,
      () => preferences.fitOnResize,
      { on: () => !!state.modifying, held: (el) => edits.has(refs.refOf(el) ?? 0) },
    )
  }
  function createPhotos() {
    photos = captures(
      host,
      root,
      signal,
      bitmap,
      () => active() && (preservePictures || (!state.stale && !!state.bounds && !lost(true))),
      // A target that never stands still is good enough while it fits the crop.
      () => !shifted(realigned ? CROP_MARGIN : 0),
      realign,
      (problem) => {
        if (problem) state.status = problem
        else if (
          photos.images.length &&
          [t('app.unavailable'), t('app.zoomed'), t('app.moving')].some((text) => text === state.status)
        )
          state.status = ''
        if (state.markupOpen && !photos.opened) {
          if (deferredResize) queueMicrotask(resized)
          else if (!state.frozen) changed('moved')
        }
        if (selecting) return
        render()
        void persist()
      },
      () => {
        earlier = false
        observation.remember()
        // Nothing was done on the page since the last comparison, and another one would take the edits off.
        if (!edits.visible) measure()
      },
      words,
    )
  }
  function restore(data: Snapshot, gone = false) {
    deferred = undefined
    const { subjects, excluded = [], adjustment } = data
    edits.keep(new Set([...subjects, ...excluded, ...(adjustment?.removed ?? [])].map(({ ref }) => ref)))
    // The marks of the elements say what the page had.
    edits.show(new Map())
    refs.clear(data)
    if (data.bounds && (gone || !picker.restore(data, edits.list().length > 0))) {
      // The app may still be rendering the card. Keep its saved targets
      // until the user can retry, without binding @numbers to other elements.
      deferred = data
      refs.forgetElements()
      state.paused = state.shot !== 'off'
      if (preservePictures) state.status = t('app.preserve')
      else if (document.readyState === 'complete') state.status = t(editing ? 'app.editMoved' : 'app.moved')
      picker.reset()
    }
  }
  function retrySelection() {
    if (!deferred) return
    picker.invalidate()
    restore(deferred)
    if (!deferred) state.status = ''
  }
  function reset() {
    deferred = undefined
    if (state.stale) state.status = ''
    state.stale = false
    state.interacting = false
    state.mode = 'edit'
    state.whole = false
    state.modifying = false
    edits.clear()
    discardFrame()
    refs.clear()
    files.clear()
    picker.reset()
    if (!state.frozen) picker.reflow()
    selectionChanged()
    canvas.focus({ preventScroll: true })
  }
  /** What the pictures and the lists show of the page now, for the first and the next moment. */
  const numbers = () => new Map<object, number>(selected.map(({ ref }) => [refs.el(ref)!, ref]))
  const difference = (from: Survey, to: Survey) => {
    const find = selectors()
    return compare(from, to, (el) => ((el as Element).isConnected ? find(el as Element) : ''))
  }
  /** The page of the picture. What the user edited is not a part of it. */
  function scene() {
    if (state.frozen) return frozen
    const edited = edits.visible
    if (edited) edits.show(new Map())
    const found = survey(numbers())
    if (edited) edits.show(targets())
    return found
  }
  /** The list of changes belongs to the page of the last picture. Without the earlier page it is not known. */
  function measure() {
    if (!before || preservePictures || state.awaiting) return
    after = scene()
    lead = { steps: lead.steps, ...(after && difference(before, after)) }
  }
  function record() {
    stopSteps?.()
    stopSteps = recordSteps(host, stepTaken)
  }
  /** Whether a mask on the picture of the moment before hides the name of this element. */
  function secret(target: Element, box: Step['box']) {
    const from = frames[state.at - 1]
    if (!from || !box) return false
    if (!from.masks) return maybeMasked(from.moment)
    const was = before?.items.find(({ el }) => el === target)
    return from.masks.some((mask) => clip(was?.box ?? box, mask))
  }
  function stepTaken(step: Step, target: Element) {
    const named = secret(target, step.box) ? { ...step, label: step.tag } : step
    lead = { ...lead, steps: add(lead.steps ?? [], named) }
    render()
    persistSoon()
  }
  function endSteps() {
    stopSteps?.()
    stopSteps = undefined
  }
  const preview = (index: number) =>
    index === state.at && !state.awaiting
      ? (photos.thumbnails[0]?.url ?? frames[index]?.thumb)
      : frames[index]?.thumb
  function tiles(): EditorState['moments'] {
    if (frames.length < 2 && !state.awaiting && !state.at) return []
    const length = Math.max(frames.length, state.at + 1)
    return Array.from({ length }, (_, index) => ({
      comment: index === state.at ? state.comment : frames[index].moment.comment,
      thumb: preview(index),
    }))
  }
  /** Pictures of the moments that were read from storage. */
  async function drawTiles() {
    for (const frame of frames) {
      const [picture] = frame.moment.pictures
      if (frame.thumb || !picture) continue
      frame.thumb = await miniature(picture).then(
        ({ url }) => url,
        () => undefined,
      )
      if (!live) return
      render()
    }
  }
  /** The open moment takes its place among the finished ones. `gone` says that the page is another now. */
  function stash(gone = false) {
    if (frames[state.at] && intact()) return
    const next = frames[state.at + 1]
    // The next steps start from here.
    if (!gone && !preservePictures) after = scene()
    const masks = preservePictures ? frames[state.at]?.masks : photos.masks
    const frame: Frame = {
      moment: moment(),
      before,
      after: after && cover(after, masks ?? []),
      thumb: photos.thumbnails[0]?.url,
      masks,
    }
    frames = [...frames.slice(0, state.at), frame, ...frames.slice(state.at + 1)]
    if (next)
      frames[state.at + 1] = {
        ...next,
        before: next.before && cover(next.before, masks ?? []),
        moment: unnamed(next.moment, masks ?? []),
      }
  }
  /** Leaves nothing of the open moment in the editor. */
  async function clearMoment() {
    // The draft is stored once, when the next one is there.
    occupy()
    endSteps()
    photos.clear()
    preservePictures = false
    opened = undefined
    lead = {}
    before = after = undefined
    state.awaiting = false
    state.paused = false
    protectedDraft = false
    maskLost = false
    retargeted = false
    asked = false
    refs.startAt(nextRef(frames.map((frame) => frame.moment)))
    reset()
    release()
    if (state.frozen) await freeze()
  }
  async function openMoment(index: number) {
    await clearMoment()
    if (!live) return
    const frame = frames[index]
    state.at = index
    ;({ before, after } = frame)
    open(frame.moment, true)
    state.status = ''
    render()
  }
  /** The page is free for the steps that lead to the next moment. */
  async function awaitMoment(comment = '', from: { before?: Survey; lead?: Lead } = {}) {
    const { after: start, onward } = frames.at(-1)!
    await clearMoment()
    if (!live) return
    state.at = frames.length
    state.comment = comment
    state.awaiting = true
    state.interacting = true
    before = from.before ?? start
    lead = from.lead ?? (onward ? { steps: onward } : {})
    record()
    canvas.blur()
    render()
    void persist()
  }
  async function captureMoment(frozen = false) {
    const { subjects, bounds, pictures } = frames.at(-1)!.moment
    endSteps()
    state.awaiting = false
    state.interacting = false
    measure()
    if (frozen) await freeze()
    if (!live) return
    state.shot = pictures.length > 1 ? 'pair' : (pictures[0]?.view ?? 'off')
    explicit = state.shot !== preferences.shots
    picker.invalidate()
    // The same elements as they are now, or those in their places, or else the same area.
    const now = reader(),
      find = selectors()
    const there = subjects.flatMap(({ ref, purpose, pin, ...subject }): Subject[] => {
      const el = locate(subject, now, find).el ?? document.querySelector(subject.selector)
      if (el?.localName !== subject.tag) return []
      const { x, y, width: w, height: h } = el.getBoundingClientRect()
      const found = describe(el, { x, y, w, h }, ref, purpose, identity(el, find))
      return [{ ...found, ...(pin && { pin }), mark: now.mark(el) }]
    })
    restore({ subjects: there, bounds, outlines: there.length ? [] : areaOf(bounds) })
    if (deferred && there.length) restore({ subjects: [], bounds, outlines: areaOf(bounds) })
    deferred = undefined
    state.paused = false
    state.status = ''
    selectionChanged()
    canvas.focus({ preventScroll: true })
  }
  async function captureAnimation() {
    await naming
    if (!active() || !state.canAnimate || state.busy || document.hidden) return
    const { bounds, viewport: size, title, page: address } = moment()
    const masks = photos.masks
    const captured: Frame[] = []
    const cancel = new AbortController()
    animation = cancel
    const run = AbortSignal.any([signal, cancel.signal, AbortSignal.timeout(20000)])
    const interrupt = () => cancel.abort(new CaptureError(t('app.captureChanged')))
    document.addEventListener('visibilitychange', interrupt, { signal: run })
    document.addEventListener('scroll', interrupt, { capture: true, signal: run })
    window.addEventListener('resize', interrupt, { signal: run })
    occupy()
    state.status = ''
    try {
      await sampleAnimations(observation.animations(), run, async (ms, index) => {
        state.capturingAnimation = t('editor.capturingAnimation', {
          number: index + 1,
          total: MAX_MOMENTS - 1,
        })
        render()
        const views = await photos.animationFrame(run)
        run.throwIfAborted()
        captured.push({
          masks,
          thumb: (await miniature(views[0].image)).url,
          moment: {
            title,
            bounds,
            ...(address && { page: address }),
            viewport: size,
            subjects: [],
            comment: t('editor.animationTime', { time: +ms.toFixed(2) }),
            details: '',
            pictures: views.map(({ image }) => image),
            markup: {
              pins: [],
              baseDetails: '',
              frames: views.map(({ image, area }) => ({ view: image.view, area })),
            },
          },
        })
      })
      run.throwIfAborted()
    } catch (error) {
      if (error instanceof CaptureError) state.status = error.message
      else if (!cancel.signal.aborted) state.status = t('app.unavailable')
      return
    } finally {
      cancel.abort()
      animation = undefined
      state.capturingAnimation = undefined
      release()
      if (deferredResize) resized()
      else render()
    }
    if (!active()) return
    stash()
    frames.push(...captured)
    await openMoment(1)
    void persist()
  }
  async function removeMoment() {
    frames = without(frames, state.at, difference)
    await openMoment(Math.min(state.at, frames.length - 1))
    void persist()
  }
  function forgetSeries() {
    // The draft of this note stands under its own page.
    if (home !== page) void journal.remember(home, null)
    endSteps()
    home = page
    frames = loaded = []
    lead = {}
    before = after = undefined
    state.at = 0
    state.awaiting = false
    refs.startAt(1)
  }
  function startOver() {
    asked = false
    editing = undefined
    opened = undefined
    forgetSeries()
    state.conflict = false
    preservePictures = false
    state.comment = ''
    state.recordings = []
    words.clear()
    state.spoken = words.all
    state.files = []
    state.voiceError = undefined
    photos.clear()
    state.shot = preferences.shots
    state.paused = false
    protectedDraft = false
    maskLost = false
    explicit = false
    reset()
  }
  const areaOf = ({ x, y, w, h }: Moment['bounds']): Snapshot['outlines'] => [
    {
      tool: 'space',
      points: [
        [x, y],
        [x + w, y + h],
      ],
    },
  ]
  /** Shows a saved moment. A `preserved` one keeps its place on the page and its pictures as they are. */
  function open(item: Moment, preserved: boolean) {
    const { subjects, bounds, pictures, steps, changes, unlisted } = item
    opened = item
    lead = { ...(steps && { steps }), ...(changes && { changes }), ...(unlisted && { unlisted }) }
    retargeted = false
    preservePictures = preserved
    state.status = pictures.length ? t('app.preserve') : ''
    state.comment = item.comment
    state.shot = 'off'
    state.paused = false
    protectedDraft = false
    maskLost = false
    explicit = true
    if (pictures.length) photos.restore(item)
    else if (!preserved) {
      const { el } = subjects.length ? locate(subjects[0]) : {}
      if (el) reveal(el)
    }
    edits.load(item.edits)
    restore({ subjects, bounds, outlines: subjects.length ? [] : areaOf(bounds) })
    selectionChanged()
  }
  async function freeze() {
    if (photos?.opened || state.busy) return
    const store = deferred ?? (picker ? snapshot() : undefined)
    const previous = picker?.state
    state.modifying = false
    occupy()
    if (photos) discardFrame()
    try {
      picker?.destroy()
      if (!preservePictures) photos?.dispose()
      const next = !state.frozen
      bitmap?.close()
      bitmap = undefined
      state.frozen = next
      still.hidden = true
      // Read the hit map before stealing hover or focus from a transient control.
      canvas.style.pointerEvents = next ? 'none' : 'auto'
      bind(next)
      frozen = next ? survey(new Map()) : undefined
      if (next) {
        bitmap = await shoot(host, signal)
        if (!live) {
          bitmap.close()
          return
        }
        still.width = bitmap.width
        still.height = bitmap.height
        still.getContext('2d')!.drawImage(bitmap, 0, 0)
        still.hidden = false
      } else still.width = 0
    } catch (error) {
      if (!live) return
      picker.destroy()
      state.frozen = false
      state.status = error instanceof CaptureError ? error.message : t('app.freezeFailed')
      bind(false)
    } finally {
      release()
      if (live) canvas.style.pointerEvents = 'auto'
    }
    if (!active()) return
    if (!preservePictures) createPhotos()
    if (previous) {
      picker.tool(previous.tool)
      picker.operation(previous.operation)
    }
    if (store) restore(store)
    state.stale = false
    selectionChanged()
    canvas.focus({ preventScroll: true })
  }

  const empty = () =>
    !hasContent({ ...state, comment: state.comment.trim() }) &&
    !photos.summary &&
    !photos.drawingSummary &&
    !chosen().length &&
    !opened?.details &&
    !frames.some(({ moment }, i) => i !== state.at && (moment.comment || moment.markup?.pins.length))
  /** Waits a little for the last words. A page that leaves does not, and the worker brings the rest. */
  async function submit(data: Note, base?: string) {
    const clips = clipsOf(data)
    if (!words.unfinished(clips).length) return client.save(data, base)
    state.status = t('app.writing')
    render()
    await words.settled(clips, AbortSignal.any([scope.signal, AbortSignal.timeout(20_000)]))
    const texts = words.of(clips)
    const unfinished = words.unfinished(clips)
    return client.save({ ...data, ...(texts && { words: texts }) }, base, {
      place: journal.place(home),
      clips: unfinished,
    })
  }
  async function save(copy = false) {
    if (!active() || !state.canSave || state.busy) return
    if (state.conflict && !copy) return
    const all = series()
    const known = all.flatMap(({ subjects }) => subjects)
    const missing = [...new Set(all.flatMap(({ comment }) => missingRefs(comment, known)))]
    if (missing.length) {
      state.status = t('app.missing', { refs: missing.join(', ') })
      return render()
    }
    if (!kept() && lost()) return stale()
    if (!asked && !copy && empty()) {
      asked = true
      state.status = t('app.empty')
      state.focusRequest = (state.focusRequest ?? 0) + 1
      return render()
    }
    occupy()
    render()
    try {
      const shots = explicit ? state.shot : (await client.preferences()).shots
      if (!active()) return
      if (allowed(state.shot, shots) !== state.shot) {
        state.shot = 'off'
        refreshImages()
        state.status = t('app.shotsChanged')
        return
      }
      if (!active()) return
      await naming
      if (!kept() && (state.stale || sizing || lost())) return stale()
      const data = note()
      if (copy || !data.id) {
        data.id = uuid()
        data.created = data.updated
        data.resolved = false
        data.reply = undefined
      }
      const base = copy ? undefined : editing?.updated
      saving = true
      const { synced, cleanup } = await journal.save(home, () => submit(data, base))
      // Its draft is gone already.
      home = page
      if (!live) return
      clearTimeout(storing)
      storing = 0
      lastSaved = cleanup === 'uncleared' ? '' : 'null'
      startOver()
      if (synced) done('app.saved')
      else state.status = t(preferences.paired ? 'app.queued' : 'app.offline')
      // The outcome of the note comes first: a leftover draft must not invite a second save.
      if (cleanup !== 'saved') state.status = state.status.replace(/\.?$/, '. ') + t(draftNotices[cleanup])
    } catch (error) {
      if (!editing || !(error instanceof Error && 'key' in error && error.key === 'outdated')) throw error
      state.conflict = true
      state.status = t('app.conflict')
    } finally {
      saving = false
      release()
      render()
    }
  }

  async function place(value: Placement) {
    const old = state.placement
    const opening = value === 'panel' ? client.openPanel() : undefined
    const saved = client.settings({ placement: value }).catch((error: unknown) => {
      if (live) {
        state.status = error instanceof Error ? error.message : t('app.failed')
        render()
      }
    })
    preferences.placement = value
    if (value === 'panel') {
      try {
        await opening
      } catch {
        state.placement = old === 'panel' ? 'float' : old
        state.status = t('app.panelFailed')
        render()
        return saved
      }
    } else if (old === 'panel') client.closePanel()
    state.placement = value
    state.status = ''
    render()
    await saved
  }

  async function apply(a: EditorAction) {
    if (!active()) return
    if (state.busy) {
      if (a.type === 'cancelAnimation') animation?.abort()
      if (a.type === 'mode') waiting = a
      return
    }
    if (!started) {
      if (state.draftStatus === 'unavailable') {
        if (a.type === 'retry') move(true)
        if (a.type === 'close') close()
      }
      return
    }
    if (photos.opened) {
      if (a.type === 'closePicture') photos.close()
      return
    }
    // The target list and bounds are part of the saved pixels. Only changing the
    // screenshot mode opts into replacing that frame with a live selection.
    if (
      preservePictures &&
      [
        'tool',
        'operation',
        'adjust',
        'modify',
        'removeEdit',
        'nudge',
        'undo',
        'redo',
        'clearSelection',
        'check',
        'parent',
        'child',
        'freeze',
        'refresh',
        'inspectStyle',
        'resetStyles',
        'whole',
        'interact',
      ].includes(a.type)
    )
      return
    if (!['highlight', 'footprint', 'updated', 'comment'].includes(a.type)) shaper.finish()
    const target = 'ref' in a ? refs.el(a.ref) : undefined
    if (state.voice && ['openPicture', 'mode', 'layout', 'freeze', 'editNote'].includes(a.type)) return
    switch (a.type) {
      case 'recordVoice':
        if (state.mode !== 'edit' || state.readingFiles) return
        clearFeedback()
        return voice.start()
      case 'pauseVoice':
        return voice.pause()
      case 'stopVoice':
      case 'cancelVoice':
        return voice.finish(a.type === 'cancelVoice')
      case 'updated':
        state.updated = true
        return render()
      case 'captureAnimation':
        return captureAnimation()
      case 'addMoment':
        if (!state.canAddMoment || (!kept() && lost())) return
        await naming
        if (!active() || !state.canAddMoment) return
        stash()
        await awaitMoment()
        return
      case 'captureMoment':
        if (state.awaiting) await captureMoment()
        return
      case 'cancelMoment': {
        if (!state.awaiting) return
        const question = t('editor.confirmCancelMoment', { number: state.at + 1 })
        if (state.comment.trim() && !confirm(question)) return
        // The page keeps what was done on it, so the next attempt begins with that.
        frames = frames.with(-1, { ...frames.at(-1)!, onward: lead.steps })
        await openMoment(frames.length - 1)
        break
      }
      case 'openMoment':
        if (a.index === state.at || !frames[a.index] || state.awaiting || !state.canLeaveMoment) return
        stash()
        await openMoment(a.index)
        break
      case 'removeMoment':
        if (frames.length < 2 && !state.at) return
        if (state.keepsMoment || state.voice || state.awaiting) return
        await removeMoment()
        break
      case 'interact':
        if (state.awaiting) return captureMoment()
        state.interacting = !state.interacting
        // What is done now belongs to the way from the previous moment to this one.
        if (state.at && !preservePictures && state.interacting) record()
        else endSteps()
        footprint()
        picker.abort()
        picker.highlight(null)
        if (state.interacting) {
          // The hand works on the page itself. Its old picture must not cover what comes of that.
          if (state.frozen) await freeze()
          else discardFrame()
          canvas.blur()
        } else {
          if (!state.stale) {
            if (deferred) {
              retrySelection()
              selectionChanged()
            }
            if (lost()) return stale()
            picker.invalidate()
            measure()
            refreshImages()
          }
          render()
          if (!state.stale) canvas.focus({ preventScroll: true })
          return
        }
        break
      case 'tool':
        state.interacting = false
        state.modifying = false
        if (state.stale) reset()
        retrySelection()
        picker.tool(a.value)
        canvas.focus({ preventScroll: true })
        return
      case 'operation':
        picker.operation(a.value)
        return
      case 'adjust':
        state.interacting = false
        if (state.modifying) return modify(false)
        picker.adjust()
        return
      case 'modify':
        if (state.modifying || modifiable()) modify(!state.modifying)
        return
      case 'removeEdit':
        if (!state.frozen && !state.stale) revise(edits.remove(a.ref, a.part))
        return
      case 'nudge':
        picker.nudge(a.dx, a.dy)
        return
      case 'undo':
        if (state.undoesEdit) return revise(edits.undo())
        picker.undo()
        return
      case 'redo':
        if (state.redoesEdit) return revise(edits.redo())
        picker.redo()
        return
      case 'clearSelection':
        if (state.stale) return
        clearFeedback()
        picker.clearSelection()
        return
      case 'parent':
        picker.parent(refs.el(state.activeRef ?? 0))
        return
      case 'child':
        picker.child(refs.el(state.activeRef ?? 0))
        return
      case 'freeze':
        if (state.awaiting) return captureMoment(true)
        state.interacting = false
        return freeze()
      case 'check':
        if (target) picker.toggle(target)
        return
      case 'focus':
        if (target) {
          if (!selected.some((s) => s.ref === a.ref)) {
            picker.focus(target)
            return
          }
          state.activeRef = a.ref
          picker.focus(target)
        }
        break
      case 'reference':
      case 'insert':
        clearFeedback()
        state.comment +=
          (state.comment ? (a.type === 'reference' ? ' ' : '\n') : '') +
          ('ref' in a ? '@' + a.ref + ' ' : a.value)
        if (!editor.hidden) ui.focusComment()
        break
      case 'purpose':
        refs.purpose(a.ref, a.value)
        selected = refs.subjects()
        break
      case 'highlight':
        picker.highlight(target || null)
        return
      case 'readFiles':
        if (state.mode !== 'edit' || state.readingFiles) return
        state.readingFiles = { id: a.id, panel: a.panel }
        return render()
      case 'attachFiles': {
        if (a.id !== state.readingFiles?.id) return
        state.readingFiles = undefined
        const { files = [], recordings = [] } = a.value ?? {}
        if (!files.length && !recordings.length) return render()
        clearFeedback()
        state.files = [...state.files, ...files].slice(0, MAX_FILES)
        const added = recordings.slice(0, roomForRecordings(state))
        state.recordings = [...state.recordings, ...added]
        void words.writeNew(added)
        break
      }
      case 'removeFile':
        clearFeedback()
        state.files = state.files.filter((_, i) => i !== a.index)
        break
      case 'removeAudio':
        clearFeedback()
        state.voiceError = undefined
        state.recordings = state.recordings.filter((_, i) => i !== a.index)
        break
      case 'words':
        clearFeedback()
        return words.edit(a.key, a.value)
      case 'writeWords':
        return words.write(state.recordings[a.index])
      case 'speech':
        return client.speech(a.value)
      case 'dockComment':
        docked = true
        canvas.focus({ preventScroll: true })
        if (!a.once) {
          preferences.commentInPanel = true
          state.status = t('app.commentDocked')
          render()
          await client.settings({ commentInPanel: true })
          return
        }
        break
      case 'comment':
        clearFeedback()
        state.comment = a.value
        break
      case 'footprint':
        if (a.value && state.bounds && !state.stale && state.shot !== 'off' && !shifted()) {
          const screen = (a.view ?? state.shot) === 'screen'
          footprint(screen ? viewport() : photos.crop, screen ? t('editor.viewport') : t('editor.detail'))
        } else footprint()
        return
      case 'layout':
        return place(a.value)
      case 'mode':
        state.mode = a.value
        clearFeedback(locateFeedback)
        footprint()
        if (a.value === 'list') await client.list()
        if (a.value === 'settings') Object.assign(preferences, await client.preferences())
        break
      case 'prefs':
      case 'shot': {
        const settings = a.type === 'shot' ? { shots: a.value } : a.value
        const written = client.settings(settings)
        // A save that follows at once must not send a picture that was just switched off.
        if (a.type === 'shot') written.catch(() => {})
        else await written
        Object.assign(preferences, settings)
        if (settings.commentInPanel === false) docked = false
        if (!live) return
        if (settings.accent) picker.highlight(null)
        if (a.type === 'shot') {
          const wasSaved = preservePictures
          if (state.retake) discardFrame()
          if (wasSaved) {
            photos.dispose()
            createPhotos()
            picker.invalidate()
          }
          preservePictures = false
          observation.observeTargets(state.frozen ? [] : picker.state.choices)
          protectedDraft = false
          maskLost = false
          state.paused = false
          state.status = ''
          footprint()
          if (wasSaved && !deferred && !state.frozen && lost()) return stale()
        }
        if (settings.shots && (a.type === 'shot' || (!editing && !photos.sensitive && !state.stale))) {
          if (a.type === 'prefs') {
            state.paused = (protectedDraft || state.paused) && settings.shots !== 'off'
            if (!state.paused && state.status === t('app.restored')) state.status = ''
          }
          explicit = a.type === 'shot'
          realigned = false
          state.shot = settings.shots
          const whole = state.shot === 'screen' || state.shot === 'pair'
          if (whole && earlier && !state.frozen && !photos.sensitive && observation.restless(viewport()))
            discardFrame()
          refreshImages({ reuse: true })
          // Choosing the mode it already has is how a person asks to try again.
          if (explicit && photos.failed) photos.retry()
        }
        render()
        await written
        break
      }
      case 'whole':
        state.whole = a.value
        footprint()
        refreshImages({ reuse: true })
        break
      case 'openPicture':
        footprint()
        photos.open(a.value)
        return
      case 'hotkeys':
        client.hotkeys()
        return
      case 'pair':
        await client.pair(a.value)
        preferences.paired = true
        done('app.connected')
        void client.sync().catch(() => {})
        break
      case 'retry':
        if (state.mode === 'edit') photos.retry()
        else {
          await client.sync()
          state.status = ''
          await client.list()
        }
        break
      case 'refresh':
        if (state.stale) reset()
        else {
          discardFrame()
          if (!picker.reflow()) return stale()
          selectionChanged()
        }
        return
      case 'inspectStyle':
      case 'resetStyles': {
        if (state.frozen || state.stale) return
        const ref = state.activeRef
        if (a.type === 'inspectStyle' && (a.ref !== ref || !selected.some((s) => s.ref === ref))) return
        if (!ref) return
        if (a.type === 'resetStyles') return revise(edits.remove(ref, 'styles'))
        const touched = 'property' in a ? edits.style(ref, { [a.property]: a.value }) : undefined
        if (!touched) {
          state.status = t('app.cssInvalid')
          break
        }
        if (touched.length && !picker.restyle(touched)) {
          picker.restyle(edits.cancel())
          state.status = t('app.editRefused')
          break
        }
        edits.settle()
        discardFrame()
        state.status = ''
        return selectionChanged()
      }
      case 'save':
        return save()
      case 'saveCopy':
        if (state.conflict) return save(true)
        return
      case 'copy':
      case 'copyNote': {
        if (a.type === 'copy' && !kept() && lost()) return stale()
        const value = 'id' in a ? markdown(await client.load(a.id)) : state.preview
        // The surface that was clicked has the focus and the gesture to write it.
        if (value && a.request) state.clipboard = { request: a.request, text: value }
        break
      }
      case 'copyFigma':
        return copyFigma(a.request)
      case 'copied': {
        const layers = state.clipboard?.html !== undefined
        state.clipboard = undefined
        if (a.ok && !layers) done('app.copied')
        else state.status = t(a.ok ? copied : 'app.copyFailed')
        break
      }
      case 'locateNote':
      case 'editNote': {
        const item = await client.load(a.id)
        if (!active() || item.page !== page) return
        if (a.type === 'locateNote') {
          locateNote(item)
          break
        }
        if (
          !untouched() &&
          (hasContent(state) || state.bounds || photos.edited || frames.length) &&
          !confirm(t('app.replace'))
        )
          return
        preservePictures = false
        forgetSeries()
        if (item.moments) {
          frames = loaded = momentsOf(item).map((moment) => ({ moment }))
          refs.startAt(nextRef(momentsOf(item)))
          void drawTiles()
        }
        reset()
        editing = item
        state.conflict = false
        state.recordings = recordingsOf(item)
        words.load(item.words)
        state.spoken = words.all
        state.files = item.files ?? []
        return open(frames[0]?.moment ?? firstOf(item), !!frames.length || !!item.pictures.length)
      }
      case 'resolveNote':
      case 'removeNote': {
        if (a.id === editing?.id) {
          state.status = t('app.finish')
          break
        }
        const item = await client.load(a.id)
        if (!active() || new URL(item.page).origin !== location.origin) return
        const shown = notes.find((n) => n.id === item.id)
        if (shown?.updated !== item.updated) {
          await client.list()
          state.status = t('app.outdated')
          break
        }
        if (a.type === 'removeNote') await client.remove(item.id, item.updated)
        else
          await client.save(
            {
              ...item,
              resolved: !item.resolved,
              updated: new Date(Math.max(Date.now(), Date.parse(item.updated) + 1)).toISOString(),
            },
            item.updated,
          )
        break
      }
      case 'discard':
        voice.finish(true)
        startOver()
        state.status = ''
        break
      case 'close':
        void persist()
        close()
        return
    }
    render()
    if (a.type === 'comment') persistSoon()
    else void persist()
  }
  function dispatch(a: EditorAction) {
    void apply(a).catch((err) => {
      if (!live) return
      state.status = err instanceof Error ? err.message : t('app.failed')
      render()
    })
  }
  function resized() {
    if (animation) {
      // The interrupted capture owns the studio until its last frame has unwound.
      deferredResize = true
      return
    }
    deferredResize = false
    if (!live || !started || state.busy || preservePictures) return
    clearTimeout(sizing)
    sizing = window.setTimeout(() => {
      sizing = 0
      if (!active() || !started) return
      if (photos.opened) {
        deferredResize = true
        return
      }
      if (state.frozen && !picker.reflow()) {
        state.status = t('app.resized')
        void freeze()
      } else if (!state.frozen) {
        const keep = photos.sensitive
        if (!keep) discardFrame()
        if (!reapply()) return stale()
        if (!picker.reflow() && (edits.visible ? lost() : !picker.sync())) return stale()
        selectionChanged(undefined, keep)
      }
      render()
    }, 190)
    render()
  }
  function changed(changes?: Iterable<Element> | 'moved') {
    if (!live) return
    if (page !== location.href) return move()
    if (!host.isConnected || host.parentElement?.matches('dialog:not([open])')) mount()
    if (!started) return
    picker.invalidate(changes)
    marks.changed(changes)
    shaper.place()
    recheck()
  }
  // A page can change without end. Checking a large selection must leave it most of the time.
  const pause = () => Math.min(2000, Math.max(200, 10 * checkTime))
  function recheck() {
    // A modal pin editor makes the page inert, so hit testing must wait for the studio to close.
    if (
      preservePictures ||
      photos.opened ||
      state.busy ||
      state.stale ||
      state.frozen ||
      checking ||
      sizing ||
      (!state.bounds && !awaited())
    )
      return
    checking = window.setTimeout(() => {
      checking = 0
      if (
        !active() ||
        preservePictures ||
        photos.opened ||
        state.stale ||
        state.frozen ||
        sizing ||
        state.busy
      )
        return
      shaper.release()
      if (picker.drawing || shaper.busy) return recheck()
      const start = performance.now()
      if (awaited()) {
        const { status } = state
        retrySelection()
        if (!deferred) {
          if (state.paused) state.status = t('app.restored')
          selectionChanged()
        } else if (status !== state.status) render()
      } else if (lost()) stale()
      checkTime = performance.now() - start
    }, pause())
  }
  const observation = observePage(
    host,
    changed,
    scope.signal,
    () => photos?.invalidate(),
    (container) => {
      image.scroll(container)
      if (!started || !live) return
      scrolled = true
      scrolledAt = performance.now()
      // A new scroll can overtake the retry. Only repeated drift without a scroll means a moving target.
      realigned = false
      if (state.bounds && !state.frozen && !state.stale && !preservePictures && !photos.opened)
        picker.follow()
      shaper.place()
      if (located.length) showLocated()
    },
  )
  const { signal } = scope
  const writable = () =>
    !!state.bounds &&
    !picker.drawing &&
    state.mode === 'edit' &&
    !editor.hidden &&
    !state.interacting &&
    !state.stale &&
    !state.busy
  function key(e: KeyboardEvent) {
    if (!live || !started || e.isComposing || e.defaultPrevented || photos.opened) return
    if (e.key === 'Escape') {
      e.preventDefault()
      if (state.voice) return voice.finish(true)
      if (animation) return animation.abort()
      if (state.busy || shaper.escape()) return
      if (state.mode !== 'edit') dispatch({ type: 'mode', value: 'edit' })
      else if (state.modifying) modify(false)
      else if (preservePictures || !picker.abort()) close()
      return
    }
    if (e.composedPath().includes(editor)) {
      // Nothing is typed in the field yet, so the page can still be scrolled.
      if (ui.untouched && /^Page(Up|Down)$/.test(e.key)) canvas.focus({ preventScroll: true })
      return
    }
    if (e.ctrlKey || e.metaKey) {
      const code = e.code
      if (code === 'KeyZ' || code === 'KeyY') {
        e.preventDefault()
        dispatch({ type: e.shiftKey || code === 'KeyY' ? 'redo' : 'undo' })
      } else if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault()
        dispatch({ type: 'save' })
      } else if (code === 'KeyV' && writable()) ui.focusComment()
    } else if (e.key === 'Tab' && state.modifying) {
      // The bar and the handles are one after another.
      if (e.composedPath().includes(surface.shape)) return
      e.preventDefault()
      shaper.focus()
    } else if (e.key === 'Tab' && !editor.hidden) {
      e.preventDefault()
      ui.focusComment()
    } else if (e.key.length === 1 && e.key !== ' ' && !e.altKey && writable()) {
      // The key itself lands in the field, which has the focus before the character is inserted.
      ui.focusComment()
    }
  }
  const timer = window.setInterval(() => {
    if (!chrome.runtime.id) close()
    else if (location.href !== page) move()
  }, 450)
  function refreshNotes() {
    if (active() && !document.hidden) void client.list().catch(() => {})
  }
  // Local writes already push updates. Only a paired server can change out of band.
  const updates = window.setInterval(() => {
    if (preferences.paired) refreshNotes()
  }, 5000)
  function dispose(leaving = false, carried = false) {
    if (storing && !carried) void persist()
    live = false
    endSteps()
    const pending = voice.destroy(leaving ? 'leave' : 'keep')
    if (pending && !carried) {
      const original = structuredClone(draft())
      const spoken = state.recordings
      const saved = pending.then(async (clip) => {
        if (clip) await journal.remember(home, { ...original, ...asRecordings([...spoken, clip]) })
      })
      finishing.set(home, saved)
      void saved.finally(() => finishing.delete(home))
    }
    scope.abort()
    host.style.removeProperty('opacity')
    words.destroy()
    clearInterval(timer)
    clearInterval(updates)
    clearTimeout(sizing)
    clearTimeout(checking)
    picker?.destroy()
    photos?.dispose()
    bitmap?.close()
    edits.clear()
    return pending
  }
  /** The note as it goes on at another address of the page. */
  function carried(): Series {
    let { at } = state
    if (!state.awaiting) {
      if (finished) stash(true)
      // A place without a picture yet is chosen again there.
      else if (frames[at]) frames = frames.with(at, { ...frames[at], moment: series(false)[at] })
      else at = frames.length
    }
    const { comment, files, recordings, conflict } = state
    return arrived({
      home,
      frames,
      loaded,
      editing,
      before,
      at,
      comment,
      files,
      recordings,
      words: words.all,
      conflict,
      lead,
    })
  }
  /** The way to the next moment leads through the address that the page has now. */
  function arrived(going: Series): Series {
    if (going.at < going.frames.length) return going
    const address: Step = { kind: 'address', value: safeUrl(location.href) }
    return { ...going, lead: { ...going.lead, steps: add(going.lead.steps ?? [], address) } }
  }
  function close(panelClosed = false, leaving = false) {
    if (!live) return
    dispose(leaving)
    const { placement, tool, interacting, mode } = state
    // The new version starts when no editor is open, so this one does not come back meanwhile.
    if (leaving && !workerIsOlder())
      client.leave({
        placement,
        tool,
        interacting,
        mode,
        collapsed: ui.collapsed,
        draft: journal.key(home) ?? previous?.draft,
      })
    else if (placement === 'panel' && !panelClosed) client.closePanel()
    ui.destroy()
    host.remove()
    end()
  }
  function move(retry = false) {
    if (!live || (!retry && page === location.href)) return
    const comment = started ? state.comment : borrowed
    // A page can change its address again before the note has arrived at the first one.
    const passing = started ? undefined : previous?.series
    // A note that is being saved is finished, whatever the answer.
    const series = passing ? arrived(passing) : started && frames.length && !saving ? carried() : undefined
    const spoken = dispose(false, !!series) ?? passing?.spoken
    footprint()
    still.hidden = canvas.hidden = true
    still.width = 0
    canvas.style.pointerEvents = 'auto'
    mount()
    navigate({
      placement: state.placement,
      tool: state.tool,
      interacting: true,
      mode: 'edit',
      notes,
      comment:
        series || editing || (state.busy && !state.frozen) || missingRefs(comment, []).length ? '' : comment,
      ...(series && { series: { ...series, spoken } }),
    })
  }
  /** Opens a note with several moments, or goes on to await the next. */
  async function resume({ at, comment, before, lead }: Partial<Series> & Pick<Series, 'at' | 'comment'>) {
    const { status } = state
    if (at < frames.length) await openMoment(at)
    else await awaitMoment(comment, { before, lead })
    if (!live) return
    state.status = status
    render()
    void drawTiles()
    void persist()
  }
  async function start(freezeNow: boolean, panelOpened?: boolean) {
    window.addEventListener('pagehide', () => close(false, true), { signal })
    if ('navigation' in window && window.navigation instanceof EventTarget)
      window.navigation.addEventListener('currententrychange', () => move(), { signal })
    if (!previous && state.placement === 'panel' && !panelOpened) {
      state.placement = 'float'
      state.status = t('app.panelFailed')
    }
    // Both surfaces must stop accepting input before awaiting the new draft.
    state.draftStatus = 'loading'
    if (previous) present(state)
    if (freezeNow) await freeze()
    if (!live) return
    const pending = finishing.get(page)
    if (pending) await pending
    if (!live) return
    const going = previous?.series
    const clip = await going?.spoken
    if (!live) return
    const saved = going
      ? { draft: undefined, failed: false }
      : await journal.read(page, continued).catch(() => undefined)
    if (!live) return
    if (page !== location.href) return move()
    mount()
    if (!saved) {
      // An unreadable draft may still exist. Never replace it with an empty one.
      state.draftStatus = 'unavailable'
      state.interacting = true
      still.hidden = canvas.hidden = true
      present(state)
      return
    }
    const { draft, failed } = saved
    if (!freezeNow) {
      bind(false)
      createPhotos()
    }
    if (draft) {
      borrowed = ''
      if (draft.editId) {
        try {
          const item = await client.load(draft.editId)
          if (!live) return
          if (page !== location.href) return move()
          if (item.page !== page) throw Error(t('app.copyDraft'))
          editing = item
          if (draft.editRevision && draft.editRevision !== editing.updated) {
            // A second reload must not silently adopt the remote revision.
            const same = !!draft.pictured && draft.pictured === print(item)
            editing = {
              ...editing,
              updated: draft.editRevision,
              ...(!same && { details: '', pictures: [], markup: undefined }),
            }
            state.conflict = true
            state.status =
              t('app.conflict') + (item.pictures.length && !same ? ' ' + t('app.copyWithoutShot') : '')
          }
          opened = firstOf(editing)
          preservePictures = draft.preservePictures !== false && !!editing.pictures.length
          const selectors = ({ subjects }: Pick<Note, 'subjects'>) =>
            subjects.map((s) => s.selector).join('\n')
          retargeted = selectors(draft.selection) !== selectors(item)
        } catch {
          if (!live) return
          state.status = t('app.copyDraft')
        }
      }
      // Restoring targets is not consent to capture a different page, especially
      // if the previous frame had masks. A new selection can start a clean draft.
      protectedDraft = !!(draft.restricted || draft.editId)
      maskLost = !!draft.masked
      if (draft.editId) state.shot = 'off'
      state.paused = (protectedDraft || !!draft.selection.bounds) && state.shot !== 'off'
      explicit = !!draft.editId
      state.comment = draft.comment
      const { audio, moreAudio } = draft.audio === undefined && !state.conflict ? (editing ?? {}) : draft
      state.recordings = recordingsOf({ audio: audio ?? undefined, moreAudio })
      words.load(draft.audio === undefined ? editing?.words : draft.words)
      // The page left before their last words, or the worker kept them for the draft.
      const saved = new Set(editing && clipsOf(editing).map(clipKey))
      const kept = clipsOf({ ...asRecordings(state.recordings), moments: draft.moments })
      void words.writeNew(kept.filter((clip) => !saved.has(clipKey(clip))))
      state.files = draft.files ?? (state.conflict ? undefined : editing?.files) ?? []
      if (!state.status && state.paused) state.status = t('app.restored')
      const moments = draft.moments ?? (editing?.moments && momentsOf(editing))
      if (moments) frames = moments.map((moment) => ({ moment }))
      else {
        edits.load(draft.edits ?? editing?.edits)
        restore(draft.selection)
      }
    } else state.comment = borrowed
    if (going) {
      ;({ home, frames, loaded, editing } = going)
      state.recordings = clip ? [...going.recordings, clip] : going.recordings
      words.adopt(going.words)
      const moments = going.frames.map(({ moment }) => moment)
      const unfinished = clipsOf({ ...asRecordings(going.recordings), moments }).filter(
        (clip) => going.words[clipKey(clip)]?.state === 'writing',
      )
      void words.writeNew(clip ? [...unfinished, clip] : unfinished)
      state.files = going.files
      state.conflict = going.conflict
    }
    state.spoken = words.all
    if (failed) state.status = t('app.draftFailed')
    if (page !== location.href) return move()
    mount()
    state.draftStatus = undefined
    selectionChanged()
    started = true
    if (frames.length)
      await resume(
        going ?? {
          at: draft?.at ?? 0,
          comment: draft?.comment ?? '',
          lead: draft?.steps && { steps: draft.steps },
        },
      )
    else if (preservePictures && editing) photos.restore(editing)
    if (!live) return
    if (!draft && !failed && !going) lastSaved = 'null'
    refreshNotes()
    if (!state.interacting) canvas.focus({ preventScroll: true })
    root.addEventListener(
      'keydown',
      (e) => {
        if (e instanceof KeyboardEvent) key(e)
      },
      { signal },
    )
    for (const event of [
      'keydown',
      'keyup',
      'beforeinput',
      'input',
      'change',
      'click',
      'pointerdown',
      'pointerup',
      'contextmenu',
      'wheel',
      'mousedown',
      'mouseup',
      'dblclick',
    ]) {
      root.addEventListener(event, (e) => e.stopPropagation(), { signal })
    }
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    canvas.addEventListener(
      'dblclick',
      (e) => {
        if (!modifiable() || state.tool !== 'comment' || e.ctrlKey || e.metaKey) return
        const spot = shaper.textAt([e.clientX, e.clientY])
        if ((spot && openText(spot, true)) || !state.modifying) return
        state.status = t('app.noText')
        render()
      },
      { signal },
    )
    const wheel = (e: WheelEvent) => {
      // Ctrl and the wheel zoom the page, which a selection does not survive.
      if (e.ctrlKey || state.frozen || picker.drawing) e.preventDefault()
      else scrollUnder(e, host, !host.closest('dialog'))
    }
    canvas.addEventListener('wheel', wheel, { signal, passive: false })
    for (const over of [surface.marks, surface.shape])
      over.addEventListener('wheel', wheel, { signal, passive: false })
    window.addEventListener('resize', resized, { signal })
    visualViewport?.addEventListener(
      'resize',
      () => {
        if (state.status === t('app.zoomed') && !pinched() && !state.frozen) photos.retry()
      },
      { signal },
    )
    window.addEventListener(
      'blur',
      () => {
        if (picker.drawing) picker.abort()
      },
      { signal },
    )

    // Popovers that answered the editor by opening again above it, as the menu of a password
    // manager does. Raising the editor over them once more would never end.
    const above = new WeakSet<HTMLElement>()
    let raised = -Infinity
    document.addEventListener(
      'toggle',
      (e) => {
        const other = e.target
        if (!(other instanceof HTMLElement) || other === host) return
        const modal = other.matches('dialog:modal')
        if (modal || other.matches(':popover-open')) {
          // Closing and opening in one step comes as a change from open to open.
          if (!modal && e.oldState === 'open' && performance.now() - raised < 1000) above.add(other)
          if (!above.has(other)) {
            raised = performance.now()
            host.hidePopover()
            mount()
          }
          changed([other])
        }
      },
      { signal, capture: true },
    )
    observation.start()
    if (arriving) {
      // Much can have come since the first look at the page.
      changed()
      window.addEventListener('load', () => changed(), { signal })
    }
    if (freezing && !state.frozen) dispatch({ type: 'freeze' })
    else if (previous && previous.mode !== 'edit') dispatch({ type: 'mode', value: previous.mode })
  }
  return {
    start,
    close,
    dispatch,
    addElement(element: unknown) {
      if (animation) return 'capturing'
      if (!started || !active() || canvas.inert || state.mode !== 'edit' || picker.drawing || shaper.busy)
        return 'unavailable'
      if (!(element instanceof Element) || !element.isConnected || element.ownerDocument !== document)
        return 'invalid'
      return picker.add(element)
    },
    get surface() {
      return state.placement === 'panel' ? ('panel' as const) : ('page' as const)
    },
    updateNotes(rows: Listing[], shortcuts: BrowserShortcuts, local?: ListSource) {
      const unchanged = (Object.keys(shortcuts) as (keyof BrowserShortcuts)[]).every(
        (key) => shortcuts[key] === preferences[key],
      )
      if (unchanged && state.localList === local && JSON.stringify(notes) === JSON.stringify(rows)) return
      state.localList = local
      Object.assign(preferences, shortcuts)
      notes = rows
      state.openCount = openCount()
      if (started && live) render()
    },
    activate(frozen: boolean) {
      if (!started) freezing ||= frozen
      if (!started || !live || state.busy) return
      if (photos.opened) {
        photos.close()
        return
      }
      if (frozen) dispatch({ type: 'freeze' })
      else if (!state.paused && state.shot !== 'off' && state.bounds && photos.failed) photos.retry()
      else close()
    },
    detached() {
      if (state.placement === 'panel') close(true)
    },
  }
}
