import type { Choice, PickerState, Snapshot } from '#src/pick/types.ts'
import type { Purpose, Subject } from '#src/model/note.ts'
import type { Row } from '#src/editor/state.ts'
import { describe, identity, purposeName, selectors } from '#src/inspect/index.ts'
import { reader, trace } from '#src/pick/recognize.ts'

export function catalog() {
  let records = new WeakMap<Element, Subject>()
  let first = 1
  let counter = first
  let elements = new Map<number, Element>()
  const rows = new Map<number, Row>()
  function clear(initial?: Snapshot) {
    records = new WeakMap()
    counter = first
    rows.clear()
    elements.clear()
    if (!initial) return
    const now = reader(),
      find = selectors()
    for (const target of [
      ...initial.subjects,
      ...(initial.excluded || []),
      ...(initial.adjustment?.removed ?? []),
    ]) {
      counter = Math.max(counter, target.ref + 1)
      // The picker locates every subject too before accepting a restore.
      const { el, moved } = trace(target, now, find)
      if (el) records.set(el, moved ? { ...target, selector: find(el), mark: now.mark(el) } : target)
    }
  }
  return {
    clear,
    /** The number of the next new element, when the note already has others. */
    startAt(ref: number) {
      first = ref
      counter = Math.max(counter, first)
    },
    forgetElements() {
      records = new WeakMap()
    },
    adjustment({ choices, base, manual }: PickerState): Snapshot['adjustment'] {
      const removed = new Map<number, Subject>()
      function save({ el, box, active, region, point, pinned, inside }: Choice) {
        const record = records.get(el)!
        if (!rows.has(record.ref)) removed.set(record.ref, { ...record, box })
        return { ref: record.ref, active, region, point, pinned, inside }
      }
      return {
        choices: choices.map(save),
        base: base.map(save),
        manual: manual.map(save),
        removed: [...removed.values()],
      }
    },
    refOf: (el: Element) => records.get(el)?.ref,
    /** `edited` keep their description: it says what the page had. */
    rebuild(items: Choice[], updates?: Map<Element, Element>, edited?: (ref: number) => boolean) {
      const now = reader(),
        find = selectors()
      updates?.forEach((current, old) => {
        const previous = records.get(old)
        if (!previous) return
        const { box, ref, purpose } = previous
        if (current === old && edited?.(ref)) return
        const next = describe(current, box, ref, purpose, identity(current, find))
        records.set(current, { ...next, mark: now.mark(current) })
      })
      rows.clear()
      elements = new Map()
      for (const { el, box, active, frozen, pinned, point, inside } of items) {
        let record = records.get(el)
        if (!record) {
          record = describe(el, box, counter++, 'change', frozen ?? identity(el, find))
          if (el.isConnected) record.mark = now.mark(el)
          records.set(el, record)
        }
        if (inside && record.source) {
          const { inside: _, ...source } = record.source
          record.source = inside.length ? { ...source, inside } : source
        }
        const row = { ...record, box, checked: active }
        if (pinned) row.pin = point
        else delete row.pin
        delete row.parent
        elements.set(row.ref, el)
        rows.set(row.ref, row)
      }
      // Keep structural rows local. Only explicitly checked subjects enter a note.
      const parents = new Map<Element, number>()
      const names = new Map<Element, number>()
      for (const [ref, el] of elements) names.set(el, ref)
      const display = new Map(rows)
      for (const el of names.keys()) {
        const p = el.parentElement
        if (!p || names.has(p) || p === document.body || parents.has(p)) continue
        const ref = -(parents.size + 1)
        parents.set(p, ref)
        const label = p.getAttribute('aria-label') || p.id || p.classList[0] || p.localName
        const r = p.getBoundingClientRect()
        display.set(ref, {
          ref,
          branch: true,
          label,
          tag: p.localName,
          selector: p.localName,
          purpose: 'keep',
          checked: false,
          box: { x: r.x, y: r.y, w: r.width, h: r.height },
        })
        elements.set(ref, p)
      }
      const children = new Map<number, Row[]>()
      for (const [ref, el] of elements) {
        const row = display.get(ref)!
        for (let p = el.parentElement; p; p = p.parentElement) {
          const parent = names.get(p) ?? parents.get(p)
          if (parent) {
            row.parent = parent
            break
          }
        }
        const key = row.parent || 0
        if (!children.has(key)) children.set(key, [])
        children.get(key)!.push(row)
      }
      function visit(ref: number): Row[] {
        return (children.get(ref) || []).flatMap((row) => [row, ...visit(row.ref)])
      }
      const ordered = visit(0)
      rows.clear()
      for (const row of ordered) if (!row.branch) rows.set(row.ref, row)
      return ordered
    },
    purpose(ref: number, purpose: Purpose) {
      const row = rows.get(ref)
      if (!row) return
      row.purpose = purpose
      records.get(elements.get(ref)!)!.purpose = purpose
    },
    el: (ref: number) => elements.get(ref),
    subjects(checked = true): Subject[] {
      return [...rows.values()]
        .filter((r) => r.checked === checked)
        .map(({ checked: _, branch: __, ...target }) => {
          while (target.parent && rows.get(target.parent)?.checked !== checked)
            target.parent = rows.get(target.parent)?.parent
          if (!target.parent) delete target.parent
          return target
        })
    },
    caption(el: Element) {
      const target = records.get(el)
      if (target && rows.get(target.ref)?.checked) {
        return '@' + target.ref + ' · ' + purposeName(target.purpose) + ' · ' + target.label.slice(0, 55)
      }
      const title = el.getAttribute('aria-label') || el.getAttribute('title') || el.id || el.classList[0]
      return title ? el.localName + ' · ' + title.slice(0, 54) : el.localName
    },
  }
}
