// @ts-nocheck
// The grid table every main page uses, and its asset flavour.
import { SOURCES, agentColorClass, app, categoryOf, command, labelOf, metaOf, persist, select, state } from './core';
import { skillContext } from './context';
import { el, highlight, icon, pressable, stateTag, tag } from './dom';
import { fmtTokens, goTo } from './refs';
import { pathText } from './slim';

// A group header: the whole bar folds and unfolds its group, by click or by Enter and Space. `redraw` repaints
// the list, after which the header gets its focus back. With `open` ({ title, go }) the name is a link to the group's own page,
// as a marketplace heading on the Plugins page opens the marketplace.
export function groupHead(className, key, folded, glyph, label, count, redraw, open = undefined, extra = null) {
  const toggle = () => {
    state.foldedGroups.has(key) ? state.foldedGroups.delete(key) : state.foldedGroups.add(key);
    persist();
    redraw();
    const again = [...app.querySelectorAll('[data-group]')].find(n => n.dataset.group === key);
    if (again) again.focus();
  };
  return el(
    'div',
    {
      className,
      role: 'button',
      tabindex: '0',
      'aria-expanded': folded ? 'false' : 'true',
      'data-group': key,
      onclick: toggle,
      onkeydown: e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        toggle();
      },
    },
    icon(folded ? 'chevron-right' : 'chevron-down'),
    icon(glyph),
    open
      ? el('button', { type: 'button', className: 'label group-open', title: open.title, onclick: e => (e.stopPropagation(), open.go()), onkeydown: e => e.stopPropagation() }, label)
      : el('span', { className: 'label' }, label),
    extra,
    el('span', { className: 'origin-n' }, count)
  );
}

export const glyphOf = a => {
  const cat = categoryOf(a.kind);
  return a.kind === 'plugin' ? (a.enabled ? 'pass-filled' : 'circle-large-outline') : a.kind === 'mcp' && SOURCES[a.source] ? SOURCES[a.source].icon : cat ? cat.icon : 'file';
};

export const rowName = a => (a.kind === 'plugin' ? a.name.split('@')[0] : labelOf(a));

export const descOf = a =>
  a.kind === 'mcp' ? a.target || a.description : a.kind === 'plugin' || a.kind === 'settings' ? '' : a.description;

// Days since the change as a plain number, 0 for today; the hover card has the full date.
export const daysSince = at => (at ? String(Math.max(0, Math.floor((Date.now() - at) / 864e5))) : '');

export const CHANGED = ['Changed', [60, 72], a => daysSince(a.mtime), a => (a.mtime ? `Changed\n${new Date(a.mtime).toLocaleString()}` : '')];

// One grid for every table on the main pages. A column: { head, track, cell(row), title(row), num, muted, wide, cls };
// `wide` columns drop out when the panel is narrow. A row with `open` is a button.
// `opts.headless` leaves the column heads out (a list of rows that explain themselves); `opts.className` joins the table's classes;
// a row's `rowTitle` is its hover card.
export function gridTable(cols, rows, label, opts = {}) {
  const cellClass = (c, r) => [c.cls, c.num ? 'at-fact' : 'at-cell', c.muted ? 'at-muted' : '', c.wide ? 'at-wide' : '', c.low ? 'at-low' : '', c.align === 'center' ? 'at-center' : '', r && c.tone ? c.tone(r) : ''].filter(Boolean).join(' ');
  const table = el(
    'div',
    { className: ['asset-table', opts.className].filter(Boolean).join(' '), role: 'table', 'aria-label': label },
    opts.headless ? null : el('div', { className: 'at-row at-head', role: 'row', 'data-vscode-context': JSON.stringify({ webviewSection: 'asset', preventDefaultContextMenuItems: true }) }, cols.map(c => el('span', { className: cellClass(c), role: 'columnheader', title: c.tip }, c.head))),
    rows.map(r =>
      el(
        'div',
        Object.assign({ className: ['at-row', r.open ? '' : 'static', r.className].filter(Boolean).join(' ') }, r.rowTitle ? { title: r.rowTitle } : {}, r.open ? pressable(r.open) : {}, r.context || {}, { role: 'row' }),
        cols.map(c => el('span', { className: cellClass(c, r), role: 'cell', title: (c.title && c.title(r)) || undefined }, c.cell(r)))
      )
    )
  );
  table.style.setProperty('--at-cols', cols.map(c => c.track).join(' '));
  table.style.setProperty('--at-cols-narrow', cols.filter(c => !c.wide).map(c => c.track).join(' '));
  // A table whose fixed columns need more than the stylesheet's 620 px breakpoint drops its `wide` columns as soon as it would
  // run past its box, instead of being clipped between 620 px and its own width; a `low` column goes next, when even the rest
  // does not fit.
  const need = list => list.reduce((n, c) => n + Number((/^(?:minmax\()?(\d+)px/.exec(c.track) || [])[1] || 0), 0) + 16 * (list.length - 1) + 24;
  const kept = cols.filter(c => !c.wide);
  const lowest = kept.filter(c => !c.low);
  table.style.setProperty('--at-cols-narrow2', lowest.map(c => c.track).join(' '));
  const low = cols.some(c => c.low);
  if ((need(cols) > 620 && cols.some(c => c.wide)) || low) {
    const fit = () => {
      const w = table.clientWidth;
      if (!w) return;
      table.classList.toggle('at-compact', w < need(cols));
      table.classList.toggle('at-compact2', low && w < need(kept));
    };
    new ResizeObserver(fit).observe(table);
  }
  return table;
}

// The skill page's list of references, files and sections: the grid table without heads. A row is icon and name, a bar whose length
// is its tokens, the tokens and the flags; a row with no size (a script or template) leaves the bar and size cells empty.
export const barTable = (items, label) =>
  gridTable(
    [
      { head: 'Name', track: 'minmax(120px, 2fr)', cls: 'sl-name', cell: r => [icon(r.glyph), r.path ? pathText(r.label) : el('span', {}, r.label)] },
      {
        head: 'Size',
        track: 'minmax(60px, 3fr)',
        cls: 'sl-track',
        cell: r => {
          if (r.tokens === undefined) return null;
          const fill = el('span', { className: 'sl-fill' });
          fill.style.width = `${Math.max(2, Math.round((r.tokens / (r.max || 1)) * 100))}%`;
          return fill;
        },
      },
      { head: 'Tokens', track: '56px', num: true, cls: 'sl-n', cell: r => (r.tokens === undefined ? '' : fmtTokens(r.tokens)) },
      { head: 'Flags', track: '132px', cls: 'sl-flags', cell: r => (r.flags || []).map(([text, tip, tone]) => el('span', { className: `dv-chip sl-flag${tone ? ` ${tone}` : ''}`, title: tip }, text)) },
    ],
    items.map(r => Object.assign({}, r, { className: `sl-bar-row${r.tone ? ` ${r.tone}` : ''}`, rowTitle: r.title })),
    label,
    { headless: true, className: 'sl-bars' }
  );

// The State cell of a plugin row: a switch that enables or disables the plugin in its own scope. It never opens the row.
export const pluginSwitch = a =>
  el(
    'label',
    { className: 'dv-switch', onclick: e => e.stopPropagation(), onkeydown: e => e.stopPropagation() },
    el('input', { type: 'checkbox', role: 'switch', checked: !!a.enabled, title: a.enabled ? 'Enabled' : 'Disabled', 'aria-label': `${a.enabled ? 'Disable' : 'Enable'} ${a.name}`, onchange: () => command('togglePlugin', { id: a.id }) })
  );

// Only numbers are right-aligned; every other fact is a short left-aligned token with its details in the hover card.
const SOURCE_HEADS = new Set(['Source', 'Origin', 'Marketplace', 'Scope']);
const STATE_HEADS = new Set(['Status', 'Sync', 'Active']);
const CENTER_HEADS = new Set(['Status', 'Sync', 'Version', 'Enabled', 'Installed', 'Latest', 'Active']);
const NUMERIC = new Set(['Files', 'Desc', 'Cost', 'Used', 'Changed', 'Keys', 'Subskills', 'Scripts', 'Other', 'Issues']);

// A fact column: [header, width in px, value, optional hover text, optional tone, optional control that replaces the text].
export const factCol = ([head, width, value, tip, tone, control, low]) => {
  const text = e => String(value(e.a, e.v));
  // Source, origin and scope values are plain tags; status and sync values are state tags whose dot carries the tone.
  const asTag = !control && (SOURCE_HEADS.has(head) || STATE_HEADS.has(head));
  if (asTag) {
    const cell = STATE_HEADS.has(head) ? e => stateTag(text(e), tone && tone(e.a) === 'bad' ? 'fail' : tone && tone(e.a) === 'warn' ? 'warn' : undefined) : e => tag(text(e));
    const [least, most] = Array.isArray(width) ? width : [width, width];
    return { head, track: `minmax(${least}px, ${most}px)`, low, num: false, muted: true, align: CENTER_HEADS.has(head) ? 'center' : undefined, cell, title: e => (tip ? tip(e.a) : '') };
  }
  // A width given as [least, most] keeps the column from shrinking below `least`; a plain width never shrinks, so the Description drops out first.
  const [least, most] = Array.isArray(width) ? width : [width, width];
  return { head, track: `minmax(${least}px, ${most}px)`, low, num: NUMERIC.has(head), muted: !NUMERIC.has(head), align: CENTER_HEADS.has(head) ? 'center' : undefined, tone: tone ? e => tone(e.a) : undefined, cell: control ? e => control(e.a) : head === 'Used' ? e => (text(e) === 'never' ? stateTag('never', 'none') : text(e)) : text, title: e => (tip ? tip(e.a) : text(e).length * 7 > most ? text(e) : '') };
};

// `lean` leaves out the Changed and Scope columns: the Skills page is Name and its own facts alone.
export function assetTable(entries, facts, q, label, showScope = new Set(entries.map(e => e.v.id)).size > 1, withDesc = true, lean = false) {
  const cols = [
    {
      head: 'Name',
      track: 'minmax(140px, 2fr)',
      cls: 'at-name',
      cell: e => [icon(glyphOf(e.a)), el('span', { className: 'at-label' }, highlight(rowName(e.a), q))],
      title: e => (e.a.remote ? e.a.remote.uri : ''),
    },
    // An agent's color is a column of its own, right of the name.
    ...(entries.some(e => e.a.kind === 'agent') ? [{ head: 'Color', track: '52px', align: 'center', cell: e => (agentColorClass(metaOf(e.a).color) ? el('span', { className: `swatch ${agentColorClass(metaOf(e.a).color)}` }) : '') }] : []),
    ...(withDesc ? [{ head: 'Description', track: 'minmax(100px, 3fr)', muted: true, wide: true, cell: e => highlight(descOf(e.a) || '', q), title: e => descOf(e.a) }] : []),
    // A fact is a [head, width, ...] row, or a finished column.
    ...(lean ? facts : [...facts, CHANGED]).map(f => (Array.isArray(f) ? factCol(f) : f)),
  ];
  if (showScope && !lean) cols.push(factCol(['Scope', 130, (a, v) => (a.source === 'plugin' ? 'Plugins' : v.label), undefined, undefined, undefined, true]));
  return gridTable(cols, entries.map(e => Object.assign({ open: () => (e.a.remote ? goTo(e.a.id) : select(e.a.id)), className: [e.a.enabled === false ? 'disabled' : '', state.distScroll === e.a.id ? 'flash' : ''].filter(Boolean).join(' '), context: skillContext(e.a) }, e)), label);
}
