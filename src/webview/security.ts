// @ts-nocheck
// The Security page: what in the Claude configuration on this PC could run foreign code, leak a secret or skip the permission
// prompts. The host scans (`securityRead`) and masks every secret; Resolve is offered only where the fix is mechanical and
// always asks first, in the house confirm card.
import { confirmAt } from './confirm';
import { openAt, showPage, state, vscode } from './core';
import { countHead, el, icon, iconBtn, plural, stateTag, tailPath } from './dom';
import { hideHover } from './hover';
import { renderMain } from './main';
import { tabBar } from './repo-page';
import { gridTable } from './tables';

const SEVERITY = {
  high: ['High', 'error', 'fail', 'sev-bad', 'Runs foreign code, leaks a secret or switches the prompts off.'],
  medium: ['Medium', 'warning', 'warn', 'sev-warn', 'Risky in the wrong hands, or hard to judge from here.'],
  low: ['Low', 'info', 'none', 'sev-info', 'Worth knowing about; fine when you trust the source.'],
};
const CHECKS = {
  hook: ['Hooks', 'plug', 'Hooks that download and run code or read secrets.'],
  mcp: ['MCP servers', 'server-environment', 'Servers with a literal secret in env, headers, URL or arguments.'],
  permission: ['Permissions', 'lock', 'Rules that allow everything and modes that skip the prompts.'],
  source: ['Sources', 'package', 'Skills and plugins from outside a known marketplace, or that fetch and run remote code.'],
};

export const openSecurity = () => {
  vscode.postMessage({ type: 'securityRead' });
  showPage('security');
};

// The overview's entry: a plain button beside the tabs, since the check does not start Claude.
export const securityButton = () =>
  el('button', { className: 'secondary security-open', title: 'Security\nHooks that run downloaded code, MCP secrets written into files, rules that allow every command and skills from unknown sources.', 'aria-label': 'Security', onclick: openSecurity }, icon('shield'), el('span', {}, 'Security'));

const filterOf = () => state.securityFilter || { severity: 'all', check: 'all' };

// The findings are the shared table: severity, the finding, where it is, and its quiet actions. Why it matters, what Resolve does and the
// masked evidence are in the row's hover; a row opens the file at the line.
const adviceOf = f =>
  [`${f.title}`, `Why it matters\n${f.why}`, f.fix ? `What Resolve does\n${f.fix.does}` : 'What to do\nLook at it yourself: the right fix depends on what you meant it to do.', f.evidence ? `Evidence (secret values are masked)
${f.evidence}` : ''].filter(Boolean).join('\n\n');

const findingsTable = list =>
  gridTable(
    [
      { head: 'Severity', track: '96px', align: 'center', cell: f => { const [word, , tone, , tip] = SEVERITY[f.severity] || SEVERITY.low; return stateTag(word, tone, `${word}\n${tip}`); } },
      { head: 'Finding', track: 'minmax(180px, 3fr)', cls: 'at-name', cell: f => [icon((CHECKS[f.check] || ['Other', 'question'])[1]), el('span', { className: 'at-label' }, f.title)], title: adviceOf },
      { head: 'Location', track: 'minmax(140px, 2fr)', muted: true, wide: true, cell: f => `${f.where} · ${tailPath(f.file, 3)}:${f.line}`, title: f => `${f.file}\nLine ${f.line}` },
      {
        head: '',
        track: '88px',
        cell: f => [
          iconBtn('go-to-file', `Open\n${f.file} at line ${f.line}`, e => (e.stopPropagation(), openAt(f.file, f.line))),
          f.fix
            ? confirmAt(iconBtn('wrench', `Resolve\n${f.fix.does}\nAsks first and edits only that value.`, e => (e.stopPropagation(), hideHover(), vscode.postMessage({ type: 'securityResolve', id: f.id }))), 'securityResolve', f.id)
            : null,
        ],
      },
    ],
    list.map(f => Object.assign({ open: () => openAt(f.file, f.line), context: { 'data-check': f.check, 'data-severity': f.severity } }, f)),
    'Security findings'
  );

export function renderSecurity() {
  const report = state.securityReport;
  const all = report ? report.findings : [];
  const filter = filterOf();
  const set = patch => {
    state.securityFilter = { ...filterOf(), ...patch };
    hideHover();
    renderMain();
  };
  const shown = all.filter(f => (filter.severity === 'all' || f.severity === filter.severity) && (filter.check === 'all' || f.check === filter.check));
  const count = pred => all.filter(pred).length;
  const bySeverity = [['all', 'All', 'list-flat', 'Every finding.', all.length], ...Object.entries(SEVERITY).map(([id, [word, glyph, , , tip]]) => [id, word, glyph, tip, count(f => f.severity === id)])];
  const byCheck = [['all', 'Every check', 'checklist', 'Hooks, MCP servers, permissions and sources.'], ...Object.entries(CHECKS).map(([id, [word, glyph, tip]]) => [id, word, glyph, tip, count(f => f.check === id)])];
  const body = el('div', { className: 'main-body' });
  if (!report) body.append(el('div', { className: 'empty flush' }, 'Scanning the configuration...'));
  else {
    body.append(el('div', { className: 'security-filters' }, tabBar(bySeverity, filter.severity, id => set({ severity: id }), 'Severity'), tabBar(byCheck, filter.check, id => set({ check: id }), 'Check')));
    body.append(shown.length ? findingsTable(shown) : el('div', { className: 'empty flush' }, all.length ? 'No finding matches the filter' : 'No findings'));
  }
  return el(
    'section',
    { className: 'main' },
    countHead('shield', 'Security', report ? `${plural(all.length, 'finding')} · ${plural(report.scanned, 'file')} read` : 'Scanning...', iconBtn('refresh', 'Rescan\nReads the configuration again.', () => (hideHover(), vscode.postMessage({ type: 'securityRead' })))),
    body
  );
}
