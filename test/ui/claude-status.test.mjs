// UI test of the Claude CLI page and its nav badge, run in a real, isolated VS Code (see harness.mjs). The check is replaced by
// the JSON file CLAUDE_HARNESS_CLAUDE_STATUS names, so no network and no real claude are involved; each test writes the file and
// presses Check now. Update is never pressed: it would run the real update command in a terminal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Session } from './harness.mjs';

const s = new Session();
s.waitMs = 20000;
const T = { timeout: 240000 };
let statusFile;

const BASE = { channel: 'latest', install: 'native', executable: '/home/me/.local/bin/claude', autoUpdates: false, checkedAt: 0 };
const UPDATE = {
  ...BASE,
  installed: '2.1.334',
  latest: '2.1.336',
  changelog: [
    { version: '2.1.336', markdown: '- Added the second thing' },
    { version: '2.1.335', markdown: '- Fixed the first thing' }
  ]
};
const writeStatus = status => fs.writeFileSync(statusFile, JSON.stringify(status));

// CLAUDE_STATUS_SHOTS=<folder> saves the page as docs/images/claude-status.png is taken.
const SHOTS = process.env.CLAUDE_STATUS_SHOTS;
const shoot = async name => {
  if (!SHOTS) return;
  await s.move();
  await s.ev(D => D.querySelectorAll('.tl-hover').forEach(n => n.remove()));
  await new Promise(r => setTimeout(r, 500));
  const box = await s.ev(D => {
    const r = D.querySelector('.main').getBoundingClientRect();
    const f = D.defaultView.frameElement.getBoundingClientRect();
    return { x: r.left + f.left, y: r.top + f.top, width: r.width, height: Math.min(r.height, 640) };
  });
  const outer = await s.pageEv(() => {
    const f = [...document.querySelectorAll('iframe.webview')].find(e => e.getClientRects().length).getBoundingClientRect();
    return { x: f.left, y: f.top };
  });
  const shot = await s.page.send('Page.captureScreenshot', { format: 'png', clip: { x: box.x + outer.x, y: box.y + outer.y, width: box.width, height: box.height, scale: 1 } });
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(shot.result.data, 'base64'));
};

const text = (sel = '.main-body') => s.ev((D, sel) => D.querySelector(sel)?.innerText || '', sel);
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

const onPage = D => D.querySelector('.main-head h1')?.textContent === 'Claude CLI' && D.querySelector('.claude-status-facts');
const navRow = D => [...D.querySelectorAll('.sidebar .row')].find(r => r.querySelector('.name')?.textContent.trim() === 'Claude CLI');

const openPage = async () => {
  await s.chord('Escape');
  if (await s.ev(onPage)) return;
  await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
  if (!(await s.ev(D => [...D.querySelectorAll('.sidebar .row .name')].some(n => n.textContent.trim() === 'Claude CLI'))))
    await go('.sidebar .section-head', 'Settings', D => [...D.querySelectorAll('.sidebar .row .name')].some(n => n.textContent.trim() === 'Claude CLI'));
  await go('.sidebar .row', 'Claude CLI', onPage);
};

/** Writes the stand-in result, presses Check now and waits for the page to show it. */
const checkWith = async (status, shows) => {
  writeStatus(status);
  await openPage();
  await go('.claude-status-page .cmd-bar button', 'Check now', (D, shows) => D.querySelector('.main-head .path')?.textContent === shows, shows);
};

before(async () => {
  statusFile = path.join(process.env.UI_ROOT || path.dirname(process.execPath), `claude-status-${process.pid}.json`);
  fs.mkdirSync(path.dirname(statusFile), { recursive: true });
  writeStatus(UPDATE);
  // The VS Code under test inherits it.
  process.env.CLAUDE_HARNESS_CLAUDE_STATUS = statusFile;
  await s.start();
  await s.openPanel();
  await s.waitFor(D => D.querySelector('.overview-tabs'));
  await s.resize(1280);
});

after(async () => {
  await s.stop();
  fs.rmSync(statusFile, { force: true });
});

test('an available update: the head names it, the facts, the changelog in between as collapsible entries, and an Update button', T, async () => {
  await checkWith(UPDATE, '2.1.336 is available');
  const facts = await text('.claude-status-facts');
  assert.match(facts, /Installed\s+2\.1\.334/);
  assert.match(facts, /Latest\s+2\.1\.336/);
  assert.match(facts, /latest/, 'the channel');
  assert.match(facts, /native/);
  assert.match(facts, /Auto-updater\s+off/);
  const entries = await s.ev(D => [...D.querySelectorAll('.claude-status-entry > summary')].map(h => h.textContent.trim()));
  assert.deepEqual(entries, ['2.1.336', '2.1.335']);
  // Collapsible entries: the newest open, the older collapsed until its heading is clicked.
  const open = () => s.ev(D => [...D.querySelectorAll('.claude-status-entry')].map(d => d.open));
  assert.deepEqual(await open(), [true, false]);
  await s.ev(D => D.querySelectorAll('.claude-status-entry > summary')[1].click());
  assert.deepEqual(await open(), [true, true]);
  assert.match(await text('.claude-status-page .main-body'), /Fixed the first thing/);
  assert.equal(await s.ev(D => [...D.querySelectorAll('.claude-status-page .cmd-bar button')].some(b => b.textContent.trim() === 'Update')), true);
  await shoot('claude-status.png');
});

test('the nav row shows a badge with the new version only while an update is available', T, async () => {
  await checkWith(UPDATE, '2.1.336 is available');
  await s.waitFor(D => {
    const row = [...D.querySelectorAll('.sidebar .row')].find(r => r.querySelector('.name')?.textContent.trim() === 'Claude CLI');
    return row?.querySelector('.claude-update-badge')?.textContent === '2.1.336';
  });
  await checkWith({ ...BASE, installed: '2.1.336', latest: '2.1.336' }, 'Up to date');
  await s.waitFor(D => {
    const row = [...D.querySelectorAll('.sidebar .row')].find(r => r.querySelector('.name')?.textContent.trim() === 'Claude CLI');
    return row && !row.querySelector('.claude-update-badge');
  });
  assert.ok(await s.ev(navRow));
});

test('up to date: no Update button and no changelog', T, async () => {
  await checkWith({ ...BASE, installed: '2.1.336', latest: '2.1.336' }, 'Up to date');
  assert.match(await text('.claude-status-facts'), /up to date/);
  assert.equal(await s.ev(D => [...D.querySelectorAll('.claude-status-page .cmd-bar button')].some(b => b.textContent.trim() === 'Update')), false);
  assert.equal(await s.ev(D => D.querySelectorAll('.claude-status-entry').length), 0);
});

test('Claude Code not found: says so and offers no Update', T, async () => {
  await checkWith({ ...BASE, executable: undefined, install: 'unknown', latest: '2.1.336' }, 'Claude Code was not found');
  assert.match(await text('.claude-status-facts'), /not found/);
  assert.equal(await s.ev(D => [...D.querySelectorAll('.claude-status-page .cmd-bar button')].some(b => b.textContent.trim() === 'Update')), false);
});

test('a failed check keeps the installed version and says why', T, async () => {
  await checkWith({ ...BASE, installed: '2.1.334', error: 'registry.npmjs.org did not answer in 10 s.' }, 'Could not check for updates');
  assert.match(await text('.claude-status-facts'), /Installed\s+2\.1\.334/);
  assert.match(await text('.claude-status-page .main-body'), /Could not check: registry\.npmjs\.org did not answer/);
});

test('a changelog that could not be read leaves a link to it', T, async () => {
  await checkWith({ ...UPDATE, changelog: undefined, changelogError: 'raw.githubusercontent.com answered 429.' }, '2.1.336 is available');
  assert.match(await text('.claude-status-page .main-body'), /answered 429\. Open the changelog/);
});
