import type { Context } from '#scripts/check-context.ts'
import { card, copyMasked, picture, type MaskCase } from '#scripts/masked-copy.ts'

export { maskOptions as options } from '#scripts/masked-copy.ts'

const cases: Record<string, MaskCase> = {
  'overflowing text': {
    body: card('p{margin:0 0 0 20px;height:30px;width:120px}', '<p>Order Total Ann Private</p>'),
    mask: [115, 138, 240, 158],
    kept: /<svg/,
  },
  // The exporter puts this text into the block around the slot.
  'default text of a slot': {
    body: card(
      '#b{display:block;margin:0 0 0 20px}',
      `<p>Order</p><div id="b"></div><script>
        b.attachShadow({ mode: 'open' }).innerHTML =
          '<div><slot name="title">Ann Private</slot></div><div><slot name="note">Total</slot></div>'
      </script>`,
    ),
    mask: [110, 170, 300, 198],
    kept: /Total/,
  },
  // A mask covers a part of each of these.
  background: {
    body: card(`#card{background-image:url("${picture('teal')}")}p{margin:20px}`, '<p>Order</p>'),
    mask: [160, 200, 300, 260],
    kept: /Order/,
  },
  video: {
    body: card(
      'video{display:block;width:200px;height:120px}',
      `<p>Order</p><video poster="${picture('teal')}"><p>Ann Private</p></video>`,
    ),
    mask: [130, 200, 200, 260],
    kept: /Order/,
  },
  canvas: {
    body: card(
      'canvas{display:block;width:200px;height:120px}',
      `<p>Order</p><canvas><p>Ann Private</p></canvas><script>
        document.querySelector('canvas').getContext('2d').fillRect(0, 0, 200, 100)
      </script>`,
    ),
    mask: [130, 200, 200, 260],
    kept: /Order/,
  },
  'label out of a drawing': {
    body: card(
      `svg{position:absolute;left:110px;top:20px;overflow:visible}`,
      '<svg width="160" height="140"><rect width="160" height="140" fill="none" stroke="teal"/><text x="-8" y="45" text-anchor="end">Ann Private</text><text x="20" y="45">Order</text></svg>',
    ),
    mask: [92, 142, 205, 175],
    kept: /Order/,
    picture: true,
  },
  // Only the shadow of these letters shows, far from where they are.
  'shadow of a text': {
    body: card(
      `p{margin:20px;width:60px}#b{color:transparent;white-space:nowrap;text-shadow:120px 0 black}`,
      '<p>Order</p><p id="b">Ann Private</p>',
    ),
    mask: [235, 166, 370, 202],
    kept: /Order/,
  },
  'part of a folded block': {
    body: card(
      `p{margin:20px}div{height:0;overflow:hidden}b{position:absolute;left:20px;top:110px}`,
      '<p>Order</p><div>Private address<b>Ann Private</b><b style="top:160px">Total</b></div>',
    ),
    mask: [110, 206, 240, 242],
    kept: /Order.*Total/s,
  },
  // A mask over the part in one column takes the part in the other as well.
  'text in two columns': {
    body: card(
      `p{margin:0;width:300px;columns:2;column-gap:20px}`,
      '<p>Order Date <b>Ann Private Phone and Private Address</b> Total</p>',
    ),
    mask: [255, 101, 330, 128],
    kept: /Order.*Total/s,
  },
  'text used by another drawing': {
    body: card(
      `p{margin:0}svg{position:absolute;left:20px;top:50px}`,
      '<p>Order</p><svg width="200" height="40"><text id="name" y="20">Ann Private</text></svg><svg width="200" height="40" style="top:130px"><use href="#name" x="-500"/><text y="20">Total</text></svg>',
    ),
    mask: [116, 150, 240, 182],
    kept: /Order/,
  },
  'text seen by a dropped shadow': {
    body: card(
      `p{margin:20px;overflow:hidden;width:200px}b{display:block;transform:translateX(-200px);filter:drop-shadow(200px 0 black);white-space:nowrap}`,
      '<p>Order</p><p><b>Ann Private</b></p>',
    ),
    mask: [116, 166, 240, 204],
    kept: /Order/,
  },
  'letters seen by the second shadow of what is around them': {
    body: card(
      `p,section{margin:20px;width:200px;overflow:hidden}div{transform:translateX(-200px);filter:drop-shadow(0 0 1px #0003) drop-shadow(200px 0 black)}b{white-space:nowrap}`,
      '<p>Order</p><section><div><b>Ann Private</b></div></section>',
    ),
    mask: [116, 166, 240, 204],
    kept: /Order/,
  },
  'letters seen by a shadow under a mask of the page': {
    body: card(
      `p,section{margin:20px;width:200px;overflow:hidden}div{transform:translateX(-200px);filter:drop-shadow(200px 0 black);mask-image:linear-gradient(black,black)}b{white-space:nowrap}`,
      '<p>Order</p><section><div><b>Ann Private</b></div></section>',
    ),
    mask: [116, 166, 240, 204],
    kept: /Order/,
    picture: 'layers',
  },
  'icon painted with its shadow': {
    body: card(
      `p,section{margin:20px;width:200px;overflow:hidden}img{display:block;transform:translateX(-200px);filter:drop-shadow(200px 0 red)}`,
      `<p>Order</p><section><img src="${picture('teal')}"></section>`,
    ),
    mask: [116, 166, 140, 204],
    kept: /Order/,
  },
  'text used through a group and as a pattern': {
    body: card(
      `p{margin:0}svg{position:absolute;left:20px;top:50px}svg+svg{top:130px}`,
      `<p>Order</p><use href="#name"></use><svg width="200" height="40"><text id="name" y="20">Ann Private</text><defs><g id="group"><use href="#name"/></g><pattern id="letters" width="200" height="40"><text y="20">Ann Private</text></pattern></defs></svg>
      <svg width="200" height="40"><use href="#group" x="-500"/><rect x="-500" width="200" height="40" fill="url(#letters)"/><text y="20">Total</text></svg>`,
    ),
    mask: [116, 150, 240, 182],
    kept: /Order/,
  },
  'picture of a frame': {
    body: card(
      `fieldset{margin:20px 0;height:100px;background:url("${picture('teal')}")}`,
      '<fieldset><legend>Order</legend></fieldset>',
    ),
    mask: [130, 170, 200, 200],
    kept: /Order/,
  },
  'clear of the picture': {
    body: card(
      '#card>*{position:absolute;margin:0;left:20px}img{top:120px}',
      `<p>Order</p><p style="top:60px">Ann Private</p><img src="${picture('teal')}">`,
    ),
    mask: [110, 162, 280, 188],
    kept: /Order/,
    picture: true,
  },
}

/** A mask can cover just part of an element, a drawing or its shadow. */
export const check = (context: Context) => copyMasked(context, cases)
