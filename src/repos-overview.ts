import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { applyEdits, modify, parse as parseJsonc } from 'jsonc-parser';
import { Asset, ScopeView, claudeMdText, installsFor, otherProjects } from './harness';
import { CheckResult, run } from './standard';

const readJson = (file: string): Record<string, unknown> => {
  try {
    const value = parseJsonc(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

export interface GuardInfo {
  dir: string;
  dirty: string[];
  sessionMinutes?: number;
  worktrees: string[];
}

export const projectSlug = (dir: string) => path.resolve(dir).replace(/[^A-Za-z0-9]/g, '-');

export function lastSessionAt(dir: string, home = os.homedir()): number | undefined {
  const steps = lastSessionSteps(dir, home);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** `lastSessionAt`, yielding after every few hundred transcripts it reads, for a caller that gives the event loop a turn between them. */
export function* lastSessionSteps(dir: string, home = os.homedir()): Generator<void, number | undefined> {
  const folder = path.join(home, '.claude', 'projects', projectSlug(dir));
  let newest = 0;
  try {
    let n = 0;
    for (const f of fs.readdirSync(folder)) {
      if (!f.endsWith('.jsonl')) continue;
      newest = Math.max(newest, fs.statSync(path.join(folder, f)).mtimeMs);
      if (++n % 400 === 0) yield;
    }
  } catch {
    return undefined;
  }
  return newest || undefined;
}

export function lastSession(dir: string, home = os.homedir()): number | undefined {
  const newest = lastSessionAt(dir, home);
  return newest ? (Date.now() - newest) / 60000 : undefined;
}

export async function guardInfo(dir: string, busyMinutes = 10): Promise<GuardInfo> {
  const status = await run('git', ['--no-optional-locks', 'status', '--porcelain', '--', 'CLAUDE.md', 'CLAUDE.local.md', '.claude'], dir, 20000);
  const dirty = status.code === 0 ? status.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean) : [];
  const minutes = lastSession(dir);
  let worktrees: string[] = [];
  try {
    worktrees = fs.readdirSync(path.join(dir, '.claude', 'worktrees')).filter(n => !n.startsWith('.'));
  } catch {
    worktrees = [];
  }
  return { dir, dirty, sessionMinutes: minutes !== undefined && minutes < busyMinutes ? minutes : undefined, worktrees };
}

export const guardReasons = (g: GuardInfo): string[] =>
  [
    g.dirty.length ? `${g.dirty.length} uncommitted harness ${g.dirty.length === 1 ? 'file' : 'files'}` : '',
    g.sessionMinutes !== undefined ? `Claude session active ${Math.round(g.sessionMinutes)} min ago` : '',
    g.worktrees.length ? `${g.worktrees.length} stale .claude/worktrees ${g.worktrees.length === 1 ? 'copy' : 'copies'}` : '',
  ].filter(Boolean);

export interface RepoOverviewRow {
  id: string;
  label: string;
  path: string;
  layout?: string;
  lines: number;
  emDashes?: number;
  check?: { fail: number; review: number; kind: string };
  checkState: string;
  plugins: string[];
  hookCopies: number;
  copies: number;
}

export function repoOverviewRow(view: ScopeView, check: { state: string; result?: CheckResult }): RepoOverviewRow {
  const text = claudeMdText(view.path, false);
  const items = (kind: string) => view.categories.find(c => c.kind === kind)?.items ?? [];
  const enabled = ['settings.json', 'settings.local.json'].flatMap(f =>
    Object.entries((readJson(path.join(view.path, '.claude', f)).enabledPlugins ?? {}) as Record<string, boolean>)
      .filter(([, v]) => v === true)
      .map(([k]) => k)
  );
  const copied = (a: Asset) => !!a.copies?.length;
  const result = check.result;
  return {
    id: view.id,
    label: view.label,
    path: view.path,
    layout: result?.layout,
    lines: text === undefined ? 0 : text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0),
    emDashes: result?.metrics?.emDashes,
    check: result ? { fail: result.fail, review: result.review, kind: result.kind } : undefined,
    checkState: check.state,
    plugins: [...new Set(enabled)].sort(),
    hookCopies: items('hook').filter(a => a.kind === 'hookScript' && copied(a)).length,
    copies: [...items('skill'), ...items('agent')].filter(copied).length,
  };
}

export interface MarketPlugin {
  name: string;
  key: string;
  installed?: string;
  source?: string;
  ahead: boolean;
  enabled: boolean;
  /** What the catalog or the plugin's manifest says it does. */
  description?: string;
  /** The plugin's folder inside the marketplace. */
  dir?: string;
  /** The project paths of installs that do not count here (another repo's project or local install). */
  elsewhere?: string[];
  /** What the plugin is made of, read from its folder; absent when no copy of it is on disk (a git or npm source not installed). */
  contains?: PluginParts;
}

/** The components of a plugin folder, by name. */
export interface PluginParts {
  skills: string[];
  agents: string[];
  commands: string[];
  mcp: string[];
  hooks: boolean;
  lsp: string[];
  outputStyles: string[];
}

const listDir = (dir: string): fs.Dirent[] => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** Reads the components of a plugin folder: skills/<name>/SKILL.md, agents/*.md, commands/**\/*.md (named a:b), .mcp.json or the manifest's servers, and hooks. */
export function pluginParts(dir: string): PluginParts | undefined {
  if (!dir || !fs.existsSync(dir)) return undefined;
  const manifest = readJson(path.join(dir, '.claude-plugin', 'plugin.json'));
  const skills = listDir(path.join(dir, 'skills'))
    .filter(e => e.isDirectory() && fs.existsSync(path.join(dir, 'skills', e.name, 'SKILL.md')))
    .map(e => e.name);
  const agents = listDir(path.join(dir, 'agents'))
    .filter(e => e.isFile() && e.name.endsWith('.md'))
    .map(e => e.name.slice(0, -3));
  const commands: string[] = [];
  const walk = (sub: string, prefix: string) => {
    for (const e of listDir(sub)) {
      if (e.isDirectory()) walk(path.join(sub, e.name), `${prefix}${e.name}:`);
      else if (e.isFile() && e.name.endsWith('.md')) commands.push(`${prefix}${e.name.slice(0, -3)}`);
    }
  };
  walk(path.join(dir, 'commands'), '');
  const mcpFile = readJson(path.join(dir, '.mcp.json'));
  const servers = (mcpFile.mcpServers ?? mcpFile) as Record<string, unknown>;
  const inManifest = manifest.mcpServers && typeof manifest.mcpServers === 'object' ? Object.keys(manifest.mcpServers) : [];
  const mcp = [...new Set([...Object.keys(servers), ...inManifest])];
  const hooks = fs.existsSync(path.join(dir, 'hooks', 'hooks.json')) || !!manifest.hooks;
  const byName = (list: string[]) => list.sort((a, b) => a.localeCompare(b));
  // LSP servers: .lsp.json or the manifest's lspServers (an object, or a path to a JSON file).
  const lspDeclared = manifest.lspServers;
  const lspFile = readJson(path.join(dir, typeof lspDeclared === 'string' ? lspDeclared : '.lsp.json'));
  const lsp = [...new Set([...Object.keys((lspFile.lspServers ?? lspFile) as Record<string, unknown>), ...(lspDeclared && typeof lspDeclared === 'object' ? Object.keys(lspDeclared) : [])])];
  const outputStyles = listDir(path.join(dir, 'output-styles'))
    .filter(e => e.isFile() && e.name.endsWith('.md'))
    .map(e => e.name.slice(0, -3));
  return { skills: byName(skills), agents: byName(agents), commands: byName(commands), mcp: byName(mcp), hooks, lsp: byName(lsp), outputStyles: byName(outputStyles) };
}

export interface MarketHealth {
  name: string;
  source: string;
  kind: string;
  location: string;
  plugins: MarketPlugin[];
}

export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/, '').split(/[.+-]/).map(x => (/^\d+$/.test(x) ? Number(x) : x));
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p, q] = [x[i] ?? 0, y[i] ?? 0];
    if (p === q) continue;
    if (typeof p === 'number' && typeof q === 'number') return p - q;
    return String(p).localeCompare(String(q));
  }
  return 0;
}

/** `repo`: the open repo, whose project and local installs count as installed; without it only user installs count. */
export function marketplaceHealth(root: string, repo?: string): MarketHealth[] {
  type Market = { source?: { source?: string; repo?: string; path?: string; url?: string }; installLocation?: string };
  const markets = readJson(path.join(root, 'plugins', 'known_marketplaces.json')) as Record<string, Market>;
  const installed = (readJson(path.join(root, 'plugins', 'installed_plugins.json')).plugins ?? {}) as Record<string, Array<{ scope?: string; version?: string }>>;
  const enabled = (readJson(path.join(root, 'settings.json')).enabledPlugins ?? {}) as Record<string, boolean>;
  return Object.entries(markets)
    .map(([name, m]) => {
      const location = m.installLocation ?? m.source?.path ?? '';
      const kind = m.source?.source ?? 'unknown';
      const source = m.source?.repo ?? m.source?.path ?? m.source?.url ?? location;
      const catalog = (readJson(path.join(location, '.claude-plugin', 'marketplace.json')).plugins ?? []) as { name?: string; source?: unknown; version?: string; description?: string }[];
      const keys = new Set([...catalog.filter(p => p.name).map(p => `${p.name}@${name}`), ...Object.keys(installed).filter(k => k.endsWith(`@${name}`))]);
      const plugins = [...keys]
        .map(key => {
          const plugin = key.slice(0, key.lastIndexOf('@'));
          const entry = catalog.find(p => p.name === plugin);
          const dir = entry && typeof entry.source === 'string' ? path.resolve(location, entry.source) : path.join(location, plugin);
          const manifest = readJson(path.join(dir, '.claude-plugin', 'plugin.json'));
          const sourceVersion = entry?.version ?? (manifest.version as string | undefined);
          const here = installsFor(root, key, repo);
          const installedVersion = (here.find(e => (e.scope ?? 'user') === 'user') ?? here[0])?.version;
          const elsewhere = otherProjects(root, key, repo);
          // The marketplace's copy first; a plugin from a git or npm source is on disk only once installed.
          const installPath = here.find(e => e.installPath && fs.existsSync(e.installPath))?.installPath;
          const contains = pluginParts(dir) ?? (installPath ? pluginParts(installPath) : undefined);
          return {
            name: plugin,
            key,
            installed: installedVersion,
            source: sourceVersion,
            ahead: !!(installedVersion && sourceVersion && compareVersions(sourceVersion, installedVersion) > 0),
            enabled: enabled[key] === true,
            description: entry?.description ?? (manifest.description as string | undefined),
            dir,
            ...(elsewhere.length ? { elsewhere } : {}),
            ...(contains ? { contains } : {}),
          };
        })
        .sort((a, b) => Number(b.ahead) - Number(a.ahead) || a.name.localeCompare(b.name));
      return { name, source, kind, location, plugins };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface FileEdit {
  file: string;
  before: string;
  after: string;
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

export function renameInSettings(file: string, from: string, to: string): FileEdit | undefined {
  if (!fs.existsSync(file)) return undefined;
  const before = fs.readFileSync(file, 'utf8');
  const data = readJson(file);
  const fmt = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: eolOf(before) } };
  let text = before;
  const plugins = (data.enabledPlugins ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(plugins)) {
    if (!key.endsWith(`@${from}`)) continue;
    const next = `${key.slice(0, -from.length)}${to}`;
    text = applyEdits(text, modify(text, ['enabledPlugins', key], undefined, fmt));
    text = applyEdits(text, modify(text, ['enabledPlugins', next], value, fmt));
  }
  const markets = (data.extraKnownMarketplaces ?? {}) as Record<string, unknown>;
  if (from in markets) {
    text = applyEdits(text, modify(text, ['extraKnownMarketplaces', from], undefined, fmt));
    text = applyEdits(text, modify(text, ['extraKnownMarketplaces', to], markets[from], fmt));
  }
  return text === before ? undefined : { file, before, after: text };
}

export function renameCatalog(location: string, to: string): FileEdit | undefined {
  const file = path.join(location, '.claude-plugin', 'marketplace.json');
  if (!fs.existsSync(file)) return undefined;
  const before = fs.readFileSync(file, 'utf8');
  const after = applyEdits(before, modify(before, ['name'], to, { formattingOptions: { insertSpaces: true, tabSize: 2, eol: eolOf(before) } }));
  return after === before ? undefined : { file, before, after };
}

export function renameCommands(market: MarketHealth, to: string): string[] {
  const installed = market.plugins.filter(p => p.installed).map(p => p.name);
  return [`claude plugin marketplace remove ${market.name}`, `claude plugin marketplace add "${market.location}"`, ...installed.map(p => `claude plugin install ${p}@${to} --scope user`)];
}

/** Where a marketplace's source opens: a web page for GitHub, git and URL sources, a folder for a directory or file source. */
export function marketSourceTarget(m: Pick<MarketHealth, 'kind' | 'source' | 'location'>): { url: string } | { folder: string } | undefined {
  const s = String(m.source || '').trim();
  if (m.kind === 'github' && /^[\w.-]+\/[\w.-]+$/.test(s)) return { url: `https://github.com/${s}` };
  if (m.kind === 'git' || m.kind === 'url') {
    const ssh = /^git@([^:]+):(.+?)(\.git)?$/.exec(s);
    if (ssh) return { url: `https://${ssh[1]}/${ssh[2]}` };
    if (/^https?:\/\//.test(s)) return { url: s.replace(/\.git$/, '') };
    return undefined;
  }
  if (m.kind === 'directory' || m.kind === 'file') return { folder: m.kind === 'file' ? path.dirname(s || m.location) : s || m.location };
  return undefined;
}

export type InstallScope = 'user' | 'project' | 'local';

/** The arguments of `claude plugin install|uninstall` for a plugin in a scope. */
export function pluginCommand(verb: 'install' | 'uninstall', key: string, scope: InstallScope): string {
  return `plugin ${verb} ${key} --scope ${scope}`;
}

/** The scope an uninstall acts on: the install's own record, `project` when a repo install has none recorded. */
export function uninstallScope(installs: { scope?: string }[], inRepo: boolean): InstallScope {
  if (!inRepo) return 'user';
  const s = installs.map(e => e.scope).find(x => x === 'local' || x === 'project');
  return (s as InstallScope | undefined) ?? 'project';
}

export type MarketSourceKind = 'github' | 'git' | 'folder';

/** The `claude plugin marketplace add` arguments, or undefined when nothing was given. A folder is quoted. */
export function marketplaceAddCommand(kind: MarketSourceKind, value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  return `plugin marketplace add ${kind === 'folder' ? `"${v}"` : v}`;
}
