import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { applyEdits, modify, parse as parseJsonc, parseTree, type ParseError } from 'jsonc-parser';
import { isSeq, parse as parseYaml, parseDocument, stringify as stringifyYaml, YAMLSeq } from 'yaml';
import { SkillOrigin, originsOf } from './skill-lock';
import { specIssues } from './skill-spec';

export type Kind =
  | 'memory'
  | 'rule'
  | 'agent'
  | 'skill'
  | 'command'
  | 'outputStyle'
  | 'workflow'
  | 'hook'
  | 'hookScript'
  | 'mod'
  | 'mcp'
  | 'plugin'
  | 'settings';

export interface KindInfo {
  kind: Kind;
  label: string;
  icon: string;
  creatable: boolean;
  markdown: boolean;
  fields: string[];
}

export const KINDS: KindInfo[] = [
  { kind: 'memory', label: 'Memory', icon: 'note', creatable: false, markdown: true, fields: [] },
  { kind: 'rule', label: 'Rules', icon: 'law', creatable: true, markdown: true, fields: ['paths'] },
  {
    kind: 'agent',
    label: 'Agents',
    icon: 'hubot',
    creatable: true,
    markdown: true,
    fields: ['name', 'description', 'tools', 'disallowedTools', 'model', 'effort', 'permissionMode', 'skills', 'mcpServers', 'memory', 'isolation', 'color'],
  },
  {
    kind: 'skill',
    label: 'Skills',
    icon: 'mortar-board',
    creatable: true,
    markdown: true,
    fields: ['name', 'description', 'argument-hint', 'allowed-tools', 'model', 'effort', 'context', 'agent', 'disable-model-invocation', 'user-invocable'],
  },
  {
    kind: 'command',
    label: 'Commands',
    icon: 'terminal',
    creatable: true,
    markdown: true,
    fields: ['description', 'argument-hint', 'allowed-tools', 'model', 'disable-model-invocation'],
  },
  { kind: 'outputStyle', label: 'Output Styles', icon: 'symbol-color', creatable: true, markdown: true, fields: ['name', 'description', 'keep-coding-instructions'] },
  { kind: 'workflow', label: 'Workflows', icon: 'type-hierarchy', creatable: true, markdown: false, fields: [] },
  { kind: 'hook', label: 'Hooks', icon: 'zap', creatable: false, markdown: false, fields: [] },
  { kind: 'mod', label: 'Mods', icon: 'beaker', creatable: false, markdown: false, fields: [] },
  { kind: 'mcp', label: 'MCP Servers', icon: 'server', creatable: false, markdown: false, fields: [] },
  { kind: 'plugin', label: 'Plugins', icon: 'extensions', creatable: false, markdown: false, fields: [] },
  { kind: 'settings', label: 'Settings', icon: 'settings-gear', creatable: false, markdown: false, fields: [] },
];

export const kindInfo = (kind: Kind): KindInfo => KINDS.find(k => k.kind === kind)!;

export interface Asset {
  id: string;
  scope: string;
  kind: Kind;
  name: string;
  description: string;
  file: string;
  dir?: string;
  files?: string[];
  enabled?: boolean;
  jsonPath?: (string | number)[];
  mtime: number;
  source?: McpSource;
  about?: string;
  target?: string;
  status?: string;
  offIn?: number;
  folders?: number;
  version?: string;
  copies?: Copy[];
  meta?: AssetMeta;
  /** An installed plugin's parts that have no list of their own in the panel: its LSP servers and output styles. */
  pluginExtras?: { lsp: string[]; outputStyles: string[] };
  /** A skill an MCP server serves: read-only, with its text fetched from the server (`uri` is its SKILL.md). */
  remote?: { server: string; serverName: string; uri: string };
  /** Where a symlinked skill folder points. */
  link?: string;
  /** A global skill installed from a distributor: its entry in the skills CLI's lock file. */
  origin?: SkillOrigin;
  /** Cowork items: who provides it (the marketplace of a synced plugin, the source of a synced skill). */
  owner?: string;
  /** Output styles: whether the settings file of its scope names it as `outputStyle`. */
  active?: boolean;
  /** A skill pulled from Cowork: the synced folder it was copied from and whether the copy still matches it. */
  coworkOrigin?: { item: string; from: string; state: 'same' | 'differs' | 'gone' };
  /** Names the body mentions as code spans or slash commands, and the agents and skills its frontmatter names. */
  refs?: string[];
  /** Lines of the file body, for the sidebar byline of memory, rules, output styles and hook scripts. */
  lines?: number;
  /** An AGENTS.md of a repo: whether Claude Code loads it under the Project instructions setting. */
  load?: AgentsLoad;
  /** A skill that sits in the skills CLI's `.agents/skills` folder: who loads it from there. */
  agents?: AgentsInfo;
  /** A skill's `agents/openai.yaml` (Codex). */
  codex?: CodexInfo;
  /** What breaks the Agent Skills spec in a skill's frontmatter (agentskills.io/specification). */
  spec?: string[];
}

/** An item a plugin ships: the installed copy is overwritten on update, so it is read-only. */
export const isPluginCopy = (a: Pick<Asset, 'scope' | 'source'>): boolean => a.source === 'plugin' || a.scope.startsWith('plugin:');

/** Frontmatter facts the type pages filter on. */
export interface AssetMeta {
  tools?: string[];
  model?: string;
  color?: string;
  paths?: string[];
  manual?: boolean;
  gated?: boolean;
}

export interface Copy {
  id: string;
  scope: string;
  label: string;
  file: string;
  same: boolean;
  near?: boolean;
}

export type McpSource = 'user' | 'local' | 'project' | 'claude.ai' | 'plugin';

export interface Category extends KindInfo {
  items: Asset[];
}

export interface HarnessScope {
  id: string;
  label: string;
  base: string;
  root: string;
  memory: string[];
  mcpFile: string;
  userConfig: string;
  installedPlugins: boolean;
  /** A repo scope: the Claude folder whose plugins/installed_plugins.json lists its project and local installs. */
  registry?: string;
}

export interface ScopeView {
  id: string;
  label: string;
  path: string;
  local?: boolean;
  lastUsed?: number;
  categories: Category[];
  /** A repo: the skills its skills-lock.json lists that are missing on disk. */
  lockMissing?: string[];
  /** Only on the Cowork scope: what Claude.ai brings, read-only, and what is not on disk. */
  cowork?: CoworkInfo;
}

/** The facts the Cowork views show beside the items. */
export interface CoworkInfo {
  /** Why the scope is empty; absent when something is synced. */
  empty?: string;
  /** The claude.ai page that manages the items. */
  settingsUrl: string;
}

/** The Cowork scope: what the Cowork harness brings to this PC (synced skills, synced org plugins, claude.ai connectors). Always read-only. */
export const COWORK_ID = 'cowork';
// The claude.ai pages that manage Cowork items; each verified on a fresh load (the old /settings/capabilities landed on Settings > General).
export const COWORK_URL_SKILLS = 'https://claude.ai/new#customize/skills/yours';
export const COWORK_URL_PLUGINS = 'https://claude.ai/new#customize/plugins/yours';
export const COWORK_URL_CONNECTORS = 'https://claude.ai/new#customize/connectors/yours';
export const COWORK_URL_CAPABILITIES = 'https://claude.ai/new#settings/capabilities';
export const COWORK_SETTINGS_URL = COWORK_URL_CAPABILITIES;
export const COWORK_MANAGED = 'Managed by Claude.ai';
export const isCoworkAsset = (a: Pick<Asset, 'scope'>): boolean => a.scope === COWORK_ID;

/** Why a Cowork item or scope cannot be changed here, or undefined for any other scope. */
export const coworkBlock = (scope: string, what = 'changed'): string | undefined =>
  scope === COWORK_ID ? `${COWORK_MANAGED}: Claude.ai overwrites it on every sync, so it cannot be ${what} here. Change it on claude.ai.` : undefined;

/** A file under the folders Claude.ai syncs into a Claude folder (skills/synced, plugins/synced). */
export function isSyncedPath(root: string, file: string): boolean {
  const f = path.resolve(file).toLowerCase();
  return ['skills', 'plugins'].some(d => {
    const s = path.resolve(root, d, 'synced').toLowerCase();
    return f === s || f.startsWith(s + path.sep);
  });
}

export const globalScope = (root?: string): HarnessScope => {
  const dir = root && root.trim() ? root : path.join(os.homedir(), '.claude');
  const userConfig = path.join(os.homedir(), '.claude.json');
  return { id: 'global', label: 'Global', base: dir, root: dir, memory: ['CLAUDE.md'], mcpFile: userConfig, userConfig, installedPlugins: true };
};

export const repoScope = (dir: string, userConfig = path.join(os.homedir(), '.claude.json'), registry?: string): HarnessScope => ({
  id: `repo:${dir}`,
  label: path.basename(dir),
  base: dir,
  root: path.join(dir, '.claude'),
  memory: ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', 'AGENTS.md'],
  mcpFile: path.join(dir, '.mcp.json'),
  userConfig,
  installedPlugins: false,
  registry,
});

type ServerConfig = { type?: string; command?: string; url?: string; args?: string[] };
const serverTarget = (server: ServerConfig) => `${server.type ?? 'stdio'} · ${server.url ?? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')}`;
const samePath = (a: string, b: string) => {
  const norm = (p: string) => path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

/** One record of plugins/installed_plugins.json. */
export type PluginInstall = { scope?: string; projectPath?: string; version?: string; installPath?: string; lastUpdated?: string };

const installsOf = (root: string, key: string): PluginInstall[] => {
  const list = (readJson(path.join(root, 'plugins', 'installed_plugins.json')).plugins as Record<string, unknown> | undefined)?.[key];
  return Array.isArray(list) ? (list as PluginInstall[]) : [];
};
const isUser = (e: PluginInstall) => (e.scope ?? 'user') === 'user';
const appliesTo = (e: PluginInstall, repo?: string) => isUser(e) || (!!repo && !!e.projectPath && samePath(e.projectPath, repo));

/** The installs of a plugin that count in a scope: user installs, plus project and local installs of `repo` when given. */
export function installsFor(root: string, key: string, repo?: string): PluginInstall[] {
  return installsOf(root, key).filter(e => appliesTo(e, repo));
}

/** The project paths of the installs that do not count in the scope; "unknown" for an entry without a project path. */
export function otherProjects(root: string, key: string, repo?: string): string[] {
  return [...new Set(installsOf(root, key).filter(e => !appliesTo(e, repo)).map(e => e.projectPath || 'unknown'))];
}

export const projectKey = (projects: Record<string, unknown>, dir: string): string | undefined => Object.keys(projects).find(k => samePath(k, dir));

type ProjectEntry = { disabledMcpServers?: string[]; disabledMcpjsonServers?: string[]; enabledMcpjsonServers?: string[] };

export function applyMcpState(views: ScopeView[], userConfig: string): void {
  const projects = (readJson(userConfig).projects ?? {}) as Record<string, ProjectEntry>;
  const entries = Object.values(projects);
  for (const view of views) {
    const servers = view.categories.find(c => c.kind === 'mcp')?.items ?? [];
    const entry = view.id === 'global' ? undefined : projects[projectKey(projects, view.path) ?? ''];
    for (const a of servers) {
      if (view.id === 'global') {
        a.offIn = entries.filter(p => (p.disabledMcpServers ?? []).includes(a.name)).length;
        a.folders = entries.length;
        a.enabled = a.offIn === 0;
      } else {
        const list = a.source === 'project' ? entry?.disabledMcpjsonServers : entry?.disabledMcpServers;
        a.enabled = !(list ?? []).includes(a.name);
      }
    }
  }
}

export function setMcpEnabled(userConfig: string, asset: Asset, repoDir: string | undefined, enabled: boolean): void {
  let text = readText(userConfig);
  const projects = (readJson(userConfig).projects ?? {}) as Record<string, ProjectEntry>;
  const set = (key: string, field: keyof ProjectEntry, change: (list: string[]) => string[]) => {
    const current = projects[key]?.[field] ?? [];
    const next = change(current);
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    text = applyEdits(text, modify(text, ['projects', key, field], next, { formattingOptions: { insertSpaces: true, tabSize: 2 } }));
  };
  const without = (list: string[]) => list.filter(n => n !== asset.name);
  const withName = (list: string[]) => (list.includes(asset.name) ? list : [...list, asset.name]);
  if (!repoDir) {
    for (const key of Object.keys(projects)) set(key, 'disabledMcpServers', enabled ? without : withName);
  } else {
    const key = projectKey(projects, repoDir) ?? repoDir.replace(/\\/g, '/');
    if (asset.source === 'project') {
      set(key, 'disabledMcpjsonServers', enabled ? without : withName);
      if (enabled) set(key, 'enabledMcpjsonServers', withName);
    } else set(key, 'disabledMcpServers', enabled ? without : withName);
  }
  fs.writeFileSync(userConfig, text, 'utf8');
}

export function pluginDescription(root: string, plugin: string): string {
  const candidates: string[] = [];
  const synced = path.join(root, 'plugins', 'synced');
  for (const org of safeDirs(synced)) candidates.push(path.join(synced, org, plugin, '.claude-plugin', 'plugin.json'));
  const cache = path.join(root, 'plugins', 'cache');
  for (const market of safeDirs(cache)) for (const version of safeDirs(path.join(cache, market, plugin))) candidates.push(path.join(cache, market, plugin, version, '.claude-plugin', 'plugin.json'));
  for (const file of candidates) {
    const description = readJson(file).description;
    if (typeof description === 'string' && description) return description;
  }
  return '';
}

export function pluginIsMod(root: string, key: string): boolean {
  const [plugin, market] = key.split('@');
  const installed = (readJson(path.join(root, 'plugins', 'installed_plugins.json')).plugins ?? {}) as Record<string, Array<{ installPath?: string }>>;
  const dirs = (installed[key] ?? []).map(e => e.installPath).filter((d): d is string => !!d);
  const cache = path.join(root, 'plugins', 'cache', market ?? '', plugin);
  if (!dirs.length && market) dirs.push(...safeDirs(cache).map(v => path.join(cache, v)));
  return dirs.some(dir => {
    const hooks = readJson(path.join(dir, '.claude-plugin', 'plugin.json')).hooks;
    const file = path.join(dir, typeof hooks === 'string' ? hooks : path.join('hooks', 'hooks.json'));
    return Array.isArray(readJson(file).modules);
  });
}

function safeDirs(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name);
  } catch {
    return [];
  }
}

const isInside = (child: string, parent: string) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

const realPath = (p: string) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
};

export function expandRepoFolders(folders: string[]): string[] {
  return folders.flatMap(folder => {
    try {
      const children = fs.readdirSync(folder, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.') && !SKIP_DIRS.has(d.name));
      return [folder, ...children.map(d => path.join(folder, d.name))];
    } catch {
      return [];
    }
  });
}

export function knownRepos(extra: string[], userConfig = path.join(os.homedir(), '.claude.json')): string[] {
  const projects = Object.keys((readJson(userConfig).projects ?? {}) as Record<string, unknown>);
  const seen = new Map<string, string>();
  const candidates = [...projects.map(p => ({ p, explicit: false })), ...extra.map(p => ({ p, explicit: true }))];
  for (const { p, explicit } of candidates) {
    const dir = path.resolve(p);
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
    if (seen.has(key) || path.relative(os.homedir(), dir) === '') continue;
    if (!explicit && isInside(realPath(dir), realPath(os.tmpdir()))) continue;
    if (!fs.existsSync(path.join(dir, '.claude')) && !fs.existsSync(path.join(dir, 'CLAUDE.md')) && !fs.existsSync(path.join(dir, 'AGENTS.md'))) continue;
    seen.set(key, dir.length > 2 && dir[1] === ':' ? dir[0].toUpperCase() + dir.slice(1) : dir);
  }
  return [...seen.values()].sort((a, b) => path.basename(a).localeCompare(path.basename(b)) || a.localeCompare(b));
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/;
const NAME = /^[a-z0-9][a-z0-9._-]*$/;
const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', '.venv']);

export interface MarkdownDoc {
  data: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
}

export function splitFrontmatter(text: string): { yaml: string | undefined; body: string } {
  const m = FRONTMATTER.exec(text);
  return m ? { yaml: m[1], body: text.slice(m[0].length) } : { yaml: undefined, body: text };
}

export function parseMarkdown(text: string): MarkdownDoc {
  const { yaml, body } = splitFrontmatter(text);
  let data: Record<string, unknown> = {};
  if (yaml !== undefined) {
    try {
      const parsed = parseYaml(yaml);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch {
      data = lenientYaml(yaml);
    }
  }
  return { data, body, hasFrontmatter: yaml !== undefined };
}

function lenientYaml(yaml: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  let key: string | undefined;
  for (const line of yaml.split(/\r?\n/)) {
    const top = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (top) {
      key = top[1];
      data[key] = /^[|>][-+]?$/.test(top[2].trim()) ? '' : top[2].trim();
      continue;
    }
    if (!key) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      const current = data[key];
      data[key] = [...(Array.isArray(current) ? current : []), item[1].trim()];
    } else if (line.trim()) {
      data[key] = `${data[key] ?? ''} ${line.trim()}`.trim();
    }
  }
  return data;
}

export function readMarkdown(file: string): MarkdownDoc {
  return parseMarkdown(readText(file));
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

export function serializeMarkdown(original: string, data: Record<string, unknown>, body: string): string {
  const eol = eolOf(original);
  const { yaml } = splitFrontmatter(original);
  const normalizedBody = body.replace(/\r\n/g, '\n');
  let out: string;
  if (yaml === undefined && Object.keys(data).length === 0) {
    out = normalizedBody;
  } else if (yaml !== undefined && JSON.stringify(parseMarkdown(original).data) === JSON.stringify(data)) {
    out = `---\n${yaml.replace(/\r\n/g, '\n')}\n---\n${normalizedBody}`;
  } else {
    const doc = parseDocument(yaml ?? '');
    let front = '';
    if (Object.keys(data).length && doc.errors.length) {
      front = stringifyYaml(data, { lineWidth: 0 }).replace(/\n$/, '');
    } else if (Object.keys(data).length) {
      const current = (doc.toJS() ?? {}) as Record<string, unknown>;
      for (const key of Object.keys(current)) if (!(key in data)) doc.delete(key);
      for (const [key, value] of Object.entries(data)) {
        if (JSON.stringify(current[key]) !== JSON.stringify(value)) doc.set(key, value);
      }
      front = doc.toString({ lineWidth: 0 }).replace(/\n$/, '');
    }
    out = `---\n${front}${front ? '\n' : ''}---\n${normalizedBody}`;
  }
  return eol === '\n' ? out : out.replace(/\n/g, eol);
}

export function setFrontmatterList(text: string, key: string, items: string[]): string {
  const m = FRONTMATTER.exec(text);
  if (!m) return text;
  const eol = eolOf(text);
  const doc = parseDocument(m[1].replace(/\r\n/g, '\n'));
  const node = doc.get(key, true);
  if (isSeq(node)) {
    const seq = doc.createNode(items) as YAMLSeq;
    seq.flow = node.flow;
    doc.set(key, seq);
  } else doc.set(key, items.join(', '));
  const front = `---\n${doc.toString({ lineWidth: 0 })}---\n`;
  return (eol === '\n' ? front : front.replace(/\n/g, eol)) + text.slice(m[0].length);
}

export function writeMarkdown(file: string, data: Record<string, unknown>, body: string): void {
  const original = fs.existsSync(file) ? readText(file) : '';
  fs.writeFileSync(file, serializeMarkdown(original, data, body), 'utf8');
}

export interface CliServer {
  name: string;
  target: string;
  status: string;
}

export function parseMcpList(output: string): CliServer[] {
  return output
    .split(/\r?\n/)
    .map(line => /^(.+?): (.*?) - \S (.+)$/u.exec(line.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map(m => ({ name: m[1], target: m[2].trim(), status: m[3].trim().replace(/\b([A-Z][A-Z0-9_]{2,}):\s+\1:\s*/g, '$1: ') }));
}

export const mcpToolPrefix = (server: string) => `mcp__${server.replace(/[^A-Za-z0-9_-]/g, '_')}__`;

export function readText(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

export function writeText(file: string, text: string): void {
  const original = fs.existsSync(file) ? readText(file) : '';
  const eol = eolOf(original);
  const normalized = text.replace(/\r\n/g, '\n');
  fs.writeFileSync(file, eol === '\n' ? normalized : normalized.replace(/\n/g, eol), 'utf8');
}

function readJson(file: string): Record<string, unknown> {
  try {
    const value = parseJsonc(readText(file));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

const oneLine = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const lineCount = (text: string) => (text.trim() ? text.replace(/\s+$/, '').split('\n').length : 0);
const mtimeOf = (file: string) => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

function listFiles(dir: string, filter: (name: string) => boolean, recursive: boolean, base = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (recursive && !SKIP_DIRS.has(entry.name)) out.push(...listFiles(path.join(dir, entry.name), filter, true, base));
    } else if (filter(entry.name)) {
      out.push(path.relative(base, path.join(dir, entry.name)));
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function versionOf(data: Record<string, unknown>): string | undefined {
  const meta = data.metadata && typeof data.metadata === 'object' ? (data.metadata as Record<string, unknown>) : {};
  const value = data.version ?? meta.version;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

const REF_TOKEN = /^\/?([a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)?)$/i;
const REF_PATH = /(?:^|[\\/])(skills|agents|commands)[\\/]([a-z0-9][a-z0-9_-]*)(?:\.md)?(?:[\\/]|$)/i;
const REF_CONTEXT = /\b(skill|agent|command|plugin|subagent)s?\b/i;

/**
 * Candidate names of skills, agents and commands a markdown file mentions; the panel resolves them against the
 * roster. A code span counts when it is hyphenated or plugin-qualified (`create-pptx`, `learn-loop-plugin:claude-learn`),
 * names a path into a skills, agents or commands folder, or is a single word on a line that says skill, agent,
 * command or plugin (so `status` in prose is not the cache-tax skill). Slash commands count as written.
 */
export function refsOf(body: string, data: Record<string, unknown> = {}): string[] | undefined {
  const found = new Set<string>();
  const add = (token: string) => {
    const m = REF_TOKEN.exec(token.trim());
    if (m && m[1].length > 2 && !/^\d/.test(m[1])) found.add(m[1].toLowerCase());
  };
  for (const line of body.split('\n'))
    for (const m of line.matchAll(/`([^`\n]{3,120})`/g)) {
      const span = m[1].trim();
      const path = REF_PATH.exec(span);
      if (path) found.add(path[2].toLowerCase());
      else if (/[-:]/.test(span) || /^\//.test(span) || REF_CONTEXT.test(line)) add(span);
    }
  for (const m of body.matchAll(/(?:^|[\s(])\/([a-z][a-z0-9-]*(?::[a-z0-9-]+)?)(?=[\s).,;:]|$)/gm)) add(m[1]);
  for (const key of ['skills', 'agent']) listOf(data[key]).forEach(add);
  return found.size ? [...found].slice(0, 120) : undefined;
}

export function metaOf(data: Record<string, unknown>): AssetMeta | undefined {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const list = (v: unknown) => (listOf(v).length ? listOf(v) : undefined);
  const meta: AssetMeta = {
    tools: list(data.tools ?? data['allowed-tools']),
    model: text(data.model),
    color: text(data.color),
    paths: list(data.paths),
    manual: data['disable-model-invocation'] === true || undefined,
    gated: data.gated === true || undefined,
  };
  const set = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined));
  return Object.keys(set).length ? set : undefined;
}

function markdownAssets(scope: HarnessScope, dir: string, kind: Kind, recursive: boolean, nameOf: (rel: string) => string): Asset[] {
  return listFiles(dir, n => n.toLowerCase().endsWith('.md'), recursive).map(rel => {
    const file = path.join(dir, rel);
    const name = nameOf(rel);
    const { data, body } = readMarkdown(file);
    return { id: `${scope.id}|${kind}:${name}`, scope: scope.id, kind, name, description: oneLine(data.description), version: versionOf(data), file, mtime: mtimeOf(file), meta: metaOf(data), refs: refsOf(body, data), lines: lineCount(body) };
  });
}

const COPYABLE = new Set<Kind>(['rule', 'agent', 'skill', 'command', 'outputStyle', 'workflow', 'hookScript']);

const loose = (text: string) => text.replace(/^\s*version\s*:.*$/gm, '').replace(/\s+/g, '');

// Each hash is kept with the size and modification time of every file it read: a refresh stats the files of each copy and
// reads only the ones that changed, instead of reading and hashing every copy again (0.6 s of a 1 s refresh with 46 repos).
// A file changed in the last 2 s keeps nothing: a rewrite of the same length within one tick of the clock has the same size
// and time, so its hash would read as unchanged (the racy-entry rule of git's index).
const hashCache = new Map<string, { sig: string; hash: string }>();
const MAX_HASHES = 5000;
const RACY_MS = 2000;

export function contentHash(asset: Asset, near = false): string {
  const rels = asset.dir ? [...(asset.files ?? [])].sort() : [];
  const key = `${near ? 'near' : 'same'}|${asset.dir ?? asset.file}`;
  let sig: string | undefined;
  let newest = 0;
  try {
    const files = asset.dir ? rels.map(rel => path.join(asset.dir!, ...rel.split('/'))) : [asset.file];
    const stats = files.map(f => fs.statSync(f));
    newest = Math.max(0, ...stats.map(st => st.mtimeMs));
    sig = `${rels.join('\0')}\n${stats.map(st => `${st.size}:${st.mtimeMs}`).join('|')}`;
  } catch {
    // A file that cannot be read is hashed below as before, and nothing is kept.
    sig = undefined;
  }
  const kept = sig === undefined ? undefined : hashCache.get(key);
  if (kept && kept.sig === sig) return kept.hash;
  const digest = hashOf(asset, near);
  if (sig !== undefined && Date.now() - newest >= RACY_MS) {
    if (hashCache.size >= MAX_HASHES) hashCache.clear();
    hashCache.set(key, { sig, hash: digest });
  } else hashCache.delete(key);
  return digest;
}

function hashOf(asset: Asset, near: boolean): string {
  const hash = crypto.createHash('sha256');
  const add = (file: string) => {
    const text = fs.readFileSync(file).toString('latin1').replace(/\r\n/g, '\n');
    hash.update(near ? loose(text) : text, 'latin1');
  };
  if (asset.dir) {
    for (const rel of [...(asset.files ?? [])].sort()) {
      hash.update(`\0${rel}\0`);
      add(path.join(asset.dir, ...rel.split('/')));
    }
  } else add(asset.file);
  return hash.digest('hex');
}

export function linkCopies(views: ScopeView[], extra: ScopeView[] = []): void {
  for (const _ of linkCopiesSteps(views, extra));
}

/** `linkCopies`, yielding after each group of same-named elements it compares, so a caller can give the event loop a turn. */
export function* linkCopiesSteps(views: ScopeView[], extra: ScopeView[] = []): Generator<void> {
  const groups = new Map<string, { asset: Asset; label: string; shown: boolean }[]>();
  const shown = new Set(views);
  for (const view of [...views, ...extra])
    for (const category of view.categories)
      for (const asset of category.items) {
        if (!COPYABLE.has(asset.kind)) continue;
        const key = `${asset.kind}:${asset.name}`;
        groups.set(key, [...(groups.get(key) ?? []), { asset, label: view.label, shown: shown.has(view) }]);
      }
  for (const group of groups.values()) {
    if (group.length < 2 || !group.some(g => g.shown)) continue;
    const hashes = new Map(group.map(g => [g.asset.id, contentHash(g.asset)]));
    const nearHashes = new Map<string, string>();
    const nearOf = (a: Asset) => nearHashes.get(a.id) ?? (nearHashes.set(a.id, contentHash(a, true)), nearHashes.get(a.id)!);
    for (const { asset } of group.filter(g => g.shown))
      asset.copies = group
        .filter(g => g.asset !== asset)
        .map(g => {
          const same = hashes.get(g.asset.id) === hashes.get(asset.id);
          return { id: g.asset.id, scope: g.asset.scope, label: g.label, file: g.asset.file, same, near: !same && nearOf(g.asset) === nearOf(asset) };
        });
    yield;
  }
}

const copyState = (c: Copy) => (c.same ? 'identical' : c.near ? 'nearly identical' : 'differs');
export const copiesText = (asset: Asset): string => (asset.copies?.length ? `also in ${asset.copies.map(c => `${c.label} (${copyState(c)})`).join(', ')}` : '');

const stripMd = (rel: string) => rel.replace(/\.md$/i, '').split(path.sep).join('/');

function workflowDescription(file: string): string {
  const m = /description\s*:\s*(['"`])([\s\S]*?)\1/.exec(readText(file));
  return m ? oneLine(m[2]) : '';
}

/** The spec problems of a SKILL.md as text, each with the line of its frontmatter field (the first line when the field is missing). Empty for any other file. */
export function specProblems(file: string, text: string): { line: number; field: string; message: string }[] {
  const parts = file.split(/[\\/]/);
  if (parts.pop() !== 'SKILL.md' || parts.length < 2 || parts[parts.length - 2] !== 'skills') return [];
  const { data } = parseMarkdown(text);
  const lines = text.split(/\r?\n/);
  return specIssues(parts[parts.length - 1], data).map(i => {
    const at = lines.findIndex((l, n) => n > 0 && new RegExp(`^${i.field}\\s*:`).test(l));
    return { line: Math.max(0, at), field: i.field, message: i.message };
  });
}

/** The agents that read `.agents/skills` (the skills CLI's "universal" folder); Claude Code reads only `.claude/skills`. */
export const AGENTS_SKILL_READERS = ['GitHub Copilot', 'Codex', 'Cursor', 'Gemini CLI', 'OpenCode'];

/** Where a skill sits in the skills CLI's `.agents/skills` folder. */
export interface AgentsInfo {
  /** The skill's folder there. */
  dir: string;
  /** Whether `.claude/skills` holds a copy too, which is what Claude Code loads. */
  claude: boolean;
  /** The agents that load the copy in `.agents/skills`. */
  loadedBy: string[];
}

/** A skill's `agents/openai.yaml`, the file the Codex UI reads. */
export interface CodexInfo {
  file: string;
  text: string;
  /** `policy.allow_implicit_invocation`: Codex's counterpart of `disable-model-invocation`; false means only an explicit call runs the skill. */
  implicit: boolean;
}

export function codexOf(dir: string): CodexInfo | undefined {
  const file = path.join(dir, 'agents', 'openai.yaml');
  if (!fs.existsSync(file)) return undefined;
  const text = readText(file);
  let implicit = true;
  try {
    const policy = (parseYaml(text) as { policy?: { allow_implicit_invocation?: unknown } } | null)?.policy;
    implicit = policy?.allow_implicit_invocation !== false;
  } catch {
    // an unreadable file is shown as it is
  }
  return { file, text, implicit };
}

export function skillAssets(scope: Pick<HarnessScope, 'id' | 'root'>, skillsDir: string): Asset[] {
  const out: Asset[] = [];
  const owned = scope.id === 'global' || scope.id.startsWith('repo:');
  const origins = owned ? originsOf(scope.root) : new Map<string, SkillOrigin>();
  // The skills CLI also puts every skill in .agents/skills beside .claude: one skill shows once, with what the second folder adds.
  const agentsDir = owned && skillsDir === path.join(scope.root, 'skills') ? path.join(path.dirname(scope.root), '.agents', 'skills') : '';
  const agentsOf = (name: string, claude: boolean): AgentsInfo | undefined => {
    const dir = agentsDir && path.join(agentsDir, name);
    return dir && fs.existsSync(path.join(dir, 'SKILL.md')) ? { dir, claude, loadedBy: AGENTS_SKILL_READERS } : undefined;
  };
  const build = (dir: string, name: string, agents: AgentsInfo | undefined): Asset => {
    const file = path.join(dir, 'SKILL.md');
    const { data, body } = readMarkdown(file);
    return {
      id: `${scope.id}|skill:${name}`,
      scope: scope.id,
      kind: 'skill',
      name,
      description: oneLine(data.description),
      version: versionOf(data),
      file,
      dir,
      files: listFiles(dir, () => true, true).map(f => f.split(path.sep).join('/')),
      mtime: mtimeOf(file),
      meta: metaOf(data),
      refs: refsOf(body, data),
      link: fs.lstatSync(dir).isSymbolicLink() ? fs.realpathSync(dir) : undefined,
      origin: origins.get(name),
      agents,
      codex: codexOf(dir),
      spec: specIssues(name, data).map(i => i.message),
    };
  };
  const isSkill = (dir: string) => {
    try {
      return fs.statSync(dir).isDirectory() && fs.existsSync(path.join(dir, 'SKILL.md'));
    } catch {
      return false;
    }
  };
  const seen = new Set<string>();
  if (fs.existsSync(skillsDir))
    for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      const dir = path.join(skillsDir, entry.name);
      if (!isSkill(dir)) continue;
      seen.add(entry.name);
      out.push(build(dir, entry.name, agentsOf(entry.name, true)));
    }
  if (agentsDir && fs.existsSync(agentsDir))
    for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
      const dir = path.join(agentsDir, entry.name);
      if (!seen.has(entry.name) && isSkill(dir)) out.push(build(dir, entry.name, agentsOf(entry.name, false)));
    }
  return out;
}

export function scan(scope: HarnessScope): Category[] {
  const { root } = scope;
  const items = new Map<Kind, Asset[]>(KINDS.map(k => [k.kind, []]));
  const make = (kind: Kind, key: string, rest: Omit<Asset, 'id' | 'scope' | 'kind'>): Asset => ({ id: `${scope.id}|${kind}:${key}`, scope: scope.id, kind, ...rest });

  const isRepo = scope.id.startsWith('repo:');
  const setting = isRepo ? instructionFilesSetting() : 'claude-md-or-agents-md';
  for (const rel of isRepo ? [...scope.memory, ...nestedAgentsMd(scope.base), ...agentsVariants(scope.base)] : scope.memory) {
    const file = path.join(scope.base, rel);
    if (fs.existsSync(file)) {
      const { body } = readMarkdown(file);
      items.get('memory')!.push(make('memory', rel, { name: rel, description: '', file, mtime: mtimeOf(file), refs: refsOf(body), lines: lineCount(body), load: isRepo ? agentsMdLoad(scope.base, rel, setting) : undefined }));
    }
  }
  // AGENTS.md files in the home folder that other agents read; Claude Code reads none of them.
  if (scope.id === 'global')
    for (const other of otherAgentsMd(path.dirname(scope.base))) {
      if (!fs.existsSync(other.file)) continue;
      const { body } = readMarkdown(other.file);
      items.get('memory')!.push(make('memory', other.name, { name: other.name, description: '', file: other.file, mtime: mtimeOf(other.file), refs: refsOf(body), lines: lineCount(body), load: { state: 'not loaded', why: other.why } }));
    }

  items.set('rule', markdownAssets(scope, path.join(root, 'rules'), 'rule', true, stripMd));
  items.set('agent', markdownAssets(scope, path.join(root, 'agents'), 'agent', false, stripMd));
  items.set('command', markdownAssets(scope, path.join(root, 'commands'), 'command', true, rel => stripMd(rel).replace(/\//g, ':')));
  const activeStyle = readJson(outputStyleSettings(scope)).outputStyle;
  items.set('outputStyle', markdownAssets(scope, path.join(root, 'output-styles'), 'outputStyle', false, stripMd).map(a => ({ ...a, active: typeof activeStyle === 'string' && activeStyle === styleName(a.file) })));

  items.set('skill', skillAssets(scope, path.join(root, 'skills')));

  items.set(
    'workflow',
    listFiles(path.join(root, 'workflows'), n => /\.(m?js)$/i.test(n), false).map(rel => {
      const file = path.join(root, 'workflows', rel);
      const name = rel.replace(/\.m?js$/i, '');
      return make('workflow', name, { name, description: workflowDescription(file), file, mtime: mtimeOf(file) });
    })
  );

  const hookScripts =
    listFiles(path.join(root, 'hooks'), () => true, true).map(rel => {
      const file = path.join(root, 'hooks', rel);
      const name = rel.split(path.sep).join('/');
      let lines: number | undefined;
      try {
        if (fs.statSync(file).size < 256 * 1024) lines = lineCount(readText(file));
      } catch {
        // an unreadable script has no line count
      }
      return make('hookScript', name, { name, description: '', file, mtime: mtimeOf(file), lines });
    });
  items.get('hook')!.push(...hookScripts);

  const settingsFile = path.join(root, 'settings.json');
  const settings = readJson(settingsFile);

  const hooks = (settings.hooks ?? {}) as Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string; type?: string }> }>>;
  for (const [event, groups] of Object.entries(hooks)) {
    (Array.isArray(groups) ? groups : []).forEach((group, i) => {
      const name = group.matcher ? `${event} · ${group.matcher}` : event;
      items.get('hook')!.push(
        make('hook', `${event}:${i}`, {
          name,
          description: (group.hooks ?? []).map(h => h.command ?? h.type ?? '').join(' | '),
          file: settingsFile,
          jsonPath: ['hooks', event, i],
          mtime: mtimeOf(settingsFile),
        })
      );
    });
  }

  const servers = (readJson(scope.mcpFile).mcpServers ?? {}) as Record<string, ServerConfig>;
  const source: McpSource = scope.id === 'global' ? 'user' : 'project';
  for (const [name, server] of Object.entries(servers)) {
    items.get('mcp')!.push(
      make('mcp', name, {
        name,
        description: serverTarget(server),
        file: scope.mcpFile,
        jsonPath: ['mcpServers', name],
        mtime: mtimeOf(scope.mcpFile),
        source,
        target: server.url ?? [server.command, ...(server.args ?? [])].filter(Boolean).join(' '),
      })
    );
  }
  if (scope.id !== 'global') {
    const projects = (readJson(scope.userConfig).projects ?? {}) as Record<string, { mcpServers?: Record<string, ServerConfig> }>;
    const key = projectKey(projects, scope.base);
    for (const [name, server] of Object.entries((key && projects[key].mcpServers) || {})) {
      if (servers[name]) continue;
      items.get('mcp')!.push(
        make('mcp', `local:${name}`, {
          name,
          description: serverTarget(server),
          file: scope.userConfig,
          jsonPath: ['projects', key!, 'mcpServers', name],
          mtime: mtimeOf(scope.userConfig),
          source: 'local',
          target: server.url ?? [server.command, ...(server.args ?? [])].filter(Boolean).join(' '),
        })
      );
    }
  }

  const enabled = (settings.enabledPlugins ?? {}) as Record<string, boolean>;
  // The global scope lists user installs; a repo scope lists the project and local installs of that repo.
  const registry = scope.installedPlugins ? root : scope.registry;
  const repoDir = scope.installedPlugins ? undefined : scope.base;
  const registered = registry ? Object.keys((readJson(path.join(registry, 'plugins', 'installed_plugins.json')).plugins ?? {}) as Record<string, unknown>) : [];
  const here = (key: string) => (registry ? installsFor(registry, key, repoDir).filter(e => (repoDir ? !isUser(e) : true)) : []);
  const pluginKeys = new Set([...Object.keys(enabled), ...registered.filter(k => here(k).length > 0)]);
  for (const key of [...pluginKeys].sort((a, b) => a.localeCompare(b))) {
    const version = here(key)[0]?.version;
    const plugin = make('plugin', key, {
      name: key,
      description: [enabled[key] === true ? 'enabled' : 'disabled', version].filter(Boolean).join(' · '),
      file: settingsFile,
      enabled: enabled[key] === true,
      mtime: mtimeOf(settingsFile),
    });
    items.get('plugin')!.push(plugin);
    if (pluginIsMod(root, key)) items.get('mod')!.push(plugin);
  }

  for (const name of ['settings.json', 'settings.local.json']) {
    const file = path.join(root, name);
    const exists = fs.existsSync(file);
    // The global settings.json is listed even before it exists: its form creates it with the first change.
    if (!exists && !(scope.id === 'global' && name === 'settings.json')) continue;
    const keys = Object.keys(exists ? readJson(file) : {}).length;
    items.get('settings')!.push(
      make('settings', name, {
        name,
        description: exists ? `${keys} ${keys === 1 ? 'key' : 'keys'}` : 'not created yet',
        file,
        mtime: mtimeOf(file),
      })
    );
  }

  return KINDS.map(k => ({ ...k, items: items.get(k.kind)!.sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** The name Claude Code knows an output style by: its frontmatter `name`, else the file name without `.md`. */
export function styleName(file: string): string {
  const name = readMarkdown(file).data.name;
  return typeof name === 'string' && name.trim() ? name.trim() : path.basename(file).replace(/\.md$/i, '');
}

/** The settings file that activating an output style of this scope writes: the user's settings for the global scope, the local (uncommitted) settings for a repo. */
export function outputStyleSettings(scope: HarnessScope): string {
  return path.join(scope.root, scope.id === 'global' ? 'settings.json' : 'settings.local.json');
}

/** Sets `outputStyle` in the file, or removes it when `name` is undefined. Keeps the rest of the file; never writes over a file that does not parse. */
export function setOutputStyle(file: string, name: string | undefined): void {
  const exists = fs.existsSync(file);
  const text = exists ? readText(file) : '{}';
  const errors: ParseError[] = [];
  const value = parseJsonc(text, errors, { allowTrailingComma: true });
  if (errors.length || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${file} is not valid JSON; it was left unchanged.`);
  if (!exists && name === undefined) return;
  // jsonc-parser formats from the start of the line where an edit begins, which would reflow the property before it.
  // So a new key goes first, and a removed key takes its own line with it, unformatted.
  const lineOf = name === undefined ? ownLine(text) : undefined;
  if (lineOf) {
    fs.writeFileSync(file, text.slice(0, lineOf[0]) + text.slice(lineOf[1]), 'utf8');
    return;
  }
  const edits = modify(text, ['outputStyle'], name, name === undefined ? {} : { formattingOptions: { insertSpaces: true, tabSize: 2, eol: eolOf(text) }, getInsertionIndex: () => 0 });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, applyEdits(text, edits), 'utf8');
}

/** The span of the lines that hold only the top-level `outputStyle` property and its comma, when it is not the last property. */
function ownLine(text: string): [number, number] | undefined {
  const props = parseTree(text)?.children ?? [];
  const i = props.findIndex(p => p.children?.[0]?.value === 'outputStyle');
  if (i < 0 || i === props.length - 1) return undefined;
  const start = text.lastIndexOf('\n', props[i].offset - 1) + 1;
  if (text.slice(start, props[i].offset).trim()) return undefined;
  const comma = text.indexOf(',', props[i].offset + props[i].length);
  const nl = text.indexOf('\n', comma);
  if (comma < 0 || nl < 0 || text.slice(comma + 1, nl).trim()) return undefined;
  return [start, nl + 1];
}

export function setPluginEnabled(scope: HarnessScope, key: string, value: boolean): void {
  const block = coworkBlock(scope.id, 'switched');
  if (block) throw new Error(block);
  const file = path.join(scope.root, 'settings.json');
  const text = fs.existsSync(file) ? readText(file) : '{}';
  const edits = modify(text, ['enabledPlugins', key], value, { formattingOptions: { insertSpaces: true, tabSize: 2, eol: eolOf(text) } });
  fs.writeFileSync(file, applyEdits(text, edits), 'utf8');
}

export function mcpToken(root: string, name: string, url: string): string | undefined {
  type Entry = { serverName?: string; serverUrl?: string; accessToken?: string; expiresAt?: number };
  const entries = Object.values((readJson(path.join(root, '.credentials.json')).mcpOAuth ?? {}) as Record<string, Entry>);
  const norm = (u = '') => u.replace(/\/+$/, '').toLowerCase();
  const matches = entries.filter(e => e.accessToken && norm(e.serverUrl) === norm(url));
  const fresh = (e: Entry) => !e.expiresAt || e.expiresAt > Date.now();
  return (matches.find(e => e.serverName === name && fresh(e)) ?? matches.find(fresh) ?? matches[0])?.accessToken;
}

export type McpConfig = { type?: string; command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string> };

export const MCP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function jsonAt(file: string, jsonPath: (string | number)[]): unknown {
  return jsonPath.reduce<unknown>((node, key) => (node as Record<string | number, unknown> | undefined)?.[key], readJson(file));
}

export function splitCommandLine(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]);
}

export function addMcpServer(file: string, name: string, server: McpConfig): void {
  const text = fs.existsSync(file) ? readText(file) : '{}';
  if (((readJson(file).mcpServers ?? {}) as Record<string, unknown>)[name]) throw new Error(`An MCP server named ${name} already exists in ${file}.`);
  const edits = modify(text, ['mcpServers', name], server, { formattingOptions: { insertSpaces: true, tabSize: 2, eol: eolOf(text) } });
  fs.writeFileSync(file, applyEdits(text, edits), 'utf8');
}

export function mcpAddCommand(name: string, config: McpConfig, scope: 'user' | 'project' | 'local'): string {
  const q = (s: string) => (/^[\w@%+=:,./\-]+$/.test(s) ? s : `"${s.replace(/"/g, '\\"')}"`);
  if (config.url) {
    const transport = config.type === 'sse' ? 'sse' : 'http';
    return ['claude', 'mcp', 'add', '--scope', scope, '--transport', transport, q(name), q(config.url), ...Object.entries(config.headers ?? {}).flatMap(([k, v]) => ['--header', q(`${k}: ${v}`)])].join(' ');
  }
  const env = Object.entries(config.env ?? {}).flatMap(([k, v]) => ['-e', q(`${k}=${v}`)]);
  return ['claude', 'mcp', 'add', '--scope', scope, q(name), ...env, '--', ...[config.command ?? '', ...(config.args ?? [])].map(q)].join(' ');
}

export function marketplacePlugins(root: string): { key: string; description: string }[] {
  const markets = readJson(path.join(root, 'plugins', 'known_marketplaces.json')) as Record<string, { installLocation?: string }>;
  return Object.entries(markets).flatMap(([market, m]) => {
    const plugins = (readJson(path.join(m.installLocation ?? path.join(root, 'plugins', 'marketplaces', market), '.claude-plugin', 'marketplace.json')).plugins ?? []) as { name?: string; description?: string }[];
    return plugins.filter(p => p.name).map(p => ({ key: `${p.name}@${market}`, description: p.description ?? '' }));
  });
}

export function removeJsonEntry(file: string, jsonPath: (string | number)[]): void {
  const text = readText(file);
  const edits = modify(text, jsonPath, undefined, { formattingOptions: { insertSpaces: true, tabSize: 2, eol: eolOf(text) } });
  fs.writeFileSync(file, applyEdits(text, edits), 'utf8');
}

export function validateName(name: string): string | undefined {
  return NAME.test(name) ? undefined : 'Lowercase letters, digits, dots, dashes and underscores; starts with a letter or digit.';
}

function assetTarget(scope: HarnessScope, kind: Kind, name: string): { file: string; dir?: string } {
  const { root } = scope;
  switch (kind) {
    case 'rule':
      return { file: path.join(root, 'rules', `${name}.md`) };
    case 'agent':
      return { file: path.join(root, 'agents', `${name}.md`) };
    case 'command':
      return { file: path.join(root, 'commands', ...name.split(':')) + '.md' };
    case 'outputStyle':
      return { file: path.join(root, 'output-styles', `${name}.md`) };
    case 'workflow':
      return { file: path.join(root, 'workflows', `${name}.js`) };
    case 'skill': {
      const dir = path.join(root, 'skills', name);
      return { file: path.join(dir, 'SKILL.md'), dir };
    }
    default:
      throw new Error(`${kindInfo(kind).label} cannot be created here.`);
  }
}

function template(kind: Kind, name: string): string {
  switch (kind) {
    case 'rule':
      return `# ${name}\n\n`;
    case 'agent':
      return `---\nname: ${name}\ndescription: \nmodel: inherit\n---\n\n`;
    case 'skill':
      return `---\nname: ${name}\ndescription: \n---\n\n# ${name}\n\n`;
    case 'command':
      return `---\ndescription: \n---\n\n`;
    case 'outputStyle':
      return `---\nname: ${name}\ndescription: \n---\n\n`;
    case 'workflow':
      return `export const meta = {\n  name: '${name}',\n  description: '',\n}\n`;
    default:
      return '';
  }
}

export function createAsset(scope: HarnessScope, kind: Kind, name: string): string {
  const block = coworkBlock(scope.id, 'added to');
  if (block) throw new Error(block);
  const target = assetTarget(scope, kind, name);
  if (fs.existsSync(target.dir ?? target.file)) throw new Error(`${name} already exists.`);
  fs.mkdirSync(path.dirname(target.file), { recursive: true });
  fs.writeFileSync(target.file, template(kind, name), 'utf8');
  return target.file;
}

function renameInContent(file: string, kind: Kind, newName: string): void {
  if (kind === 'workflow') {
    const text = readText(file);
    fs.writeFileSync(file, text.replace(/(\bname\s*:\s*)(['"`])[^'"`]*\2/, `$1$2${newName}$2`), 'utf8');
    return;
  }
  const doc = readMarkdown(file);
  if ('name' in doc.data && kind !== 'outputStyle') writeMarkdown(file, { ...doc.data, name: newName }, doc.body);
}

export function renameAsset(scope: HarnessScope, asset: Asset, newName: string): string {
  const block = coworkBlock(scope.id, 'renamed') ?? coworkBlock(asset.scope, 'renamed');
  if (block) throw new Error(block);
  const target = assetTarget(scope, asset.kind, newName);
  if (fs.existsSync(target.dir ?? target.file)) throw new Error(`${newName} already exists.`);
  fs.mkdirSync(path.dirname(target.dir ?? target.file), { recursive: true });
  fs.renameSync(asset.dir ?? asset.file, target.dir ?? target.file);
  renameInContent(target.file, asset.kind, newName);
  return target.file;
}

export function duplicateAsset(scope: HarnessScope, asset: Asset, newName: string): string {
  const block = coworkBlock(scope.id, 'duplicated in place') ?? coworkBlock(asset.scope, 'duplicated in place');
  if (block) throw new Error(block);
  const target = assetTarget(scope, asset.kind, newName);
  if (fs.existsSync(target.dir ?? target.file)) throw new Error(`${newName} already exists.`);
  fs.mkdirSync(path.dirname(target.dir ?? target.file), { recursive: true });
  fs.cpSync(asset.dir ?? asset.file, target.dir ?? target.file, { recursive: true });
  renameInContent(target.file, asset.kind, newName);
  return target.file;
}

export type FieldType = 'string' | 'text' | 'boolean' | 'number' | 'list' | 'yaml';

export interface Field {
  key: string;
  type: FieldType;
  value: string | boolean;
}

export function toFields(data: Record<string, unknown>): Field[] {
  return Object.entries(data).map(([key, value]) => {
    if (typeof value === 'boolean') return { key, type: 'boolean', value };
    if (typeof value === 'number') return { key, type: 'number', value: String(value) };
    if (typeof value === 'string') return { key, type: key === 'description' || value.includes('\n') ? 'text' : 'string', value };
    if (Array.isArray(value) && value.every(v => typeof v !== 'object' || v === null)) return { key, type: 'list', value: value.join(', ') };
    if (value === null || value === undefined) return { key, type: 'string', value: '' };
    return { key, type: 'yaml', value: stringifyYaml(value).replace(/\n$/, '') };
  });
}

export function fromFields(fields: Field[]): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    const key = f.key.trim();
    if (!key) continue;
    switch (f.type) {
      case 'boolean':
        data[key] = f.value === true;
        break;
      case 'number':
        data[key] = Number(f.value);
        break;
      case 'list':
        data[key] = String(f.value).split(/[,\n]/).map(s => s.trim()).filter(Boolean);
        break;
      case 'yaml':
        data[key] = parseYaml(String(f.value));
        break;
      default:
        data[key] = String(f.value);
    }
  }
  return data;
}

export interface PluginDir {
  key: string;
  plugin: string;
  market: string;
  dir: string;
  installed: boolean;
}

export function pluginDirs(root: string, withSources = false): PluginDir[] {
  const out = new Map<string, PluginDir>();
  const sources: PluginDir[] = [];
  type Entry = { installPath?: string; lastUpdated?: string };
  const installed = (readJson(path.join(root, 'plugins', 'installed_plugins.json')).plugins ?? {}) as Record<string, Entry[]>;
  for (const [key, entries] of Object.entries(installed)) {
    const entry = (Array.isArray(entries) ? entries : [])
      .filter(e => e.installPath && fs.existsSync(e.installPath))
      .sort((a, b) => (b.lastUpdated ?? '').localeCompare(a.lastUpdated ?? ''))[0];
    if (!entry) continue;
    const [plugin, market = ''] = key.split('@');
    out.set(key, { key, plugin, market, dir: entry.installPath!, installed: true });
  }
  const markets = readJson(path.join(root, 'plugins', 'known_marketplaces.json')) as Record<string, { source?: { source?: string }; installLocation?: string }>;
  for (const [market, m] of Object.entries(markets)) {
    if (m.source?.source !== 'directory' || !m.installLocation) continue;
    const plugins = (readJson(path.join(m.installLocation, '.claude-plugin', 'marketplace.json')).plugins ?? []) as { name?: string; source?: unknown }[];
    for (const p of plugins) {
      if (!p.name) continue;
      const dir = typeof p.source === 'string' ? path.resolve(m.installLocation, p.source) : path.join(m.installLocation, p.name);
      if (!fs.existsSync(dir)) continue;
      const entry = { key: `${p.name}@${market}`, plugin: p.name, market, dir, installed: false };
      if (!out.has(entry.key)) out.set(entry.key, entry);
      else if (withSources) sources.push(entry);
    }
  }
  return [...out.values(), ...sources].sort((a, b) => a.key.localeCompare(b.key) || Number(a.installed) - Number(b.installed));
}

/** A plugin's hooks, one asset per event and matcher, from hooks/hooks.json or the manifest's hooks. */
function pluginHookAssets(scope: HarnessScope, dir: string, key: string): Asset[] {
  const declared = readJson(path.join(dir, '.claude-plugin', 'plugin.json')).hooks;
  const file = typeof declared === 'object' && declared ? path.join(dir, '.claude-plugin', 'plugin.json') : path.join(dir, typeof declared === 'string' ? declared : path.join('hooks', 'hooks.json'));
  const groups = new Map<string, string[]>();
  // A mod's modules are not Claude Code hooks: its page lists them as a mod.
  for (const h of pluginHooks(dir, key).filter(x => x.event !== 'mod')) {
    const name = h.matcher ? `${h.event} · ${h.matcher}` : h.event;
    groups.set(name, [...(groups.get(name) ?? []), h.command]);
  }
  return [...groups].map(([name, commands]) => ({ id: `${scope.id}|hook:${name}`, scope: scope.id, kind: 'hook' as Kind, name, description: commands.join(' | '), file, mtime: mtimeOf(file) }));
}

export function pluginViews(root: string): ScopeView[] {
  return pluginDirs(root).map(p => {
    const scope: HarnessScope = { id: `plugin:${p.key}`, label: `plugin ${p.key}`, base: p.dir, root: p.dir, memory: [], mcpFile: '', userConfig: '', installedPlugins: false };
    return {
      id: scope.id,
      label: scope.label,
      path: p.dir,
      categories: [
        { ...kindInfo('agent'), items: markdownAssets(scope, path.join(p.dir, 'agents'), 'agent', false, stripMd) },
        { ...kindInfo('skill'), items: skillAssets(scope, path.join(p.dir, 'skills')) },
        // Slash commands: Claude Code names a plugin's command by its path under commands/, folders joined with ':'.
        { ...kindInfo('command'), items: markdownAssets(scope, path.join(p.dir, 'commands'), 'command', true, rel => stripMd(rel).replace(/\//g, ':')) },
        { ...kindInfo('hook'), items: pluginHookAssets(scope, p.dir, p.key) },
      ],
    };
  });
}

export const COWORK_EMPTY = 'Nothing from Claude.ai is on this PC yet: no synced skills, plugins or connectors.';

const MARKET_KINDS: Record<string, string> = { anthropic_catalog: 'Anthropic catalog' };

/** The synced skills of one <org>_<user> folder; the manifest says who made each. */
function coworkSkills(root: string): Asset[] {
  const out = new Map<string, Asset>();
  const base = path.join(root, 'skills', 'synced');
  for (const folder of safeDirs(base)) {
    const dir = path.join(base, folder);
    const manifest = readJson(path.join(dir, 'manifest.json'));
    const entries = (Array.isArray(manifest.skills) ? manifest.skills : []) as Record<string, unknown>[];
    const plugins = (readJson(path.join(root, 'plugins', 'synced', folder, 'manifest.json')).plugins ?? []) as Record<string, unknown>[];
    for (const a of skillAssets({ id: COWORK_ID, root }, dir)) {
      const entry = entries.find(e => e.skillId === a.name || e.name === a.name);
      const backing = plugins.find(p => p.pluginId === entry?.backingPluginId);
      const owner = entry?.creatorType === 'anthropic' ? 'Anthropic' : backing ? `${oneLine(backing.name)} plugin` : entry?.source === 'plugin' ? 'A synced plugin' : 'Your account';
      const updated = typeof entry?.updatedAt === 'string' ? Date.parse(entry.updatedAt) : NaN;
      if (!out.has(a.name)) out.set(a.name, { ...a, owner, description: a.description || oneLine(entry?.description), mtime: Number.isNaN(updated) ? a.mtime : updated });
    }
  }
  return [...out.values()].sort((x, y) => x.name.localeCompare(y.name));
}

/** The synced plugins of one <org> folder: a folder and a `<folder>.meta.json` per plugin, the version and owner from the meta files. */
function coworkPlugins(root: string): Asset[] {
  const out = new Map<string, Asset>();
  const base = path.join(root, 'plugins', 'synced');
  for (const org of safeDirs(base)) {
    const manifest = readJson(path.join(base, org, 'manifest.json'));
    const entries = (Array.isArray(manifest.plugins) ? manifest.plugins : []) as Record<string, unknown>[];
    for (const folder of safeDirs(path.join(base, org))) {
      const dir = path.join(base, org, folder);
      const meta = readJson(path.join(base, org, `${folder}.meta.json`));
      const info = readJson(path.join(dir, '.claude-plugin', 'plugin.json'));
      const entry = entries.find(e => e.pluginId === meta.server_plugin_id);
      const name = oneLine(entry?.name) || oneLine(info.name) || folder.replace(/~g\d+$/, '');
      const market = oneLine(meta.marketplace_name) || oneLine(entry?.marketplaceName);
      const kind = oneLine(meta.marketplace_kind) || oneLine(entry?.marketplaceKind);
      const updated = typeof entry?.updatedAt === 'string' ? Date.parse(entry.updatedAt) : NaN;
      const file = path.join(dir, '.claude-plugin', 'plugin.json');
      if (out.has(name)) continue;
      out.set(name, {
        id: `${COWORK_ID}|plugin:${name}`,
        scope: COWORK_ID,
        kind: 'plugin',
        name,
        description: oneLine(entry?.description) || oneLine(info.description),
        file,
        dir,
        files: listFiles(dir, () => true, true).map(f => f.split(path.sep).join('/')),
        mtime: Number.isNaN(updated) ? mtimeOf(file) : updated,
        // The meta files first (the meta file, then the manifest entry), the plugin's own manifest last.
        version: oneLine(meta.version) || oneLine(entry?.version) || oneLine(info.version) || undefined,
        owner: market || undefined,
        about: MARKET_KINDS[kind] ?? (kind || undefined),
        status: oneLine(meta.installation_preference) || oneLine(entry?.installationPreference) || undefined,
      });
    }
  }
  return [...out.values()].sort((x, y) => x.name.localeCompare(y.name));
}

/**
 * The Cowork scope: the skills and org plugins Claude.ai syncs into the Claude folder and the claude.ai connectors (`connectors`, the
 * MCP items whose source is claude.ai, re-homed here). Read-only; without any of them the scope is empty and says why.
 */
export function coworkView(root: string, connectors: Asset[] = []): ScopeView {
  const skills = coworkSkills(root);
  const plugins = coworkPlugins(root);
  const mcp = connectors
    .filter(c => c.source === 'claude.ai')
    .map(c => ({ ...c, id: `${COWORK_ID}|mcp:${c.name}`, scope: COWORK_ID, owner: 'claude.ai' }));
  const empty = !skills.length && !plugins.length && !mcp.length;
  return {
    id: COWORK_ID,
    label: 'Cowork',
    path: path.join(root, 'plugins', 'synced'),
    categories: [
      { ...kindInfo('skill'), items: skills },
      { ...kindInfo('plugin'), items: plugins },
      { ...kindInfo('mcp'), items: mcp },
    ],
    cowork: { ...(empty && { empty: COWORK_EMPTY }), settingsUrl: COWORK_SETTINGS_URL },
  };
}

export interface Roster {
  skills: Set<string>;
  agents: Set<string>;
}

const BUILTIN_AGENTS = ['general-purpose', 'Explore', 'Plan', 'statusline-setup', 'claude-code-guide', 'claude'];
const BUILTIN_SKILLS = ['claude-in-chrome', 'init', 'review', 'security-review', 'simplify', 'code-review', 'loop', 'schedule', 'claude-api', 'update-config', 'keybindings-help', 'fewer-permission-prompts', 'run', 'workflow-authoring', 'artifact-design', 'artifact-capabilities', 'artifact-diagramming', 'dataviz', 'plugin-authoring'];

export function rosterOf(views: ScopeView[], plugins: ScopeView[]): Roster {
  const skills = new Set(BUILTIN_SKILLS);
  const agents = new Set(BUILTIN_AGENTS);
  const add = (view: ScopeView, prefix?: string) => {
    for (const c of view.categories) {
      const set = c.kind === 'skill' ? skills : c.kind === 'agent' ? agents : undefined;
      if (!set) continue;
      for (const a of c.items) {
        set.add(a.name);
        if (prefix) set.add(`${prefix}:${a.name}`);
      }
    }
  };
  views.forEach(v => add(v));
  plugins.forEach(v => add(v, v.id.slice('plugin:'.length).split('@')[0]));
  return { skills, agents };
}

export function globToRegExp(glob: string): RegExp {
  const g = glob.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const esc = (s: string) => s.replace(/[.+^$()|[\]\\]/g, '\\$&');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        const slash = g[i + 2] === '/';
        re += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{' && g.indexOf('}', i) > i) {
      const end = g.indexOf('}', i);
      re += `(?:${g.slice(i + 1, end).split(',').map(s => esc(s).replace(/\\\*|\*/g, '[^/]*')).join('|')})`;
      i = end;
    } else re += esc(c);
  }
  return new RegExp(`^${re}$`);
}

const WALK_SKIP = new Set([...SKIP_DIRS, 'bin', 'obj', 'dist', '.angular', 'worktrees']);
const walkCache = new Map<string, { at: number; files: string[]; capped: boolean }>();

export function repoFiles(dir: string, cap = 20000): { files: string[]; capped: boolean } {
  const hit = walkCache.get(dir);
  if (hit && Date.now() - hit.at < 30000) return hit;
  const files: string[] = [];
  let capped = false;
  const walk = (abs: string, rel: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (files.length >= cap) {
        capped = true;
        return;
      }
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!WALK_SKIP.has(e.name)) walk(path.join(abs, e.name), r);
      } else files.push(r);
    }
  };
  walk(dir, '');
  const result = { at: Date.now(), files, capped };
  walkCache.set(dir, result);
  return result;
}

export const listOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(v => String(v).trim()).filter(Boolean) : typeof value === 'string' && value.trim() ? value.split(',').map(s => s.trim()).filter(Boolean) : [];

export interface GlobMatch {
  glob: string;
  matches: number;
  sample: string[];
}

export function matchGlobs(dir: string, globs: string[]): { globs: GlobMatch[]; total: number; capped: boolean } {
  const { files, capped } = repoFiles(dir);
  const all = new Set<string>();
  const out = globs.map(glob => {
    const re = globToRegExp(glob);
    const hits = files.filter(f => re.test(f));
    hits.forEach(h => all.add(h));
    return { glob, matches: hits.length, sample: hits.slice(0, 5) };
  });
  return { globs: out, total: all.size, capped };
}

export interface RuleInfo {
  globs: GlobMatch[];
  total: number;
  capped: boolean;
  owner?: string;
  ownerFound?: boolean;
  base: string;
}

export function ruleInfo(asset: Asset, repoDir: string, roster: Roster, ownerPattern?: string): RuleInfo {
  const doc = readMarkdown(asset.file);
  const { globs, total, capped } = repoDir ? matchGlobs(repoDir, listOf(doc.data.paths)) : { globs: [], total: 0, capped: false };
  let owner: string | undefined;
  try {
    owner = ownerPattern ? new RegExp(ownerPattern, 'm').exec(doc.body)?.[1] : undefined;
  } catch {
    owner = undefined;
  }
  return { globs, total, capped, owner, ownerFound: owner ? roster.agents.has(owner) : undefined, base: repoDir };
}

export type InstructionFiles = 'claude-md-or-agents-md' | 'claude-md-and-agents-md' | 'claude-md' | 'managed-only';

/** Whether Claude Code reads an AGENTS.md here, and when: at session start, when Claude reads a file in its folder, or not at all. */
export interface AgentsLoad {
  state: 'loaded' | 'on read' | 'not loaded';
  why: string;
}

export interface MemoryNode {
  file: string;
  label: string;
  exists: boolean;
  imports: MemoryNode[];
  /** Set on an AGENTS.md. */
  load?: AgentsLoad;
}

/** The Project instructions setting, read from user settings only (https://code.claude.com/docs/en/memory#agents-md): pluginConfigs > cc-plugin-agents-md@builtin (or agents-md@builtin before v2.1.285) > options.instructionFiles. */
export function instructionFilesSetting(userSettings = path.join(os.homedir(), '.claude', 'settings.json')): InstructionFiles {
  const configs = (readJson(userSettings).pluginConfigs ?? {}) as Record<string, { options?: { instructionFiles?: unknown } }>;
  const value = configs['cc-plugin-agents-md@builtin']?.options?.instructionFiles ?? configs['agents-md@builtin']?.options?.instructionFiles;
  return value === 'claude-md-and-agents-md' || value === 'claude-md' || value === 'managed-only' ? value : 'claude-md-or-agents-md';
}

const CLAUDE_MD_FILES = ['CLAUDE.md', path.join('.claude', 'CLAUDE.md'), 'CLAUDE.local.md'];
const hasClaudeMd = (dir: string) => CLAUDE_MD_FILES.find(n => fs.existsSync(path.join(dir, n)));

/** The AGENTS.md files below a repo's root (the root's own is in the scope's memory list), as relative paths with forward slashes. */
export function nestedAgentsMd(base: string, depth = 4): string[] {
  const out: string[] = [];
  let budget = 3000;
  const walk = (dir: string, level: number) => {
    if (level > depth || budget-- <= 0) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (level > 0 && entries.some(e => e.isFile() && e.name === 'AGENTS.md')) out.push(path.relative(base, path.join(dir, 'AGENTS.md')).split(path.sep).join('/'));
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && !['node_modules', 'out', 'dist', 'build', 'target', 'vendor'].includes(e.name)) walk(path.join(dir, e.name), level + 1);
  };
  walk(base, 0);
  return out.sort((a, b) => a.localeCompare(b));
}

const AGENTS_VARIANTS = ['AGENTS.override.md', 'AGENTS.local.md'];

/** The AGENTS.override.md and AGENTS.local.md files at a repo's root and below it: Codex reads the first; Claude Code reads neither. Relative paths with forward slashes. */
export function agentsVariants(base: string, depth = 4): string[] {
  const out: string[] = [];
  let budget = 3000;
  const walk = (dir: string, level: number) => {
    if (level > depth || budget-- <= 0) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isFile() && AGENTS_VARIANTS.includes(e.name)) out.push(path.relative(base, path.join(dir, e.name)).split(path.sep).join('/'));
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && !['node_modules', 'out', 'dist', 'build', 'target', 'vendor'].includes(e.name)) walk(path.join(dir, e.name), level + 1);
  };
  walk(base, 0);
  return out.sort((a, b) => a.localeCompare(b));
}

/** The global AGENTS.md files other agents read: Codex reads ~/.codex/AGENTS.md; ~/.agents/AGENTS.md is named only in Cline's docs. */
export function otherAgentsMd(home: string): { name: string; file: string; why: string }[] {
  return [
    { name: '~/.agents/AGENTS.md', file: path.join(home, '.agents', 'AGENTS.md'), why: 'Claude Code does not read anything under .agents. Cline documents ~/.agents/AGENTS.md as a global instructions file; no other agent documents it.' },
    { name: '~/.codex/AGENTS.md', file: path.join(home, '.codex', 'AGENTS.md'), why: 'Codex reads ~/.codex/AGENTS.md in every session. Claude Code does not.' },
  ];
}

/** Whether Claude Code loads the AGENTS.md at `rel` (a path in a repo) under the user's Project instructions setting and the CLAUDE.md files present. Undefined for any other file. */
export function agentsMdLoad(base: string, rel: string, setting: InstructionFiles = instructionFilesSetting()): AgentsLoad | undefined {
  const r = rel.split(path.sep).join('/');
  if (r === '.claude/AGENTS.md') return undefined;
  const variant = AGENTS_VARIANTS.find(v => r === v || r.endsWith(`/${v}`));
  if (variant) return { state: 'not loaded', why: `Claude Code does not read ${variant}${variant === 'AGENTS.override.md' ? '; Codex reads it before AGENTS.md' : ''}.` };
  const nested = r.endsWith('/AGENTS.md');
  if (r !== 'AGENTS.md' && !nested) return undefined;
  const when = nested ? 'on read' : 'loaded';
  if (setting === 'managed-only') return { state: 'not loaded', why: 'Project instructions is managed-only: no AGENTS.md is read.' };
  if (setting === 'claude-md') return { state: 'not loaded', why: 'Project instructions is claude-md: AGENTS.md is read only through an @AGENTS.md import in a CLAUDE.md.' };
  const how = nested ? 'Claude reads it when it opens a file in this folder' : 'Claude reads it at the start of every session here';
  if (setting === 'claude-md-and-agents-md') return { state: when, why: `Project instructions is claude-md-and-agents-md. ${how}.` };
  if (nested) {
    const own = hasClaudeMd(path.join(base, path.dirname(r)));
    return own ? { state: 'not loaded', why: `This folder has a ${own}, so Claude reads that instead of AGENTS.md.` } : { state: 'on read', why: `${how}; this folder has no CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md.` };
  }
  for (let dir = path.resolve(base); ; dir = path.dirname(dir)) {
    const hit = hasClaudeMd(dir);
    if (hit) return { state: 'not loaded', why: `${path.join(dir, hit)} exists, so Claude reads the CLAUDE.md files and not AGENTS.md. Set Project instructions to claude-md-and-agents-md or import it with @AGENTS.md.` };
    if (path.dirname(dir) === dir) break;
  }
  return { state: 'loaded', why: `No CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md in this folder or above, so ${how}.` };
}

const IMPORT = /(^|\s)@((?:~[\\/]|\.{1,2}[\\/]|[A-Za-z]:[\\/]|\/)?[^\s`'"()<>,;]+)/g;

export function importsOf(text: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    for (const m of line.replace(/`[^`]*`/g, ' ').matchAll(IMPORT)) out.push(m[2].replace(/[.:!?]+$/, ''));
  }
  return out;
}

export function memoryTree(file: string, label: string, depth = 0, seen = new Set<string>()): MemoryNode {
  const exists = fs.existsSync(file) && fs.statSync(file).isFile();
  const node: MemoryNode = { file, label, exists, imports: [] };
  const key = path.resolve(file).toLowerCase();
  if (!exists || depth >= 5 || seen.has(key)) return node;
  seen.add(key);
  for (const ref of importsOf(readText(file))) {
    const target = /^~[\\/]/.test(ref) ? path.join(os.homedir(), ref.slice(2)) : path.isAbsolute(ref) ? ref : path.resolve(path.dirname(file), ref);
    if (!fs.existsSync(target) && !/\.md$/i.test(ref)) continue;
    node.imports.push(memoryTree(target, ref, depth + 1, seen));
  }
  return node;
}

export type PointerKind = 'path' | 'skill' | 'agent';

export interface CheckedDoc {
  file: string;
  kinds: PointerKind[];
}

const DOC_KINDS: PointerKind[] = ['skill', 'agent'];
const RULE_KINDS: PointerKind[] = ['path', 'skill', 'agent'];

/** The docs whose pointers a repo check reads: the root docs and rules files, then every file they import, each with the kinds of the doc that imports it. */
export function checkedDocs(repo: string): CheckedDoc[] {
  const roots: CheckedDoc[] = [
    ...CLAUDE_DOC_NAMES.map(n => ({ file: path.join(repo, n), kinds: DOC_KINDS })),
    { file: path.join(repo, '.claude', 'CLAUDE.md'), kinds: DOC_KINDS },
    ...nestedAgentsMd(repo).map(rel => ({ file: path.join(repo, rel), kinds: DOC_KINDS })),
  ];
  const rulesDir = path.join(repo, '.claude', 'rules');
  if (fs.existsSync(rulesDir)) for (const f of fs.readdirSync(rulesDir).filter(n => n.endsWith('.md'))) roots.push({ file: path.join(rulesDir, f), kinds: RULE_KINDS });
  const out = new Map<string, CheckedDoc>();
  const add = (file: string, kinds: PointerKind[]) => {
    const key = path.resolve(file).toLowerCase();
    const have = out.get(key);
    if (have) have.kinds = RULE_KINDS.filter(k => have.kinds.includes(k) || kinds.includes(k));
    else out.set(key, { file, kinds: [...kinds] });
  };
  const walk = (node: MemoryNode, kinds: PointerKind[], top: boolean) => {
    if (!node.exists) return;
    if (!top && /\.md$/i.test(node.file)) add(node.file, kinds);
    for (const child of node.imports) walk(child, kinds, false);
  };
  for (const root of roots) {
    if (!fs.existsSync(root.file)) continue;
    add(root.file, root.kinds);
    walk(memoryTree(root.file, path.basename(root.file)), root.kinds, true);
  }
  return [...out.values()];
}

export const CLAUDE_DOC_NAMES = ['CLAUDE.md', 'AGENTS.md'];

export interface EffectiveRule {
  name: string;
  scope: string;
  file: string;
  globs: GlobMatch[];
  always: boolean;
  total: number;
}

export interface EffectivePlugin {
  key: string;
  user?: boolean;
  project?: boolean;
  local?: boolean;
  enabled: boolean;
  duplicate: boolean;
}

export interface EffectiveHook {
  event: string;
  matcher: string;
  command: string;
  source: string;
}

export interface Effective {
  memory: MemoryNode[];
  rules: EffectiveRule[];
  plugins: EffectivePlugin[];
  hooks: EffectiveHook[];
  capped: boolean;
}

type HookGroups = Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string; type?: string }> }>>;

const hookEntries = (hooks: unknown, source: string): EffectiveHook[] =>
  Object.entries((hooks && typeof hooks === 'object' ? hooks : {}) as HookGroups).flatMap(([event, groups]) =>
    (Array.isArray(groups) ? groups : []).flatMap(g => (g.hooks ?? []).map(h => ({ event, matcher: g.matcher ?? '', command: h.command ?? h.type ?? '', source })))
  );

export function pluginHooks(dir: string, key: string): EffectiveHook[] {
  const declared = readJson(path.join(dir, '.claude-plugin', 'plugin.json')).hooks;
  const json = readJson(path.join(dir, typeof declared === 'string' ? declared : path.join('hooks', 'hooks.json')));
  if (Array.isArray(json.modules)) return (json.modules as unknown[]).map(m => ({ event: 'mod', matcher: '', command: String(m), source: key }));
  return hookEntries(json.hooks ?? (declared && typeof declared === 'object' ? (declared as Record<string, unknown>).hooks ?? declared : {}), key);
}

export function effectiveHarness(global: HarnessScope, repo: HarnessScope): Effective {
  const setting = instructionFilesSetting(path.join(global.root, 'settings.json'));
  const repoMemory = [...repo.memory, ...nestedAgentsMd(repo.base)].map(rel => Object.assign(memoryTree(path.join(repo.base, rel), rel), { load: agentsMdLoad(repo.base, rel, setting) }));
  const memory = [memoryTree(path.join(global.root, 'CLAUDE.md'), '~/.claude/CLAUDE.md'), ...repoMemory].filter(n => n.exists);
  let capped = false;
  const rules = [
    ...markdownAssets(global, path.join(global.root, 'rules'), 'rule', true, stripMd).map(a => ({ a, scope: 'Global' })),
    ...markdownAssets(repo, path.join(repo.root, 'rules'), 'rule', true, stripMd).map(a => ({ a, scope: repo.label })),
  ].map(({ a, scope }) => {
    const globs = listOf(readMarkdown(a.file).data.paths);
    const m = matchGlobs(repo.base, globs);
    capped ||= m.capped;
    return { name: a.name, scope, file: a.file, globs: m.globs, always: !globs.length, total: m.total };
  });
  const user = readJson(path.join(global.root, 'settings.json'));
  const project = readJson(path.join(repo.root, 'settings.json'));
  const local = readJson(path.join(repo.root, 'settings.local.json'));
  const enabledOf = (s: Record<string, unknown>) => (s.enabledPlugins ?? {}) as Record<string, boolean>;
  const [u, p, l] = [enabledOf(user), enabledOf(project), enabledOf(local)];
  const plugins = [...new Set([...Object.keys(u), ...Object.keys(p), ...Object.keys(l)])]
    .sort((a, b) => a.localeCompare(b))
    .map(key => ({ key, user: u[key], project: p[key], local: l[key], enabled: (l[key] ?? p[key] ?? u[key]) === true, duplicate: u[key] === true && (p[key] === true || l[key] === true) }));
  const dirs = new Map(pluginDirs(global.root).filter(d => d.installed).map(d => [d.key, d.dir]));
  const hooks = [
    ...hookEntries(user.hooks, '~/.claude/settings.json'),
    ...hookEntries(project.hooks, '.claude/settings.json'),
    ...hookEntries(local.hooks, '.claude/settings.local.json'),
    ...plugins.filter(x => x.enabled && dirs.has(x.key)).flatMap(x => pluginHooks(dirs.get(x.key)!, x.key)),
  ];
  return { memory, rules, plugins, hooks, capped };
}

const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Repos the harness standard provider marks as keeping their copies: all `folders` present, or CLAUDE.md matching `claudeMdPattern`. */
export interface KeepCopies {
  folders?: string[];
  claudeMdPattern?: string;
}

export function keepsCopies(dir: string, keep: KeepCopies | undefined): string | undefined {
  if (!keep) return undefined;
  if (keep.folders?.length && keep.folders.every(f => isDir(path.join(dir, f)))) return `It has ${keep.folders.join(' and ')}, so it keeps its copies.`;
  const file = path.join(dir, 'CLAUDE.md');
  if (!keep.claudeMdPattern || !fs.existsSync(file)) return undefined;
  try {
    return new RegExp(keep.claudeMdPattern, 'i').test(readText(file)) ? 'Its CLAUDE.md says copies are kept.' : undefined;
  } catch {
    return undefined;
  }
}

export function claudeMdText(dir: string, expand = true): string | undefined {
  const file = path.join(dir, 'CLAUDE.md');
  if (!fs.existsSync(file)) return undefined;
  const text = readText(file);
  if (!expand) return text;
  return text
    .split(/\r?\n/)
    .map(l => {
      const m = /^@(\S+)\s*$/.exec(l);
      const inc = m ? path.join(dir, m[1]) : '';
      return inc && fs.existsSync(inc) ? readText(inc) : l;
    })
    .join('\n');
}

export function retireBlock(asset: Asset, repoDir: string | undefined, keep?: KeepCopies): string | undefined {
  if (asset.kind !== 'skill' && asset.kind !== 'agent') return 'Only skills and agents are retired.';
  const cowork = coworkBlock(asset.scope, 'retired');
  if (cowork) return cowork;
  if (!repoDir || asset.scope === 'global' || asset.scope.startsWith('plugin:')) return 'Only a repo copy is retired.';
  if (!asset.copies?.some(c => c.same && (c.scope === 'global' || c.scope.startsWith('plugin:')))) return 'It has no identical global or plugin copy.';
  return keepsCopies(repoDir, keep);
}

export const backupStamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export function retireAsset(asset: Asset, repoDir: string, backupRoot: string, stamp: string): string {
  const target = asset.dir ?? asset.file;
  const dest = path.join(backupRoot, stamp, path.basename(repoDir), path.relative(repoDir, target));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const isLink = fs.lstatSync(target).isSymbolicLink();
  // A link is backed up as the files it points to and removed as a link, never through its target.
  fs.cpSync(target, dest, { recursive: true, dereference: isLink });
  if (isLink) {
    try {
      fs.unlinkSync(target);
    } catch {
      fs.rmdirSync(target);
    }
  } else {
    fs.rmSync(target, { recursive: true, force: true });
  }
  return dest;
}

export interface PointerToken {
  line: number;
  start: number;
  end: number;
  token: string;
  kind: 'path' | 'skill' | 'agent';
}

const SKIP_POINTERS = new Set(['.tasks/todo.md', '.tasks/lessons.md']);

const isPathToken = (p: string) =>
  !SKIP_POINTERS.has(p) &&
  !p.endsWith('-') &&
  !/^(~|https?:|\$|-|@|<|\{|\/)/.test(p) &&
  !/[*<>{}|()"'=,]/.test(p) &&
  !p.replace(/^[A-Za-z]:[\\/]/, '').includes(':') &&
  (/^[A-Za-z]:[\\/]/.test(p) || p.includes('/'));

const wordsIn = (text: string) => text.replace(/`[^`]*`/g, ' ').split(/[^A-Za-z0-9'-]+/).filter(Boolean).length;

const wordAt = (text: string, re: RegExp, fromEnd: boolean) => {
  const hits = [...text.matchAll(re)];
  if (!hits.length) return Infinity;
  const gap = fromEnd ? wordsIn(text.slice(hits[hits.length - 1].index! + hits[hits.length - 1][0].length)) : wordsIn(text.slice(0, hits[0].index!));
  return gap <= 1 ? gap : Infinity;
};

export function pointerTokens(text: string): PointerToken[] {
  const out: PointerToken[] = [];
  let fence = false;
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      return;
    }
    if (fence) return;
    for (const m of line.matchAll(/`([^`\s]+)`/g)) {
      const token = m[1].replace(/[.,:;)]+$/, '');
      const start = m.index! + 1;
      const item = (kind: PointerToken['kind']) => out.push({ line: i, start, end: start + token.length, token, kind });
      if (/[\\/]/.test(token)) {
        if (isPathToken(token)) item('path');
        continue;
      }
      if (!/^[a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?$/.test(token) && !BUILTIN_AGENTS.includes(token)) continue;
      const before = line.slice(Math.max(0, m.index! - 40), m.index!).toLowerCase();
      const after = line.slice(m.index! + m[0].length, m.index! + m[0].length + 30).toLowerCase();
      if (/\b(?:leaf|leaves|references?|sections?)\b[^a-z]*$/.test(before.replace(/`[^`]*`/g, ' '))) continue;
      const agent = Math.min(wordAt(before, /\b(?:sub)?agents?\b/g, true), wordAt(after, /\b(?:sub)?agents?\b/g, false));
      const skill = Math.min(wordAt(before, /\bskills?\b/g, true), wordAt(after, /\bskills?\b/g, false));
      if (agent === Infinity && skill === Infinity) continue;
      item(agent <= skill ? 'agent' : 'skill');
    }
  });
  return out;
}

const suffixHit = (token: string, dirs: string[]) => {
  const t = token.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
  return dirs.some(dir => {
    const { files } = repoFiles(dir);
    return files.some(f => f === t || f.endsWith(`/${t}`) || f.startsWith(`${t}/`) || f.includes(`/${t}/`));
  });
};

export function deadPointers(text: string, baseDir: string, roster: Roster, kinds: PointerToken['kind'][] = ['path', 'skill', 'agent'], also: string[] = []): PointerToken[] {
  return pointerTokens(text).filter(t => {
    if (!kinds.includes(t.kind)) return false;
    if (t.kind === 'path') {
      if (/^[A-Za-z]:[\\/]/.test(t.token)) return !fs.existsSync(t.token);
      return !fs.existsSync(path.join(baseDir, t.token.replace(/^\.\//, ''))) && !suffixHit(t.token, [baseDir, ...also]);
    }
    const set = t.kind === 'skill' ? roster.skills : roster.agents;
    return !set.has(t.token) && !(t.kind === 'agent' && roster.skills.has(t.token)) && !(t.kind === 'skill' && roster.agents.has(t.token));
  });
}

export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

export function closest(name: string, pool: Iterable<string>, n = 3): string[] {
  const limit = Math.max(3, Math.floor(name.length / 3));
  return [...new Set(pool)]
    .map(p => ({ p, d: editDistance(name.toLowerCase(), p.toLowerCase()) }))
    .filter(x => x.d <= limit && x.p !== name)
    .sort((a, b) => a.d - b.d || a.p.localeCompare(b.p))
    .slice(0, n)
    .map(x => x.p);
}

export function pathCandidates(token: string, baseDir: string, n = 3): string[] {
  const base = path.posix.basename(token.replace(/\\/g, '/').replace(/\/$/, ''));
  const { files } = repoFiles(baseDir);
  const dirs = new Set(files.flatMap(f => f.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))));
  const pool = [...files, ...[...dirs].map(d => `${d}/`)];
  const same = pool.filter(p => path.posix.basename(p.replace(/\/$/, '')) === base);
  return (same.length ? same : closest(token, pool, n)).slice(0, n);
}
