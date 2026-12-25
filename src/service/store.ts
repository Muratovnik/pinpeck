import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import {
  entry as toEntry,
  withSmaller,
  type Note,
  type Entry,
  type Markup,
  type Smaller,
  type Source,
  type Subject,
} from '#src/model/note.ts'
import { editLines, type Edit } from '#src/model/edits.ts'
import { sameBox, type Box } from '#src/model/geometry.ts'
import { audioType, MAX_AUDIO_BYTES, MAX_RECORDINGS, recordingsOf, type AudioClip } from '#src/model/audio.ts'
import { clipsOf, MAX_WORDS, spokenIn, wordsOf, type Words } from '#src/model/words.ts'
import { MAX_MOMENTS } from '#src/model/moments.ts'
import { imageType, MAX_FILE_BYTES, MAX_FILES, MAX_LAYERS_TEXT } from '#src/model/files.ts'

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
export const page = z
  .string()
  .max(16384)
  .pipe(z.url({ protocol: /^https?$/ }))
export const project = page.refine(
  (value) => URL.parse(value)?.origin === value,
  'Use the exact origin including scheme and port, without a trailing slash',
)
export const updated = z.iso.datetime({ precision: 3 }).refine((v) => new Date(v).toISOString() === v)
export const view = z.enum(['close', 'screen'])
const box = z.strictObject({
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
})
const dimension = z.int().positive()
const audio = z
  .strictObject({
    mimeType: z.enum(['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/webm']),
    data: z.string().max(4 * Math.ceil(MAX_AUDIO_BYTES / 3)),
  })
  .refine(({ mimeType, data }) => {
    const bytes = Buffer.from(data, 'base64')
    return audioType(bytes) === mimeType && bytes.toString('base64') === data
  })
const moreAudio = z
  .array(audio)
  .min(1)
  .max(MAX_RECORDINGS - 1)
const attachedPicture = z
  .strictObject({
    name: z.string().max(120),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    data: z.string().max(4 * Math.ceil(MAX_FILE_BYTES / 3)),
    width: dimension,
    height: dimension,
  })
  .refine(({ mimeType, data }) => {
    const bytes = Buffer.from(data, 'base64')
    return (
      bytes.length <= MAX_FILE_BYTES && imageType(bytes) === mimeType && bytes.toString('base64') === data
    )
  })
const attachedLayers = z
  .strictObject({
    name: z.string().min(1).max(120),
    layers: z.string().min(1).max(MAX_LAYERS_TEXT),
    count: dimension,
    total: dimension,
  })
  .refine(({ count, total }) => count <= total)
const file = z.union([attachedPicture, attachedLayers])
const imageUrl = z.string().refine((value) => {
  const prefix = /^data:image\/(png|jpeg|webp);base64,/.exec(value)?.[0]
  if (!prefix) return false
  const data = value.slice(prefix.length)
  return !!data && Buffer.from(data, 'base64').toString('base64') === data
})
const pngPrefix = 'data:image/png;base64,'
const pngHeader = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
function matchesPng(url: string, width: number, height: number) {
  const header = Buffer.from(url.slice(pngPrefix.length, pngPrefix.length + 44), 'base64')
  return (
    header.length === 33 &&
    header.subarray(0, 16).equals(pngHeader) &&
    header.readUInt32BE(16) === width &&
    header.readUInt32BE(20) === height
  )
}
const picture = z
  .strictObject({
    view,
    width: dimension,
    height: dimension,
    url: imageUrl,
  })
  .refine(({ url, width, height }) => !url.startsWith(pngPrefix) || matchesPng(url, width, height))
const frame = z.strictObject({
  view,
  area: box.extend({ w: z.number().positive(), h: z.number().positive() }),
  background: imageUrl.startsWith(pngPrefix).optional(),
})
const pin = z
  .strictObject({
    number: z.int().positive(),
    x: z.number(),
    y: z.number(),
    scope: view.or(z.literal('both')),
    text: z.string(),
    audio: audio.optional(),
    moreAudio: moreAudio.optional(),
  })
  .refine((pin) => !!pin.text.trim() || !!pin.audio)
const markup = z.strictObject({
  independentViews: z.literal(true).optional(),
  frames: z.array(frame).min(1).max(2),
  pins: z.array(pin),
  baseDetails: z.string(),
})

function validMarkup({ markup, pictures }: Pick<Note, 'markup' | 'pictures'>) {
  if (!markup) return true
  const { frames, pins } = markup
  if (frames.length !== pictures.length) return false
  for (const { view, width, height } of pictures) {
    const frame = frames.find((f) => f.view === view)
    if (!frame || (frame.background && !matchesPng(frame.background, width, height))) return false
  }
  const numbers = new Set<number>()
  for (const { number, scope, x, y } of pins) {
    if (numbers.has(number)) return false
    numbers.add(number)
    if (
      scope === 'both'
        ? frames.length !== 2 || markup.independentViews
        : !frames.some((f) => f.view === scope)
    )
      return false
    for (const { view, area } of frames) {
      if (scope !== 'both' && scope !== view) continue
      if (x < area.x || y < area.y || x >= area.x + area.w || y >= area.y + area.h) return false
    }
  }
  return frames.every(
    ({ view, background }) => !!background === pins.some((p) => p.scope === 'both' || p.scope === view),
  )
}
const source = z.strictObject({
  html: z.string().max(8192),
  parent: z.string().max(8192).optional(),
  testId: z.string().max(80).optional(),
  inside: z.array(z.string().max(8192)).min(1).max(5).optional(),
  files: z.array(z.string().max(200)).min(1).max(5).optional(),
})
const hashes = z.array(z.int().nonnegative()).max(100)
const mark = z.strictObject({
  key: z.int().nonnegative().optional(),
  hint: z.int().nonnegative().optional(),
  text: z.int().nonnegative(),
  names: hashes,
  forms: hashes,
  values: hashes,
  shared: hashes,
  others: hashes,
  twins: z.int().nonnegative().optional(),
  look: z.int().nonnegative().optional(),
  cell: z
    .strictObject({
      peers: z.int().nonnegative(),
      text: z.int().nonnegative().optional(),
      look: z.int().nonnegative().optional(),
    })
    .optional(),
  up: z.int().nonnegative(),
  get outer() {
    return mark.optional()
  },
})
const place = z.int().nonnegative()
const edit = z.strictObject({
  ref: z.int().positive(),
  texts: z
    .array(z.strictObject({ part: place, from: z.string().max(4000).optional(), to: z.string().max(4000) }))
    .min(1)
    .max(50)
    .optional(),
  styles: z.record(z.string().max(40), z.string().max(100)).optional(),
  move: z
    .strictObject({
      from: place,
      to: place,
      total: dimension,
      side: z.enum(['before', 'after']),
      neighbour: z.strictObject({
        tag: z.string(),
        label: z.string(),
        selector: z.string(),
        html: z.string().max(8192),
      }),
    })
    .optional(),
})
const subject = z.strictObject({
  ref: z.int(),
  label: z.string(),
  tag: z.string(),
  selector: z.string(),
  box,
  pin: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  purpose: z.enum(['change', 'sample', 'keep']),
  parent: z.int().optional(),
  path: z.string().optional(),
  source: source.optional(),
  css: z.record(z.string(), z.string()).optional(),
  covered: z.literal(true).optional(),
  mark: mark.optional(),
})
const shown = z.strictObject({
  title: z.string(),
  comment: z.string(),
  bounds: box,
  subjects: z.array(subject),
  place: z.strictObject({ selector: z.string(), source }).optional(),
  edits: z.array(edit).min(1).max(200).optional(),
  viewport: box,
  details: z.string(),
  pictures: z.array(picture).max(2),
  markup: markup.optional(),
})
const oncePerView = ({ pictures }: Pick<Note, 'pictures'>) =>
  new Set(pictures.map((p) => p.view)).size === pictures.length
const short = z.string().max(400)
const step = z.strictObject({
  kind: z.enum(['click', 'input', 'key', 'address']),
  tag: short.optional(),
  label: short.optional(),
  selector: z.string().optional(),
  box: box.optional(),
  value: z.string().max(16384).optional(),
  times: dimension.optional(),
})
const shift = z.tuple([z.number(), z.number()])
const change = z.strictObject({
  what: z.enum(['appeared', 'gone', 'changed']),
  ref: z.int().optional(),
  tag: short,
  label: short,
  selector: z.string(),
  box,
  moved: shift.optional(),
  resized: shift.optional(),
  text: z.strictObject({ from: short, to: short }).optional(),
  attributes: z.string().optional(),
  more: dimension.optional(),
})
const moment = shown
  .extend({
    page: page.optional(),
    steps: z.array(step).max(100).optional(),
    changes: z.array(change).max(100).optional(),
    unlisted: dimension.optional(),
  })
  .refine(oncePerView)
  .refine(validMarkup)
export const noteSchema = shown
  .extend({
    id,
    page,
    created: updated,
    updated,
    audio: audio.optional(),
    moreAudio: moreAudio.optional(),
    files: z.array(file).min(1).max(MAX_FILES).optional(),
    moments: z
      .array(moment)
      .min(1)
      .max(MAX_MOMENTS - 1)
      .optional(),
    words: z.record(z.string().max(40), z.string().min(1).max(MAX_WORDS)).optional(),
    resolved: z.boolean(),
    // Only an agent writes it. An editor sends it back, without the text once it has served.
    reply: z.strictObject({ text: z.string(), at: updated }).optional(),
  })
  .refine((n) => n.created <= n.updated)
  .refine(oncePerView)
  .refine(validMarkup)

export const smaller = z.strictObject({
  images: z
    .array(
      z.strictObject({
        view,
        part: z.enum(['picture', 'background']),
        url: imageUrl,
        moment: z.int().nonnegative().optional(),
      }),
    )
    .max(4 * MAX_MOMENTS),
})

export class Failure extends Error {
  readonly status: number
  constructor(status: number) {
    super(
      (
        {
          400: 'Invalid request',
          401: 'Unauthorized',
          403: 'Forbidden',
          404: 'Note not found',
          409: 'Revision conflict',
          413: 'Note too large',
        } as Record<number, string>
      )[status],
    )
    this.status = status
  }
}

// The database holds notes in this layout, so it stays. The entry has the fields that every service
// reads. One that came later is in a table beside it: a service that does not know the table leaves
// it alone, while it would refuse the note with an unknown field.
function splitSources(note: Note) {
  const sources = note.subjects.map(({ source }) => {
    if (!source) return null
    const { inside: _, files: __, ...known } = source
    return known
  })
  return {
    subjects: note.subjects.map(({ source: _, mark: __, covered, ...subject }) => ({
      ...subject,
      ...(covered && { label: subject.tag }),
    })),
    sources: sources.some(Boolean) ? JSON.stringify(sources) : undefined,
    context: splitContext(note),
  }
}

// The note can change without this row, so the row says what it belongs to. The label of a covered
// element is here too, and the entry has the tag instead: nothing that reads only the entry shows it.
type SavedContext = {
  subjects: (Pick<Subject, 'ref' | 'selector' | 'mark'> &
    Pick<Source, 'inside' | 'files'> & { covered?: string })[]
  place?: { bounds: Box; place: Note['place'] }
}
function splitContext({ subjects, place, bounds }: Note) {
  const found = subjects.flatMap(
    ({ ref, selector, label, covered, mark, source: { inside, files } = { html: '' } }) =>
      inside || files || covered || mark
        ? [{ ref, selector, inside, files, covered: covered && label, mark }]
        : [],
  )
  if (!found.length && !place) return
  const context: SavedContext = { subjects: found, ...(place && { place: { bounds, place } }) }
  return JSON.stringify(context)
}

// The first recording of a note is in the table `audio`, and that of a pin is in the markup. The
// others are in a row of their own, which a change of the first ones leaves alone.
type SavedRecordings = { note?: AudioClip[]; pins?: Record<number, AudioClip[]> }
function splitRecordings({ moreAudio, markup }: Note) {
  const pins = (markup?.pins ?? []).flatMap(({ number, moreAudio }) =>
    moreAudio ? [[number, moreAudio]] : [],
  )
  return {
    more:
      moreAudio || pins.length
        ? JSON.stringify({ note: moreAudio, pins: Object.fromEntries(pins) } satisfies SavedRecordings)
        : undefined,
    layer:
      markup &&
      JSON.stringify({
        ...markup,
        pins: markup.pins.map(({ moreAudio: _, ...pin }) => pin),
      } satisfies Markup),
  }
}
function withRecordings(note: Omit<Note, 'pictures'>, saved: unknown) {
  if (!saved) return
  const { note: moreAudio, pins = {} } = JSON.parse(String(saved)) as SavedRecordings
  if (moreAudio) note.moreAudio = moreAudio
  for (const pin of note.markup?.pins ?? []) if (pins[pin.number]) pin.moreAudio = pins[pin.number]
}

/** `spoken` is for a list, which reads no recordings to find their texts by. */
type SavedWords = { texts: Words; spoken: string }
function splitWords(note: Note) {
  const texts = wordsOf(clipsOf(note), note.words)
  if (!texts) return
  return JSON.stringify({ texts, spoken: spokenIn(recordingsOf(note), texts) } satisfies SavedWords)
}

function readEntry({ entry, sources }: Record<string, unknown>): Entry {
  const note = JSON.parse(String(entry)) as Entry
  if (!sources) return note
  const found = JSON.parse(String(sources)) as (Source | null)[]
  return {
    ...note,
    subjects: note.subjects.map((subject, i) => (found[i] ? { ...subject, source: found[i] } : subject)),
  }
}

/** Whether the details still have the lines of these edits. They can change without the edits. */
function listed(edits: Edit[], details: string) {
  const lines = details.split('\n')
  return editLines(edits).every((line) => lines.includes(line))
}

function withContext<T extends Pick<Note, 'subjects' | 'bounds'>>(note: T, saved: unknown) {
  if (!saved) return note
  const { subjects, place } = JSON.parse(String(saved)) as SavedContext
  return {
    ...note,
    subjects: note.subjects.map(({ source, ...subject }) => {
      const found = subjects.find(({ ref, selector }) => ref === subject.ref && selector === subject.selector)
      const { inside, files, covered, mark } = found ?? {}
      return {
        ...subject,
        ...(source && { source: { ...source, ...(inside && { inside }), ...(files && { files }) } }),
        ...(covered !== undefined && { label: covered, covered: true as const }),
        ...(mark && { mark }),
      }
    }),
    ...(place && !note.subjects.length && sameBox(place.bounds, note.bounds) && { place: place.place }),
  }
}

// What a list says about attachments, without reading them.
const attached = `(SELECT count(*) FROM audio WHERE id=notes.id) +
    coalesce((SELECT json_array_length(more,'$.note') FROM recordings WHERE id=notes.id), 0) AS audioCount,
  (SELECT json_array_length(files) FROM files WHERE id=notes.id) AS fileCount,
  (SELECT json_array_length(moments) FROM moments WHERE id=notes.id) AS laterCount,
  (SELECT json_extract(words,'$.spoken') FROM words WHERE id=notes.id) AS spoken,
  (SELECT reply FROM replies WHERE id=notes.id) AS reply`
// What the user asked for, with the texts of the pins in the details. An answer that the user has not
// seen outlives a change of it.
const task = `fingerprint(json_extract(entry,'$.comment'), json_extract(entry,'$.details'),
  (SELECT sum(size) FROM (SELECT octet_length(clip) AS size FROM audio WHERE id=notes.id
    UNION ALL SELECT octet_length(more) FROM recordings WHERE id=notes.id)),
  (SELECT octet_length(files) FROM files WHERE id=notes.id),
  (SELECT fingerprint(json_group_array(json_remove(moment.value,'$.pictures','$.markup')))
    FROM moments AS later, json_each(later.moments) AS moment WHERE later.id=notes.id HAVING count(*)),
  (SELECT json_extract(words,'$.texts') FROM words WHERE id=notes.id))`
const replied = `EXISTS(SELECT 1 FROM replies WHERE id=notes.id AND answered=${task}) AS replied`
// Later moments and texts count only in a note that has them. The database holds fingerprints from
// before there were any, and they still match.
function fingerprint(...parts: unknown[]) {
  while (parts.length > 4 && parts.at(-1) === null) parts.pop()
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
const attachments = ({ audioCount, fileCount, laterCount, spoken, reply }: Record<string, unknown>) => ({
  ...(audioCount ? { hasAudio: true } : {}),
  ...(Number(audioCount) > 1 ? { audioCount: Number(audioCount) } : {}),
  ...(fileCount ? { fileCount: Number(fileCount) } : {}),
  ...(laterCount ? { momentCount: Number(laterCount) + 1 } : {}),
  ...(spoken ? { spoken: String(spoken) } : {}),
  ...(reply ? { reply: JSON.parse(String(reply)) as Note['reply'] } : {}),
})

// SQLite knows the lengths without reading the pictures. After any change they differ.
const pictured =
  'octet_length(pictures) + coalesce(octet_length(layer), 0) + coalesce(octet_length(moments), 0)'

const SQLITE_BUSY = 5

function fits({ view, part, url, moment }: Smaller, note: Pick<Note, 'pictures' | 'markup' | 'moments'>) {
  const { pictures, markup } = (moment === undefined ? note : note.moments?.[moment]) ?? { pictures: [] }
  const picture = pictures.find((p) => p.view === view)
  const before =
    part === 'picture' ? picture?.url : markup?.frames.find((frame) => frame.view === view)?.background
  return (
    !!picture &&
    !!before?.startsWith(pngPrefix) &&
    url.length < before.length &&
    (matchesPng(url, picture.width, picture.height) ||
      (part === 'picture' && url.startsWith('data:image/webp;')))
  )
}

export type Guard = Pick<Note, 'id' | 'updated'> & { project: string; page?: string }
type Revision = { id: string; updated: string }
export class Store {
  db: DatabaseSync
  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.function('fingerprint', { deterministic: true, varargs: true }, fingerprint)
    this.db.exec(`
      PRAGMA busy_timeout=5000;
      PRAGMA journal_mode=WAL;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS notes(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,
        project TEXT, page TEXT, updated TEXT NOT NULL, resolved INTEGER,
        entry TEXT, pictures TEXT
      );
      CREATE INDEX IF NOT EXISTS by_project ON notes(project,seq);
      CREATE INDEX IF NOT EXISTS by_page ON notes(page);
      CREATE TABLE IF NOT EXISTS audio(id TEXT PRIMARY KEY, clip TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS markup(id TEXT PRIMARY KEY, layer TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS invalidate_markup AFTER INSERT ON notes
      BEGIN DELETE FROM markup WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, sources TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS invalidate_sources AFTER INSERT ON notes
      BEGIN DELETE FROM sources WHERE id=NEW.id; END;
      CREATE TRIGGER IF NOT EXISTS delete_audio AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM audio WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS recordings(id TEXT PRIMARY KEY, more TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_recordings AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM recordings WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, files TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_files AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM files WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS moments(id TEXT PRIMARY KEY, moments TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_moments AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM moments WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS edits(id TEXT PRIMARY KEY, edits TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_edits AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM edits WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS words(id TEXT PRIMARY KEY, words TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_words AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM words WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS context(id TEXT PRIMARY KEY, context TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_context AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM context WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS replies(id TEXT PRIMARY KEY, reply TEXT NOT NULL, answered TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_reply AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM replies WHERE id=NEW.id; END;
      CREATE TABLE IF NOT EXISTS packed(id TEXT PRIMARY KEY, size INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS delete_packed AFTER INSERT ON notes WHEN NEW.entry IS NULL
      BEGIN DELETE FROM packed WHERE id=NEW.id; END;
    `)
  }

  get(key: string, project?: string): Note {
    const row = this.db
      .prepare(
        'SELECT notes.*, clip, more, layer, sources, files, moments, edits, words, context, reply FROM notes LEFT JOIN audio USING(id) LEFT JOIN recordings USING(id) LEFT JOIN markup USING(id) LEFT JOIN sources USING(id) LEFT JOIN files USING(id) LEFT JOIN moments USING(id) LEFT JOIN edits USING(id) LEFT JOIN words USING(id) LEFT JOIN context USING(id) LEFT JOIN replies USING(id) WHERE id=?',
      )
      .get(key)
    if (!row?.entry || (project && row.project !== project)) throw new Failure(404)
    const {
      views,
      pending: _,
      hasAudio: __,
      audioCount: ___,
      fileCount: ____,
      momentCount: _____,
      spoken: ______,
      ...entry
    } = readEntry(row)
    const note: Omit<Note, 'pictures'> = entry
    if (row.clip) note.audio = JSON.parse(String(row.clip))
    if (row.files) note.files = JSON.parse(String(row.files))
    if (row.moments) note.moments = JSON.parse(String(row.moments))
    if (row.edits) {
      const edits = JSON.parse(String(row.edits)) as Edit[]
      if (listed(edits, note.details)) note.edits = edits
    }
    if (row.layer) note.markup = JSON.parse(String(row.layer))
    withRecordings(note, row.more)
    // The recordings can change without this row, so it can have texts of old ones.
    const texts = row.words && (JSON.parse(String(row.words)) as SavedWords).texts
    const words = texts && wordsOf(clipsOf(note), texts)
    if (words) note.words = words
    if (row.reply) note.reply = JSON.parse(String(row.reply))
    return withContext({ ...note, pictures: JSON.parse(String(row.pictures)) }, row.context)
  }

  entries(url: string): Entry[] {
    return this.db
      .prepare(
        `SELECT entry, ${attached}, sources, context FROM notes LEFT JOIN sources USING(id) LEFT JOIN context USING(id) WHERE page=? AND entry IS NOT NULL ORDER BY seq DESC`,
      )
      .all(url)
      .map((row) => ({ ...withContext(readEntry(row), row.context), ...attachments(row) }))
  }

  summaries(origin: string) {
    return this.db
      .prepare(`SELECT id,page,updated,resolved,
        ${attached},
        json_extract(entry,'$.title') AS title, json_extract(entry,'$.comment') AS comment,
        json_extract(entry,'$.views') AS views, coalesce(json_extract(entry,'$.subjects[0].label'),'') AS label
        FROM notes WHERE project=? AND entry IS NOT NULL ORDER BY seq DESC`)
      .all(origin)
      .map(({ audioCount, fileCount, laterCount, spoken, reply, ...row }) => ({
        ...row,
        ...attachments({ audioCount, fileCount, laterCount, spoken, reply }),
        resolved: !!row.resolved,
        views: JSON.parse(String(row.views)),
      }))
  }

  known(project: string) {
    return !!this.db.prepare('SELECT 1 FROM notes WHERE project=? LIMIT 1').get(project)
  }

  /** Sites on this computer with open notes. Other sites the user visits stay private. */
  localProjects() {
    return this.db
      .prepare('SELECT DISTINCT project FROM notes WHERE resolved=0')
      .all()
      .map(({ project }) => String(project))
      .filter((project) => /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|$)/.test(project))
  }

  // Replacing a row gives every accepted change a new durable cursor.
  list(
    project: string,
    after: number,
    limit: number,
    status: 'open' | 'resolved' | 'all' | 'changes',
    url?: string,
  ) {
    const filter =
      status === 'changes'
        ? ''
        : status === 'all'
          ? ' AND entry IS NOT NULL'
          : status === 'open'
            ? ' AND resolved=0'
            : ' AND resolved=1'
    const rows = this.db
      .prepare(`SELECT seq,id,page,updated,entry IS NULL AS deleted,
      ${attached}, ${replied},
      substr(json_extract(entry,'$.comment'),1,500) AS comment,
      length(json_extract(entry,'$.comment'))>500 AS truncated, resolved, json_extract(entry,'$.views') AS views
      FROM notes WHERE project=? AND seq>? AND (? IS NULL OR page=?) ${filter} ORDER BY seq LIMIT ?`)
      .all(project, after, url ?? null, url ?? null, limit + 1)
    const items = rows.slice(0, limit).map(({ reply: _, spoken, ...r }) => ({
      id: r.id,
      page: r.page,
      updated: r.updated,
      deleted: !!r.deleted,
      ...attachments(r),
      ...(r.replied ? { replied: true } : {}),
      ...(r.deleted
        ? {}
        : {
            resolved: !!r.resolved,
            comment: r.comment,
            ...(spoken ? { transcript: String(spoken).slice(0, 500) } : {}),
            ...((r.truncated || String(spoken ?? '').length > 500) && { truncated: true }),
            views: JSON.parse(String(r.views)),
          }),
    }))
    return { items, cursor: Number(rows[items.length - 1]?.seq ?? after), more: rows.length > limit }
  }

  /** Notes with pictures that nobody has tried to compress as they are now. */
  unpacked() {
    return this.db
      .prepare(
        `SELECT id, updated FROM notes LEFT JOIN markup USING(id) LEFT JOIN moments USING(id)
          LEFT JOIN packed USING(id)
        WHERE (octet_length(pictures) > 2 OR moments IS NOT NULL) AND size IS NOT ${pictured} ORDER BY seq DESC LIMIT 50`,
      )
      .all()
  }

  /**
   * Puts smaller files of the same pictures in place, or notes that there are none. The note does
   * not change for anybody: an insert would move its cursor and run the triggers.
   */
  pack({ id, updated }: Revision, images: Smaller[]): Revision {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const row = this.db
        .prepare(
          'SELECT updated, entry, pictures, layer, moments FROM notes LEFT JOIN markup USING(id) LEFT JOIN moments USING(id) WHERE id=?',
        )
        .get(id)
      if (!row?.entry) throw new Failure(404)
      if (row.updated !== updated) throw new Failure(409)
      if (images.length) {
        const old: Pick<Note, 'pictures' | 'markup' | 'moments'> = {
          pictures: JSON.parse(String(row.pictures)),
          markup: row.layer ? JSON.parse(String(row.layer)) : undefined,
          moments: row.moments ? JSON.parse(String(row.moments)) : undefined,
        }
        if (!images.every((image) => fits(image, old))) throw new Failure(400)
        const { pictures, markup, moments } = withSmaller(old, images)
        this.db.prepare('UPDATE notes SET pictures=? WHERE id=?').run(JSON.stringify(pictures), id)
        if (markup) this.db.prepare('UPDATE markup SET layer=? WHERE id=?').run(JSON.stringify(markup), id)
        if (moments)
          this.db.prepare('UPDATE moments SET moments=? WHERE id=?').run(JSON.stringify(moments), id)
      }
      this.db
        .prepare(
          `INSERT OR REPLACE INTO packed SELECT id, ${pictured} FROM notes LEFT JOIN markup USING(id) LEFT JOIN moments USING(id) WHERE id=?`,
        )
        .run(id)
      this.db.exec('COMMIT')
      return { id, updated }
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /**
   * An answer to the user. The note itself stays as it is, so an open edit of it gets no conflict.
   */
  reply({ id, project, updated }: Guard, text: string): Revision {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const current = this.get(id, project)
      if (current.updated !== updated) throw new Failure(409)
      this.answer(id, text)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return { id, updated }
  }
  private answer(id: string, text: string) {
    const reply = JSON.stringify({ text, at: new Date().toISOString() })
    this.db
      .prepare(`INSERT OR REPLACE INTO replies SELECT id, ?, ${task} FROM notes WHERE id=?`)
      .run(reply, id)
  }

  // Replaced pages stay in the write-ahead log until it is copied back and emptied.
  private emptyLog() {
    return this.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy === 0
  }

  // VACUUM rebuilds the file in one transaction, so a failure leaves the old contents intact.
  compact() {
    try {
      this.db.exec('VACUUM')
    } catch (error) {
      if ((error as { errcode?: number }).errcode === SQLITE_BUSY) return false
      throw error
    }
    return this.emptyLog()
  }

  save(
    revision: Revision & { ifMatch?: string },
    note?: Note,
    action?: { guard: Guard; resolved?: boolean; reply?: string },
  ): Revision {
    let replaced = false
    let saved: Revision
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const { id, ifMatch } = revision
      let { updated } = revision
      const old = this.db.prepare('SELECT * FROM notes WHERE id=?').get(id)
      if (action) {
        const { guard, resolved } = action
        const current = this.get(id, guard.project)
        if (guard.page !== undefined && current.page !== guard.page) throw new Failure(409)
        if (current.updated !== guard.updated) {
          // A repeated call whose first answer was lost has nothing left to do.
          const answered = !action.reply || current.reply?.text === action.reply
          if (current.resolved !== resolved || !answered) throw new Failure(409)
          this.db.exec('COMMIT')
          return { id, updated: current.updated }
        }
        updated = new Date(Math.max(Date.now(), Date.parse(current.updated) + 1)).toISOString()
        if (resolved !== undefined) note = { ...current, resolved, updated }
      }
      const { subjects = [], sources, context } = note ? splitSources(note) : {}
      const metadata = note
        ? JSON.stringify(
            toEntry({
              ...note,
              subjects,
              audio: undefined,
              moreAudio: undefined,
              files: undefined,
              moments: undefined,
              words: undefined,
              reply: undefined,
            }),
          )
        : null
      const images = note ? JSON.stringify(note.pictures) : null
      const { more, layer } = note ? splitRecordings(note) : {}
      const json = (value: object | undefined) => value && JSON.stringify(value)
      // The tables beside the entry, with their column.
      const beside = [
        ['audio', 'clip', json(note?.audio)],
        ['recordings', 'more', more],
        ['files', 'files', json(note?.files)],
        ['moments', 'moments', json(note?.moments)],
        ['edits', 'edits', json(note?.edits)],
        ['words', 'words', note && splitWords(note)],
        ['context', 'context', context],
      ] as const
      // Another browser can have compressed the pictures since the first attempt.
      const packed = !!this.db.prepare('SELECT 1 FROM packed WHERE id=?').get(id)
      const { layer: drawn } = this.db.prepare('SELECT layer FROM markup WHERE id=?').get(id) ?? {}
      if (
        old &&
        old.updated === updated &&
        old.entry === metadata &&
        (packed || (old.pictures === images && drawn === layer)) &&
        this.db.prepare('SELECT sources FROM sources WHERE id=?').get(id)?.sources === sources &&
        beside.every(
          ([table, column, value]) =>
            (packed && table === 'moments') ||
            this.db.prepare(`SELECT ${column} AS value FROM ${table} WHERE id=?`).get(id)?.value === value,
        )
      ) {
        this.db.exec('COMMIT')
        return { id, updated }
      }
      if (ifMatch !== undefined && (!old?.entry || old.updated !== ifMatch)) throw new Failure(409)
      if (
        old &&
        (String(old.updated) >= updated ||
          (note &&
            (!old.entry || old.page !== note.page || JSON.parse(String(old.entry)).created !== note.created)))
      )
        throw new Failure(409)
      this.db
        .prepare(
          'INSERT OR REPLACE INTO notes(id,project,page,updated,resolved,entry,pictures) VALUES(?,?,?,?,?,?,?)',
        )
        .run(
          id,
          note ? new URL(note.page).origin : (old?.project ?? null),
          note?.page ?? old?.page ?? null,
          updated,
          note ? Number(note.resolved) : null,
          metadata,
          images,
        )
      for (const [table, , value] of note ? beside : [])
        if (value) this.db.prepare(`INSERT OR REPLACE INTO ${table} VALUES(?,?)`).run(id, value)
        else this.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id)
      if (note && action?.reply) this.answer(id, action.reply)
      else if (note?.reply && !note.reply.text)
        this.db
          .prepare("DELETE FROM replies WHERE id=? AND json_extract(reply,'$.at')=?")
          .run(id, note.reply.at)
      if (layer) this.db.prepare('INSERT INTO markup VALUES(?,?)').run(id, layer)
      if (sources) this.db.prepare('INSERT INTO sources VALUES(?,?)').run(id, sources)
      this.db.exec('COMMIT')
      saved = { id, updated }
      replaced = !!old
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    if (replaced) this.emptyLog()
    return saved
  }
}
