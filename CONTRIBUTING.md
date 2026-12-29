# Contributing

Report a problem or suggest a change in [GitHub Issues](https://github.com/Muratovnik/pinpeck/issues). For a problem, name the version of Pinpeck, Chrome and your system, the steps and what you saw. Leave out real notes, screenshots, page addresses and the pairing key. Report vulnerabilities as the [security policy](SECURITY.md) says.

For a larger change, open an issue before you write the code.

## Set up

You need Git, Node.js 24 and pnpm. Development happens on Windows. CI also builds the project and runs the unit tests on Linux and macOS.

```sh
git clone https://github.com/Muratovnik/pinpeck.git
cd pinpeck
pnpm install --frozen-lockfile
pnpm exec playwright-core install chromium
pnpm build
```

The fourth command downloads the Chromium that the trial profile and the browser checks use. To use another Chromium or Chrome for Testing, version 141 or newer, set `CHROMIUM` to its executable. The regular Chrome doesn’t load an extension from the command line.

### Try your build

```sh
pnpm trial
```

This opens a separate browser profile with the extension loaded and runs the local server until you close that browser. On first use, paste the key from the terminal into **Settings → Pairing key**. On Windows, `Pinpeck.cmd` in the project folder does the same.

To use your regular profile, close the trial browser first: only one server can use the port. Then follow [From source](README.md#from-source) in the README.

The messages in the terminal are in English. Set `PINPECK_LANGUAGE=ru` for Russian.

## How the code is organized

The page starts in [editor/main.ts](src/editor/main.ts). The folders of `src`:

| Folder    | What it does                                                                |
| --------- | --------------------------------------------------------------------------- |
| `editor`  | Coordinates the parts below on the page                                     |
| `pick`    | Selection                                                                   |
| `inspect` | Reads elements and their styles, and writes the text of a note              |
| `edits`   | Edits on the page                                                           |
| `ui`      | Controls                                                                    |
| `studio`  | Markup of screenshots                                                       |
| `voice`   | Recording                                                                   |
| `speech`  | Turns speech into text                                                      |
| `layers`  | Layers copied in Figma                                                      |
| `figma`   | Copies elements of the page for Figma                                       |
| `bridge`  | The background worker, the side panel, DevTools and extension storage       |
| `service` | The local server, native messaging and MCP                                  |
| `model`   | Types of notes, geometry and rules that the extension and the service share |
| `locale`  | Interface texts in English and Russian                                      |

[The architecture test](tests/architecture.test.ts) says which folder may import which and rejects circular imports.

Vite builds the content script, the background worker, the side panel and the DevTools page into `dist`. [package.json](package.json) maps the imports `#src/`, `#scripts/` and `#assets/`. All icons are made from [the vector logo](assets/pinpeck.svg).

## Check a change

While you edit, run the tests of what you change: `node --test tests/<file>.test.ts`, and `pnpm e2e <scenario>` for behavior in the browser. Before a pull request, run

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm e2e
```

`pnpm lint:fix` and `pnpm format` fix what they can.

- **Unit tests** use a database and a port of their own.
- **Browser scenarios** are the files in `scripts/checks`. `pnpm e2e` runs them all against a local page in a separate profile, and `pnpm e2e capture undo` runs the ones you name. The scenario `keyboard` needs Windows: it presses the shortcuts in a browser on a separate desktop that is never shown, so your windows keep the focus. Only the test build can be controlled from outside.
- **Speech** is replaced by a small stand-in there. `pnpm speech` tries the real model on a sentence spoken by the Russian voice of Windows. The first run downloads the model into `tmp/speech-check`. To use your own recording, run `pnpm speech speech.wav`.

Keep the texts of both languages in step: `src/locale`, `README.md` with `README.ru.md`, and `docs` with `docs/ru`. After a visible change to the editor or the markup, take the pictures of the documentation again with `pnpm pictures` on Windows and look at them. They show [a made-up site](scripts/waymark.html).

A note can contain anything that was on a screen. Keep its text, page address and pictures out of logs, test data and reports.

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org), for example `fix: keep the draft after a reload`. The changelog is made from them.

## Build the Windows package

On Windows x64 with an official signed Node.js 24, run

```powershell
pnpm package:windows
pnpm test:windows
```

The first command puts `install.ps1` and `Pinpeck-win-x64.zip` into `release`. Building the same revision twice gives the same archive. The second one installs the package into a temporary folder with Windows PowerShell and, if you have it, PowerShell 7. It checks rollback, the cleanup of old copies and notes shared with the previous version from Git history. Then it copies an element for Figma in Chromium and talks to the packaged service, the native host and the MCP server.

To publish from a fork, build with `pnpm package:windows -Repository owner/repo` and change the address in the install command.

## Release

Run `.\.github\relkit.ps1 audit`, or `.github/relkit audit` outside Windows. It checks the publication rules and links. Building publishes nothing: attach both files from `release` to a GitHub release with the tag `v<version from package.json>`.
