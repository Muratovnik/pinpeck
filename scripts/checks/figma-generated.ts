import type { Context } from '#scripts/check-context.ts'
import { card, copyMasked, page, picture, type MaskCase } from '#scripts/masked-copy.ts'

export { maskOptions as options } from '#scripts/masked-copy.ts'

const cases: Record<string, MaskCase> = {
  // Generated text, inside its element, outside of it and where nothing tells its place.
  'text before': {
    body: card(
      `p{margin:20px}p:first-child::before{content:'Ann Private '}`,
      '<p>Order</p><p id="b">Total</p>',
    ),
    mask: [118, 118, 220, 152],
    kept: /<svg/,
  },
  'picture before': {
    body: card(
      `#card::before{content:'';display:block;width:40px;height:40px;background:url("${picture('teal')}")}p{margin:20px}`,
      '<p>Order</p>',
    ),
    mask: [102, 102, 120, 120],
    kept: /Order/,
  },
  tooltip: {
    body: card(
      `p{margin:20px;position:relative;width:60px}p::after{content:'Ann Private';position:absolute;top:60px;left:20px;white-space:nowrap}`,
      '<p>Order</p>',
    ),
    mask: [130, 178, 270, 212],
    kept: /Order/,
  },
  'shifted text': {
    body: card(
      `p{margin:20px;width:60px}p::after{content:'Ann Private';display:block;white-space:nowrap;transform:translate(20px, 60px)}`,
      '<p>Order</p>',
    ),
    mask: [130, 208, 270, 242],
    kept: /Order/,
  },
  marker: {
    body: card(
      `li::marker{content:'Ann Private '}ul{margin:20px 0 0 130px;padding:0}`,
      '<ul><li>Order</li></ul>',
    ),
    mask: [110, 118, 225, 152],
    kept: /Order/,
  },
  'marker of the list': {
    body: card(
      `@counter-style people{system:cyclic;symbols:'Ann Private';suffix:' '}li{list-style-type:people}ul{margin:20px 0 0 130px;padding:0}`,
      '<ul><li>Order</li></ul>',
    ),
    mask: [110, 118, 225, 152],
    kept: /Order/,
  },
  // The page tells the size and the offsets of these, and all of them mislead.
  'tooltip of a wrapped link': {
    body: card(
      `p{margin:20px;width:200px}a{position:relative}a::after{content:'Ann Private';position:absolute;left:0;top:75px}`,
      '<p>Order Date <a>Phone and Address</a></p>',
    ),
    mask: [235, 190, 345, 230],
    kept: /Order/,
  },
  'text wider than its box': {
    body: card(
      `p{margin:20px;position:relative;width:60px}p::after{content:'Ann Private';position:absolute;top:60px;left:0;width:20px;white-space:nowrap}`,
      '<p>Order</p>',
    ),
    mask: [150, 178, 270, 212],
    kept: /Order/,
  },
  'text out of the other side': {
    body: card(
      `p{margin:20px 0 0 150px;width:40px;display:flex;justify-content:flex-end}p:first-child::before{content:'Ann Private';white-space:nowrap}`,
      '<p><b></b></p><p>Order</p>',
    ),
    mask: [150, 118, 235, 152],
    kept: /<svg/,
  },
  'text before the first line': {
    body: card(
      `h4{margin:20px 0 0 150px;font:inherit;text-indent:-120px;height:30px}h4::before{content:'Ann Private'}p{margin:20px}`,
      '<h4><b></b></h4><p>Order</p>',
    ),
    mask: [125, 118, 235, 152],
    kept: /Order/,
  },
  // The copy does not have what decides about the place of these.
  'tooltip placed by a parent': {
    body: page(
      `main{position:relative;padding:100px 0 0 100px}main #card{position:static}#card::after{content:'Ann Private';position:absolute;left:120px;top:145px}`,
      '<main><section id="card" aria-label="Card"><p>Order</p></section></main>',
    ),
    mask: [110, 140, 235, 175],
    kept: /Order/,
  },
  'tooltip placed by the window': {
    body: card(`#card::after{content:'Ann Private';position:fixed;left:120px;top:185px}`, '<p>Order</p>'),
    mask: [110, 180, 235, 215],
    kept: /Order/,
  },
  // A wrapper without a box is gone from the copy, but its styles still place what it generates.
  'tooltip of a wrapper placed by the window': {
    body: card(
      `.w{display:contents}.w::after{content:'Ann Private';position:fixed;left:120px;top:185px}`,
      '<div class="w"><p>Order</p></div>',
    ),
    mask: [110, 180, 235, 215],
    kept: /Order/,
  },
  'tooltip of a wrapper placed by a parent': {
    body: page(
      `main{position:relative;padding:100px 0 0 100px}main #card{position:static}.w{display:contents}.w::after{content:'Ann Private';position:absolute;left:120px;top:145px}`,
      '<main><section id="card" aria-label="Card"><div class="w"><p>Order</p></div></section></main>',
    ),
    mask: [110, 140, 235, 175],
    kept: /Order/,
  },
  'tooltip in a scaled parent': {
    body: page(
      `main{transform:scale(2);transform-origin:0 0}main #card{left:50px;top:50px;width:150px;height:100px;font:10px/15px Arial}p{margin:10px;position:relative}p::after{content:'Ann Private';position:absolute;left:0;top:30px}`,
      '<main><section id="card" aria-label="Card"><p>Order</p></section></main>',
    ),
    mask: [110, 175, 235, 215],
    kept: /Order/,
  },
  'tooltip in a turned parent': {
    body: page(
      `main{transform:rotate(180deg);transform-origin:250px 200px}#card::after{content:'Ann Private';position:absolute;right:20px;bottom:20px}`,
      '<main><section id="card" aria-label="Card"><p>Order</p></section></main>',
    ),
    mask: [110, 110, 235, 155],
    kept: /Order/,
  },
  'rows in a scaled parent': {
    body: page(
      `main{transform:scale(.8);transform-origin:0 0}main #card{left:125px;top:125px;width:375px;height:250px;font:25px/37.5px Arial}p{margin:0;width:200px}p::before{content:'New '}`,
      `<main><section id="card" aria-label="Card">${['Order', 'Ann Private', 'Total'].map((name) => `<p>${name}</p>`).join('')}</section></main>`,
    ),
    mask: [98, 132, 300, 158],
    kept: /New.*Order.*New.*Total/s,
  },
  'text after a hidden part': {
    body: card(
      `p{margin:20px;width:240px}p:first-child::after{content:' Private address'}`,
      '<p><a>Ann Private Phone and Address</a></p><p>Order</p>',
    ),
    mask: [110, 118, 390, 185],
    kept: /Order/,
  },
  'text after in two columns': {
    body: card(
      `p{margin:0;width:300px;columns:2;column-gap:20px}p::after{content:'Ann Private Phone and Private Address'}`,
      '<p>Order Date </p>',
    ),
    mask: [255, 101, 330, 128],
    kept: /<svg/,
  },
  // The copy rebuilds columns, and what CSS generates there is judged by its place on the page.
  'tooltip in columns': {
    body: card(
      `p{margin:0;width:280px;columns:2;column-gap:20px}p::after{content:'Ann Private';position:absolute;top:160px;left:10px;white-space:nowrap}`,
      '<p>Order Date Total Shop Address Phone Note Order Date</p>',
    ),
    mask: [106, 258, 230, 294],
    kept: /Order/,
  },
  'text after in columns from the right': {
    body: card(
      `p{margin:0;width:280px;columns:2;column-gap:20px;direction:rtl;white-space:pre-line}p::after{content:'Ann Private'}`,
      '<p>Order\nDate\nTotal\n</p>',
    ),
    mask: [122, 132, 234, 159],
    kept: /<svg/,
  },
  'part of a text after in the first column': {
    body: card(
      `p{margin:0;width:300px;columns:2;column-gap:20px}p::after{content:'Card number and the code of Ann Private'}`,
      '<p>Order </p>',
    ),
    mask: [102, 132, 238, 158],
    kept: /<svg/,
  },
  // Nothing places this but the end of the text before it.
  'label after a text': {
    body: card(
      `p{margin:20px}p::after{content:'Ann Private';position:absolute;margin-left:10px;white-space:nowrap}`,
      '<p><b>Order</b> Date</p>',
    ),
    mask: [228, 120, 345, 152],
    kept: /Order/,
  },
  'label in the middle': {
    body: card(
      `div{position:relative;height:160px}div::after{content:'Ann Private';position:absolute;inset:0;place-self:center}`,
      '<div><b>Order</b></div>',
    ),
    mask: [190, 160, 310, 200],
    kept: /Order/,
  },
  'label counted from a part that is drawn when it is seen': {
    body: card(
      `div{content-visibility:auto;margin:40px 0 0 60px}p{margin:0;height:100px}p::after{content:'Ann Private';position:absolute;right:10px;bottom:10px}`,
      '<div><p><b>Order</b></p></div>',
    ),
    mask: [280, 196, 394, 234],
    kept: /Order/,
  },
  'icon cut out of its color': {
    body: card(
      `p{margin:0}b{position:absolute;left:20px;top:50px}b::before{content:'';display:block;width:40px;height:40px;background:red;mask-image:url("${picture('teal')}")}`,
      '<p>Order</p><b><i>Total</i></b>',
    ),
    mask: [130, 165, 170, 185],
    kept: /Order/,
  },
  'clear of an icon': {
    body: card(
      `p{margin:20px}i{display:inline-block;line-height:1;font-style:normal}i::before{content:'\\2605'}`,
      '<p><i></i> Order</p><p>Ann Private</p>',
    ),
    mask: [110, 166, 240, 202],
    kept: /\u2605/,
  },
  'clear of a badge': {
    body: card(
      `p{margin:20px;position:relative;width:100px}p::after{content:'New';position:absolute;top:0;left:60px}`,
      '<p>Order</p><p style="top:60px">Ann Private</p>',
    ),
    mask: [110, 226, 240, 262],
    kept: /New/,
  },
}

/** The mask must also hide content that CSS generates, even outside the element's box. */
export const check = (context: Context) => copyMasked(context, cases)
