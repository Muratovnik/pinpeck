import { createInstance } from 'i18next'
import * as app from '#src/locale/app.ts'
import * as editor from '#src/locale/editor.ts'
import * as studio from '#src/locale/studio.ts'
import * as inspect from '#src/locale/inspect.ts'

export type Language = 'en' | 'ru'
export const resources = {
  en: { translation: { app: app.en, editor: editor.en, studio: studio.en, inspect: inspect.en } },
  ru: { translation: { app: app.ru, editor: editor.ru, studio: studio.ru, inspect: inspect.ru } },
}

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: typeof resources.en
    enableSelector: false
  }
}

// All messages ship with the extension. Lit escapes interpolated DOM text.
const locale = createInstance()
void locale.init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  initAsync: false,
  enableSelector: false,
  interpolation: { escapeValue: false },
})

export const t = locale.t
export function language(): Language {
  return locale.language === 'ru' ? 'ru' : 'en'
}
export function setLanguage(next: Language) {
  if (language() !== next) void locale.changeLanguage(next)
}
