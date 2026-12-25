const layer = 'pinpeck-layer'

/** An element and the open shadow trees in it, which an observer of the element does not see. */
function trees(root: Element | ShadowRoot): Node[] {
  const elements = [...root.querySelectorAll('*')]
  if (root instanceof Element) elements.push(root)
  return [
    root,
    ...elements.flatMap((el) => (el.shadowRoot && !el.matches(layer) ? trees(el.shadowRoot) : [])),
  ]
}

/** The exporter shows what the page draws only when it is seen, and puts it back at once. */
function own(style: string | null) {
  const copy = document.createElement('i').style
  copy.cssText = style ?? ''
  const name = 'content-visibility'
  if (copy.getPropertyValue(name) === 'visible' && copy.getPropertyPriority(name)) copy.removeProperty(name)
  return copy.cssText
}

/**
 * Watch elements while they are copied. The page can put everything back before the copy is
 * done, so that comparing the two ends shows nothing.
 */
export function changes(elements: Element[]) {
  let changed = false
  const read = (records: MutationRecord[]) => {
    // An open dialog holds Pinpeck's own layer as well.
    changed ||= records.some(
      ({ target, attributeName, oldValue }) =>
        target.nodeName.toLowerCase() !== layer &&
        (attributeName !== 'style' || own(oldValue) !== own((target as Element).getAttribute('style'))),
    )
  }
  const observer = new MutationObserver(read)
  // Attributes of the parents decide how the elements look.
  for (const element of elements)
    for (let node: Node | null = element; node; node = node.parentNode ?? (node as ShadowRoot).host)
      if (node instanceof Element) observer.observe(node, { attributes: true, attributeOldValue: true })
  for (const tree of elements.flatMap(trees))
    observer.observe(tree, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      characterData: true,
    })
  return {
    get changed() {
      read(observer.takeRecords())
      return changed
    },
    stop() {
      observer.disconnect()
    },
  }
}
