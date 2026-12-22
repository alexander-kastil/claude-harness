// The Claude CLI page: the installed Claude Code version beside the latest on the configured channel, the changelog in
// between, Check now and Update. The host checks and caches (src/claude-status.ts); this module draws the page and the
// nav row with its badge.
import type { ClaudeStatus } from '../claude-status';
import { command, state, vscode } from './core';
import { cmd, cmdBox, cmdBar, countHead, el, fmtAgo, icon, stateTag, tag } from './dom';
import { renderMain } from './main';
import { renderMarkdown } from './markdown';

export const askClaudeStatus = (force = false) => vscode.postMessage({ type: 'claudeStatusRead', force });

// The webview does not bundle the host module, so the version order is repeated here.
const newer = (a: string, b: string) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};

/** The version a newer Claude Code would bring, or nothing when up to date or unknown. */
export const availableVersion = (s: ClaudeStatus | undefined): string | undefined =>
  s?.installed && s.latest && newer(s.latest, s.installed) ? s.latest : undefined;

/** The host's answer: the last check, and whether one runs. */
export function onClaudeStatusMessage(m: { status?: ClaudeStatus; checking?: boolean }) {
  state.claudeStatus = m.status;
  state.claudeChecking = !!m.checking;
  if (state.page === 'claude-status' && !state.detail) renderMain();
}

const INSTALL_LABEL: Record<string, string> = { native: 'native', npm: 'npm', unknown: 'unknown' };
const INSTALL_TIP: Record<string, string> = {
  native: 'Installed with the native installer; Update runs `claude update`.',
  npm: 'Installed with npm; Update runs `npm install -g @anthropic-ai/claude-code@latest`.',
  unknown: 'The install method could not be told from the executable path; Update runs `claude update`.'
};

const factRow = (label: string, ...value: (Node | string)[]) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, ...value));

export function renderClaudeStatus(): HTMLElement {
  const s = state.claudeStatus;
  const checking = !!state.claudeChecking;
  const next = availableVersion(s);
  let sub = 'Checking...';
  if (s && !s.installed) sub = 'Claude Code was not found';
  else if (s && next) sub = `${next} is available`;
  else if (s?.latest) sub = 'Up to date';
  else if (s) sub = 'Could not check for updates';
  const bar = cmdBar(
    cmdBox(
      'Claude CLI',
      '',
      cmd('refresh', checking ? 'Checking...' : 'Check now', 'Check now\nReads the installed version and the latest published one again.', () => askClaudeStatus(true), { disabled: checking }),
      next ? cmd('cloud-download', 'Update', `Update\nOpens a terminal and runs the update command for ${next}.`, () => vscode.postMessage({ type: 'claudeUpdate' }), { cls: 'primary' }) : null
    )
  );
  const head = countHead('cloud-download', 'Claude CLI', sub, bar);
  if (!s) return el('section', { className: 'main claude-status-page' }, head, el('div', { className: 'main-body' }, el('div', { className: 'sf-muted sf-empty' }, 'Checking the installed Claude Code...')));

  const autoUpdates = s.autoUpdates === undefined ? tag('unknown', '~/.claude.json does not set autoUpdates.') : stateTag(s.autoUpdates ? 'on' : 'off', s.autoUpdates ? 'ok' : 'warn', s.autoUpdates ? 'Claude Code updates itself in the background.' : 'autoUpdates is false in ~/.claude.json: Claude Code waits for you to update it.');
  const facts = el(
    'table',
    { className: 'claude-status-facts', 'aria-label': 'Claude Code version' },
    el(
      'tbody',
      {},
      factRow('Installed', s.installed ? el('span', { className: 'claude-status-version' }, s.installed) : stateTag('not found', 'error', 'No claude executable on the PATH answered --version.')),
      factRow(
        'Latest',
        s.latest ? el('span', { className: 'claude-status-version' }, s.latest) : stateTag('unknown', 'warn', s.error || 'The check failed.'),
        ' ',
        tag(s.channel, `The ${s.channel} channel of the npm registry, from autoUpdatesChannel in settings.json. claude update decides what it installs.`),
        next ? stateTag('update', 'warn', `${next} is newer than ${s.installed}.`) : s.latest && s.installed ? stateTag('up to date', 'ok', 'The installed version is the latest on this channel.') : ''
      ),
      factRow('Install', tag(INSTALL_LABEL[s.install] || s.install, INSTALL_TIP[s.install] || ''), s.executable ? el('span', { className: 'claude-status-path', title: s.executable }, ` ${s.executable}`) : ''),
      factRow('Auto-updater', autoUpdates),
      factRow('Checked', el('span', { title: new Date(s.checkedAt).toLocaleString() }, fmtAgo(s.checkedAt)))
    )
  );

  const body: Node[] = [facts];
  if (s.error) body.push(el('div', { className: 'sf-muted claude-status-line' }, `Could not check: ${s.error}`));
  if (next) {
    body.push(el('h2', { className: 'claude-status-h' }, `What's new since ${s.installed}`));
    if (s.changelog?.length)
      // One collapsible block per version; only the newest starts open.
      s.changelog.forEach((entry, i) => {
        const { node } = renderMarkdown(entry.markdown);
        body.push(
          el(
            'details',
            { className: 'claude-status-entry', open: i === 0, 'aria-label': `Changes in ${entry.version}` },
            el('summary', {}, icon('chevron-right'), el('span', { className: 'claude-status-entry-v' }, entry.version)),
            node
          )
        );
      });
    else
      body.push(
        el(
          'div',
          { className: 'sf-muted claude-status-line' },
          `${s.changelogError || 'The changelog could not be read.'} `,
          el('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), command('openDocs', { target: 'claudeChangelog' })) }, 'Open the changelog')
        )
      );
  }
  return el('section', { className: 'main claude-status-page' }, head, el('div', { className: 'main-body' }, ...body));
}

/** The nav row under Settings of the global scope; a badge names the version an update would bring. */
export function claudeStatusNavRow(treeItem: (node: HTMLElement, key: string, level: number) => HTMLElement, level: number, go: () => void): HTMLElement {
  const selected = !state.detail && state.page === 'claude-status';
  const next = availableVersion(state.claudeStatus);
  return treeItem(
    el(
      'div',
      { className: `row${selected ? ' selected' : ''}`, title: next ? `Claude CLI\nClaude Code ${next} is available (installed ${state.claudeStatus?.installed}).` : 'Claude CLI\nThe installed Claude Code version and its updates.', onclick: go },
      icon('cloud-download'),
      el('span', { className: 'name' }, 'Claude CLI'),
      next ? el('span', { className: 'count claude-update-badge', 'aria-label': `Update available: ${next}` }, next) : null
    ),
    'c|claude-status',
    level
  );
}
