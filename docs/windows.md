**English** · [Русский](ru/windows.md)

# Windows package

The package holds the extension, the local service and Node.js for Windows x64. It installs for the current user into `%LOCALAPPDATA%\Pinpeck`. The licenses of its parts are in `Node-LICENSE.txt` and `ThirdParty.txt` in the `current` folder there. You need Google Chrome 141 or newer and PowerShell 5.1 or 7. The install command and the steps in Chrome are in the [README](../README.md#windows-package).

- [Install from downloaded files](#install-from-downloaded-files)
- [How it runs](#how-it-runs)
- [Update](#update)
- [Go back to the previous version](#go-back-to-the-previous-version)
- [Installer options](#installer-options)
- [Remove Pinpeck](#remove-pinpeck)
- [If something doesn’t work](#if-something-doesnt-work)

## Install from downloaded files

1. Download `install.ps1` and `Pinpeck-win-x64.zip` from the same [release](https://github.com/Muratovnik/pinpeck/releases) into one folder.
2. Open PowerShell in that folder and run

   ```powershell
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
   .\install.ps1
   ```

3. Load the `extension` folder that opens, as the [README](../README.md#windows-package) says.

The first command allows scripts in this window until you close it. Your permanent policy stays the same. The installer compares the archive with the checksum it carries, and refuses an archive from another release. If the archive isn’t in the folder, it downloads the one of its own version.

For messages in Russian, run `$env:PINPECK_LANGUAGE = 'ru'` first. The language of the editor is set separately in its **Settings**.

## How it runs

**Settings → Local server** shows **On demand**. Chrome starts a helper process when you open the editor, without a network port or a pairing key. The helper stops a minute after the last editor closes and its requests finish, or when you quit Chrome. Agents don’t depend on it: each MCP client starts a process of its own.

While the editor is closed, the number on the icon can be out of date. Open Pinpeck to see what an agent has changed and to send notes that still wait for the service.

## Update

Pinpeck doesn’t check for new versions. To hear about them, choose **Watch → Custom → Releases** on [GitHub](https://github.com/Muratovnik/pinpeck).

To update, run the install command again, or the new `install.ps1`. You don’t have to close Chrome, MCP clients or the server: they work with the version they started with until you restart them.

Then close the Pinpeck editors. Within about a minute the extension loads the new files itself. Keep **Developer mode** on, or Chrome turns the extension off when it reloads. Restart the MCP clients when it suits you.

The previous version stays in a `backup-*` folder next to `current`. After an update the installer checks that copy and then deletes older ones. If the version you replaced was damaged, the newest intact copy stays instead.

## Go back to the previous version

Run the `install.ps1` of the installed version with `-Rollback`. If you installed with the command from the README, download that file from the [releases](https://github.com/Muratovnik/pinpeck/releases). The installed version is shown at `chrome://extensions`.

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
.\install.ps1 -Rollback
```

Then close the editors, as after an update. Rollback skips damaged copies and names them. The version you left becomes the previous one, so a second rollback returns to it. The notes stay in place.

## Installer options

Options need the `install.ps1` file of the installed version. An installer of another version also installs its own version, except with `-Rollback`. If you chose a folder with `-InstallDir`, pass it on every run.

| Option               | What it does                                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-NoLaunch`          | Doesn’t open the `extension` folder at the end                                                                                                                  |
| `-Rollback`          | Returns to the previous version                                                                                                                                 |
| `-InstallDir <path>` | Installs into another folder. Pass `-NativeHost On` with it                                                                                                     |
| `-NativeHost On`     | Registers the helper in Chrome for this Windows user and the exact path of the extension. The default folder is registered without this option                  |
| `-NativeHost Off`    | Removes that registration. Do this before you move a folder of your own                                                                                         |
| `-AutoStart On`      | Starts a separate HTTP server on `127.0.0.1:43317` when you sign in, for a client that needs it. Without `-NoLaunch` the server also starts now, in this window |
| `-AutoStart Off`     | Removes that shortcut                                                                                                                                           |
| `-Archive <path>`    | Takes the archive from this path                                                                                                                                |

## Remove Pinpeck

1. In `chrome://extensions`, remove Pinpeck. This deletes its drafts, notes that haven’t reached the service, and the speech model.
2. Disconnect the agents: `claude mcp remove -s user pinpeck`, `codex mcp remove pinpeck`. Close their sessions.
3. If you turned on `-AutoStart`, turn it off with the installer. Then remove the registration of the helper:

   ```powershell
   Remove-Item 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.pinpeck.local'
   ```

4. Delete the folder `%LOCALAPPDATA%\Pinpeck`.

The notes stay in the `.pinpeck` folder of your user folder. Delete it too if you no longer need them. This can’t be undone.

## If something doesn’t work

- **PowerShell says that running scripts is disabled or that the file isn’t digitally signed.** Run the `Set-ExecutionPolicy` line above in the same window and try again. If your organization sets the policy, the line has no effect: ask your administrator.
- **The installer reports a SHA256 mismatch.** The archive and `install.ps1` come from different releases. Download both from one.
- **The installer says that another program is using a file.** Close that program and run it again.
- **Pinpeck says it could not start.** Run the installer again and reload the extension at `chrome://extensions`. Check that you loaded the `extension` folder from `current` and not a copy: the helper answers only to that path.
- **The icon shows `!`.** Pinpeck can’t open on this page, for example on a page of Chrome itself. Try a regular web page.
