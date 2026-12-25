import assert from 'node:assert/strict'
import type { Context, Options } from '#scripts/check-context.ts'

export const options: Options = { settings: { shots: 'off', language: 'en' } }

const body = `
  <style>
    body{margin:0;font:16px/20px Arial}
    body>*{position:absolute;top:80px;height:160px}
    #plain{left:20px;width:120px}
    buy-box{left:160px;width:160px}
    #private{left:340px;width:160px}
    iframe{left:520px;width:160px;border:4px solid}
    #done{left:700px;width:280px;height:400px;background:#eee}
  </style>
  <button id="plain"><b>Save</b></button>
  <buy-box id="component"></buy-box>
  <div id="private" data-private><buy-box style="display:block;height:160px"></buy-box></div>
  <iframe src="/story"></iframe>
  <section id="done" class="column" aria-label="Done"><h3>Done</h3><p>${'Nothing here yet. '.repeat(5)}</p></section>
  <script>
    const define = (name, html) => customElements.define(name, class extends HTMLElement {
      connectedCallback() { this.attachShadow({ mode: 'closed' }).innerHTML = html }
    })
    define('buy-count', '<button class="count" style="display:block;width:100%;height:60px">2 items</button>')
    define('buy-box', '<style>:host{display:block}</style><header style="height:60px">Lamp</header><buy-count style="display:block"></buy-count>')
    const board = { type: { __file: '/home/example/shop/src/Board.vue' } }
    document.querySelector('#done').__vueParentComponent = board
    document.querySelector('#plain').__vueParentComponent =
      { type: { __file: 'C:/Users/example/shop/src/ui/SaveButton.vue' }, parent: board }
  </script>`

/** The agent learns what is inside a component, which file drew an element and where an empty area is. */
export async function check(context: Context) {
  const { page, project, visit, start, btn, root, comment, preview, drag, call, notes } = context
  await page.route(project + '/story', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<body style="margin:0"><button class="story" style="display:block;width:100%;height:60px">Try it</button>',
    }),
  )
  await visit('/code', body)
  await page.frameLocator('iframe').locator('.story').waitFor()
  await start()

  const save = async (text: string, choose: () => Promise<void>) => {
    await choose()
    await comment.fill(text)
    const shown = await preview.textContent()
    await btn('save').click()
    await root.locator('#comment:placeholder-shown').waitFor()
    const { id } = (await notes()).find((note: { comment: string }) => note.comment === text)
    const [{ text: reply }] = await call('read_note', { id })
    assert.doesNotMatch(reply, /home|Users|example/)
    return { shown, ...JSON.parse(reply) }
  }
  const click = (x: number, y: number) => () => page.mouse.click(x, y)
  const files = ['src/ui/SaveButton.vue', 'src/Board.vue']
  const source = (note: { pageData: { subjects: { source: object }[] } }) => note.pageData.subjects[0].source

  const plain = await save('plain', click(80, 160))
  assert.deepEqual(source(plain), { html: '<button id="plain">Save</button>', files })
  assert.match(plain.shown, /Component files: src\/ui\/SaveButton\.vue ← src\/Board\.vue/)

  const count = '<button class="count">2 items</button>'
  const component = await save('component', click(240, 170))
  assert.deepEqual(source(component), {
    html: '<buy-box id="component">',
    inside: ['<buy-count>', count],
  })
  assert.ok(component.shown.includes('`<buy-count>` › `' + count + '`'))
  // A click elsewhere in the same component is about another part of it.
  const again = await save('again', async () => {
    await page.mouse.click(240, 170)
    await page.mouse.click(240, 100)
  })
  assert.deepEqual(source(again), { html: '<buy-box id="component">', inside: ['<header>Lamp</header>'] })

  const hidden = await save('private', click(420, 170))
  assert.doesNotMatch(JSON.stringify(hidden), /2 items|Lamp/)
  const frame = await save('frame', click(600, 120))
  assert.deepEqual(source(frame), {
    html: '<iframe src="/story">',
    inside: ['<button class="story">Try it</button>'],
  })

  const area = await save('area', async () => {
    await btn('tool', 'box').click()
    await drag(760, 300, 900, 420)
  })
  assert.deepEqual(area.pageData.subjects, [])
  const place = {
    selector: '#done',
    source: { html: '<section id="done" class="column" aria-label="Done">', files: ['src/Board.vue'] },
  }
  assert.deepEqual(area.pageData.place, place)
  assert.ok(!('place' in area))
  assert.match(area.shown, /Element around the area/)

  // An edit of the saved text keeps all of it.
  await btn('mode', 'list').click()
  await root.locator('.note').filter({ hasText: 'component' }).locator('[data-action=editNote]').click()
  await comment.fill('component, edited')
  await btn('save').click()
  await root.locator('#comment:placeholder-shown').waitFor()
  const { id } = (await notes()).find((note: { comment: string }) => note.comment === 'component, edited')
  const edited = JSON.parse((await call('read_note', { id }))[0].text)
  assert.deepEqual(source(edited), source(component))
}
