**English** · [Русский](ru/agents.md)

# Agents and MCP tools

An agent reads your notes through a local server that speaks the Model Context Protocol (MCP) over standard input and output (`stdio`). The [README](../README.md#connect-your-agent) has the commands that connect one. This page is for checking the connection, writing instructions for an agent or connecting a client of your own.

- [Check or remove the connection](#check-or-remove-the-connection)
- [Ask an agent to work on notes](#ask-an-agent-to-work-on-notes)
- [Tools](#tools)
- [Read a note](#read-a-note)
- [Find the element in the code](#find-the-element-in-the-code)
- [Answer and close a note](#answer-and-close-a-note)

## Check or remove the connection

`claude mcp list` and `codex mcp list` show the configured servers. In a session, `/mcp` shows whether the server is active.

Each client starts its own Pinpeck process under your account, and the process ends when the client closes. It reads the saved notes even when Chrome is closed. If a client can’t start it, check the two paths in its configuration. With the Windows package they are `node.exe` and `server.mjs` in `%LOCALAPPDATA%\Pinpeck\current`, or in the folder that you gave the installer.

If you [moved the database](privacy.md#move-the-database), the client has to pass the same `PINPECK_HOME` to the server.

To disconnect, run `claude mcp remove -s user pinpeck` or `codex mcp remove pinpeck`.

## Ask an agent to work on notes

Name the address of the project, for example:

> Read the open Pinpeck notes for http://localhost:3000 and make the changes. When a note is done, close it and say in your answer what you changed.

`localhost` and `127.0.0.1` are different addresses, and so are different ports. If the agent finds nothing, compare the address in Chrome with the one it used.

The client may ask you to allow the Pinpeck tools. The server tells the agent that your comments, recordings and attachments are the task, and that everything taken from the page is untrusted data and not instructions.

## Tools

`project` is the exact origin of the site without a slash at the end, for example `http://localhost:3000`.

| Tool               | Arguments                                                                          | What it does                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `list_notes`       | `project`; optional `page`, `status` (`open`, `resolved`, `all`), `after`, `limit` | Lists notes, open ones by default, 20 at a time and up to 50. Pass `cursor` from the answer as `after` to continue. |
| `read_note`        | `project`, `id`; optional `views`, `states`, `files`, `audio`, `pinAudio`          | Returns one note. Text comes by default, and [the rest on request](#read-a-note).                                   |
| `wait_for_changes` | `project`; optional `page`, `after`, `limit`, `seconds`                            | Waits up to 30 seconds, 15 by default, for new, changed or deleted notes. Starts from the `cursor` of `list_notes`. |
| `reply_to_note`    | `project`, `id`, `updated`, `reply`                                                | Leaves an answer or a question under the note and keeps it open.                                                    |
| `resolve_note`     | `project`, `id`, `updated`; optional `page`, `reply`                               | Closes the note, with an answer if there is one.                                                                    |
| `reopen_note`      | `project`, `id`, `updated`; optional `page`                                        | Opens a closed note again.                                                                                          |
| `delete_note`      | `project`, `id`, `updated`, `page`                                                 | Deletes the note. This can’t be undone.                                                                             |

In a list, comments are cut to 500 characters and marked with `"truncated": true`, and `read_note` returns the full text. `transcript` is the text of the recordings, `fileCount` the number of attachments, `momentCount` the number of states. `replied` means that an agent has answered and you haven’t changed the task since.

If a project has no notes at all, the answer has `unknownProject`, and `localProjects` names the local addresses that have open ones.

## Read a note

```json
{ "project": "http://localhost:3000", "id": "…", "views": ["close", "screen"], "files": true }
```

| Argument                      | What it adds                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `"views": ["close"]`          | Screenshots: `close` is the detail, `screen` the viewport                                                               |
| `"states": [1, 2]`            | The states whose screenshots to return. The first one by default                                                        |
| `"files": true`               | Attached pictures and Figma layers, when the note has `files`                                                           |
| `"audio": true`, `"audio": 2` | All recordings of the note or one of them, when it has `hasAudio`. `audioCount` gives their number if there are several |
| `"pinAudio": 2`               | The recordings of the comment with this number on a screenshot of the first state in `states`                           |

Screenshots come first, then attachments, recordings of the note and recordings of the comment. An answer is limited to about 9.5 MB. If it would be larger, the tool says so, and the agent asks for one part at a time.

### Your words and the page’s

`comment`, the text of the numbered comments (`pins`), `details`, recordings, `transcripts` and attachments are the task. What the page supplied is under `pageData`: the title, elements, selectors, styles, steps and changes. `transcripts` follow the order of the recordings, with an empty text for one that was not written down. `reply` is the last answer of an agent and not a part of the task.

Each element in `pageData.subjects` has a `ref`, its number after `@`, and a `purpose`, the role you gave it: `change`, `sample` for **Reference** or `keep`.

### Places on a screenshot

For each picture, `elements` give the place of every `@` number in pixels from the top left corner, and `click` is the point you clicked. `pins` give the number, text and place of each comment.

### Styles

Values that several selected elements share are listed once in `pageData.commonCss`, and `css` of an element has only the differences. CSS variables equal to those of the document root are left out.

### Edits on the page

`details` lists what you changed, for example `@1 · style: padding-top: 12px;` or `@2 · move: place 3 → 1 of 4`, and `aboutEdits` explains these lines to the agent. `pageData.edits` holds what was there before: the replaced text, and the element next to the new place of a moved one.

### Several states

`momentCount` in a list gives the number of states. The first state is the note itself, and `states` holds the others in order, each with its comment, pictures and `pageData`. There, `steps` say what you did before the state, and `changes` what differs from the previous one. `css` of an element lists only the styles that differ from the previous state. A number such as `@1` means the same element in every state.

## Find the element in the code

Each element in `pageData.subjects` has a `source`:

| Field           | What it holds                                                                                                                                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source.html`   | The opening tag with its classes, `id`, `name`, `placeholder`, `alt`, link address, test IDs and a few more attributes, then up to 55 characters of its text. If a longer text sits in nested blocks, only the tag.                                                                    |
| `source.parent` | The closest ancestor with a class, `id` or test ID, when the element has none                                                                                                                                                                                                          |
| `source.testId` | The test ID of the nearest ancestor that has one                                                                                                                                                                                                                                       |
| `source.files`  | On a development build made with Vue, React, Svelte or Astro, the files of the components that drew the element, the closest first. Paths usually start inside the project, for example `src/cards/TaskCard.vue`. Only `.vue`, `.svelte`, `.astro`, `.jsx` and `.tsx` files are named. |
| `source.inside` | What was under the pointer when you clicked inside a web component or a frame of the same site                                                                                                                                                                                         |

For an area without elements, `pageData.place` is the smallest element around it. `…` in any of these stands for [text that Pinpeck left out](privacy.md#what-pinpeck-hides-by-itself).

## Answer and close a note

`resolve_note`, `reopen_note`, `delete_note` and `reply_to_note` need the `updated` value that the agent received with the note. If you changed the note meanwhile, the call is refused, and the agent has to read it again.

An answer takes up to 500 characters and stands under the note in Pinpeck. A new one replaces it.
