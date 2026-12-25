# Pinpeck instructions

[The contributing guide](CONTRIBUTING.md#how-the-code-is-organized) describes the parts of
the code and their dependencies. This file says what to run and when.

## Checks

Run the level of your role, not the largest one you can start.

| Level         | Who and when                                 | Command                                                                                               | Covers                                                |
| ------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `edit`        | the author, while editing                    | `node --test tests/<file>.test.ts`; for browser behavior `pnpm e2e <scenario>`                        | the code being changed                                |
| `handoff`     | every author, before a commit or a report    | `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, the affected test files and scenarios             | the whole change of one task                          |
| `integration` | whoever merges, once, on the merged revision | the static checks above, `pnpm test`, `pnpm e2e`, `pnpm package:windows` and then `pnpm test:windows` | the whole product and the package that gets installed |
| `release`     | whoever publishes                            | `.\.github\relkit.ps1 audit` on the packaged revision                                                 | the publication rules and links                       |

- `pnpm package:windows` builds the package and runs no tests. Don't install or publish
  a package whose revision has not passed `integration`.
- Run `pnpm test:windows` right after `pnpm package:windows`: it compares the package
  with the current `dist`.
- `pnpm e2e` builds its own extension in `tmp/browser`. Don't start two runs in one
  checkout.
- The scenarios replace the speech model. After a change to `src/speech`, `scripts/build.ts`
  or the version of `onnxruntime-web` also run `pnpm speech`, which uses the real one.
- A change to the documents alone (`*.md` here and in `docs`) needs `pnpm format:check`
  and the audit, and no tests.
- When a check fails, rerun only what failed. A test that then passes on its own is a
  defect of that test.

## Tests

- Browser scenarios live in `scripts/checks`, one file each, and are found by name. Add
  one only for behavior that a test in `tests` cannot see.
- Wait for a state with `eventually` or a locator, not for a fixed time.
- Tests use their own database, port and browser profile. Never point them at
  `~/.pinpeck`, the installed copy or the everyday browser profile.

## Compatibility

- The service refuses a note with a field it does not know, and an update leaves the parts at
  different versions for a while. The installer replaces the files while Chrome and MCP clients
  run: until the extension reloads, a page gets the new `main.js` with the old background worker,
  and MCP clients keep their old server.
- When you add a field to a note, store it in a table of its own and not in the entry, so that the
  previous version still reads the note after a rollback. Don't let a page send it while
  `workerIsOlder()`. Decide in `deliver` what happens when a service that the user has not updated
  refuses it. Add the field to `fullNote` in `scripts/check-copies.ts`.
- Keep the messages between a page and the worker readable one version back, in both directions.
- A release that changes the schema of the database must make the installer refuse while a
  process of the old version runs. `scripts/install.ps1` marks the place.

## Text and data

- Keep the English and Russian texts in `src/locale` and both languages of `README.md` and `docs` in step.
- A note can contain anything that was on the screen. Don't write its text, page address
  or pictures to logs, test fixtures or reports.
