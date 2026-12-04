import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { globalScope, installsFor, otherProjects, repoScope, scan } from '../../src/harness';
import { marketSourceTarget, marketplaceAddCommand, marketplaceHealth, pluginCommand, pluginParts, uninstallScope } from '../../src/repos-overview';

test('marketSourceTarget opens GitHub and git sources on the web and a folder source on disk', () => {
  assert.deepEqual(marketSourceTarget({ kind: 'github', source: 'anthropics/claude-plugins-official', location: '' }), { url: 'https://github.com/anthropics/claude-plugins-official' });
  assert.deepEqual(marketSourceTarget({ kind: 'git', source: 'git@gitlab.com:team/market.git', location: '' }), { url: 'https://gitlab.com/team/market' });
  assert.deepEqual(marketSourceTarget({ kind: 'url', source: 'https://example.com/m.git', location: '' }), { url: 'https://example.com/m' });
  assert.deepEqual(marketSourceTarget({ kind: 'directory', source: 'D:/market', location: 'D:/market' }), { folder: 'D:/market' });
  assert.equal(marketSourceTarget({ kind: 'github', source: 'not a repo', location: '' }), undefined);
  assert.equal(marketSourceTarget({ kind: 'git', source: 'javascript:alert(1)', location: '' }), undefined);
});

test('pluginParts lists skills, agents, nested commands, MCP servers and hooks, and nothing for a missing folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-parts-'));
  const write = (rel: string, text = '') => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  write('skills/review/SKILL.md');
  write('skills/empty/README.md');
  write('agents/checker.md');
  write('commands/code-review.md');
  write('commands/git/push.md');
  write('.mcp.json', JSON.stringify({ mcpServers: { docs: {} } }));
  write('hooks/hooks.json', '{}');
  write('.lsp.json', JSON.stringify({ java: { command: 'jdtls' } }));
  write('output-styles/terse.md');
  assert.deepEqual(pluginParts(dir), { skills: ['review'], agents: ['checker'], commands: ['code-review', 'git:push'], mcp: ['docs'], hooks: true, lsp: ['java'], outputStyles: ['terse'] });
  assert.equal(pluginParts(path.join(dir, 'missing')), undefined);
});

/** A Claude folder whose registry holds the given installs, and two repos: `here` and `there`. */
function fixture(plugins: Record<string, unknown[]>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-scope-'));
  const here = path.join(root, 'repos', 'here');
  const there = path.join(root, 'repos', 'sdk-java');
  for (const d of [here, there]) fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(path.join(root, 'plugins'), { recursive: true });
  const fill = (v: unknown): unknown => (typeof v === 'string' ? v.replace('$HERE', here).replace('$THERE', there) : v);
  const resolved = Object.fromEntries(Object.entries(plugins).map(([k, list]) => [k, list.map(e => Object.fromEntries(Object.entries(e as object).map(([a, b]) => [a, fill(b)])))]));
  fs.writeFileSync(path.join(root, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: resolved }));
  return { root, here, there };
}

test('installsFor counts user installs everywhere and project or local installs only in their repo', () => {
  const { root, here, there } = fixture({
    'u@m': [{ scope: 'user', version: '1.0.0' }],
    'l@m': [{ scope: 'local', projectPath: '$HERE', version: '2.0.0' }],
    'x@m': [{ scope: 'local', projectPath: '$THERE' }],
    'p@m': [{ scope: 'project', projectPath: '$HERE' }],
    'n@m': [{ scope: 'project' }],
  });
  assert.equal(installsFor(root, 'u@m').length, 1);
  assert.equal(installsFor(root, 'u@m', here).length, 1);
  assert.equal(installsFor(root, 'l@m', here).length, 1);
  assert.equal(installsFor(root, 'l@m').length, 0);
  assert.equal(installsFor(root, 'x@m', here).length, 0);
  assert.deepEqual(otherProjects(root, 'x@m', here), [there]);
  assert.equal(installsFor(root, 'p@m', here).length, 1);
  // An entry without projectPath belongs to no repo and is named "unknown".
  assert.equal(installsFor(root, 'n@m', here).length, 0);
  assert.deepEqual(otherProjects(root, 'n@m', here), ['unknown']);
  assert.equal(installsFor(root, 'missing@m', here).length, 0);
});

test('installsFor matches a Windows path written with other case and separators', { skip: process.platform !== 'win32' }, () => {
  const { root, here } = fixture({ 'l@m': [{ scope: 'local', projectPath: '$HERE' }] });
  const odd = here.replace(/\\/g, '/').toUpperCase() + '/';
  assert.equal(installsFor(root, 'l@m', odd).length, 1);
});

test('a local install for the repo is listed in that repo, not in the global scope', () => {
  const { root, here } = fixture({ 'l@m': [{ scope: 'local', projectPath: '$HERE', version: '2.0.0' }], 'u@m': [{ scope: 'user', version: '1.0.0' }] });
  const plugins = (cats: ReturnType<typeof scan>) => cats.find(c => c.kind === 'plugin')!.items.map(a => a.name);
  assert.deepEqual(plugins(scan(globalScope(root))), ['u@m']);
  assert.deepEqual(plugins(scan(repoScope(here, path.join(root, 'user.json'), root))), ['l@m']);
});

test('marketplaceHealth counts installs of the open repo and names the other projects', () => {
  const { root, here, there } = fixture({ 'p@m': [{ scope: 'local', projectPath: '$THERE', version: '1.0.0' }], 'q@m': [{ scope: 'local', projectPath: '$HERE', version: '1.0.0' }] });
  const market = path.join(root, 'market');
  fs.mkdirSync(path.join(market, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(market, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'm', plugins: [{ name: 'p', source: './p' }, { name: 'q', source: './q' }] }));
  fs.writeFileSync(path.join(root, 'plugins', 'known_marketplaces.json'), JSON.stringify({ m: { source: { source: 'directory', path: market }, installLocation: market } }));
  const [m] = marketplaceHealth(root, here);
  const p = m.plugins.find(x => x.name === 'p')!;
  const q = m.plugins.find(x => x.name === 'q')!;
  assert.equal(p.installed, undefined);
  assert.deepEqual(p.elsewhere, [there]);
  assert.equal(q.installed, '1.0.0');
  assert.equal(q.elsewhere, undefined);
});

test('install and uninstall pass the install scope, local included', () => {
  assert.equal(pluginCommand('install', 'p@m', 'local'), 'plugin install p@m --scope local');
  assert.equal(pluginCommand('uninstall', 'p@m', uninstallScope([{ scope: 'local' }], true)), 'plugin uninstall p@m --scope local');
  assert.equal(uninstallScope([{ scope: 'project' }], true), 'project');
  assert.equal(uninstallScope([], true), 'project');
  assert.equal(uninstallScope([{ scope: 'user' }], false), 'user');
});

test('marketplaceAddCommand quotes folders and gives nothing when cancelled', () => {
  assert.equal(marketplaceAddCommand('github', 'owner/repo'), 'plugin marketplace add owner/repo');
  assert.equal(marketplaceAddCommand('git', 'https://x/y.git'), 'plugin marketplace add https://x/y.git');
  assert.equal(marketplaceAddCommand('folder', 'D:\\market'), 'plugin marketplace add "D:\\market"');
  assert.equal(marketplaceAddCommand('github', undefined), undefined);
  assert.equal(marketplaceAddCommand('folder', '  '), undefined);
});
