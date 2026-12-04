// UI test of the Current limits block on the Claude Harness overview, run in a real, isolated VS Code (see harness.mjs). The
// limits come from the JSON file CLAUDE_HARNESS_USAGE_LIMITS names (a get_usage response), so no real claude is started.
// Set LIMITS_SHOTS to a folder to keep screenshots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { repoRoot } from './fixture.mjs';
import { Session } from './harness.mjs';

const s = new Session();
s.waitMs = 20000;
const T = { timeout: 180000 };
const SHOTS = process.env.LIMITS_SHOTS;
const shot = async name => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await s.screenshot(path.join(SHOTS, `${name}.png`));
};

let limitsFile;
const writeLimits = body => fs.writeFileSync(limitsFile, typeof body === 'string' ? body : JSON.stringify(body));
const HOUR = 36e5;
const SUBSCRIPTION = {
  subscription_type: 'pro',
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 24, resets_at: new Date(Date.now() + 2 * HOUR).toISOString() },
    seven_day: { utilization: 92, resets_at: new Date(Date.now() + 4 * 24 * HOUR).toISOString() },
    seven_day_opus: null
  }
};
const API_KEY = { subscription_type: null, rate_limits_available: false, rate_limits: null };

const limitRows = () =>
  s.ev(D =>
    [...D.querySelectorAll('.main-body .usage-limit')].map(r => ({
      text: r.innerText.replace(/\s+/g, ' '),
      now: r.querySelector('[role=meter]')?.getAttribute('aria-valuenow'),
      label: r.querySelector('[role=meter]')?.getAttribute('aria-label'),
      level: r.querySelector('.usage-limit-bar')?.className,
      width: r.querySelector('.usage-limit-fill')?.style.width
    }))
  );
const limitsText = () => s.ev(D => D.querySelector('.main-body .usage-limits')?.innerText.replace(/\s+/g, ' ') || '');
/** Writes the get_usage response, presses Refresh limits and waits for `done`. */
const refreshLimits = async (body, done) => {
  writeLimits(body);
  await s.mouse('.main-head .cmd-bar button', 'Refresh limits');
  return s.waitFor(done);
};

before(async () => {
  limitsFile = path.join(process.env.UI_ROOT || path.dirname(process.execPath), `usage-limits-${process.pid}.json`);
  fs.mkdirSync(path.dirname(limitsFile), { recursive: true });
  writeLimits(SUBSCRIPTION);
  // The VS Code under test inherits it.
  process.env.CLAUDE_HARNESS_USAGE_LIMITS = limitsFile;
  await s.start();
  await s.openPanel();
  await s.waitFor(D => D.querySelector('.overview-tabs'));
  await s.resize(1280);
  // The side bar (Explorer) closes right after the window loads.
  await s.chord('b', { ctrl: true });
});

after(async () => {
  await s.stop();
  fs.rmSync(limitsFile, { force: true });
});

afterEach(async t => {
  if (t.passed) return;
  try {
    await s.screenshot(path.join(s.root, 'failures', `${t.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.png`));
  } catch {}
});

test('a subscription: the overview shows Current limits between the tiles and the lists, one meter per window', T, async () => {
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness' && D.querySelectorAll('.main-body .usage-limit').length === 2);
  const order = await s.ev(D => {
    const kids = [...D.querySelector('.main-body').children];
    const at = sel => kids.findIndex(k => k.matches(sel) || k.querySelector(sel));
    return [at('.overview'), at('.usage-limits'), at('.overview-tabs')];
  });
  assert.ok(order[0] < order[1] && order[1] < order[2], order.join(','));
  const rows = await limitRows();
  assert.deepEqual(rows.map(r => r.now), ['24', '92']);
  assert.deepEqual(rows.map(r => r.width), ['24%', '92%']);
  assert.match(rows[0].text, /Session \(5 hr\) 24% Resets at/);
  assert.match(rows[1].text, /Weekly \(7 day\) 92% Resets \w{3}, \w{3} \d+ at/);
  assert.match(rows[0].label, /Session \(5 hr\), 24% used, Resets at/);
  assert.match(rows[1].level, /over/, 'over 90% uses the over-limit colour');
  await shot('limits-subscription');
});

test('the Usage history page and a repo page have no limits block', T, async () => {
  await s.mouse('.sidebar button', 'Usage history');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Usage history');
  assert.equal(await s.ev(D => D.querySelectorAll('.usage-limits').length), 0);
  await s.mouse('.sidebar .repo-head', 'shop-api');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'shop-api');
  assert.equal(await s.ev(D => D.querySelectorAll('.usage-limits').length), 0);
  await s.mouse('.sidebar button', 'Overview');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness' && D.querySelector('.usage-limits'));
});

test('an API key without caps: one line with the Console and the cap settings, no meters', T, async () => {
  await refreshLimits(API_KEY, D => /Signed in with an API key/.test(D.querySelector('.main-body .usage-limits')?.innerText || ''));
  assert.equal((await limitRows()).length, 0);
  const links = await s.ev(D => [...D.querySelectorAll('.main-body .usage-limits a')].map(a => a.textContent));
  assert.deepEqual(links, ['Spend limits in the Console', 'Set a cap']);
});

test('an API key with caps: spend of this machine against each set cap, over the cap shown as such', T, async () => {
  // One response an hour ago, so it falls in every window.
  const dir = s.fixture.repoDirs['shop-api'];
  const { projectSlug } = createRequire(import.meta.url)(path.join(repoRoot, 'out', 'src', 'repos-overview.js'));
  const folder = path.join(s.fixture.claude, 'projects', projectSlug(dir));
  fs.mkdirSync(folder, { recursive: true });
  const record = { type: 'assistant', uuid: 'caps-0', timestamp: new Date(Date.now() - HOUR).toISOString(), cwd: dir, sessionId: '99999999-0000-4000-8000-0000000000c0', message: { id: 'msg-caps-0', model: 'claude-opus-5-5', usage: { input_tokens: 1000, output_tokens: 1e6 }, content: [{ type: 'text', text: 'Done.' }] } };
  fs.writeFileSync(path.join(folder, 'caps-0.jsonl'), `${JSON.stringify(record)}\n`);
  s.settings({ 'claudeHarness.apiCaps.fiveHour': 0.01, 'claudeHarness.apiCaps.month': 1e6 });
  // VS Code reloads settings.json a moment after it changes: refresh until the caps are in.
  const keep = s.waitMs;
  s.waitMs = 3000;
  let shown = false;
  for (let i = 0; i < 8 && !shown; i++) {
    try {
      shown = await refreshLimits(API_KEY, D => D.querySelectorAll('.main-body .usage-limit').length === 2);
    } catch {}
  }
  s.waitMs = keep;
  assert.ok(shown, 'the cap bars appear once the settings are read');
  const rows = await limitRows();
  assert.match(rows[0].text, /^Last 5 hours/);
  assert.match(rows[0].text, /\$[\d.,]+ of \$0\.01/);
  assert.match(rows[0].text, />999%/);
  assert.equal(rows[0].width, '100%', 'the bar stops at full');
  assert.match(rows[0].level, /over/);
  assert.match(rows[1].text, /^This month .*Resets \w{3} 1/);
  assert.match(await limitsText(), /This machine's transcripts only/);
  await shot('limits-api-caps');
  s.settings({ 'claudeHarness.apiCaps.fiveHour': null, 'claudeHarness.apiCaps.month': null });
  fs.rmSync(path.join(folder, 'caps-0.jsonl'), { force: true });
});

test('an unexpected answer: the block says so and the overview still renders', T, async () => {
  await refreshLimits('{"something":1}', D => /unavailable with this Claude Code version/.test(D.querySelector('.main-body .usage-limits')?.innerText || ''));
  assert.ok(await s.ev(D => D.querySelectorAll('.main-body .overview .tile').length > 0));
  writeLimits(SUBSCRIPTION);
});
