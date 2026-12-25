import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { eventually, type Context } from '#scripts/check-context.ts'

const body = '<body style="margin:40px"><button style="width:200px;height:60px">Работа</button>'

export async function check({ browser, session, page, worker, project, visit, database }: Context) {
  const url = project + '/shared'
  await visit('/shared', body)
  const seen = new Set<string>()
  // Both tabs show the same address, so a tab is known by its target, not its URL.
  const tab = async (p: Page) => {
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] })
    const target = targetInfos.find((info) => info.url === url && !seen.has(info.targetId))
    assert.ok(target)
    seen.add(target.targetId)
    const root = p.locator('pinpeck-layer')
    const comment = root.locator('#comment')
    return {
      comment,
      status: root.locator('[role=status]'),
      async open() {
        await p.bringToFront()
        await session.send('Extensions.triggerAction', {
          id: new URL(worker.url()).hostname,
          targetId: target.targetId,
        })
        await comment.waitFor()
      },
      async type(text: string) {
        await p.bringToFront()
        await p.mouse.click(100, 65)
        await comment.fill(text)
      },
      async speak() {
        await p.bringToFront()
        await root.locator('[data-action=recordVoice]').click()
        await root.getByRole('timer').filter({ hasText: '0:01' }).first().waitFor()
      },
      stop: () => root.locator('[data-action=stopVoice]').first().click(),
      async save() {
        await p.bringToFront()
        await root.locator('[data-action=save]').first().click()
      },
    }
  }
  const drafts = async () => {
    const keys = await database<string[]>('drafts', 'getAllKeys')
    const saved = await Promise.all(keys.map((key) => database<{ comment: string }>('drafts', 'get', key)))
    return saved.map((draft) => draft.comment).sort()
  }

  const a = await tab(page)
  await a.open()
  const other = await browser.newPage()
  other.setDefaultTimeout(5000)
  await other.route(url, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<meta charset=utf-8>' + body }),
  )
  await other.goto(url)
  const b = await tab(other)
  await b.open()

  await b.type('Draft B')
  await eventually(drafts, ['Draft B'])
  await a.type('Draft A')
  await a.status.getByText('есть черновик из другой вкладки').waitFor()
  await eventually(drafts, ['Draft A', 'Draft B'])

  // A reload goes on with the draft of the tab.
  await page.reload()
  await eventually(() => a.comment.inputValue(), 'Draft A')
  // A tab that comes without an editor does not know which one is its own.
  for (const [accept, expected] of [
    [false, 'Draft B'],
    [true, 'Draft A'],
  ] as const) {
    let question = ''
    page.once('dialog', (dialog) => {
      question = dialog.message()
      void (accept ? dialog.accept() : dialog.dismiss())
    })
    await page.goto('about:blank')
    await page.goto(url)
    await a.open()
    await eventually(() => a.comment.inputValue(), expected)
    assert.match(question, /«ОК» откроет: Draft A\n«Отмена» откроет: Draft B/)
    assert.deepEqual(await drafts(), ['Draft A', 'Draft B'])
  }

  await a.save()
  await eventually(() => a.status.allInnerTexts(), ['Сохранено'])
  assert.deepEqual(await drafts(), ['Draft B'])
  await b.save()
  await eventually(() => b.status.allInnerTexts(), ['Сохранено'])
  assert.deepEqual(await drafts(), [])

  // A recording that a tab leaves behind joins the draft of that tab, not the other one.
  await browser.grantPermissions(['microphone'])
  const voices = async () => {
    const keys = await database<string[]>('drafts', 'getAllKeys')
    const saved = await Promise.all(
      keys.map((key) => database<{ comment: string; audio?: { data: string } }>('drafts', 'get', key)),
    )
    return Object.fromEntries(saved.map(({ comment, audio }) => [comment, audio?.data]))
  }
  await a.type('Voice A')
  await a.speak()
  await a.stop()
  await eventually(async () => !!(await voices())['Voice A'], true)
  const before = (await voices())['Voice A']
  await b.type('Voice B')
  await eventually(drafts, ['Voice A', 'Voice B'])
  await b.speak()
  await other.goto('about:blank')
  await eventually(async () => !!(await voices())['Voice B'], true)
  assert.equal((await voices())['Voice A'], before)
}
