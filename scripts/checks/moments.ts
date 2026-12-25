import assert from 'node:assert/strict'
import type { Change, Step } from '#src/model/note.ts'
import { eventually, type Context } from '#scripts/check-context.ts'

// Two questions wait for an answer. The second one has no conditions, so its card is wider, and the
// page has an address for each of them.
const questions = `
  <style>
    body{margin:0;font:16px Arial;background:#e5e9f1}
    main{display:grid;grid-template-columns:220px 1fr;gap:16px;padding:24px}
    .row{display:block;width:100%;padding:12px;border:0;background:white;text-align:left}
    .row.chosen{background:#bcd3ee}
    .card{display:grid;grid-template-columns:1fr 200px;gap:12px;padding:16px;background:white}
    .card.wide{grid-template-columns:1fr}
    .count{padding-left:120px}.wide+.count{padding-left:20px}
    .conditions{background:#eee;padding:12px}
  </style>
  <main>
    <nav aria-label="Вопросы">
      <button class="row" id="first" aria-selected="true">Цвет кнопки</button>
      <button class="row" id="second" aria-selected="false">Срок хранения</button>
      <input id="search" placeholder="Поиск">
    </nav>
    <div id="view"></div>
  </main>
  <script>
    const all = {
      first: { title: 'Какой цвет выбрать?', aside: true, number: 1 },
      second: { title: 'Сколько хранить записи?', aside: false, number: 2 },
    }
    function show(id) {
      const { title, aside, number } = all[id]
      view.innerHTML =
        '<section class="card' + (aside ? '' : ' wide') + '"><h2>' + title + '</h2>' +
        (aside ? '<aside class="conditions"><h3>Условия</h3><p>Нужен ответ до пятницы</p></aside>' : '') +
        '</section><p class="count">Вопрос <b>' + number + '</b> из 2</p>'
      for (const row of document.querySelectorAll('.row')) {
        row.classList.toggle('chosen', row.id === id)
        row.setAttribute('aria-selected', String(row.id === id))
      }
    }
    for (const row of document.querySelectorAll('.row'))
      row.onclick = () => {
        history.pushState(null, '', '?q=' + row.id)
        show(row.id)
      }
    show('first')
  </script>`

type State = {
  number: number
  comment: string
  page?: string
  pictures: { view: string; width: number }[]
  pageData: { steps?: Step[]; changes?: Change[]; subjects: { ref: number; label: string }[] }
}

export async function check({
  page,
  project,
  visit,
  start,
  closeEditor,
  call,
  notes,
  root,
  btn,
  comment,
  shot,
  preview,
  count,
  database,
  worker,
  activeTab,
}: Context) {
  await visit('/questions', questions)
  await start()
  const home = page.url()
  const tile = (index: number) => root.locator(`[data-action=openMoment][data-index="${index}"]`)
  const pressed = (index: number) =>
    root.locator(`[data-action=openMoment][data-index="${index}"][aria-pressed=true]`)
  const pictured = () => btn('openPicture', 'close').waitFor()

  /** The editor lies over the page, so the mouse goes to the place of the element. */
  const pick = async (selector: string) => {
    const { x, y } = (await page.locator(selector).boundingBox())!
    await page.mouse.click(x + 5, y + 5)
  }
  await pick('.card')
  await shot.selectOption('close')
  await pictured()
  await comment.fill('Карточка @1 должна быть одной ширины')
  assert.equal(await tile(0).count(), 0, 'a note with one state shows a list of states')
  await btn('addMoment').click()

  // The page is free for the action that leads to the next state, and the editor writes it down.
  await btn('captureMoment').waitFor()
  assert.equal(await comment.inputValue(), '')
  assert.ok(await btn('save').isDisabled())
  await page.locator('#search').fill('слово из поиска')
  await page.locator('#second').click()
  assert.equal(page.url(), home + '?q=second')
  // The address has changed, and the note goes on.
  const recorded = root.locator('[data-steps]')
  await recorded.filter({ hasText: 'адрес /questions?q=…' }).waitFor()
  await recorded.filter({ hasText: 'щелчок button «Срок хранения»' }).waitFor()
  assert.doesNotMatch(await recorded.innerText(), /слово/)
  const tab = await activeTab()
  await worker.evaluate((id) => chrome.tabs.sendMessage(id, { pinpeck: 'interact' }, { frameId: 0 }), tab)
  await pressed(1).waitFor()
  await pictured()
  assert.equal(await count(), 1, 'the same card is not selected in the next state')
  const list = root.locator('[data-changes]')
  await list.locator('summary').click()
  for (const line of [
    /Исчезло: aside «Условия»/,
    /section «Сколько хранить записи\?».*class: \+wide|h2 · «Какой цвет выбрать\?» → «Сколько хранить записи\?»/,
    /p · «Вопрос 1 из 2» → «Вопрос 2 из 2» · сдвиг на/,
    /button «Срок хранения» · class: \+chosen · aria-selected: false → true/,
  ])
    await list.locator('li').filter({ hasText: line }).first().waitFor()
  await comment.fill('Здесь @1 шире')
  assert.match(await preview.locator('pre').textContent().then(String), /## Состояние 2/)

  // Each state has its own words and pictures.
  await tile(0).click()
  await pressed(0).waitFor()
  assert.equal(await comment.inputValue(), 'Карточка @1 должна быть одной ширины')
  await pictured()
  await tile(1).click()
  await pressed(1).waitFor()
  assert.equal(await comment.inputValue(), 'Здесь @1 шире')
  await pictured()

  // A third state, taken by the button. A new element has a number of its own.
  await btn('addMoment').click()
  await btn('captureMoment').waitFor()
  await page.locator('#first').click()
  await recorded.filter({ hasText: 'Цвет кнопки' }).waitFor()
  await btn('captureMoment').click()
  await pressed(2).waitFor()
  await pictured()
  await pick('#second')
  await root.locator('.captures[aria-busy=false]').waitFor()
  await root.locator('[data-action=reference][data-ref="2"]').waitFor()
  await comment.fill('Строка @2 без номера')

  // The draft keeps all of them for a page that is opened again.
  await closeEditor()
  await eventually(
    async () => (await database<{ moments?: unknown[] } | undefined>('drafts', 'get', home))?.moments?.length,
    3,
  )
  await visit('/questions')
  await start()
  await pressed(2).waitFor()
  assert.equal(await comment.inputValue(), 'Строка @2 без номера')
  await tile(1).click()
  await pressed(1).waitFor()
  assert.equal(await comment.inputValue(), 'Здесь @1 шире')
  await pictured()
  await btn('save').click()
  await eventually(async () => (await notes()).length, 1)
  await tile(0).waitFor({ state: 'detached' })

  const [listed] = await notes()
  assert.equal(listed.momentCount, 3)
  assert.equal(listed.page, home)
  const [text, ...pictures] = await call('read_note', { id: listed.id, views: ['close'], states: [1, 3] })
  const note = JSON.parse(text.text)
  assert.deepEqual(note.included, [
    { state: 1, view: 'close' },
    { state: 3, view: 'close' },
  ])
  assert.equal(pictures.length, 2)
  assert.notEqual(pictures[0].data, pictures[1].data)
  assert.equal(note.comment, 'Карточка @1 должна быть одной ширины')
  const [second, third] = note.states as State[]
  assert.equal(second.number, 2)
  assert.equal(second.comment, 'Здесь @1 шире')
  assert.equal(second.page, home + '?q=second')
  assert.deepEqual(
    second.pageData.steps!.map(({ kind, label, value }) => [kind, value ?? label]),
    [
      ['input', 'Поиск'],
      ['click', 'Срок хранения'],
      ['address', home + '?q=…'],
    ],
  )
  const changes = second.pageData.changes!
  const about = (what: string, tag: string) => changes.find((c) => c.what === what && c.tag === tag)
  assert.equal(about('gone', 'aside')?.label, 'Условия')
  assert.match(about('gone', 'aside')!.selector, /aside\.conditions$/)
  assert.deepEqual(about('changed', 'h2')?.text, {
    from: 'Какой цвет выбрать?',
    to: 'Сколько хранить записи?',
  })
  const counter = about('changed', 'p')!
  assert.deepEqual(counter.text, { from: 'Вопрос 1 из 2', to: 'Вопрос 2 из 2' })
  assert.ok(counter.moved)
  assert.equal(changes.filter(({ attributes }) => attributes?.includes('aria-selected')).length, 2)
  assert.equal(changes.find(({ ref }) => ref === 1)?.tag, 'section')
  assert.equal(third.comment, 'Строка @2 без номера')
  assert.deepEqual(
    third.pageData.subjects.map(({ ref }) => ref),
    [2],
  )
  assert.equal(third.pageData.changes!.find(({ what }) => what === 'appeared')?.label, 'Условия')
  assert.doesNotMatch(text.text, /слово из поиска/)

  // A saved note opens with its states. One of them can go, and the next then has the steps of both.
  await btn('mode', 'list').click()
  await root.locator('.note .badge[title="Состояния страницы"]').filter({ hasText: '3' }).waitFor()
  await btn('editNote').click()
  await pressed(0).waitFor()
  await tile(2).locator('img').waitFor()
  assert.equal(await comment.inputValue(), 'Карточка @1 должна быть одной ширины')
  await tile(1).click()
  await pressed(1).waitFor()
  page.once('dialog', (dialog) => void dialog.accept())
  await btn('removeMoment').click()
  await tile(2).waitFor({ state: 'detached' })
  assert.equal(await comment.inputValue(), 'Строка @2 без номера')
  await btn('save').click()
  await eventually(async () => (await notes())[0].momentCount, 2)
  const [short] = await call('read_note', { id: listed.id })
  const [last] = JSON.parse(short.text).states as State[]
  assert.equal(last.comment, 'Строка @2 без номера')
  assert.equal(last.pageData.steps!.filter(({ kind }) => kind === 'click').length, 2)
  assert.equal(project, new URL(home).origin)
}
