import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { captureFrame } from '#src/editor/frame.ts'
import type { Subject } from '#src/model/note.ts'

const viewport = { x: 0, y: 0, w: 1344, h: 715 }
const box = { x: 100, y: 200, w: 200, h: 60 }
const subject = (ref: number, y = box.y) => ({ ref, box: { ...box, y } }) as Subject

class Node {
  children: Node[] = []
  area = box
  contains(other: Node): boolean {
    return this === other || this.children.some((child) => child.contains(other))
  }
  getBoundingClientRect() {
    return { x: this.area.x, y: this.area.y, width: this.area.w, height: this.area.h }
  }
}
beforeEach(() => Object.assign(globalThis, { Element: Node }))
afterEach(() => Reflect.deleteProperty(globalThis, 'Element'))

const target = (ref: number, el = new Node(), y = box.y) => ({
  ref,
  box: { ...box, y },
  el: el as unknown as Element,
})
function taken(...subjects: Subject[]) {
  const at = { x: 0, y: 0 }
  const frame = captureFrame(() => ({ ...at }))
  frame.plan('close', box, subjects, viewport, false, false)
  return { frame, at }
}

test('a selection that moved after it was measured does not match its screenshot', () => {
  const { frame } = taken(subject(1))
  assert.equal(frame.shifted([target(1)], box), false)
  const moved = [target(1, undefined, 203)]
  assert.equal(frame.shifted(moved, box), true)
  assert.equal(frame.shifted(moved, box, 8), false)
  assert.equal(frame.shifted([target(1)], box), false)
  // The selection was empty while the page scrolled, then the same element came back.
  assert.equal(frame.shifted([], box), false)
  assert.equal(frame.shifted([target(1, undefined, 20)], box), true)
  // The page moved under the selection. Its parent, picked next, stands on the same page.
  frame.observe(moved)
  assert.equal(frame.shifted([target(2)], box), true)
})

test('a target picked after the page scrolled needs another screenshot', () => {
  const { frame, at } = taken(subject(1))
  at.y = 150
  // Its own position is known, so the scroll alone says nothing about it.
  assert.equal(frame.shifted([target(1)], box), false)
  assert.equal(frame.shifted([target(2)], box), true)
  assert.equal(frame.shifted([], box), true)
  at.y = 0
  assert.equal(frame.shifted([target(2)], box), false)
})

test('only a scrolled container around the new target matters', () => {
  const { frame } = taken(subject(1))
  const inside = new Node()
  const list = new Node()
  list.children.push(inside)
  frame.scroll(list as unknown as Element)
  assert.equal(frame.shifted([target(2, inside)], box), true)
  assert.equal(frame.shifted([target(2)], box), false)
  assert.equal(frame.shifted([], box), true)
  assert.equal(frame.shifted([], { x: 900, y: 500, w: 50, h: 50 }), false)
})

test('a cleared frame accepts any position', () => {
  const { frame, at } = taken(subject(1))
  at.y = 150
  frame.clear()
  assert.equal(frame.shifted([target(1, undefined, 400), target(2)], box), false)
})
