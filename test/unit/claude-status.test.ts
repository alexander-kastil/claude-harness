import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  CHANGELOG_RAW_URL, CHECK_INTERVAL_MS, DIST_TAGS_URL, checkClaude, compareVersions, detectInstall, isClaudeTerminal, isFresh,
  parseVersion, readAutoUpdates, readChannel, shouldNotify, StatusCache, sliceChangelog, updateAvailable, updateCommand,
  type CheckIO, type ClaudeStatus, type RunResult
} from '../../src/claude-status';

// 1.1
test('parseVersion reads the first x.y.z of claude --version', () => {
  assert.equal(parseVersion('2.1.334 (Claude Code)\n'), '2.1.334');
  assert.equal(parseVersion('no version'), undefined);
  assert.equal(parseVersion(undefined), undefined);
});

test('compareVersions orders numerically, not as text', () => {
  assert.ok(compareVersions('2.1.10', '2.1.9') > 0);
  assert.ok(compareVersions('2.0.99', '2.1.0') < 0);
  assert.equal(compareVersions('2.1.334', '2.1.334'), 0);
  assert.ok(compareVersions('3.0.0', '2.99.99') > 0);
});

const CHANGELOG = [
  '# Changelog', '', '## 2.1.336', '', '- Added C', '', '## 2.1.335', '- Fixed B', '', '## 2.1.334', '- Old A', '', '## 2.1.333', '- Older'
].join('\r\n');

test('sliceChangelog keeps installed < v <= latest, newest first', () => {
  const entries = sliceChangelog(CHANGELOG, '2.1.334', '2.1.336');
  assert.deepEqual(entries.map(e => e.version), ['2.1.336', '2.1.335']);
  assert.equal(entries[0].markdown, '- Added C');
  assert.deepEqual(sliceChangelog(CHANGELOG, '2.1.334', '2.1.335').map(e => e.version), ['2.1.335']);
  assert.deepEqual(sliceChangelog(CHANGELOG, '2.1.336', '2.1.336'), []);
  assert.deepEqual(sliceChangelog('no headings', '1.0.0', '2.0.0'), []);
});

// 1.2
test('detectInstall tells native from npm by the executable path', () => {
  const winHome = 'C:\\Users\\me';
  assert.equal(detectInstall('C:\\Users\\me\\.local\\bin\\claude.exe', winHome), 'native');
  assert.equal(detectInstall('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd', winHome), 'npm');
  assert.equal(detectInstall('/home/me/.local/bin/claude', '/home/me'), 'native');
  assert.equal(detectInstall('/home/me/.claude/local/claude', '/home/me'), 'native');
  assert.equal(detectInstall('/usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js', '/home/me'), 'npm');
  assert.equal(detectInstall('/opt/homebrew/bin/claude', '/Users/me'), 'unknown');
  assert.equal(detectInstall(undefined), 'unknown');
});

test('updateCommand matches the install method', () => {
  assert.equal(updateCommand('native'), 'claude update');
  assert.equal(updateCommand('npm'), 'npm install -g @anthropic-ai/claude-code@latest');
  assert.equal(updateCommand('unknown'), 'claude update');
});

// 1.3
test('readChannel defaults to latest when the setting is missing or malformed', () => {
  assert.equal(readChannel(undefined), 'latest');
  assert.equal(readChannel('{ not json'), 'latest');
  assert.equal(readChannel('{}'), 'latest');
  assert.equal(readChannel('{ "autoUpdatesChannel": 3 }'), 'latest');
  assert.equal(readChannel('// comment\n{ "autoUpdatesChannel": "stable" }'), 'stable');
});

test('readAutoUpdates is undefined unless the file says true or false', () => {
  assert.equal(readAutoUpdates(undefined), undefined);
  assert.equal(readAutoUpdates('garbage'), undefined);
  assert.equal(readAutoUpdates('{}'), undefined);
  assert.equal(readAutoUpdates('{ "autoUpdates": false }'), false);
  assert.equal(readAutoUpdates('{ "autoUpdates": true }'), true);
});

// 1.4
const HOME = '/home/me';
const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '' });
const fail: RunResult = { code: 1, stdout: '', stderr: 'not found' };

function io(opts: { version?: string; where?: string; tags?: string | Error; changelog?: string | Error; files?: Record<string, string>; platform?: NodeJS.Platform; cmdVersion?: string }): CheckIO & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    platform: opts.platform ?? 'linux',
    home: HOME,
    now: () => 1000,
    readFile: f => opts.files?.[f.replace(/\\/g, '/')],
    run: async (cmd, args) => {
      if (cmd === 'claude') return opts.version ? ok(`${opts.version} (Claude Code)\n`) : fail;
      if (cmd === 'claude.cmd') return opts.cmdVersion ? ok(`${opts.cmdVersion} (Claude Code)\n`) : fail;
      if (cmd === 'where' || (cmd === 'sh' && args[1]?.includes('command -v'))) return opts.where ? ok(`${opts.where}\n`) : fail;
      return fail;
    },
    fetchText: async url => {
      fetched.push(url);
      const v = url === DIST_TAGS_URL ? opts.tags : url === CHANGELOG_RAW_URL ? opts.changelog : undefined;
      if (v instanceof Error) throw v;
      if (v === undefined) throw new Error('unexpected url');
      return v;
    }
  };
}

const TAGS = JSON.stringify({ stable: '2.1.331', latest: '2.1.336', next: '2.1.336' });

test('checkClaude: up to date fetches no changelog', async () => {
  const fake = io({ version: '2.1.336', where: `${HOME}/.local/bin/claude`, tags: TAGS });
  const s = await checkClaude(fake);
  assert.equal(s.installed, '2.1.336');
  assert.equal(s.latest, '2.1.336');
  assert.equal(s.install, 'native');
  assert.equal(updateAvailable(s), false);
  assert.equal(s.changelog, undefined);
  assert.deepEqual(fake.fetched, [DIST_TAGS_URL]);
});

test('checkClaude: update available brings the changelog in between, and the channel and auto-updater', async () => {
  const files = {
    [path.join(HOME, '.claude', 'settings.json').replace(/\\/g, '/')]: '{ "autoUpdatesChannel": "latest" }',
    [path.join(HOME, '.claude.json').replace(/\\/g, '/')]: '{ "autoUpdates": false }'
  };
  const s = await checkClaude(io({ version: '2.1.334', where: `${HOME}/.local/bin/claude`, tags: TAGS, changelog: CHANGELOG, files }));
  assert.equal(s.latest, '2.1.336');
  assert.equal(s.autoUpdates, false);
  assert.equal(updateAvailable(s), true);
  assert.deepEqual(s.changelog?.map(e => e.version), ['2.1.336', '2.1.335']);
});

test('checkClaude: the stable channel reads the stable tag', async () => {
  const files = { [path.join(HOME, '.claude', 'settings.json').replace(/\\/g, '/')]: '{ "autoUpdatesChannel": "stable" }' };
  const s = await checkClaude(io({ version: '2.1.331', tags: TAGS, files }));
  assert.equal(s.channel, 'stable');
  assert.equal(s.latest, '2.1.331');
});

test('checkClaude: claude missing leaves installed empty and no update', async () => {
  const s = await checkClaude(io({ tags: TAGS }));
  assert.equal(s.installed, undefined);
  assert.equal(s.latest, '2.1.336');
  assert.equal(updateAvailable(s), false);
});

test('checkClaude: an npm install on Windows is found through claude.cmd', async () => {
  const s = await checkClaude(io({ cmdVersion: '2.1.330', platform: 'win32', where: 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd', tags: TAGS, changelog: CHANGELOG }));
  assert.equal(s.installed, '2.1.330');
  assert.equal(s.install, 'npm');
});

test('checkClaude: a registry failure keeps the installed version and sets an error', async () => {
  const s = await checkClaude(io({ version: '2.1.334', tags: new Error('registry.npmjs.org did not answer in 10 s.') }));
  assert.equal(s.installed, '2.1.334');
  assert.equal(s.latest, undefined);
  assert.match(s.error ?? '', /did not answer/);
});

test('checkClaude: a changelog failure keeps the update and sets changelogError', async () => {
  const s = await checkClaude(io({ version: '2.1.334', tags: TAGS, changelog: new Error('raw.githubusercontent.com answered 429.') }));
  assert.equal(updateAvailable(s), true);
  assert.equal(s.changelog, undefined);
  assert.match(s.changelogError ?? '', /429/);
});

// 2.1, 2.2, 2.3
test('a fresh cache is reused for 6 hours', () => {
  const s = { checkedAt: 1000 } as ClaudeStatus;
  assert.equal(isFresh(s, 1000 + CHECK_INTERVAL_MS - 1), true);
  assert.equal(isFresh(s, 1000 + CHECK_INTERVAL_MS), false);
  assert.equal(isFresh(undefined, 1000), false);
  assert.equal(isFresh(s, 500), false, 'a clock that went back is not fresh');
});

test('StatusCache: a fresh cache skips the check, force and a stale cache check again, callers share one check', async () => {
  let stored: ClaudeStatus | undefined;
  let checks = 0;
  let now = 1000;
  const cache = new StatusCache(
    { get: () => stored, set: s => void (stored = s) },
    async () => ({ installed: '2.1.334', latest: '2.1.336', channel: 'latest', install: 'native', checkedAt: now, n: ++checks }) as ClaudeStatus,
    () => now
  );
  await Promise.all([cache.get(), cache.get()]);
  assert.equal(checks, 1, 'two callers at once share one check');
  now += 60_000;
  await cache.get();
  assert.equal(checks, 1, 'fresh: no check');
  await cache.get(true);
  assert.equal(checks, 2, 'force checks again');
  now += CHECK_INTERVAL_MS;
  await cache.get();
  assert.equal(checks, 3, 'stale: checks again');
  await cache.clear();
  assert.equal(cache.cached(), undefined);
});

test('Claude terminals are recognised by the names the harness gives them', () => {
  for (const name of ['Claude', 'Claude (2)', 'Analyze: fix login', 'Continue: x', 'Remote: y', 'claude', 'claude.exe']) assert.equal(isClaudeTerminal(name), true, name);
  for (const name of ['powershell', 'Claude update', 'Rename market', 'Sign in: x', 'bash']) assert.equal(isClaudeTerminal(name), false, name);
});

test('notify only a newer version, not yet notified, with the setting on', () => {
  const s = { installed: '2.1.334', latest: '2.1.336' } as ClaudeStatus;
  assert.equal(shouldNotify(s, undefined, true), true);
  assert.equal(shouldNotify(s, '2.1.336', true), false);
  assert.equal(shouldNotify(s, '2.1.335', true), true);
  assert.equal(shouldNotify(s, undefined, false), false);
  assert.equal(shouldNotify({ ...s, latest: '2.1.334' }, undefined, true), false);
  assert.equal(shouldNotify({ ...s, latest: undefined }, undefined, true), false);
});
