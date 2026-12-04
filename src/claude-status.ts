// Claude CLI status: the installed Claude Code version, the latest one on the configured channel, the changelog in
// between, and the command that updates it. Pure functions plus one check with injected I/O, so tests need no network.
import * as fs from 'node:fs';
import * as https from 'node:https';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse } from 'jsonc-parser';

export type InstallMethod = 'native' | 'npm' | 'unknown';

export interface ChangelogEntry {
  version: string;
  markdown: string;
}

export interface ClaudeStatus {
  /** The version `claude --version` reports; absent when Claude Code was not found. */
  installed?: string;
  /** The latest version on `channel`; absent when the check failed. */
  latest?: string;
  channel: string;
  install: InstallMethod;
  /** The executable the check ran, when it could be resolved. */
  executable?: string;
  /** `autoUpdates` of ~/.claude.json; absent when the file does not say. */
  autoUpdates?: boolean;
  /** Entries newer than `installed` up to `latest`, newest first; absent when there is no update or the changelog failed. */
  changelog?: ChangelogEntry[];
  /** Set when an update is available but the changelog could not be read. */
  changelogError?: string;
  /** Why the latest version is unknown. */
  error?: string;
  /** Epoch ms of the check. */
  checkedAt: number;
}

export const PACKAGE = '@anthropic-ai/claude-code';
export const DIST_TAGS_URL = `https://registry.npmjs.org/-/package/${PACKAGE}/dist-tags`;
export const CHANGELOG_RAW_URL = 'https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md';
export const CHANGELOG_PAGE_URL = 'https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md';
/** How long a check stays fresh, and how often the extension checks in the background. */
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** The first `x.y.z` in a text, as `claude --version` prints it (`2.1.334 (Claude Code)`). */
export function parseVersion(text: string | undefined): string | undefined {
  return /(\d+)\.(\d+)\.(\d+)/.exec(text ?? '')?.[0];
}

/** Numeric order of two `x.y.z` versions: negative, zero or positive. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export const updateAvailable = (s: Pick<ClaudeStatus, 'installed' | 'latest'>): boolean =>
  !!s.installed && !!s.latest && compareVersions(s.latest, s.installed) > 0;

/** The changelog entries with `installed < version <= latest`, newest first. */
export function sliceChangelog(markdown: string, installed: string, latest: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let current: { version: string; lines: string[] } | undefined;
  const flush = () => {
    if (current) entries.push({ version: current.version, markdown: current.lines.join('\n').trim() });
  };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+\[?v?(\d+\.\d+\.\d+)\]?/.exec(line);
    if (heading) {
      flush();
      current = { version: heading[1], lines: [] };
    } else if (/^#\s/.test(line)) {
      flush();
      current = undefined;
    } else if (current) current.lines.push(line);
  }
  flush();
  return entries
    .filter(e => compareVersions(e.version, installed) > 0 && compareVersions(e.version, latest) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** How Claude Code was installed, from the path of its executable. */
export function detectInstall(executable: string | undefined, home = os.homedir()): InstallMethod {
  if (!executable) return 'unknown';
  const p = executable.replace(/\\/g, '/').toLowerCase();
  const h = home.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
  if (p.startsWith(`${h}/.local/bin/`) || p.startsWith(`${h}/.claude/local/`) || p.includes('/.local/share/claude/')) return 'native';
  if (p.includes('/node_modules/') || p.includes('/npm/') || /\.(cmd|ps1)$/.test(p)) return 'npm';
  return 'unknown';
}

/** The line that updates Claude Code; `claude update` when the install method is unknown, since Claude knows best. */
export function updateCommand(install: InstallMethod): string {
  return install === 'npm' ? `npm install -g ${PACKAGE}@latest` : 'claude update';
}

/** `autoUpdatesChannel` of the global settings.json; `latest` when unset or unreadable. */
export function readChannel(settingsText: string | undefined): string {
  try {
    const v = (parse(settingsText ?? '') as { autoUpdatesChannel?: unknown } | undefined)?.autoUpdatesChannel;
    return typeof v === 'string' && /^[a-z][\w-]*$/i.test(v) ? v : 'latest';
  } catch {
    return 'latest';
  }
}

/** `autoUpdates` of ~/.claude.json; undefined when the file is missing, malformed or does not say. */
export function readAutoUpdates(claudeJsonText: string | undefined): boolean | undefined {
  try {
    const v = (parse(claudeJsonText ?? '') as { autoUpdates?: unknown } | undefined)?.autoUpdates;
    return typeof v === 'boolean' ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Terminals that may be running Claude: the ones the harness opens for sessions, and ones named after the process. */
export function isClaudeTerminal(name: string): boolean {
  return /^Claude( \(\d+\))?$/.test(name) || /^(Analyze|Continue|Remote): /.test(name) || /^claude(\.exe)?$/i.test(name.trim());
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface CheckIO {
  run: (command: string, args: string[], options?: { shell?: boolean }) => Promise<RunResult>;
  fetchText: (url: string) => Promise<string>;
  readFile: (file: string) => string | undefined;
  platform: NodeJS.Platform;
  home: string;
  now: () => number;
}

async function installedVersion(io: CheckIO): Promise<string | undefined> {
  const r = await io.run('claude', ['--version']);
  const v = r.code === 0 ? parseVersion(r.stdout) : undefined;
  if (v || io.platform !== 'win32') return v;
  // An npm install on Windows exposes claude.cmd, which execFile cannot start without a shell.
  const cmd = await io.run('claude.cmd', ['--version'], { shell: true });
  return cmd.code === 0 ? parseVersion(cmd.stdout) : undefined;
}

async function resolveExecutable(io: CheckIO): Promise<string | undefined> {
  const r = io.platform === 'win32' ? await io.run('where', ['claude']) : await io.run('sh', ['-c', 'command -v claude']);
  return r.code === 0 ? r.stdout.split(/\r?\n/).map(l => l.trim()).find(Boolean) : undefined;
}

/** Reads the installed version, the latest on the channel and, when they differ, the changelog in between. */
export async function checkClaude(io: CheckIO): Promise<ClaudeStatus> {
  const channel = readChannel(io.readFile(path.join(io.home, '.claude', 'settings.json')));
  const autoUpdates = readAutoUpdates(io.readFile(path.join(io.home, '.claude.json')));
  const [installed, executable] = await Promise.all([installedVersion(io), resolveExecutable(io)]);
  const status: ClaudeStatus = { installed, channel, install: detectInstall(executable, io.home), executable, autoUpdates, checkedAt: io.now() };
  try {
    const tags = JSON.parse(await io.fetchText(DIST_TAGS_URL)) as Record<string, unknown>;
    const latest = tags[channel];
    if (typeof latest !== 'string' || !parseVersion(latest)) throw new Error(`The npm registry has no "${channel}" channel.`);
    status.latest = latest;
  } catch (e) {
    status.error = (e as Error).message || 'Could not check for updates.';
    return status;
  }
  if (updateAvailable(status)) {
    try {
      const entries = sliceChangelog(await io.fetchText(CHANGELOG_RAW_URL), status.installed!, status.latest!);
      if (entries.length) status.changelog = entries;
      else status.changelogError = 'The changelog has no entries for these versions.';
    } catch (e) {
      status.changelogError = (e as Error).message || 'Could not read the changelog.';
    }
  }
  return status;
}

/** A GET over HTTPS with a timeout, following up to 3 redirects. */
export function httpsGetText(url: string, timeout = 10000, redirects = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'claude-harness', Accept: '*/*' }, timeout }, res => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume();
        httpsGetText(new URL(res.headers.location, url).toString(), timeout, redirects - 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`${new URL(url).host} answered ${status}.`));
        return;
      }
      res.setEncoding('utf8');
      let body = '';
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve(body));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`${new URL(url).host} did not answer in ${timeout / 1000} s.`)));
    req.on('error', reject);
  });
}

export const readFileOrUndefined = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** Whether a check found a version worth a notification: newer, not yet notified, and notifications on. */
export function shouldNotify(status: ClaudeStatus, notified: string | undefined, enabled: boolean): boolean {
  return enabled && updateAvailable(status) && status.latest !== notified;
}

/** Whether a cached status is still fresh. */
export const isFresh = (status: ClaudeStatus | undefined, now: number): status is ClaudeStatus =>
  !!status && now - status.checkedAt < CHECK_INTERVAL_MS && now >= status.checkedAt;

export interface StatusStore {
  get(): ClaudeStatus | undefined;
  set(status: ClaudeStatus | undefined): PromiseLike<void> | void;
}

/** The last check, kept in a store: a fresh one is reused, `force` checks again, and two callers at once share one check. */
export class StatusCache {
  private running: Promise<ClaudeStatus> | undefined;

  constructor(
    private readonly store: StatusStore,
    private readonly checker: () => Promise<ClaudeStatus>,
    private readonly now: () => number = Date.now
  ) {}

  cached(): ClaudeStatus | undefined {
    return this.store.get();
  }

  get(force = false): Promise<ClaudeStatus> {
    const cached = this.store.get();
    if (!force && isFresh(cached, this.now())) return Promise.resolve(cached);
    this.running ??= this.checker()
      .then(async s => {
        await this.store.set(s);
        return s;
      })
      .finally(() => (this.running = undefined));
    return this.running;
  }

  async clear(): Promise<void> {
    await this.store.set(undefined);
  }
}
