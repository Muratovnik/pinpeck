import { eventually, type Context, type Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

/** Trying a style returns the element to its own styles, even when the page changed some meanwhile. */
export async function check({ page, visit, start, btn, root }: Context) {
  await visit(
    '/styles',
    `<style>
       :root{--gap:12px;--paper:rgb(240, 230, 220)}
       button{position:absolute;left:100px;top:100px;width:200px;height:80px}
     </style>
     <button style="padding: var(--gap); background: var(--paper); margin: 1px 2px; color: red">Text</button>`,
  )
  const button = page.locator('button').first()
  await start()
  await page.mouse.click(200, 140)
  const panel = root.locator('details', { has: page.locator('input[aria-label=padding]') })
  await panel.locator('summary').click()

  for (const [property, value, computed] of [
    ['padding', '40px', 'paddingLeft'],
    ['background-color', 'rgb(1, 2, 3)', 'backgroundColor'],
  ] as const) {
    for (const color of ['red', 'green']) {
      await panel.locator('input[aria-label=' + property + ']').fill(value)
      await panel.locator('input[aria-label=' + property + ']').press('Tab')
      await eventually(() => button.evaluate((el, key) => getComputedStyle(el)[key], computed), value)
      await button.evaluate((el, color) => (el.style.color = color), color)
      await btn('resetStyles').click()
      await eventually(
        () => button.evaluate(({ style }) => [style.padding, style.background, style.margin, style.color]),
        ['var(--gap)', 'var(--paper)', '1px 2px', color],
        property + ' ' + color,
      )
    }
  }
}
