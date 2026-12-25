import { identity } from '#src/inspect/index.ts'
import type { Step } from '#src/model/note.ts'
import { safeText } from '#src/model/text.ts'

/** The last ones lead to the state. */
export const MAX_STEPS = 30
/** What a person means to press when the click lands on an icon or a word inside it. */
const pressed =
  'a,button,summary,label,select,[role=button],[role=link],[role=tab],[role=option],[role=menuitem],[role=checkbox],[role=radio],[role=switch]'
const editable = 'input,textarea,[contenteditable]'
const fields = 'input,textarea,select'
const modifiers = ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock']

/** What the page calls a field. Its value is not a part of that. */
function fieldName(el: Element) {
  if (!el.matches(fields) || el.closest('[data-private],[data-sensitive]')) return ''
  const { labels } = el as Partial<HTMLInputElement>
  const name =
    el.getAttribute('aria-label') ||
    labels?.[0]?.innerText ||
    el.getAttribute('placeholder') ||
    el.getAttribute('name') ||
    ''
  return safeText(name).slice(0, 55)
}

/** Repeats of one action are one step. */
export function add(steps: Step[], step: Step): Step[] {
  const last = steps.at(-1)
  const again =
    last?.kind === step.kind && last.value === step.value && last.selector === step.selector
      ? last
      : undefined
  // Every letter reports the same field, and a page can put each into its address.
  if (again && step.kind !== 'click' && step.kind !== 'key') return steps
  const typed = last?.kind === 'address' ? steps.at(-2) : undefined
  if (step.kind === 'input' && typed?.kind === 'input' && typed.selector === step.selector) return steps
  if (step.kind === 'address' && last?.kind === 'address') return [...steps.slice(0, -1), step]
  const next = again ? { ...again, times: (again.times ?? 1) + 1 } : step
  return [...(again ? steps.slice(0, -1) : steps), next].slice(-MAX_STEPS)
}

/** Writes down what the user does on the page. What they type is not kept, only the field. */
export function recordSteps(host: Element, record: (step: Step, target: Element) => void) {
  const stop = new AbortController()
  function about(target: Element): Omit<Step, 'kind'> {
    const { tag, label, selector } = identity(target)
    const { x, y, width: w, height: h } = target.getBoundingClientRect()
    return { tag, label: fieldName(target) || label, selector, box: { x, y, w, h } }
  }
  function listen<K extends keyof WindowEventMap>(
    type: K,
    read: (event: WindowEventMap[K], target: Element) => Step | undefined,
  ) {
    window.addEventListener(
      type,
      (event) => {
        const { target } = event
        if (!event.isTrusted || !(target instanceof Element) || target === host) return
        const step = read(event, target)
        if (step) record(step, target)
      },
      { capture: true, passive: true, signal: stop.signal },
    )
  }
  listen('click', (_, target) => ({ kind: 'click', ...about(target.closest(pressed) ?? target) }))
  listen('input', (_, target) => ({ kind: 'input', ...about(target) }))
  listen('keydown', ({ key, ctrlKey, metaKey, altKey, shiftKey }, target) => {
    const typed = key.length === 1 && !ctrlKey && !metaKey
    if (typed || modifiers.includes(key)) return
    // Moving through a text and correcting it is a part of typing.
    if (target.matches(editable) && !ctrlKey && !metaKey && !['Enter', 'Escape', 'Tab'].includes(key)) return
    const value = [ctrlKey && 'Ctrl', metaKey && 'Meta', altKey && 'Alt', shiftKey && 'Shift', key]
    return { kind: 'key', value: value.filter(Boolean).join('+') }
  })
  return () => stop.abort()
}
