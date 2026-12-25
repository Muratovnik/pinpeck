const allowed =
  /^(?:color|background-color|border-color|border-radius|font-size|font-weight|line-height|letter-spacing|width|height|(?:padding|margin)(?:-(?:left|right|top|bottom))?|gap|opacity)$/
type Declaration = [value: string, priority: string]
type Declarations = Record<string, string>
export type Styled = HTMLElement | SVGElement
type Override = {
  /** The declarations of each purpose. An element can be restyled and moved at once. */
  wanted: Map<string, Declarations>
  original: string | null
  applied: string | null
  changes: Map<string, { before: Declaration; after: Declaration }>
}
const shorthands = [
  'background',
  'border',
  'border-color',
  'border-radius',
  'font',
  'gap',
  'margin',
  'padding',
]

function read(style: CSSStyleDeclaration, key: string): Declaration {
  return [style.getPropertyValue(key), style.getPropertyPriority(key)]
}

/** Whether a typed value can be shown: a property of the list, and nothing that the page would load. */
export const acceptable = (property: string, value: string) =>
  allowed.test(property) &&
  value.length <= 100 &&
  /^[\w .,()%#/-]+$/.test(value) &&
  !/\b(?!(?:rgba?|hsla?)\()[\w-]+\(/i.test(value) &&
  CSS.supports(property, value)

export const isStyled = (el: Element): el is Styled => el instanceof HTMLElement || el instanceof SVGElement

/** Inline styles laid over those of the page, which gets its own back. */
export function createOverrides() {
  const all = new Map<Styled, Override>()

  function reset(el: Styled, known: Override) {
    restore(el, known)
    if (
      getComputedStyle(el)
        .transitionDuration.split(', ')
        .every((time) => time === '0s')
    )
      return
    // The page would animate the way back, and nothing measured meanwhile would be true.
    const own = el.getAttribute('style')
    el.style.setProperty('transition', 'none', 'important')
    void getComputedStyle(el).order
    // Chrome leaves an empty attribute behind when it has not written the last change into it yet.
    el.setAttribute('style', own ?? '')
    if (own === null) el.removeAttribute('style')
  }
  function restore(el: Styled, { original, applied, changes }: Override) {
    if (el.getAttribute('style') === applied) {
      if (original === null) el.removeAttribute('style')
      else el.setAttribute('style', original)
      return
    }
    // The page changed other styles meanwhile, so return only what is still ours.
    const { style } = el
    const scratch = () => el.ownerDocument.createElement('span').style
    const saved = scratch()
    saved.cssText = original ?? ''
    const restored = new Set<string>()
    for (const [key, { before, after }] of changes) {
      const [value, priority] = read(style, key)
      if (value !== after[0] || priority !== after[1]) continue
      style.setProperty(key, ...before)
      restored.add(key)
    }
    // `padding: var(--gap)` has no value in its longhands, only as a whole.
    for (const name of shorthands) {
      const [value, priority] = read(saved, name)
      if (!value.includes('var(')) continue
      const parts = scratch()
      parts.setProperty(name, 'initial')
      const keys = [...parts]
      if (keys.some((key) => restored.has(key)) && keys.every((key) => !style.getPropertyValue(key)))
        style.setProperty(name, value, priority)
    }
  }
  function apply(el: Styled, wanted: Override['wanted']) {
    const original = el.getAttribute('style')
    const changes: Override['changes'] = new Map()
    const scratch = el.ownerDocument.createElement('span').style
    // A page can animate any change, even one of the order, and the frame would fall behind.
    scratch.setProperty('transition', 'none', 'important')
    for (const values of wanted.values())
      for (const [key, value] of Object.entries(values)) scratch.setProperty(key, value, 'important')
    // Track the longhands independently, even when the user edited a shorthand.
    for (const key of scratch) {
      const before = read(el.style, key)
      el.style.setProperty(key, ...read(scratch, key))
      changes.set(key, { before, after: read(el.style, key) })
    }
    all.set(el, { wanted, original, applied: el.getAttribute('style'), changes })
  }
  return {
    /** Lays these declarations over the element in place of the earlier ones of the same purpose. */
    set(el: Styled, purpose: string, values: Declarations) {
      const known = all.get(el)
      const wanted = new Map(known?.wanted)
      if (Object.keys(values).length) wanted.set(purpose, values)
      else wanted.delete(purpose)
      if (known) {
        reset(el, known)
        all.delete(el)
      }
      if (wanted.size) apply(el, wanted)
    },
    /** Whether the page has left the declarations of the element as they were set. */
    intact(el: Styled) {
      const known = all.get(el)
      if (!known || el.getAttribute('style') === known.applied) return true
      return [...known.changes].every(([key, { after }]) => {
        const [value, priority] = read(el.style, key)
        return value === after[0] && priority === after[1]
      })
    },
  }
}
export type Overrides = ReturnType<typeof createOverrides>
