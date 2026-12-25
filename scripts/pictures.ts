import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, eventually, type Run } from '#scripts/check-context.ts'
import { launchExtension } from '#scripts/chromium.ts'
import type { Note } from '#src/model/note.ts'
import { root } from '#scripts/paths.ts'
import { startService } from '#scripts/test-service.ts'

/** Takes the pictures of the documentation over the made-up site. Needs `pnpm build`, as the browser checks do. */
const texts = {
  en: {
    comment: 'Align the buttons in @1 and @3 with @2. Keep the text and images as they are.',
    reply: 'Done. The buttons of all three cards are on one line, 21 px lower than before.',
    question: 'Make the card stand out as the walk of the week.',
    answer: 'Should the mark be a ribbon on the picture or a colored border?',
    title: 'Lakeside trail',
  },
  ru: {
    comment: 'Выровняй кнопки в @1 и @3 по кнопке @2. Оставь текст и иллюстрации как есть.',
    reply: 'Готово. Кнопки всех трёх карточек стоят на одной линии, на 21 px ниже, чем раньше.',
    question: 'Выдели карточку как маршрут недели.',
    answer: 'Как выделить: лентой на картинке или цветной рамкой?',
    title: 'Тропа у озера',
  },
}
const size = { width: 1320, height: 812 }
/** Space between the selection and the cards. */
const gap = 8

const tmp = join(root, 'tmp')
mkdirSync(tmp, { recursive: true })
process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp
const extension = join(tmp, 'browser')
const html = readFileSync(fileURLToPath(import.meta.resolve('#scripts/waymark.html')))
const assets = join(root, 'assets')

async function take(run: Run, language: keyof typeof texts) {
  // The list shows the notes of one site, so each language has a site of its own.
  const project = 'http://localhost:' + (language === 'ru' ? 46566 : 46565)
  const browser = await launchExtension(extension)
  try {
    const context = await createContext(browser, run, project, {
      settings: { language, commentInPanel: true },
    })
    const { page, start, root, btn, comment, shot, count, drag, studio, mark, plane, output } = context
    const { notes, call } = context
    await page.setViewportSize(size)
    await page.route(project + '/**', (route) => route.fulfill({ contentType: 'text/html', body: html }))
    await page.goto(project + '/' + (language === 'ru' ? '?ru' : ''))
    const boxes = (selector: string) =>
      page.locator(selector).evaluateAll((all) =>
        all.map((el) => {
          const { x, y, width: w, height: h } = el.getBoundingClientRect()
          return { x, y, w, h }
        }),
      )
    const cards = await boxes('article')
    const buttons = await boxes('article a')
    assert.ok(
      buttons[1].y > buttons[0].y && buttons[0].y === buttons[2].y,
      'the note needs a lower middle button',
    )
    const left = cards[0].x - gap
    const top = cards[0].y - gap
    const right = cards[2].x + cards[2].w + gap

    await start()
    await btn('tool', 'box').click()
    await drag(left, top, right, cards[0].y + cards[0].h + gap)
    await eventually(count, 3)
    await root.locator('select[data-action=purpose]').nth(1).selectOption('sample')
    await comment.fill(texts[language].comment)
    await shot.selectOption('pair')

    await btn('openPicture', 'close').click()
    const stage = (await plane.boundingBox())!
    // The hidden finished picture lies exactly where the one under the marks is drawn.
    const picture = await output.evaluate((image) => {
      const { e, f } = new DOMMatrix((image as HTMLElement).style.transform)
      return { x: e, y: f, width: parseFloat((image as HTMLElement).style.width) }
    })
    // It has the same space around the selection as the selection has around the cards.
    const scale = picture.width / (right - left + 2 * gap)
    const at = (x: number, y: number): [number, number] => [
      stage.x + picture.x + (x - left + gap) * scale,
      stage.y + picture.y + (y - top + gap) * scale,
    ]
    for (const { x, y, w } of [buttons[0], buttons[2]]) {
      await mark('arrow').click()
      await drag(...at(x + w - 10, y - 38), ...at(x + w - 68, y + 2))
    }
    await mark('box').click()
    const { x, y, w, h } = buttons[1]
    await drag(...at(x - 6, y - 6), ...at(x + w + 6, y + h + 6))
    await mark('arrow').click()
    await page.mouse.move(size.width / 2, size.height - 20)
    await page.screenshot({ path: join(assets, `studio-${language}.png`) })

    await mark('done').click()
    await studio.waitFor({ state: 'hidden' })
    await root.locator('.captures[aria-busy=false]').waitFor()
    await page.mouse.move(size.width / 3, size.height - 40)
    await page.screenshot({ path: join(assets, `editor-${language}.png`) })

    // An agent asks about one note, does the other and closes it.
    const { reply, question, answer, title } = texts[language]
    const save = async (text: string) => {
      await comment.fill(text)
      await btn('save').click()
      await eventually(async () => (await notes()).some((note: Note) => note.comment === text), true)
    }
    await save(texts[language].comment)
    await btn('mode', 'edit').click()
    await btn('tool', 'comment').click()
    await page.mouse.click(cards[1].x + 20, cards[1].y + 40)
    await eventually(count, 1)
    await save(question)
    const open: Note[] = await notes()
    const saved = (text: string) => {
      const { id, updated } = open.find((note) => note.comment === text)!
      return { id, updated }
    }
    await call('reply_to_note', { ...saved(question), reply: answer })
    await page.addStyleTag({ content: 'article:not(:nth-of-type(2)) a{margin-top:45px}' })
    await btn('mode', 'list').click()
    await btn('retry').click()
    await call('resolve_note', { ...saved(texts[language].comment), reply })
    await btn('retry').click()
    await root.locator('.reply').filter({ hasText: reply }).waitFor()
    // Without the time of the run, the same pictures come out of every run.
    await root.locator('.note time').evaluateAll((all, language) => {
      const time = new Date(2026, 0, 15, 10, 30)
      for (const el of all)
        el.textContent = time.toLocaleString(language, { dateStyle: 'short', timeStyle: 'short' })
    }, language)
    await page.mouse.move(size.width / 3, size.height - 40)
    await page.screenshot({ path: join(assets, `reply-${language}.png`) })

    // On the page as it was, the user types another title for one card and moves the button of another down.
    await btn('mode', 'edit').click()
    await page.reload()
    await start()
    await btn('tool', 'comment').click()
    const [, heading] = await boxes('article h2')
    await page.mouse.dblclick(heading.x + 40, heading.y + heading.h / 2)
    const field = root.locator('textarea.typing')
    await field.fill(title)
    await field.press('Enter')
    await field.waitFor({ state: 'detached' })
    await page.mouse.click(buttons[0].x + 8, buttons[0].y + 8)
    await root.locator('[data-shape=margin]').click()
    await root.locator('[data-handle="margin-top"]').focus()
    for (const key of ['Shift+ArrowUp', 'Shift+ArrowUp', 'ArrowUp']) await page.keyboard.press(key)
    await eventually(async () => (await boxes('article a'))[0].y, buttons[1].y)
    await root.locator('.captures[aria-busy=false]').waitFor()
    await page.mouse.move(size.width / 3, size.height - 40)
    await page.screenshot({ path: join(assets, `page-edit-${language}.png`) })
  } finally {
    await browser.close()
  }
}

/** The picture that GitHub shows with a link to the repository. It is uploaded in the settings there. */
async function social() {
  const data = (name: string, type: string) =>
    `data:image/${type};base64,` + readFileSync(join(assets, name)).toString('base64')
  const browser = await launchExtension(extension)
  try {
    const page = browser.pages()[0]
    await page.setViewportSize({ width: 1280, height: 640 })
    await page.setContent(`<style>
      body{margin:0;height:640px;overflow:hidden;background:linear-gradient(120deg,#1d2935,#364e68);color:#fff;font-family:'Segoe UI',sans-serif}
      main{position:absolute;left:72px;top:0;width:440px;height:640px;display:flex;flex-direction:column;justify-content:center}
      h1{margin:28px 0 14px;font-size:84px;line-height:1;font-weight:600;letter-spacing:-2px}
      p{margin:0;font-size:32px;line-height:42px;color:#d5e1ec}
      div{position:absolute;left:570px;top:72px;width:1000px;border-radius:16px;overflow:hidden;box-shadow:0 24px 70px #0009}
      div img{display:block;width:100%}
      blockquote{position:absolute;left:660px;top:500px;width:500px;margin:0;padding:24px 28px;border-radius:16px;background:#1b1b1b;box-shadow:0 16px 48px #0009;font-size:25px;line-height:35px}
      b{color:#ffb797;font-weight:600}
    </style>
    <main><img src="${data('pinpeck.svg', 'svg+xml')}" width="132" height="132"><h1>Pinpeck</h1><p>Point to elements on a web page and give your coding agent a note it can act on.</p></main>
    <div><img src="${data('editor-en.png', 'png')}"></div>
    <blockquote>${texts.en.comment.split('. ')[0].replace(/@\d/g, '<b>$&</b>')}</blockquote>`)
    await page.locator('div img').evaluate((image: HTMLImageElement) => image.decode())
    await page.screenshot({ path: join(assets, 'social.png') })
  } finally {
    await browser.close()
  }
}

const { run, stop } = await startService(tmp)
try {
  for (const language of ['en', 'ru'] as const) await take(run, language)
  await social()
} finally {
  await stop()
}
