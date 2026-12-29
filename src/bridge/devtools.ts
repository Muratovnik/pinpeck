import { language, setLanguage, t } from '#src/locale/index.ts'

const { panels, inspectedWindow } = chrome.devtools
if (!location.search) {
  panels.elements.createSidebarPane('Pinpeck', (pane) => pane.setPage('devtools.html?selection'))
} else {
  setLanguage(chrome.i18n.getUILanguage().startsWith('ru') ? 'ru' : 'en')
  document.documentElement.lang = language()
  const button = document.querySelector('button')!
  const status = document.querySelector('[role=status]')!
  button.textContent = t('app.devtoolsAdd')
  button.hidden = false
  panels.elements.onSelectionChanged.addListener(() => {
    status.textContent = ''
  })
  button.onclick = () => {
    inspectedWindow.eval<string>(
      'globalThis.pinpeckAdd?.($0)',
      { useContentScriptContext: true },
      (result, error) => {
        if (error || !result) status.textContent = t('app.devtoolsOpen')
        else if (result === 'added') status.textContent = t('app.devtoolsAdded')
        else if (result === 'selected') status.textContent = t('app.devtoolsSelected')
        else if (result === 'capturing') status.textContent = t('app.devtoolsCapturing')
        else if (result === 'invalid') status.textContent = t('app.devtoolsInvalid')
        else status.textContent = t('app.devtoolsUnavailable')
      },
    )
  }
}
