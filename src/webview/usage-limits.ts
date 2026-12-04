// @ts-nocheck
// The Current limits block of the Claude Harness overview: a subscription's session and weekly limits, or an API key's spend
// against its caps. The host reads them through the claude CLI (src/usage-limits.ts); this module only draws them.
import { LIMITS_CACHE_MS } from '../usage-limits';
import { command, state, vscode } from './core';
import { cmd, el } from './dom';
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

function limitRow(w) {
  const pct = Math.round(w.utilization * 100);
  let level = '';
  if (w.utilization >= 0.9) level = 'over';
  else if (w.utilization >= 0.75) level = 'near';
  const reset = w.resetsAt ? resetText(w.resetsAt) : '';
  const amount = w.cap ? `${fmtUsd(w.spent)} of ${fmtUsd(w.cap)}` : '';
  const label = [w.label, `${pct}% used`, amount, reset].filter(Boolean).join(', ');
  // The panel's CSP refuses style attributes: the width is set on the element.
  const fill = el('span', { className: 'usage-limit-fill' });
  fill.style.width = `${Math.min(100, Math.max(0, w.utilization * 100))}%`;
  const barCls = level ? `usage-limit-bar ${level}` : 'usage-limit-bar';
  return el(
    'div',
    { className: 'usage-limit' },
    el('span', { className: 'usage-limit-label' }, w.label),
    el('div', { className: barCls, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': label }, fill),
    el('span', { className: 'usage-limit-pct' }, pct > 999 ? '>999%' : `${pct}%`),
    el('span', { className: 'usage-limit-meta' }, [amount, reset].filter(Boolean).join(' · '))
  );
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
  const head = el('div', { className: 'group-label', title: 'Current limits\nAsked of the claude CLI, for the account it is signed in with. The harness reads no credentials.' }, 'Current limits');
  const line = (...body) => el('div', { className: 'empty flush usage-limits-note' }, ...body);
  let body;
  if (!l) body = line('Reading the limits...');
  else if (l.error) body = line(l.error);
  else if (l.auth === 'apiKey' && !l.windows.length)
    body = line('Signed in with an API key: usage is billed per token, with no session or weekly limit. ', docsLink('console', 'Spend limits in the Console'), ' · ', docsLink('apiCaps', 'Set a cap'));
  else if (!l.windows.length) body = line('No limits reported for this account.');
  else body = [el('div', { className: 'usage-limit-rows' }, l.windows.map(limitRow)), l.auth === 'apiKey' ? line("This machine's transcripts only, at API list prices.") : null];
  return el('div', { className: 'recent usage-limits', 'aria-busy': String(!!state.usageLimitsLoading) }, head, body);
}
