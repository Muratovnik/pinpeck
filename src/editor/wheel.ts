type Delta = { left: number; top: number }

/** Whether the browser would move this scroller, given what is left in that direction. */
export function takes(el: Element, { left: dx, top: dy }: Delta) {
  const { overflowX, overflowY, direction } = getComputedStyle(el)
  const root = el === document.scrollingElement
  const free = (overflow: string) => (root ? overflow !== 'hidden' : /auto|scroll/.test(overflow))
  const room = (delta: number, at: number, min: number, max: number) =>
    delta > 0 ? at < max - 1 : at > min + 1
  const wide = el.scrollWidth - el.clientWidth
  const [min, max] = direction === 'rtl' ? [-wide, 0] : [0, wide]
  return (
    (!!dx && free(overflowX) && room(dx, el.scrollLeft, min, max)) ||
    (!!dy && free(overflowY) && room(dy, el.scrollTop, 0, el.scrollHeight - el.clientHeight))
  )
}

const above = (el: Element) => el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host

export function delta({ deltaMode, deltaX, deltaY }: WheelEvent): Delta {
  const unit = deltaMode === 1 ? 40 : deltaMode === 2 ? innerHeight : 1
  return { left: deltaX * unit, top: deltaY * unit }
}

/**
 * The selection layer covers the page and takes its wheel. Scroll what is under
 * the pointer, as the browser would without the layer. `passes` says that the
 * browser hands a wheel over this part of the layer to the page by itself.
 */
export function scrollUnder(event: WheelEvent, host: Element, passes: boolean) {
  const by = delta(event)
  let el = document
    .elementsFromPoint(event.clientX, event.clientY)
    .find((under) => under !== host && !host.contains(under))
  for (; el; el = above(el)) {
    if (!takes(el, by)) continue
    // The browser's own motion is smooth.
    if (passes && el === document.scrollingElement) return
    event.preventDefault()
    el.scrollBy({ ...by, behavior: 'instant' })
    return
  }
}
