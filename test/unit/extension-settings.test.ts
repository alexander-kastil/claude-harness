import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { OPEN_EXTENSION_SETTINGS, extensionSettingsQuery, openExtensionSettings } from '../../src/extension-settings';

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'package.json'), 'utf8'));

test('the Settings query filters by the extension id', () => {
  assert.equal(extensionSettingsQuery(`${pkg.publisher}.${pkg.name}`), '@ext:integrations-at.claude-harness');
});

test('the command opens the Settings editor with the extension filter', () => {
  const calls: unknown[][] = [];
  openExtensionSettings((...args: unknown[]) => calls.push(args), 'integrations-at.claude-harness');
  assert.deepEqual(calls, [['workbench.action.openSettings', '@ext:integrations-at.claude-harness']]);
});

test('the Usage & quota group holds every usage setting, in order, and General none of them', () => {
  const groups: { title: string; properties: Record<string, { order: number }> }[] = pkg.contributes.configuration;
  const keysOf = (title: string) => {
    const g = groups.find(x => x.title === title);
    assert.ok(g, `${title} group`);
    return Object.entries(g.properties).sort((a, b) => a[1].order - b[1].order).map(([k]) => k.replace('claudeHarness.', ''));
  };
  assert.deepEqual(keysOf('Usage & quota'), ['quota.enabled', 'quota.warnPercent', 'quota.criticalPercent', 'quota.activeRefreshSeconds', 'quota.idleRefreshSeconds', 'plan', 'weekStart', 'apiCaps.fiveHour', 'apiCaps.sevenDay', 'apiCaps.thirtyDay', 'apiCaps.month']);
  assert.ok(!keysOf('General').some(k => k === 'plan' || k === 'weekStart' || k.startsWith('apiCaps.')));
  assert.ok(!groups.some(g => g.title === 'Quota'));
});

test('the palette command is declared as Open Harness Settings in the Claude Harness category', () => {
  const cmd = pkg.contributes.commands.find((c: { command: string }) => c.command === OPEN_EXTENSION_SETTINGS);
  assert.ok(cmd, 'declared');
  assert.equal(cmd.title, 'Open Harness Settings');
  assert.equal(cmd.category, 'Claude Harness');
});

test('the status bar refresh defaults are 120 s active and 300 s idle', () => {
  const props = Object.assign({}, ...pkg.contributes.configuration.map((g: { properties: object }) => g.properties));
  assert.equal(props['claudeHarness.quota.activeRefreshSeconds'].default, 120);
  assert.equal(props['claudeHarness.quota.idleRefreshSeconds'].default, 300);
});
