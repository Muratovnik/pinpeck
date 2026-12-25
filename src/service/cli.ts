// The terminal runs outside the browser profile and cannot read its editor preferences.
const russian = process.env.PINPECK_LANGUAGE === 'ru'
export const cli = russian
  ? {
      browser: 'Укажите путь к Chromium или Chrome for Testing в переменной CHROMIUM.',
      build: 'Сначала выполните pnpm build.',
      ready: 'Готово к запуску',
      profile: 'Недопустимый путь к профилю',
      server: 'Не удалось запустить локальный сервер. Проверьте порт 43317.',
      pair: 'При первом запуске вставьте ключ в настройки Pinpeck. Не передавайте ключ другим людям.',
      start:
        'Откройте веб-страницу в новом окне и нажмите Alt+Shift+Q. Оставьте это окно открытым до завершения работы.',
      key: 'Ключ подключения Pinpeck',
      emptyKey: 'Ключ подключения пуст.',
      compacted: 'База заметок сжата, остатки удалённых заметок стёрты. Размер в КиБ до и после',
      busy: 'База заметок занята, сжатие не завершено. Закройте редакторы Pinpeck и клиентов MCP, остановите сервер и повторите команду. Заметки не изменились.',
    }
  : {
      browser: 'Set CHROMIUM to the path of Chromium or Chrome for Testing.',
      build: 'Run pnpm build first.',
      ready: 'Ready to start',
      profile: 'Invalid browser profile path.',
      server: 'Could not start the local server. Check port 43317.',
      pair: 'On first use, paste the pairing key into Pinpeck settings. Keep the key private.',
      start: 'Open a web page in the new window and press Alt+Shift+Q. Keep this window open while you work.',
      key: 'Pinpeck pairing key',
      emptyKey: 'Empty pairing key',
      compacted: 'Notes database compacted, remains of deleted notes erased. Size in KiB before and after',
      busy: 'The notes database is in use, so compacting did not finish. Close Pinpeck editors and MCP clients, stop the server and run the command again. No notes changed.',
    }
