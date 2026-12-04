# Claude CLI

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="env-vars.md">← Back to Environment variables</a></td>
<td align="center"></td>
<td align="right"><a href="main-window.md">→ Next: Main window</a></td>
</tr>
</table>

The Claude CLI page shows which Claude Code version you have, whether a newer one is out, and what changed in between, so you can read the changelog before you update. It helps most when Claude Code's own auto-updater is off (`"autoUpdates": false` in `~/.claude.json`).

![The Claude CLI page](images/claude-status.png)

## Where to open it

In the sidebar, open **Settings**, then **Claude CLI**. The command palette has **Claude Harness: Claude CLI Status** and **Claude Harness: Update Claude Code**.

## What you see

| Row | What it says |
| --- | --- |
| **Installed** | The version `claude --version` reports, or **not found** when no `claude` on the PATH answers |
| **Latest** | The newest version on your channel, tagged with the channel and **update** or **up to date** |
| **Install** | **native** or **npm**, told from where the `claude` executable lives, and its path |
| **Auto-updater** | **on** or **off**, from `autoUpdates` in `~/.claude.json` |
| **Checked** | When the result was read |

When a newer version is out, **What's new since** lists the changelog entries of every version after yours, newest first. Each version is a collapsible block across the full width of the page: the newest starts open and the older ones collapsed, so click a version to read it. When the changelog cannot be read, a line says why, with a link that opens it in the browser.

## Where the versions come from

- **Installed:** `claude --version`. On Windows, an npm install is found through `claude.cmd`.
- **Latest:** the npm registry's tag for your channel, `autoUpdatesChannel` in `~/.claude/settings.json` (`latest` when unset). The native installer reads its own release feed, so for a short while it can differ from npm; `claude update` decides what it installs.
- **Changelog:** [`CHANGELOG.md`](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md) of the public Claude Code repository, fetched only when an update is available.

The page only reads `~/.claude.json` and `~/.claude/settings.json`; it never writes them.

## Check now and Update

A result is kept for 6 hours. **Check now** reads both versions again.

**Update** appears when a newer version is out. It opens a terminal named **Claude update** and runs:

| Install | Command |
| --- | --- |
| native, or unknown | `claude update` |
| npm | `npm install -g @anthropic-ai/claude-code@latest` |

When terminals running Claude are open, a card names them first: on Windows a running `claude.exe` can block the update. Nothing runs until you press **Update**. When the terminal closes, the page checks again.

## Badge and notification

While an update is available, the **Claude CLI** row in the sidebar shows the new version as a badge.

The extension checks a few seconds after VS Code starts and every 6 hours after that. The first time it sees a new version it shows a notification, once per version, with **View changes**, **Update** and **Ignore this version**. To turn the notification off and keep the badge, set `claudeHarness.claudeUpdates.notify` to `false`.

If the npm registry cannot be reached (offline, or a proxy in the way), the page says **Could not check** and no notification appears.
