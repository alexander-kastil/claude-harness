// UI test of the Form tab of the global settings.json, run in a real, isolated VS Code (see harness.mjs). The file is the fixture
// home's ~/.claude/settings.json; every write the form makes is read back from disk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { Session } from './harness.mjs';

// The file keeps a comment on purpose, so it is read the way Claude Code reads it.
const { parse: parseJsonc } = createRequire(import.meta.url)('jsonc-parser');
const s = new Session();
s.waitMs = 20000;
const T = { timeout: 240000 };
let file;
const readJson = () => parseJsonc(fs.readFileSync(file, 'utf8'));
const text = (sel = '.main-body') => s.ev((D, sel) => D.querySelector(sel)?.innerText || '', sel);
const rowKeys = () => s.ev(D => [...D.querySelectorAll('.sf-row')].filter(e => e.getClientRects().length).map(e => e.dataset.row));
const sectionLabels = () => s.ev(D => [...D.querySelectorAll('.sf-section > .group-label > span:not(.tab-count):not(.codicon)')].map(e => e.textContent.trim()));
// SETTINGS_FORM_SHOTS=<folder> saves the page as docs/images/settings-form.png is taken.
const SHOTS = process.env.SETTINGS_FORM_SHOTS;
const shoot = async name => {
  if (!SHOTS) return;
  const open = await s.pageEv(() => !!document.querySelector('.part.sidebar') && document.querySelector('.part.sidebar').getClientRects().length > 0);
  if (open) await s.chord('b', { ctrl: true });
  await s.move();
  await s.ev(D => D.querySelectorAll('.tl-hover').forEach(n => n.remove()));
  await new Promise(r => setTimeout(r, 500));
  const box = await s.ev(D => {
    const r = D.querySelector('.main').getBoundingClientRect();
    const f = D.defaultView.frameElement.getBoundingClientRect();
    return { x: r.left + f.left, y: r.top + f.top, width: r.width, height: r.height };
  });
  const outer = await s.pageEv(() => {
    const f = [...document.querySelectorAll('iframe.webview')].find(e => e.getClientRects().length).getBoundingClientRect();
    return { x: f.left, y: f.top };
  });
  const shot = await s.page.send('Page.captureScreenshot', { format: 'png', clip: { x: box.x + outer.x, y: box.y + outer.y, width: box.width, height: box.height, scale: 1 } });
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(shot.result.data, 'base64'));
};
const until = async (check, what) => {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    // A read while the panel is writing the file can see it half-written: that read counts as not yet.
    try {
      if (check()) return;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  assert.fail(`timed out: ${what}`);
};

before(async () => {
  await s.start();
  file = path.join(s.fixture.claude, 'settings.json');
  // A comment and CRLF line ends: the form keeps both. someFutureKey is in neither the schema nor the supplement; copyOnSelect lives in ~/.claude.json.
  const json = JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), model: 'opus', someFutureKey: { a: 1 }, copyOnSelect: true, allowManagedHooksOnly: true }, null, 2);
  fs.writeFileSync(file, json.replace(/^\{\n/, '{\n  // kept by the form\n').replace(/\n/g, '\r\n'));
  await s.openPanel();
  await s.waitFor(D => D.querySelector('.overview-tabs'));
  await s.resize(1280);
});

after(async () => {
  await s.stop();
});

const go = async (selector, label, check, ...args) => {
  for (let i = 0; i < 3; i++) {
    await s.mouse(selector, label);
    try {
      const keep = s.waitMs;
      s.waitMs = 5000;
      await s.waitFor(check, ...args).finally(() => (s.waitMs = keep));
      return;
    } catch (e) {
      if (i === 2) throw e;
    }
  }
};

/** The global settings.json, opened from the Settings tile of the overview, on its Form tab. */
const openGlobal = async () => {
  await s.chord('Escape');
  await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
  await go('.main .overview .tile', 'Settings', D => D.querySelector('.main-head h1')?.textContent === 'Settings');
  // The kind page lists the global file first.
  await go('.main [role=row]', 'settings.json', D => D.querySelector('.main-head h1')?.textContent.startsWith('settings.json'));
  await s.waitFor(D => D.querySelector('.sf-card') || D.querySelector('.view-tab[aria-label], .dv-tabs'));
  if (!(await s.ev(D => !!D.querySelector('.sf-card')))) await go('.dv-tabs .view-tab', 'Form', D => D.querySelector('.sf-card'));
};

const search = (value, D) =>
  s.ev(
    (D, value) => {
      const f = D.querySelector('.sf-search input');
      f.focus();
      f.value = value;
      f.dispatchEvent(new D.defaultView.Event('input', { bubbles: true }));
    },
    value
  );

/** Types into a row's control and presses Enter, the way the form commits text. */
const enter = (key, value) =>
  s.ev(
    (D, key, value) => {
      const f = D.querySelector(`.sf-row[data-row="${key}"] input[data-sf-key="${key}"], .sf-row[data-row="${key}"] input[data-sf-key="${key}+"]`);
      f.focus();
      f.value = value;
      f.dispatchEvent(new D.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    },
    key,
    value
  );

test('the global settings.json opens on its Form tab with every section and the JSON tab beside it', T, async () => {
  await openGlobal();
  const tabs = await s.ev(D => [...D.querySelectorAll('.dv-tabs .view-tab')].map(t => t.textContent.trim()));
  assert.deepEqual(tabs.slice(0, 2), ['Form', 'JSON']);
  assert.deepEqual(await sectionLabels(), ['Set', 'Not set', 'Edited on another page']);
  const keys = await rowKeys();
  assert.ok(keys.includes('model') && keys.includes('verbose') && keys.includes('hooks'), 'set and unset properties are listed');
  assert.ok(!keys.includes('allowManagedHooksOnly'), 'a managed-only key is hidden');
  assert.ok(!keys.includes('copyOnSelect'), 'a global-config key is hidden');
  assert.ok(!keys.includes('diffTool'), 'a global-config key of the schema is hidden');
  // A key the schema lacks stays out of the form, with no error; the JSON tab shows it.
  assert.ok(!keys.includes('someFutureKey'));
  assert.doesNotMatch(await text('.sf-card'), /someFutureKey/);
  assert.equal(await s.ev(D => D.querySelectorAll('.sf-card .sf-error').length), 0);
  await go('.dv-tabs .view-tab', 'JSON', D => /someFutureKey/.test(D.querySelector('.dv-doc')?.innerText || ''));
  await go('.dv-tabs .view-tab', 'Form', D => D.querySelector('.sf-card'));
  assert.match(await text('.sf-row[data-row="verbose"]'), /verbose/);
  await s.ev(D => D.querySelector('.dv-tabs')?.scrollIntoView({ block: 'start' }));
  await shoot('settings-form.png');
});

test('the search narrows by name or description and Only set hides what the file lacks', T, async () => {
  await openGlobal();
  await search('git');
  const keys = await rowKeys();
  assert.ok(keys.length > 0 && keys.length < 40, `git narrows the rows (${keys.length})`);
  assert.ok(keys.includes('includeGitInstructions'));
  assert.equal(await s.ev(D => D.activeElement?.closest('.sf-search') !== null), true, 'the search keeps its focus');
  await search('');
  await s.ev(D => D.querySelector('.sf-only input').click());
  const set = await rowKeys();
  assert.ok(set.includes('model') && !set.includes('verbose'), 'Only set shows the defined properties alone');
  const linked = await s.ev(D => [...D.querySelectorAll('.sf-section[aria-label="Edited on another page"] .sf-row')].map(r => r.dataset.row));
  assert.deepEqual(linked.sort(), ['enabledPlugins', 'env', 'extraKnownMarketplaces', 'permissions', 'statusLine'], 'Only set keeps every link, set or not');
  await s.ev(D => D.querySelector('.sf-only input').click());
});

test('a switch, a choice and a list write their key and keep the comment and CRLF; Remove takes a key out', T, async () => {
  await openGlobal();
  await s.ev(D => D.querySelector('.sf-row[data-row="verbose"] input[role=switch]').click());
  await until(() => /"verbose": true/.test(fs.readFileSync(file, 'utf8')), 'verbose written');
  const raw = fs.readFileSync(file, 'utf8');
  assert.match(raw, /\/\/ kept by the form/);
  assert.equal(raw.replace(/\r\n/g, '').includes('\n'), false, 'CRLF kept');
  await s.waitFor(D => D.querySelector('.sf-section[aria-label="Set"] .sf-row[data-row="verbose"]'));
  await s.ev(D => D.querySelector('.sf-row[data-row="effortLevel"] .view-tab[data-sf-key="effortLevel=high"]').click());
  await until(() => /"effortLevel": "high"/.test(fs.readFileSync(file, 'utf8')), 'effortLevel written');
  await s.waitFor(D => D.querySelector('.sf-row[data-row="availableModels"]'));
  await enter('availableModels', 'sonnet');
  await until(() => /"availableModels"/.test(fs.readFileSync(file, 'utf8')), 'availableModels written');
  // By its label, never by position: the first button of the head is Documentation, which opens the real browser.
  await s.waitFor(D => D.querySelector('.sf-section[aria-label="Set"] .sf-row[data-row="verbose"] .sf-head .icon-btn[aria-label^="Remove"]'));
  await s.ev(D => D.querySelector('.sf-section[aria-label="Set"] .sf-row[data-row="verbose"] .sf-head .icon-btn[aria-label^="Remove"]').click());
  await until(() => !/"verbose"/.test(fs.readFileSync(file, 'utf8')), 'verbose removed');
  await s.waitFor(D => D.querySelector('.sf-section[aria-label="Not set"] .sf-row[data-row="verbose"]'));
});

test('a number the field cannot take shows its error and writes nothing', T, async () => {
  await openGlobal();
  const before = fs.readFileSync(file, 'utf8');
  await enter('cleanupPeriodDays', 'abc');
  await s.waitFor(D => D.querySelector('.sf-row[data-row="cleanupPeriodDays"] .sf-error')?.textContent.includes('number'));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a group child writes alone', T, async () => {
  await openGlobal();
  await search('attribution');
  await s.waitFor(D => D.querySelector('.sf-row[data-row="attribution.commit"] input'));
  await enter('attribution.commit', 'Made with care');
  await until(() => readJson().attribution?.commit === 'Made with care', 'attribution.commit written');
  assert.equal(readJson().attribution.pr, undefined, 'the sibling stays untouched');
  await search('');
});

test('a change made outside the form shows in it', T, async () => {
  await openGlobal();
  const json = fs.readFileSync(file, 'utf8').replace('"model": "opus"', '"model": "sonnet"');
  fs.writeFileSync(file, json);
  await s.waitFor(D => D.querySelector('.sf-row[data-row="model"] input')?.value === 'sonnet');
});

test('each linked property opens the page that edits it', T, async () => {
  for (const [key, label] of [
    ['permissions', 'Permissions'],
    ['statusLine', 'Status line'],
    ['enabledPlugins', 'Plugins'],
    ['extraKnownMarketplaces', 'Marketplaces'],
    ['env', 'Environment variables'],
  ]) {
    await openGlobal();
    assert.equal(await s.ev((D, key) => !!D.querySelector(`.sf-row[data-row="${key}"] input, .sf-row[data-row="${key}"] select`), key), false, `${key} has no control`);
    await go(`.sf-row[data-row="${key}"] button.link`, `Open ${label}`, (D, label) => (D.querySelector('.main-head h1')?.textContent || '').includes(label), label);
  }
});

test('the command bar links to the settings documentation, and no property has a button of its own', T, async () => {
  await openGlobal();
  // Pressing it would open the real browser: the URL it opens is checked by the unit test of docsUrl.
  assert.ok(await s.ev(D => [...D.querySelectorAll('.main-head button, .main-head .cmd')].some(b => /Documentation/.test(b.textContent || b.getAttribute('aria-label') || ''))), 'the page head links to the settings documentation');
  assert.equal(await s.ev(D => D.querySelectorAll('.sf-card .icon-btn[aria-label^="Documentation"]').length), 0);
});

test('a deprecated property carries its tag', T, async () => {
  await openGlobal();
  assert.match(await text('.sf-row[data-row="includeCoAuthoredBy"] .sf-head'), /deprecated/);
  assert.doesNotMatch(await text('.sf-row[data-row="verbose"] .sf-head'), /deprecated/);
});

test('a key of the schema supplement shows with its control', T, async () => {
  await openGlobal();
  await search('timeFormat');
  await s.waitFor(D => D.querySelector('.sf-row[data-row="timeFormat"] input'));
  assert.match(await text('.sf-row[data-row="timeFormat"]'), /strftime/);
  await enter('timeFormat', '24-hour');
  await until(() => readJson().timeFormat === '24-hour', 'timeFormat written');
  await search('');
});

test('the global settings.json is listed before it exists, and the first change creates it', T, async () => {
  const keep = fs.readFileSync(file, 'utf8');
  try {
    fs.rmSync(file);
    await s.chord('Escape');
    await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
    await go('.main .overview .tile', 'Settings', D => D.querySelector('.main-head h1')?.textContent === 'Settings');
    // The first row of the table is its header.
    await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].some(r => /settings\.json[\s\S]*not created yet[\s\S]*Global/.test(r.innerText)));
    await go('.main [role=row]', 'settings.json', D => D.querySelector('.main-head h1')?.textContent.startsWith('settings.json'));
    await s.waitFor(D => D.querySelector('.sf-card') || D.querySelector('.dv-tabs'));
    if (!(await s.ev(D => !!D.querySelector('.sf-card')))) await go('.dv-tabs .view-tab', 'Form', D => D.querySelector('.sf-card'));
    await s.waitFor(D => D.querySelector('.sf-row[data-row="verbose"] input[role=switch]'));
    await s.ev(D => D.querySelector('.sf-row[data-row="verbose"] input[role=switch]').click());
    await until(() => fs.existsSync(file) && readJson().verbose === true, 'the file is created');
    assert.deepEqual(Object.keys(readJson()), ['verbose']);
  } finally {
    fs.writeFileSync(file, keep);
  }
});

test('a file that is not valid JSON shows one line and no controls, and the JSON tab stays', T, async () => {
  await openGlobal();
  const good = fs.readFileSync(file, 'utf8');
  try {
    fs.writeFileSync(file, '{ "model": ');
    await s.waitFor(D => /not a valid JSON object/.test(D.querySelector('.sf-card')?.innerText || ''));
    assert.equal(await s.ev(D => D.querySelectorAll('.sf-card .sf-row').length), 0);
    const tabs = await s.ev(D => [...D.querySelectorAll('.dv-tabs .view-tab')].map(t => t.textContent.trim()));
    assert.ok(tabs.includes('JSON'));
  } finally {
    fs.writeFileSync(file, good);
  }
  await s.waitFor(D => D.querySelectorAll('.sf-card .sf-row').length > 0);
});

test('a repo settings.json shows the JSON alone, without the Form tab', T, async () => {
  await s.chord('Escape');
  await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
  await go('.main .overview .tile', 'Settings', D => D.querySelector('.main-head h1')?.textContent === 'Settings');
  const rows = await s.ev(D => [...D.querySelectorAll('.main [role=row]')].filter(r => r.textContent.includes('settings.json')).length);
  assert.ok(rows >= 2, 'the global file and a repo file are listed');
  await s.ev(D => {
    const r = [...D.querySelectorAll('.main [role=row]')].filter(r => r.textContent.includes('settings.json'));
    r[r.length - 1].click();
  });
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('settings.json'));
  await s.waitFor(D => D.querySelector('.dv-doc, .dv-tabs'));
  assert.equal(await s.ev(D => !!D.querySelector('.sf-card')), false);
  const tabs = await s.ev(D => [...D.querySelectorAll('.dv-tabs .view-tab')].map(t => t.textContent.trim()));
  assert.ok(!tabs.includes('Form'));
});
