import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { intSetting } from './settings';
import type { Level, Thresholds } from './shared/usage-pace';
import { hoverRows, itemLevel, nextReading, planName, statusText, type Reading } from './quota-text';
import type { UsageLimits } from './usage-limits';

/** The warning and critical shares from the settings, the same for the status bar item and the Current limits block. */
export const quotaThresholds = (): Thresholds => {
  const warn = intSetting('quota.warnPercent', 75, 1, 100);
  return { warn, crit: Math.max(warn, intSetting('quota.criticalPercent', 90, 1, 100)) };
};

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

type Palette = { track: string; trackLine: string; ok: string; high: string; critical: string; marker: string; markerLine: string };
const DARK: Palette = { track: '#2b2d31', trackLine: '#5c6068', ok: '#4cc38a', high: '#e5b02e', critical: '#f26d6d', marker: '#f2f2f2', markerLine: '#1b1b1d' };
const LIGHT: Palette = { track: '#e9eaee', trackLine: '#9aa0aa', ok: '#1f8a57', high: '#a86e00', critical: '#c62f2f', marker: '#1f2328', markerLine: '#ffffff' };

const paletteOf = (kind: vscode.ColorThemeKind) => (kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight ? LIGHT : DARK);

// Bullet bar: track, fill in the state colour, a tick for how much of the window has elapsed, hairlines at the warn and critical thresholds.
// The time to the reset is drawn in the same image, right-aligned and centred on the track, so it is always level with the bar and ends in the same column in every row.
export function barSvg(percent: number, lv: Level, elapsed: number | undefined, t: Thresholds, p: Palette, left = ''): string {
  const BAR = 300;
  const W = BAR + 72;
  const H = 18;
  const x0 = 2;
  const span = BAR - 4;
  const fillW = Math.max(percent > 0 ? 4 : 0, (Math.min(100, percent) / 100) * span);
  const at = (pc: number) => x0 + (pc / 100) * span;
  const tick = elapsed === undefined ? '' : `<rect x="${(at(elapsed) - 2).toFixed(1)}" y="1" width="4" height="${H - 2}" rx="1.5" fill="${p.markerLine}"/><rect x="${(at(elapsed) - 1).toFixed(1)}" y="2" width="2" height="${H - 4}" rx="1" fill="${p.marker}"/>`;
  const marks = [t.warn, t.crit].map(m => `<rect x="${at(m).toFixed(1)}" y="5" width="1" height="8" fill="${p.trackLine}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect x="${x0}" y="4" width="${span}" height="10" rx="5" fill="${p.track}" stroke="${p.trackLine}" stroke-width="1"/><rect x="${x0}" y="4" width="${fillW.toFixed(1)}" height="10" rx="5" fill="${p[lv]}"/>${marks}${tick}${left ? `<text x="${W - 2}" y="9" text-anchor="end" dominant-baseline="central" font-family="Consolas,'Courier New',monospace" font-size="12" fill="${p.marker}">${left}</text>` : ''}</svg>`;
}

export function hoverMarkdown(limits: UsageLimits, now: number, kind: vscode.ColorThemeKind, t: Thresholds, stale: boolean): vscode.MarkdownString {
  const p = paletteOf(kind);
  const md = new vscode.MarkdownString('', true);
  md.supportHtml = true;
  const sp = (n: number) => '&nbsp;'.repeat(n);
  const lines: string[] = [];
  const mark = (lv: Level) => (lv === 'critical' ? '$(error)' : lv === 'high' ? '$(warning)' : '$(pass)');
  const plan = planName(limits);
  lines.push(`**$(dashboard)${sp(2)}Claude usage**${plan ? `${sp(2)}·${sp(2)}${plan}` : ''}`);

  for (const r of hoverRows(limits, now, t)) {
    const svg = `data:image/svg+xml;base64,${Buffer.from(barSvg(r.percent, r.level, r.elapsed, t, p, r.left)).toString('base64')}`;
    const alt = `${r.label}: ${Math.round(r.percent)} percent used${r.elapsed === undefined ? '' : `, ${Math.round(r.elapsed)} percent of the window elapsed`}${r.pace ? `, ${r.pace}` : ''}`;
    const pct = `${Math.round(r.percent)}%`.padStart(4, ' ');
    lines.push('', r.first ? '---' : '', '');
    lines.push([`**${r.label}**${sp(3)}${mark(r.level)}${sp(1)}**\`${pct}\`**${r.amount ? `${sp(3)}${r.amount}` : ''}`, `![${alt}](${svg})`].join('<br>'));
  }

  lines.push('', '---', '');
  const foot = stale ? `$(warning)${sp(1)}Showing the last known values, retrying` : `Updated ${clock(limits.checkedAt)}`;
  lines.push(`<span style="color:var(--vscode-descriptionForeground);">${foot}${sp(2)}·${sp(2)}Click to show the limits in Claude Harness</span>`);
  md.value = lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
  return md;
}

type Deps = {
  /** The shared limits read through the claude CLI (`LimitsCache.get`); `force` reads again. */
  read: (force: boolean) => Promise<UsageLimits>;
  /** Claude's config folder, for the activity check that sets the refresh rate. */
  root: () => string;
  state?: vscode.Memento;
};

const SAVED = 'quota.lastLimits';
const OLD_SAVED = 'quota.lastReading';

const isLimits = (v: unknown): v is UsageLimits =>
  !!v && typeof v === 'object' && Array.isArray((v as UsageLimits).windows) && typeof (v as UsageLimits).checkedAt === 'number' && typeof (v as UsageLimits).auth === 'string';

export function registerQuota(deps: Deps): vscode.Disposable[] {
  const item = vscode.window.createStatusBarItem('claudeHarness.quota', vscode.StatusBarAlignment.Right, 100);
  item.name = 'Claude usage';
  item.command = 'claudeHarness.toggleUsage';

  // The last reading survives a window reload, so the item is there before the first read. A reading saved in the
  // old endpoint shape is dropped.
  const saved = deps.state?.get<unknown>(SAVED);
  // The endpoint reading of earlier versions is never read again.
  if (deps.state?.get(OLD_SAVED) !== undefined) void deps.state.update(OLD_SAVED, undefined);
  const first: UsageLimits | undefined = isLimits(saved) ? saved : undefined;
  let reading: Reading = { limits: first, stale: !!first, failures: 0 };
  let timer: NodeJS.Timeout | undefined;
  let disposed = false;

  const render = () => {
    const { limits, stale } = reading;
    const text = statusText(limits);
    if (!limits || !text) {
      item.hide();
      return;
    }
    const t = quotaThresholds();
    const lv = itemLevel(limits, t);
    item.text = text;
    item.backgroundColor = lv === 'critical' ? new vscode.ThemeColor('statusBarItem.errorBackground') : lv === 'high' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    item.tooltip = hoverMarkdown(limits, Date.now(), vscode.window.activeColorTheme.kind, t, stale);
    item.show();
  };

  const active = () => {
    try {
      return Date.now() - fs.statSync(path.join(deps.root(), 'history.jsonl')).mtimeMs < 10 * 60_000;
    } catch {
      return false;
    }
  };

  const enabled = () => vscode.workspace.getConfiguration('claudeHarness').get<boolean>('quota.enabled', true);
  let running = false;

  const poll = async () => {
    timer = undefined;
    if (disposed || !enabled()) return;
    running = true;
    let delay = active() ? intSetting('quota.activeRefreshSeconds', 120, 10, 3600) * 1000 : intSetting('quota.idleRefreshSeconds', 300, 10, 3600) * 1000;
    let read: UsageLimits | undefined;
    try {
      read = await deps.read(true);
    } catch {
      read = undefined;
    }
    reading = nextReading(reading, read);
    if (!reading.failures) void deps.state?.update(SAVED, reading.limits);
    // With no reading yet the first retries come quickly; once there is one, back off up to an hour.
    if (reading.failures) delay = Math.min(3600_000, (reading.limits ? 60_000 : 15_000) * 2 ** (reading.failures - 1));
    running = false;
    if (disposed || !enabled()) return;
    render();
    timer = setTimeout(poll, delay);
  };

  // The item and the polling follow the quota.enabled setting without a reload.
  const apply = () => {
    if (enabled()) {
      render();
      if (!running && !timer) void poll();
    } else {
      if (timer) clearTimeout(timer);
      timer = undefined;
      item.hide();
    }
  };

  apply();
  const redraw = setInterval(() => enabled() && render(), 30_000);

  return [
    item,
    { dispose: () => clearInterval(redraw) },
    { dispose: () => { disposed = true; if (timer) clearTimeout(timer); } },
    vscode.window.onDidChangeActiveColorTheme(() => enabled() && render()),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('claudeHarness.apiCaps') && enabled() && !running) {
        // New caps: read again now instead of at the next poll.
        if (timer) clearTimeout(timer);
        timer = undefined;
        void poll();
        return;
      }
      if (!e.affectsConfiguration('claudeHarness.quota')) return;
      apply();
      if (enabled()) render();
    }),
  ];
}
