// @ts-nocheck
// Type pages: every element of one kind, with search, presets and facets.
import { LIST_VIEWS, SOURCES, marketClass, marketClassOf, rootSkills, app, categoryOf, command, persist, vscode, mcpFailed, tidyError, groupItems, labelOf, linkName, metaOf, pluginLabel, pluginOf, select, showMarket, showRepo, singular, skillPluginOf, sourceName, state, twinText, twinsOf, viewOf } from './core';
import { countHead, el, highlight, icon, iconBtn, plural, tag } from './dom';
import { hideHover } from './hover';
import { distButtons, distNotice, hasUpdate, isTracked, originText, originTip, sourceTone, syncText, syncTip } from './dist';
import { huntButton } from './hunt';
import { openSyncTools } from './sync-tools';
import { render } from './main';
import { tabBar } from './repo-page';
import { assetTable, descOf, glyphOf, groupHead, pluginSwitch } from './tables';
import { marketIcon, sourceLine, sourceTip } from './pages';
import { fmtTokens } from './refs';
import { askIssues, byDescriptionCost, costText, costTip, descTokens, hasHeavyDescription, hasLongDescription, issuesOf } from './slim';
import { askTotals, countTone, isNeverUsed, isStale, totalsKnown, usedText, usedTip } from './usage-more';

export const COPYABLE_KINDS = ['rule', 'agent', 'skill', 'command', 'outputStyle', 'workflow', 'hook'];

export const RESTRICTED = ['restricted', 'Restricted tools', a => !!metaOf(a).tools];

// The kinds with a Used column, and its two presets. Both stay empty (and so hidden) until the usage index has been read.
export const USED_KINDS = ['agent', 'skill', 'command'];
const USED_PRESETS = [
  ['unused', 'Never used', isNeverUsed],
  ['stale', 'Not used in 30 days', isStale],
];

export const KIND_PRESETS = {
  agent: [RESTRICTED, ['alltools', 'All tools', a => !metaOf(a).tools], ['plugin', 'From plugins', a => a.source === 'plugin'], ...USED_PRESETS],
  skill: [
    RESTRICTED,
    ['manual', 'Manual only', a => !!metaOf(a).manual],
    ['files', 'With extra files', a => (a.files || []).length > 1],
    ['plugin', 'From plugins', a => a.source === 'plugin'],
    ['linked', 'Linked', a => !!a.link],
    ['update', 'Update available', hasUpdate],
    ...USED_PRESETS,
    ['longdesc', 'Long description', hasLongDescription],
    ['heavydesc', 'More than an index entry', hasHeavyDescription],
    ['ranked', 'Ranked by description cost', a => descTokens(a) > 0],
  ],
  command: [RESTRICTED, ['manual', 'Manual only', a => !!metaOf(a).manual], ...USED_PRESETS],
  rule: [
    ['always', 'Always loaded', a => !metaOf(a).paths],
    ['scoped', 'Path-scoped', a => !!metaOf(a).paths],
  ],
  mcp: [
    ['connected', 'Connected', a => a.enabled !== false && /^connected/i.test(a.status || '')],
    ['auth', 'Needs sign-in', a => a.enabled !== false && /auth/i.test(a.status || '') && !/fail/i.test(a.status || '')],
    ['failed', 'Failed', a => a.enabled !== false && /fail/i.test(a.status || '')],
    ['off', 'Switched off', a => a.enabled === false || !!a.offIn],
    ['twins', 'Duplicates', a => twinsOf(a).length > 0],
  ],
  plugin: [
    ['on', 'Enabled', a => !!a.enabled],
    ['disabled', 'Disabled', a => !a.enabled],
  ],
};

// The Skills page filters by source alone: the Origin tokens as chips, no presets and no facet groups.
export const SOURCE_ONLY_KINDS = ['skill', 'agent', 'command', 'mcp', 'rule', 'plugin', 'mod'];
// The Rules page shows no source chips at all (owner, 2026-12-01).
export const NO_CHIP_KINDS = ['rule'];
// Memory and Settings pages carry no "Changed this week" preset (owner, 2026-12-01).
export const NO_WEEK_KINDS = ['memory', 'settings'];
// The token a kind's source column shows: Origin for most, the MCP Source for servers.
// A plugin or mod comes from a marketplace: the Marketplace column's name.
export const sourceTokenOf = kind => (kind === 'mcp' ? a => mcpSourceCell(a) : kind === 'plugin' || kind === 'mod' ? a => marketClassOf(a.name.includes('@') ? a.name.split('@').pop() : '') || '' : originText);
export const ORIGIN_FACET = 'origin';
export const ORIGIN_ORDER = ['global', 'repo', 'linked', 'marketplace', 'commercial', 'plugin', 'internet', 'claude.ai'];

export const presetsFor = kind =>
  SOURCE_ONLY_KINDS.includes(kind)
    ? []
    : [
        ...(KIND_PRESETS[kind] || []),
        ...(NO_WEEK_KINDS.includes(kind) ? [] : [['week', 'Changed this week', a => Date.now() - (a.mtime || 0) < 7 * 864e5]]),
        ...(COPYABLE_KINDS.includes(kind) ? [['copies', 'Has copies', a => (a.copies || []).length > 0]] : []),
      ];

export const pluginNameOf = a =>
  a.kind === 'mcp' ? pluginOf(a) : a.source === 'plugin' && String(a.scope).startsWith('plugin:') ? a.scope.slice('plugin:'.length).split('@')[0] : '';

// What a plugin enables is its own scope: Scope: Global lists what lives in Global and never the plugins' items.
export const PLUGIN_SCOPE = 'plugin';
export const scopeOf = e => (e.a.source === 'plugin' ? PLUGIN_SCOPE : e.v.id);

// The Skills page lists the routers: a subskill (`<parent>-<topic>`) opens from its parent's links.
export const kindEntries = (kind, everySkill = false) => state.views.flatMap(v => (everySkill ? x => x : rootSkills)((v.categories.find(c => c.kind === kind) || { items: [] }).items).map(a => ({ a, v })));

// The text search matches the name alone.
export const entryText = e => String(labelOf(e.a) || '').toLowerCase();

// [key, label, glyph, values of an entry, display name of a value]. There is no Scope group (owner, 2026-12-01).
export const FACET_GROUPS = [
  ['tool', 'Tool', 'tools', e => metaOf(e.a).tools || []],
  ['model', 'Model', 'chip', e => [metaOf(e.a).model].filter(Boolean)],
  ['color', 'Color', 'symbol-color', e => [metaOf(e.a).color].filter(Boolean)],
  ['path', 'Path', 'filter', e => metaOf(e.a).paths || []],
  ['source', 'Source', 'plug', e => (e.a.kind === 'mcp' && e.a.source ? [e.a.source] : []), v => (SOURCES[v] ? SOURCES[v].label : v)],
  ['plugin', 'Plugin', 'extensions', e => [pluginNameOf(e.a)].filter(Boolean)],
  ['market', 'Marketplace', 'package', e => (e.a.kind === 'plugin' && e.a.name.includes('@') ? [e.a.name.split('@').pop()] : [])],
  ['event', 'Event', 'zap', e => (e.a.kind === 'hook' ? [e.a.name.split(' · ')[0]] : [])],
];

export const groupOf = key => FACET_GROUPS.find(g => g[0] === key);

export const valueName = (g, v) => (g[4] ? g[4](v) : v);

export const facetTestOf = (kind, f) => {
  if (f.kind === ORIGIN_FACET) return e => sourceTokenOf(kind)(e.a) === f.value;
  if (f.kind === 'preset') {
    const p = presetsFor(kind).find(x => x[0] === f.value);
    return e => !p || p[2](e.a);
  }
  const g = groupOf(f.kind);
  return e => !g || g[3](e).includes(f.value);
};

// Facets of one group widen the list (Tool: Bash or Tool: Read), facets of different groups and presets narrow it.
export const filterEntries = (kind, list, q, facets) => {
  const groups = new Map();
  for (const f of facets) {
    const key = f.kind === 'preset' ? `preset:${f.value}` : f.kind;
    groups.set(key, [...(groups.get(key) || []), facetTestOf(kind, f)]);
  }
  const tests = [...groups.values()];
  return list.filter(e => tests.every(any => any.some(t => t(e))) && (!q || entryText(e).includes(q)));
};

export const groupsIn = (list, kind) => (SOURCE_ONLY_KINDS.includes(kind) ? [] : FACET_GROUPS.filter(g => list.some(e => g[3](e).length)));

// The Origin tokens present in a list, in the column's vocabulary, with how many entries carry each.
export const originCounts = (list, kind) => {
  const token = sourceTokenOf(kind);
  const counts = new Map();
  for (const e of list) counts.set(token(e.a), (counts.get(token(e.a)) || 0) + 1);
  counts.delete('');
  const rank = t => (ORIGIN_ORDER.includes(t) ? ORIGIN_ORDER.indexOf(t) : ORIGIN_ORDER.length);
  return [...counts.keys()].sort((a, b) => rank(a) - rank(b) || counts.get(b) - counts.get(a) || a.localeCompare(b)).map(value => ({ kind: ORIGIN_FACET, value, label: value, n: counts.get(value) }));
};

export const facetValues = (g, pool) => {
  const counts = new Map();
  for (const e of pool) for (const v of new Set(g[3](e))) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts]
    .map(([value, n]) => ({ kind: g[0], value, label: `${g[1]}: ${valueName(g, value)}`, n }))
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
};

// "tool: ba" lists the Tool values that contain "ba" instead of searching the text.
export const groupQuery = (q, groups) => {
  const m = /^([a-z ]+):\s*(.*)$/.exec(q);
  const g = m && groups.find(x => x[1].toLowerCase() === m[1].trim());
  return g ? { g, rest: m[2].trim() } : undefined;
};

export function kindSuggestions(kind, entries, q, facets) {
  const has = f => facets.some(x => x.kind === f.kind && x.value === f.value);
  const groups = groupsIn(entries, kind);
  const pool = filterEntries(kind, entries, '', facets);
  if (SOURCE_ONLY_KINDS.includes(kind)) {
    const sources = NO_CHIP_KINDS.includes(kind) ? [] : originCounts(filterEntries(kind, entries, q, facets.filter(f => f.kind !== ORIGIN_FACET)), kind).filter(f => !has(f) && (!q || f.label.toLowerCase().includes(q)));
    if (!q) return sources;
    const found = pool
      .filter(e => labelOf(e.a).toLowerCase().includes(q))
      .slice(0, 5)
      .map(e => ({ kind: 'item', e, label: labelOf(e.a) }));
    return [...sources, ...found];
  }
  const gq = groupQuery(q, groups);
  if (gq) return facetValues(gq.g, pool).filter(f => !has(f) && String(valueName(gq.g, f.value)).toLowerCase().includes(gq.rest));
  // Preset counts follow the text search, like the chips under the search box.
  const counted = filterEntries(kind, entries, q, facets);
  const presets = presetsFor(kind)
    .map(([value, label, test]) => ({ kind: 'preset', value, label, n: counted.filter(e => test(e.a)).length }))
    .filter(f => f.n > 0 && !has(f) && (!q || f.label.toLowerCase().includes(q)));
  const openers = groups.map(g => ({ kind: 'group', g, label: `${g[1]}:`, n: facetValues(g, pool).length })).filter(f => f.n > 0 && (!q || f.g[1].toLowerCase().startsWith(q)));
  if (!q) return [...presets, ...openers];
  const values = groups.flatMap(g => facetValues(g, pool)).filter(f => !has(f) && f.label.toLowerCase().includes(q));
  const items = pool
    .filter(e => labelOf(e.a).toLowerCase().includes(q))
    .slice(0, 5)
    .map(e => ({ kind: 'item', e, label: labelOf(e.a) }));
  return [...openers, ...presets.slice(0, 3), ...values.slice(0, 6), ...items];
}

// Where one copy lives, in the names the page's group headings use; a plugin's item adds the plugin it ships in.
export const sourceOfEntry = (kind, e) => {
  const group = LIST_VIEWS[kind] ? (groupItems(kind, [e.a])[0] || [[]])[0][1] : '';
  return [group || (e.v && e.v.label) || '', pluginNameOf(e.a)].filter(Boolean).join(' · ');
};

// Two repos of one name (the same folder name under different parents) are told apart by the parent folder.
export const parentFolderOf = a => {
  const root = String(a.file || '').replace(/\\/g, '/').split('/.claude/')[0].split('/');
  return root.length > 2 ? root[root.length - 2] : '';
};

// The source chip of a suggestion row and of the Skills Source column: the normalized Origin token of the other kind pages
// (global, repo, marketplace, ...), never a repo, plugin or folder name; those are in the hover card.
export const originChip = (kind, e) => tag(originText(e.a), originTip(e.a));

export const toolsText = a => (metaOf(a).tools ? plural(metaOf(a).tools.length, 'tool') : 'all tools');
// The MCP Source cell is the same token vocabulary as every Origin; the config file or plugin is in the hover card.
export const mcpSourceCell = a => (a.source === 'plugin' ? marketClass(a) || 'plugin' : a.source === 'claude.ai' ? 'claude.ai' : a.source === 'project' || a.source === 'local' ? 'repo' : 'global');
export const mcpSourceTip = a => `Origin · ${mcpSourceCell(a)}\n${sourceName(a)}`;
// One word per status; the full text from `claude mcp list` is in the cell's hover card.
export const mcpStatusWord = a => {
  const s = a.status || '';
  if (a.enabled === false) return 'Off';
  if (/^connected/i.test(s)) return 'Connected';
  if (/fail/i.test(s)) return 'Failed';
  if (/auth/i.test(s)) return 'Sign-in';
  if (/not configured/i.test(s)) return 'Unconfigured';
  return s ? s.split(/\s/)[0] : '';
};

// Facts per kind as table columns: [header, width in px, value, optional hover text].
export const KIND_FACTS = {
  agent: [
    ['Model', 76, a => metaOf(a).model || 'inherit'],
    ['Tools', 80, toolsText],
    ['Origin', 92, originText, originTip],
    ['Used', 128, usedText, usedTip, countTone],
  ],
  skill: [
    ['Sync', 80, syncText, syncTip, sourceTone],
    ['Files', 40, a => String(Math.max(1, (a.files || []).length)), undefined, undefined, undefined, true],
    ['Origin', 92, originText, originTip, undefined, undefined, true],
    ['Desc', 44, a => fmtTokens(descTokens(a)), a => `Description\n${fmtTokens(descTokens(a))} tokens, in the skill list of every session.${hasLongDescription(a) ? ' Long: Anthropic asks for what the skill does and when to use it, in at most 1024 characters.' : ''}`, undefined, undefined, true],
    ['Cost', 60, costText, costTip, countTone],
    ['Used', [90, 112], usedText, usedTip, countTone],
  ],
  command: [
    ['Tools', 80, toolsText],
    ['Origin', 92, originText, originTip],
    ['Used', 128, usedText, usedTip, countTone],
  ],
  rule: [
    ['Origin', 92, originText, originTip],
    ['Loads', 170, a => (metaOf(a).paths ? metaOf(a).paths.join(', ') : 'always'), a => (metaOf(a).paths ? `Loads when Claude works on\n${metaOf(a).paths.join('\n')}` : 'Loads in every session')],
  ],
  mcp: [
    ['Source', 92, mcpSourceCell, mcpSourceTip],
    ['Status', 104, mcpStatusWord, a => (a.enabled === false ? 'Switched off' : tidyError(a.status)), a => (mcpFailed(a) ? 'bad' : '')],
  ],
  plugin: [
    ['Marketplace', 140, a => (a.name.includes('@') ? a.name.split('@').pop() : '')],
    ['Version', 84, a => a.description.split(' · ')[1] || ''],
    ['Enabled', 64, a => (a.enabled ? 'enabled' : 'disabled'), undefined, undefined, pluginSwitch],
  ],
  outputStyle: [['Active', 64, a => (a.active ? 'active' : ''), a => (a.active ? 'Active\nThe settings of this scope name this style as outputStyle. It applies from the next session.' : ''), undefined, undefined, true]],
  hook: [['Runs', 260, a => a.description, a => `Runs\n${a.description.split(' | ').join('\n')}`, undefined, undefined, true]],
  settings: [['Keys', 52, a => a.description.replace(/ keys$/, '')]],
};
KIND_FACTS.mod = KIND_FACTS.plugin;

// The Skills page is the name and what the skill holds (owner, 2026-12-18): its subskills (`<skill>-<topic>` of the same source, as
// `rootSkills` hides them), its scripts (`scripts/`), the rest of its files beside SKILL.md, and the issues its own page lists.
const isScript = f => /^scripts\//.test(f);
const scriptsOf = a => (a.files || []).filter(isScript);
const otherFilesOf = a => (a.files || []).filter(f => f !== 'SKILL.md' && !isScript(f));
const listTip = (head, names) => (names.length ? `${head}\n${names.slice(0, 12).join('\n')}${names.length > 12 ? `\n+${names.length - 12} more` : ''}` : '');

export const subskillsByParent = () => {
  const all = kindEntries('skill', true).map(e => e.a);
  const byScope = new Map();
  for (const a of all) byScope.set(a.scope, [...(byScope.get(a.scope) || []), a.name]);
  return a => (byScope.get(a.scope) || []).filter(n => n !== a.name && n.startsWith(`${a.name}-`));
};

// Issues is the count of what the skill's own page lists, blank until the host has measured; the words are in the hover card.
const issueCount = a => {
  const words = issuesOf(a.id);
  return words ? String(words.length) : '';
};

// The Source column is the same normalized chip as the dropdown's.
export const skillPageFacts = () => {
  const subs = subskillsByParent();
  const source = { head: 'Source', track: 'minmax(120px, 2fr)', muted: true, cell: e => originChip('skill', e) };
  return [
    source,
    ['Subskills', 84, a => String(subs(a).length), a => listTip('Subskills', subs(a))],
    ['Scripts', 72, a => String(scriptsOf(a).length), a => listTip('Scripts', scriptsOf(a))],
    ['Other', 64, a => String(otherFilesOf(a).length), a => listTip('Other files', otherFilesOf(a))],
    ['Issues', 64, issueCount, a => ((issuesOf(a.id) || []).length ? `Issues\n${issuesOf(a.id).join('\n')}` : '')],
  ];
};

// A type page opens listing every item of its kind; its header says how many live in the scope it was opened from.
export const showKindPage = (kind, scope) => {
  state.page = 'kind';
  state.repo = undefined;
  state.kindPage = { kind, origin: scope, query: '', facets: [], open: false, active: 0, focus: true };
  hideHover();
  if (state.detail) select(undefined);
  else render();
};

export function renderKindPage() {
  const p = state.kindPage;
  const cat = categoryOf(p.kind) || { kind: p.kind, label: p.kind, icon: 'file' };
  const origin = viewOf(p.origin);
  const lower = cat.label.toLowerCase();
  const facts = KIND_FACTS[p.kind] || [];
  // The Used column reads the usage index when there is one; this never builds it.
  if (USED_KINDS.includes(p.kind) && !p.counting) askTotals(p.kind);
  // The Skills page's Issues column: what each skill's own page lists, measured once per opened page.
  if (p.kind === 'skill') askIssues(p);
  let entries = kindEntries(p.kind);
  // The marketplace headings show where each one lives; the list is read once, as the nav does.
  if (state.markets === undefined) {
    state.markets = null;
    vscode.postMessage({ type: 'marketplaces' });
  }
  const results = el('div', { className: 'kind-results' });
  const filters = el('div', { className: 'filter-bar' });
  const suggest = el('div', { className: 'suggest', role: 'listbox', id: 'kind-suggest', hidden: true });
  const hintGroup = groupsIn(entries, p.kind)[0];
  const input = el('input', {
    type: 'search',
    id: 'kind-search',
    placeholder: `Search ${lower} by name${hintGroup ? `, or type ${hintGroup[1].toLowerCase()}: to filter` : ''}`,
    value: p.query,
    autocomplete: 'off',
    spellcheck: 'false',
    role: 'combobox',
    'aria-label': `Search ${lower}`,
    'aria-expanded': 'false',
    'aria-controls': 'kind-suggest',
    'aria-autocomplete': 'list',
  });
  let items = [];
  const q = () => p.query.trim().toLowerCase();
  const textQ = () => (groupQuery(q(), groupsIn(entries, p.kind)) ? '' : q());
  const same = (a, b) => a.kind === b.kind && a.value === b.value;
  const has = f => p.facets.some(x => same(x, f));
  const toggle = f => {
    p.facets = has(f) ? p.facets.filter(x => !same(x, f)) : [...p.facets, { kind: f.kind, value: f.value, label: f.label }];
    update();
  };
  const openGroup = g => {
    input.value = `${g[1].toLowerCase()}: `;
    p.query = input.value;
    p.open = true;
    p.active = 0;
    input.focus();
    update();
  };
  const isMarkets = p.kind === 'plugin';
  const orderMarkets = groups => {
    if (state.marketSort === 'za') groups.reverse();
    else if (state.marketSort === 'manual') {
      const rank = g => {
        const i = state.marketManual.indexOf(g[0][0]);
        return i < 0 ? Infinity : i;
      };
      groups.sort((x, y) => (rank(x) === rank(y) ? 0 : rank(x) - rank(y)));
    }
  };
  // A heading is dragged to a new place among the others; the drop keeps the order as the manual one.
  const dragMarket = (head, id, order) => {
    head.draggable = true;
    head.addEventListener('dragstart', e => {
      p.dragging = id;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
      }
      head.classList.add('dragging');
    });
    head.addEventListener('dragend', () => {
      p.dragging = undefined;
      app.querySelectorAll('.market-heading').forEach(n => n.classList.remove('dragging', 'drop-before', 'drop-after'));
    });
    const after = e => {
      const r = head.getBoundingClientRect();
      return e.clientY > r.top + r.height / 2;
    };
    head.addEventListener('dragover', e => {
      if (!p.dragging || p.dragging === id) return;
      e.preventDefault();
      head.classList.toggle('drop-after', after(e));
      head.classList.toggle('drop-before', !after(e));
    });
    head.addEventListener('dragleave', () => head.classList.remove('drop-before', 'drop-after'));
    head.addEventListener('drop', e => {
      if (!p.dragging || p.dragging === id) return;
      e.preventDefault();
      const rest = order.filter(x => x !== p.dragging);
      rest.splice(rest.indexOf(id) + (after(e) ? 1 : 0), 0, p.dragging);
      p.dragging = undefined;
      state.marketSort = 'manual';
      state.marketManual = rest;
      persist();
      update();
    });
  };
  const drawResults = () => {
    const hits = filterEntries(p.kind, entries, textQ(), p.facets);
    // A column that is blank in every row of this list is left out. The overview tables carry no Used column (owner, 2026-12-18).
    const shown = facts.filter(f => f[0] !== 'Used').filter(f => hits.some(e => String(f[2](e.a, e.v)) !== ''));
    const lean = p.kind === 'skill';
    const withDesc = !lean && hits.some(e => descOf(e.a));
    const cols = lean ? skillPageFacts() : p.kind === 'mcp' && hits.some(e => twinsOf(e.a).length) ? [...shown, ['Duplicate of', 92, a => twinsOf(a).map(mcpSourceCell).join(', '), a => `Duplicate of\n${twinText(a)}`]] : shown;
    // The ranking preset lists the dearest description first in one table, across the groups.
    const ranked = p.kind === 'skill' && has({ kind: 'preset', value: 'ranked' });
    if (ranked) hits.sort((x, y) => byDescriptionCost(x.a, y.a));
    // Grouped lists get one table per group, in the sidebar's order: by default where each item lives.
    const groups = LIST_VIEWS[p.kind] && !ranked ? groupItems(p.kind, hits, e => e.a) : [];
    // The marketplace sections are A to Z, Z to A, or in the order the owner dragged them to.
    if (isMarkets) orderMarkets(groups);
    const marketOfId = id => (state.markets || []).find(m => m.name === id);
    const scoped = new Set(hits.map(scopeOf)).size > 1;
    // On the Plugins and Mods pages a heading is a marketplace: its name opens the marketplace's page, whose Back returns here.
    const toMarket = id =>
      p.kind === 'plugin' || p.kind === 'mod'
        ? { title: `Open ${id}\nThe marketplace's page: its plugins and the drawing of what it offers.`, go: () => showMarket(id, { label: `Back to ${cat.label}`, go: () => ((state.page = 'kind'), (state.kindPage = p), hideHover(), render()) }) }
        : undefined;
    let seenRepo = false;
    let seenOther = false;
    const body =
      groups.length > 1
        ? groups.map(([[id, label, glyph], list]) => {
            const foldKey = `page|${p.kind}|${id}`;
            const folded = state.foldedGroups.has(foldKey);
            // Where the marketplace lives, as on Marketplace health: the kind of source and its name, the full source in the hover card.
            const m = isMarkets ? marketOfId(id) : undefined;
            const source = m ? el('span', { className: 'market-source', title: sourceTip(m) }, icon(marketIcon(m)), sourceLine(m)) : null;
            const head = groupHead(isMarkets ? 'origin-label market-heading' : 'origin-label', foldKey, folded, glyph, label, list.length, drawResults, toMarket(id), source);
            if (isMarkets) dragMarket(head, id, groups.map(g => g[0][0]));
            // A repo group is a scope of its own: the first one after a group that is not a repo starts below a rule.
            const isRepo = !!viewOf(id) && id !== 'global' && id !== 'cowork';
            const startsRepos = isRepo && !seenRepo && seenOther;
            if (isRepo) seenRepo = true;
            else seenOther = true;
            return el('div', { className: `origin-section${startsRepos ? ' repo-start' : ''}` }, head, folded ? null : assetTable(list, cols, textQ(), label, scoped, withDesc, lean));
          })
        : [assetTable(hits, cols, textQ(), cat.label, scoped, withDesc, lean)];
    results.replaceChildren(
      ...[
        el('div', { className: 'group-label' }, hits.length === entries.length ? `${entries.length} ${lower}` : `${hits.length} of ${entries.length} ${lower}`),
        hits.length ? body : el('div', { className: 'empty flush' }, entries.length ? 'Nothing matches. Press Esc to clear the search, then the filters.' : `No ${lower} yet.`),
      ].flat()
    );
  };
  const drawFilters = () => {
    const sourceOnly = SOURCE_ONLY_KINDS.includes(p.kind);
    // The Skills page: one chip per Origin token, several selected widen the list. The Rules page has none.
    const sources =
      sourceOnly && !NO_CHIP_KINDS.includes(p.kind)
        ? originCounts(entries, p.kind).map(({ value }) => {
            const f = { kind: ORIGIN_FACET, value, label: value };
            const on = has(f);
            const n = filterEntries(p.kind, entries, textQ(), p.facets.filter(x => x.kind !== ORIGIN_FACET)).filter(e => sourceTokenOf(p.kind)(e.a) === value).length;
            return el('button', { className: `preset source-chip${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', 'data-origin': value, onclick: () => toggle(f) }, el('span', {}, value), el('span', { className: 'preset-n' }, n));
          })
        : [];
    const chips = p.facets
      .filter(f => f.kind !== 'preset' && !(sourceOnly && f.kind === ORIGIN_FACET))
      .map(f =>
        el(
          'button',
          {
            className: 'chip',
            title: `Remove the filter ${f.label}`,
            onclick: () => {
              toggle(f);
              input.focus();
            },
          },
          icon((groupOf(f.kind) || [])[2] || 'filter'),
          el('span', {}, f.label),
          icon('close')
        )
      );
    const presets = presetsFor(p.kind).map(([value, label, test]) => {
      const f = { kind: 'preset', value, label };
      const on = has(f);
      const n = filterEntries(p.kind, entries, textQ(), p.facets.filter(x => !same(x, f))).filter(e => test(e.a)).length;
      return on || n
        ? el('button', { className: `preset${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => toggle(f) }, el('span', {}, label), el('span', { className: 'preset-n' }, n))
        : null;
    });
    const openers = groupsIn(entries, p.kind).map(g => el('button', { className: 'filter-add', 'aria-label': `Filter by ${g[1].toLowerCase()}`, onclick: () => openGroup(g) }, icon('add'), g[1]));
    // Two or more filters on at once (a preset beside another filter) say so, so a short list is not a surprise.
    const on = el('span', { className: 'filter-on', title: `${p.facets.length} filters apply together: ${p.facets.map(f => f.label).join(', ')}` }, `${p.facets.length} filters on`);
    // The order of the marketplace sections: three chips of one choice, at the end of the filter bar.
    const sorts = isMarkets
      ? [
          el('span', { className: 'filter-sep', 'aria-hidden': 'true' }),
          tabBar(
            [
              ['az', 'A to Z', 'arrow-down', 'The marketplaces in alphabetical order.', undefined, 'Sort A to Z'],
              ['za', 'Z to A', 'arrow-up', 'The marketplaces in reverse alphabetical order.', undefined, 'Sort Z to A'],
              ['manual', 'Manual', 'grabber', 'Drag a marketplace heading to a new place; the order is kept.', undefined, 'Sort manually'],
            ],
            state.marketSort,
            value => {
              // Manual starts from the order on screen.
              if (value === 'manual' && !state.marketManual.length) state.marketManual = [...app.querySelectorAll('.market-heading .group-open')].map(b => b.textContent);
              state.marketSort = value;
              update();
            },
            'Marketplace order',
            { host: app }
          ),
        ]
      : [];
    filters.replaceChildren(...[p.facets.length > 1 && !sourceOnly ? on : null, chips, sources, presets, openers.length ? el('span', { className: 'filter-sep', 'aria-hidden': 'true' }) : null, openers, sorts].flat().filter(Boolean));
  };
  const drawSuggest = () => {
    items = kindSuggestions(p.kind, entries, q(), p.facets);
    if (p.active >= items.length) p.active = 0;
    suggest.replaceChildren(
      ...items.map((it, i) =>
        el(
          'div',
          {
            className: `suggest-item${i === p.active ? ' active' : ''}`,
            role: 'option',
            id: `kind-suggest-${i}`,
            'aria-selected': i === p.active ? 'true' : 'false',
            onmousedown: e => {
              e.preventDefault();
              pick(it);
            },
          },
          icon(it.kind === 'item' ? glyphOf(it.e.a) : it.kind === 'group' ? it.g[2] : (groupOf(it.kind) || [])[2] || 'filter'),
          el('span', { className: 'name' }, it.kind === 'item' ? highlight(it.label, q()) : it.label),
          it.kind === 'item' ? originChip(p.kind, it.e) || null : null,
          el('span', { className: 'desc' }, it.kind === 'item' ? 'Open' : it.kind === 'group' ? `${it.n} ${it.n === 1 ? 'value' : 'values'}` : `${it.n} ${it.n === 1 ? singular(cat).toLowerCase() : lower}`)
        )
      )
    );
    const show = p.open && items.length > 0;
    suggest.hidden = !show;
    input.setAttribute('aria-expanded', show ? 'true' : 'false');
    if (show) input.setAttribute('aria-activedescendant', `kind-suggest-${p.active}`);
    else input.removeAttribute('aria-activedescendant');
  };
  const update = () => {
    drawFilters();
    drawResults();
    drawSuggest();
  };
  const pick = it => {
    if (it.kind === 'item') {
      select(it.e.a.id);
      return;
    }
    if (it.kind === 'group') {
      openGroup(it.g);
      return;
    }
    p.facets = [...p.facets, { kind: it.kind, value: it.value, label: it.label }];
    p.query = '';
    input.value = '';
    p.active = 0;
    update();
  };
  input.addEventListener('input', () => {
    p.query = input.value;
    p.open = true;
    p.active = 0;
    update();
  });
  input.addEventListener('focus', () => {
    if (p.quiet) {
      p.quiet = false;
      return;
    }
    p.open = true;
    drawSuggest();
  });
  input.addEventListener('blur', () => {
    p.open = false;
    drawSuggest();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (p.query) {
        p.query = '';
        input.value = '';
      } else p.facets = [];
      p.active = 0;
      update();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      p.open = true;
      if (items.length) p.active = (p.active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      drawSuggest();
      const active = suggest.querySelector('.suggest-item.active');
      if (active) active.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      if (p.open && items[p.active]) {
        e.preventDefault();
        pick(items[p.active]);
      }
    } else if (e.key === 'Backspace' && !input.value && p.facets.length) {
      p.facets = p.facets.slice(0, -1);
      update();
    }
  });
  p.refresh = () => {
    // Whether usage is counted decides the head's Count usage button: draw the head again when the answer changes.
    if (totalsKnown(p.kind) !== p.shownKnown) {
      if (totalsKnown(p.kind) !== false) p.counting = false;
      render();
      return;
    }
    entries = kindEntries(p.kind);
    update();
  };
  update();
  if (p.focus) {
    p.focus = false;
    p.quiet = true;
    requestAnimationFrame(() => input.focus());
  }
  // The plugins' items are a scope of their own, so the counts are the groups' counts.
  const own = entries.filter(e => scopeOf(e) !== PLUGIN_SCOPE);
  const inOrigin = own.filter(e => e.v.id === p.origin).length;
  const fromPlugins = entries.length - own.length;
  const scopes = new Set(own.map(e => e.v.id)).size + (fromPlugins ? 1 : 0);
  const back = origin && origin.id !== 'global' ? iconBtn('arrow-left', `Back to ${origin.label}`, () => showRepo(origin.id)) : iconBtn('arrow-left', 'Back to the overview', () => showRepo(undefined));
  const create = cat.creatable
    ? iconBtn('add', `New ${singular(cat).toLowerCase()}${origin ? ` in ${origin.label}` : ''}`, () => command('create', { kind: p.kind, scope: p.origin }))
    : p.kind === 'mcp'
      ? iconBtn('add', 'Add MCP server...', () => command('addMcp', { scope: p.origin }))
      : p.kind === 'plugin'
        ? iconBtn('add', 'Install plugin...', () => command('installPlugin', { scope: p.origin }))
        : null;
  // A kind with a share format can take one back in: a file someone shared with Share.
  const importCmd = { skill: 'importSkill', plugin: 'importPlugin', agent: 'importAgent', command: 'importCommand', outputStyle: 'importOutputStyle', rule: 'importRule', memory: 'importMemory', mcp: 'importMcp', hook: 'importHook' }[p.kind];
  const importBtn = importCmd ? iconBtn('desktop-download', `Import ${p.kind === 'memory' ? 'CLAUDE.md' : singular(cat).toLowerCase()}...`, () => command(importCmd, { scope: p.origin })) : null;
  // syncTools: CLAUDE.md to the other tools' instruction files, for Global or this repo.
  const syncBtn = p.kind === 'memory' ? iconBtn('sync', `Sync instructions to other tools${origin ? ` from ${origin.label}` : ''}...`, () => openSyncTools(p.origin || 'global')) : null;
  // Until the usage index exists the Used column says "not counted yet"; this button builds it, on the owner's click.
  p.shownKnown = totalsKnown(p.kind);
  const countBtn =
    USED_KINDS.includes(p.kind) && totalsKnown(p.kind) === false
      ? el(
          'button',
          {
            className: 'secondary count-usage',
            disabled: !!p.counting,
            title: 'Count usage\nReads your Claude Code transcripts once to count how often each element was used. Later visits only read what is new.',
            onclick: () => {
              p.counting = true;
              askTotals(p.kind, true);
              render();
            },
          },
          icon('history'),
          p.counting ? 'Counting...' : 'Count usage'
        )
      : null;
  return el(
    'section',
    { className: 'main' },
    countHead(
      cat.icon,
      cat.label,
      [origin ? `${inOrigin} in ${origin.label}` : '', fromPlugins ? `${fromPlugins} from plugins` : '', `${entries.length} in ${plural(scopes, 'scope')}`].filter(Boolean).join(' · '),
      back,
      create,
      importBtn,
      syncBtn,
      countBtn,
      ...(p.kind === 'skill' ? distButtons(entries.map(e => e.a)) : []),
      // The AI group comes last, at the right end of the bar, as on every other bar.
      p.kind === 'plugin' ? huntButton() : null
    ),
    el('div', { className: 'main-body', onscroll: hideHover }, p.kind === 'skill' ? distNotice() : null, el('div', { className: 'kind-search' }, el('div', { className: 'combo' }, icon('search'), input, suggest), filters), results)
  );
}
