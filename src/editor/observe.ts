import { clip, type Box } from '#src/model/geometry.ts'
import type { Choice } from '#src/pick/types.ts'

const events = ['scroll', 'load', 'input', 'change', 'transitionrun', 'animationstart']
const everything: MutationObserverInit = {
  subtree: true,
  childList: true,
  characterData: true,
  // Any attribute can feed a CSS selector, including application-specific data attributes.
  attributes: true,
}

/** Elements that can show in another way after these changes, with everything in them. */
function affected(records: MutationRecord[]) {
  const result = new Set<Element>()
  for (const { type, target, attributeName, addedNodes } of records) {
    const el = target instanceof Element ? target : target.parentElement
    if (!el) continue
    if (type !== 'childList') {
      // Pages move elements with an inline style in every frame.
      if (attributeName !== 'style' || (el as HTMLElement).style?.pointerEvents) result.add(el)
    } else for (const node of addedNodes) result.add(node instanceof Element ? node : el)
  }
  return result
}

function boxOf(el: Element): Box {
  const { x, y, width: w, height: h } = el.getBoundingClientRect()
  return { x, y, w, h }
}

// These change how the element and what is in it look, and leave everything else in its place.
const own =
  /^(?:opacity|color|fill|stroke|(?:fill|stroke)Opacity|strokeDashoffset|background(?:Color|Position[XY]?)|transform|rotate|scale|translate)$/
const timing = new Set(['offset', 'computedOffset', 'easing', 'composite'])
// Shadows and letters reach out of the box of their element.
const REACH = 64

type Running = { animation: Animation; boxes?: Box[] }
/** Where a running animation shows now. Without `boxes` it can change anything on the page. */
function shown(animation: Animation): Running {
  const { effect } = animation
  if (!(effect instanceof KeyframeEffect) || !effect.target || effect.pseudoElement) return { animation }
  const keys = effect.getKeyframes().flatMap((frame) => Object.keys(frame))
  if (!keys.every((key) => timing.has(key) || own.test(key))) return { animation }
  const all = [effect.target, ...effect.target.querySelectorAll('*')]
  // A component can show what it contains anywhere.
  if (
    all.length > 1000 ||
    all.some((el) => el.localName === 'slot' || el.localName.includes('-') || el.shadowRoot)
  )
    return { animation }
  return { animation, boxes: all.map(boxOf) }
}

export function observePage(
  host: HTMLElement,
  changed: (changes: Iterable<Element> | 'moved') => void,
  signal: AbortSignal,
  invalidatePixels: () => void,
  scrolled: (container: EventTarget | null) => void,
) {
  function pageChanged(changes: Iterable<Element> | 'moved') {
    invalidatePixels()
    changed(changes)
  }
  const mutations = new MutationObserver((all) => {
    const records = all.filter((record) => record.target !== host)
    if (records.length) pageChanged(affected(records))
  })
  // The document hears nothing of changes and scrolling inside a shadow tree.
  const trees = new Set<ShadowRoot>()
  const inner = new MutationObserver(invalidatePixels)
  function enter() {
    let found = false
    const left: (Document | ShadowRoot)[] = [document]
    for (let tree = left.pop(); tree; tree = left.pop())
      for (const { shadowRoot } of tree.querySelectorAll('*')) {
        if (!shadowRoot || shadowRoot === host.shadowRoot) continue
        left.push(shadowRoot)
        if (trees.has(shadowRoot)) continue
        found = true
        trees.add(shadowRoot)
        inner.observe(shadowRoot, everything)
        for (const event of events)
          shadowRoot.addEventListener(event, invalidatePixels, { signal, capture: true })
      }
    return found
  }
  // Fonts, images and CSS transitions can resize a selected card without a DOM mutation.
  // The first report of each element only tells that it is watched.
  const sizes = new WeakMap<Element, string>()
  const size = (el: Element) => {
    const { width, height } = el.getBoundingClientRect()
    return width + ' ' + height
  }
  const dimensions = new ResizeObserver((entries) => {
    const resized = entries.filter(({ target }) => sizes.get(target) !== size(target))
    for (const { target } of resized) sizes.set(target, size(target))
    if (resized.length) changed('moved')
  })
  let observed = new Set<Element>()
  function observeTargets(choices: Choice[]) {
    const next = new Set<Element>()
    for (const { el, active } of choices) if (active) next.add(el)
    for (const el of observed) if (!next.has(el)) dimensions.unobserve(el)
    for (const el of next) {
      if (observed.has(el)) continue
      sizes.set(el, size(el))
      dimensions.observe(el, { box: 'border-box' })
    }
    observed = next
  }

  signal.addEventListener(
    'abort',
    () => {
      mutations.disconnect()
      inner.disconnect()
      dimensions.disconnect()
    },
    { once: true },
  )
  const animations = () => [document, ...trees].flatMap((tree) => tree.getAnimations())
  const running = () =>
    animations()
      .filter((animation) => animation.playState === 'running')
      .map(shown)
  let pictured: Running[] = []
  return {
    observeTargets,
    animations() {
      enter()
      return [...new Set(animations())]
    },
    /** The page is about to be pictured as it is now. */
    remember() {
      pictured = running()
    },
    /** Whether this part of the window can differ from the picture without a sign from the page. */
    restless(region: Box) {
      // Nobody listened to a tree that has just been found.
      if (enter()) return true
      const { x, y, w, h } = region
      const near = { x: x - REACH, y: y - REACH, w: w + 2 * REACH, h: h + 2 * REACH }
      const touches = ({ boxes }: Running) => !boxes || boxes.some((box) => clip(box, near))
      return (
        [document, ...trees].some((tree) =>
          [...tree.querySelectorAll('canvas,video,iframe')].some(
            (el) =>
              clip(boxOf(el), region) &&
              el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
          ),
        ) ||
        // What was in the picture can have left, and what was elsewhere can have come.
        pictured.some(touches) ||
        running().some(touches)
      )
    },
    start() {
      enter()
      for (const event of events)
        document.addEventListener(
          event,
          (e) => {
            if (e.target === host) return
            if (e.type === 'scroll') scrolled(e.target)
            pageChanged(e.type === 'scroll' ? 'moved' : e.target instanceof Element ? [e.target] : [])
          },
          { signal, capture: true },
        )
      mutations.observe(document.documentElement, everything)
    },
  }
}
