# Marketplace health

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="rules-editor.md">← Back to Rules editor</a></td>
<td align="center"></td>
<td align="right"><a href="configure-tools.md">→ Next: Configure Tools</a></td>
</tr>
</table>

The Marketplace health page is a summary of the marketplaces you have added: one row per marketplace, with how many plugins it offers, how many are installed here and how many are behind their source. Use it to add or remove a marketplace, and open a marketplace's own page to find, install and sync its plugins, see [Marketplace page](#marketplace-page).

![Marketplace health page with a plugin whose source is ahead of the installed copy](images/marketplace-health.png)

## Read the page

The marketplaces are in two groups: **Local, on disk** for your own directory marketplaces comes first, then **Hosted** for the others. When there is no directory marketplace, the table has no group headings.

| Column | Meaning |
| --- | --- |
| Marketplace | The name, with the icon of its source kind |
| Source | Where it comes from, such as `github · anthropics/claude-plugins-official` or a folder |
| Plugins | How many plugins it offers |
| Installed | How many of them are installed in the current context (see [Installed here](plugins.md#installed-here)) |
| Ahead | An "N ahead" tag when installed plugins are behind their source |
| Actions | **Rename...** for a directory marketplace, and **Remove** |

Click a row to open that marketplace's page. The page lists no plugins and has no Sync: those are on each marketplace's page.

| Button | What it does |
| --- | --- |
| Add marketplace... | Asks for the source: a GitHub `owner/repo`, a git URL, or a local folder picked in the folder dialog. A terminal then runs `claude plugin marketplace add <source>`, with a folder path in quotes. Cancel at any step and nothing runs. The `+` on the **Marketplaces** head of the sidebar does the same, and so does **Claude Harness: Add Marketplace...** in the command palette. |
| Reload | Reads the marketplaces again |
| Remove (on a row) | Shows a card under the button that names the plugins installed from that marketplace here. **Remove** on the card runs `claude plugin marketplace remove <name>` in a terminal; the plugins stay installed, and Claude Code decides what happens to them. |

Open the page from the package icon in the sidebar header, the **Marketplaces** header in the sidebar, or **Claude Harness: Marketplace Health** in the command palette.

## Marketplace page

The **Marketplaces** section of the sidebar, under **Plugins** and above **Repositories**, lists every marketplace Claude Code knows, with the icon of its source kind and a second line such as `28 plugins · 11 ahead`. Click a row to open that marketplace's page. Click the section header to fold or unfold it and to open Marketplace health. On the [Plugins page](plugins.md), the name in each marketplace heading is a link to the same page; its **Back** button then returns to the Plugins page.

The page has a header like the Plugins page: the package icon, the marketplace name and a count line such as `28 plugins · 28 installed · 28 enabled · 11 ahead`. Under it is the source, for example `github · anthropics/claude-plugins-official`. The source is a link: a GitHub or git source opens its web page in the browser, and a folder source shows the folder in the system file explorer. A source the extension cannot turn into a web page or a folder opens nothing.

![Marketplace page with the search box, the Installed only switch and the Contains column](images/marketplace-page.png)

Above the table, on the left of the plugin count, are a search box and an **Installed only** switch. The search keeps the plugins whose name or description contains the text, ignoring case. The switch keeps the plugins installed in the current context. The two combine, and when nothing matches the page says "No plugin matches."

| Column | Meaning |
| --- | --- |
| Plugin | The plugin name, with a filled check when it is enabled |
| Contains | What the plugin is made of: skills, agents, commands, MCP servers, LSP servers, output styles and hooks, with the names in the hover. It is read from the marketplace's copy of the plugin or from the installed copy. A plugin whose catalog points to its own git repository or npm package is not on disk until it is installed, and says "not downloaded". |
| Description | What the catalog or the plugin's manifest says it does |
| Installed | The installed version |
| Latest | The version the marketplace offers |
| Sync | **Sync plugin** when the source is ahead, otherwise `current`, with **Sync all** in its header while one plugin is ahead. A plugin that is not installed here has an **Install** button instead: it asks only for the scope (user, project or local) and runs `claude plugin install <plugin>@<marketplace> --scope <scope>` in a terminal. A plugin installed only in another project also carries a tag with that project's folder name. |

Click a row of an installed plugin to open its page. That page's **Back** returns to the marketplace.

| Button | What it does |
| --- | --- |
| Back | Returns to Marketplace health, or to the Plugins page when you came from there |
| Rename marketplace... | Renames a directory marketplace. Shown for directory marketplaces only. See [Rename a directory marketplace](#rename-a-directory-marketplace). |
| Remove | Removes the marketplace after the same card as on Marketplace health |
| Reload | Reads the marketplace again |
| Sync N plugins | Syncs every plugin that is ahead. Shown while at least one is, with the count in its label. |
| Draw with Claude | Sits in the Claude group, last at the right end of the header. One press draws two drawings, shown above the table with a toggle: Harness, the marketplace's plugins and what each brings, and Process, how the plugins call, gate or plug into each other. A card asks first, because the run counts against your plan. |

## Sync every plugin that is ahead

**Sync N plugins** in the marketplace page's header and **Sync all** in the header of a Sync column do the same. A card lists every plugin that is ahead with its installed and its new version; with more than ten the list scrolls. After you choose **Sync N plugins** on the card, the extension runs `claude plugin marketplace update <marketplace>` once, then `claude plugin update` for each of those plugins, and refreshes the page. A plugin that fails does not stop the others; the message at the end names the failures. Claude Code sessions that are open pick the new versions up after a restart.

## Rename a directory marketplace

The **Rename...** button appears on directory marketplaces only. A `github` marketplace takes its name from its `marketplace.json`, so rename it at its source.

1. Type the new name. It takes lowercase letters, digits and dashes, and it must not exist yet.
2. The extension previews each file it will change: the marketplace entry in your user settings, the repos' settings files and the marketplace's `marketplace.json`. Each file shows a diff.
3. The [bulk-edit guard](bulk-edits.md) lists the repos whose settings change.
4. A confirmation lists the files and the commands. Choose **Rename** to write the files.
5. A terminal runs `claude plugin marketplace remove`, then `claude plugin marketplace add` with the location, then `claude plugin install <plugin>@<new name> --scope user` for each installed plugin.

The files are written before the terminal opens. The terminal commands finish the rename, so watch its output for errors.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="rules-editor.md">← Back to Rules editor</a></td>
<td align="center"><a href="#marketplace-health">↑ Back to top</a></td>
<td align="right"><a href="configure-tools.md">→ Next: Configure Tools</a></td>
</tr>
</table>
