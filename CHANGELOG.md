# Changelog

All notable changes to Claude Harness are listed here, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions with no version change in the package.json history (0.1.3, 0.1.5 to 0.1.18, 0.1.20 to 0.1.24, 0.1.27, 0.2.1 and 0.2.3 to 0.2.11) and development builds (0.2.14 to 0.2.22, 0.2.24 to 0.2.30, 0.2.32 to 0.2.34, 0.2.36 to 0.2.44, 0.3.0, 0.3.2, 0.4.1 to 0.4.3, 0.5.2 and 0.5.3) have no entry.

## [Unreleased]

### Added

- Sidebar: a Harness settings button (gear icon) at the end of the header's actions, and in the rail, opens VS Code's Settings editor on the extension's own `claudeHarness.*` settings; **Claude Harness: Open Harness Settings** in the Command Palette does the same. See [Sidebar](docs/main-window.md#sidebar).
- Settings: the global `settings.json` opens on a Form tab that lists every property Claude Code accepts, set or not, with its description and default, and edits the simple ones in place; each change writes one key and keeps comments and line endings. Properties another page edits link to it, complex ones show their JSON, and managed-only and `~/.claude.json` keys are hidden. The form reads the settings schema bundled with the extension, plus the keys the settings reference documents before the schema has them. See [Settings](docs/settings.md#the-settings-form).
- Environment variables: a page under Settings for the `env` block of the global `settings.json`, beside every variable Claude Code documents with its purpose; it shows the values VS Code's environment sets, masks secrets, and marks launch-only and deprecated variables. See [Environment variables](docs/env-vars.md).
- Claude CLI: a page under Settings shows the installed Claude Code version beside the latest on your `autoUpdatesChannel`, how it was installed and whether its auto-updater is on, lists the changelog of every version in between (one full-width collapsible block per version, the newest open), refreshes with Check now, and with Update sends `claude update` (or the npm command for an npm install) to a terminal after warning about open Claude sessions. The nav row shows the new version as a badge, and a notification says so once per version, with View changes, Update and Ignore this version; `claudeHarness.claudeUpdates.notify` turns the notification off. See [Claude CLI](docs/claude-status.md).
- Overview: a Current limits block at the top of the page, above the tiles (below them when an API key has no cap and the block is only a note), shows how much of a subscription's 5-hour session and weekly limits is used and when each resets, as Claude Code's `/usage` does; Refresh limits in the overview header reads them again. The figures are asked of the `claude` CLI itself, which uses its own sign-in; the harness reads no credentials. With an API key there is no such limit: set USD caps in `claudeHarness.apiCaps.fiveHour`, `.sevenDay`, `.thirtyDay` and `.month`, and the block shows this machine's spend at API list prices against each (the last 5 hours, 7 days and 30 days, and the calendar month). See [Current limits](docs/main-window.md#current-limits).
- Current limits: each window with spend on this machine opens, from a chevron before its name, into one row per model with its slice of the window's percentage and its cost at API list prices, such as `Opus 5.5  3.0%  $6.00`; the slices add up to the window. Windows start collapsed and the ones you open stay open across a refresh. See [Current limits](docs/main-window.md#current-limits).
- Overview: a Marketplaces tile, after Plugins, counts the marketplaces Claude Code knows and opens the Marketplaces page, as the nav's Marketplaces head does, and that page now has a back arrow to the overview like the type pages; marketplaces are not added to the global assets count. The tiles now follow the nav's order of the global sections, so Settings moves up after Rules. See [Main window](docs/main-window.md).
- Overview: a Repositories tile, after Marketplaces, counts the repositories and opens the Repositories tab of the overview lists; it is left out when there is no repository. See [Main window](docs/main-window.md).
- Settings: the global `settings.json` is listed before it exists, and the first change in its form creates it.
- Marketplaces: Add a marketplace from a GitHub `owner/repo`, a git URL or a local folder, from the page header or the `+` on the nav's Marketplaces head, and Remove one after a confirm card that names the plugins installed from it. The Marketplaces page is a summary table (source, plugins, installed, ahead, Rename, Remove); a row opens the marketplace.
- Marketplace pages: a search box over plugin names and descriptions, an Installed only switch, an Install button on each plugin that is not installed here (user, project or local scope), a tag for installs in other projects, and a Contains column with each plugin's skills, agents, commands, MCP and LSP servers, output styles and hooks before you install it. The source line opens the GitHub or git page, or shows a folder source.
- Plugin pages: Commands and Hooks tabs, plus LSP servers and Output styles when a plugin has them; the commands and hooks of enabled plugins join the global Commands and Hooks lists.
- Command and skill details: a Run with row shows `/<name>` with a Copy button.

### Changed

- Settings: the Quota group of the extension's settings is now **Usage & quota** and also holds `claudeHarness.plan`, `claudeHarness.weekStart` and the four `claudeHarness.apiCaps.*` caps, moved from General. The setting keys stay the same, so saved values keep working. See [Usage & quota](docs/settings.md#usage--quota).
- Status bar: the usage item reads the same limits as Current limits, by asking the `claude` CLI, and shares its 2-minute cache; it no longer reads Claude's credentials file or calls Anthropic's usage endpoint. Both views judge a window the same way: `claudeHarness.quota.warnPercent` and `criticalPercent` now set the Current limits colours too, and redraw them without a new read. Because each read starts `claude`, the defaults of `claudeHarness.quota.activeRefreshSeconds` and `idleRefreshSeconds` change from 60 and 120 to 120 and 300 seconds; values you set are kept. See [Claude usage in the status bar](docs/settings.md#claude-usage-in-the-status-bar).
- Current limits: each bar now has the status bar hover's full view: lines at the warning and critical shares, a tick at the share of the window gone, a state icon, the time left until the reset (`hh:mm` or `dd:hh:mm`) and the pace as text, such as `Ahead of pace · 85% at reset`. The heading names the plan, such as **Current limits · Max plan**, as the status bar item does. See [Current limits](docs/main-window.md#current-limits).
- Status bar: the usage item starts with a short label for the plan, `Usage-Pro`, `Usage-Max` or `Usage-API`, and is named "Claude usage". With an API key it shows when at least one `claudeHarness.apiCaps.*` cap is set, with this machine's spend against each cap (`5h`, `7d`, `30d`, `mo`).
- Status bar: the Claude Harness item opens and closes the main window like the activity bar icon, without touching the side bar, and the usage item opens it on the overview, goes to the overview from another page, and closes it on the overview. See [Open the main window](docs/main-window.md#open-the-main-window).
- Overview: each tile takes the width of one grid column, so a tile in an incomplete last row no longer stretches across the row. The tiles of a repo page are unchanged.
- The main window opens as the first tab of the first editor group however you open it, and the activity bar icon closes the side bar instead of putting back the view you had open. A second click on the icon closes the main window, or brings it forward when another tab is in front. Closing a main window opened from the icon shows the side bar again (the view VS Code saved when the window last closed, or the Explorer). See [Main window](docs/main-window.md#open-the-main-window).

### Fixed

- Plugins: a plugin counts as installed only for the user, or for the open repository when it was installed with `--scope project` or `--scope local`; installs that belong to another project no longer show as installed everywhere, and Uninstall uses the scope the plugin was installed with instead of `--scope project`. Install now offers the local scope as well as user and project.
- Plugins: a plugin made only of commands, such as `code-review`, no longer shows zero of everything on its page.
- The panel refreshes when an open workspace folder's harness files change outside VS Code, such as `.claude/settings.local.json` edited from a terminal or by Claude: an output style activated there shows as Active without a reload. Before, only `~/.claude` was watched, and a repo's files refreshed the panel only when saved in the editor.

## [2.2.0] - 2026-12-18

### Added

- The harness CLI registers a plugin marketplace source with `marketplace add <owner/repo|url> [--scope user|project] [--dry-run]`, so a marketplace such as scroll-craft can be added from the command line.
- The extension's search suggestions show each item's source as a chip with the normalized origin word (global, repo, marketplace), in an aligned column, on every kind page (owner: "when filtering for skills we want to see the source here ... also consider for othr artifact types", "you can use chips but just normailized ones").

### Changed

- The harness CLI's `skills split` and `skills move --to <plugin>:<new-skill>` refuse to create a skill in a router plugin of `--market` unless `plugins/skill-layout.json` lists it in that plugin's skills; they exit 1 naming the file. A market without the file, or a plugin it does not list, is not checked.
- The extension's Skills table has the columns Name, Source, Subskills, Scripts, Other and Issues, the issues as a count (owner: "the skills view is bloated with columns that dont help me ... i would rather see the content count and if there are issues").
- The extension removes the Used column from every artifact overview table (owner: "remove the used from all the artifact overview tables").
- The extension's home page no longer has the "Recently changed" and "Security" filters.
- The harness CLI keeps a repo's skill-sync backups in `.work/repo-sync-backups/`, git-excluded through `.git/info/exclude`, instead of a `repo-sync-backups/` folder inside `.claude/`.
- The harness reads and writes the repo's `.tasks/` folder instead of `tasks/` (owner: "you have tasks!!! rename to .tasks and update the skills ...").
- harness plugin: the context-engineering leaf `house-rules` sends every tool, script, intermediate file, log, state, store and pipeline working folder a session, agent, skill or mod writes in a repo to `.work/<name>/`, git-excluded, and the session or agent that wrote it deletes it when its work is done; pipeline working folders and override configs no longer stay in `assets/`, which takes only a permanent output the owner asks for beside the owner's own content (owner: "most of what you produce are not deliverables ... they are your temp tools and files", "the rule should point to .work from now on and this should be git excluded", "unless i ask you for a permanent output (then to assets) you clean your work when done").
- harness plugin 2.1.3: the context-engineering leaf `house-rules` puts every store and scratch folder a mod, skill, script or session writes into a repo under `.work/<name>/`, git-excluded through a `.work/` line in `.git/info/exclude` that the writer adds before its first write; `assets/` holds only the owner's content (owner: "stop bloating my assets folder with your shit", "if you need you can use a .work folder", "git exclude that").

### Fixed

- The harness CLI accepts an owner written with its plugin name, such as `dotnet-conventions:dotnet-expert`, and the generated CLAUDE.md project tree pads the `src/agentic-teacher-mcp/` entry's column with its missing space.
- `plugins rename` rewrites the MCP tool names `mcp__plugin_<old>_<server>__` and the plugin folder path in settings files, CLAUDE.md and the repo's `.claude` files, so a renamed plugin keeps its permissions and hooks (owner: "rename this ... to raspberry-pi").

## [2.1.0] - 2026-12-01

### Added

- MCP server pages: a Prompts tab lists the prompts a server offers (`prompts/list`) with their descriptions and arguments, shown only when the server declares and lists some
- MCP server pages: Skills a server offers over MCP (`skills/list`) show as read-only skill pages
- MCP server pages: an Elicitation row says whether the server asks you for input during a call, read from the server's own source when it lies beside the config file
- MCP server pages: an AUTH group shows how the server is authenticated, lists the keys its config references (kept in a Windows user variable) with a Use a key action, and signs in with MCP's OAuth 2.1 flow (discovery, dynamic client registration, PKCE, loopback callback) with Sign in and Sign out; the tokens stay in the secret store and nothing logs a key or token
- MCP server pages: the tool list of a claude.ai connector or of a server that cannot be reached is read from Claude Code's session records
- Skill pages: Issues and Content tabs, with References and Files as chip tabs of the Content card, a Repair button for flagged references, and the Color column on agent lists
- Plugins page: the marketplace groups sort A to Z, Z to A or by drag and drop (owner: "sort this list a - z, z - a and manually using drag and drop"), and each group heading shows the marketplace's location, aligned to the Marketplace display (owner: "in the header row we also want to be able to see the location of the plugin")

### Fixed

- `harness skills split --from <plugin>:<skill>` creates the new skill in that plugin's `skills/` folder; a global `--from` still creates it under `~/.claude/skills`.
- `harness skills move --to <plugin>:<new-skill> --market <path>` creates the new skill's `references/` folder in that plugin and moves the leaves in (several leaves with `--leaf a,b`); the installed build lacked this and stopped with "There is no skill".
- `harness skills split --dry-run` writes nothing; it no longer creates and deletes the new skill folder.
- The Rules type page no longer shows a single source chip, and no type page offers a Scope filter.
- The Memory and Settings type pages no longer show a Changed this week chip.

### Changed

- Scaffold repo harness: a new repo ported from or modeled on a reference repo mirrors its layout, its SQL folder and its root README, and invents no folder or section pattern the reference lacks (owner: "just like this repo -> before you invent anything")
- Skill authoring: a skill whose description passes 1,024 characters keeps its name as the router and spreads its overflow topics into `<skill>-<topic>` subskills in the same plugin, with no trigger phrase dropped
- find-skills: an agent with no shell searches skills.sh through `https://skills.sh/api/search?q=<term>`, `-a claude-code` keeps an install to Claude Code, and the adopt gate points at `learn-loop:claude-learn-sync`
- House rules: a repo's `.claude/` folder holds the harness only; every store, override config, working folder and scratch folder a plugin or session writes into a repo goes to `assets/`
- Type pages: the Skills, Agents, Commands, MCP, Rules and Plugins pages filter by source chips only, and the search box matches names only
- Skill pages: one list style and one row spacing for references, files and sections; subskills are hidden from the Skills list and open from their parent
- Marketplace and commercial sources are told apart in the Origin and Marketplace columns
- Header bars are leaner: every page's commands sit in one command bar under the title, the session page included
- Skill pages: the Overview tab replaces Instructions; Allowed tools is its own card, shown only when the skill lists tools, and the Tools tab is gone (owner: "the tools tab goes and allowed tools is only displayed if it has content and has its own box")
- Skill pages: the Outline card is removed from Overview; the size checks move into an Issues tab before Used in, shown only when there are issues
- Skill pages: the count badges on the card heads are removed (owner: "and remove that fuck count")
- Agent pages: the Triggers & Tasks tab sits after Tools, in the order System prompt, Tools, Triggers & Tasks, Used in, Connections
- Skills over MCP show no edit actions, since the server cannot change them
- Page headers: the Reveal and top Edit actions are removed, and Open in editor moves into the document card head
- Tables everywhere: lists that were hand-built rows use the same grid table
- One component for each of the tab bar, the list row, the header command bar and the fact row, replacing their per-view copies

## [2.0.0] - 2026-11-12

### Added

- Sync instructions across tools: a Sync button on the Memory page keeps AGENTS.md, Cursor rules and Copilot instructions (and the global Codex, Gemini CLI and Copilot CLI files) in step with CLAUDE.md, with a state per target, a side-by-side Compare and backups, after a confirm card
- Permissions editor: a Permissions page under Settings edits the allow, ask and deny rules, the default mode (auto included) and additional directories per scope, and its Prompted in tab lists the tools that asked for permission in your sessions with Allow per rule
- Remote Control: a Remote button on the session page continues the session with Remote Control in a terminal, and sessions that ran with it carry a Remote tag
- Agent teams view: a Team view on the session page shows a team's roster, its task list and the messages between teammates
- Usage history and plan advisor: a History tab on a repository page and a Usage history page show the cost per day and month at API list prices against the Pro, Max and Ultra plans, with the plan that fits
- Status line builder: a Status line page under Settings builds the Claude Code status line from fields you pick and order, with a live preview, and Remove puts back the earlier one
- Skills catalog: Browse on the Skills page searches the public skills on skills.sh and installs one through the Add from skills.sh card
- Harness security check: a Security page lists risky hooks, literal secrets in MCP configs, allow-all permission rules and untrusted skill sources, masks every secret, and resolves the mechanical ones after a confirm card
- Claude Code routines: a Routines page lists your cloud routines and each repository's scheduled tasks, and switches, renames or reschedules them after a confirm card
- Worktrees: a Worktrees tab on a repository page lists every git worktree with its changes, ahead and behind, its sessions and a Stale tag, and removes or prunes them after a confirm card

### Changed

- The sidebar head holds Routines and Usage history beside Overview and Marketplace health

## [1.2.0] - 2026-11-12

### Added

- AGENTS.md (root and subfolder files) is listed as memory in a repo, with whether Claude Code loads it under the Project instructions setting and the CLAUDE.md files present; its pointers are checked and a change to any of them refreshes the repo
- `npm run sync:ci` copies the product's logos, its marketplace header, the final cut of each film and the demo film to the integrations.at CI folder on OneDrive, named by that folder's convention
- Add skill hint to routing mod: I replayed your past prompts against the 14 repo agents from before the plugin move
- A skill the skills CLI (`npx skills add`) put in `.agents/skills` or `~/.agents/skills` shows once, in its scope, with its source; one found only in `.agents` shows as installed there and not loaded by Claude Code, beside the agents that load it from that folder (GitHub Copilot, Codex, Cursor, Gemini CLI, OpenCode)
- Check updates and Update run `npx skills check` and `npx skills update` (`-g` for a global skill) for skills the skills CLI installed, after a confirm card
- Restore skills on a repo page runs `npx skills experimental_install` for skills listed in `skills-lock.json` but missing on disk, after a confirm card
- A skill's SKILL.md is checked against the Agent Skills specification: `name` and `description` required, the name lowercase with single hyphens, at most 64 characters and equal to its folder, `compatibility` at most 500 characters, `license`, `metadata` and `allowed-tools` optional
- A skill's `agents/openai.yaml` shows on its page; `policy.allow_implicit_invocation: false` reads as Codex's counterpart of `disable-model-invocation`
- `AGENTS.override.md` and `AGENTS.local.md` are listed as present and not read by Claude Code, and `~/.codex/AGENTS.md` and `~/.agents/AGENTS.md` as global AGENTS.md files other agents read
- `harness:find-skills` also searches `.agents/skills`, `~/.agents/skills` and the skills CLI's lock files before installing

### Changed

- The house rules' empty-search rule says the Grep tool skips gitignored files, so an absence check in a repo with ignored content folders runs `grep -r`
- The caveman hook templates (`hook-caveman-compression`, bash and PowerShell) keep caveman mode off for the rest of a session after a prompt that starts with `creative:`, the owner's trigger for creative work (2026-11-06); a flag file per session under `$CLAUDE_CODE_TMPDIR/creative-runs/` carries the run.
- AGENTS.md is read at the repo root and in subfolders only; a `.claude/AGENTS.md` is no longer listed as memory, checked or given editor warnings
- The `mod-authoring` skill ends a fix live: version bump with its changelog line, commit, `claude plugin update <plugin>@<marketplace>` and a new session (owner, 2026-11-07: "when i say fix this should be done automatically") (harness 1.1.2).
- The noun test in `context-engineering` (leaf `literal-requirements`) covers a class the owner names as the scope: its members are listed from disk and each one that fits is included, the projects named after it being the hard cases (harness 1.1.1).

### Fixed

- A skill installed in a repo with `npx skills add` now shows the source it came from, read from the repo's `skills-lock.json`, like a global one

## [1.0.1] - 2026-11-01

### Added

- Release build

### Fixed

- The Duration of a session and its place in the list follow its last message, not the last time the file was touched
- Weekly limit used on the session page and the weekly totals on the repo page follow Claude's own weekly meter: an account's limit is what it used since the meter's last reset divided by the meter's percentage, counted from that reset; without a readable meter the fixed estimate stays, and the hover says which one it is
- The CLAUDE.md checks follow its `@` imports: `harness validate`, the editor warnings and the Standard check read each imported file, such as an AGENTS.md, and report on that file's own lines; AGENTS.md gets the same editor warnings as CLAUDE.md
- Draw on a skill draws both perspectives at once instead of one after the other, a page change keeps showing Drawing... until the drawing arrives, a failed run says so on the page, and no `claude` process outlives its run or the extension

## [1.0.0] - 2026-10-31

### Changed

- Browser Automation Hunter is Automation Hunter and covers browser and desktop procedures: a guided run replaces the guided browser run, Create adds the procedure's name to the skill's triggers, Start from shows readable names with the procedure's goal and how in its hover
- Automation Hunter hunts your own Cowork chats and Claude Code sessions for browser and desktop procedures: ask for "last week", "week 2" or "my sessions" and a script prefilter hands Claude only digests of the sessions that used an external page or a desktop app; `harness browser-hunt sessions` runs the same prefilter
- Automation Hunter's Claude follows a system prompt built from the procedures hunted so far: what counts as a procedure, deep URLs and visible labels in each step, lessons inside the step they belong to, a last step that checks the result is live, no secret in a step, which steps stay manual, and how each procedure is kept
- `harness fleet` is `harness repos` and `@harness:fleet` is `@harness:repos`
- The extension's description and the README banner speak of harness engineering, and the README shows how Cowork work continues in Code with Handover
- The README opens with Quick start and Why Claude Harness, a table that links every section, and screenshots of Browser Automation Hunter and Cowork Handover
- One control set across the panel, from the approved look board: every tab, view switch, filter and plan picker is the same chip, every checkbox a slide toggle, every count one badge and every label one tag; buttons share one shape and the primary one takes the theme's accent
- Status, state and source values in every table are tags, a dot giving the state, and fixed-length columns (versions, toggles, states) are centred
- On the Plugin Hunter card, Retire is Replace: each switch's hover says what On and Off do, the switch sits right of its label in the remove button's column, the remove button is a bin, and Add skill or agent reads Add
- Every chat's input is one frame with its actions inside, at the bottom right
- The Automation Hunter's procedure card has two views: Steps, where each step opens to its link, labels, lessons and why it is manual, and Simple, a diagram of the steps by site; Draw replaces Simple with Claude's drawing in both perspectives, a small person icon marks the steps that need you, and hovering the name lists what the procedure does
- Both hunters share one chat column: it fills the page beside its card, the input sits at the bottom, Start over is in the page header, and New hunt starts a new hunt; the Plugin Hunter's input has no New plugin button
- The Plugin Hunter card's tags say what they mean (already in a plugin, plugin source, same as or differs from source, renamed to), the card no longer repeats "Hunted" and the request, "Replace all" carries no count, and on narrow cards every Replace sits in the bin column, its label over the switch
- The AI group's buttons say only the verb: Edit, Slim, Draw, Draft, Fix, Resolve, Merge
- The left nav uses one header style per level, Cowork's groups sit one level in, and the active sort toggle is quiet
- Cowork has one icon everywhere, the briefcase
- In the README each explanation sits above its screenshot, and the README and docs screenshots show the new look

### Added

- The left nav collapses to a rail and expands from any rail icon (Alt+Shift+B); the rail's active item is a quiet tint like the active nav toggle
- `harness cowork chats`, `cowork chat`, `cowork artifacts` and `cowork handover sources|plan|create`, and `harness browser-hunt procedures|plan|create`
- `harness sessions open` and the `@harness:session-analyze` mention open the current session on its session page
- Retake the four README screenshots: All four screenshots were retaken in Dracula Theme Soft and written to docs/images

### Fixed

- Every chat starts at the top, with the composer pinned at the bottom
- The Marketplace health page no longer stays blank
- The Plugin Hunter card keeps its row grid at narrow widths
- Text on the accent colour keeps at least 4.5:1 contrast in every theme



## [0.15.0] - 2026-10-30

### Added

- Cowork is a region of its own in the left nav, beside Claude Code and GitHub, with a link to Memory on claude.ai and an eye button that hides or shows it (`claudeHarness.cowork.show`) (#35).
- Cowork scheduled tasks: the Scheduled node and a task page list each scheduled task with the connectors and plugins it uses, read-only.
- The marketplace's plugin list has a Harness column that shows where each plugin is available; a Code only plugin carries Add to Cowork, which opens the claude.ai plugin settings (#37).
- Pull to Code copies a skill, or the skills of a plugin, that Claude.ai synced into Global or a repo as a Code-owned copy; `harness cowork pull <name> [--repo <dir>] [--kind skill|plugin] [--dry-run]` does the same from the command line (#45).
- Unit and UI tests for the Cowork views on synthetic fixtures; the UI tests never read the desktop app's real data (#40).
- The mod-authoring skill says which mod UI (band, panes, hover, click, images) works on the main screen, in fullscreen and in Windows Terminal, and that a band control needs a hotkey and a toggle shows both states.
- Pull to Code for scheduled tasks: a task's instructions become a skill; `harness cowork pull` takes `--kind task|project`, a project's CLAUDE.md becoming a rules file or a CLAUDE.md section (#46).
- Chats, Artifacts and Handover in the Cowork region: the desktop app's chats with their files, the Cowork sessions on claude.ai, every file the chats produced, and a handover card that Claude drafts and Continue in terminal opens in the target repo (#47).
- Browser Automation Hunter: a chat beside a procedure card, like Plugin Hunter, for the procedures of the browser-automations skill, with Create into the plugin's source in your marketplace.
- Draw with Claude on every Cowork page: skill, plugin, connector, scheduled task and chat.
- The scheduled task page lists every run on a Runs tab, newest first, with unread runs marked.
- The nav's Claude Code, Cowork and Repositories headers fold on click, and Collapse all / Expand all takes the GitHub button's place.

### Changed

- The plans Max 5x and Max 20x are Max and Ultra, as Anthropic renamed them; the setting values are `max` and `ultra`, and a saved `max5` or `max20` is rewritten once on activation.
- The MCP detail page shows the server's status in its header bar.
- claude.ai connectors are no longer probed: they show Claude Code's status, without Sign in or Retry.
- The Cowork detail pages carry their commands in the header bar (Pull to Code after Manage on claude.ai), the notice box is gone and the plugin details are redesigned.
- The Cowork pages link to the claude.ai pages for skills, plugins, connectors and capabilities.
- Cowork Handover joins Plugin Hunter and Browser Automation Hunter in the Overview's Claude group, which shows icons only on a narrow panel.
- The nav's top row no longer repeats the title Claude Harness, and its GitHub button gives way to Collapse all / Expand all; the GitHub Repo overview opens from the Show Fleet command.
- When nothing from Claude.ai is on this PC, the Cowork region says so in one line.

### Fixed

- The eye button hides and shows Cowork without an error when VS Code has not registered the setting yet, after an update without a window reload.
- The scheduled task page reads Runs on (Requires Claude Desktop with the device's name), Permissions (from the newest run) and the run counts from the triggers API as claude.ai shows them.
- The Cowork region's empty-state lines reach 4.5:1 contrast in light and dark themes.
- The Chats and Artifacts counts use the nav's count pill, so two and three digits fit.

## [0.13.21] - 2026-10-30

### Added

- `harness hunt add --name <plugin> [--skills a,b] [--agents x,y] [--market <m>] [--retire] [--dry-run]` adds skills and agents to a plugin your marketplace already has: it copies them as `hunt create` does, bumps the plugin's patch version in plugin.json and in the marketplace entry (and in the marketplace repo's package.json and package-lock.json when they carry the same version, as the harness plugin's repo does), updates the installed plugin, and with `--retire` retires the copies, backed up first. An element the plugin already has is reported as a problem, never overwritten, and a failed update takes the addition out again.
- `harness hunt create` and `hunt add` take `<plugin>:<name>` in `--skills` and `--agents` to move a skill or agent out of another plugin of the same marketplace: it is copied into the new or chosen plugin and removed from the old one, backed up first. Both plugins get a patch version bump and are updated when installed; a failed install or update puts both back.
- `harness hunt create` and `hunt add` list the lines that still name a retired copy, by its old place or its bare name, in CLAUDE.md, the rules, skills and agents of Global and the repos, and in the marketplace's plugins. They are only reported, never rewritten.
- `harness hunt catalog` lists the strays: folders under a skills root that have no SKILL.md, with what they hold. The `synced` folder under the global skills and dot folders such as `.trash` are not strays.
- `harness skills remove` takes `--repo <dir>` to delete a skill or a stray folder from a repo's `.claude/skills`, backed up first, and deletes an empty stray folder too.
- The `harness` plugin ships `mod-authoring`, `context-engineering`, `output-styles`, `hook-caveman-compression`, `claude-harness-consolidate`, `find-skills` and `visualize-conversation`, moved in from the global skills.
- `harness skills fix-paths --market <dir> [--plugin <p>]` repairs skills that moved into plugins: an absolute path to the skill's own global folder becomes `<this skill>/`, a path into a skill another plugin ships becomes `<plugin:skill>/`, a path to a skill that still exists in your global skills stays, and every other one is listed. Markdown only, backed up first.
- `harness media doctor` knows the production layout of a film folder (story.md, storyboard.json and .md, grounding.md, look.md, prompt.md, verdict.json, publish.md, ledger.jsonl, takes/ and evidence/) and no longer reports those files as loose or unknown. It runs the layout check of the producer plugin, or of film-producer when that is the one installed.
- `harness hunt create` and `hunt add` write a copied skill's own absolute path as `<this skill>/` in the plugin copy and list the paths into other skills.
- `harness skills move`, `split` and `remove` find a skill in the plugins of `--market` as well as in your skills, and `<plugin>:<skill>` picks a plugin's copy. A name found in two places stops and lists both.
- A Marketplaces section in the side bar lists every marketplace Claude Code knows with its plugin count and how many plugins are ahead. Each opens a marketplace page: its source, a header like the Plugins page, Draw with Claude with the Harness and Process views, and its plugins with Description, Installed, Latest and Sync. The marketplace headings on the Plugins page open it too.
- The marketplace page syncs every plugin that is ahead with one button, "Sync N plugins" in its header or Sync all over its Sync column: one confirm card lists them with their versions, then the marketplace is refreshed once and each plugin updated. A plugin that fails does not stop the others. The Sync column holds Sync plugin for a plugin that is ahead and "current" for the rest, on the marketplace page and in Marketplace health alike.
- The overview page has Plugin Hunter in its Claude group at the right end of the row with the Last sessions, Repositories and Recently changed tabs.
- The GitHub Repo overview, formerly the Fleet overview, has the GitHub icon and a search box on top that filters the repos by name or path.
- The Claude Harness icon in the activity bar opens the main panel, then puts back the side bar view you had open (the Explorer, Search, Source Control or any other) or hides the side bar again when it was hidden. The activity bar tree is gone; the main panel's own navigation holds every item.

### Changed

- `harness hunt create` and `hunt plan` need `--category` only for a marketplace that keeps its plugins in category folders. Elsewhere a new plugin goes to `plugins/<name>`, and a category given is not used, also in an empty marketplace.
- `harness skills rename`, and `skills repoint` to a plain name, change only the places where the name is a reference: in backticks, after a plugin prefix, in a skill path, in a link into the skill, and in "name skill". The same word in running text, and the agent of the same name, stay as they are; every line that still names it comes back as a check row. `skills rename --from` takes `<plugin>:<skill>`.
- `harness skills put` finds the skill in the plugins of `--market` as well, as `skills move` does.
- A leaf that `harness skills move` puts into a plugin's skill is no longer named under `~/.claude/skills`: inside that skill an absolute mention becomes `<this skill>/<path>`, elsewhere `<skill>/<path>`.
- The README film is new for 0.12.2: one panel for every repo, session replay with Restore, usage and cost, plugins built from your skills, plugin drawings, Resolve with Claude, `@harness` in the Claude prompt and the plan quota, with an MP4 of the same cut linked under it.
- The Claude group is last and at the right end of its bar on every view: detail page command bars, MCP sign-in rows, the map toggles, the session output-style draft, checkpoint and standard card actions, the repo page toolbar, the Plugins and marketplace page headers, the overview tabs and the Plugin Hunter composer, also when the bar wraps or shows icons only.
- Plugin Hunter on the Plugins page is a button with the telescope icon in the Claude group, in place of the pink primary button.
- The side bar runs Memory, Rules, Settings, Output Styles, Agents, Skills, Commands, Workflows, MCP Servers, Hooks, Mods, Plugins, Marketplaces, and its header buttons Home, Marketplace health, GitHub Repo overview, New, Refresh.
- The icon buttons of a page header sit on the vertical centre of the Claude group beside them.
- Draw with Claude draws a Harness and a Process view with one press for every kind that draws, skills, agents, commands, workflows, hooks, MCP servers, plugins and marketplaces, with the toggle in the figure. Each kind has its own Process prompt, no drawing is forced into a vertical stack, and each uses the width of the page. A marketplace's Process view shows how its plugins call, gate or plug into each other.
- The README intro calls Claude Harness a first-class tool for harness engineering and says what it lets you do: replay a session to any checkpoint, see what each agent and skill cost, build plugins from your skills with Claude, open every view as an `@harness` mention, and continue the task in a Claude terminal that opens with that context already filled in.

### Fixed

- A drawing whose svg repeats an attribute still shows, with its Harness | Process switch; before, the whole figure was hidden.
- `harness hunt create --files` (and the Plugin Hunter) writes the mods layout: a hook module, listed under `modules` by a ride-along hooks.json or given as `hooks/<name>.mjs|js|ts` beside one, lands at `mods/<name>/<file>` with the files it imports by relative path, and `hooks/hooks.json` names it as `../mods/<name>/<file>`. A command-hook hooks.json and an `.mcp.json` stay where placed, and the dry-run `files` rows show the final paths.
- `harness agents` reads the delegation plugin's routing pattern from `mods/orchestration/route.mjs` (agentic-orchestration, formerly agent-control-plugin) and falls back to `hooks/route.mjs` of older copies. The plugin's Process drawing reads the hook modules a plugin lists in `hooks/hooks.json` (`../mods/<mod>/register.ts`) and the files beside them, and a plugin's inventory counts those modules as hooks.
- `harness plugins rename` finishes the identifiers it used to leave as check rows: the old name in quotes and `mcp__<old>__` in the plugin's own code, the `<old>:`, `<old>@<market>` and `plugins/<old>` forms in the other plugins' code files, and the label of a `[<old>](plugins/<old>)` link in the marketplace's README.
- `harness skills repoint` no longer rewrites the plugin folder that ships the skill, nor the synced skills Claude.ai manages under `~/.claude/skills/synced`.
- `harness plugins rename` rewrites `<old>:` only where a name follows it with no space (`old:skill-name`), so a YAML key or a JS object key named like the plugin (`  github:` or `github: {`) is left alone.
- `harness plugins rename` also rewrites the plugin's own json, mjs, ts, js and py files and the `[name](name)` link of the marketplace's plugin list, lists each leftover mention with its line, and a second run after the rename finishes what is left instead of stopping.

## [0.12.2] - 2026-10-29

### Added

- **Process perspective on plugin drawings**: a Harness | Process toggle in the corner of a plugin's drawing. Harness is the drawing as before; Process shows the plugin's stages in the order they run, the outputs each stage hands on, the paths back to an earlier stage, loops, and a line per mod saying what it does. Draw with Claude draws the perspective on screen, and a plugin's Harness drawing stays as it was.
- The skill and agent rows on a plugin page show what each item does between the name and the tags, the full text on hover.
- **New hunt and History tabs on the Plugin Hunter**: New hunt splits the page in half like a chat beside its artifact. On the left the conversation runs oldest to newest, with one message box pinned under it: Hunt sends a message, Go sends it as a change to the card's ticked elements. On the right is the proposed card with its picker, Create and the count of selected elements. On a narrow panel the halves stack. History holds every other card together with the chat that made it, each collapsed to its header, which opens and closes it. After Create the page opens History on the new plugin.
- **Claude Go on Plugin Hunter cards**: a change to the card's ticked elements, for example "rename docker-images to hetzner-docker", goes to Claude with Go from the chat's message box. The answer shows in the conversation and the card updates.
- A rename shows on the element as an "as <new name>" tag, and Create writes the element under the new name with its `name:` front matter changed. Two elements that would end up with the same name stop Create.
- A thin progress line runs along the bottom of the page header while Draw with Claude runs, and on the Plugin Hunter while Hunt or Go runs; with reduced motion it stands still.
- `harness hunt catalog` takes `--kind` and `--query`, and `harness skills repoint --to` takes a `plugin:skill` name.
- `harness skills rename` renames a skill's folder and its `name:` line and repoints every mention, and `harness plugins rename` renames a plugin of a directory marketplace: its folder, plugin.json, catalog entry, dependents, `enabledPlugins` keys, and the namespace, id and path in the text that names it. Both back every changed file up first and support `--dry-run`.
- `harness check` reports a git repo whose `.gitignore` lacks `.time/`, `.claude/settings.local.json` or `.claude/scheduled_tasks.lock`, or whose index still tracks them. `harness check fix` adds the missing entries under one comment line and untracks the files with `git rm --cached`; they stay on disk. The scaffold script's `.gitignore` carries the three entries.

### Changed

- Git ignores the time ledger (`.time/`), personal Claude settings and the scheduler lock, and no longer tracks the ledger.
- The harness skills name the renamed plugins `angular-conventions` and `dotnet-conventions` (formerly `angular-plugin` and `dotnet-toolkit`).
- **Move into repo** replaces Link into repo on a global skill's page: the skill's folder moves into the one repo you pick and leaves the global skills, so a skill lives in exactly one place. Claude Harness makes no soft links any more; the Linked origin only shows links made before.
- Draw with Claude on a plugin draws both the Harness and the Process drawing in one press, the one on screen first, each shown as soon as it is ready.
- **Edit with Claude** replaces Review with Claude on skill, agent, command, rule, output style, workflow and plugin pages: the Claude it opens in a terminal reads the element's files, says what to improve and makes the changes you agree to.
- The Plugin Hunter button on the Plugins page carries the Claude mark and is the page's main button, in the theme's accent colour.
- Start over clears the chats in History too; the cards stay. Chat turns saved before this version are shown with the newest card made at or before them.
- The Plugin Hunter card's bar with Add skill or agent, the asset count, Retire all and Create sits under the title and prompt line instead of at the bottom of the card.
- Every row of a card, element or repo copy, lines up in the same columns: tick, name, copy state, Retire, Merge or Compare, remove.
- The Description and Category folder fields are off the card. Their values stay and Create still uses them; when a marketplace needs a category and the card has none, the Create hint says to ask Claude for one.
- `harness hunt create` gives a new plugin the author of the marketplace's existing plugins, and the marketplace owner only when there is none.
- `harness sources update` leaves README, CHANGELOG, tool folders, tests and docs out of a skill whose source is a repo root.
- The harness plugin installs as `harness@claude-harness`, formerly `harness-plugin@claude-harness`.
- `harness agents route` and the harness standard name agent-control-plugin, formerly orchestration-plugin, as the router plugin.

### Fixed

- On a Plugin Hunter card, an element that is not ticked has its Retire boxes and those of its copies cleared and disabled, and Retire all ticks only the copies of ticked elements.
- A click or a save in the panel is answered at once while sessions, usage and mod activity load in the background, and repo scans and file comparisons no longer hold the panel up.
- `harness sources check` reports a source with a lower version than the install as older, not newer.
- `harness skills repoint --to` no longer prefixes a name twice.
- Retiring a global skill that the skills CLI installed as a link no longer fails with `EPERM` on Windows: the backup holds the files the link points to, and only the link is removed, never its target in `~/.agents`.

## [0.11.2] - 2026-10-28

### Added

- **Draw with Claude** on plugin, mod, agent, command, workflow, hook and MCP server pages, as on skills: the button sits in the page's Claude group and the drawing shows above the details. A plugin is drawn from its manifest and its skills, agents, commands, hooks and servers, a hook or MCP server from its own entry, and a drawing is dropped when its source changes. Rule, output style, memory and settings pages have no drawing.
- **Review with Claude** on plugin, workflow and mod pages. A plugin is reviewed from its plugin folder.
- Hovering or focusing a drawing opens it enlarged in a hover card, up to 1600 px wide.

### Changed

- Detail page headers keep their button labels on every page type. A bar switches to icons only when its labels would need more than two rows, instead of below a fixed width.
- On detail pages the description and the document text run the full width of their area where nothing sits beside them, and a long description is split into paragraphs.
- Drawings show only named parts with short labels: no sentences, notes or boxes for parts that are missing, and no line crosses another line or runs through a box. A drawing made before keeps its look until it is redrawn.

### Fixed

- Detail pages open quickly while repos are checked: each check result sent the whole harness to the panel again and redrew the left nav, so a click took up to 2.7 s on a large harness. It now takes under 0.1 s, and a rescan of `~/.claude` pauses the extension about half as long.
- A row on a list page or in the left nav that was pressed while the panel redrew opened nothing. It now opens its detail page, also when the button is held down a while.
- Hook script rows open their page.

## [0.10.0] - 2026-10-28

### Added

- `harness generate` (alias `g`) makes sure an agent, rule, skill, command, hook or MCP server exists as given, in the repo or in `~/.claude`; a rerun with nothing to change prints `Nothing to be done.`
- `harness add <plugin>@<marketplace>` makes sure a plugin is installed through `claude plugin install` and enabled, and `harness new <repo>` scaffolds a repo's harness with the harness standard's scaffold script.
- `harness update` brings installed plugins up to their marketplace version and the repo's skills and agents up to their Global copies.
- `harness validate` checks a `.harness` script line by line and the harness of a repo, and `harness run <file>` validates a script, then applies it step by step, stops at the first failing step and ends with a summary table.
- Each step that writes prints a `CREATE` or `UPDATE` line with its size and backs up the changed files first, and `--dry-run` ends with `NOTE: The "--dry-run" option means no changes were written.`
- Exit codes are 0 for done, 1 for an error and 2 for bad arguments or a script error.
- `harness generate mcp <name>` adds an MCP server through `claude mcp add`.
- The docs page [Harness scripts](docs/harness-scripts.md) describes the `.harness` format: one command per line, `#` comments, `repo <dir>` to set the repo for the lines after it, and `--from` paths relative to the script.
- VS Code editor support for `.harness` files: syntax colors, completions, hovers and `validate` problems as diagnostics, see [Type-ahead](docs/type-ahead.md).
- Skill page: the Size card's findings (Description past the limit, More than an index entry, SKILL.md is long) each get a **Resolve with Claude** button that, after a confirm card, opens a terminal where Claude fixes that one finding.

### Changed

- Skill page: the Size card shows each finding as its title with its measure underneath, separated by dividers, so the text no longer wraps into a narrow column.

## [0.9.0] - 2026-10-28

### Added

- `marketplaces`: every marketplace with its plugins, how many are installed and enabled, and the problems the Marketplace Health view shows: an update available, or a plugin enabled without an install. `marketplaces rename --from <name> --to <name>` renames a directory marketplace in its catalog and in the settings that name it, and prints the `claude plugin marketplace` commands that register it again.
- `check [--repo <dir>]`: the Check Harness view on the command line, the known repos against the harness standard with each failed check and whether a fix exists. `check fix` applies the fixes for settings and hooks, with each repo's settings and hooks backed up under `<root>/skill-sync-backups/` first.
- `fleet`: the Fleet Overview on the command line, one row per repo with its layout, standard check, CLAUDE.md lines, plugins, hook copies and copies.
- `sync [--repo <dir>]`: the repo copies of skills and agents that differ from Global, with the files a sync would replace, add and delete. `sync apply` syncs them from Global, backed up first, and `sync plugin --name <plugin@market>` updates an installed plugin from its marketplace.
- `sessions [--repo <dir>] [--limit <n>]`: a repo's sessions in /resume order with their names, start, minutes and agents. `sessions rename --session latest|previous|<id> --title <t>` renames one the way /rename does.
- `mods --session latest|previous|<id>`: the mods and guards that acted in a session, how often each one allowed, denied, held or added context, and the denials and holds with their reason.
- `time [--repo <dir>] [--days <n>]`: the repo's time ledger by day for the last 14 days, with the total of those days and of the whole ledger. `lessons [--repo <dir>] [--find <text>]`: the entries of the repo's `tasks/lessons.md`, or only those that mention a text.
- `sources`: the skills installed from a source, with their version, install date and linked repos. `sources check` asks each source for a newer version, and `sources update --name <skill>` installs it, backed up first.
- Nine more `@harness:` mentions in Claude Code: `marketplaces`, `check`, `fleet`, `sync`, `sessions`, `mods`, `time`, `lessons` and `sources`. Tab completion knows the new commands and their options.

## [0.8.3] - 2026-10-28

### Added

- `@harness:<view>` mentions in Claude Code (harness-plugin): type `@h` in a prompt to pick `inventory`, `consolidate`, `agents`, `usage`, `delegation` or `hunt`. When the prompt is sent, each view runs once and Claude reads its output as context.
- `harness completion powershell|bash`: prints the Tab completion script for the `harness` command, which calls `complete` for the word at the cursor.
- The docs page [Command line](docs/command-line.md) lists the mentions, every command with its options, Tab completion and the exit codes.

### Fixed

- Tab completion after **Install 'harness' Command Line**: the lines it adds to the PowerShell profiles and `~/.bashrc` called `harness completion`, which did not exist, so Tab never completed anything.

## [0.8.1] - 2026-10-28

### Changed

- The harness-plugin now ships from this repository as the `claude-harness` marketplace (`/plugin marketplace add alexander-kastil/claude-harness`), and its version is the extension's version.
- The README explains how to install the harness plugin, in Claude Code and from a shell.

## [0.8.0] - 2026-10-27

### Added

- `agents list` on the command line: every agent of Global, the plugins and the repos, with its model, whether it is gated, and whether each copy is identical, nearly identical or differs from the global one. `--json` gives the same rows for scripts.
- `agents route "<prompt>"`: asks the subagent-delegation plugin which specialist owns a prompt, by running that plugin's `scripts/route.mjs`, taken from the marketplace folder Claude Code reads before any installed copy. It lists the owners with their scores, the gated agents it dropped, and the fallback. It exits 1 and names the missing script when no copy of the plugin has it.
- `usage --session latest|previous|<id>`: one session's tokens and cost by model, and its cost by agent type. `--week` adds the cost of the week the session falls in and the session's share of it; `--week-used <pct>` adds the share of the weekly limit that the session used.
- `delegation --session latest|previous|<id>`: the session's agents with their model, status, minutes, turns and cost, the decisions the delegation hooks made, the open and closed slips, and the findings.
- `media doctor <dir>`: checks a film or images folder under `assets/films` or `assets/images`. It reports a misplaced file, a path a script or changelog names that does not exist, each output against its changelog's seconds, size and fps, and whether the media is stored in Git LFS, checked only for films Git tracks. Outputs with the wrong name are reported once per name, and a path is also tried from the repo root before it counts as missing. It never writes; it exits 1 when it finds problems.
- `skills move | split | put | remove | repoint` reorganise skills from the command line: move a leaf or folder to another skill and repoint every mention of its path in skills, agents and `--market` plugins, split leaves off into a new skill, put new text in place, remove a leaf or skill, rewrite one skill name to another. Each backs every changed file up under `<root>/skill-sync-backups/` first; `--dry-run` prints `[dry-run]` lines and writes nothing. `hunt create --files <file>=<path in plugin>` adds a hooks.json, hook script or `.mcp.json` to the plugin (a plugin may consist of these alone), `--drop-files` retires the sources under the Claude folder, and `--market` also takes the marketplace folder.
- `complete --line "<command line>" --position <n>`: the type-ahead candidates for the word at the cursor, one per line, or a JSON array with `--json`.

### Changed

- The README has a Command line section: the `node <extension folder>/out/src/cli.js` form and one line per command.

## [0.7.1] - 2026-10-27

### Added

- A command line for the harness, in preview: `out/src/cli.js` in the installed extension, plain Node without VS Code: `inventory`, `consolidate` (with `consolidate retire`) and `hunt catalog|plan|create`, text by default and `--json` for scripts. A command that writes runs for real; `--dry-run` prints each action as `[dry-run] ...` and writes nothing. With `--json` every command ends in one object with `applied`, the same shape for both.
- Create in Plugin Hunter, and `hunt create` on the command line, start the `claude` CLI for the install without a shell and with an argument array (`claude.exe` from the PATH, or `claude.cmd` through `cmd.exe`), so Node no longer prints the DEP0190 warning.
- When `claude plugin install` exits 0 but the plugin is not in `installed_plugins.json`, Create now says exactly that and names the file, instead of "failed: exit 0". The rollback is unchanged.

## [0.7.0] - 2026-10-27

### Added

- Add to Claude Context, on the Explorer's right-click menu for files and folders, in the Copy Path group. It types the item as an `@` mention into the active terminal's prompt, where Claude Code reads it as context, and does not press Enter, so you can add more text first. Select several items and each gets its own mention, separated by spaces. A folder is one mention of the folder itself, not one per file: Claude sees its listing and reads what it needs. A path with a space is quoted, as `@"C:\my dir\a b.txt"`. With no terminal open it shows a warning asking you to open a Claude terminal first.

## [0.6.5] - 2026-10-26

### Added

- Checkpoints on the Session page's Timeline. A ring marks every prompt where Claude Code saved a checkpoint of the files it edits. Click a ring to list the files Claude changed after that prompt; each file opens in VS Code's side-by-side diff, the file as it was at the prompt on the left and as it is now on the right.
- Restore files to here, in a checkpoint's detail. A card names every file it will overwrite, recreate or remove before anything is written. It undoes the edits Claude made with its own edit tools back to that prompt, not the whole folder: changes from shell commands or by hand are not in a checkpoint.
- Rewind the conversation, beside it in the Claude button group. It opens the session in a terminal, like Continue, where Claude's own rewind takes the conversation back. The extension never edits the transcript.
- Rename Session, on a session row's right-click menu and in the palette. An input box is prefilled with the session's current name. Confirming writes the name the way Claude Code's `/rename` does, so `/resume` shows it too; Escape or an empty name changes nothing. From the palette it first asks which session.
- Retire all in Plugin Hunter, at the foot of a plugin card beside the asset count. It ticks Retire on every listed copy at once, global and repo, and clearing it clears them all; it shows a dash while only some are ticked and follows the single ticks. The Retire ticks themselves still start off.
- Compare on a repo copy of an agent that differs from the global one, in Plugin Hunter. It opens the two files side by side in the editor. Agents are not merged here.
- A Mods section in the sidebar and on the overview, listing the installed plugins that are mods. It replaces the Hook Scripts section.

### Changed

- Plugin Hunter starts on the marketplace you used last, or else on your own marketplace with the most installed plugins, not the first one by name.
- Plugin Hunter shows one count of skills and agents: the page header and the Hunt confirm card agree, and Claude is sent exactly those, from Global and from every known repo, with where each has copies and which installed plugin ships it. Before, Claude saw only Global, the open repos and plugins, and could answer "all global" for an element that also had repo copies.
- A search in Plugin Hunter that finds elements now puts them on a plugin card in the same answer. The empty state says how to start.
- After an answer, Plugin Hunter scrolls to the newest reply with its card below it. While Claude works, the box is emptied so your message shows once, the waiting reply counts the time so far, and Start over and New plugin are disabled.
- Two repos with the same folder name show the folder they sit in on a Plugin Hunter card. A differing repo copy of an agent has one Compare button instead of a repeated note in each row. The card's Description box grows with its text.
- Plugin Hunter's Claude replies are at most two short sentences, since the card already lists every element with its copies. A longer reply is shown cut to two lines.
- Text Claude writes is kept short everywhere it reaches you. A Plugin Hunter reply is cut to two sentences, and a "left out" note says only how many. A plugin card's result or error shows two lines, the whole text in the hover card. A drafted output style is asked for at most eight one-line rules. The Consolidate merge asks Claude for one sentence with a count, not a file list. A session name is one line of at most 100 characters. A sub-agent's report shows two lines on its detail, the full report one click away, and its hover card three lines.
- The Hunt confirm card says "Uses your own Claude account" instead of naming the command.
- The hook scripts of the `hooks/` folder are listed in the Hooks section, under the group Scripts, and the Fleet overview's hook copies count them there.
- A session is named in the order `/resume` uses: its agent name, then its custom title (`/rename`), its AI-generated title, its summary, its first prompt, and last the first 8 characters of its id. Before, a session was always named by its first prompt.

### Fixed

- A created Plugin Hunter card lists every element that went into the plugin. After a refresh it listed only the elements whose copies were not retired, because the retired ones were no longer on disk.

## [0.6.0] - 2026-10-25

### Added

- Claude usage in the status bar: `5h 12% · wk 47%` for the 5-hour session and the weekly limit, read live from your Claude account with the sign-in Claude Code already stores in the global harness folder. The item turns to the warning color at 75% and to the error color at 90%. Its hover card has one bar per limit (the weekly limit of a single model gets its own bar): the fill is the used share, the tick is how much of the window has passed, and two lines mark the warning and critical shares. Next to each bar is the time until the reset, as `hh:mm` for the 5-hour session and `dd:hh:mm` for the weekly limits, and the card ends with when the values were read. Clicking the item opens Claude Harness. While a read fails, the item keeps the last values and says so. See [Settings](https://github.com/alexander-kastil/claude-harness/blob/HEAD/docs/settings.md#claude-usage-in-the-status-bar).
- Five Quota settings: `claudeHarness.quota.enabled` hides the item and stops the requests, `quota.warnPercent` and `quota.criticalPercent` set the two shares, and `quota.activeRefreshSeconds` (60) and `quota.idleRefreshSeconds` (120) set how often the limits are read while Claude was used in the last 10 minutes and while it is idle.
- New Claude Terminal, on Ctrl+F1 and as a Claude mark button in the title bar of the editor. It starts `claude` in a new terminal, in the folder of the active editor's workspace folder (the first workspace folder, or your home folder, when none is open). Every new terminal gets its own name: Claude, Claude (2), Claude (3).
- Paste Image into Claude, on Ctrl+V in a terminal on Windows. When the clipboard holds an image and no text, it saves the image as a PNG in a `claude-harness-images` folder of your temp folder and types its path into the terminal, so Claude Code reads the image. A clipboard with text pastes as before.
- Four Terminals settings: `claudeHarness.terminal.location` (editor or panel), `terminal.openToSide`, `terminal.command` (the command or full path that starts Claude, for example `claude`) and `terminal.args` (extra arguments such as `--model sonnet`, added to every interactive session).
- Four Lists settings for how many rows a list shows before its show all control: `claudeHarness.lists.sessions` (10), `lists.recentRepos` (10), `lists.huntCatalog` (60) and `lists.decisions` (6). A change applies without a reload.

### Changed

- Every terminal Claude Harness opens (Open Claude Here, Review, Slim, Try it, Fix, Consolidate, Analyze, Continue, the MCP sign-in, plugin install and uninstall, marketplace rename) now opens in the editor area, beside the files you have open, instead of in the bottom panel. Set `claudeHarness.terminal.location` to `panel` for the old place, or `terminal.openToSide` to `false` to open it in the group of your files.
- Those terminals start the command from `claudeHarness.terminal.command`, and the sessions also take `claudeHarness.terminal.args`. Plugin install, uninstall and marketplace commands use the command without the extra arguments.
- The settings are grouped in the Settings editor under General, Terminals, Quota and Lists.

## [0.5.0] - 2026-10-25

### Added

- Share, in the right-click menu of agents, skills, commands, output styles, rules, plugins, CLAUDE.md files, hooks and MCP servers. It packs the element in its native format (a zip for a skill or plugin, one file for the rest) and saves it to your Downloads folder, with a Show in folder button. For an item that ships with a plugin, a card asks whether to share only that item or the whole plugin. Values that look like secrets (keys, tokens, passwords) are listed in a card before anything is saved, and are saved as they are only after you agree.
- Import Skill..., Import Plugin..., Import Agent..., Import Command..., Import Output Style..., Import Rule..., Import CLAUDE.md..., Import MCP Server... and Import Hook... take a shared file back in. You pick the scope, and a card lists every file it writes. An element of the same name is replaced after a backup to `~/.claude/repo-sync-backups`, or imported under a new name. An MCP server or hook is merged into the settings file instead of replacing it. A plugin is written into a directory marketplace of yours and installed from it. Each Import button sits in the header of its type page, and the commands are in the Command Palette.
- Sync in the row menu and the sidebar tree for a skill that has a source: it checks the source and, when it is newer, offers the update.
- Sync from Global on a repo skill or agent whose copy in the repo differs from the Global one. A card lists the files, the copy is backed up, then overwritten with the Global version.
- Sync Plugin from Its Marketplace, in the Marketplace health page and the plugin menu, for a plugin whose marketplace is ahead of the installed copy. It updates the marketplace and the plugin.
- Sync to Other Copies for an MCP server that is configured differently in several files. A card asks which configuration to keep, then replaces the entry in each file after a backup.
- A skill with a source shows a chip with its `owner/repo` in the header of its page.
- Skill sources. Add a skill from a skills.sh or GitHub address with the new **Add from skills.sh** button on the Skills page: a card asks for the address, shows the skill's description, its files and a reminder that a skill is third-party text, and installs it into `~/.claude/skills` after you agree. A skill you copied by hand can be connected to its source with **Connect to source**, and its page then shows what the distributor's files replace, with your own files named.
- **Check updates** asks GitHub whether the folder of each skill that has a source changed, with one request per repo and no download. The Origin column on the Skills page reads `distributor` for such a skill, with `owner/repo` in its hover card, and the Sync column shows `current`, `update`, `unchecked` or `gone`. Two new presets, **From a distributor** and **Update available**, filter the page. A skill with a newer version says so in the Sync column and in a banner on its page, with the version pair when its SKILL.md has one.
- **Update** replaces a skill's files in place, for one skill from its page or for every skill a check found newer from the Skills page. The card names the files that are overwritten, added and deleted, and the old files are backed up to `~/.claude/repo-sync-backups`. Setting `GITHUB_TOKEN` or `GH_TOKEN` raises GitHub's limit of 60 requests an hour.
- **Link into repo** on a global skill's page gives the repos you pick a soft link (a directory junction on Windows) to the skill, so updating the global skill updates every linked repo. A repo that already has its own folder of that name is listed as disabled with the reason, and the skill's page says which repos it is linked into.
- The source of each skill is recorded in `~/.claude/.skill-sources.json`. Skills that the skills CLI (`npx skills add -g`) installed show their Origin from its lock file, which is only read, never written, and an update from Claude Harness turns such a link into a real folder in `~/.claude/skills`.
- Five commands: Add Skill from skills.sh or GitHub..., Connect Skill to its Source..., Check Skills for Updates, Update Skills from their Source and Link Global Skill into a Repo.... See the new [Skill sources](docs/skill-sources.md) page.
- Plugin Hunter. The new **Plugin Hunter** button on the Plugins page opens a page where you talk to Claude about the skills and agents you already have. Ask it to search your harness, to create the plugin or to take an element out, and **Start over** clears the conversation. Each proposal is a card with a name, description and category, a tick to include each element, and a **Retire** tick on each global or repo copy it replaces. A repo copy that differs from the global one has a **Merge** button. **New plugin** starts an empty card, and **Add skill or agent** picks from your skills and agents with a search. Only a directory marketplace on your disk can be picked, because Claude Code overwrites its copies of GitHub, git and URL marketplaces. **Create** shows a card that lists every file it writes, then writes the plugin and its marketplace entry, installs it and retires the ticked copies, with a backup in `~/.claude/repo-sync-backups`. See [Plugins](docs/plugins.md#plugin-hunter).
- The Enabled column of the Plugins page is a switch. It enables or disables the plugin in the scope of its row, and clicking it does not open the plugin.

### Changed

- Confirm cards can ask for text and offer a list to pick from, with an inline error under the field, so the address and repo questions of the skill sources stay in the panel instead of a VS Code input box and pick list.
- The buttons in a page header wrap onto a second row in a narrow panel, instead of being cut off or overlapping the title.
- Downloads of a skill that a closed card or window left behind in the temp folder are removed.
- Every action that starts Claude sits in an AI group: a button group led by the Claude mark, with each action as its own button and icon. Review with Claude uses a lightbulb with a sparkle. A lone Claude action gets the same group.
- Detail pages are denser. The info card shows labelled facts (label and value) in two captioned groups, Details and the figures, instead of loose pills. Flags read as words ("Manual only", "Listed" or "Hidden", "Kept" or "Replaced"). The kind kicker and filler sentences are gone, and the status is a single Status fact, boxed only on an error or a warning.
- Page heads show a short count line, for example "13 assets · repos/shop-api", with the full path on hover.
- Effective harness: the Memory table lost its duplicate File column (the path is in the Name hover), and loaded paths show as `~/.claude/...` or relative to the repo.
- The Models tab is a one-line table with Tokens, Cost, Of limit, and Replies or Launches. The harness standard card no longer restates itself.
- The sessions search and the Headless runs list use the same one-line sessions table.
- The cost legend shows "<1%" instead of "0%" next to "<$0.01". Session KPI notes are shorter, with the long text on hover. Findings have no "nothing recorded" chip, the Decisions legend text moved into the tab hover, and output style counts are labelled chips ("1 word").
- Plugin Hunter has a one-line placeholder, "Retire" ticks with the wording on hover, "No plugin cards yet." and a shorter notice when there is no marketplace. Used in and Fired in wording is shorter.
- The second line of a row in the sidebar and the tree shows at most three facts per kind, each with a hover card that says what it is.
- The tables on the type pages use short tokens. Origin reads `global`, `repo`, `linked`, `marketplace` or `distributor`, and Sync reads `current`, `update`, `unchecked` or `gone`, with the details in the hover card. On the Skills page Sync replaces Tools. Changed counts days. An uncounted Cost or Used is a red 0. Text columns are left-aligned, columns with nothing in them are dropped, and a narrow panel drops the low-priority columns first.
- The billing switch reads Team and API, with the full name in its hover card.
- Plainer wording on the overview, the Fleet overview, Marketplace health, the sidebar and the command titles.

### Fixed

- The VSIX no longer bundles the Marketplace film workspace (`assets/film-*`).

## [0.4.0] - 2026-10-24

### Added

- Used in tabs beyond agents and skills. Commands, plugins and output styles get one, listing the sessions that used them. A plugin's tab has a table per element, and its Skills and Agents tabs show a use count on every row. Rules and CLAUDE.md files get a Loaded in tab instead, and a path-scoped rule that no session ever loaded is marked Never matched. Every such tab starts with a strip of the last 7 days of activity.
- A Used column (count and last use) on the Agents, Skills and Commands type pages, with the presets Never used and Not used in 30 days. The column reads the usage index, which is built the first time a Used in tab is opened.
- MCP servers show how often their tools were called: a calls chip on every tool card, and the Tool list tile reads `N tokens every session, M calls`.
- Failing hooks appear as findings on the session page, the repo page's Hooks table has a Failures column, and the sessions list can be filtered by A hook failed and A mod denied a tool.
- The Timeline on the session page has a Mods layer. It shares the Mods toggle of the Delegation map, so the two stay in step.
- The repo page's Memory and Rules tables have a Last session column showing what the latest session actually loaded, and a Loaded by the last session section lists it.
- Review with Claude on skills, agents, commands, rules and output styles opens Claude in a terminal to review the element.
- Try it on agents, skills and commands starts Claude in a terminal with the element already selected (`claude --agent <name>`, `claude "/<name>"`).
- Continue session, next to Analyze, resumes the session itself instead of a copy, and warns first when the session is still live.
- Analyze is also on each row of a Used in tab and on each row of the sessions list.
- Last 7 days in more places. The Models tab has a This repo row and a By agent type group, and the agent page has a tile with its launches and cost over the last 7 days.
- The type tiles of the overview are one line high, with the count beside the icon and the label, and a count of zero is dimmed. The harness tiles of the repo page share the style. The lists of the overview are tabs under the search box: Last sessions, Repositories and Recently changed. The page remembers the last tab, and search results show above the tabs. Last sessions lists the 10 newest sessions over all repos, with title, repository, branch, start, duration, agents and live state; each row opens the session. Each row of Repositories spreads its data over the full width in columns: memory, rules, agents, skills and MCP counts, sessions and cost of the last 7 days, and the time since the last session. The search box is now Search Harness & Sessions, and matching sessions show as a group of their own.
- Ctrl+Alt+A opens Claude Harness.
- The sidebar shows the color of an agent as a swatch, for agents with a `color` in their frontmatter.
- A Fired in tab on the pages of hooks and hook scripts lists the sessions where the hook ran: the run count, the failures with their exit code and the average duration. A run is matched by its command, then by its event and matcher. The tab builds the index when you open it.
- The Used in tab of an agent has a Hooks column, such as `2 denied · 1 failed`, for the tool calls a hook or mod denied and the hook runs that failed inside that agent's own run.
- Each finding on the session page is a card: a kind label, a line of evidence, chips for the time, the tokens and the share of the session it cost, Why it matters, What to do, and a Show on map button that selects the agent's row on the Delegation map and centers it. A stopped run says whether you stopped it on purpose (a prompt shortly before) and becomes a note when a later run of the same type finished the job. Warnings come before notes.
- Draft output style shows the finished draft as one region on the session page: name, description, settings, every instruction in full, and a footer with the file, its cost and Open file. A placeholder holds the space while drafting, an error replaces it when drafting fails, and the Model select has a visible label.
- A Size card on a skill's page flags a long description (over 200 tokens, or past Anthropic's limit of 1024 characters) and a SKILL.md that is too long (over 500 lines or 5000 tokens). The flag is weighted by how often the skill ran, and the card lists the largest `##` sections to move out.
- The References tab of a skill shows a token bar per file, with the flags Giant, Tiny, Not linked and Two levels deep.
- The Skills type page has a Desc column and a Cost column (description tokens times sessions), and the presets Ranked by description cost and Long description.
- Slim with Claude on a skill page appears when something is flagged, and opens Claude in a terminal to say what to move and cut.
- Consolidate, on the page of a repo skill and in the right-click menu of repo skill rows in the sidebar and on the type page, moves the skill to the plugin it ships with (its marketplace source folder, never the installed copy), otherwise to global. An identical copy is retired. A differing copy is merged first, in the diff editor or with Merge with Claude, and retired once the copies match. A skill that exists only in the repo is moved to global.
- The commands of an item page sit below the title in boxed, labelled groups: page, file, Claude, item and draft.
- The page of every harness element has a new header of two lines. The first line has the kind chip, the name and the source chip (the repo, the plugin or Global), and the two chips share one shape. It never wraps, and a name that does not fit is cut, with its full text in the hover card. The second line shows the whole path, wrapping after folder separators, with the file name last.
- Count usage, a button on the Agents, Skills and Commands type pages, builds the usage index on your click. Until it exists, the Used column says `not counted yet`.
- A plugin's Enable control on its page, labeled Enabled for your user.
- The Files tile of a skill says in its sub-line what the files are: SKILL.md, references, scripts and the rest.
- An MCP server that fails to connect shows its error in a box on its page, with Retry that shows it is retrying. A server that needs a sign-in offers Sign in, and a switched-off server shows no sign-in.
- A Configure Tools... lens above the tools fields in the frontmatter of a harness file opens the tool picker, where the built-in tools have a heading of their own.
- The sidebar tree works from the keyboard: arrow keys move between rows and fold them, Home and End jump to the first and last. Repos have a right-click menu.
- The Review group on the session page has the tabs Findings and Output style.

### Changed

- Ran as general-purpose is a finding only when an agent you have fits the run's description, and it names that agent. Main thread made N edits shows only at 10 edits or more that outnumber the agents' edits, with the share of edits as a yardstick.
- A global section header in the sidebar (Agents, Skills, MCP Servers and so on) opens the same page as its tile on the overview, and still folds and unfolds.
- On the Delegation map, agent rows and the type rows of the Sum view show tokens instead of a message count.
- Save changes? (Save, Don't Save, Cancel), delete MCP server, move to trash, uninstall plugin and retire copies ask in a card in the panel instead of a system dialog. The cards that delete or remove something have no Don't ask again. Started from the sidebar or a tree menu, they still use the dialog.
- Saving any item switches back to View mode, with the Save button, with Ctrl+S and with Save on the unsaved-changes card.
- Every action that starts Claude shows the Claude icon, including Open Claude Here in the title bar of the tree.
- The search boxes of the type pages and the sessions page use the full width, and the border of every search box has more contrast in the dark and the light theme.
- Try it asks in a card before it starts Claude, and the Don't ask again switch of every card starts off. A card that deletes or removes something has none.
- The page of an item that a plugin ships is read-only, and the host refuses edits to it as well. A new item opens in View mode.
- View and Revert on an item with unsaved changes ask before they discard them.
- Consolidate reads `Consolidate X into Global`, and the button that removes the repo copy is Retire repo copy.
- The command bar of an item page collapses to icons when the page is narrower than 760 px, and the hover cards say what each one does.
- Error text is red everywhere, and an MCP error no longer repeats its code (`ECONNREFUSED: ECONNREFUSED:`). Secondary text and the weekday labels of the activity strips have more contrast.
- A type page opened from a repo lists only that repo. The items of a plugin are their own scope, so the counts in the header match the list. A global item with a copy in a repo reads `global, with a copy in X`.
- A rule that no session loaded says so in its Loaded in tab, and a hook run is matched to a hook only by its own command, so failures no longer land on a hook that never ran.
- Marketplace health lists Local, on disk above Hosted.
- The Models tab names the scope of its groups: By model and By agent type cover all repos of this account.
- The Fleet table shows a dash or 0 instead of a blank cell, and its count reads 1 repository.
- Below 640 px the sidebar sits above the page instead of beside it.
- The Repositories table of the overview drops its secondary columns to fit a narrow panel.
- The Used, Desc and Cost columns of the type pages have fixed widths, so the Description column keeps the rest.
- The Last 7 days figure of an agent is a chip beside Model and Color instead of a tile on a row of its own. In a narrow panel the tiles are shorter, and an odd last tile spans the row as a slim band.
- The selected row of the sidebar scrolls into view, the hover cards dismiss, and an empty search shows one message. Home clears the search of the overview. Section headers stay on one line, and a section with more than three views gets a View menu.
- On the session page, Delegation is now called How the work ran, and the legend sits inside the view box. The labels of Concurrency and Scatter no longer overlap the axis ticks, the median lines or each other.
- The agent count of a session page matches the list: only runs with a transcript count, and a note names the launches that never started.
- The hover card of a session row shows a heading, the first prompt and the repo, branch, date and agent count, instead of a file path.
- Opening the sessions page from Search sessions in the sidebar no longer shows a blank panel.

## [0.3.1] - 2026-10-23

### Added

- Prompts on the Delegation map's Full timeline: each prompt is its own box on the main thread, above the step it started, with its first line inside and the whole prompt, pasted blocks set apart, in its hover card. Off by default. See [Sessions](docs/sessions.md#delegation-map).
- Mods on the Delegation map's Full timeline: one toggle shows what every mod did, as a chip beside each step and on the connector of each agent it concerns, with one section per mod in the hover card. A hook that denied a tool call shows as a stop sign. It reads the hook traces Claude Code writes into the main and subagent transcripts, so it needs nothing installed: a hook whose text opens with `<name>: ` gets its own mod, any other hook output goes under Hooks. On by default, and shown only when the session has hook traces. See [Sessions](docs/sessions.md#mod-events).
- A mod can ship `.claude-plugin/harness-events.json`, pointing to a per-session event log, to put its own events and labels on the map. A transcript trace that the log already holds shows once. See [Sessions](docs/sessions.md#mod-events).
- Analyze on the Delegation map opens a new Claude in a terminal on a copy of the session, in the folder the session ran in, to ask about it in a chat. The original session stays untouched. When the session started agents, the copy is told where their transcripts are. See [Sessions](docs/sessions.md#delegation-map).
- A live session's page reads the transcript again every 5 seconds while it is in sight, repaints only when something changed, and keeps the scroll position.
- A Used in tab on the page of an agent or skill lists the sessions that used it, newest first: when, the repo, the session (a click opens it) and how often it was launched or used. It reads the transcripts of every account, the agents' own included, and keeps an index, so a later visit reads only what was added since. A global agent or skill leaves out the sessions of repos that have their own copy. See [Sessions](docs/sessions.md#used-in).
- Edit mode of an agent always has a color row: eight swatches, first the colors your agents already use, most used first, then Claude Code's own colors; a field for any hex code, where an invalid code is never saved; and None, which removes the `color` field. See [Editing](docs/editing.md#edit-an-item).
- A contributor guide, [CONTRIBUTE.md](CONTRIBUTE.md), walks through forking the repo, a feature branch, syncing with the owner's master, trying the change in VS Code and the pull request, with a Claude Code command for each step (`/git-contribute-setup`, `/git-contribute-start`, `/git-sideload`, `/git-contribute-sync`, `/git-contribute-pr`, `/git-contribute-finish` and `/git-contribute-cleanup`).

### Changed

- A click on a section header in the sidebar folds or unfolds it, and so does a click on a repo's Sessions row, instead of opening the type page or the sessions page. The type pages open from the tiles of the overview and the repo page, the sessions page from the repo page's Search and filter button.
- The eight named agent colors are fixed values instead of theme colors, so an agent has the same color in every theme. A hex value or CSS color name in an agent's `color` field shows as that color in the tables, the session lanes and on its page.
- The VSIX ships only the files its runtime packages need, so the download is smaller.
- The last 7 days by model moved from the sessions page to a Models tab on the repo page, still over all repos of each account.
- The cost card and the weekly summary say less: a shorter billing description, no asterisks, and no hover cards repeating how the limits were measured.
- Draft output style asks in a card under its button instead of a system dialog, like Analyze, with a Don't ask again switch that remembers the answer.
- A type page opened from a repo starts filtered to Global and that repo, the elements that load there, instead of the repo alone.
- The license is the Claude Harness License 1.0: free for internal use in your company, no redistribution or derived works. See [LICENSE](LICENSE).

## [0.2.35] - 2026-10-22

### Added

- The Billing switch on the session page lists Pro and Team Standard next to Max 5x, Max 20x, Team Premium and API billing. Both new limits are derived estimates, one fifth of Max 5x and of Team Premium. For a Team plan, the weekly summary's hover card notes that Claude Code's status line carries no rate limits for it. See [Sessions](docs/sessions.md#session-page).
- The settings `claudeHarness.plan` and `claudeHarness.accounts` set the plan of each Claude account, and list more config folders (`CLAUDE_CONFIG_DIR`) on one machine. The sessions of every account are listed together, each labeled with its account, and the cost row starts on the account's plan. Default is empty, which changes nothing. See [Settings](docs/settings.md#several-accounts).
- The sessions page opens with the last 7 days of each account: tokens and cost at API list prices per model, over all repos and agents, and the share of the plan's estimated weekly limit when a plan is set. See [Sessions](docs/sessions.md#last-7-days).
- The settings `claudeHarness.weekStart` and a `weekStart` per account (`Mon 11:00`, UTC) align the weekly summary to the plan's reset. It then counts since the last reset and its heading says Since. Empty keeps the rolling 7 days. See [Settings](docs/settings.md#several-accounts).
- Model rows of the weekly summary say `of limit` for the share, and show dollars when no plan is set.
- A plan can carry a limit for one model family. Team Premium and Team Standard get a Fable line, as a share of their own limit (about $215 and $43), estimated from the same single measurement. See [Sessions](docs/sessions.md#last-7-days).
- A Tools tab for skills and commands. Pre-approved lists the `allowed-tools`, which run without a permission prompt while every other tool stays available under your permission settings. Named in SKILL.md (Named in the prompt for a command) lists the tools the instructions name. A skill with `context: fork` also shows the agent it runs in and that agent's tools.
- A References tab for skills: the markdown files beside SKILL.md that Claude reads when the instructions send it there. The Files tab keeps the scripts, templates, assets, examples and evals.

### Changed

- The Team Premium weekly limit is 1010 $ at API list prices, up from 861 $, and Team Standard 202 $. Measured against the Claude app's usage card on one Team Premium seat, 2026-10-22; one sample, still an estimate. See [Sessions](docs/sessions.md#session-page).
- Every page in View mode is laid out like the session page: the summary card and KPI tiles on top, then a tab bar that shows one view at a time. Each tab shows its count, the page remembers the last tab per kind, and switching tabs keeps the scroll position. Edit mode is unchanged.
- The View: picker in a sidebar header is a row of toggle buttons, one per grouping and sort, and the section headers are taller.
- Links is now Connections, split into Refers to and Referred to by.
- A permission rule such as `Bash(git:*)` shows the tool, with what it is limited to in a muted color.
- A command's tools tile is now Pre-approved.
- The session page's cost card no longer shows the explanation under the Billing switch; each plan's hover card says what its share measures.

## [0.2.31] - 2026-10-22

### Added

- Type pages for every kind of harness element. A click on a section in the sidebar, or on a tile of the overview or a repo page, lists every element of that kind in a table instead of opening the first one. The search filters as you type; quick filters with counts (such as Restricted tools, From plugins, Changed this week and Has copies) and field filters (Tool, Model, Color, Source, Plugin, Marketplace, Event, Scope) narrow the list. Typing `tool:` in the search lists the tools to pick from. The scope you came from is a removable filter. The chevron still folds the list in the sidebar.
- Repo page tabs: Overview, Effective harness and Sessions. Overview shows sessions, agents launched, what every session loads, copies, the harness by kind, recently changed elements and the harness standard. Effective harness lists memory with its imports, rules, plugins switched on for user, project and local, and hooks.
- Grouped lists in the sidebar and on the type pages, with a View: picker and collapsible group headers. MCP servers group by origin (Registered manually, claude.ai connectors, From plugins), skills into Own skills, Linked and From plugins, agents into Own agents and From plugins, rules into Always loaded and Path-scoped, hooks by event, plugins by marketplace, and a repo's sessions by day.
- Skills of enabled plugins appear in the global Skills list, read-only, the way plugin agents already do.
- Duplicate MCP servers are flagged, for example a server registered both as a claude.ai connector and in `~/.claude.json`, or by several plugins.
- View mode for detail pages, beside Edit. A summary card shows the description, trigger phrases and example tasks as chips, and the frontmatter in words. Tiles show what the element costs in context: its description in every session and its body when it runs. The body renders as a document with an outline. Side cards show tools grouped by MCP server, preloaded skills, files, what the element mentions and what mentions it.
- Names of skills, agents and commands in a document link to them. Hovering or focusing one shows a card with its origin, description and key numbers; a click opens it and adds a Back button, and Alt+click opens its file. A skill's own files named in the text open in the editor.
- View mode for MCP servers: where it is registered, status, its tools with descriptions and the tokens the tool list costs. View mode for plugins: the skills, agents and MCP servers the plugin adds.
- The harness standard card on the repo page says in plain words what the provider found, lists the findings to fix, to review and to note with links to the file and line, offers the fixes that apply, and shows the provider's standard document.

### Changed

- The MCP Servers sort picker is now View: and starts on source. On the MCP page, Source names the config file, claude.ai or the plugin, and Status is one word with the full text in its hover card.
- A skill row in the sidebar shows facts under its name (plugin, link, version, file count, copies) instead of its description.
- Hover cards in the sidebar stop at a quarter of the window height and fade out where the text is cut. Skill, agent and command cards leave out trigger phrases.
- Sidebar headers line up in columns: every count has the same width, with the buttons to its left.
- With unsaved edits, View mode shows them as a preview; Save and Revert stay available.

## [0.2.23] - 2026-10-21

### Added

- Billing picker on the session page's cost card: Max 5x, Max 20x, Team Premium or API billing. A plan shows the session as a share of its weekly limit, marked with a `*` because the limits are third-party estimates.
- Output style section on the session page: prompts, corrections, interrupts, reply lengths and how many replies used headings, tables or lists. Draft output style asks first, then lets your own Claude Code draft a style for the repo with the model you pick.
- Export a session transcript as JSONL, and import one into a repo so `claude --resume` finds it there.

### Changed

- Every hint in the main window shows as a hover card in the panel's style instead of the browser's tooltip.

## [0.2.13] - 2026-10-21

### Fixed

- The Delegation map fits a narrow panel. Its rows shrink to the panel width instead of showing a horizontal scrollbar that hid the messages column.

## [0.2.12] - 2026-10-21

### Added

- Delegation map has two modes above the diagram, Sum and Full timeline. Sum adds up the agents by type under whoever started them, and a click on a type drills down to its runs. Full timeline reads your prompts from top to bottom, with each delegation branching into the agents it started. Each mode button has a hover tip. See [Sessions](docs/sessions.md#delegation-views).
- Every row of the Delegation map shows the model, run time, tools and messages in the same columns. A type row shows its run count in the model column, with the summed run time, tools and messages of its runs.
- Repositories in the main window sidebar sort by last used, the default, or A-Z, with two buttons in the section header. Repos open in this window come first. See [Main window](docs/main-window.md#sidebar).
- Agents of enabled plugins appear in the global Agents list as read-only copies. See [Plugins](docs/plugins.md).

### Changed

- Lane colors on the session page: a type without its own color takes a palette hue that no named type uses, while one is left. Types that share a hue get a lighter and a deeper shade. See [Sessions](docs/sessions.md#delegation-views).
- The Fleet overview button in the activity bar uses the dashboard icon and sits before Open Claude. See [Fleet overview](docs/repos-overview.md).
- The Concurrency view draws one bar per agent run, in its agent type's color. See [Sessions](docs/sessions.md#delegation-views).
- The Scatter view sizes each dot by the agent's cost instead of its tool uses. The costliest agent is drawn first, so the smaller dots stay on top. See [Sessions](docs/sessions.md#delegation-views).

## [0.2.2] - 2026-10-20

### Added

- Decisions view on the session page has two modes, Sum and Full timeline, each with a hover tip. Sum lists your prompts summed up: what the main thread did, which agent or team it launched and how it ended. Full timeline lists every prompt in order, with the agent or team each one launched. See [Sessions](docs/sessions.md#decisions).
- Decisions nodes drill down. Click a node with children to open or fold it. Sum opens three levels by default, and Full timeline opens every level.

## [0.2.0] - 2026-10-20

### Added

- Align CLAUDE.md, for a harness standard provider that declares an align prompt. It runs the bulk-edit guard for the repo, then opens a terminal in the repo that runs the prompt.
- Sessions under each repo in the activity bar: every Claude Code session that ran in the repo, newest first, with its first prompt, date, duration, agent count and whether it is running now. Headless `claude -p` runs started from a session's scratchpad folder appear under that session.
- Sessions section on each repo page: the 10 newest sessions, with Show all.
- Session page with a delegation timeline. The main thread lane marks your prompts and when results came back. Each subagent is a bar from start to end, coloured by agent type, with a line from the thread that launched it. Agents launched together are marked ×N. Messages, stops and failures show on the bar. Headless runs are dashed bars. Long idle stretches are shortened to a shaded band. Clicking a lane shows the agent's brief, report, tools, turns and tokens.
- Session page tiles count prompts, agents, peak parallel agents, main-thread tool calls and output tokens.
- Session page findings list failed launches, agents that never reported back, general-purpose agents, messages sent after an agent reported, repeated launches and the main thread's own file edits.
- Open Session command, used by the session rows in the tree.
- Sessions page with one search box. Suggestions show on focus and narrow as you type: Running now, Started today, With agents, With headless runs, Agent: type, Branch: name, and matching sessions. A chosen filter becomes a chip. Backspace on an empty box removes the last chip, and Esc clears the text and all chips. Matches are highlighted in the results. See [Sessions](docs/sessions.md#sessions-page).
- Sessions node in the main window sidebar, above Memory, with its count for an open repo. The chevron expands the 10 newest sessions, with Show all.
- Cost row on the session page, estimated at Anthropic API list prices, with bars for who spent it and what it was spent on. Four KPIs: Agents, Peak parallel, Delegated and Cache hits. See [Sessions](docs/sessions.md#session-page).
- Six delegation views on the session page behind one toggle bar: Timeline, Delegation map, Decisions, Concurrency, Token flow and Scatter. Each toggle has a short hover, and each view has a legend. See [Sessions](docs/sessions.md#delegation-views).
- Hover cards for agent lanes and the main thread lane on the session page, with the agent's type, status, run time, tokens, prompt and report.
- Hover card on a repo row in the main window sidebar, with its path, check status, harness counts, session and agent totals, and the first prompt of its latest session. See [Sessions](docs/sessions.md#hover-cards).

### Changed

- Provider features appear only when a harness standard provider plugin is installed. Without one, the harness standard check, its badges, the restated-rule and boilerplate lenses, the Layout, Standard, Em dashes and Review columns, Fix Settings and Hooks, Scaffold Repo Harness and the owner agent check stay hidden.
- Init Product Repo is renamed Scaffold Repo Harness. Check Harness Standard is renamed Check Harness.
- The Fleet overview's Restated column is now Review, and it comes from the provider.
- Retire is offered in every repo, with its backup and confirmation. A harness standard provider can mark repos that keep their copies.
- Repo rows in the activity bar expand to list their sessions.
- Marketplace health shows the marketplace's source type (GitHub, git, directory, file, URL) as an icon next to Source.
- Lane colors on the session page come from the agent definition's own color field, or from the color a teammate was given. Other agents use a palette.
- Repo rows in the activity bar keep their badges and counts in one column.

### Fixed

- A directory marketplace source of a provider is preferred over an older installed copy.

## [0.1.30] - 2026-10-20

### Added

- Harness standard check for each repo, when a harness standard provider is installed. FAIL and REVIEW lines show in the Problems panel on the file and line they concern.
- Repositories node in the activity bar, with a check badge for each repo when a provider is installed. See [Repositories](docs/repositories.md#activity-bar-node).
- CodeLens and quick fixes on `CLAUDE.md` and `.claude/rules/*.md` for dead pointers. With a provider, they also cover restated house rules and boilerplate headings. See [CLAUDE.md lenses](docs/claude-md-lenses.md).
- Effective harness section on each repo page, listing the memory, rules, plugins and hooks that a session loads. See [Effective harness](docs/effective-harness.md).
- Duplicate finder covers hook scripts and copies inside plugins, and marks a copy as nearly identical when only whitespace or version lines differ. See [Duplicates](docs/duplicates.md).
- Retire Copy and Retire Clean Copies back up a repo copy that matches a global or plugin copy, then delete it. See [Duplicates](docs/duplicates.md#retire-a-copy).
- Fleet overview: one table of every repo. See [Fleet overview](docs/repos-overview.md).
- Fix Settings and Hooks previews the settings and hook fixes of a repo, shows diffs, and applies after a confirmation, when a provider is installed.
- Init Product Repo form with a preview, when a provider is installed. It creates only missing files.
- Rules editor shows the files each rule path matches, and checks the owner agent on disk when a provider is installed. See [Rules editor](docs/rules-editor.md).
- Marketplace health page, and Rename Marketplace for directory marketplaces. See [Marketplace health](docs/marketplace-health.md).
- Bulk-edit guard: a pick list before a bulk change, such as Retire Clean Copies and Rename Marketplace. It unticks repos with uncommitted harness files, a busy Claude session or stale worktree copies. See [Bulk-edit guard](docs/bulk-edits.md).
- Hook Scripts kind, for the files in the `hooks` folder. There are now twelve kinds. See [Harness kinds](docs/harness-kinds.md).
- Commands: Fleet Overview, Marketplace Health, Retire Clean Copies, Rename Marketplace, Retire Copy, Open Repo, Remove Line and Repoint, and, with a provider, the harness standard check, fixing settings and hooks, scaffolding a repo and opening the harness standard. See [Commands](docs/commands.md).

### Changed

- The main window sidebar header has two new buttons: Fleet overview and Marketplace health. See [Main window](docs/main-window.md#sidebar).
- Repo pages show the Effective harness section. With a provider, they also show the Harness standard section and buttons to check, fix settings and scaffold a repo.
- Copy labels read identical, nearly identical or differs.

## [0.1.29] - 2026-10-13

### Added

- Compare with Copy command opens the diff editor for an item and its copy in another scope.
- The frontmatter version shows next to the name.

### Changed

- Same-name assets across scopes are marked identical or differs. The check uses SHA-256 and ignores line ending differences.

## [0.1.28] - 2026-10-13

### Added

- Search box on the overview page.
- Animated demo of the main window in the README.

### Changed

- The README shows the demo in place of the footer logo.

## [0.1.26] - 2026-10-12

### Changed

- Version bump. The commit has no other change.

## [0.1.25] - 2026-10-12

### Changed

- Documentation for MCP servers and plugins is updated.

## [0.1.19] - 2026-10-12

### Changed

- The repo adopts conventional commit messages. The commit has no change to the extension.

## [0.1.4] - 2026-10-12

### Changed

- The Claude orange mark shows on the panel tab, the sidebar head and the overview header.
- The status bar entry reads Claude Harness.
- The `.time` ledger is left out of the package.

## [0.1.2] - 2026-10-12

### Fixed

- Workspace folders are listed even when they live under the temp folder.
- The editor header title stays on one line.

## [0.1.1] - 2026-10-12

### Added

- Repo harnesses in the main window, below the global harness.
- Create, rename, duplicate and plugin toggle work per scope.

### Changed

- Sections are collapsed by default.

## [0.1.0] - 2026-10-12

### Added

- First release: a VS Code extension to visualize and edit the global Claude Code harness and the repo harnesses below it. It has an activity bar tree and an editor panel.
