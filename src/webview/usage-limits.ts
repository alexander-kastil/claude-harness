// @ts-nocheck
// The Current limits block of the Claude Harness overview: a subscription's session and weekly limits, or an API key's spend
// against its caps. The host reads them through the claude CLI (src/usage-limits.ts); this module only draws them.
import { LIMITS_CACHE_MS } from '../usage-limits';
import { countdown } from '../countdown';
import { planName } from '../quota-text';
import { DEFAULT_THRESHOLDS, levelOf, paceOf, paceText } from '../shared/usage-pace';
import { command, state, vscode } from './core';
import { cmd, el, icon, shortModel } from './dom';
import { fmtUsd } from './session-page';

export const askLimits = force => {
  state.usageLimitsLoading = true;
  vscode.postMessage({ type: 'usageLimitsRead', force });
};

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "Resets at 9:20 PM" today, "Resets Mon, Dec 7 at 9:00 AM" later, "Resets Jan 1" at midnight (the month cap). */
export function resetText(at, now = Date.now()) {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay(d, new Date(now))) return `Resets at ${time}`;
  if (d.getHours() === 0 && d.getMinutes() === 0) return `Resets ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
  return `Resets ${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`;
}

/** The windows the user opened, by id; kept in the webview state so a redraw or a refresh keeps them open. */
const openWindows = () => (state.usageLimitsOpen ??= new Set());

/** A model's slice of a window, with one decimal: "2.4%", and "<0.1%" for a slice too small to show. */
export const fmtSlice = share => {
  const pct = share * 100;
  return pct > 0 && pct < 0.05 ? '<0.1%' : `${pct.toFixed(1)}%`;
};

/** "claude-opus-5-5" as "Opus 5.5": the family capitalised and the version dotted; a date suffix is dropped, other ids kept short. */
export const modelName = m => {
  const parts = shortModel(m).split('-').filter(p => !/^\d{8}$/.test(p));
  const at = parts.findIndex(p => /^\d+$/.test(p));
  if (at < 1) return shortModel(m);
  const family = parts.slice(0, at).map(p => p[0].toUpperCase() + p.slice(1)).join(' ');
  return `${family} ${parts.slice(at).join('.')}`;
};

/** One model's part of a window: name, its slice of the used share and its cost. No bar: the slices add up to the window's. */
const modelRow = (w, m) =>
  el(
    'div',
    { className: 'usage-limit usage-limit-model', role: 'listitem', 'aria-label': `${modelName(m.model)}, ${fmtSlice(m.share)} of ${w.label}, ${fmtUsd(m.cost)}` },
    el('span', { className: 'usage-limit-label' }, modelName(m.model)),
    el('span', { 'aria-hidden': 'true' }),
    el('span', { className: 'usage-limit-pct' }, fmtSlice(m.share)),
    el('span', { className: 'usage-limit-meta' }, fmtUsd(m.cost))
  );

/** Level class and icon: the same levels as the status bar item, from the configured thresholds. */
const LEVELS = { ok: ['ok', 'pass'], high: ['near', 'warning'], critical: ['over', 'error'] };

/** A thin line across the bar at a share in percent; the CSP refuses style attributes, so `left` is set on the element. */
const barLine = (cls, at) => {
  const s = el('span', { className: cls, 'aria-hidden': 'true' });
  s.style.left = `${Math.min(100, Math.max(0, at))}%`;
  return s;
};

function limitRow(w) {
  const now = Date.now();
  const t = state.usageThresholds || DEFAULT_THRESHOLDS;
  const pct = Math.round(w.utilization * 100);
  const [level, glyph] = LEVELS[levelOf(w.utilization, t)];
  const p = paceOf(w, now, t);
  const pace = paceText(p);
  const reset = w.resetsAt ? resetText(w.resetsAt) : '';
  const left = w.resetsAt ? countdown(w.resetsAt - now, w.id === 'five_hour') : '';
  const amount = w.cap ? `${fmtUsd(w.spent)} of ${fmtUsd(w.cap)}` : '';
  const elapsed = p.elapsed === undefined ? '' : `${Math.round(p.elapsed)}% of the window elapsed`;
  const label = [w.label, `${pct}% used`, amount, reset, elapsed, pace].filter(Boolean).join(', ');
  // The panel's CSP refuses style attributes: the width is set on the element.
  const fill = el('span', { className: 'usage-limit-fill' });
  fill.style.width = `${Math.min(100, Math.max(0, w.utilization * 100))}%`;
  const barCls = `usage-limit-bar ${level}`;
  const marks = [barLine('usage-limit-mark', t.warn), barLine('usage-limit-mark', t.crit), p.elapsed === undefined ? null : barLine('usage-limit-tick', p.elapsed)];
  const models = w.models && w.models.length ? w.models : null;
  const listId = `usage-limit-models-${w.id}`;
  const open = !!models && openWindows().has(w.id);
  let list = null;
  let name = w.label;
  if (models) {
    list = el('div', { className: 'usage-limit-models', id: listId, role: 'list', 'aria-label': `${w.label} by model` }, models.map(m => modelRow(w, m)));
    list.hidden = !open;
    // Toggled in place, not redrawn, so the focus stays on the button.
    const toggle = el(
      'button',
      {
        type: 'button',
        className: 'usage-limit-toggle',
        'aria-expanded': String(open),
        'aria-controls': listId,
        title: `${w.label} by model
How the used share splits by model, from this machine's transcripts at API list prices.`,
        onclick: () => {
          const now = toggle.getAttribute('aria-expanded') !== 'true';
          if (now) openWindows().add(w.id);
          else openWindows().delete(w.id);
          toggle.setAttribute('aria-expanded', String(now));
          toggle.replaceChildren(icon(now ? 'chevron-down' : 'chevron-right'), el('span', {}, w.label));
          list.hidden = !now;
        }
      },
      icon(open ? 'chevron-down' : 'chevron-right'),
      el('span', {}, w.label)
    );
    name = toggle;
  }
  return [
    el(
      'div',
      { className: models ? 'usage-limit has-models' : 'usage-limit' },
      el('span', { className: 'usage-limit-label' }, name),
      el('div', { className: barCls, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': label }, fill, ...marks.filter(Boolean)),
      el('span', { className: `usage-limit-pct ${level}` }, icon(glyph), pct > 999 ? '>999%' : `${pct}%`),
      el('span', { className: 'usage-limit-meta' }, [amount, reset, left, pace].filter(Boolean).join(' · '))
    ),
    list
  ];
}

const docsLink = (target, text) =>
  el('a', { href: '#', onclick: e => { e.preventDefault(); command('openDocs', { target }); } }, text);

/** The header command that reads the limits again. */
export const refreshLimitsCmd = redraw =>
  cmd('refresh', state.usageLimitsLoading ? 'Reading...' : 'Refresh limits', 'Refresh limits\nAsks the claude CLI for the current limits again.', () => {
    askLimits(true);
    redraw();
  }, { disabled: !!state.usageLimitsLoading });

/** The block; asks the host when it has nothing or what it has is older than the host's cache. */
export function renderUsageLimits() {
  const l = state.usageLimits;
  const stale = !l || Date.now() - l.checkedAt > LIMITS_CACHE_MS;
  if (stale && !state.usageLimitsLoading) askLimits(false);
  // The plan as the status bar hover names it, so both views say the same.
  const plan = l && !l.error ? planName(l) : undefined;
  const head = el(
    'div',
    { className: 'group-label', title: 'Current limits\nAsked of the claude CLI, for the account it is signed in with. The harness reads no credentials.' },
    plan ? `Current limits · ${plan}` : 'Current limits'
  );
  const line = (...body) => el('div', { className: 'empty flush usage-limits-note' }, ...body);
  let body;
  if (!l) body = line('Reading the limits...');
  else if (l.error) body = line(l.error);
  else if (l.auth === 'apiKey' && !l.windows.length)
    body = line('Signed in with an API key: usage is billed per token, with no session or weekly limit. ', docsLink('console', 'Spend limits in the Console'), ' · ', docsLink('apiCaps', 'Set a cap'));
  else if (!l.windows.length) body = line('No limits reported for this account.');
  else body = [el('div', { className: 'usage-limit-rows' }, l.windows.flatMap(limitRow).filter(Boolean)), l.auth === 'apiKey' ? line("This machine's transcripts only, at API list prices.") : null];
  return el('div', { className: 'recent usage-limits', 'aria-busy': String(!!state.usageLimitsLoading) }, head, body);
}
