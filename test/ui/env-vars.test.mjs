// UI test of the Environment variables page, run in a real, isolated VS Code (see harness.mjs). The file is the fixture home's
// ~/.claude/settings.json; VS Code starts with two documented variables in its environment, one of them a secret.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { Session } from './harness.mjs';

const { parse: parseJsonc } = createRequire(import.meta.url)('jsonc-parser');
const s = new Session();
s.waitMs = 20000;
const T = { timeout: 240000 };
let file;
const readJson = () => parseJsonc(fs.readFileSync(file, 'utf8'));
const text = (sel = '.main-body') => s.ev((D, sel) => D.querySelector(sel)?.innerText || '', sel);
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

// SETTINGS_FORM_SHOTS=<folder> saves the page as docs/images/env-vars.png is taken.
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

before(async () => {
  // The VS Code under test inherits these: a documented variable and a secret, both only in the environment.
  process.env.BASH_DEFAULT_TIMEOUT_MS = '300000';
  process.env.ANTHROPIC_FOUNDRY_API_KEY = 'foundry-secret-value';
  await s.start();
  file = path.join(s.fixture.claude, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), env: { API_TIMEOUT_MS: '1200000', CLAUDE_CODE_RESTRICTED: '1' } }, null, 2));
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

const onPage = D => D.querySelector('.main-head h1')?.textContent === 'Environment variables' && D.querySelector('.env-vars-page .sf-section');

/** The page, opened from its row under Settings in the nav. */
const openPage = async () => {
  await s.chord('Escape');
  if (await s.ev(onPage)) return;
  await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
  if (!(await s.ev(D => [...D.querySelectorAll('.sidebar .row')].some(r => r.textContent.trim() === 'Environment variables'))))
    await go('.sidebar .section-head', 'Settings', D => [...D.querySelectorAll('.sidebar .row')].some(r => r.textContent.trim() === 'Environment variables'));
  await go('.sidebar .row', 'Environment variables', onPage);
};

const search = value =>
  s.ev(
    (D, value) => {
      const f = D.querySelector('.env-vars-page .sf-search input');
      f.focus();
      f.value = value;
      f.dispatchEvent(new D.defaultView.Event('input', { bubbles: true }));
    },
    value
  );
const row = name => `.env-vars-page .sf-row[data-env="${name}"]`;
const enter = (selector, value) =>
  s.ev(
    (D, selector, value) => {
      const f = D.querySelector(selector);
      f.focus();
      f.value = value;
      f.dispatchEvent(new D.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    },
    selector,
    value
  );
const addVar = (name, value) =>
  s.ev(
    (D, name, value) => {
      const n = D.querySelector('.env-vars-page input[data-env-key="+name"]');
      const v = D.querySelector('.env-vars-page input[data-env-key="+value"]');
      n.value = name;
      v.value = value;
      v.dispatchEvent(new D.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    },
    name,
    value
  );

test('the page opens from the nav and lists set and documented variables with their purpose', T, async () => {
  await openPage();
  const sections = await s.ev(D => [...D.querySelectorAll('.env-vars-page .sf-section')].map(e => e.getAttribute('aria-label')));
  assert.deepEqual(sections, ['Set', 'Documented']);
  assert.match(await text(row('API_TIMEOUT_MS')), /settings\.json/);
  assert.equal(await s.ev((D, sel) => D.querySelector(`${sel} input`)?.value, row('API_TIMEOUT_MS')), '1200000');
  assert.ok((await text(row('CLAUDE_CODE_MAX_OUTPUT_TOKENS'))).length > 40, 'a documented variable shows its purpose');
  assert.equal(await s.ev(D => !!D.querySelector('.env-vars-page [data-env="CLAUDE_CODE_SESSION_ID"]')), false, 'a variable Claude Code sets itself is left out');
  await search('API_TIMEOUT');
  await shoot('env-vars.png');
  await search('');
});

test('the form links env to the page', T, async () => {
  await s.chord('Escape');
  await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
  await go('.main .overview .tile', 'Settings', D => D.querySelector('.main-head h1')?.textContent === 'Settings');
  await go('.main [role=row]', 'settings.json', D => D.querySelector('.main-head h1')?.textContent.startsWith('settings.json'));
  await s.waitFor(D => D.querySelector('.sf-card') || D.querySelector('.dv-tabs'));
  if (!(await s.ev(D => !!D.querySelector('.sf-card')))) await go('.dv-tabs .view-tab', 'Form', D => D.querySelector('.sf-card'));
  await go('.sf-row[data-row="env"] button.link', 'Open Environment variables', onPage);
});

test('the search narrows by name or purpose and Only set hides the documented ones', T, async () => {
  await openPage();
  await search('timeout');
  const names = await s.ev(D => [...D.querySelectorAll('.env-vars-page .sf-row')].map(r => r.dataset.env));
  assert.ok(names.includes('API_TIMEOUT_MS') && names.length < 60, `timeout narrows the rows (${names.length})`);
  await search('');
  await s.ev(D => D.querySelector('.env-vars-page .sf-only input').click());
  await s.waitFor(D => [...D.querySelectorAll('.env-vars-page .sf-section')].map(e => e.getAttribute('aria-label')).join() === 'Set');
  await s.ev(D => D.querySelector('.env-vars-page .sf-only input').click());
});

test('a value is written on Enter, changed, and removed alone', T, async () => {
  await openPage();
  await search('BASH_MAX_OUTPUT_LENGTH');
  await s.waitFor((D, sel) => D.querySelector(`${sel} input`), row('BASH_MAX_OUTPUT_LENGTH'));
  await enter(`${row('BASH_MAX_OUTPUT_LENGTH')} input`, '50000');
  await until(() => readJson().env?.BASH_MAX_OUTPUT_LENGTH === '50000', 'the value is written');
  await s.waitFor((D, sel) => D.querySelector(sel)?.classList.contains('set'), row('BASH_MAX_OUTPUT_LENGTH'));
  await s.ev((D, sel) => D.querySelector(`${sel} .sf-head .icon-btn[aria-label^="Remove"]`).click(), row('BASH_MAX_OUTPUT_LENGTH'));
  await until(() => !('BASH_MAX_OUTPUT_LENGTH' in (readJson().env ?? {})), 'the value is removed');
  assert.equal(readJson().env.API_TIMEOUT_MS, '1200000', 'the other variable stays');
  await search('');
});

test('an undocumented variable is added by name, and a bad name is refused', T, async () => {
  await openPage();
  const before = fs.readFileSync(file, 'utf8');
  await addVar('MY TOOL', 'on');
  await s.waitFor(D => /not a variable name/.test(D.querySelector('.env-vars-page .env-add .sf-error')?.textContent || ''));
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  await addVar('MY_TOOL_FLAG', 'on');
  await until(() => readJson().env?.MY_TOOL_FLAG === 'on', 'the variable is written');
  await s.waitFor((D, sel) => /not documented/.test(D.querySelector(sel)?.innerText || ''), row('MY_TOOL_FLAG'));
  // A launch-only variable the host refuses: the error shows in the Add row, which keeps what was typed.
  const kept = fs.readFileSync(file, 'utf8');
  await addVar('CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT', '1');
  await s.waitFor(D => !!D.querySelector('.env-vars-page .env-add .sf-error')?.textContent);
  assert.equal(await s.ev(D => D.querySelector('.env-vars-page [data-env-key="+name"]').value), 'CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT');
  assert.equal(fs.readFileSync(file, 'utf8'), kept);
  // One Documentation button in the page head, none per variable; pressing it would open the real browser.
  assert.equal(await s.ev(D => D.querySelectorAll('.env-vars-page .main-head .icon-btn[aria-label^="Documentation"]').length), 1);
  assert.equal(await s.ev(D => D.querySelectorAll('.env-vars-page .sf-row .icon-btn[aria-label^="Documentation"]').length), 0);
});

test('the environment shows read only, and a secret stays masked until shown', T, async () => {
  await openPage();
  await search('BASH_DEFAULT_TIMEOUT_MS');
  await s.waitFor((D, sel) => /VS Code environment/.test(D.querySelector(sel)?.innerText || ''), row('BASH_DEFAULT_TIMEOUT_MS'));
  assert.match(await text(row('BASH_DEFAULT_TIMEOUT_MS')), /300000/);
  assert.equal(await s.ev((D, sel) => D.querySelector(sel)?.classList.contains('set'), row('BASH_DEFAULT_TIMEOUT_MS')), false, 'not in settings.json');
  await search('ANTHROPIC_FOUNDRY_API_KEY');
  await s.waitFor((D, sel) => D.querySelector(sel), row('ANTHROPIC_FOUNDRY_API_KEY'));
  const masked = await text(row('ANTHROPIC_FOUNDRY_API_KEY'));
  assert.match(masked, /secret/);
  assert.doesNotMatch(masked, /foundry-secret-value/);
  await s.ev((D, sel) => D.querySelector(`${sel} .sf-head .icon-btn[aria-label^="Show"]`).click(), row('ANTHROPIC_FOUNDRY_API_KEY'));
  await s.waitFor((D, sel) => /foundry-secret-value/.test(D.querySelector(sel)?.innerText || ''), row('ANTHROPIC_FOUNDRY_API_KEY'));
  await search('');
});

test('a launch-only variable has no field, and one in the file says it has no effect', T, async () => {
  await openPage();
  await search('CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT');
  await s.waitFor((D, sel) => D.querySelector(sel), row('CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT'));
  assert.match(await text(row('CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT')), /launch only/);
  assert.equal(await s.ev((D, sel) => !!D.querySelector(`${sel} input`), row('CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT')), false);
  await search('CLAUDE_CODE_RESTRICTED');
  await s.waitFor((D, sel) => /no effect/.test(D.querySelector(sel)?.innerText || ''), row('CLAUDE_CODE_RESTRICTED'));
  await s.ev((D, sel) => D.querySelector(`${sel} .sf-head .icon-btn[aria-label^="Remove"]`).click(), row('CLAUDE_CODE_RESTRICTED'));
  await until(() => !('CLAUDE_CODE_RESTRICTED' in (readJson().env ?? {})), 'the ignored variable is removed');
  await search('TASK_MAX_OUTPUT_LENGTH');
  await s.waitFor((D, sel) => /deprecated/.test(D.querySelector(sel)?.innerText || ''), row('TASK_MAX_OUTPUT_LENGTH'));
  assert.equal(await s.ev((D, sel) => !!D.querySelector(`${sel} input`), row('TASK_MAX_OUTPUT_LENGTH')), false);
  await search('');
});

test('a change made outside the page shows in it, and a missing file is created by the first value', T, async () => {
  await openPage();
  const keep = fs.readFileSync(file, 'utf8');
  try {
    fs.writeFileSync(file, JSON.stringify({ env: { API_TIMEOUT_MS: '999' } }, null, 2));
    await s.waitFor((D, sel) => D.querySelector(`${sel} input`)?.value === '999', row('API_TIMEOUT_MS'));
    fs.rmSync(file);
    await s.waitFor(D => /not created yet/.test(D.querySelector('.env-vars-page .permissions-file')?.innerText || ''));
    await search('API_TIMEOUT_MS');
    await s.waitFor((D, sel) => D.querySelector(`${sel} input`) && !D.querySelector(sel).classList.contains('set'), row('API_TIMEOUT_MS'));
    await enter(`${row('API_TIMEOUT_MS')} input`, '1200000');
    await until(() => fs.existsSync(file) && readJson().env?.API_TIMEOUT_MS === '1200000', 'the file is created');
    assert.deepEqual(Object.keys(readJson()), ['env']);
  } finally {
    fs.writeFileSync(file, keep);
    await search('');
  }
});
