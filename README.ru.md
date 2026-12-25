<p align="center"><img src="assets/pinpeck.svg" width="72" height="72" alt=""></p>
<h1 align="center">Pinpeck</h1>
<p align="center">Выделите элементы на странице и покажите агенту, что нужно изменить.</p>
<p align="center"><a href="README.md">English</a> · <strong>Русский</strong></p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Muratovnik/pinpeck?style=flat-square" alt="Лицензия MIT"></a>
  <a href="https://github.com/Muratovnik/pinpeck/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Muratovnik/pinpeck/ci.yml?branch=main&label=checks&style=flat-square" alt="Статус CI"></a>
  <a href="https://github.com/Muratovnik/pinpeck/releases/latest"><img src="https://img.shields.io/github/v/release/Muratovnik/pinpeck?label=release&style=flat-square" alt="Последний выпуск"></a>
</p>

![В боковой панели Pinpeck выбраны три маршрута. «Зеркальное озеро» отмечено как образец.](assets/editor-ru.png)

> Выровняй кнопки в `@1` и `@3` по кнопке `@2`. Оставь текст и иллюстрации как есть.

В описании среднего маршрута на строку больше, и кнопка оказалась ниже соседних. Выделите три карточки, назначьте «Зеркальному озеру» роль **Образец** и напишите заметку. Каждая ссылка с `@` указывает на конкретный элемент страницы. Агент видит, какие кнопки сдвинуть и какую оставить на месте.

Pinpeck состоит из расширения для Chrome и сервиса на вашем компьютере. Агент получает заметки из сервиса по протоколу Model Context Protocol (MCP), правит код и может ответить под заметкой.

## Возможности

- **Выделить сразу несколько элементов** щелчками, прямоугольником или лассо и назначить каждому роль: **Изменить**, **Образец** или **Сохранить**.
- **Подсказать агенту место в коде.** В заметке есть тег, классы, тестовые идентификаторы и первые слова каждого элемента. На странице в режиме разработки на Vue, React, Svelte или Astro к ним добавятся файлы компонентов.
- **Разметить снимок** стрелками, рисунками и комментариями с номерами и закрыть маской то, чего агенту видеть не нужно.
- **Поправить саму страницу**: текст, размеры, отступы, порядок, цвета и шрифт. Правки видите только вы, а агент получает точные значения для кода.
- **Показать до восьми состояний в одной заметке**, например страницу до и после открытия меню, со списком изменений.
- **Сказать голосом.** Pinpeck расшифровывает русскую и английскую речь на вашем компьютере.
- **Скопировать элементы в Figma** слоями с редактируемым текстом или приложить к заметке фрейм из Figma.
- **Прочитать ответ агента** под заметкой: что он сделал или что хочет уточнить.

Подробнее обо всём этом в [руководстве](docs/ru/guide.md).

## Установка

### Пакет для Windows

Понадобятся Windows x64, Google Chrome 141 или новее и PowerShell 5.1 или 7. Node.js входит в пакет.

1. Вставьте команду в PowerShell. Первая строка разрешает сценарии только в этом окне. Остальное скачивает установщик и сверяет его SHA-256, а установщик проверяет пакет перед распаковкой.

   ```powershell
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
   & {
       $ErrorActionPreference = 'Stop'
       $release = Invoke-RestMethod 'https://api.github.com/repos/Muratovnik/pinpeck/releases/latest'
       $asset = $release.assets | Where-Object name -eq 'install.ps1'
       if ($asset.digest -notmatch '^sha256:[0-9a-f]{64}$') { throw 'Missing installer checksum' }
       $file = Join-Path $env:TEMP ("pinpeck-" + [guid]::NewGuid() + ".ps1")
       try {
           Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $file
           if ("sha256:" + (Get-FileHash -LiteralPath $file).Hash -ne $asset.digest) { throw 'Checksum mismatch' }
           & $file
       } finally {
           if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
       }
   }
   ```

2. Установщик откроет папку `extension`. В Chrome откройте `chrome://extensions`, включите **Режим разработчика**, нажмите **Загрузить распакованное расширение**, вставьте `%LOCALAPPDATA%\Pinpeck\current\extension` в адресную строку окна и выберите эту папку. Не выключайте режим разработчика, иначе Chrome отключит расширение.

[Установка из скачанных файлов, обновление, откат и удаление](docs/ru/windows.md)

### Из исходников

На Linux проходят сборка и модульные тесты, но в браузере редактор там не пробовали. На macOS ничего не проверяли. Понадобятся Git, Node.js 24, pnpm и Chrome 141 или новее.

```sh
git clone https://github.com/Muratovnik/pinpeck.git
cd pinpeck
pnpm install --frozen-lockfile
pnpm build
pnpm server
```

Загрузите папку `dist` на странице `chrome://extensions`, как описано выше. Откройте Pinpeck на любой веб-странице, вставьте ключ из окна сервера в поле **Settings → Pairing key** и нажмите **Pair**. Держите ключ в секрете, а терминал открытым.

## Подключить агента

После установки пакета для Windows выполните в PowerShell команду для своего клиента.

**Claude Code**

```powershell
claude mcp add -s user pinpeck -- "$env:LOCALAPPDATA\Pinpeck\current\node.exe" "$env:LOCALAPPDATA\Pinpeck\current\server.mjs" mcp
```

**Codex**

```powershell
codex mcp add pinpeck -- "$env:LOCALAPPDATA\Pinpeck\current\node.exe" "$env:LOCALAPPDATA\Pinpeck\current\server.mjs" mcp
```

**Другой клиент**, который запускает локальные серверы MCP через `stdio`. Команда выведет настройку в распространённом формате `mcpServers` с путями вашего компьютера:

```powershell
$dir = "$env:LOCALAPPDATA\Pinpeck\current"
@{ mcpServers = @{ pinpeck = @{ command = "$dir\node.exe"; args = @("$dir\server.mjs", 'mcp') } } } | ConvertTo-Json -Depth 4
```

**Из исходников**: выполните строку для своего клиента в папке `pinpeck`.

```sh
claude mcp add -s user pinpeck -- node "$PWD/src/service/main.ts" mcp
codex mcp add pinpeck -- node "$PWD/src/service/main.ts" mcp
```

Затем начните новую сессию агента. [Подробнее об агентах и инструментах MCP](docs/ru/agents.md)

## Первая заметка

1. Откройте страницу своего проекта, например `http://localhost:3000`. Нажмите значок Pinpeck или **Alt+Shift+Q**. Значки новых расширений Chrome держит в меню **Расширения** (кусочек пазла), там значок можно закрепить.
2. Сначала интерфейс на английском. Чтобы переключить его, выберите **Settings → Language → Русский**.
3. Щёлкните по элементу и напишите, что изменить. Щелчок с Ctrl добавит ещё один элемент. Сначала снимки выключены. Чтобы приложить их, выберите **Фрагмент и экран** в строке **Снимки**.
4. Проверьте **Предпросмотр для агента** в панели и нажмите **Сохранить** или **Ctrl+Enter**.
5. В сессии агента, открытой в вашем проекте, назовите адрес страницы и попросите:

   > Прочитай открытые заметки Pinpeck для http://localhost:3000 и внеси правки.

Агент найдёт заметку через `list_notes` и откроет её через `read_note`. Когда он её закроет, в разделе **Заметки** у неё появится отметка **Готово** и ответ агента, если он его оставил.

![Две заметки в списке Pinpeck. Под одной агент задал вопрос, другая закрыта с ответом.](assets/reply-ru.png)

## Что получает агент

Заметки и снимки лежат в базе на вашем компьютере. У Pinpeck нет учётной записи и сервера в интернете. Агент получает заметку, когда запросит её. Если его модель работает в облаке, прочитанное уходит туда.

Агент получает ваш комментарий, сведения об элементах и заголовок страницы, а по запросу и снимки. Вместо адресов электронной почты, ссылок, телефонов и похожих на коды строк в текстах страницы стоит `…`. Адрес страницы передаётся целиком, вместе с параметрами. Имена и домашние адреса Pinpeck не распознаёт, а на снимке видно всё, что было на экране. Закройте личное маской.

**В заметках могут оказаться персональные данные.** Перед сохранением проверьте **Предпросмотр для агента** и снимки. [Что передаётся, скрывается и хранится](docs/ru/privacy.md)

## Ограничения

- Редактор проверен только на Windows x64. На Linux запускали лишь сборку и модульные тесты, на macOS пока ничего.
- Расширения нет в Chrome Web Store, его нужно загружать распакованным.
- Pinpeck работает на страницах HTTP и HTTPS, но не на локальных файлах и служебных страницах Chrome.
- Figma не описывает формат своего буфера обмена. После её обновления копирование может не работать, пока не обновится Pinpeck.

## Документация

[Руководство по редактору](docs/ru/guide.md) · [Агенты и инструменты MCP](docs/ru/agents.md) · [Данные и хранение](docs/ru/privacy.md) · [Пакет для Windows](docs/ru/windows.md)

## Участие в разработке

[Как собрать, проверить и изменить Pinpeck](CONTRIBUTING.md) (англ.). Об ошибках пишите в [GitHub Issues](https://github.com/Muratovnik/pinpeck/issues), без настоящих заметок и ключа подключения. Об уязвимостях сообщайте по [политике безопасности](SECURITY.md) (англ.).

## Лицензия

[MIT](LICENSE)
