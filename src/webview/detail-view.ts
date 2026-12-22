// View mode of the detail page: one harness element as a small dashboard in the session page's card language.
// A summary card (what it is, where it comes from, what it says, its frontmatter as chips) and KPI tiles on what it
// costs in context sit on top; below them one view at a time behind tabs: the document, references, files, connections, tools.
import type { Asset, ScopeView } from '../harness';
import type { Detail } from '../shared/messages';
import { isReference } from '../shared/slim';
import type { SlimReport } from '../shared/slim';
import type { McpInfo, McpPrompt } from '../probe';
import { agentColorClass, app, command, editable, kindLabel, labelOf, mcpFailed, metaOf, openAt, persist, pluginOf, skillPluginOf, sourceName, state, std, tidyError, viewOf, vscode } from './core';
import { linkBtn, mcpConfigActions, renderRuleInfo } from './detail';
import { distNotice, updateBanner } from './dist';
import { askDrawing, drawingFigure } from './drawing';
import { aiGroup, cmd, cmdBox, el, fmtAgo, icon, plural, stateTag } from './dom';
import { hideHover, placeCard } from './hover';
import { mcpStatusWord } from './kind-page';
import { renderMain } from './main';
import { eventsCard } from './map';
import { modActivityOf } from './trace';
import { renderMarkdown } from './markdown';
import { settingsFormBody } from './settings-form';
import type { MdHeading } from './markdown';
import { fmtTokens, mentionedBy, mentionsOf, originText, refChip, resolve, resolveSpan, splitDescription, tokens } from './refs';
import type { Entry } from './refs';
import { tabBar } from './repo-page';
import type { Draft } from './state';
import { askSlim, flagWords, issueCount, pathText, repairGroup, slimCard, slimOf, spreadBody, tileFlags } from './slim';
import { assetTable, barTable, gridTable, groupHead } from './tables';
import { KIND_FACTS } from './kind-page';
import { askTotals } from './usage-more';
import { askMore, moreOf } from './usage-more';
import { askFired, askUsage, firedTab, hasFiredTab, hasUsageTab, pluginUsageTab, usageTab } from './usage-tab';
import { weekAgentChip } from './week-tile';

type Child = Node | string | null | undefined | false | Child[];

export interface Tab {
  id: string;
  label: string;
  glyph: string;
  about: string;
  count?: number | string;
  body: () => Child;
  /** Runs when the reader picks the tab. */
  onOpen?: () => void;
  /** Its count and body change when data arrives later; see refreshUsage. */
  live?: boolean;
}

// The tab bar and panel of the page on screen when one of its tabs is live.
let redrawLive: (() => void) | undefined;

/** Where the element was used arrived: the Used in badge, and the list when that tab is open, update in place. */
export const refreshUsage = () => redrawLive?.();

// The views under the top info, one at a time behind a tab bar, the way the session page groups its delegation
// views. The tab is remembered per kind; switching swaps the panel in place so the page keeps its scroll.
function tabbed(a: Asset, tabs: (Tab | null)[]): HTMLElement {
  const phrases = pendingPhrases && pendingPhrases.id === a.id ? pendingPhrases.groups : [];
  pendingPhrases = undefined;
  // The last tab: every trigger phrase and example task of the description, as quoted chips.
  const triggers: Tab | null = phrases.length
    ? {
        id: 'triggers',
        label: 'Triggers & Tasks',
        glyph: 'list-unordered',
        about: 'The phrases that start it and the example tasks it is meant for, as its description names them.',
        count: (phrases.find(g => g[0] === 'Triggers') || phrases[0])[1].length,
        body: () => card(null, null, phrases.map(([label, list]) => phraseGroup(label, list, Infinity))),
      }
    : null;
  // An agent's tabs read System prompt, Tools, Triggers & Tasks, Used in, Connections; a tab that is empty is left out and the rest keep this order.
  const AGENT_ORDER = ['doc', 'tools', 'triggers', 'usage', 'skills', 'connections'];
  const rank = (t: Tab) => (AGENT_ORDER.includes(t.id) ? AGENT_ORDER.indexOf(t.id) : AGENT_ORDER.length);
  const joined = [...tabs, triggers].filter((t): t is Tab => !!t);
  const list = a.kind === 'agent' ? joined.map((t, i) => ({ t, i })).sort((x, y) => rank(x.t) - rank(y.t) || x.i - y.i).map(x => x.t) : joined;
  const current = () => list.find(t => t.id === state.detailTabs[a.kind]) || list[0];
  const panelOf = () => el('div', { className: 'dv-panel', role: 'tabpanel' }, ([current().body()] as unknown[]).flat(Infinity));
  const barOf = () => tabBar(list.map(t => [t.id, t.label, t.glyph, t.about, t.count]), current().id, pick, `${kindLabel(a.kind)} views`);
  let bar = list.length > 1 ? barOf() : null;
  let panel = panelOf();
  if (list.some(t => t.live))
    redrawLive = () => {
      if (!panel.isConnected) return;
      const focused = !!bar && bar.contains(document.activeElement);
      const nextBar = barOf();
      bar?.replaceWith(nextBar);
      bar = nextBar;
      if (current().live) {
        const nextPanel = panelOf();
        panel.replaceWith(nextPanel);
        panel = nextPanel;
      }
      if (focused) (bar.querySelector('.view-tab.active') as HTMLElement | null)?.focus();
    };
  function pick(id: string, focus?: boolean) {
    list.find(t => t.id === id)?.onOpen?.();
    state.detailTabs[a.kind] = id;
    persist();
    hideHover();
    const nextBar = barOf();
    const nextPanel = panelOf();
    bar?.replaceWith(nextBar);
    panel.replaceWith(nextPanel);
    bar = nextBar;
    panel = nextPanel;
    if (focus) (bar.querySelector('.view-tab.active') as HTMLElement | null)?.focus();
  }
  return el('div', { className: 'recent dv-tabs' }, el('div', { className: 'group-label' }, 'Contents'), bar, panel);
}

// `el` flattens one level only; a card body nests groups of rows, so it is flattened fully first.
// The head of every card: a title (text, or a node of chips) and whatever stands at its end. No card head carries a count badge, on any page
// (the owner removed them one by one); a node (an AI group, a row of actions) stands at the end. One head for the card, the document card and the code card.
export const cardHead = (title: string | Node, ...tail: Child[]) => el('div', { className: 'dv-card-head' }, typeof title === 'string' ? el('span', { className: 'dv-card-title' }, title) : title, tail);

export const card = (title: string | Node | null, count: number | string | Node | null, ...body: Child[]) =>
  el('section', { className: 'dv-card' }, title === null ? null : cardHead(title, count instanceof Node ? count : null), (body as unknown[]).flat(Infinity));

// A labelled fact: the label in a fixed column, its value beside it. The info card is made of these, grouped by what they describe.
// With a `note` the value is a figure (a string) and the note beside it is muted and cut to the row's width; the hover card then
// carries the label, the whole note and the tip.
const UNKNOWN = new Set(['Unknown', '...', '-']);
const fact = (label: string, value: Child, glyph?: string | null, tip?: string, cls = '', note?: string, tone?: string) =>
  el(
    'div',
    { className: `dv-fact${cls ? ` ${cls}` : ''}`, title: note === undefined ? tip : [label, note, tip].filter(Boolean).join('\n') },
    el('span', { className: 'k' }, glyph ? icon(glyph) : null, label),
    el('span', { className: 'v' }, note === undefined ? value : [el('span', { className: `n${UNKNOWN.has(String(value)) ? ' unk' : ''}` }, value), el('span', { className: `kpi-note${tone ? ` ${tone}` : ''}` }, note)])
  );

const group = (caption: string, rows: (HTMLElement | null)[], tail?: HTMLElement | null) => {
  const live = rows.filter((r): r is HTMLElement => !!r);
  return live.length ? el('div', { className: 'dv-group' }, el('div', { className: 'dv-group-cap' }, caption, tail ? el('span', { className: 'dv-group-tail' }, tail) : null), live) : null;
};

const stats = (caption: string, cells: (HTMLElement | null)[]) => group(caption, cells);

const fieldOf = (draft: Draft, key: string) => draft.fields.find(f => f.key === key)?.value;
const listField = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[,\n]/) : []).map(s => s.trim()).filter(Boolean);
const lines = (text: string) => (text ? text.split('\n').length : 0);
const words = (text: string) => (text.match(/\S+/g) || []).length;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// A description in paragraphs of a few sentences each, for reading at full width: a paragraph closes once it reaches
// PARA_CHARS, a short rest joins the paragraph before it, and a blank line in the text starts a new one.
const PARA_CHARS = 180;
function paragraphs(text: string): string[] {
  const out: string[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const sentences = block.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=["“(]?[A-Z0-9])/).filter(Boolean);
    const paras: string[] = [];
    let cur = '';
    for (const s of sentences) {
      cur = cur ? `${cur} ${s}` : s;
      if (cur.length >= PARA_CHARS) {
        paras.push(cur);
        cur = '';
      }
    }
    if (cur && paras.length && cur.length < 60) paras[paras.length - 1] += ` ${cur}`;
    else if (cur) paras.push(cur);
    out.push(...paras);
  }
  return out;
}

// The description, clamped when long, with a toggle that keeps the layout from jumping.
function descBlock(text: string): HTMLElement {
  const box = el('div', { className: 'dv-desc' }, paragraphs(text).map(t => el('p', {}, t)));
  if (text.length < 360) return box;
  box.classList.add('clamped');
  const toggle = el('button', { type: 'button', className: 'link dv-more', 'aria-expanded': 'false' }, 'Show more');
  toggle.addEventListener('click', () => {
    const open = box.classList.toggle('clamped') === false;
    toggle.textContent = open ? 'Show less' : 'Show more';
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  // At full width a long description can fit inside the clamp: the toggle shows only while the clamp cuts something.
  new ResizeObserver(() => {
    if (box.classList.contains('clamped')) toggle.hidden = box.scrollHeight <= box.clientHeight + 1;
  }).observe(box);
  return el('div', {}, box, toggle);
}

// The trigger phrases and example tasks the info card read out of the description, for the Triggers & Tasks tab of the same page.
let pendingPhrases: { id: string; groups: [string, string[]][] } | undefined;

// Trigger phrases and example tasks as chips; past `shown`, a "+N more" chip opens the rest.
function phraseGroup(label: string, phrases: string[], shown = 12): HTMLElement {
  const chips = phrases.map((t, i) => el('span', { className: `dv-phrase${i >= shown ? ' extra' : ''}` }, t));
  const box = el('div', { className: 'dv-phrases collapsed' }, el('span', { className: 'dv-phrases-label' }, label), chips);
  if (phrases.length > shown) {
    const more = el('button', { type: 'button', className: 'dv-phrase more', 'aria-expanded': 'false' }, `+${phrases.length - shown} more`);
    more.addEventListener('click', () => {
      box.classList.remove('collapsed');
      more.remove();
    });
    box.append(more);
  }
  return box;
}

const DONE_KEYS = new Set(['name', 'description', 'tools', 'allowed-tools', 'disallowedTools', 'skills', 'version', 'metadata']);

// Frontmatter as labelled facts, each in words a reader understands at a glance.
function factRows(a: Asset, draft: Draft): HTMLElement[] {
  const rows: HTMLElement[] = [];
  // How to run it: a command, or a skill the slash menu lists, is typed as /<name> in the Claude prompt.
  const hidden = draft.fields.some(f => f.key === 'user-invocable' && f.value === false);
  if ((a.kind === 'command' || a.kind === 'skill') && !hidden) {
    const slash = `/${a.name}`;
    const plugin = skillPluginOf(a);
    const copy = el(
      'button',
      {
        type: 'button',
        className: 'icon-btn',
        'aria-label': `Copy ${slash}`,
        title: `Copy\nPuts ${slash} on the clipboard.`,
        onclick: (e: Event) => {
          e.stopPropagation();
          void navigator.clipboard?.writeText(slash);
        },
      },
      icon('copy')
    );
    rows.push(
      fact(
        'Run with',
        [el('code', { className: 'dv-slash' }, slash), copy],
        'terminal',
        `Run with\nType ${slash} in the Claude prompt.${plugin ? ` If another plugin has a command with the same name, use /${plugin}:${a.name}.` : ''}`
      )
    );
  }
  for (const f of draft.fields) {
    if (DONE_KEYS.has(f.key)) continue;
    const v = f.value;
    const text = String(v);
    if (f.key === 'model') rows.push(fact('Model', text, 'chip'));
    else if (f.key === 'color') rows.push(fact('Color', [el('span', { className: `swatch dv-dot ${agentColorClass(text)}` }), text]));
    else if (f.key === 'disable-model-invocation') rows.push(fact('Invocation', v === true ? 'Manual only' : 'Model can invoke', v === true ? 'lock' : 'unlock', v === true ? 'Invocation\nClaude never starts it on its own; only you can, by name.' : undefined));
    else if (f.key === 'user-invocable') rows.push(fact('Slash menu', v === false ? 'Hidden' : 'Listed', v === false ? 'eye-closed' : 'eye'));
    else if (f.key === 'keep-coding-instructions') rows.push(fact('Coding instructions', v === true ? 'Kept' : 'Replaced', 'code'));
    else if (f.key === 'agent') {
      const e = resolve(text, a);
      rows.push(fact('Runs in', e ? refChip(e) : text, 'hubot'));
    } else if (f.key === 'paths') {
      if (a.kind !== 'rule') rows.push(fact('Paths', String(listField(v).length || 1), 'filter', `Paths\n${listField(v).join('\n')}`));
    } else if (f.key === 'argument-hint') rows.push(fact('Arguments', text, 'symbol-parameter'));
    else if (f.key === 'license') rows.push(fact('License', text, 'law'));
    else rows.push(fact(f.key, el('span', { className: 'ell' }, text), null, text.length > 40 ? `${f.key}\n${text}` : undefined));
  }
  const version = fieldOf(draft, 'version');
  if (version) rows.unshift(fact('Version', String(version), 'tag'));
  return rows;
}

// `rows` are the facts of the element, `measures` its group of figures; the notices (`extra`) sit between the description and the groups.
function hero(a: Asset, v: ScopeView | undefined, draft: Draft | undefined, description: string, extra: Child[] = [], rows: HTMLElement[] = [], measures: HTMLElement | null = null): HTMLElement | null {
  const { text, groups } = splitDescription(description);
  const missing = !text && ['skill', 'agent', 'command'].includes(a.kind);
  // Where it lives is the header's badge; what the badge cannot say (a plugin, a source, a version, linked repos) is the Origin fact.
  // A synced Cowork plugin names its version and owner in its own rows, so the origin would only repeat the version.
  const rest = a.scope === 'cowork' && a.kind === 'plugin' ? '' : originText(a, v).split(' · ').slice(1).join(' · ');
  const details = group('Details', [rest ? fact('Origin', rest, 'source-control') : null, ...(draft ? factRows(a, draft) : []), ...rows]);
  // Memory and rules say when they load in their Loads and Always loaded rows, and the other kinds have no description to miss.
  const noDesc = !['skill', 'agent', 'command', 'outputStyle'].includes(a.kind);
  const body = [text ? descBlock(text) : noDesc ? null : el('p', { className: `dv-desc muted${missing ? ' warn' : ''}` }, missing ? 'No description, so Claude cannot tell when to use it.' : 'No description.'), extra];
  pendingPhrases = { id: a.id, groups };
  const cols = details || measures ? el('div', { className: 'dv-cols' }, details, measures) : null;
  if (!cols && !body.flat(Infinity).some(Boolean)) return null;
  return el('section', { className: 'dv-hero' }, (body as unknown[]).flat(Infinity), cols);
}

// A reference list: rows that hover-preview and open the element.
const refList = (entries: Entry[], empty: string) =>
  entries.length ? assetTable(entries, new Set(entries.map(e => e.a.kind)).size > 1 ? [['Type', 96, (a: Asset) => kindLabel(a.kind)]] : [], '', 'Items', entries.some(e => e.v.id !== entries[0].v.id), true) : el('div', { className: 'dv-empty' }, empty);

// A permission rule like `Bash(git:*)` reads as the tool and, muted, what it is limited to.
const toolChip = (t: string) => {
  const m = /^([^(]+)\((.*)\)$/.exec(t);
  return el('span', { className: 'dv-tool' }, m ? [m[1], el('span', { className: 'dv-tool-arg' }, m[2])] : t);
};

// Tools grouped the way a reader thinks of them: Claude's own tools, then each MCP server's.
function toolGroups(tools: string[]): HTMLElement[] {
  const groups = new Map<string, string[]>();
  for (const t of tools) {
    const m = /^mcp__(.+?)__(.+)$/.exec(t);
    const key = m ? m[1] : '';
    groups.set(key, [...(groups.get(key) || []), m ? m[2] : t]);
  }
  const mcpServer = (key: string) =>
    state.views
      .flatMap(view => (view.categories.find(c => c.kind === 'mcp')?.items || []).map(x => ({ a: x, v: view })))
      .find(e => labelOf(e.a).replace(/[^A-Za-z0-9_-]/g, '_') === key || e.a.name.replace(/[^A-Za-z0-9_-]/g, '_') === key);
  const section = (key: string, names: string[]) => {
    const server = key ? mcpServer(key) : undefined;
    return el(
      'div',
      { className: 'dv-tools' },
      el(
        'div',
        { className: 'dv-tools-head' },
        icon(key ? 'server' : 'tools'),
        server ? refChip(server, key) : el('span', {}, key || 'Claude Code'),
        el('span', { className: 'dv-count' }, String(names.length))
      ),
      el('div', { className: 'dv-tool-chips' }, names.map(toolChip))
    );
  };
  const order = [...groups.keys()].sort((x, y) => (x ? 1 : 0) - (y ? 1 : 0) || x.localeCompare(y));
  return order.map(k => section(k, groups.get(k) as string[]));
}

function toolsCard(a: Asset, tools: string[], blocked: string[]): HTMLElement {
  if (!tools.length && !blocked.length)
    return card('Tools', 'all', el('div', { className: 'dv-empty' }, `Inherits every tool of the session${a.kind === 'agent' ? ' that starts it' : ''}.`));
  return card(
    'Tools',
    tools.length,
    toolGroups(tools),
    blocked.length ? el('div', { className: 'dv-tools blocked' }, el('div', { className: 'dv-tools-head' }, icon('circle-slash'), el('span', {}, 'Blocked'), el('span', { className: 'dv-count' }, String(blocked.length))), el('div', { className: 'dv-tool-chips' }, blocked.map(n => el('span', { className: 'dv-tool' }, n)))) : null
  );
}

// Claude Code's own tools, counted when the text names one in a code span or as "the Read tool"; MCP tools by full name.
const BUILTIN_TOOLS = 'Agent|AskUserQuestion|Bash|CronCreate|Edit|EnterPlanMode|EnterWorktree|ExitPlanMode|Glob|Grep|LSP|Monitor|MultiEdit|NotebookEdit|PowerShell|Read|SendMessage|Skill|Task|TaskStop|TodoWrite|ToolSearch|WebFetch|WebSearch|Workflow|Write';
const NAMED_TOOL = new RegExp('`(' + BUILTIN_TOOLS + ')(?:\\([^`]*\\))?`|\\b(' + BUILTIN_TOOLS + ') tool\\b|\\b(mcp__[A-Za-z0-9_-]+?__[A-Za-z0-9_*-]+)', 'g');
const namedTools = (body: string) => [...new Set([...body.matchAll(NAMED_TOOL)].map(m => m[1] || m[2] || m[3]))];

// A skill's or command's allowed-tools only pre-approves: every other tool stays available under the permission
// settings. So the tab shows that list beside the tools the instructions name, and the agent's tools when it runs forked.
function allowedToolsCard(a: Asset, allowed: string[], named: string[], draft: Draft): HTMLElement {
  const skill = a.kind === 'skill';
  const fork = fieldOf(draft, 'context') === 'fork';
  const agentName = String(fieldOf(draft, 'agent') ?? 'general-purpose');
  const agent = resolve(agentName, a, 'agent');
  const agentTools = agent ? metaOf(agent.a).tools || [] : [];
  return el(
    'div',
    { className: 'dv-columns' },
    card(
      'Pre-approved',
      allowed.length,
      allowed.length
        ? [el('p', { className: 'dv-note' }, `Run without a permission prompt while the ${skill ? 'skill is active' : 'command runs'}. Every other tool stays available under your permission settings.`), toolGroups(allowed)]
        : el('div', { className: 'dv-empty' }, 'None. Claude asks before any tool your permission settings do not already allow.')
    ),
    card(skill ? 'Named in SKILL.md' : 'Named in the prompt', named.length, named.length ? toolGroups(named) : el('div', { className: 'dv-empty' }, `The ${skill ? 'instructions name' : 'prompt names'} no tool.`)),
    fork
      ? card(
          'Runs in',
          null,
          el('div', { className: 'dv-tools-head' }, icon('hubot'), agent ? refChip(agent) : el('span', {}, agentName)),
          el('p', { className: 'dv-note' }, !agent ? 'A forked subagent of this built-in type, with its own tool set.' : agentTools.length ? "A forked subagent, limited to this agent's tools:" : 'A forked subagent that inherits every tool of the session.'),
          agentTools.length ? toolGroups(agentTools) : null
        )
      : null
  );
}

const FILE_ICONS: [RegExp, string][] = [
  [/\.md$/i, 'markdown'],
  [/\.(py|js|mjs|cjs|ts|ps1|sh|cs)$/i, 'file-code'],
  [/\.(json|ya?ml|toml)$/i, 'json'],
  [/\.(png|jpe?g|webp|gif|svg)$/i, 'file-media'],
];

// A path in the document that is one of the skill's own files: opens it in the editor.
const fileChip = (a: Asset, rel: string) =>
  el('button', { type: 'button', className: 'ref ref-file', title: `Open ${rel}`, onclick: () => command('openFile', { id: a.id, rel }) }, icon((FILE_ICONS.find(([re]) => re.test(rel)) || [null, 'file'])[1] as string), el('span', {}, rel));

// A skill's files as flat rows in the page's one list layout: the relative path (the folder part shrinks first, the file name stays whole); a click opens the file.
const fileRows = (a: Asset, files: string[]) =>
  barTable(
    [...files]
      .sort((x, y) => (x.includes('/') ? 1 : 0) - (y.includes('/') ? 1 : 0) || x.localeCompare(y))
      .map(f => ({ path: true, glyph: (FILE_ICONS.find(([re]) => re.test(f)) || [null, 'file'])[1] as string, label: f, tone: '', title: `${f}\nOpens the file.`, open: () => command('openFile', { id: a.id, rel: f }) })),
    'Files'
  );

function filesCard(a: Asset, title: string, files: string[], counted = true): HTMLElement | null {
  if (!files.length) return null;
  return card(title, counted ? files.length : null, fileRows(a, files));
}

// The skill's Content tab: one card whose head holds two chip tabs, References and Files (a tab only when it has items), and, while
// References is shown and a flag exists, the Repair group at the head's right end.
const contentSub = new Map<string, 'references' | 'files'>();
function contentCard(a: Asset, slim: SlimReport | undefined, references: string[], plain: string[]): HTMLElement {
  const tabs = ([references.length ? 'references' : null, plain.length ? 'files' : null].filter(Boolean)) as ('references' | 'files')[];
  const asked = contentSub.get(a.id);
  const cur = asked && tabs.includes(asked) ? asked : tabs[0];
  const chips = tabBar(
    tabs.map(t => [t, t === 'references' ? 'References' : 'Files', t === 'references' ? 'references' : 'files', t === 'references' ? 'The files SKILL.md links to, with what each costs.' : "The skill's other files."]),
    cur,
    (t: 'references' | 'files') => (contentSub.set(a.id, t), renderMain()),
    'Content',
    { host: app, cls: 'dv-card-tabs' }
  );
  const open = (rel: string) => command('openFile', { id: a.id, rel });
  const list = cur === 'references' ? (slim && slim.refs.length ? spreadBody(slim, open) : [fileRows(a, references)]) : [fileRows(a, plain)];
  return card(chips, cur === 'references' && slim ? repairGroup(a, slim) : null, list);
}

// A synced Cowork plugin as a read-only page in the grammar of the other detail pages: the info card (description, then the
// Details grid of icon, label and value from its meta files), then its files under one fold per top folder.
export function coworkPluginView(a: Asset): Child[] {
  const rows = [
    a.version ? fact('Version', a.version, 'tag') : null,
    a.owner ? fact('Owner', a.owner, 'organization', 'Owner\nThe marketplace the plugin comes from.') : null,
    a.about ? fact('Marketplace kind', a.about, 'library') : null,
    a.status ? fact('Installation', a.status, 'cloud-download') : null,
  ].filter((r): r is HTMLElement => !!r);
  askDrawing(a);
  return [drawingFigure(a), hero(a, undefined, undefined, a.description, [], rows), filesCard(a, 'Files', a.files || [])];
}

function outlineCard(headings: MdHeading[]): HTMLElement | null {
  const list = headings.filter(h => h.level <= 3);
  if (list.length < 3) return null;
  const top = Math.min(...list.map(h => h.level));
  return card(
    'Outline',
    null,
    el(
      'nav',
      { className: 'dv-outline', 'aria-label': 'Outline' },
      list.map(h =>
        el(
          'button',
          {
            type: 'button',
            className: `dv-outline-item depth-${h.level - top}`,
            onclick: () => document.getElementById(h.id)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }),
          },
          h.text
        )
      )
    )
  );
}

// Relative links open the file they point at, beside the element's own file.
function linkHook(a: Asset) {
  return (href: string, ev: MouseEvent): boolean => {
    if (/^https?:/i.test(href)) return false;
    ev.preventDefault();
    if (href.startsWith('#')) {
      document.getElementById(`md-${href.slice(1)}`)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
      return true;
    }
    const rel = href.split('#')[0];
    if (a.dir && !/^[\\/]|^[a-z]:/i.test(rel)) command('openFile', { id: a.id, rel: normalize(rel) });
    else {
      const abs = normalize(/^[\\/]|^[a-z]:/i.test(rel) ? rel : `${a.file.replace(/[\\/][^\\/]*$/, '')}/${rel}`);
      openAt(/^[a-z]:/i.test(abs) ? abs : `/${abs}`, undefined);
    }
    return true;
  };
}

const normalize = (rel: string) => {
  const out: string[] = [];
  for (const part of rel.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
};

const DOC_TITLE: Record<string, string> = { skill: 'Instructions', agent: 'System prompt', command: 'Prompt', rule: 'Rule', memory: 'Memory', outputStyle: 'Style' };
const DOC_ABOUT: Record<string, string> = {
  skill: 'SKILL.md as Claude reads it when the skill runs.',
  agent: 'The system prompt the agent starts with.',
  command: 'The prompt the command sends.',
  rule: 'The rule as Claude reads it.',
  memory: 'The file as every session here reads it.',
  outputStyle: 'The style that replaces the default one.',
};

function docCard(a: Asset, body: string, doc: HTMLElement): HTMLElement {
  const edit = el('button', { type: 'button', className: 'link', onclick: () => setMode('edit') }, icon('edit'), 'Edit');
  const open = el('button', { type: 'button', className: 'link', title: 'Open in editor\nThe file in a VS Code editor tab.', onclick: () => command('openFile', { id: a.id }) }, icon('go-to-file'), 'Open in editor');
  return el(
    'section',
    { className: 'dv-card dv-doc' },
    cardHead(
      DOC_TITLE[a.kind] || 'Content',
      el('span', { className: 'dv-count' }, `${plural(lines(body), 'line')} · ${plural(words(body), 'word')} · ${fmtTokens(tokens(body))} tokens`),
      el('span', { className: 'dv-spacer' }),
      a.remote ? null : open,
      editable() ? edit : null
    ),
    body.trim() ? doc : el('div', { className: 'dv-empty' }, 'Empty.')
  );
}

export function setMode(mode: 'view' | 'edit') {
  state.detailMode = mode;
  persist();
  renderMain();
}

// The Files tile counts every file; its sub-line names the parts the References and Files tabs list: SKILL.md, the references, the scripts and the rest.
function fileParts(files: string[]): string {
  const refs = files.filter(isReference).length;
  const plain = files.filter(f => f !== 'SKILL.md' && !isReference(f));
  const scripts = plain.filter(f => /^scripts\//.test(f)).length;
  const other = plain.length - scripts;
  return ['SKILL.md', `${plural(refs, 'reference')}`, `${plural(scripts, 'script')}`, other ? `${other} other` : ''].filter(Boolean).join(' · ');
}

// What it costs in context: the description sits in every session's list; the body loads when it is used.
function kpisFor(a: Asset, draft: Draft, description: string, mentions: Entry[], mentioned: Entry[], tools: string[]): HTMLElement | null {
  const body = draft.body;
  const desc = `${fmtTokens(tokens(description))} tokens`;
  const connections = fact('Connections', String(mentions.length + mentioned.length), 'references', undefined, '', `refers to ${mentions.length} · referred to by ${mentioned.length}`);
  const toolTile = fact('Tools', tools.length ? String(tools.length) : 'All', 'tools', undefined, '', tools.length ? `${tools.filter(t => t.startsWith('mcp__')).length} from MCP servers` : 'no tools list: inherits all');
  const always = metaOf(a).paths ? false : true;
  const flags = tileFlags(a, a.kind === 'skill' ? slimOf(a.id) : undefined);
  const set: Record<string, HTMLElement[]> = {
    skill: [
      fact('Always loaded', desc.replace(' tokens', ''), 'layers', flags.desc?.tip, '', flags.desc?.note ?? 'tokens: the description, in every session', flags.desc?.tone),
      fact('On use', fmtTokens(tokens(body)), 'play', flags.body?.tip, '', flags.body?.note ?? 'tokens: SKILL.md when the skill runs', flags.body?.tone),
      fact('Files', String(Math.max(1, (a.files || []).length)), 'files', undefined, '', fileParts(a.files || [])),
      connections,
    ],
    agent: [fact('Always loaded', desc.replace(' tokens', ''), 'layers', undefined, '', 'tokens: the description, in the agent list'), fact('System prompt', fmtTokens(tokens(body)), 'hubot', undefined, '', 'tokens, when the agent starts'), toolTile, connections],
    command: [fact('Always loaded', desc.replace(' tokens', ''), 'layers', undefined, '', 'tokens: the description'), fact('On use', fmtTokens(tokens(body)), 'play', undefined, '', `tokens, when you run /${a.name}`), fact('Pre-approved', String(tools.length), 'tools', undefined, '', 'tools that run without asking'), connections],
    rule: [
      fact('Loads', always ? 'Always' : 'On match', 'law', undefined, '', always ? 'in every session' : 'when Claude reads a matching file'),
      fact('Size', fmtTokens(tokens(body)), 'symbol-ruler', undefined, '', 'tokens'),
      fact('Paths', String((metaOf(a).paths || []).length), 'filter', (metaOf(a).paths || []).join('\n'), '', 'globs in the frontmatter'),
      connections,
    ],
    memory: [
      a.load
        ? fact('Claude Code', a.load.state === 'loaded' ? 'Loaded' : a.load.state === 'on read' ? 'On read' : 'Not loaded', 'layers', a.load.why, '', a.load.state === 'on read' ? 'when Claude reads a file in this folder' : a.load.state === 'loaded' ? 'at the start of every session here' : 'Claude Code does not read this file', a.load.state === 'not loaded' ? 'warn' : undefined)
        : fact('Always loaded', fmtTokens(tokens(body)), 'layers', undefined, '', 'tokens, in every session here'),
      fact('Lines', String(lines(body)), 'list-flat', undefined, '', plural(words(body), 'word')),
      fact('Imports', String((body.match(/^@\S+/gm) || []).length), 'references', undefined, '', '@-lines that pull in more files'),
      connections,
    ],
    outputStyle: [
      fact('Settings', a.active ? stateTag('Active', 'ok', 'Active') : 'Not active', 'paintcan', undefined, '', state.styleNote === a.id ? 'applies from the next session' : a.active ? 'outputStyle names this style' : 'outputStyle names another style or none'),
      fact('Size', fmtTokens(tokens(body)), 'symbol-ruler', undefined, '', 'tokens, replacing the default style'),
      fact('Coding instructions', fieldOf(draft, 'keep-coding-instructions') === true ? 'Kept' : 'Replaced', 'code', undefined, '', 'of the default system prompt'),
      connections,
    ],
  };
  return stats('Context cost', set[a.kind] || [connections]);
}

function markdownView(d: Detail, draft: Draft): Child[] {
  const a = d.asset;
  const v = viewOf(a.scope) || state.views[0];
  const description = String(fieldOf(draft, 'description') ?? a.description ?? '');
  const tools = listField(fieldOf(draft, 'tools') ?? fieldOf(draft, 'allowed-tools'));
  const blocked = listField(fieldOf(draft, 'disallowedTools'));
  const mentions = mentionsOf(a);
  const mentioned = mentionedBy(a);
  const files = new Set(a.files || []);
  const { node: doc, headings } = renderMarkdown(draft.body, {
    code: text => {
      const e = resolveSpan(text, a);
      if (e) return refChip(e, text);
      const rel = text.replace(/^\.\//, '');
      return files.has(rel) ? fileChip(a, rel) : undefined;
    },
    link: linkHook(a),
  });
  const skills = listField(fieldOf(draft, 'skills'));
  const outline = a.kind === 'skill' ? null : outlineCard(headings);
  const references = (a.files || []).filter(isReference);
  const plain = (a.files || []).filter(f => f !== 'SKILL.md' && !isReference(f));
  const paths = metaOf(a).paths || [];
  const toolsTab = { id: 'tools', label: 'Tools', glyph: 'tools', about: 'The tools it may use: Claude Code\'s own, then each MCP server\'s.', count: tools.length || 'all', body: () => toolsCard(a, tools, blocked) };
  const named = namedTools(draft.body);
  const allowedCount = new Set([...tools.map(t => t.replace(/\(.*$/, '')), ...named]).size;
  const allowedToolsTab = { id: 'tools', label: 'Tools', glyph: 'tools', about: 'The tools it runs without asking, and the ones its instructions name.', count: allowedCount || undefined, body: () => allowedToolsCard(a, tools, named, draft) };
  // Every render asks where it was used, so the badge fills in from an existing index; open on the tab, it builds one.
  const usedIn = hasUsageTab(a) && !a.remote ? usageTab(a) : null;
  if (usedIn) askUsage(a, state.detailTabs[a.kind] === 'usage');
  // A skill's size and spread: asked once per loaded page, and the page repaints when the answer differs.
  askSlim(a);
  const slim = a.kind === 'skill' ? slimOf(a.id) : undefined;
  const slimNote = slimCard(a, slim);
  // The entries of allowed-tools as written: a list, or a string split on commas and spaces outside parentheses.
  const writtenTools = (v: unknown): string[] => {
    if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
    const out: string[] = [];
    let cur = '';
    let depth = 0;
    for (const ch of String(v ?? '')) {
      if (ch === '(') depth++;
      if (ch === ')') depth = Math.max(0, depth - 1);
      if (!depth && /[\s,]/.test(ch)) {
        if (cur) out.push(cur);
        cur = '';
      } else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  };
  const allowedEntries = a.kind === 'skill' ? writtenTools(fieldOf(draft, 'allowed-tools')) : [];
  // Its own card, only when the field has an entry: the entries as written.
  const allowedRow = allowedEntries.length ? card('Allowed tools', null, el('div', { className: 'dv-tool-chips' }, allowedEntries.map(t => el('span', { className: 'dv-tool' }, t)))) : null;
  const flags = slim ? flagWords(slim) : [];
  askDrawing(a);
  return [
    drawingFigure(a),
    // A skill's page has no info card: the drawing says what it does; only the sync notices that card carried stay.
    a.kind === 'skill' ? distNotice(a) : hero(a, v, draft, description, [], a.kind === 'agent' ? [weekAgentChip(a)] : [], kpisFor(a, draft, description, mentions, mentioned, tools)),
    a.kind === 'skill' ? updateBanner(a) : null,
    tabbed(a, [
      {
        id: 'doc',
        label: a.kind === 'skill' ? 'Overview' : DOC_TITLE[a.kind] || 'Content',
        glyph: 'book',
        about: DOC_ABOUT[a.kind] || 'The file as Claude reads it.',
        body: () => (outline ? el('div', { className: 'dv-grid' }, el('div', { className: 'dv-main' }, allowedRow, docCard(a, draft.body, doc)), el('aside', { className: 'dv-side' }, outline)) : [allowedRow, docCard(a, draft.body, doc)]),
      },
      a.kind === 'skill' && (references.length || plain.length)
        ? {
            id: 'references',
            label: 'Content',
            glyph: 'library',
            about: 'The markdown pages Claude opens when SKILL.md sends it there, with their tokens and what is wrong with their place in the skill, and the scripts, templates and other files beside SKILL.md.',
            count: flags.length ? flags.join(' · ') : references.length + plain.length,
            body: () => contentCard(a, slim, references, plain),
          }
        : null,
      // What the measuring flagged on the description and SKILL.md: a tab only while there is an issue.
      slimNote ? { id: 'issues', label: 'Issues', glyph: 'warning', about: 'What is wrong with the description and SKILL.md: too long, or more than an index entry.', count: issueCount(slim), body: () => slimNote } : null,
      usedIn,
      a.kind === 'skill' && a.codex
        ? { id: 'codex', label: 'Codex', glyph: 'file-code', about: 'agents/openai.yaml: the file the Codex app reads for this skill.', body: () => card('agents/openai.yaml', null, el('pre', { className: 'md-pre dv-code', tabindex: '0' }, el('code', {}, a.codex!.text))) }
        : null,
      a.kind === 'agent' ? toolsTab : a.kind === 'command' ? allowedToolsTab : null,
      skills.length
        ? {
            id: 'skills',
            label: 'Preloaded skills',
            glyph: 'mortar-board',
            about: 'Skills loaded into the agent when it starts.',
            count: skills.length,
            body: () =>
              card(
                'Preloaded skills',
                skills.length,
                [
                  refList(skills.map(s => resolve(s, a)).filter((e): e is Entry => !!e), 'No preloaded skill resolves.'),
                  skills.filter(s => !resolve(s, a)).map(s => el('div', { className: 'dv-empty warn' }, `${s}: no skill with this name`)),
                ]
              ),
          }
        : null,
      a.kind === 'rule' ? { id: 'paths', label: 'Paths', glyph: 'filter', about: 'The globs that load the rule, and the files each one matches.', count: paths.length, body: () => card('Paths', null, renderRuleInfo(a, false)) } : null,
      a.remote ? null : {
        id: 'connections',
        label: 'Connections',
        glyph: 'references',
        about: 'The skills, agents and commands it names, and the ones that name it.',
        count: mentions.length + mentioned.length,
        body: () =>
          el(
            'div',
            { className: 'dv-columns' },
            card('Refers to', mentions.length, refList(mentions, 'Names no other skill, agent or command.')),
            card('Referred to by', mentioned.length, refList(mentioned, 'Nothing in the harness names it.'))
          ),
      },
    ]),
  ];
}

const ELICITATION_NOTE = 'MCP has no server-side declaration of elicitation: the client declares it and the server sends elicitation/create during a call, so a listing cannot tell.';
const elicitationText = (info?: { elicitation?: { state: string } }) => ({ supported: 'Supported', unsupported: 'Not supported' } as Record<string, string>)[info?.elicitation?.state ?? ''] || 'Unknown';

// How a server signs in: one row per method that applies, each with its action inline. A key is a ${VAR} the config references and a Windows
// user variable holds; OAuth is the browser sign-in the server offers. A key's value and a token are never shown.
const authLink = (a: Asset, label: string, type: 'mcpUseKey' | 'mcpOAuth' | 'mcpSignOut', cls = '') =>
  el('button', { type: 'button', className: `link${cls ? ` ${cls}` : ''}`, onclick: () => vscode.postMessage({ type, id: a.id }) }, label);

function authGroup(a: Asset, info: McpInfo | undefined, managed: boolean): HTMLElement | null {
  if (managed) return group('Auth', [fact('Auth', [el('span', { className: 'ell' }, 'Managed by claude.ai'), linkBtn('link-external', 'Manage on claude.ai', `Manage on claude.ai
Managed by Claude.ai: change it on its settings page.`, () => command('openCowork', { target: 'connectors' }))], 'cloud')]);
  const auth = info?.auth;
  if (!info || !auth) return null;
  const rows: HTMLElement[] = [];
  const keyRow = () =>
    auth.keys.length &&
    rows.push(fact('Key', [el('span', { className: 'ell' }, auth.keys.map(k => `${k.name} ${k.set ? 'set' : 'not set'}`).join(', ')), auth.keys.some(k => !k.set) ? authLink(a, 'Use a key', 'mcpUseKey') : null], 'key'));
  const o = auth.oauth;
  // OAuth first, the key second, whenever both apply.
  if (o)
    rows.push(fact('OAuth', [el('span', { className: 'ell' }, `${o.host} · ${{ 'signed-in': 'signed in', expired: 'sign-in expired', 'signed-out': 'not signed in' }[o.state]}`), o.state === 'signed-in' ? authLink(a, 'Sign out', 'mcpSignOut') : authLink(a, 'Sign in', 'mcpOAuth', 'needs-sign-in')], 'account'));
  else if (info.signIn && !auth.keys.length) rows.push(fact('OAuth', [el('span', { className: 'ell' }, 'sign-in needed'), authLink(a, 'Sign in', 'mcpOAuth', 'needs-sign-in')], 'account'));
  keyRow();
  // Retry asks a server that did not answer again; it sits in the group's head.
  const busy = state.mcpBusy[a.id] === 'busy';
  const retry = info.error && a.enabled !== false ? linkBtn(busy ? 'loading' : 'refresh', busy ? 'Retrying...' : 'Retry', `Retry
Ask the server for its tools again.`, () => ((state.mcpBusy[a.id] = 'busy'), vscode.postMessage({ type: 'mcpRetry', id: a.id }), renderMain()), { disabled: busy }) : null;
  return group('Auth', rows.length ? rows : [fact('Auth', 'None', 'unlock')], retry);
}

function mcpView(d: Detail): Child[] {
  const a = d.asset;
  const v = viewOf(a.scope);
  const managed = a.source === 'claude.ai';
  const info = state.mcpInfo[a.id];
  const live = !!info && !info.error;
  // A server the panel cannot ask lists the tools a Claude Code session knew; a live answer always wins.
  const toolList = live ? info!.tools || [] : info?.sessionTools || [];
  // Calls per tool from the usage index, when one exists; tool names in transcripts have anything but letters, digits, _ and - replaced by _.
  askMore(a, false);
  const usage = moreOf(a.id)?.more;
  const calls = usage ? usage.total : undefined;
  const callsOf = (name: string) => (usage ? (usage.tools || []).find(x => x.name === name.replace(/[^A-Za-z0-9_-]/g, '_'))?.count ?? 0 : undefined);
  const enabled = el(
    'label',
    { className: 'dv-switch' },
    el('input', { type: 'checkbox', role: 'switch', checked: a.enabled !== false, onchange: () => command('toggleMcp', { id: a.id }) }),
    el('span', {}, v && v.id !== 'global' ? `In ${v.label}` : 'In every folder')
  );
  const off = a.enabled === false;
  const problem = info && info.error && !off;
  const needsSignIn = !managed && (!!(info && info.error && info.signIn) || /auth/i.test(a.status || ''));
  // The Scope tile said what the header's origin and the Source chip already say, so it is gone.
  const heroCard = hero(a, v, undefined, a.about || '', [], [
    fact('Source', sourceName(a), 'source-control'),
    a.target ? fact('Address', el('span', { className: 'ell' }, a.target), 'link', `Address
${a.target}`) : null,
    pluginOf(a) ? fact('Plugin', pluginOf(a), 'extensions') : null,
    fact('Elicitation', elicitationText(info), 'comment', `Elicitation
${(info && info.elicitation ? info.elicitation.source : ELICITATION_NOTE)}`),
    fact('Enabled', [enabled, !v && a.offIn ? el('span', { className: 'dv-note' }, `Off in ${a.offIn} of ${plural(a.folders, 'folder')}.`) : null], 'check'),
  ].filter((c): c is HTMLElement => !!c), authGroup(a, info, managed));
  const fromLine = !live && toolList.length && info?.sessionFrom ? el('div', { className: 'dv-note' }, `From ${info.sessionFrom}`) : null;
  // The tools, in the shared table: the name, the description cut to one line (all of it in the hover), and how often it was called.
  const callsText = (n: number | undefined) => (n === undefined ? '' : n ? plural(n, 'call') : 'no calls');
  const tools = () =>
    card(
      'Tools',
      null,
      toolList.length
        ? [
            fromLine,
            gridTable(
              [
                { head: 'Name', track: 'minmax(160px, 2fr)', cls: 'at-name', cell: (t: { name: string; description: string }) => [icon('tools'), el('span', { className: 'at-label' }, t.name)], title: (t: { name: string; description: string }) => t.name },
                { head: 'Description', track: 'minmax(100px, 4fr)', muted: true, wide: true, cell: (t: { name: string; description: string }) => t.description, title: (t: { name: string; description: string }) => t.description },
                { head: 'Calls', track: '84px', num: true, cell: (t: { name: string; description: string }) => callsText(callsOf(t.name)) },
              ],
              toolList,
              'Tools'
            ),
          ]
        : managed && !info
          ? el('div', { className: 'dv-empty' }, 'Looking for a session that loaded its tools...')
          : !info
            ? el('div', { className: 'dv-empty' }, 'Asking the server for its tools...')
            : el('div', { className: 'dv-empty' }, off ? 'No tool list while the server is switched off.' : 'No Claude Code session has loaded the tools of this server yet.')
    );
  const instructions = info && info.instructions ? info.instructions : '';
  // Prompts (prompts/list) and skills (the MCP Skills extension's skills/list): tabs only when the server declared them and listed some.
  const promptList = info && !info.error ? info.prompts || [] : [];
  const skillList = info && !info.error ? info.skills || [] : [];
  const prompts = () =>
    card(
      'Prompts',
      null,
      gridTable(
        [
          { head: 'Name', track: 'minmax(160px, 2fr)', cls: 'at-name', cell: (p: McpPrompt) => [icon('comment-discussion'), el('span', { className: 'at-label' }, p.name)], title: (p: McpPrompt) => p.name },
          { head: 'Description', track: 'minmax(100px, 4fr)', muted: true, wide: true, cell: (p: McpPrompt) => p.description, title: (p: McpPrompt) => p.description },
          { head: 'Arguments', track: 'minmax(120px, 2fr)', muted: true, cell: (p: McpPrompt) => p.arguments.map(x => (x.required ? `${x.name} (required)` : x.name)).join(', '), title: (p: McpPrompt) => p.arguments.map(x => (x.required ? `${x.name} (required)` : x.name)).join('\n') },
        ],
        promptList.map(p => Object.assign({ context: { 'data-prompt': p.name } }, p)),
        'Prompts'
      )
    );
  // The server's skills in the Skills page's own table: a row opens the shared skill page, read-only.
  const skills = () =>
    card(
      'Skills',
      null,
      assetTable(
        skillList.map(sk => ({ a: { id: sk.id, scope: a.scope, kind: 'skill', name: sk.name, description: sk.description, file: sk.uri, files: sk.resources ?? [], mtime: 0, remote: { server: a.id, serverName: labelOf(a), uri: sk.uri } }, v: v || state.views[0] })),
        [],
        '',
        'Skills',
        false,
        true
      )
    );
  askDrawing(a);
  return [
    drawingFigure(a),
    heroCard,
    tabbed(a, [
      { id: 'tools', label: 'Tools', glyph: 'tools', about: 'Every tool the server offers, with the description Claude reads.', count: toolList.length || undefined, body: tools },
      promptList.length ? { id: 'prompts', label: 'Prompts', glyph: 'comment-discussion', about: 'The prompts the server offers (prompts/list): each with its description and arguments.', count: promptList.length, body: prompts } : null,
      skillList.length ? { id: 'skills', label: 'Skills', glyph: 'mortar-board', about: 'The skills the server serves over MCP (the Skills extension, skills/list): name and description of each.', count: skillList.length, body: skills } : null,
      instructions ? { id: 'instructions', label: 'Server instructions', glyph: 'book', about: 'What the server tells Claude about using its tools.', body: () => card('Server instructions', null, renderMarkdown(instructions).node) } : null,
      d.body ? { id: 'config', label: 'Config', glyph: 'json', about: 'The entry that registers the server.', body: () => card('Config', el('span', { className: 'dv-card-acts' }, mcpConfigActions(a)), el('pre', { className: 'md-pre', tabindex: '0' }, el('code', {}, d.body))) } : null,
    ]),
  ];
}

// The events a plugin with an events manifest produced across the newest sessions, one row per event label. The tab is
// named for the class of plugin, never for a plugin's own layer name, and exists only once the host reports a manifest.
function modActivityTab(a: Asset): Tab | null {
  if (!std(undefined)) return null;
  const data = modActivityOf(a.id);
  if (!data?.label) return null;
  const TONE_ICON = { act: 'plug', warn: 'warning', quiet: 'circle-outline' };
  const rows = data.groups.map(g => {
    const row = el(
      'div',
      { className: 'row', tabindex: '0' },
      icon(TONE_ICON[g.tone]),
      el('span', { className: 'name' }, g.label),
      el('span', { className: 'desc' }, `${plural(g.count, 'event')} · ${plural(g.sessions, 'session')} · last ${fmtAgo(Date.parse(g.last))}`)
    );
    const open = () => {
      const r = row.getBoundingClientRect();
      placeCard(`activity:${a.id}:${g.label}`, () => eventsCard(g.label, [{ label: data.label as string, events: g.events }]), { x: r.left + 24, y: r.bottom - 4 });
    };
    row.addEventListener('mouseenter', open);
    row.addEventListener('focus', open);
    row.addEventListener('mouseleave', hideHover);
    row.addEventListener('blur', hideHover);
    return row;
  });
  const total = data.groups.reduce((n, g) => n + g.count, 0);
  return {
    id: 'activity',
    label: 'Mod activity',
    glyph: 'plug',
    about: 'What the plugin did across your newest sessions, grouped by what it did.',
    count: total,
    body: () => card('Mod activity', total, rows.length ? rows : el('div', { className: 'dv-empty' }, `No event in the newest ${plural(data.sessions, 'session')}.`)),
  };
}

function pluginView(d: Detail): Child[] {
  const a = d.asset;
  const [short, market] = a.name.split('@');
  const global = state.views[0];
  const items = (kind: string) => (global?.categories.find(c => c.kind === kind)?.items || []).filter(x => x.source === 'plugin' && skillPluginOf(x) === short).map(x => ({ a: x, v: global }));
  const skills = items('skill');
  const agents = items('agent');
  const commands = items('command');
  const hooks = items('hook');
  // Parts the panel has no list for: shown only when the plugin has them.
  const lsp: string[] = a.pluginExtras?.lsp || [];
  const styles: string[] = a.pluginExtras?.outputStyles || [];
  const nameList = (title: string, names: string[]) => card(title, null, el('ul', { className: 'dv-namelist' }, names.map(n => el('li', {}, el('code', {}, n)))));
  const servers = (global?.categories.find(c => c.kind === 'mcp')?.items || []).filter(x => pluginOf(x) === short).map(x => ({ a: x, v: global }));
  const version = a.description.split(' · ')[1] || '';
  // Every render asks how often its elements were used, so the counts fill in from an existing index; open on the tab, it builds one.
  askMore(a, state.detailTabs[a.kind] === 'usage');
  // The tables' Used column reads the same usage index as the type pages.
  askTotals('skill');
  askTotals('agent');
  const toggle = el(
    'label',
    { className: 'dv-switch' },
    el('input', { type: 'checkbox', role: 'switch', checked: !!a.enabled, onchange: () => command('togglePlugin', { id: a.id }) }),
    el('span', {}, 'For your user')
  );
  // The counts are the Contains rows; the sentence they once repeated stays only for a disabled plugin, where it says why they are empty.
  const heroCard = hero(
    a,
    state.views[0],
    undefined,
    '',
    [a.enabled ? null : el('p', { className: 'dv-desc' }, 'Disabled: none of its skills, agents or servers load. Enable it to see them here.')],
    [market ? fact('Marketplace', market, 'extensions') : null, version ? fact('Version', `v${version}`, 'tag') : null, fact('Enabled', toggle, 'check')].filter((c): c is HTMLElement => !!c),
    stats('Contains', [fact('Skills', String(skills.length), 'mortar-board', undefined, '', 'in every session'), fact('Agents', String(agents.length), 'hubot', undefined, '', 'Claude can delegate to'), fact('Commands', String(commands.length), 'terminal', undefined, '', 'run with /'), fact('MCP servers', String(servers.length), 'server', undefined, '', 'started with Claude Code'), fact('Hooks', String(hooks.length), 'zap', undefined, '', 'run on Claude Code events'), lsp.length ? fact('LSP servers', String(lsp.length), 'symbol-class', undefined, '', 'code intelligence') : null, styles.length ? fact('Output styles', String(styles.length), 'paintcan', undefined, '', 'pick with /output-style') : null].filter((c): c is HTMLElement => !!c))
  );
  askDrawing(a);
  return [
    drawingFigure(a),
    heroCard,
    tabbed(a, [
      { id: 'skills', label: 'Skills', glyph: 'mortar-board', about: 'The skills the plugin adds to every session, with how often each was used.', count: skills.length, live: true, body: () => card('Skills', null, skills.length ? assetTable(skills, KIND_FACTS.skill, '', 'Skills', false, true) : el('div', { className: 'dv-empty' }, a.enabled ? 'No skills.' : 'Enable the plugin to list them.')) },
      { id: 'agents', label: 'Agents', glyph: 'hubot', about: 'The agents the plugin adds, which Claude can delegate to, with how often each was launched.', count: agents.length, live: true, body: () => card('Agents', null, agents.length ? assetTable(agents, KIND_FACTS.agent, '', 'Agents', false, true) : el('div', { className: 'dv-empty' }, a.enabled ? 'No agents.' : 'Enable the plugin to list them.')) },
      { id: 'commands', label: 'Commands', glyph: 'terminal', about: 'The slash commands the plugin adds.', count: commands.length, live: true, body: () => card('Commands', null, commands.length ? assetTable(commands, KIND_FACTS.command, '', 'Commands', false, true) : el('div', { className: 'dv-empty' }, a.enabled ? 'No commands.' : 'Enable the plugin to list them.')) },
      { id: 'hooks', label: 'Hooks', glyph: 'zap', about: 'The hooks the plugin runs on Claude Code events, with the commands each one starts.', count: hooks.length, live: true, body: () => card('Hooks', null, hooks.length ? assetTable(hooks, KIND_FACTS.hook, '', 'Hooks', false, true) : el('div', { className: 'dv-empty' }, a.enabled ? 'No hooks.' : 'Enable the plugin to list them.')) },
      ...(lsp.length ? [{ id: 'lsp', label: 'LSP servers', glyph: 'symbol-class', about: 'The language servers the plugin gives Claude for code intelligence.', count: lsp.length, body: () => nameList('LSP servers', lsp) }] : []),
      ...(styles.length ? [{ id: 'styles', label: 'Output styles', glyph: 'paintcan', about: 'The output styles the plugin adds.', count: styles.length, body: () => nameList('Output styles', styles) }] : []),
      pluginUsageTab(a, skills, agents),
      { id: 'servers', label: 'MCP servers', glyph: 'server', about: 'The MCP servers the plugin starts with Claude Code.', count: servers.length, body: () => card('MCP servers', null, servers.length ? assetTable(servers, KIND_FACTS.mcp, '', 'MCP servers', false, true) : el('div', { className: 'dv-empty' }, 'No MCP servers.')) },
      modActivityTab(a),
    ]),
  ];
}

function codeView(d: Detail, body: string): Child[] {
  const a = d.asset;
  // Every render asks where the hook ran, so the badge fills in from an existing index; open on the tab, it builds one.
  const fired = hasFiredTab(a) ? firedTab(a) : null;
  if (fired) askFired(a, state.detailTabs[a.kind] === 'fired');
  const label = d.mode === 'settings' ? 'JSON' : d.mode === 'json' ? 'Config' : 'Script';
  askDrawing(a);
  return [
    drawingFigure(a),
    // The header badges already name the kind and the scope; the card appears when there is a description or an origin to add.
    hero(a, viewOf(a.scope) || undefined, undefined, a.description || ''),
    tabbed(a, [
      // settings form: the global settings.json opens on its form; the tab picked last is remembered like any other.
      d.form
        ? {
            id: 'form',
            label: 'Form',
            glyph: 'list-selection',
            about: 'Every property Claude Code accepts in this file, set or not, with its description.',
            body: ((form: NonNullable<Detail['form']>) => () => settingsFormBody({ ...d, form }))(d.form),
          }
        : null,
      {
        id: 'doc',
        label,
        glyph: 'json',
        about: '',
        body: () =>
          el(
            'section',
            { className: 'dv-card dv-doc' },
            cardHead(
              label,
              el('span', { className: 'dv-count' }, plural(lines(body), 'line')),
              el('span', { className: 'dv-spacer' }),
              d.mode === 'json' || !editable() ? null : el('button', { type: 'button', className: 'link', onclick: () => setMode('edit') }, icon('edit'), 'Edit')
            ),
            el('pre', { className: 'md-pre dv-code', tabindex: '0' }, el('code', {}, body))
          ),
      },
      fired,
    ]),
  ];
}

/** The body of the detail page in view mode; a dirty draft renders here as its preview. */
export function renderView(d: Detail, draft: Draft | undefined): Child[] {
  if (d.mode === 'markdown') return markdownView(d, draft || { fields: d.fields, body: d.body });
  if (d.mode === 'mcp') return mcpView(d);
  if (d.mode === 'plugin') return pluginView(d);
  return codeView(d, draft ? draft.body : d.body);
}
