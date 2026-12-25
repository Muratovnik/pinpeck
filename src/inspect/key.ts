export const testNames = ['data-testid', 'data-test', 'data-cy']
const attributes = [...testNames, 'id', 'data-id', 'data-key']
// Personal data, long numbers and hashes expire or should not reach a note.
const unsuitable = /[@\s]|\d{6}|[a-f0-9]{12}/i
// Frameworks number these ids in render order, so the next render can give one to another element.
const generated =
  /^:[^:]+:|:r[\da-z]*:|_r_[\da-z]+_|«\w+»|^v-\d|^(?:radix|mui|headlessui|react-aria|react-select|rc|ember|reach|chakra|downshift|floating-ui|cdk|mat|mantine|el-id|base-ui|reka|bits|ext-gen|ui-id|yui)(?:[-_]|\d).*\d|^ember\d/i

/** A value that can change on its own, so neither a selector nor a code search can rely on it. */
export const unstable = (value: string) => unsuitable.test(value) || generated.test(value)

/** `part` finds the element by its attribute in a selector. */
export type Key = { name: string; value: string; part: string }
function keys(el: Element, names = attributes): Key[] {
  return names.flatMap((name) => {
    const value = el.getAttribute(name)
    if (!value || (name === 'id' && generated.test(value))) return []
    const part = name === 'id' ? '#' + CSS.escape(value) : `[${name}="${CSS.escape(value)}"]`
    return [{ name, value, part }]
  })
}
export function unique(el: Element, part: string) {
  const matches = el.ownerDocument.querySelectorAll(part)
  return matches.length === 1 && matches[0] === el
}

/** The selector that names this element by itself and can appear in a note. */
export function keySelector(el: Element) {
  return keys(el).find(({ value, part }) => value.length <= 80 && !unstable(value) && unique(el, part))?.part
}

/** Everything the page uses to tell this element from others. For comparison only. */
export const ownKeys = (el: Element) => keys(el)

/** Keys of the data behind an element. Test names mark a kind of element rather than one item. */
export const dataKeys = (el: Element) =>
  keys(
    el,
    attributes.filter((name) => !testNames.includes(name)),
  )
