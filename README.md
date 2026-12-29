<p align="center"><img src="assets/pinpeck.svg" width="72" height="72" alt=""></p>
<h1 align="center">Pinpeck</h1>
<p align="center">Point to elements on a web page and give your coding agent a note it can act on.</p>
<p align="center"><strong>English</strong> · <a href="README.ru.md">Русский</a></p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Muratovnik/pinpeck?style=flat-square" alt="MIT license"></a>
  <a href="https://github.com/Muratovnik/pinpeck/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Muratovnik/pinpeck/ci.yml?branch=main&label=checks&style=flat-square" alt="CI status"></a>
  <a href="https://github.com/Muratovnik/pinpeck/releases/latest"><img src="https://img.shields.io/github/v/release/Muratovnik/pinpeck?label=release&style=flat-square" alt="Latest release"></a>
</p>

![Pinpeck selects three trail cards and marks Mirror Lake as the reference in the side panel](assets/editor-en.png)

> Align the buttons in `@1` and `@3` with `@2`. Keep the text and images as they are.

The middle card has an extra line of text, so its button sits lower than the others. Select all three cards, set Mirror Lake to **Reference** and write the note. Each `@` points to a real page element, so the agent can tell which buttons to move and which one to leave alone.

Pinpeck is a Chrome extension with a service on your computer. The agent reads your notes from the service over the Model Context Protocol (MCP), changes the code and can answer under the note.

## What you can do

- **Select several elements at once** with clicks, a rectangle or a lasso, and give each a role: **Change**, **Reference** or **Keep**.
- **Lead the agent to the code.** A note names the tag, classes, test IDs and first words of each element. On a development build made with Vue, React, Svelte or Astro it also names the component files.
- **Mark up screenshots** with arrows, drawings and numbered comments. Cover what the agent shouldn’t see with a mask.
- **Edit the page itself**: text, sizes, spacing, order, colors and type. Only you see the edits. The agent gets them as exact values for the code.
- **Show up to eight states in one note**, for example before and after a menu opens, with a list of what changed. You can also [capture animation frames with timestamps](docs/guide.md#show-several-states).
- **Speak instead of typing.** Pinpeck can write down Russian and English speech on your own computer.
- **Copy elements to Figma** as layers with editable text, or attach a Figma frame to a note.
- **Read the agent’s answer** under the note: what it did, or what it needs from you.

[The guide](docs/guide.md) describes each of these.

## Install

Chrome counts the **Pinpeck** pane in DevTools as access to all sites. Use it to [add an element from the Elements tree](docs/guide.md#select-elements) to an open note.

### Windows package

You need Windows x64, Google Chrome 141 or newer, and PowerShell 5.1 or 7. Node.js is included.

1. Paste this into PowerShell. The first line allows scripts in this window only. The rest downloads the installer and checks its SHA-256, and the installer checks the package before unpacking it.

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

2. The installer opens the `extension` folder. In Chrome, go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, paste `%LOCALAPPDATA%\Pinpeck\current\extension` into the address bar of the window and select that folder. Leave Developer mode on, or Chrome turns the extension off.

[Installing from downloaded files, updates, rollback and removal](docs/windows.md)

### From source

For Linux, macOS and development. So far the editor has been tried in a browser only on Windows. You need Git, Node.js 24, pnpm and Chrome 141 or newer.

```sh
git clone https://github.com/Muratovnik/pinpeck.git
cd pinpeck
pnpm install --frozen-lockfile
pnpm build
pnpm server
```

Load the `dist` folder in `chrome://extensions` as above. Open Pinpeck on any web page, paste the key that the server printed into **Settings → Pairing key** and click **Pair**. Keep the key private and the terminal open.

## Connect your agent

With the Windows package, run the command for your client in PowerShell.

**Claude Code**

```powershell
claude mcp add -s user pinpeck -- "$env:LOCALAPPDATA\Pinpeck\current\node.exe" "$env:LOCALAPPDATA\Pinpeck\current\server.mjs" mcp
```

**Codex**

```powershell
codex mcp add pinpeck -- "$env:LOCALAPPDATA\Pinpeck\current\node.exe" "$env:LOCALAPPDATA\Pinpeck\current\server.mjs" mcp
```

**Another client** that starts local MCP servers over `stdio`. This prints an entry in the `mcpServers` format, with the paths on your computer:

```powershell
$dir = "$env:LOCALAPPDATA\Pinpeck\current"
@{ mcpServers = @{ pinpeck = @{ command = "$dir\node.exe"; args = @("$dir\server.mjs", 'mcp') } } } | ConvertTo-Json -Depth 4
```

**From source**, run the line for your client in the `pinpeck` folder:

```sh
claude mcp add -s user pinpeck -- node "$PWD/src/service/main.ts" mcp
codex mcp add pinpeck -- node "$PWD/src/service/main.ts" mcp
```

Then start a new session of the agent. [More about agents and the MCP tools](docs/agents.md)

## Your first note

1. Open a page of your project, for example `http://localhost:3000`. Click the Pinpeck icon or press **Alt+Shift+Q**. Chrome keeps the icons of new extensions in the **Extensions** menu (the puzzle piece). The editor opens in a window over the page. To dock it as in the pictures, choose **Settings → Editor placement → Right**.
2. Click an element and type what should change. Ctrl+click adds more elements. Screenshots are off at first: to add them, choose **Both** under **Screenshots**.
3. Look through **Agent preview** in the panel, then click **Save** or press **Ctrl+Enter**.
4. In an agent session opened in your project, ask with the address of the page:

   > Read the open Pinpeck notes for http://localhost:3000 and make the changes.

The agent finds the note with `list_notes` and opens it with `read_note`. When it closes the note, **Notes** in Pinpeck shows it as **Resolved**, with the agent’s answer if it left one.

![Two notes in the Pinpeck list. Under one the agent asks a question, the other is resolved with an answer.](assets/reply-en.png)

## What the agent gets

Notes and screenshots stay in a database on your computer. Pinpeck has no account and no server on the internet. An agent gets a note when it asks for it, and an agent with a cloud model sends what it reads to that model.

The agent gets your comment, the elements, the page title and the page address with its parameters, and the screenshots on request. Email addresses, links, phone numbers and code-like strings in page texts are replaced with `…`. Pinpeck doesn’t recognize names or postal addresses, and a screenshot shows whatever was on the screen.

**Notes can hold personal data.** Before you save, check **Agent preview** and cover private parts of the screenshots with a mask. [What is sent, hidden and stored](docs/privacy.md)

## Limits

- The extension isn’t in the Chrome Web Store, and Pinpeck doesn’t tell you about new versions. Subscribe to them on GitHub with **Watch → Custom → Releases**.
- Pinpeck works on HTTP and HTTPS pages, not on local files or Chrome’s own pages.
- Figma doesn’t document its clipboard format. A Figma update can break copying until Pinpeck is updated.

## Contributing

[How to build, check and change Pinpeck](CONTRIBUTING.md). Report problems in [GitHub Issues](https://github.com/Muratovnik/pinpeck/issues) without real notes or pairing keys, and vulnerabilities as the [security policy](SECURITY.md) says.

## License

[MIT](LICENSE)
