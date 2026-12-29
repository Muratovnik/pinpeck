import assert from 'node:assert/strict'
import { eventually, type Context, type Options } from '#scripts/check-context.ts'
import { saved } from '#scripts/check-picture.ts'

export const options: Options = { settings: { shots: 'close', language: 'en' } }

export async function check(context: Context) {
  const { start, visit, page, count, btn, notes, stored } = context
  await visit(
    '/devtools',
    `
    <style>button{position:absolute;left:120px;top:80px;width:80px;height:80px;border:0;background:#d00}
    #second{left:200px;width:200px;background:#00d;color:transparent}</style>
    <button id="first">First</button><button id="second">Second</button>`,
  )
  await start()
  const { add, readStatus } = await elements(context)
  const save = async (name: string) => {
    await btn('openPicture').waitFor()
    assert.deepEqual(await saved(context, name), [0, 0, 221])
    const note = await stored((await notes()).find((n: { comment: string }) => n.comment === name).id)
    assert.equal(note.page, page.url())
    assert.deepEqual(
      note.subjects.map((s) => s.selector),
      ['#first', '#second'],
    )
    return {
      boxes: note.subjects.map((s) => s.box),
      bounds: note.bounds,
      sizes: note.pictures.map(({ width, height }) => [width, height]),
    }
  }
  await page.mouse.click(150, 120)
  await eventually(count, 1)
  await page.evaluate(() => {
    document.querySelector('#first')!.animate([{ opacity: 1 }, { opacity: 0.9 }], {
      duration: 700,
      iterations: Infinity,
    })
  })
  await btn('captureAnimation').click()
  await btn('cancelAnimation').waitFor()
  await add()
  await eventually(async () => /animation capture|съёмки анимации/.test(await readStatus()), true)
  assert.equal(await count(), 1)
  await btn('cancelAnimation').click()
  await btn('captureAnimation').waitFor()
  await page.evaluate(() => document.querySelector('#first')!.getAnimations()[0].cancel())
  await add()
  await eventually(count, 2)
  await add()
  await eventually(async () => /Already selected|уже выделен/.test(await readStatus()), true)
  await btn('undo').click()
  assert.equal(await count(), 1)
  await btn('redo').click()
  const fromElements = await save('Elements')
  await page.mouse.click(150, 120)
  await page.keyboard.down('Control')
  await page.mouse.click(300, 120)
  await page.keyboard.up('Control')
  await eventually(count, 2)
  assert.deepEqual(await save('Page'), fromElements)
  await context.closeEditor()
  await add()
  await eventually(async () => /Open Pinpeck|откройте Pinpeck/.test(await readStatus()), true)
}

async function elements({ session, attach, page }: Context) {
  const { targetInfos } = await session.send('Target.getTargets')
  const targetId = targetInfos.find((target) => target.url === page.url())!.targetId
  await session.send('Target.openDevTools', { targetId, panelId: 'elements' })
  const front = await attach('devtools://devtools/')
  const find = async (selector: string) =>
    (
      await front.send('Runtime.evaluate', {
        returnByValue: true,
        awaitPromise: true,
        expression: `(async () => {
    const all = root => [...root.querySelectorAll('*')].flatMap(e => e.shadowRoot ? [e, ...all(e.shadowRoot)] : [e])
    const nodes = all(document)
    ${selector}
  })()`,
      })
    ).result.value
  const click = async (point: { x: number; y: number }) => {
    for (const type of ['mousePressed', 'mouseReleased'])
      await front.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
  }
  const row = () =>
    find(`
    const label = nodes.find(e => e.textContent === 'second' && !e.childElementCount)
    if(!label?.offsetWidth) return null
    const {x,y,width,height}=label.getBoundingClientRect()
    return {x:x+width/2,y:y+height/2}`)
  await eventually(async () => !!(await row()), true)
  await click(await row())
  await eventually(
    async () =>
      find(`
    const styles = nodes.find(e => e.id === 'tab-styles')
    if(!styles) return false
    const ui=await import('./ui/legacy/legacy.js')
    const pane=ui.Widget.Widget.get(styles.getRootNode().host)
    const tab = pane.tabIds().find(id => id.startsWith('extension-sidebar-'))
    return !!tab && pane.selectTab(tab)
  `),
    true,
  )
  const pane = await attach('devtools.html?selection')
  const read = async (expression: string) =>
    (await pane.send('Runtime.evaluate', { expression, returnByValue: true })).result.value
  await eventually(async () => !!(await read('document.querySelector("button")?.offsetWidth')), true)
  const add = async () => {
    const origin = await find(
      `return nodes.find(e=>e.localName==='iframe'&&e.src.endsWith('devtools.html?selection')).getBoundingClientRect().toJSON()`,
    )
    const box = await read("document.querySelector('button').getBoundingClientRect().toJSON()")
    await click({ x: origin.x + box.x + box.width / 2, y: origin.y + box.y + box.height / 2 })
  }
  return { add, readStatus: () => read("document.querySelector('[role=status]').textContent") }
}
