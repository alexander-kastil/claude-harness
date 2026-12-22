# Main window

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="../README.md#features">← Back to Features</a></td>
<td align="center"></td>
<td align="right"><a href="harness-kinds.md">→ Next: Harness kinds</a></td>
</tr>
</table>

The main window shows your global harness and each repository in one place. The sidebar lists the sections, and the selected item opens on the right. Only one main window opens at a time. Running the command again brings the open window forward.

## Open the main window

| Method | Result |
| --- | --- |
| **Claude Harness** in the status bar (bottom bar) | Opens the main window. Click it again to close the main window when it is the active tab, or to bring it forward when another tab is in front. The side bar stays as it is |
| **Usage** in the status bar (bottom bar) | Opens the main window on the overview, where [Current limits](#current-limits) is. From another page it goes to the overview; on the overview it closes the main window |
| Claude Harness icon in the activity bar | Opens the main window and closes the side bar, so the main window's own sidebar is the only navigation on screen. Click it again to close the main window, or to bring it forward when another tab is in front |
| **Claude Harness: Open Claude Harness** in the command palette | Opens the main window |
| Ctrl+Alt+A | Opens the main window |

However you open it, the main window opens in the first editor group as the first tab. Files you open later open to its right, and if you move its tab, opening it again puts it back first. The tab is not pinned, so it closes like any other tab.

Only the activity bar icon closes the side bar. When you close the main window, with its tab or with the icon, the side bar shows a view again: the one VS Code saved when you last closed the window, or the Explorer. VS Code saves whether the side bar was hidden only when the window closes, so a side bar hidden before the click comes back as the Explorer.

## Sidebar

The sidebar has a search box and a row of buttons in its header: first the pages, in the order of the sidebar from top to bottom, then the actions, then the button that collapses the sidebar to a rail. The rail shows the same buttons.

| Control | What it does |
| --- | --- |
| Overview (home icon) | Shows the overview page |
| Marketplaces (package icon) | Shows the marketplaces and their plugins. See [Marketplace health](marketplace-health.md). |
| Routines (watch icon) | Shows the routines page. See [Routines](routines.md). |
| Usage history (graph icon) | Shows the usage history page. See [Usage history](usage-history.md). |
| Collapse all / Expand all | Folds or unfolds every section of the sidebar |
| New (plus icon) | Creates an item. See [Editing](editing.md#create-rename-duplicate-and-delete). |
| Refresh | Reloads the harness and the MCP server list |
| Harness settings (gear icon) | Opens VS Code's Settings editor on the extension's own settings (`claudeHarness.*`), the same as **Claude Harness: Open Harness Settings** in the Command Palette. Claude Code's `settings.json` files are under **Settings** in the sidebar. |
| Collapse navigation | Collapses the sidebar to a rail (Alt+Shift+B); in the rail the same button expands it again |

The global sections come in this order: **Memory**, **Rules**, **Settings**, **Output Styles**, then **Agents**, **Skills**, **Commands**, **Workflows**, **MCP Servers**, then **Hooks**, **Mods**, **Plugins** and **Marketplaces**. That is what every session loads, what Claude calls, what runs on its own, and where packaged parts come from. **Marketplaces** lists every marketplace Claude Code knows; a row opens the marketplace's page and the header opens Marketplace health. See [Marketplace page](marketplace-health.md#marketplace-page). Under the global **Settings**, beside **Environment variables**, the **Claude CLI** row opens the installed and latest Claude Code version and shows the new version as a badge when one is out. See [Claude CLI](claude-status.md). The sections of a repo keep their own order.

The sidebar is a tree you can use from the keyboard. Tab moves into it, then Up and Down move between rows, Home and End jump to the first and last row, Right opens a section or moves into it, Left closes it or moves to its parent, and Enter opens the row. Space folds or unfolds a section. The row you open is scrolled into view, and Overview (the home icon) opens the overview with an empty search box.

The search box filters every section by name and description. The search boxes of the type pages and of the Sessions page are full width, with a clearer border.

Click a global section header (Agents, Skills, MCP Servers and so on) to open the same type page as its tile on the overview, and to fold or unfold the section. A repo's section header only folds. A repo's type page opens from its tile on the repo page and lists what lives in that repo only; the **Scope** filter widens it. What a plugin ships is a scope of its own, **Plugins**, so **Scope: Global** never lists a plugin's items. Some section headers also have toggle buttons that group the items (by where they live, by source or by marketplace) and sort them (by name, by last change, or by status for MCP servers).

An agent in the list shows a color swatch before its name when its frontmatter sets a `color`. An agent without that field shows none, and the colors that session views assign to it do not appear here.

A section header stays on one line. A section with more than three ways to list its items shows one **View** button that opens a small menu of them, instead of a button for each. Right-click a repo row for **Open Repo**, **Open Claude Here**, **New...**, **Reveal in File Explorer** and **Remove Repo...**. Cards that hover over the page, such as the card of a repo row, go away when you press a key, scroll, click or move off the panel.

Below the global sections, the **Repositories** group lists each repo. Click a repo to open its page. Its chevron expands its sections. When a repo is open, its sections start with a **Sessions** node, above **Memory**, with its count. Click the search icon to open the [Sessions page](sessions.md#sessions-page), and click the row to fold or unfold the sessions. Use the buttons on the group header to sort the repos by last used or A-Z, and to add or remove repos. See [Repositories](repositories.md).

A repo page has four tabs: **Overview**, with one tile for each section (in the same one-line style as the overview) and **Recently changed**, **Effective harness**, **Sessions** and **Models**. Models shows the last 7 days of tokens and cost for each account, for this repo, by model and by agent type; see [Last 7 days](sessions.md#last-7-days). The page header has a button to create an item in the repo. See [Repositories](repositories.md#repository-page) and [Effective harness](effective-harness.md). Provider features appear when a harness standard provider plugin is installed.

Right-clicking a row in the main window's tables and sidebar opens the same kind of menu: besides Open, Rename and Duplicate it can offer **Share...**, **Sync**, **Sync from Global...**, **Sync to Other Copies...** or **Sync Plugin from Its Marketplace...**, each only where it applies. Under each name, the sidebar row has a second line of at most three facts for its kind: when it changed, how often it was used and its size or state. Each fact has a hover card.

Actions that start Claude sit in a Claude group, a box led by the Claude mark with one button per action. On every bar of the main window, page headers and command bars alike, the Claude group is the last item, at the right end, also when the bar wraps. Buttons inside a table row or a card stay where they are.

## Overview

The overview shows the number of global assets and repositories. It has one tile for each global section, on one line: the icon, the label and the count beside them. Each tile takes one column of the grid, so a tile in an incomplete last row keeps the width of the others. The tiles follow the order of the global sections in the nav, then come **Marketplaces**, with the number of marketplaces Claude Code knows (`...` while they are read), and **Repositories**, with the number of repositories (no tile when there is none); marketplaces are not counted as global assets. A count of zero is dimmed. Click a tile to open that section's type page: its items, with a search box and filters. The Marketplaces tile opens the Marketplaces page, as the nav's Marketplaces head does; its back arrow returns to the overview. The Repositories tile selects the **Repositories** tab of the lists below and scrolls to it.

At the top, above the tiles, **Current limits** shows how much of your Claude plan's limits is used right now. See [Current limits](#current-limits).

Then three tabs, and under them the search box. The tab you picked last is remembered. At the right end of the tabs row, the Claude group holds **Plugin Hunter** (telescope icon), which opens the [Plugin Hunter](plugins.md#plugin-hunter). While you search, the results replace the list of the open tab; clear the search to bring the list back.

- **Last sessions** (the default tab): the newest sessions across all repos, newest first: at least 10, and as many as fit the panel height, up to 100. Each row shows the title (the first prompt), the repository, the branch, the start, the duration, the number of agents and whether the session is live or headless. Click a row to open the session.
- **Repositories** (the tab shows the repo count): one row per repo, across the full width, in columns: its memory, rules, agents, skills and MCP counts, the sessions of the last 7 days, the cost of the last 7 days and the time since its last session. Click a row to open the repo. Below about 620 px wide only the three 7-day columns remain. For the cost and the plan limits behind them, see [Last 7 days](sessions.md#last-7-days).
- **Recently changed**: a one-line table of the most recently changed memory, rules, agents, skills, commands, output styles and workflows across all scopes, with the columns **Name**, **Type**, **Scope** and **Changed**. It shows at least 12 rows and as many as fit the panel height, up to 100. The **Type** column drops at narrow widths.

The search box, **Search the harness and sessions**, filters the harness items by name and description, and also matches sessions by prompt, agent, branch and date. The hits show in two groups in place of the tab's list: **Harness (n)**, then **Sessions (n)**, which holds the newest 25 matching sessions. Click a session to open it.

![Overview with a search that matches harness items and sessions](images/overview-search.png)

![Overview with the Last sessions tab](images/overview-sessions.png)

![Overview with the Repositories tab](images/overview-repos.png)


The type pages of agents, skills and commands have a **Used** column and two more filters. See [Used column on the type pages](sessions.md#used-column-on-the-type-pages).

### Current limits

On the overview only: limits belong to the account, not to a repo. The heading names the plan, such as **Current limits · Max plan** or **Current limits · API key**, as the status bar item does. For what past work cost, see [Usage history](usage-history.md).

![Current limits on the overview](images/usage-limits.png)

**With a subscription** (Pro, Max), one bar per limit, as Claude Code's `/usage` shows them:

| Row | Meaning |
| --- | --- |
| Session (5 hr) | Share of the 5-hour session limit used, and when it resets |
| Weekly (7 day) | Share of the weekly limit used, and when it resets |
| Weekly Opus, Weekly Sonnet | Per-model weekly limits, when your plan has them |

Each row reads the same way as the hover of the [status bar item](settings.md#claude-usage-in-the-status-bar):

- The fill is the share used. It turns to the warning colour at `claudeHarness.quota.warnPercent` (75% by default) and to the error colour at `claudeHarness.quota.criticalPercent` (90%), and two thin lines on the bar mark those shares.
- The tick is how much of the window has passed. A rolling window has none.
- An icon before the percentage gives the state: ok, warning or critical.
- After the reset time come the time left until the reset (`hh:mm` for the session, `dd:hh:mm` for longer windows) and the pace: **Ahead of pace**, **On pace** or **Under pace** when the share used is more than 10 points above, within 10 points of, or more than 10 points below the share of the window gone, and **Critical** past the critical share. Once 5% of the window has passed, the projected use at the reset follows, such as `Ahead of pace · 85% at reset`.

**Refresh limits** in the header reads them again; otherwise they are kept for 2 minutes. The status bar item reads the same limits, so both show the same figures.

**With an API key** there is no session or weekly limit: you pay per token. You can set your own caps in USD in the settings:

| Setting | Window |
| --- | --- |
| `claudeHarness.apiCaps.fiveHour` | The last 5 hours, rolling |
| `claudeHarness.apiCaps.sevenDay` | The last 7 days, rolling |
| `claudeHarness.apiCaps.thirtyDay` | The last 30 days, rolling |
| `claudeHarness.apiCaps.month` | The calendar month, reset on the 1st |

Each set cap gets a bar with the spend in its window, such as `$6.20 of $10.00`. The spend counts this machine's transcripts at API list prices, so work on other machines or other tools that use the same key is not in it; the spend limit in the Anthropic Console stays the real one. Without a cap, the block says so and links to the Console and to the settings; that note sits below the tiles instead of above them.

**By model.** A window with spend on this machine has a chevron before its name. Click it to see how the window's used share splits by model, such as `Opus 5.5  3.0%  $6.00`. Each model gets the window's percentage in proportion to its cost at API list prices in that window: if the last 5 hours are at 5% and $10 was spent, $6 of Opus is 3.0% and $4 of Sonnet is 2.0%. The slices add up to the window's percentage. They split the figure; they are not a limit of their own. A subscription window counts from its start (the reset time minus 5 hours or 7 days), an API key cap from its rolling start or the 1st of the month. Every window starts collapsed, and the ones you open stay open when the limits are refreshed. Weekly Opus and Weekly Sonnet belong to one model and have no breakdown, and neither does a window with no spend on this machine. Work on other machines or on claude.ai is not in the transcripts, so it is split among the models used here.

**Where the figures come from.** The extension asks the `claude` command itself, the way the Claude Code extension does: it starts `claude` for a moment, asks for the usage, and closes it. No prompt is sent and nothing counts against your plan. Claude Code answers with its own sign-in, so the harness never reads your credentials. It shows the account `claude` is signed in with.

---

<table width="100%" border="1" cellpadding="10" cellspacing="0">
<tr>
<td align="left"><a href="../README.md#features">← Back to Features</a></td>
<td align="center"><a href="#main-window">↑ Back to top</a></td>
<td align="right"><a href="harness-kinds.md">→ Next: Harness kinds</a></td>
</tr>
</table>
