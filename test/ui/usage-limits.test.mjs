// UI test of the Current limits block on the Claude Harness overview, run in a real, isolated VS Code (see harness.mjs). The
// limits come from the JSON file CLAUDE_HARNESS_USAGE_LIMITS names (a get_usage response), so no real claude is started.
// Set LIMITS_SHOTS to a folder to keep screenshots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { repoRoot } from './fixture.mjs';
import { Session, sleep } from './harness.mjs';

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
    [...D.querySelectorAll('.main-body .usage-limit:not(.usage-limit-model)')].map(r => ({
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

/** Positions in the page body of the limits block, the tiles and the list tabs. */
const blockOrder = () =>
  s.ev(D => {
    const kids = [...D.querySelector('.main-body').children];
    const at = sel => kids.findIndex(k => k.matches(sel) || k.querySelector(sel));
    return { limits: at('.usage-limits'), tiles: at('.overview'), tabs: at('.overview-tabs') };
  });

test('a subscription: the overview shows Current limits first, above the tiles, one meter per window', T, async () => {
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness' && D.querySelectorAll('.main-body .usage-limit:not(.usage-limit-model)').length === 2);
  const order = await blockOrder();
  assert.ok(order.limits >= 0 && order.limits < order.tiles && order.tiles < order.tabs, JSON.stringify(order));
  const rows = await limitRows();
  assert.deepEqual(rows.map(r => r.now), ['24', '92']);
  assert.deepEqual(rows.map(r => r.width), ['24%', '92%']);
  assert.match(rows[0].text, /Session \(5 hr\) 24% Resets /);
  assert.match(rows[1].text, /Weekly \(7 day\) 92% Resets \w{3}, \w{3} \d+ at/);
  assert.match(rows[0].label, /Session \(5 hr\), 24% used, Resets /);
  assert.match(rows[1].level, /over/, 'over 90% uses the over-limit colour');
  // The heading names the plan, as the status bar item and its hover do.
  assert.equal(await s.ev(D => D.querySelector('.main-body .usage-limits .group-label')?.textContent), 'Current limits · Pro plan');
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

/** A transcript of the fixture's shop-api repo holding one response per [model, output tokens, uuid], an hour ago. */
const writeResponses = (name, responses) => {
  const dir = s.fixture.repoDirs['shop-api'];
  const { projectSlug } = createRequire(import.meta.url)(path.join(repoRoot, 'out', 'src', 'repos-overview.js'));
  const folder = path.join(s.fixture.claude, 'projects', projectSlug(dir));
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.jsonl`);
  const at = new Date(Date.now() - HOUR).toISOString();
  const lines = responses.map(([model, output, id]) =>
    JSON.stringify({ type: 'assistant', uuid: id, timestamp: at, cwd: dir, sessionId: '99999999-0000-4000-8000-0000000000d0', message: { id: `msg-${id}`, model, usage: { input_tokens: 1000, output_tokens: output }, content: [{ type: 'text', text: 'Done.' }] } })
  );
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
};

test('a window splits by model: collapsed at first, opened by its toggle, kept open across a refresh', T, async () => {
  const file = writeResponses('split-0', [['claude-opus-5-5', 2e5, 'split-a'], ['claude-sonnet-5-5', 1e5, 'split-b']]);
  const body = {
    ...SUBSCRIPTION,
    rate_limits: {
      // The session started 30 minutes ago, after the responses: nothing local to split.
      five_hour: { utilization: 24, resets_at: new Date(Date.now() + 4.5 * HOUR).toISOString() },
      seven_day: { utilization: 40, resets_at: new Date(Date.now() + 4 * 24 * HOUR).toISOString() },
      seven_day_opus: { utilization: 30, resets_at: new Date(Date.now() + 4 * 24 * HOUR).toISOString() }
    }
  };
  await refreshLimits(body, D => D.querySelectorAll('.main-body .usage-limit:not(.usage-limit-model)').length === 3 && D.querySelector('.main-body .usage-limit-toggle'));
  const toggles = () =>
    s.ev(D => [...D.querySelectorAll('.main-body .usage-limit-toggle')].map(b => ({ text: b.innerText.trim(), expanded: b.getAttribute('aria-expanded'), controls: b.getAttribute('aria-controls') })));
  const visibleModels = () =>
    s.ev(D => [...D.querySelectorAll('.main-body .usage-limit-model')].filter(r => r.firstElementChild.getClientRects().length > 0).map(r => r.innerText.replace(/\s+/g, ' ').trim()));
  // Only the 7-day window: the session has no local spend in its span, Weekly Opus is a model's own window.
  assert.deepEqual((await toggles()).map(t => [t.text, t.expanded]), [['Weekly (7 day)', 'false']]);
  assert.deepEqual(await visibleModels(), []);
  await s.mouse('.main-body .usage-limit-toggle', 'Weekly (7 day)');
  await s.waitFor(D => D.querySelector('.main-body .usage-limit-toggle')?.getAttribute('aria-expanded') === 'true');
  const rows = await visibleModels();
  // The fixture's own transcripts may add models of their own; the two written here come costliest first.
  for (const r of rows) assert.match(r, /^.+ (<0\.1|\d+\.\d)% \S+$/);
  const opus = rows.findIndex(r => r.startsWith('Opus 5.5 '));
  const sonnet = rows.findIndex(r => r.startsWith('Sonnet 5.5 '));
  assert.ok(opus >= 0 && sonnet > opus, rows.join(' | '));
  const sum = rows.reduce((n, r) => n + Number(/ (\d+\.\d)%/.exec(r)?.[1] ?? 0), 0);
  assert.ok(Math.abs(sum - 40) <= 0.1 * rows.length, `the slices add up to the window: ${sum}`);
  await shot('limits-by-model');
  await refreshLimits({ ...body, rate_limits: { ...body.rate_limits, seven_day: { ...body.rate_limits.seven_day, utilization: 41 } } }, D =>
    D.querySelector('.main-body .usage-limit [aria-valuenow="41"]')
  );
  assert.deepEqual((await toggles()).map(t => t.expanded), ['true']);
  assert.equal((await visibleModels()).length, rows.length);
  fs.rmSync(file, { force: true });
  await refreshLimits(SUBSCRIPTION, D => !D.querySelector('.main-body .usage-limit [aria-valuenow="41"]'));
});

test('an API key without caps: one line with the Console and the cap settings, no meters', T, async () => {
  await refreshLimits(API_KEY, D => /Signed in with an API key/.test(D.querySelector('.main-body .usage-limits')?.innerText || ''));
  assert.equal((await limitRows()).length, 0);
  const links = await s.ev(D => [...D.querySelectorAll('.main-body .usage-limits a')].map(a => a.textContent));
  assert.deepEqual(links, ['Spend limits in the Console', 'Set a cap']);
  // Only a note: it goes below the tiles, and the top of the page is the tiles again.
  const order = await blockOrder();
  assert.ok(order.tiles >= 0 && order.tiles < order.limits && order.limits < order.tabs, JSON.stringify(order));
  assert.equal(await s.ev(D => D.querySelectorAll('.main-body .usage-limits').length), 1);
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
      shown = await refreshLimits(API_KEY, D => D.querySelectorAll('.main-body .usage-limit:not(.usage-limit-model)').length === 2);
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
  assert.equal(await s.ev(D => D.querySelector('.main-body .usage-limits .group-label')?.textContent), 'Current limits · API key');
  await shot('limits-api-caps');
  s.settings({ 'claudeHarness.apiCaps.fiveHour': null, 'claudeHarness.apiCaps.month': null });
  fs.rmSync(path.join(folder, 'caps-0.jsonl'), { force: true });
});

test('an unexpected answer: the block says so and the overview still renders', T, async () => {
  await refreshLimits('{"something":1}', D => /unavailable with this Claude Code version/.test(D.querySelector('.main-body .usage-limits')?.innerText || ''));
  assert.ok(await s.ev(D => D.querySelectorAll('.main-body .overview .tile').length > 0));
  writeLimits(SUBSCRIPTION);
});

// The full view of the status bar hover, now in the block too (the owner, 2026-12-02: "the new current limits view should be
// the same as the status bar one, which I see as more complete", and the pace "yes, visible as text").
const bars = () =>
  s.ev(D =>
    [...D.querySelectorAll('.main-body .usage-limit:not(.usage-limit-model)')].map(r => ({
      marks: [...r.querySelectorAll('.usage-limit-mark')].map(m => m.style.left),
      tick: r.querySelector('.usage-limit-tick')?.style.left,
      icon: [...(r.querySelector('.usage-limit-pct .codicon')?.classList || [])].find(c => c.startsWith('codicon-') && c !== 'codicon'),
      level: r.querySelector('.usage-limit-bar')?.className,
      meta: r.querySelector('.usage-limit-meta')?.textContent,
      label: r.querySelector('[role=meter]')?.getAttribute('aria-label')
    }))
  );

test('every bar has marks at the thresholds, a tick at the elapsed share, a state icon, a countdown and the pace as text', T, async () => {
  const body = {
    ...SUBSCRIPTION,
    rate_limits: {
      five_hour: { utilization: 40, resets_at: new Date(Date.now() + 4 * HOUR).toISOString() },
      seven_day: { utilization: 1, resets_at: new Date(Date.now() + 2 * 24 * HOUR + 3 * HOUR + 5.5 * 60000).toISOString() }
    }
  };
  await refreshLimits(body, D => D.querySelector('.main-body .usage-limit [aria-valuenow="40"]'));
  const [session, week] = await bars();
  assert.deepEqual(session.marks, ['75%', '90%']);
  assert.ok(Math.abs(parseFloat(session.tick) - 20) < 0.5, `the session is 20% elapsed: ${session.tick}`);
  assert.equal(session.icon, 'codicon-pass');
  assert.match(session.meta, /Resets .* · 0[34]:\d\d · Ahead of pace · \d+% at reset$/);
  assert.match(session.label, /% of the window elapsed, Ahead of pace/);
  assert.match(week.meta, / · 02:03:0[56] · /, `the weekly countdown is dd:hh:mm: ${week.meta}`);
  await shot('limits-pace');
});

test('the colours and marks follow quota.warnPercent and quota.criticalPercent', T, async () => {
  const body = { ...SUBSCRIPTION, rate_limits: { five_hour: { utilization: 65, resets_at: new Date(Date.now() + 2 * HOUR).toISOString() } } };
  await refreshLimits(body, D => D.querySelector('.main-body .usage-limit [aria-valuenow="65"]'));
  assert.match((await bars())[0].level, /\bok\b/, 'below the default warning share');
  s.settings({ 'claudeHarness.quota.warnPercent': 60, 'claudeHarness.quota.criticalPercent': 85 });
  // The host sends the cached read again with the new thresholds: no refresh.
  await s.waitFor(async D => [...D.querySelectorAll('.main-body .usage-limit-mark')].map(m => m.style.left).slice(0, 2).join() === '60%,85%');
  const [row] = await bars();
  assert.match(row.level, /\bnear\b/);
  assert.equal(row.icon, 'codicon-warning');
  s.settings({ 'claudeHarness.quota.warnPercent': null, 'claudeHarness.quota.criticalPercent': null });
  await s.waitFor(D => D.querySelector('.main-body .usage-limit-mark')?.style.left === '75%');
});

test('a rolling cap has the threshold marks and no elapsed tick', T, async () => {
  s.settings({ 'claudeHarness.apiCaps.fiveHour': 1000 });
  const keep = s.waitMs;
  s.waitMs = 3000;
  let shown = false;
  for (let i = 0; i < 8 && !shown; i++) {
    try {
      shown = await refreshLimits(API_KEY, D => /^Last 5 hours/.test(D.querySelector('.main-body .usage-limit .usage-limit-label')?.textContent || ''));
    } catch {}
  }
  s.waitMs = keep;
  assert.ok(shown, 'the cap bar appears');
  const [cap] = await bars();
  assert.deepEqual(cap.marks, ['75%', '90%']);
  assert.equal(cap.tick, undefined);
  s.settings({ 'claudeHarness.apiCaps.fiveHour': null });
  await refreshLimits(SUBSCRIPTION, D => D.querySelector('.main-body .usage-limit [aria-valuenow="24"]'));
});

// The status bar Usage item reads the same cached limits (the owner: "a short usage label ... that can measure many things in
// the IDE", "add the plan to the label, not too long, something like Claude Usage-Plan").
const usageItem = () => s.pageEv(() => [...document.querySelectorAll('.statusbar-item')].find(e => /Usage/.test(e.textContent))?.textContent.trim() || '');
const clickUsage = async () => {
  const at = await s.pageEv(() => {
    const r = [...document.querySelectorAll('.statusbar-item')].find(e => /Usage/.test(e.textContent)).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await s.page.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
};
const panelActive = () => s.pageEv(() => /Claude Harness/.test(document.querySelector('.part.editor .tab.active')?.getAttribute('aria-label') || ''));
/** A new untitled editor in front of the panel (Ctrl+N), so the panel is open but behind another tab. */
const layoutNewFile = async () => {
  await s.chord('n', { ctrl: true });
  await sleep(800);
};
const panelOpen = () => s.pageEv(() => [...document.querySelectorAll('.tabs-container .tab')].some(t => /Claude Harness/.test(t.getAttribute('aria-label') || '')));
const until = async (check, what) => {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await sleep(250);
  }
  assert.fail(what);
};

test('the Usage item shows the plan and the same figures as the block', T, async () => {
  await refreshLimits(SUBSCRIPTION, D => D.querySelector('.main-body .usage-limit [aria-valuenow="24"]'));
  await until(async () => /Usage-Pro 5h 24% · wk 92%/.test(await usageItem()), `the item text: ${await usageItem()}`);
});

test('the Usage item closes the panel on the overview, goes to the overview from another page, and opens it there', T, async () => {
  await s.mouse('.sidebar button', 'Usage history');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Usage history');
  await clickUsage();
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness' && D.querySelector('.usage-limits'));
  assert.ok(await panelOpen(), 'still open');
  // Behind another tab, on another page: the click brings it forward on the overview.
  await s.mouse('.sidebar button', 'Usage history');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Usage history');
  await layoutNewFile();
  await until(async () => !(await panelActive()), 'a file is the active tab');
  await clickUsage();
  await until(panelActive, 'the click brought the panel forward');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness' && D.querySelector('.usage-limits'));
  await clickUsage();
  await until(async () => !(await panelOpen()), 'the click on the overview closed the panel');
  await clickUsage();
  await until(panelOpen, 'the click opened the panel');
  for (let i = 0; i < 40 && !(await s.attach()); i++) await sleep(500);
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness' && D.querySelector('.usage-limits'));
});
