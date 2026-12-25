import { primary } from '#src/ui/palette.ts'
import type { Box } from '#src/model/geometry.ts'
declare const __PINPECK_TEST__: boolean

/** The color of the dot over everything else in the layer, which shows whether a screenshot caught it. */
export const DOT = [254, 1, 253]
/** The color of the dot that is there only while the layer is away, as a proof that it is. */
export const AWAY = [1, 253, 254]

export function layer() {
  const host = document.createElement('pinpeck-layer')
  host.style.cssText =
    'position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;padding:0!important;margin:0!important;border:0!important;overflow:visible!important;pointer-events:none!important;background:transparent!important;transition:none!important;animation:none!important;color-scheme:dark!important;z-index:2147483647!important'
  host.popover = 'manual'
  const root = host.attachShadow({ mode: __PINPECK_TEST__ ? 'open' : 'closed' })
  const css = document.createElement('style')
  css.textContent = `
    :host::after {content:'';position:fixed;left:0;top:0;width:var(--dot,0);height:var(--dot,0);background:rgb(${DOT});z-index:2147483647}
    /* The backdrop stays when the layer becomes transparent. */
    :host::backdrop {pointer-events:none;background:linear-gradient(rgb(${AWAY}),rgb(${AWAY})) 0 0/var(--away,0) var(--away,0) no-repeat}
    canvas {position:fixed;inset:0;width:100vw;height:100vh;pointer-events:auto;touch-action:none;outline:0}
    /* The frame tells the held picture from the live page. */
    canvas:first-of-type {pointer-events:none;outline:2px solid #92b1ce;outline-offset:-2px}
    .extent{position:fixed;box-sizing:border-box;pointer-events:none;border:1px dashed white;outline:1px solid ${primary};box-shadow:0 0 0 200vmax #0b111888}
    .extent span{position:absolute;left:1px;top:1px;font:12px system-ui;background:${primary};color:white;padding:3px 6px;border-radius:4px;white-space:nowrap}
    .marks button{all:initial;position:absolute;box-sizing:border-box;width:20px;height:20px;display:grid;place-items:center;
      pointer-events:auto;cursor:pointer;border:1.5px solid white;border-radius:50%;box-shadow:0 0 0 1px #0b1118b0,0 1px 4px #0006;
      background:var(--pin-color);font:700 11px/1 system-ui;
      color:oklch(from var(--pin-color) clamp(0,(.72 - l)*1000,1) 0 0)}
    .marks{position:fixed;inset:0;pointer-events:none;outline:0}
    .marks[hidden],.marks button[hidden]{display:none}
    .marks button:hover{filter:brightness(1.15)}
    .marks svg{display:block}
    canvas:active~.marks button{pointer-events:none}
    .shape{position:fixed;inset:0;pointer-events:none}
  `
  const still = document.createElement('canvas'),
    canvas = document.createElement('canvas')
  still.hidden = true
  canvas.tabIndex = 0
  const extent = document.createElement('div')
  extent.className = 'extent'
  extent.hidden = true
  const label = document.createElement('span')
  extent.append(label)
  const editor = document.createElement('div')
  const marks = document.createElement('div')
  marks.className = 'marks'
  marks.tabIndex = -1
  // The handles over an element that is being edited.
  const shape = document.createElement('div')
  shape.className = 'shape'
  shape.hidden = true
  root.append(css, still, canvas, marks, shape, extent, editor)
  function mount() {
    const parent = Array.from(document.querySelectorAll('dialog:modal')).at(-1) || document.documentElement
    if (parent !== host.parentElement) parent.append(host)
    if (!host.matches(':popover-open')) host.showPopover()
  }
  mount()
  function footprint(box?: Box, caption = '') {
    extent.hidden = !box
    if (!box) return
    label.textContent = caption + ' · ' + Math.round(box.w) + ' × ' + Math.round(box.h)
    Object.assign(extent.style, {
      left: box.x + 'px',
      top: box.y + 'px',
      width: box.w + 'px',
      height: box.h + 'px',
    })
  }
  return { host, root, still, canvas, marks, shape, editor, mount, footprint }
}
