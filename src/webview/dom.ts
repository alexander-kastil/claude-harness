// @ts-nocheck
// DOM builders and formatters with no state of their own.

export const el = (tag, attrs, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'className') node.className = v;
    else if (k === 'value') node.value = v;
    else if (k === 'checked') node.checked = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== undefined && c !== null && c !== false) node.append(c.nodeType ? c : String(c));
  return node;
};

// A dollar bill in the codicon style (no codicon has one): an outlined note with a round centre and a dot at each end, following currentColor.
const dollarBill = () =>
  svg('svg', { class: 'codicon bill-icon', width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.2, 'aria-hidden': 'true' }, svg('rect', { x: 1.5, y: 3.5, width: 13, height: 9, rx: 1.2 }), svg('circle', { cx: 8, cy: 8, r: 2.2 }), svg('circle', { cx: 4, cy: 8, r: 0.5, fill: 'currentColor', stroke: 'none' }), svg('circle', { cx: 12, cy: 8, r: 0.5, fill: 'currentColor', stroke: 'none' }));

export const icon = name => (name === 'dollar-bill' ? dollarBill() : el('span', { className: `codicon codicon-${name}` }));

// The one glyph for Cowork wherever the panel names it: the nav region, scope and source tags, the Cowork pages.
export const COWORK_GLYPH = 'briefcase';
export const coworkIcon = () => icon(COWORK_GLYPH);

// A source, origin or scope value (global, a repo, a plugin, Code, Cowork): a plain tag.
export const tag = (word, title) => (word ? el('span', { className: 'tag', title }, word) : '');

// The tone of a status word, for the dot of its tag: ok (green), fail (red), warn (amber) or none (no dot).
export const toneOf = word => {
  const w = String(word || '').toLowerCase();
  if (/fail|error|denied|gone|invalid|cancel/.test(w)) return 'fail';
  if (/auth|sign-?in|unconfigured|expired|wait|pending|update|differs|stale/.test(w)) return 'warn';
  if (/archiv|^off|disabled|paused|idle|headless|none|never|uninstalled|inactive|unchecked|not /.test(w)) return 'none';
  return 'ok';
};

// A status or state value: a tag with a dot coloured by its tone. The word stays, so colour is never the only signal.
export const stateTag = (word, tone, title) => (word ? el('span', { className: `tag state${(tone || toneOf(word)) === 'ok' ? '' : ` ${tone || toneOf(word)}`}`, title }, word) : '');

export const logo = size => (document.body.dataset.logo ? el('img', { className: `logo ${size}`, src: document.body.dataset.logo, alt: '' }) : icon('hubot'));

// The Claude mark as Anthropic ships it in the Claude Code extension. It leads the AI group (`aiGroup`) as a marker.
const CLAUDE_PATH =
  'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z';

export const claudeMark = (size = 14) => svg('svg', { class: 'claude-mark', width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: CLAUDE_PATH }));

// `glyph` is a codicon name, or a node (the Claude mark) drawn as it is.
export const glyphOf = glyph => (typeof glyph === 'string' ? icon(glyph) : glyph);

export const iconBtn = (name, title, onclick, disabled) => el('button', { className: 'icon-btn', title, 'aria-label': title, onclick, disabled }, glyphOf(name));

// The AI group: every action that starts a Claude sits in one boxed group, led on the left by the Claude mark as a marker that
// is not a button. Each action is a button with its own icon, never the Claude mark. A lone action gets the same group.
// `cls` adds a variant (`compact` for tree rows and list rows); a group without an action is not drawn.
export const aiGroup = (cls, ...items) => {
  const live = items.flat().filter(Boolean);
  return live.length
    ? el('span', { className: `ai-group${cls ? ` ${cls}` : ''}`, role: 'group', 'aria-label': 'Claude' }, el('span', { className: 'ai-mark', title: 'Claude\nEach action in this box starts Claude and counts against your Claude plan.' }, claudeMark()), live)
    : null;
};

// A command in the header bar's markup (`.view-tab.dg-mode`, the same chip as every tab): the glyph (a codicon name or the Claude
// mark), the label, and the hover card from `title`. `on` marks the choice a toggle stands at.
export const cmd = (glyph, label, tip, onclick, { on, disabled, cls } = {}) =>
  el(
    'button',
    { type: 'button', className: `view-tab dg-mode${on ? ' active' : ''}${cls ? ` ${cls}` : ''}`, title: tip, 'aria-label': label, 'aria-pressed': on === undefined ? undefined : String(on), disabled, onclick },
    glyphOf(glyph),
    el('span', {}, label)
  );

// One box of commands; a box without a command is not drawn.
export const cmdBox = (label, cls, ...items) => {
  const live = items.flat().filter(Boolean);
  return live.length ? el('div', { className: `dg-modes${cls ? ` ${cls}` : ''}`, role: 'group', 'aria-label': label }, live) : null;
};

// The header command bar of every page: non-AI boxes on the left, the AI group at the right end.
export const cmdBar = (...boxes) => el('div', { className: 'cmd-bar' }, ...boxes);

// A div that acts as a button: clickable, focusable, and opened with Enter or Space.
export const pressable = fn => ({
  role: 'button',
  tabindex: '0',
  onclick: fn,
  onkeydown: e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    fn();
  },
});

export const fmtAgo = t => {
  if (!t) return '-';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  if (m < 30 * 1440) return `${Math.round(m / 1440)} d ago`;
  return new Date(t).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
};

export function pageHead(glyph, title, sub, ...tools) {
  return el('header', { className: 'main-head' }, el('span', { className: 'big' }, icon(glyph)), el('div', { className: 'title' }, el('h1', {}, title), el('div', { className: 'path' }, sub)), el('div', { className: 'toolbar' }, ...tools));
}

// A page head whose second line is a count line, not a path: it reads in the interface font.
export function countHead(glyph, title, sub, ...tools) {
  const head = pageHead(glyph, title, sub, ...tools);
  head.querySelector('.path').classList.add('meta');
  return head;
}

export const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const fmtDate = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtDur = ms => {
  const minutes = Math.round(ms / 60000);
  if (ms < 60000) return `${Math.max(0, Math.round(ms / 1000))} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
};

export const fmtNum = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));

export const shortType = t => String(t || '').split(':').pop();

export const shortModel = m => (m ? String(m).replace(/^claude-/, '') : '');

// The last folders of a path as one token (`repos/shop-api`); the full path belongs in a hover.
export const tailPath = (p, n = 2) => String(p || '').split(/[\\/]/).filter(Boolean).slice(-n).join('/');

export const highlight = (text, q) => {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  return i < 0 ? text : [text.slice(0, i), el('mark', {}, text.slice(i, i + q.length)), text.slice(i + q.length)];
};

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const svg = (tag, attrs, ...children) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const c of children.flat()) if (c !== undefined && c !== null && c !== false) node.append(c.nodeType ? c : document.createTextNode(String(c)));
  return node;
};

export const clip = (text, chars) => (text.length > chars ? `${text.slice(0, Math.max(1, chars - 3))}...` : text);

export const plural = (n, word) => `${n} ${n === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}${/(s|x|z|ch|sh)$/.test(word) ? 'es' : 's'}`}`;
