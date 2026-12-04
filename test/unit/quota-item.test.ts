import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { countedWindows, hoverRows, itemLevel, nextReading, planName, statusText, usageLabel } from '../../src/quota-text';
import { LimitsCache, type UsageLimits } from '../../src/usage-limits';

const root = path.resolve(__dirname, '../../..');
const quota = fs.readFileSync(path.join(root, 'src/quota.ts'), 'utf8');
const extension = fs.readFileSync(path.join(root, 'src/extension.ts'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const now = Date.UTC(2026, 11, 3, 12);
const sub = (plan?: string): UsageLimits => ({
  auth: 'subscription',
  plan,
  checkedAt: now,
  windows: [
    { id: 'five_hour', label: 'Session (5 hr)', utilization: 0.24, resetsAt: now + 3600_000 },
    { id: 'seven_day', label: 'Weekly (7 day)', utilization: 0.4, resetsAt: now + 86400_000 },
    { id: 'seven_day_opus', label: 'Weekly Opus', utilization: 0.95 }
  ]
});

test('the item reads through the CLI only: no credentials file, no endpoint', () => {
  assert.ok(!quota.includes('.credentials.json'));
  assert.ok(!quota.includes('api.anthropic.com'));
  assert.ok(!quota.includes('User-Agent'));
  assert.match(extension, /registerQuota\(\{ read: force => usageLimits\.get\(force\)/);
});

test('the last reading is restored from globalState', () => {
  assert.match(quota, /deps\.state\?\.get/);
  assert.match(quota, /deps\.state\?\.update/);
  assert.match(extension, /registerQuota\(\{[^}]*state: context\.globalState/);
});

test('a subscription shows the plan, the session and the week', () => {
  assert.equal(statusText(sub('max')), '$(dashboard) Usage-Max 5h 24% · wk 40%');
  assert.equal(statusText(sub('pro')), '$(dashboard) Usage-Pro 5h 24% · wk 40%');
});

test('a subscription the CLI names no plan for says Usage', () => {
  assert.equal(statusText(sub()), '$(dashboard) Usage 5h 24% · wk 40%');
  assert.equal(planName(sub()), undefined);
  assert.equal(planName(sub('max')), 'Max plan');
});

test('per-model windows stay out of the text and the colour', () => {
  assert.deepEqual(countedWindows(sub('max')).map(w => w.id), ['five_hour', 'seven_day']);
});

test('an API key with caps shows the configured caps only, in order', () => {
  const l: UsageLimits = {
    auth: 'apiKey',
    checkedAt: now,
    windows: [
      { id: 'month', label: 'This month', utilization: 0.12, spent: 12, cap: 100, resetsAt: now + 86400_000 },
      { id: 'five_hour', label: 'Last 5 hours', utilization: 0.3, spent: 3, cap: 10 }
    ]
  };
  assert.equal(statusText(l), '$(dashboard) Usage-API 5h 30% · mo 12%');
  assert.equal(usageLabel(l), 'Usage-API');
});

test("a cap's 7 days is 7d, not the plan's wk", () => {
  const l: UsageLimits = { auth: 'apiKey', checkedAt: now, windows: [{ id: 'seven_day', label: 'Last 7 days', utilization: 0.4, spent: 20, cap: 50 }, { id: 'thirty_day', label: 'Last 30 days', utilization: 0.5, spent: 50, cap: 100 }] };
  assert.equal(statusText(l), '$(dashboard) Usage-API 7d 40% · 30d 50%');
});

test('an API key without caps, an error or no reading hides the item', () => {
  assert.equal(statusText({ auth: 'apiKey', checkedAt: now, windows: [] }), '');
  assert.equal(statusText({ auth: 'unknown', checkedAt: now, windows: [], error: 'x' }), '');
  assert.equal(statusText(undefined), '');
});

test('the item is named Claude usage and toggles the panel on the overview', () => {
  assert.match(quota, /item\.name = 'Claude usage'/);
  assert.match(quota, /item\.command = 'claudeHarness\.toggleUsage'/);
  assert.match(extension, /status\.command = 'claudeHarness\.toggle'/);
});

test('both toggle commands are declared and hidden in the palette', () => {
  for (const id of ['claudeHarness.toggle', 'claudeHarness.toggleUsage']) {
    assert.ok(pkg.contributes.commands.some((c: { command: string }) => c.command === id), id);
    assert.ok(pkg.contributes.menus.commandPalette.some((c: { command: string; when: string }) => c.command === id && c.when === 'false'), `${id} hidden`);
  }
});

test('the status bar and the panel share one read: a forced read serves a later plain one', async () => {
  let reads = 0;
  const cache = new LimitsCache(async () => (reads++, sub('max')), () => now);
  await cache.get(true);
  const later = await cache.get(false);
  assert.equal(reads, 1);
  assert.equal(statusText(later), '$(dashboard) Usage-Max 5h 24% · wk 40%');
});

test('with an API key the shared read carries the caps, and a cleared cache reads the new ones', async () => {
  let cap = 10;
  const cache = new LimitsCache(async () => ({ auth: 'apiKey', checkedAt: now, windows: [{ id: 'five_hour', label: 'Last 5 hours', utilization: 3 / cap, spent: 3, cap }] }), () => now);
  assert.equal(statusText(await cache.get(true)), '$(dashboard) Usage-API 5h 30%');
  cap = 20;
  cache.clear();
  assert.equal(statusText(await cache.get(false)), '$(dashboard) Usage-API 5h 15%');
});

test('the item colour follows quota.warnPercent: a session at 65% warns at 60', () => {
  const l: UsageLimits = { auth: 'subscription', plan: 'pro', checkedAt: now, windows: [{ id: 'five_hour', label: 'Session (5 hr)', utilization: 0.65, resetsAt: now + 3600_000 }] };
  assert.equal(itemLevel(l, { warn: 75, crit: 90 }), 'ok');
  assert.equal(itemLevel(l, { warn: 60, crit: 85 }), 'high');
  // A per-model window never colours the item.
  assert.equal(itemLevel(sub('max'), { warn: 75, crit: 90 }), 'ok');
});

test('the hover rows carry the levels of the configured thresholds and the per-model section', () => {
  const rows = hoverRows(sub('max'), now, { warn: 60, crit: 85 });
  assert.deepEqual(rows.map(r => [r.label, r.level, r.first]), [['Session (5 hr)', 'ok', true], ['Weekly (7 day)', 'ok', false], ['Weekly Opus', 'critical', true]]);
  assert.equal(rows[0].left, '01:00');
  assert.equal(rows[1].left, '01:00:00');
});

test('cap windows in the hover: USD against the cap, no tick or countdown on a rolling cap, both on the month', () => {
  const l: UsageLimits = {
    auth: 'apiKey',
    checkedAt: now,
    windows: [
      { id: 'seven_day', label: 'Last 7 days', utilization: 0.4, spent: 20, cap: 50 },
      { id: 'month', label: 'This month', utilization: 0.12, spent: 12, cap: 100, resetsAt: Date.UTC(2027, 0, 1) }
    ]
  };
  const [week, month] = hoverRows(l, now, { warn: 75, crit: 90 });
  assert.deepEqual([week.amount, week.elapsed, week.left], ['$20 of $50', undefined, '']);
  assert.equal(month.amount, '$12 of $100');
  assert.ok(month.elapsed !== undefined && month.left !== '');
});

test('a failed read keeps the last values, marked stale, and counts the failure', () => {
  const good = sub('max');
  let r = nextReading({ limits: undefined, stale: false, failures: 0 }, good);
  assert.deepEqual(r, { limits: good, stale: false, failures: 0 });
  r = nextReading(r, { auth: 'unknown', windows: [], checkedAt: now, error: 'Claude Code did not answer in time.' });
  assert.deepEqual(r, { limits: good, stale: true, failures: 1 });
  assert.match(statusText(r.limits), /5h 24%/);
  r = nextReading(r, undefined);
  assert.equal(r.failures, 2);
  assert.deepEqual(nextReading({ limits: undefined, stale: false, failures: 0 }, undefined), { limits: undefined, stale: false, failures: 1 });
});

test('the reading of earlier versions is dropped from globalState', () => {
  assert.match(quota, /OLD_SAVED = 'quota\.lastReading'/);
  assert.match(quota, /deps\.state\.update\(OLD_SAVED, undefined\)/);
});
