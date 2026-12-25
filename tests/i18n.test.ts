import test from 'node:test'
import assert from 'node:assert/strict'
import { language, resources, setLanguage, t } from '#src/locale/index.ts'

test('English is the initial language and the active locale changes synchronously', () => {
  assert.equal(language(), 'en')
  assert.equal(t('editor.language'), 'Language')
  setLanguage('ru')
  try {
    assert.equal(t('editor.language'), 'Язык')
    assert.match(t('app.serverError', { status: 500 }), /код 500/)
  } finally {
    setLanguage('en')
  }
  assert.equal(t('editor.language'), 'Language')
})

test('a hint names the screenshot option exactly as the list shows it', () => {
  const hints = ['app.restored', 'app.unavailable', 'app.zoomed', 'editor.saveNeedsShot'] as const
  try {
    for (const language of ['en', 'ru'] as const) {
      setLanguage(language)
      for (const key of hints) assert.ok(t(key).includes(t('editor.off')), language + ' ' + key)
      assert.ok(t('app.tooLarge').includes(t('editor.detail')))
    }
  } finally {
    setLanguage('en')
  }
})

test('each translation preserves the variables embedded in its English source', () => {
  const variables = (s: string) => s.match(/{{[^}]+}}/g)?.sort() ?? []
  for (const [section, messages] of Object.entries(resources.en.translation)) {
    const translated: Record<string, string> =
      resources.ru.translation[section as keyof typeof resources.ru.translation]
    assert.deepEqual(Object.keys(translated).sort(), Object.keys(messages).sort())
    for (const [key, original] of Object.entries(messages)) {
      const label = section + '.' + key
      assert.ok(translated[key].trim(), label)
      assert.doesNotMatch(original, /[а-яё]/i, label)
      assert.deepEqual(variables(translated[key]), variables(original), label)
    }
  }
})
