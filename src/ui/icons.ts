import { html } from 'lit'
import { createElement, type IconNode } from 'lucide'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { guard } from 'lit/directives/guard.js'
import mark from '#assets/pinpeck.svg?raw'
import { commentPath } from '#src/ui/comment-marker.ts'

export const commentIcon: IconNode = [
  ['path', { d: commentPath, transform: 'translate(3 21) scale(.75)', 'stroke-width': '2.4' }],
]

export const lassoIcon: IconNode = [
  [
    'path',
    {
      d: 'M6 16C3.6 14.8 2 12.6 2 10C2 5.7 6.7 3 12 3S22 5.7 22 10S17.3 17 12 17H10',
      'stroke-dasharray': '3 3',
    },
  ],
  ['circle', { cx: '8', cy: '16.5', r: '2' }],
  ['path', { d: 'M8 18.5C8 21 11.5 22 14 20.5' }],
]

// The Figma mark from Lucide 0.x: brand icons left the package in 1.0.
export const figmaIcon: IconNode = [
  ['path', { d: 'M5 5.5A3.5 3.5 0 0 1 8.5 2H12v7H8.5A3.5 3.5 0 0 1 5 5.5z' }],
  ['path', { d: 'M12 2h3.5a3.5 3.5 0 1 1 0 7H12V2z' }],
  ['path', { d: 'M12 12.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 1 1-7 0z' }],
  ['path', { d: 'M5 19.5A3.5 3.5 0 0 1 8.5 16H12v3.5a3.5 3.5 0 1 1-7 0z' }],
  ['path', { d: 'M5 12.5A3.5 3.5 0 0 1 8.5 9H12v7H8.5A3.5 3.5 0 0 1 5 12.5z' }],
]

export function icon(node: IconNode, size = 16) {
  return guard([node, size], () =>
    createElement(node, {
      width: String(size),
      height: String(size),
      'stroke-width': '1.8',
      'aria-hidden': 'true',
    }),
  )
}

export function wordmark() {
  return html`<span class="logo" aria-hidden="true">${unsafeSVG(mark)}</span><span>Pinpeck</span>`
}
