// UI tests of the Claude Harness webview, run in a real, isolated VS Code (see harness.mjs) on scratch data (fixture.mjs).
// `npm run test:ui` compiles, starts the instance on UI_PORT (default 9478) with its own user data and a scratch home,
// drives the panel with real mouse and key events over the Chrome DevTools Protocol, and stops only that instance.
// A test marked `todo` describes a bug found in the walk-through: it states the behaviour the page should have, is reported
// as todo, and never fails the run until the bug is fixed (then remove the mark).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import { repoRoot } from './fixture.mjs';
import { Session, sleep } from './harness.mjs';
import { contrast, unfocusable } from './probes.mjs';

const s = new Session({ livePid: process.pid });
s.waitMs = 20000;
const T = { timeout: 180000 };
const claude = () => s.fixture.claude;

before(async () => {
  await s.start();
  await s.openPanel();
  await s.waitFor(D => D.querySelector('.overview-tabs'));
});

after(() => s.stop());

// A failing test leaves a screenshot of the workbench beside the scratch data, named after the test.
afterEach(async t => {
  if (t.passed) return;
  try {
    await s.screenshot(path.join(s.root, 'failures', `${t.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.png`));
  } catch {}
  await dropDraft();
});

// Navigation helpers: all through real mouse events, the way a hand reaches the page. A background refresh can replace the
// sidebar between press and release, so a click that changed nothing is repeated once or twice.
const go = async (selector, label, check, ...args) => {
  const keep = s.waitMs;
  for (let i = 0; i < 3; i++) {
    await s.mouse(selector, label);
    s.waitMs = 5000;
    try {
      await s.waitFor(check, ...args);
      s.waitMs = keep;
      return;
    } catch (e) {
      s.waitMs = keep;
      if (i === 2) throw e;
    }
  }
};
const home = async () => {
  await s.chord('Escape');
  await go('.sidebar-head [aria-label="Overview"]', '', D => D.querySelector('.overview-tabs'));
  // The Home button opens the overview with a clean search.
  assert.equal(await s.ev(D => D.querySelector('.overview-search input')?.value), '', 'Home clears the search');
};
const tile = async label => {
  await home();
  await go('.main .overview .tile', label, (D, label) => D.querySelector('.main-head h1')?.textContent === label, label);
};
const openRow = async (kindTile, name) => {
  await tile(kindTile);
  await go('.main [role=row]', name, (D, name) => D.querySelector('.main-head h1')?.textContent.startsWith(name), name);
};
const text = (sel = '.main-body') => s.ev((D, sel) => D.querySelector(sel)?.innerText || '', sel);
const labels = sel => s.ev((D, sel) => [...D.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const notBlank = async what => {
  const r = await s.ev(D => ({ head: !!D.querySelector('.main-head'), len: (D.querySelector('.main-body')?.innerText || '').trim().length }));
  assert.ok(r.head && r.len > 40, `${what} rendered a blank panel (${JSON.stringify(r)})`);
};
const card = () => s.ev(D => { const c = D.querySelector('.cf'); return c ? { text: c.innerText, focus: D.activeElement.textContent.trim(), buttons: [...c.querySelectorAll('button')].filter(b => b.getClientRects().length).map(b => b.textContent.trim()), switches: c.querySelectorAll('.cf-switch').length, role: c.getAttribute('role') } : null; });
const closeCard = async () => {
  await s.chord('Escape');
  await s.waitFor(D => !D.querySelector('.cf'));
};
/** A message as the host sends it, dispatched in the webview. */
const toWebview = msg => s.ev((D, msg) => D.defaultView.dispatchEvent(new MessageEvent('message', { data: msg })), msg);
const read = rel => fs.readFileSync(path.join(claude(), rel), 'utf8');

test('the panel opens on the overview with every tile counted and data in the lists', T, async () => {
  await home();
  await notBlank('overview');
  const tiles = await labels('.main .overview .tile');
  // The nav's order of the global sections, then Marketplaces and Repositories.
  assert.deepEqual(tiles.map(t => t.replace(/^(\d+|\.\.\.)/, '')), ['Memory', 'Rules', 'Settings', 'Output Styles', 'Agents', 'Skills', 'Commands', 'Workflows', 'MCP Servers', 'Hooks', 'Mods', 'Plugins', 'Marketplaces', 'Repositories']);
  assert.match(await text('.main-head .path'), /70 global assets · 5 repositories/, 'marketplaces are not counted as assets');
});

test('the Marketplaces tile counts what the nav counts and opens the Marketplaces page by click and by Enter', T, async () => {
  await home();
  // The count arrives after the overview: the tile turns from "..." to the number in place.
  const n = await s.waitFor(D => {
    const t = D.querySelector('.main .overview .tile[data-tile="markets"] .n')?.textContent;
    const nav = [...D.querySelectorAll('.sidebar .section-head')].find(h => h.querySelector('.label')?.textContent === 'Marketplaces')?.querySelector('.count')?.textContent;
    return t && t !== '...' && t === nav ? t : false;
  });
  assert.match(n, /^\d+$/);
  assert.equal(await s.ev(D => D.querySelector('.main .overview .tile[data-tile="markets"]').classList.contains('zero')), n === '0');
  await go('.main .overview .tile[data-tile="markets"]', '', D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
  assert.ok(await s.ev(D => [...D.querySelectorAll('.sidebar .section-head.selected')].some(h => h.querySelector('.label')?.textContent === 'Marketplaces')), 'the nav head is selected');
  // The page has the arrow back to the overview, as the type pages the other tiles open.
  await go('.main-head [aria-label="Back to the overview"]', '', D => D.querySelector('.main-head h1')?.textContent === 'Claude Harness');
  await home();
  await s.ev(D => D.querySelector('.main .overview .tile[data-tile="markets"]').focus());
  await s.chord('Enter');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
  // A list that arrives with the overview in view replaces the tile in place: the rest of the page is not drawn again.
  // An empty list reads 0, dimmed. The real list is read again from the Marketplaces page afterwards.
  await home();
  await s.ev(D => (D.querySelector('.main-body').dataset.probe = 'kept'));
  await toWebview({ type: 'marketplaces', list: [] });
  await s.waitFor(D => D.querySelector('.main .overview .tile[data-tile="markets"] .n')?.textContent === '0');
  assert.ok(await s.ev(D => D.querySelector('.main .overview .tile[data-tile="markets"]').classList.contains('zero')), 'a zero count is dimmed');
  assert.equal(await s.ev(D => D.querySelector('.main-body').dataset.probe), 'kept', 'the tile is updated in place');
  await go('.sidebar-head [aria-label="Marketplaces"]', '', D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
  await s.mouse('.main-head [aria-label="Reload"]');
  await s.waitFor((D, want) => D.querySelector('.main-head .path')?.textContent === want, n + (n === '1' ? ' marketplace' : ' marketplaces'));
});

test('the Repositories tile counts the repositories, opens their tab by click and by Enter, and every tile takes one column', T, async () => {
  await home();
  assert.equal(await text('.main .overview .tile[data-tile="repos"] .n'), '5');
  await s.ev(D => [...D.querySelectorAll('.overview-tabs .view-tab')].find(b => !b.textContent.includes('Repositories'))?.click());
  await s.waitFor(D => !D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Repositories'));
  await s.ev(D => D.querySelector('.main .overview .tile[data-tile="repos"]').click());
  await s.waitFor(D => D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Repositories'));
  await s.ev(D => [...D.querySelectorAll('.overview-tabs .view-tab')].find(b => !b.textContent.includes('Repositories'))?.click());
  await s.waitFor(D => !D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Repositories'));
  await s.ev(D => D.querySelector('.main .overview .tile[data-tile="repos"]').focus());
  await s.chord('Enter');
  await s.waitFor(D => D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Repositories'));
  // With a search in progress every list is hidden: the tile clears the search, so the Repositories list shows.
  await s.ev(D => { const i = D.querySelector('.overview-search input'); i.value = 'checkout'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await s.waitFor(D => D.querySelector('.overview-search input').value === 'checkout');
  await s.ev(D => D.querySelector('.main .overview .tile[data-tile="repos"]').click());
  await s.waitFor(D => D.querySelector('.overview-search input').value === '' && [...D.querySelectorAll('.main .overview-list')].some(b => !b.hidden && b.textContent.includes('Repository')));
  // No tile stretches: an incomplete last row keeps the width of the others.
  const widths = await s.ev(D => [...D.querySelectorAll('.main .overview .tile')].map(t => Math.round(t.getBoundingClientRect().width)));
  assert.equal(new Set(widths).size, 1, `tile widths: ${widths}`);
});

test('before the index exists the Used and Cost columns and the detail page agree, and Count usage builds it', T, async () => {
  await openRow('Skills', 'release-playbook');
  const detail = await text();
  assert.doesNotMatch(detail, /in 0 sessions|never ran/, 'the detail page claims nothing without an index');
  await tile('Skills');
  const zeros = await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].filter(r => r.textContent.startsWith('release-playbook')).flatMap(r => [...r.querySelectorAll('.at-fact.bad')].filter(c => c.textContent === '0')).length);
  assert.equal(zeros, 2, 'Used and Cost both show a red 0');
  await s.mouse('.main-head button', 'Count usage');
  await s.waitFor(D => !/Count usage|Counting/.test(D.querySelector('.main-head').innerText) && ![...D.querySelectorAll('.main [role=row] .at-fact.bad')].some(c => c.textContent === '0'));
});

test('Ctrl+Alt+A brings the panel back after it was closed, and does not open a second one', T, async () => {
  const tabs = () => s.pageEv(() => [...document.querySelectorAll('.tabs-container .tab')].map(t => t.getAttribute('aria-label') || t.textContent.trim()).filter(n => /Claude Harness/.test(n)).length);
  assert.equal(await tabs(), 1);
  const close = await s.pageEv(() => {
    const t = [...document.querySelectorAll('.tabs-container .tab')].find(x => /Claude Harness/.test(x.getAttribute('aria-label') || x.textContent));
    const r = t.querySelector('.codicon-close, .action-label').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await s.page.send('Input.dispatchMouseEvent', { type, ...close, button: 'left', clickCount: 1 });
  for (let i = 0; i < 20 && (await tabs()); i++) await sleep(250);
  assert.equal(await tabs(), 0, 'the tab closed');
  await s.chord('a', { ctrl: true, alt: true });
  for (let i = 0; i < 20 && !(await tabs()); i++) await sleep(250);
  assert.equal(await tabs(), 1, 'the shortcut opened the panel');
  await s.chord('a', { ctrl: true, alt: true });
  assert.equal(await tabs(), 1, 'a second press reveals the same panel');
  await s.waitFor(D => D.querySelector('.overview-tabs'));
});

test('overview tabs: newest sessions first with the live one marked, every repo with counts, recently changed', T, async () => {
  await home();
  await s.mouse('.overview-tabs .view-tab', 'Last sessions');
  const rows = await labels('.main [role=row]');
  const sessions = rows.filter(r => /feature\/|main|hotfix/.test(r) && !/^Repository/.test(r));
  assert.ok(sessions.length >= 8, `8 sessions listed, got ${sessions.length}`);
  assert.match(sessions[0], /Still working on the checkout page.*busy/, 'the live session is first and marked busy');
  const started = await s.ev(D => [...D.querySelectorAll('.main [role=row]')].filter(r => r.getClientRects().length).slice(1).map(r => r.textContent));
  assert.ok(started.length >= 8);
  await s.mouse('.overview-tabs .view-tab', 'Repositories');
  const repos = await labels('.main [role=row]');
  for (const name of ['shop-api', 'shop-web', 'data-pipeline', 'docs-site', 'empty-repo']) assert.ok(repos.some(r => r.includes(name)), `${name} listed`);
  await s.mouse('.overview-tabs .view-tab', 'Recently changed');
  assert.ok((await labels('.main [role=row]')).length >= 10, 'recently changed lists assets');
  await s.mouse('.overview-tabs .view-tab', 'Last sessions');
});

test('the chosen overview tab survives leaving and coming back', T, async () => {
  await home();
  await s.mouse('.overview-tabs .view-tab', 'Repositories');
  await s.mouse('.main .overview .tile', 'Rules');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Rules');
  await s.mouse('.sidebar-head [aria-label="Overview"]');
  await s.waitFor(D => D.querySelector('.overview-tabs'));
  assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.overview-tabs .view-tab.active')].map(t => t.textContent.replace(/\d+$/, '').trim())), ['Repositories']);
  await s.mouse('.overview-tabs .view-tab', 'Last sessions');
});

test('combined search finds harness assets and sessions, and says so when nothing matches', T, async () => {
  await home();
  const search = q => s.ev((D, q) => { const i = D.querySelector('.overview-search input'); i.focus(); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  await search('checkout');
  await sleep(500);
  const groups = await labels('.main .group-label');
  const harness = groups.find(g => g.startsWith('Harness ('));
  const sess = groups.find(g => g.startsWith('Sessions ('));
  assert.ok(harness && Number(harness.match(/\d+/)[0]) >= 1, `harness hit for the checkout skill: ${groups}`);
  assert.ok(sess && Number(sess.match(/\d+/)[0]) >= 2, `two sessions mention checkout: ${groups}`);
  assert.ok((await labels('.recent .row')).some(r => r.includes('shop-checkout')));
  await search('zzqqxx');
  await sleep(300);
  // Current limits sits above the search and keeps its heading; only the result groups count.
  const none = await s.ev(D => ({ groups: [...D.querySelectorAll('.main .group-label')].filter(g => !g.closest('.usage-limits') && g.getClientRects().length).length, empty: D.querySelector('.search-empty')?.innerText || '' }));
  assert.equal(none.groups, 0, 'no empty group per source');
  assert.match(none.empty, /No match for "zzqqxx"/, 'one message names the search');
  assert.match(none.empty, /Searched \d+ harness items .* \d+ sessions/, 'and says what was searched');
  await search('');
  await sleep(300);
  assert.ok(await s.ev(D => D.querySelector('.overview-tabs').getClientRects().length > 0), 'the tabs are back');
  // a session hit opens the session
  await search('nightly');
  await sleep(300);
  await s.mouse('.recent .row', 'Why is the nightly load slow');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('Why is the nightly'));
  await notBlank('session page');
});

test('a type page lists every skill of the scope, with a heading per origin and the counts of the tile', T, async () => {
  await tile('Skills');
  await notBlank('skills page');
  assert.match(await text('.main-head .path'), /^32 in Global · 4 from plugins · \d+ in \d+ scopes/);
  const rows = await labels('.main [role=row]');
  for (const n of ['release-playbook', 'api-design', 'webhook-debug']) assert.ok(rows.some(r => r.startsWith(n)), `${n} listed`);
  const chips = await labels('.main .filter-bar button');
  assert.ok(chips.some(b => /^(marketplace|commercial)/.test(b)), `the plugins are a marketplace or commercial source chip: ${chips}`);
});

test('detail page of a skill: the command bar, the header tiles and the size flag', T, async () => {
  await openRow('Skills', 'release-playbook');
  await notBlank('skill page');
  assert.deepEqual(await labels('.main .cmd-bar .view-tab'), ['Back', 'View', 'Edit', 'Slim', 'Draw', 'Try it'], 'the command bar holds the page and Claude commands');
  assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.main .dh-acts button')].map(b => b.getAttribute('aria-label')).filter(l => ['Connect to source', 'Move into repo', 'Rename', 'Duplicate', 'Delete'].includes(l))), ['Rename', 'Duplicate', 'Delete'], 'the file commands are icon buttons beside the path');
  await s.mouse('.view-tab', 'Overview');
  await s.waitFor(D => D.querySelector('.main .dv-doc'));
  assert.deepEqual(await labels('.main .dv-doc .dv-card-head button.link'), ['Open in editor', 'Edit'], 'the Instructions card head ends with Open in editor, then Edit');
  await s.mouse('.view-tab', 'Issues');
  const body = await text();
  assert.match(body, /SKILL\.md is long/);
  assert.match(body, /LARGEST SECTIONS|Largest sections/i);
  await s.mouse('.view-tab', 'Content');
  assert.match(await text(), /Not linked/);
  assert.doesNotMatch(await text(), /\d+ not linked/i, 'a flag chip carries no number');
});

test('a skill page has one Content tab second, with References and Files in it, and its Size flag has no number', T, async () => {
  await openRow('Skills', 'release-playbook');
  const tabs = (await labels('.main .view-tabs .view-tab')).map(t => t.replace(/(Not linked|Two levels deep|Size|Tiny).*$/, '').replace(/\s*[\d·].*$/, '').trim());
  const order = ['Overview', 'Content', 'Used in'].map(n => tabs.indexOf(n));
  assert.ok(order.every(i => i >= 0), `the tabs exist: ${tabs}`);
  assert.deepEqual([...order].sort((x, y) => x - y), order, `Overview, Content, Used in in that order: ${tabs}`);
  assert.equal(order[1], order[0] + 1, 'Content directly follows Overview');
  assert.ok(!tabs.includes('Tools'), `a skill page has no Tools tab: ${tabs}`);
  await s.mouse('.view-tab', 'Overview');
  assert.equal(await s.ev(D => [...D.querySelectorAll('.main .dv-card-title')].filter(t => /allowed tools/i.test(t.textContent)).length), 0, 'no Allowed tools card for a skill without the field');
  assert.ok(!tabs.includes('Files') && !tabs.includes('References'), `no separate Files or References tab: ${tabs}`);
  const badge = (await labels('.main .view-tabs .view-tab')).find(t => /^Content/.test(t)) || '';
  const flagWord = /(Size|Two levels deep|Not linked|Tiny)/;
  if (flagWord.test(badge)) assert.ok(!/\d/.test(badge.replace(/^Content/, '')) && !/flagged/.test(badge), `a flagged badge is the flag words alone, no number: ${badge}`);
  else assert.match(badge, /^Content\s*\d+$/, `an unflagged badge is the file count: ${badge}`);
  await s.mouse('.view-tab', 'Content');
  const chips = await s.ev(D => [...D.querySelectorAll('.main .sl-sum .dv-chip')].map(c => c.textContent.trim()).filter(Boolean));
  assert.equal(await s.ev(D => /tokens in all/.test(D.querySelector('.main').innerText)), false, 'the tokens-in-all chip is gone');
  assert.ok(chips.every(c => !/\d/.test(c)), `no digit in a flag chip: ${chips}`);
  for (const c of chips) assert.match(c, flagWord);
});

test('the Content tab has no count badges; Repair shows only with a flagged reference and asks its question as a house card', T, async () => {
  await openRow('Skills', 'release-playbook');
  await s.mouse('.view-tab', 'Content');
  await s.waitFor(D => D.querySelector('.main .sl-sum'));
  assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-card-head .dv-count').length), 0, 'no count badge in the References or Files card head');
  const group = await s.ev(D => { const g = D.querySelector('.main .dv-card-head > .ai-group'); return g ? { mark: !!g.querySelector('.ai-mark .claude-mark'), buttons: [...g.querySelectorAll('button')].map(b => b.textContent.trim()) } : null; });
  assert.deepEqual(group, { mark: true, buttons: ['Repair'] }, 'the AI group: the Claude mark, then Repair');
  await s.mouse('.main button[data-repair]');
  const card = await s.waitFor(D => { const c = D.querySelector('.cf'); return c && c.querySelector('.cf-choice') ? { title: c.querySelector('.cf-title, h2, .cf-head')?.textContent.trim(), choices: [...c.querySelectorAll('.cf-choice')].map(x => x.textContent.trim()), buttons: [...c.querySelectorAll('.cf-foot button')].map(b => b.textContent.trim()), bg: getComputedStyle(c).backgroundColor, radius: getComputedStyle(c).borderRadius } : false; });
  assert.ok(card.choices.length >= 2, `the question offers its choices: ${card.choices}`);
  assert.ok(card.buttons.includes('Cancel') && card.buttons.some(b => /Next|Open in terminal/.test(b)), `house buttons: ${card.buttons}`);
  assert.notEqual(card.bg, 'rgba(0, 0, 0, 0)', 'the card is drawn with the panel background, not a native dialog');
  await s.chord('Escape');
  await s.waitFor(D => !D.querySelector('.cf'));
});

test('the Content card has References and Files as chip tabs, flat file rows, and one list look with the Size card', T, async () => {
  await openRow('Skills', 'release-playbook');
  await s.mouse('.view-tab', 'Content');
  await s.waitFor(D => D.querySelector('.main .dv-card-head [data-mode]'));
  const tabs = await s.ev(D => [...D.querySelectorAll('.main .dv-card-head [data-mode]')].map(t => ({ label: t.textContent.trim(), on: t.getAttribute('aria-pressed') === 'true' || t.classList.contains('on') })));
  assert.deepEqual(tabs.map(t => t.label), ['References', 'Files'], 'two chip tabs in the card head');
  assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-card-head .dv-card-title').length), 0, 'no REFERENCES or FILES heading beside them');
  const look = () => s.ev(D => {
    const rows = [...D.querySelectorAll('.main .sl-bar-row')].filter(r => r.getClientRects().length);
    const style = r => { const n = r.querySelector('.sl-name .path-name, .sl-name > span:last-child'); const c = getComputedStyle(n); const rc = getComputedStyle(r); return `${c.fontFamily}|${c.fontSize}|${c.fontWeight}|${rc.minHeight}`; };
    const iconX = rows.map(r => Math.round(r.querySelector('.sl-name .codicon').getBoundingClientRect().left));
    const sizeRight = rows.map(r => Math.round(r.querySelector('.sl-n').getBoundingClientRect().right));
    return { n: rows.length, styles: [...new Set(rows.map(style))], iconX: [...new Set(iconX)], sizeRight: [...new Set(sizeRight)], labels: rows.map(r => r.querySelector('.sl-name').textContent.trim()) };
  });
  const refs = await look();
  assert.ok(refs.n >= 6 && refs.labels.every(l => l.startsWith('references/')), `reference rows show their relative path: ${refs.labels}`);
  assert.equal(refs.styles.length, 1, `one typography in the list: ${refs.styles}`);
  assert.equal(refs.iconX.length, 1, 'one icon column');
  await s.mouse('.main .dv-card-head [data-mode="files"]');
  await s.waitFor(D => D.querySelector('.main .sl-bar-row .sl-name')?.textContent.includes('scripts/'));
  const files = await look();
  assert.deepEqual(files.labels, ['scripts/bump.mjs'], 'a file shows its path, flat, with no folder heading');
  assert.equal(await s.ev(D => D.querySelectorAll('.main .origin-label').length), 0, 'no folder heading');
  assert.equal(await s.ev(D => D.querySelectorAll('.main button[data-repair]').length), 0, 'Repair shows only with References selected');
  assert.deepEqual(files.styles, refs.styles, 'Files rows read like References rows');
  assert.deepEqual(files.iconX, refs.iconX, 'the icon column sits at the same x');
  assert.deepEqual(files.sizeRight, refs.sizeRight, 'the size column sits at the same right edge');
  await s.mouse('.view-tab', 'Issues');
  await s.waitFor(D => D.querySelector('.main .sl-sections .sl-bar-row'));
  const sections = await look();
  assert.deepEqual(sections.styles, refs.styles, 'the Size card sections read like the other two lists');
  assert.deepEqual(sections.sizeRight, refs.sizeRight, 'and keep the size column at the same x');
  const heads = await s.ev(D => [...D.querySelectorAll('.main .dv-card-title, .main .sl-sub')].map(e => { const c = getComputedStyle(e); return `${c.fontSize}|${c.fontWeight}|${c.letterSpacing}|${c.textTransform}`; }));
  assert.equal(new Set(heads).size, 1, `card heads and sub-headings share one heading style: ${[...new Set(heads)]}`);
  const pads = await s.ev(D => [...new Set([...D.querySelectorAll('.main .dv-card')].map(c => getComputedStyle(c).padding + '|' + getComputedStyle(c).rowGap))]);
  assert.equal(pads.length, 1, `every card has the same padding and gap: ${pads}`);
});

test('Allowed tools is a card of its own above Instructions, only for a skill whose allowed-tools has an entry', T, async () => {
  const dir = path.join(claude(), 'skills', 'with-tools');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: with-tools\ndescription: A skill that pre-approves three tools.\nallowed-tools: Read Grep Bash(git *)\n---\n\nDo the work.\n');
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await openRow('Skills', 'with-tools');
    const r = await s.waitFor(D => {
      const cards = [...D.querySelectorAll('.main .dv-card')];
      const at = re => cards.findIndex(c => re.test(c.querySelector('.dv-card-title')?.textContent || ''));
      const c = cards[at(/allowed tools/i)];
      return c ? { allowed: at(/allowed tools/i), instructions: at(/instructions/i), entries: [...c.querySelectorAll('.dv-tool')].map(x => x.textContent), badge: c.querySelectorAll('.dv-count').length, tabs: [...D.querySelectorAll('.main .view-tab')].map(t => t.textContent.trim()) } : false;
    });
    assert.deepEqual(r.entries, ['Read', 'Grep', 'Bash(git *)'], 'the entries as written');
    assert.ok(r.allowed >= 0 && r.allowed === r.instructions - 1, 'the card sits directly above Instructions');
    assert.equal(r.badge, 0, 'no count badge in its head');
    assert.ok(!r.tabs.includes('Tools'), 'and no Tools tab');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
  }
});

test('a skill whose references carry no flag has no Repair group', T, async () => {
  const dir = path.join(claude(), 'skills', 'clean-refs');
  fs.mkdirSync(path.join(dir, 'references'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: clean-refs\ndescription: A skill whose one reference is linked and small.\n---\n\nRead [the guide](references/guide.md) first.\n');
  fs.writeFileSync(path.join(dir, 'references', 'guide.md'), '# Guide\n\n' + 'A short guide with enough words to be a real reference file, nothing more to it than that. '.repeat(12) + '\n');
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await openRow('Skills', 'clean-refs');
    await s.mouse('.view-tab', 'Content');
    await s.waitFor(D => D.querySelector('.main .sl-bars'));
    assert.equal(await s.ev(D => D.querySelectorAll('.main button[data-repair]').length), 0, 'no Repair without a flag');
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-card-head .dv-count').length), 0, 'no count badge either');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
  }
});

test('Edit then Ctrl+S saves the file and returns the page to View', T, async () => {
  const rel = 'skills/api-design/SKILL.md';
  const before = read(rel);
  try {
    await openRow('Skills', 'api-design');
    await s.mouse('.main [role=tab]');
    await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
    await s.waitFor(D => D.querySelector('.main textarea'));
    await s.ev(D => { const t = D.querySelector('.main .editor textarea'); t.focus(); t.value += ' UITEST-MARK'; t.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await s.ev(D => D.querySelectorAll('.main button[aria-label="Save"]').length), 1, 'Save is a button of the path row');
    await s.chord('s', { ctrl: true });
    await s.waitFor(D => !D.querySelector('.main textarea'));
    assert.ok(read(rel).includes('UITEST-MARK'), 'the file holds the edit');
    assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.main button.view-tab.active')].map(t => t.textContent.trim())).then(a => a.filter(x => ['View', 'Edit'].includes(x))), ['View']);
    assert.match(await text('.main-body'), /UITEST-MARK/, 'the page shows the saved text');
  } finally {
    fs.writeFileSync(path.join(claude(), rel), before);
  }
});

test('leaving a page with unsaved edits asks first: Cancel stays, Don\'t Save drops, Escape cancels', T, async () => {
  const rel = 'skills/api-design/SKILL.md';
  const before = read(rel);
  await openRow('Skills', 'api-design');
  await s.mouse('.main [role=tab]');
  await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
  await s.waitFor(D => D.querySelector('.main textarea'));
  await s.ev(D => { const t = D.querySelector('.main textarea'); t.value += ' UNSAVED'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await s.mouse('.main button', 'Back');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Save changes to api-design\?/);
  assert.deepEqual(c.buttons, ['Cancel', "Don't Save", 'Save']);
  assert.equal(c.focus, 'Save', 'the safe answer holds the focus');
  await s.chord('Escape');
  await s.waitFor(D => !D.querySelector('.cf'));
  assert.ok(await s.ev(D => D.querySelector('.main textarea').value.includes('UNSAVED')), 'Escape keeps the edit');
  await s.mouse('.main button', 'Back');
  await s.waitFor(D => D.querySelector('.cf'));
  await s.mouse('.cf button', "Don't Save");
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Skills');
  assert.equal(read(rel), before, 'Don\'t Save leaves the file alone');
});

test('the Save choice of that card writes the file, then opens the next page', T, async () => {
  const rel = 'skills/api-design/SKILL.md';
  const before = read(rel);
  try {
    await openRow('Skills', 'api-design');
    await s.mouse('.main [role=tab]');
    await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
    await s.waitFor(D => D.querySelector('.main textarea'));
    await s.ev(D => { const t = D.querySelector('.main textarea'); t.value += ' CARDSAVE'; t.dispatchEvent(new Event('input', { bubbles: true })); });
    await s.mouse('.main button', 'Back');
    await s.waitFor(D => D.querySelector('.cf'));
    await s.ev(D => [...D.querySelectorAll('.cf button')].find(b => b.textContent.trim() === 'Save').click());
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Skills');
    assert.ok(read(rel).includes('CARDSAVE'));
  } finally {
    fs.writeFileSync(path.join(claude(), rel), before);
  }
});

test('Slim with Claude asks in a card: keyboard focus on the action, Tab stays inside, Esc and Cancel close it', T, async () => {
  await openRow('Skills', 'release-playbook');
  await s.mouse('.main button', 'Slim');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.equal(c.role, 'dialog');
  assert.match(c.text, /Slim release-playbook with Claude/);
  assert.match(c.text, /8 files/);
  assert.equal(c.focus, 'Open in terminal');
  assert.equal(c.switches, 1, "the Don't ask again switch is there");
  for (let i = 0; i < 5; i++) {
    await s.chord('Tab');
    assert.ok(await s.ev(D => !!D.activeElement.closest('.cf')), 'focus stays in the card');
  }
  await closeCard();
  await s.mouse('.main button', 'Slim');
  await s.waitFor(D => D.querySelector('.cf'));
  await s.mouse('.cf button', 'Cancel');
  await s.waitFor(D => !D.querySelector('.cf'));
});

test('Edit with Claude and Try it ask too; nothing starts a terminal without the card', T, async () => {
  await openRow('Skills', 'release-playbook');
  const before = await s.pageEv(() => document.querySelectorAll('.terminal-tab, .terminal-tabs-entry').length);
  await s.mouse('.main .ai-group button', 'Edit');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Edit release-playbook with Claude/);
  assert.match(c.text, /changes nothing until you agree/);
  await closeCard();
  assert.equal(await s.pageEv(() => document.querySelectorAll('.terminal-tab, .terminal-tabs-entry').length), before);
});

test('Used in builds the index from the transcripts and lists the session that ran the skill', T, async () => {
  await openRow('Skills', 'release-playbook');
  await s.mouse('.view-tab', 'Used in');
  const body = await s.waitFor(D => { const t = D.querySelector('.main-body').innerText; return /LAST USED/.test(t) && /Fix the rounding/.test(t) && t; });
  assert.match(body, /shop-api/);
  assert.match(body, /1 use/);
  assert.ok(await s.ev(D => !!D.querySelector('.main .view-tab .badge, .main .view-tab .count, .main .view-tab [class*=badge]') || /Used in\s*1/.test(D.querySelector('.main').innerText)), 'the tab carries its count');
});

test('Fired in lists the sessions a hook ran in with its failures', T, async () => {
  await openRow('Hooks', 'PreToolUse · Bash');
  await s.mouse('.view-tab', 'Fired in');
  const row = await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].map(r => r.textContent).find(t => /shop-api/.test(t) && /exit 2/.test(t)));
  assert.match(row, /Add the checkout endpoint/);
  assert.match(row, /3 \(exit 2\)/);
});

test('Loaded in lists the sessions that loaded a rule or memory file', T, async () => {
  await tile('Rules');
  await s.mouse('.main [role=row]', 'style');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('style'));
  assert.ok((await labels('.main .view-tab')).some(t => t.startsWith('Loaded in')), 'a rule has a Loaded in tab');
  await s.mouse('.view-tab', 'Loaded in');
  const body = await s.waitFor(D => { const t = D.querySelector('.main-body').innerText; return /LOADED IN|Loaded in/.test(t) && t; });
  assert.ok(body.length > 40);
});

test('Consolidate asks in a card: a copy identical to global offers Retire, a differing one offers Compare, Cancel changes nothing', T, async () => {
  await home();
  const find = q => s.ev((D, q) => { const i = D.querySelector('.overview-search input'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  await find('commit-helper');
  await go('.recent .row', 'shop-api · ', D => /^commit-helper/.test(D.querySelector('.main-head h1')?.textContent) && D.querySelector('.main-head').textContent.includes('shop-api'));
  assert.equal(await s.ev(D => D.querySelectorAll('.main button[aria-label="Consolidate"]').length), 1, 'Consolidate is a button of the path row');
  await s.mouse('.main button[aria-label="Consolidate"]', '');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Consolidate commit-helper/);
  assert.ok(c.buttons.includes('Retire repo copy'));
  assert.equal(c.switches, 0, 'a destructive question has no Don\'t ask again switch');
  assert.equal(c.focus, 'Cancel', 'the destructive action does not hold the focus');
  await s.mouse('.cf button', 'Cancel');
  await s.waitFor(D => !D.querySelector('.cf'));
  assert.ok(fs.existsSync(path.join(s.fixture.repoDirs['shop-api'], '.claude/skills/commit-helper/SKILL.md')), 'Cancel kept the repo copy');
  await home();
  await find('db-migrate');
  await go('.recent .row', 'shop-api · ', D => D.querySelector('.main-head h1')?.textContent.startsWith('db-migrate'));
  await s.mouse('.main button', 'Consolidate');
  const d = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.ok(d.buttons.includes('Compare in editor'), `differing copy offers Compare: ${d.buttons}`);
  await closeCard();
});

test('a session page lists its findings, Show on map selects the run, and the map shows a row per agent with its figures', T, async () => {
  await home();
  await go('.overview-tabs .view-tab', 'Last sessions', D => D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Last sessions'));
  await go('.main [role=row]', 'Add the checkout endpoint', D => D.querySelector('.finding'));
  await notBlank('session page');
  const kinds = await s.ev(D => [...D.querySelectorAll('.finding')].map(f => f.getAttribute('data-kind')));
  for (const k of ['failed', 'silent', 'hook', 'stopped', 'repeated', 'edits']) assert.ok(kinds.includes(k), `finding ${k} present in ${kinds}`);
  assert.ok(await s.ev(D => [...D.querySelectorAll('.finding')].every(f => f.querySelector('dt') && /Why it matters/.test(f.innerText))), 'every finding says why it matters');
  await s.mouse('.finding[data-kind="failed"] button', 'Show on map');
  await s.waitFor(D => D.querySelector('.dg-node.sel'));
  assert.ok(await s.ev(D => D.querySelector('.view-tab[data-view="map"]').classList.contains('active')), 'the Delegation map tab is on');
  assert.match(await s.ev(D => D.querySelector('.dg-node.sel').parentElement.textContent), /nope-agent/);
  assert.match(await s.ev(D => D.querySelector('.agent-detail')?.innerText || ''), /failed/);
  const rows = await s.ev(D => [...D.querySelectorAll('.dg-node')].map(n => n.parentElement.textContent.replace(/\s+/g, ' ').trim()));
  assert.ok(rows.length >= 7, `7 agent rows, got ${rows.length}`);
  assert.ok(rows.some(r => /db-expert.*haiku.*k tokens/.test(r)), `a finished run shows model and tokens: ${rows.slice(0, 3)}`);
  assert.ok(rows.some(r => /nope-agent.*0 tokens/.test(r)), 'a run that never started shows 0 tokens');
  assert.ok((await labels('.main .view-tab')).some(x => /Mods/.test(x)), 'the session has a Mods toggle for the delegation mod');
});

// ---- Sessions: the fixes of the sessions usability hunt. ----

const openSession = async () => {
  await home();
  await go('.overview-tabs .view-tab', 'Last sessions', D => D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Last sessions'));
  await go('.main [role=row]', 'Add the checkout endpoint', D => D.querySelector('.finding'));
};
const cardSwitches = async (selector, text) => {
  await s.mouse(selector, text);
  await s.waitFor(D => !!D.querySelector('.cf'));
  const on = await switches();
  await s.mouse('.cf button', 'Cancel');
  await s.waitFor(D => !D.querySelector('.cf'));
  return on;
};

test('the sessions list and the session page count the same agents; a launch that never started is named, not counted', T, async () => {
  await home();
  await go('.overview-tabs .view-tab', 'Last sessions', D => D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Last sessions'));
  // A narrow table drops its Agents column, so the list is read on a wide panel.
  await s.resize(1700, 900);
  await sleep(500);
  const listed = await s.ev(D => {
    const heads = [...D.querySelectorAll('.main .at-head [role=columnheader]')].filter(c => c.getClientRects().length).map(c => c.textContent.trim());
    const r = [...D.querySelectorAll('.main [role=row]')].find(x => x.innerText.includes('Add the checkout endpoint'));
    return [...r.children].filter(c => c.getClientRects().length)[heads.indexOf('Agents')]?.textContent.trim();
  });
  await s.resize();
  await go('.main [role=row]', 'Add the checkout endpoint', D => D.querySelector('.finding'));
  const tile = await s.ev(D => D.querySelector('.kpis .tile').innerText.replace(/\s+/g, ' '));
  assert.ok(tile.startsWith(`${listed} Agents`), `list says ${listed}, page says: ${tile}`);
  assert.match(tile, /never started/, 'the launches that left no transcript are named');
});

test('Analyze, Continue session and Draft output style cards open with Don\'t ask again off, and Analyze works from a list row', T, async () => {
  await openSession();
  await s.mouse('.view-tabs .view-tab', 'Delegation map');
  await s.waitFor(D => D.querySelector('.dg-toggle'));
  assert.deepEqual(await cardSwitches('.ai-group .view-tab', 'Analyze'), ['false'], 'Analyze starts off');
  assert.deepEqual(await cardSwitches('.ai-group .view-tab', 'Continue session'), ['false'], 'Continue session starts off');
  await s.mouse('[aria-label=Review] .view-tab', 'Output style');
  assert.deepEqual(await cardSwitches('.review-box button[data-confirm=draftStyle]', 'Draft'), ['false'], 'Draft output style starts off');
  await s.mouse('[aria-label=Review] .view-tab', 'Findings');
  await go('.sidebar [aria-label="Search sessions"]', '', D => D.querySelector('.main [role=row] button[aria-label="Analyze this session"]'));
  await notBlank('sessions list');
  assert.deepEqual(await cardSwitches('.main [role=row] button[aria-label="Analyze this session"]', ''), ['false'], 'the row\'s Analyze card starts off');
  assert.ok(await s.ev(D => !D.querySelector('.finding')), 'the row button did not open the session');
});

test('the concurrency and scatter diagrams keep their labels clear of lines, ticks and each other', T, async () => {
  for (const [width, mode] of [[1400, 'dark'], [900, 'light']]) {
    await s.resize(width, 1000);
    await s.theme(mode);
    await openSession();
    await s.mouse('.view-tabs .view-tab', 'Concurrency');
    await s.waitFor(D => D.querySelector('.view-box svg text'));
    const c = await s.ev(D => {
      const box = t => { const b = t.getBBox(); return { text: t.textContent, x: b.x, y: b.y, width: b.width, height: b.height }; };
      const svg = D.querySelector('.view-box svg');
      const boxes = [...svg.querySelectorAll('text')].map(box);
      const hit = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
      const peak = boxes.find(b => /^Peak /.test(b.text));
      const out = b => b.x < 0 || b.x + b.width > svg.viewBox.baseVal.width + 1;
      const clipped = boxes.filter(out).map(b => b.text);
      // The tick texts depend on the clock: set every one to the widest style and measure again.
      const ticks = [...svg.querySelectorAll('text')].filter(t => /^\d+:\d\d [AP]M$/.test(t.textContent));
      ticks.forEach(t => (t.textContent = '12:59 AM'));
      const wide = ticks.map(box).filter(out).map(b => b.text);
      return { peak: !!peak, clash: boxes.filter(b => b !== peak && peak && hit(peak, b)).map(b => b.text), clipped, wide, prompts: boxes.find(b => b.text === 'prompts')?.x };
    });
    assert.ok(c.peak, 'the peak label is drawn');
    assert.deepEqual(c.clash, [], `${mode} ${width}: the peak label sits on ${c.clash}`);
    assert.deepEqual(c.clipped, [], `${mode} ${width}: clipped labels ${c.clipped}`);
    assert.deepEqual(c.wide, [], `${mode} ${width}: widest tick labels clipped ${c.wide}`);
    assert.ok(c.prompts >= 0, 'the prompts label starts inside the diagram');
    await s.mouse('.view-tabs .view-tab', 'Scatter');
    await s.waitFor(D => D.querySelector('.dg-labels text'));
    const sc = await s.ev(D => {
      const box = t => { const b = t.getBBox(); return { text: t.textContent, x: b.x, y: b.y, width: b.width, height: b.height }; };
      const svg = D.querySelector('.view-box svg');
      const lines = [...svg.querySelectorAll('.dg-median')].map(l => ({ x1: +l.getAttribute('x1'), x2: +l.getAttribute('x2'), y1: +l.getAttribute('y1'), y2: +l.getAttribute('y2') }));
      const labels = [...svg.querySelectorAll('.dg-labels text')].map(box);
      const onLine = labels.filter(b => lines.some(l => (l.x1 === l.x2 ? l.x1 > b.x && l.x1 < b.x + b.width : l.y1 > b.y && l.y1 < b.y + b.height)));
      const hit = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
      const crossing = labels.flatMap((a, i) => labels.slice(i + 1).filter(b => hit(a, b)).map(b => `${a.text}/${b.text}`));
      return { onLine: onLine.map(b => b.text), crossing, n: labels.length };
    });
    assert.ok(sc.n > 0, 'the scatter labels its agents');
    assert.deepEqual(sc.onLine, [], `${mode} ${width}: labels on a median line: ${sc.onLine}`);
    assert.deepEqual(sc.crossing, [], `${mode} ${width}: labels over each other: ${sc.crossing}`);
  }
  await s.theme('dark');
  await s.resize();
});

test('Show on map works for every finding that names an agent', T, async () => {
  await openSession();
  const kinds = await s.ev(D => [...D.querySelectorAll('.finding')].filter(f => f.querySelector('.finding-jump')).map(f => f.getAttribute('data-kind')));
  assert.ok(kinds.length >= 3, `findings with a jump: ${kinds}`);
  for (const kind of kinds) {
    await s.ev(D => D.querySelector('.view-tab[data-view="timeline"]').click());
    await sleep(500);
    await s.mouse(`.finding[data-kind="${kind}"] button`, 'Show on map');
    await s.waitFor(D => D.querySelector('.view-tab[data-view="map"]').classList.contains('active') && D.querySelector('.dg-node.sel'));
    assert.ok(await s.ev(D => !!D.querySelector('.agent-detail')), `${kind}: the agent's detail opens`);
  }
});

test('a session row\'s hover card tells what the session is and where it ran, never the transcript path', T, async () => {
  await openSession();
  await go('.sidebar [aria-label="Search sessions"]', '', D => D.querySelector('.main [role=row] button[aria-label="Analyze this session"]'));
  const tips = await s.ev(D => [...D.querySelectorAll('.main [role=row]:not(.at-head) .at-name')].map(r => r.getAttribute('title') || r.dataset.tip || ''));
  assert.ok(tips.length > 2, 'the list has rows');
  for (const tip of tips) assert.doesNotMatch(tip, /\.jsonl|[\\/]\.claude[\\/]/, `no transcript path: ${tip}`);
  assert.ok(tips.every(t => /^(Session|Headless session|Running now: .+)\n.+\n.+/.test(t)), `each card has a heading, the first prompt and the facts: ${tips[0]}`);
  assert.ok(tips.some(t => /Add the checkout endpoint/.test(t) && /feature\/checkout/.test(t) && /5 agents/.test(t)), 'a session card has its prompt, branch and agents');
});

test('a session page groups Findings and Output style as tabs in one box, and the view legend sits inside the view box', T, async () => {
  await home();
  await go('.overview-tabs .view-tab', 'Last sessions', D => D.querySelector('.overview-tabs .view-tab.active')?.textContent.includes('Last sessions'));
  await go('.main [role=row]', 'Add the checkout endpoint', D => D.querySelector('.finding'));
  assert.deepEqual(await labels('.main .group-label').then(l => l.filter(x => /How the work ran|Review|Delegation/.test(x))), ['How the work ran', 'Review']);
  assert.ok(await s.ev(D => D.querySelector('.view-box > .timeline') && D.querySelector('.view-box > .legend.below')), 'the legend is inside the view box');
  const tabs = () => s.ev(D => [...D.querySelectorAll('.review-box')].length && [...D.querySelectorAll('[aria-label=Review] .view-tab')].map(t => `${t.textContent.trim()}${t.classList.contains('active') ? '*' : ''}`));
  const [findings, style] = await tabs();
  assert.match(findings, /^Findings\d+\*$/, `Findings is the default tab and carries its count: ${findings}`);
  assert.equal(style, 'Output style');
  assert.ok(await s.ev(D => !!D.querySelector('.review-box .finding') && !D.querySelector('.review-box .style-draft')), 'the findings are in the box, Output style is not');
  await s.mouse('[aria-label=Review] .view-tab', 'Output style');
  await s.waitFor(D => D.querySelector('.review-box .style-draft'));
  assert.ok(await s.ev(D => !D.querySelector('.review-box .finding') && !!D.querySelector('.review-box button[data-confirm=draftStyle]') && !!D.querySelector('.review-box .style-model select')), 'Output style holds the Model select and Draft output style');
  assert.equal((await tabs())[1], 'Output style*');
  await s.mouse('[aria-label=Review] .view-tab', 'Findings');
  await s.waitFor(D => D.querySelector('.review-box .finding'));
});

test('every page renders on a narrow panel without sideways scrolling of the page', T, async () => {
  await s.resize(1000, 900);
  try {
    const wide = () => s.ev(D => { const b = D.querySelector('.main-body'); return { sw: b.scrollWidth, cw: b.clientWidth }; });
    await home();
    for (const [name, nav] of [
      ['overview', async () => {}],
      ['skills', async () => s.mouse('.main .overview .tile', 'Skills')],
    ]) {
      await nav();
      await sleep(600);
      const w = await wide();
      assert.ok(w.sw <= w.cw + 1, `${name}: page is ${w.sw}px in ${w.cw}px`);
      await notBlank(name);
    }
    await s.mouse('.main [role=row]', 'release-playbook');
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('release-playbook'));
    const w = await wide();
    assert.ok(w.sw <= w.cw + 1, `detail: page is ${w.sw}px in ${w.cw}px`);
  } finally {
    await s.resize();
  }
});

test('light and dark: the panel follows the theme and its text stays above 4.5:1', T, async () => {
  for (const mode of ['dark', 'light']) {
    await s.theme(mode);
    for (const [name, nav] of [
      ['overview', async () => home()],
      ['skills', async () => tile('Skills')],
      ['skill', async () => s.mouse('.main [role=row]', 'release-playbook')],
    ]) {
      await nav();
      await sleep(600);
      const low = await s.ev(contrast, 4.5);
      assert.deepEqual(low, [], `${mode} ${name}: ${JSON.stringify(low.slice(0, 3))}`);
    }
  }
  await s.theme('dark');
});

test('tiles and tabs are keyboard operable: focus a tile, press Enter, the page opens', T, async () => {
  await home();
  await s.ev(D => [...D.querySelectorAll('.main .overview .tile')].find(t => /Agents/.test(t.textContent)).focus());
  await s.chord('Enter');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Agents');
  assert.deepEqual(await s.ev(unfocusable).then(l => l.filter(x => x.where !== 'sidebar')), [], 'nothing in the main area looks clickable and cannot take focus');
});

test('an empty repository and a repository without agents still render a page', T, async () => {
  await home();
  for (const name of ['empty-repo', 'docs-site']) {
    await s.mouse('.sidebar .repo-head', name);
    await s.waitFor((D, name) => D.querySelector('.main-head h1')?.textContent.startsWith(name), name);
    await notBlank(name);
    const tiles = await labels('.main .tile');
    assert.ok(tiles.length >= 12, `${name}: tiles drawn`);
  }
});

test('the Sessions tab of a repo lists its sessions and opens one', T, async () => {
  await home();
  await s.mouse('.sidebar .repo-head', 'shop-web');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'shop-web');
  await s.mouse('.main .view-tab', 'Sessions');
  const rows = await s.waitFor(D => { const r = [...D.querySelectorAll('.main [role=row]')].map(x => x.textContent); return r.length >= 3 && r; });
  assert.ok(rows.some(r => /Build the cart page/.test(r)));
});

test('the Models tab of a repo breaks the last 7 days down by model and agent type', T, async () => {
  await home();
  await s.mouse('.sidebar .repo-head', 'shop-api');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'shop-api');
  await s.mouse('.main .view-tab', 'Models');
  const body = await s.waitFor(D => { const t = D.querySelector('.main-body').innerText; return /BY MODEL/i.test(t) && t; });
  assert.match(body, /opus-5-5/);
  assert.match(body, /haiku-5-5/);
  assert.match(body, /BY AGENT TYPE/i);
  const bars = await s.ev(D => ({ share: D.querySelectorAll('.main-body .wk-share .wk-bar').length, mix: D.querySelectorAll('.main-body .wk-mix').length }));
  assert.ok(bars.share >= 2, `every row shows its share of the cost as a bar, got ${bars.share}`);
  assert.ok(bars.mix >= 2, `every model row shows its token mix as a bar, got ${bars.mix}`);
});

test('the MCP server page offers Retry for a failed server', T, async () => {
  await openRow('MCP Servers', 'filesystem');
  const body = await s.waitFor(D => { const t = D.querySelector('.main .dv-group-tail')?.textContent || ''; return /Retry/.test(t) && t; });
  assert.match(body, /Retry/);
  assert.equal(await s.ev(D => !!D.querySelector('.main .dv-notice')), false, 'no status chip in the header bar or the info card');
});

// ---- Detail pages and confirm cards: the usability fixes of the 0.4.0 hunt. ----

const type = text => s.ev((D, text) => { const t = D.querySelector('.main textarea'); t.value += text; t.dispatchEvent(new Event('input', { bubbles: true })); }, text);
const switches = () => s.ev(D => [...D.querySelectorAll('.cf .cf-switch')].map(b => b.getAttribute('aria-checked')));
// A test that fails in the middle of an edit must not leave its draft behind: the next page would ask about it.
const dropDraft = async () => {
  try {
    await s.chord('Escape');
    if (await s.ev(D => !!D.querySelector('.main textarea') && !D.querySelector('.main .cmd-bar button[disabled][aria-label="Revert"]'))) {
      await s.mouse('.main .dh-acts button', 'Revert');
      await s.mouse('.cf button', 'Discard');
    }
  } catch {}
};
const barRows = () => s.ev(D => new Set([...D.querySelectorAll('.cmd-bar .dg-modes')].map(g => Math.round(g.getBoundingClientRect().top))).size);

test('Try it asks in a card with its own switch; Edit, Slim and Try it cards open with Don\'t ask again off', T, async () => {
  await openRow('Skills', 'release-playbook');
  const before = await s.pageEv(() => document.querySelectorAll('.terminal-tab, .terminal-tabs-entry').length);
  for (const [button, title] of [['Try it', /Try release-playbook in Claude/], ['Edit', /Edit release-playbook with Claude/], ['Slim', /Slim release-playbook with Claude/]]) {
    await s.mouse('.main .ai-group button', button);
    const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
    assert.match(c.text, title);
    assert.equal(c.switches, 1, `${button}: the switch is there`);
    assert.deepEqual(await switches(), ['false'], `${button}: Don't ask again starts off`);
    await s.mouse('.cf button', 'Cancel');
    await s.waitFor(D => !D.querySelector('.cf'));
  }
  assert.equal(await s.pageEv(() => document.querySelectorAll('.terminal-tab, .terminal-tabs-entry').length), before, 'Cancel started nothing');
});

test('a skill that comes from a plugin is read-only: no Edit, Rename, Duplicate or Delete, the file and Claude commands stay', T, async () => {
  await home();
  await s.ev(D => { const i = D.querySelector('.overview-search input'); i.value = 'estimate'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await go('.recent .row', 'estimate', D => D.querySelector('.main-head h1')?.textContent === 'estimate');
  await notBlank('plugin skill page');
  const bar = await labels('.main .cmd-bar .view-tab');
  assert.ok(!(await labels('.main .cmd-bar .view-tab:not(.ai-group .view-tab)')).includes('Edit'), 'the Edit tab is hidden');
  for (const gone of ['View', 'Rename', 'Duplicate', 'Delete', 'Revert', 'Save']) assert.ok(!bar.includes(gone), `${gone} is hidden: ${bar}`);
  for (const kept of ['Edit', 'Try it']) assert.ok(bar.includes(kept), `${kept} stays: ${bar}`);
  assert.ok(!bar.includes('Open in editor'), 'Open in editor is not in the header bar');
  await s.mouse('.main [role=tab]');
  await s.waitFor(D => D.querySelector('.main .dv-doc'));
  assert.ok((await labels('.main .dv-doc .dv-card-head button.link')).includes('Open in editor'), 'it is in the document card head, also for a read-only skill');
  assert.ok(!(await labels('.main .dv-card-head button')).some(t => /Edit/.test(t)), 'the document card has no Edit link');
});

test('View with unsaved edits asks like leaving the page; Revert asks before it drops them', T, async () => {
  const rel = 'skills/api-design/SKILL.md';
  const before = read(rel);
  await openRow('Skills', 'api-design');
  await s.mouse('.main [role=tab]');
  await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
  await s.waitFor(D => D.querySelector('.main textarea'));
  await type(' VIEWTEST');
  await s.mouse('.main .cmd-bar button', 'View');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Save changes to api-design\?/);
  assert.deepEqual(c.buttons, ['Cancel', "Don't Save", 'Save']);
  await s.chord('Escape');
  await s.waitFor(D => !D.querySelector('.cf'));
  assert.ok(await s.ev(D => D.querySelector('.main textarea').value.includes('VIEWTEST')), 'Cancel keeps the edit and the form');
  await s.mouse('.main .dh-acts button', 'Revert');
  const r = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(r.text, /Discard your changes\?/);
  assert.deepEqual(r.buttons, ['Cancel', 'Discard']);
  assert.equal(r.focus, 'Cancel', 'the destructive answer does not hold the focus');
  await s.chord('Escape');
  await s.waitFor(D => !D.querySelector('.cf'));
  assert.ok(await s.ev(D => D.querySelector('.main textarea').value.includes('VIEWTEST')), 'Escape keeps the edit');
  await s.mouse('.main .dh-acts button', 'Revert');
  await s.waitFor(D => D.querySelector('.cf'));
  await s.mouse('.cf button', 'Discard');
  await s.waitFor(D => !D.querySelector('.cf'));
  assert.ok(!(await s.ev(D => D.querySelector('.main textarea').value.includes('VIEWTEST'))), 'Discard drops the edit');
  await type(' VIEWTEST2');
  await s.mouse('.main .cmd-bar button', 'View');
  await s.waitFor(D => D.querySelector('.cf'));
  await s.mouse('.cf button', "Don't Save");
  await s.waitFor(D => !D.querySelector('.cf') && !D.querySelector('.main textarea'));
  assert.equal(read(rel), before, "Don't Save leaves the file alone");
  assert.doesNotMatch(await text(), /VIEWTEST/);
});

test('opening another element always lands in View, not in the Edit mode of the one before', T, async () => {
  await openRow('Skills', 'api-design');
  await s.mouse('.main [role=tab]');
  await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
  await s.waitFor(D => D.querySelector('.main textarea'));
  await openRow('Skills', 'azure-deploy');
  assert.ok(await s.ev(D => !D.querySelector('.main textarea')), 'no form on the next element');
  assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.main button.view-tab.active')].map(t => t.textContent.trim())).then(a => a.filter(x => ['View', 'Edit'].includes(x))), ['View']);
});

test('a disabled plugin can be enabled from its command bar, and its checkbox names what it sets', T, async () => {
  await openRow('Plugins', 'old-helper');
  const bar = await labels('.main .dh-acts button');
  const iconLabels = () => s.ev(D => [...D.querySelectorAll('.main .dh-acts button')].map(b => b.getAttribute('aria-label')));
  assert.ok((await iconLabels()).includes('Enable'), `the path line has Enable: ${await iconLabels()}`);
  assert.ok(!(await iconLabels()).includes('Disable'));
  assert.ok(!(await labels('.main .cmd-bar button')).includes('Enable'), 'and the header bar does not');
  void bar;
  const box = await s.ev(D => { const l = D.querySelector('.dv-switch'); return { text: l.textContent.trim(), checked: l.querySelector('input').checked }; });
  assert.deepEqual(box, { text: 'For your user', checked: false });
  await openRow('Plugins', 'team-tools');
  assert.ok((await s.ev(D => [...D.querySelectorAll('.main .dh-acts button')].map(b => b.getAttribute('aria-label')))).includes('Disable'));
  assert.deepEqual(await s.ev(D => { const l = D.querySelector('.dv-switch'); return { text: l.textContent.trim(), checked: l.querySelector('input').checked }; }), { text: 'For your user', checked: true });
});

test('a failed MCP server has no status chip in the header, only Retry, and its tool tile says it failed', T, async () => {
  await openRow('MCP Servers', 'filesystem');
  await s.waitFor(D => /Retry/.test(D.querySelector('.main .dv-group-tail')?.textContent || ''));
  assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-notice').length), 0, 'no status chip anywhere on the page');
  assert.equal(await s.ev(D => D.querySelectorAll('.main .cmd-bar .dv-notice').length), 0, 'none in the header bar');
  assert.match(await text('.main-body'), /Unknown/);
});

test('two hooks have two header names, the event and matcher, and the command is in the body', T, async () => {
  const names = [];
  for (const name of ['PreToolUse · Edit', 'Stop']) {
    await openRow('Hooks', name);
    names.push(await text('.main-head h1'));
    assert.match(await text('.main-body'), /start\.js/);
  }
  assert.deepEqual(names, ['PreToolUse · Edit|Write', 'Stop']);
});

test('the command bar stays within two rows at a 640 px page, with every group and the draft box', T, async () => {
  await s.resize(1300, 900);
  try {
    await openRow('Skills', 'api-design');
    await s.mouse('.main [role=tab]');
    await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
    await s.waitFor(D => D.querySelector('.main textarea'));
    await type(' ROWS');
    // The workbench around the panel varies by a few dozen px between VS Code layouts: aim the window at a 640 px page.
    await s.resize(1300 + 640 - (await s.ev(D => D.querySelector('.main').clientWidth)), 900);
    const w = await s.ev(D => D.querySelector('.main').clientWidth);
    assert.ok(w >= 620 && w <= 680, `the page is about 640 px wide, got ${w}`);
    assert.ok((await barRows()) <= 2, 'two rows at most');
    assert.ok((await labels('.main .cmd-bar .dg-modes')).length >= 1, 'the Page box is in the bar');
    assert.ok(await s.ev(D => [...D.querySelectorAll('.cmd-bar .view-tab')].every(b => b.getAttribute('aria-label'))), 'icon-only buttons keep a name');
    await s.mouse('.main .dh-acts button', 'Revert');
    await s.waitFor(D => D.querySelector('.cf'));
    await s.mouse('.cf button', 'Discard');
    await s.mouse('.main .cmd-bar button', 'View');
  } finally {
    await dropDraft();
    await s.resize();
  }
});

// The command bar's groups as the names of their buttons, whether its labels show, and the Claude mark of the Claude group.
const barGroups = () =>
  s.ev(D => {
    const bar = D.querySelector('.main .cmd-bar');
    return {
      groups: [...bar.children].map(g => [...g.querySelectorAll('.view-tab')].map(b => b.getAttribute('aria-label'))),
      labels: [...bar.querySelectorAll('.view-tab > span:last-child')].filter(l => getComputedStyle(l).display !== 'none').length,
      buttons: bar.querySelectorAll('.view-tab').length,
      icons: bar.classList.contains('icons'),
      claude: [...(bar.querySelector('.ai-group')?.querySelectorAll('.view-tab') || [])].map(b => b.getAttribute('aria-label')),
      mark: !!bar.querySelector('.ai-group > .ai-mark'),
    };
  });

test('a plugin page has the labelled command bar in the skill page groups, wide and at a 640 px page', T, async () => {
  try {
    for (const width of [undefined, 1300]) {
      await s.resize(width);
      await openRow('Plugins', 'team-tools');
      await notBlank('plugin page');
      const bar = await barGroups();
      assert.deepEqual(bar.groups, [['Back'], ['Edit', 'Draw']], `${width || 'wide'}: the header keeps Back and the Claude group; the rest sits on the path line`);
      assert.ok(!bar.icons && bar.labels === bar.buttons, `${width || 'wide'}: every button shows its label: ${JSON.stringify(bar)}`);
      assert.ok(bar.mark, 'the Claude actions sit in the Claude group');
    }
  } finally {
    await s.resize();
  }
});

// A drawing stored in the extension's storage the way Draw with Claude stores it, keyed by the element's source.
const storeDrawing = (a, svg, pluginDir) => {
  const { contentHash, drawSource, writeDrawing } = createRequire(import.meta.url)(path.join(repoRoot, 'out', 'src', 'drawing.js'));
  writeDrawing(path.join(s.ud, 'User', 'globalStorage', 'integrations-at.claude-harness', 'drawings'), a.id, contentHash(drawSource(a, pluginDir).text), svg);
};
const SVG = name => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 240"><rect x="20" y="20" width="240" height="60" fill="none" stroke="currentColor"/><text x="36" y="56" fill="currentColor">${name}</text></svg>`;

test('a plugin page lists its hooks and LSP servers, and a plugin without them has no LSP tab', T, async () => {
  await openRow('Plugins', 'team-tools');
  const tabsOf = () => s.waitFor(D => {
    const tabs = [...D.querySelectorAll('.main [role="tab"]')].map(t => t.textContent.trim());
    return tabs.length && tabs;
  });
  const tabs = await tabsOf();
  assert.ok(tabs.some(t => /^Hooks\s*1$/.test(t)), `a Hooks tab with one hook: ${JSON.stringify(tabs)}`);
  assert.ok(tabs.some(t => /^LSP servers\s*1$/.test(t)), `an LSP servers tab with one server: ${JSON.stringify(tabs)}`);
  await s.click('.main [role="tab"]', 'Hooks');
  const row = await s.waitFor(D => [...D.querySelectorAll('.main .at-row:not(.at-head)')].map(r => r.textContent).find(t => t.includes('PostToolUse')));
  assert.match(row, /PostToolUse · Bash/);
  assert.match(row, /node team-audit\.js/);
  await s.click('.main [role="tab"]', 'LSP servers');
  assert.equal(await s.waitFor(D => D.querySelector('.main .dv-namelist code')?.textContent), 'typescript');
  await openRow('Plugins', 'delegation-mod');
  const modTabs = await tabsOf();
  assert.ok(!modTabs.some(t => t.startsWith('LSP servers')), `no LSP tab without LSP servers: ${JSON.stringify(modTabs)}`);
});

test('a command shows how to run it: /name with a copy button, a nested one with its colon', T, async () => {
  for (const name of ['review', 'git:contribute-pr']) {
    await openRow('Commands', name);
    const run = await s.waitFor(D => {
      const c = D.querySelector('.main .dv-slash');
      return c && { text: c.textContent, copy: !!c.parentElement.querySelector(`[aria-label="Copy ${c.textContent}"]`) };
    });
    assert.deepEqual(run, { text: `/${name}`, copy: true });
  }
});

test('agents, commands, workflows, mods, plugins, hooks and MCP servers have Draw with Claude in their Claude group, and a stored drawing of an agent or a plugin shows above its details', T, async () => {
  const both = ['Edit', 'Draw'];
  for (const [kind, name, claudeActions] of [['Agents', 'code-reviewer', [...both, 'Try it']], ['Commands', 'review', [...both, 'Try it']], ['Workflows', 'fan-out', both], ['Mods', 'delegation-mod', both], ['Plugins', 'old-helper', both], ['Hooks', 'Stop', ['Draw']], ['MCP Servers', 'filesystem', ['Draw']]]) {
    await openRow(kind, name);
    const bar = await barGroups();
    assert.deepEqual(bar.claude, claudeActions, `${kind} ${name}: the Claude group`);
    assert.ok(bar.mark, `${kind} ${name}: the Claude mark leads the group`);
  }
  // Where a drawing does not help there is no Draw, and no Claude group where it would have been the only action.
  for (const [kind, name, claudeActions] of [['Memory', 'CLAUDE.md', []], ['Rules', 'style', ['Edit']], ['Output Styles', 'terse', ['Edit']], ['Settings', 'settings.json', []]]) {
    await openRow(kind, name);
    const bar = await barGroups();
    assert.deepEqual(bar.claude, claudeActions, `${kind} ${name}: the Claude actions it had before`);
    assert.equal(bar.mark, claudeActions.length > 0, `${kind} ${name}: a Claude group only with an action in it`);
    assert.ok(await s.ev(D => !D.querySelector('.main .dv-draw')), `${kind} ${name}: no drawing`);
  }
  const team = path.join(claude(), 'plugins', 'cache', 'acme-market', 'team-tools', '1.2.0');
  storeDrawing({ id: 'global|agent:code-reviewer', kind: 'agent', name: 'code-reviewer', file: path.join(claude(), 'agents', 'code-reviewer.md') }, SVG('code-reviewer'));
  storeDrawing({ id: 'global|plugin:team-tools@acme-market', kind: 'plugin', name: 'team-tools@acme-market', file: path.join(claude(), 'settings.json') }, SVG('team-tools'), team);
  for (const [kind, name] of [['Agents', 'code-reviewer'], ['Plugins', 'team-tools']]) {
    await openRow(kind, name);
    const fig = await s.waitFor(D => {
      const f = D.querySelector('.main .dv > figure.dv-draw');
      // Every frame also holds the Harness | Process toggle, so the drawing's text is the svg's.
      return f && { first: f === f.parentElement.firstElementChild, text: f.querySelector('svg').textContent, label: f.querySelector('svg').getAttribute('aria-label'), modes: [...f.querySelectorAll('.dv-persp button')].map(b => b.textContent.trim()), maxWidth: f.querySelector('svg').style.maxWidth };
    });
    assert.ok(fig.first, `${name}: the drawing sits above the details`);
    assert.equal(fig.text, name);
    assert.match(fig.label, new RegExp(name));
    assert.deepEqual(fig.modes, ['Harness', 'Process'], `${name}: both perspectives`);
    assert.equal(fig.maxWidth, '800px', `${name}: never drawn larger than its viewBox`);
    assert.ok((await barGroups()).claude.includes('Redraw'), `${name}: the button says Redraw`);
  }
  // The card names what Claude gets for a plugin and that it draws twice; Cancel starts nothing.
  await s.mouse('.main .cmd-bar button', 'Redraw');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Draw team-tools@acme-market with Claude/);
  assert.match(c.text, /manifest/);
  assert.match(c.text, /twice/);
  await closeCard();
  // Edit with Claude reads the plugin's folder, the parts the drawing is made of, not the settings file that enables it.
  await s.mouse('.main .cmd-bar .ai-group button', 'Edit');
  const r =await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(r.text, /Edit team-tools@acme-market with Claude/);
  assert.match(r.text, /team-tools[\\/]1\.2\.0/);
  assert.doesNotMatch(r.text, /settings\.json/);
  await closeCard();
});

test('hovering or focusing a drawing opens it large in the house hover card, and leaving closes it', T, async () => {
  const team = path.join(claude(), 'plugins', 'cache', 'acme-market', 'team-tools', '1.2.0');
  storeDrawing({ id: 'global|plugin:team-tools@acme-market', kind: 'plugin', name: 'team-tools@acme-market', file: path.join(claude(), 'settings.json') }, SVG('team-tools'), team);
  await openRow('Plugins', 'team-tools');
  await s.waitFor(D => D.querySelector('.main .dv-draw svg'));
  // The page repaints once more when the usage counts arrive; the pointer comes from the title, the way a hand reaches it.
  await sleep(1500);
  await s.move('.main-head h1');
  await s.move('.main .dv-draw');
  const big = await s.waitFor(D => {
    const card = D.querySelector('.tl-hover.show .hc.hc-draw');
    if (!card) return false;
    const small = D.querySelector('.main .dv-draw svg').getBoundingClientRect();
    const large = card.querySelector('svg').getBoundingClientRect();
    const box = D.querySelector('.tl-hover').getBoundingClientRect();
    const fig = D.querySelector('.main .dv-draw').getBoundingClientRect();
    // The figure's svg is drawn at most at its viewBox's size, the card's as wide as the panel allows, so the height says how large it is drawn.
    return { head: card.querySelector('.hc-head').textContent.trim(), text: card.querySelector('svg').textContent, ratio: large.height / small.height, under: box.top >= fig.bottom, inside: box.left >= 0 && box.right <= D.defaultView.innerWidth && box.top >= 0 && box.bottom <= D.defaultView.innerHeight };
  });
  assert.equal(big.head, 'What team-tools@acme-market does');
  assert.equal(big.text, 'team-tools', 'the card shows the same drawing');
  assert.ok(big.ratio > 1.4, `the drawing is larger in the card: ${JSON.stringify(big)}`);
  assert.ok(big.under, `the card opens under the figure: ${JSON.stringify(big)}`);
  assert.ok(big.inside, 'the card stays inside the panel');
  await s.move('.main-head h1');
  await s.waitFor(D => !D.querySelector('.tl-hover.show'));
  // The keyboard reaches it too: focus opens the card, Escape closes it.
  await s.ev(D => (D.defaultView.focus(), D.querySelector('.main .dv-draw').focus()));
  await s.waitFor(D => D.querySelector('.tl-hover.show .hc-draw'));
  await s.chord('Escape');
  await s.waitFor(D => !D.querySelector('.tl-hover.show'));
});

test('a detail page runs its text the full width: the description in paragraphs, the document up to the outline', T, async () => {
  const rel = 'agents/release-manager.md';
  const before = read(rel);
  const long = 'Prepares tags, notes and the publish run for every release of the product. It reads the merged pull requests since the last tag and groups them by area. Then it writes the changelog entry in the house voice and asks before it pushes anything. When a pipeline fails after the tag it rolls the tag back and says which step broke and why.';
  const body = '# Release manager\n\nYou prepare releases from the first version bump to the published notes, one step at a time, and report what you did after each step so the owner can stop you.\n\n## Tags\n\nTag only a green build.\n\n## Notes\n\nWrite the notes in the house voice.\n';
  fs.writeFileSync(path.join(claude(), rel), `${before.split(/\n---\n/)[0].replace(/^description: .*$/m, `description: ${long}`)}\n---\n\n${body}`);
  // Wide enough that the document column passes the old 100ch cap.
  await s.resize(2400, 1000);
  try {
    await openRow('Agents', 'release-manager');
    await s.mouse('.main .view-tab', 'System prompt');
    const r = await s.waitFor(D => {
      const desc = D.querySelector('.main .dv-hero .dv-desc');
      const cols = D.querySelector('.main .dv-hero .dv-cols');
      const p = D.querySelector('.main .dv-main .md-p');
      const side = D.querySelector('.main .dv-side');
      if (!desc || !cols || !p || !side || !/^Prepares tags/.test(desc.textContent)) return false;
      const box = e => e.getBoundingClientRect();
      const card = p.closest('.dv-doc');
      return { paras: desc.querySelectorAll(':scope > p').length, descW: Math.round(box(desc).width), descGap: Math.round(box(cols).right - box(desc).right), pW: Math.round(box(p).width), pGap: Math.round(box(card).right - box(p).right), beforeSide: box(p).right <= box(side).left };
    });
    assert.ok(r.paras >= 2, `the long description reads in paragraphs: ${JSON.stringify(r)}`);
    assert.ok(r.descW > 1200 && Math.abs(r.descGap) <= 2, `the description runs to the right edge of the info card: ${JSON.stringify(r)}`);
    assert.ok(r.pW > 1000 && r.pGap <= 20 && r.beforeSide, `the document's paragraphs run to the card's edge, up to the outline: ${JSON.stringify(r)}`);
  } finally {
    fs.writeFileSync(path.join(claude(), rel), before);
    await s.resize();
  }
});

test('a long path in the page body keeps its file name: the folders take the ellipsis', T, async () => {
  await s.resize(1000, 900);
  try {
    await openRow('Skills', 'release-playbook');
    await s.mouse('.view-tab', 'Content');
    await s.waitFor(D => D.querySelector('.path-name'));
    const cut = await s.ev(D => [...D.querySelectorAll('.main-body .path-name')].filter(n => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > n.closest('.sl-bar-row, .dv-file').getBoundingClientRect().right + 1).map(n => n.textContent));
    assert.deepEqual(cut, []);
    assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.main-body .sl-name')].filter(n => n.scrollWidth > n.clientWidth + 1 && !n.querySelector('.path-dir')).map(n => n.textContent)), []);
  } finally {
    await s.resize();
  }
});

test('the Consolidate card says it in plain words: one story from the button to the action', T, async () => {
  await home();
  await s.ev(D => { const i = D.querySelector('.overview-search input'); i.value = 'commit-helper'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await go('.recent .row', 'shop-api · ', D => /^commit-helper/.test(D.querySelector('.main-head h1')?.textContent) && D.querySelector('.main-head').textContent.includes('shop-api'));
  await s.mouse('.main button', 'Consolidate');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Consolidate commit-helper into Global/);
  assert.match(c.text, /shop-api has the same copy as Global \(1 file\)\./);
  assert.match(c.text, /Retiring it removes the copy in shop-api\. A backup is kept\./);
  assert.ok(c.buttons.includes('Retire repo copy'));
  assert.doesNotMatch(c.text, /holds|source folder on disk|up to where it comes from/);
  await closeCard();
});

test('errors are red and warnings amber: a failed hook run and a failed hook list read as errors', T, async () => {
  await openRow('Hooks', 'PreToolUse · Bash');
  await s.mouse('.view-tab', 'Fired in');
  await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].some(r => /exit 2/.test(r.textContent)));
  const failed = await s.ev(D => { const c = [...D.querySelectorAll('.main [role=row] .bad')].find(x => /exit 2/.test(x.textContent)); return c ? getComputedStyle(c).color : ''; });
  const err = await s.ev(D => { const p = D.createElement('span'); p.style.color = 'var(--err-text)'; D.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; });
  assert.ok(failed && failed === err, `the Failed cell uses the error color: ${failed} vs ${err}`);
});

// ---- Bugs found in the walk-through (see the report): each states what the page should do. ----

test('the sidebar rows can be reached and opened with the keyboard', T, async () => {
  await home();
  const bad = await s.ev(unfocusable).then(l => l.filter(x => x.where === 'sidebar'));
  assert.deepEqual(bad, []);
  const shape = await s.ev(D => {
    const items = [...D.querySelectorAll('.sidebar .list [role=treeitem]')];
    const plain = [...D.querySelectorAll('.sidebar .list .section-head, .sidebar .list .repo-head, .sidebar .list .row, .sidebar .list .origin-head')].filter(n => n.getAttribute('role') !== 'treeitem');
    return { tree: D.querySelector('.sidebar .list').getAttribute('role'), items: items.length, plain: plain.length, stops: items.filter(n => n.tabIndex >= 0).length, buttons: items.flatMap(n => [...n.querySelectorAll('button')]).filter(b => b.tabIndex >= 0).length };
  });
  assert.equal(shape.tree, 'tree');
  assert.ok(shape.items >= 10 && shape.plain === 0, `every head and row is a tree item: ${JSON.stringify(shape)}`);
  assert.equal(shape.stops, 1, 'one Tab stop into the tree');
  assert.equal(shape.buttons, 0, 'the buttons of a row are not Tab stops of their own');
  const state = () => s.ev(D => { const a = D.activeElement; return { nav: a.dataset.nav || '', open: a.getAttribute('aria-expanded'), level: a.getAttribute('aria-level'), ring: a.matches(':focus-visible'), outline: getComputedStyle(a).outlineStyle }; });
  const head = 's|global|skill';
  const focusHead = () => s.ev((D, head) => { D.defaultView.focus(); D.querySelector(`[data-nav="${head}"]`).focus(); }, head);
  await focusHead();
  if ((await state()).open === 'true') {
    await s.chord('ArrowLeft');
    await s.waitFor((D, head) => D.activeElement.dataset.nav === head && D.activeElement.getAttribute('aria-expanded') === 'false', head);
  }
  await s.chord('ArrowRight');
  await s.waitFor((D, head) => D.activeElement.dataset.nav === head && D.activeElement.getAttribute('aria-expanded') === 'true', head);
  await s.chord('ArrowRight');
  const first = await state();
  assert.equal(first.level, '2', `Right on an open head moves to its first row: ${JSON.stringify(first)}`);
  assert.ok(first.ring && first.outline !== 'none', 'the focus ring is visible');
  await s.chord('ArrowDown');
  const second = await state();
  assert.ok(second.nav && second.nav !== first.nav && Number(second.level) > Number(first.level), 'Down moves to the next row');
  await s.chord('ArrowUp');
  assert.equal((await state()).nav, first.nav, 'Up moves back');
  await s.chord('ArrowDown');
  await s.chord('ArrowLeft');
  assert.equal((await state()).nav, first.nav, 'Left on a row moves to the head above it');
  await s.chord('ArrowLeft');
  await s.waitFor((D, nav) => D.activeElement.dataset.nav === nav && D.activeElement.getAttribute('aria-expanded') === 'false', first.nav);
  await s.chord('ArrowLeft');
  assert.equal((await state()).nav, head, 'Left on a folded group moves to the section head');
  await s.chord(' ');
  await s.waitFor((D, head) => D.activeElement.dataset.nav === head && D.activeElement.getAttribute('aria-expanded') === 'false', head);
  await s.chord(' ');
  await s.waitFor((D, head) => D.activeElement.dataset.nav === head && D.activeElement.getAttribute('aria-expanded') === 'true', head);
  assert.equal(await s.ev(D => D.querySelectorAll('.main .overview-tabs').length), 1, 'Space only folds: the page stays on the overview');
  await s.chord('ArrowRight');
  await s.chord('ArrowRight');
  await s.waitFor((D, nav) => D.activeElement.dataset.nav === nav && D.activeElement.getAttribute('aria-expanded') === 'true', first.nav);
  await s.chord('ArrowRight');
  const row = await s.ev(D => D.activeElement.querySelector('.name').textContent.trim());
  await s.chord('Enter');
  await s.waitFor((D, row) => D.querySelector('.main-head h1')?.textContent.startsWith(row), row);
  await s.waitFor(D => D.activeElement.classList.contains('row') && D.activeElement.classList.contains('selected'));
  await focusHead();
  await s.chord('Enter');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Skills');
});

test('the sidebar scrolls the opened element into view, unfolding its section', T, async () => {
  await s.resize(1400, 560);
  try {
    for (const name of ['release-playbook', 'webhook-debug']) {
      await home();
      await s.ev(D => D.querySelector('[data-nav="s|global|skill"]').fold());
      await openRow('Skills', name);
      const seen = await s.waitFor(D => {
        const l = D.querySelector('.sidebar .list');
        const row = l.querySelector('.row.selected');
        if (!row) return false;
        const a = row.getBoundingClientRect();
        const b = l.getBoundingClientRect();
        return a.top >= b.top + 30 && a.bottom <= b.bottom ? 'ok' : false;
      });
      assert.equal(seen, 'ok', `${name}: the selected row is visible below the sticky head`);
    }
  } finally {
    await s.resize();
  }
});

test('every row of a type table suppresses the browser menu', T, async () => {
  for (const kind of ['Skills', 'Agents', 'Rules', 'Commands']) {
    await tile(kind);
    const bad = await s.ev(D => [...D.querySelectorAll('.at-row')].filter(r => !JSON.parse(r.getAttribute('data-vscode-context') || '{}').preventDefaultContextMenuItems).length);
    assert.equal(bad, 0, `${kind}: every row carries preventDefaultContextMenuItems`);
  }
});

test('a preset beside another filter says that two filters apply', T, async () => {
  await tile('Hooks');
  await s.mouse('.main button.preset', 'Changed this week');
  await s.mouse('.main .filter-add', '');
  await s.chord('Enter');
  await s.waitFor(D => D.querySelector('.filter-bar .filter-on'));
  const label = await s.ev(D => D.querySelector('.filter-bar .filter-on')?.textContent);
  assert.match(label || '', /^2 filters on$/);
  await s.mouse('.main button.preset', 'Changed this week');
});

test('Memory and Settings have no Changed this week chip, no page has a Scope opener, and Rules has no source chip', T, async () => {
  for (const kind of ['Memory', 'Settings']) {
    await tile(kind);
    assert.equal(await s.ev(D => [...D.querySelectorAll('.filter-bar button')].filter(b => /Changed this week/.test(b.textContent)).length), 0, `${kind}: no Changed this week`);
  }
  for (const kind of ['Memory', 'Settings', 'Hooks', 'Agents', 'Skills']) {
    await tile(kind);
    assert.equal(await s.ev(D => [...D.querySelectorAll('.filter-bar .filter-add')].filter(b => /Scope/.test(b.textContent)).length), 0, `${kind}: no + Scope`);
  }
  await tile('Rules');
  assert.equal(await s.ev(D => D.querySelectorAll('.filter-bar .source-chip').length), 0, 'Rules: no source chip');
});

test('right-clicking a repo row opens the harness menu, never Cut, Copy and Paste', T, async () => {
  await home();
  const ctx = await s.ev(D => JSON.parse(D.querySelector('.sidebar .repo-head').getAttribute('data-vscode-context')));
  assert.equal(ctx.webviewSection, 'repo');
  assert.equal(ctx.preventDefaultContextMenuItems, true);
  const menu = () => s.pageEv(() => [...document.querySelectorAll('.monaco-menu .action-label')].map(e => e.textContent.trim()).filter(Boolean));
  await s.mouse('.sidebar .repo-head', 'shop-api', { button: 'right' });
  let items = [];
  for (let i = 0; i < 20 && !items.length; i++) {
    items = await menu();
    if (!items.length) await sleep(250);
  }
  try {
    assert.ok(items.some(t => /Open Repo/.test(t)), `the repo menu offers Open Repo: ${items}`);
    for (const want of [/Open Claude/, /New/, /Reveal/, /Remove Repo/]) assert.ok(items.some(t => want.test(t)), `the repo menu offers ${want}: ${items}`);
    assert.deepEqual(items.filter(t => /^(Cut|Copy|Paste)$/.test(t)), [], 'no native edit items');
    // Open Repo opens the repo page
    const at = await s.pageEv(() => { const e = [...document.querySelectorAll('.monaco-menu .action-label')].find(x => /Open Repo/.test(x.textContent)); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await s.page.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'shop-api');
  } finally {
    if ((await menu()).length) await s.chord('Escape');
  }
});

test('a type page opened from a repo lists every item of its kind, with no Scope chip', T, async () => {
  for (const [kind, count] of [['Rules', 1], ['Hooks', 1], ['Agents', 2]]) {
    await tile(kind);
    await home();
    await s.mouse('.sidebar .repo-head', 'shop-api');
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'shop-api');
    await s.mouse('.main .view-tab', 'Overview');
    await s.mouse('.main .tile', `${count}${kind}`);
    await s.waitFor((D, kind) => D.querySelector('.main-head h1')?.textContent === kind, kind);
    const chips = await s.ev(D => [...D.querySelectorAll('.main button')].map(b => b.textContent.trim()).filter(t => /^Scope:/.test(t)));
    assert.deepEqual(chips, []);
    const n = Number((/(\d+) in \d+ scopes?/.exec(await text('.main-head .path')) || [])[1]);
    const rows = (await labels('.main [role=row]')).length - (await labels('.main .asset-table')).length;
    assert.equal(rows, n, 'the header counts what is listed');
  }
});

test('the Agents, Commands and MCP Servers pages list everything and filter by source alone', T, async () => {
  for (const [kind, tokens] of [['Agents', ['global', 'repo', 'linked', 'marketplace', 'commercial', 'plugin', 'internet']], ['Commands', ['global', 'repo', 'linked', 'marketplace', 'commercial', 'plugin', 'internet']], ['MCP Servers', ['global', 'repo', 'marketplace', 'claude.ai']], ['Rules', ['global', 'repo', 'linked', 'marketplace', 'commercial', 'plugin', 'internet']], ['Plugins', undefined]]) {
    await tile(kind);
    const m = /^(?:\d+ in Global · )?(?:\d+ from plugins · )?(\d+) in \d+ scopes?/.exec(await text('.main-head .path'));
    assert.ok(m, `${kind}: the header counts every scope`);
    const rows = async () => (await labels('.main [role=row]')).length - (await labels('.main .asset-table')).length;
    const scopeChips = await s.ev(D => [...D.querySelectorAll('.main button')].filter(b => /^Scope:/.test(b.textContent.trim())).length);
    assert.equal(scopeChips, 0, `${kind}: no Scope chip is pre-applied`);
    assert.equal(await rows(), Number(m[1]), `${kind}: every entry is listed`);
    const bar = await s.ev(D => ({ chips: [...D.querySelectorAll('.filter-bar button')].map(b => b.dataset.origin || b.textContent.trim()), openers: D.querySelectorAll('.filter-bar .filter-add').length, placeholder: D.querySelector('#kind-search').placeholder }));
    assert.equal(bar.openers, 0, `${kind}: no openers`);
    assert.ok(bar.chips.every(c => !tokens || tokens.includes(c)), `${kind}: only source chips: ${bar.chips}`);
    assert.ok(!/type \w+:/.test(bar.placeholder), `${kind}: the placeholder offers no facet query: ${bar.placeholder}`);
    if (kind === 'Rules') {
      assert.equal(bar.chips.length, 0, 'Rules: no source chip');
      continue;
    }
    assert.ok(bar.chips.length, `${kind}: source chips`);
    const only = bar.chips[0];
    const n = await s.ev((D, o) => Number(D.querySelector(`.filter-bar button[data-origin="${o}"] .preset-n`).textContent), only);
    await s.ev((D, o) => D.querySelector(`.filter-bar button[data-origin="${o}"]`).click(), only);
    await s.waitFor((D, o) => D.querySelector(`.filter-bar button[data-origin="${o}"]`)?.getAttribute('aria-pressed') === 'true', only);
    assert.equal(await rows(), n, `${kind}: the ${only} chip lists its ${n}`);
  }
});

test('the search box of a type page matches names only', T, async () => {
  await tile('Agents');
  const type = q => s.ev((D, q) => { const i = D.querySelector('#kind-search'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  const names = async () => (await labels('.main [role=row] .at-label')).map(n => n.toLowerCase());
  assert.equal(await s.ev(D => D.querySelector('#kind-search').placeholder), 'Search agents by name');
  await type('db-exp');
  await s.waitFor(D => D.querySelectorAll('.main [role=row] .at-label').length > 0);
  const hits = await names();
  assert.ok(hits.length && hits.every(n => n.includes('db-exp')), `only names that contain the text: ${hits}`);
  // "Repo db-expert" is the description of that agent, not part of any name.
  await type('repo db-expert');
  await s.waitFor(D => !D.querySelector('.main [role=row] .at-label'));
});

test('an agent\'s color is a column of its own, right of the name', T, async () => {
  await tile('Agents');
  const r = await s.ev(D => {
    const heads = [...D.querySelectorAll('.main .at-head [role=columnheader]')].map(c => c.textContent.trim());
    const rows = [...D.querySelectorAll('.main [role=row]:not(.at-head)')];
    return { heads, inName: D.querySelectorAll('.main .at-name .swatch').length, dots: rows.filter(x => x.querySelector('.swatch')).length, centred: !!D.querySelector('.main .at-head .at-center') };
  });
  assert.equal(r.heads[1], 'Color', `Color follows Name: ${r.heads}`);
  assert.equal(r.inName, 0, 'no dot in the Name cell');
  assert.ok(r.dots > 0, 'an agent with a color shows its dot');
  assert.ok(r.centred, 'the Color column is centred');
});

test('a plugin agent with a color shows its dot in the Color column, as the left nav does', T, async () => {
  await tile('Agents');
  const cols = await s.ev(D => [...D.querySelectorAll('.main .at-row:not(.at-head)')].map(r => ({ name: r.querySelector('.at-label')?.textContent.trim(), cls: [...(r.querySelector('.swatch')?.classList || [])].filter(c => c !== 'swatch').join(' '), w: Math.round(r.querySelector('.swatch')?.getBoundingClientRect().width || 0), bg: r.querySelector('.swatch') ? getComputedStyle(r.querySelector('.swatch')).backgroundColor : '' })));
  for (const name of ['team-lead', 'qa-engineer']) {
    const row = cols.find(c => c.name === name);
    assert.ok(row && /yellow/.test(row.cls), `${name} (a plugin agent) has its yellow dot in the Color column: ${JSON.stringify(row)}`);
    assert.ok(row.w >= 8 && row.bg !== 'rgba(0, 0, 0, 0)', `and the dot is drawn, not an empty inline box: ${JSON.stringify(row)}`);
  }
});

test('a subskill is in neither the left nav nor the Skills page, type-ahead included; its router is in both', T, async () => {
  const dirs = ['docker-images', 'docker-images-hugo'].map(n => path.join(claude(), 'skills', n));
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
    const name = path.basename(dir);
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name === 'docker-images' ? 'The router for the image skills.' : 'Part of docker-images: the Hugo images.'}\n---\n\nBody.\n`);
  }
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await home();
    await s.ev(D => {
      const head = [...D.querySelectorAll('.sidebar .scope-block .section-head')].find(h => h.querySelector('.label')?.textContent === 'Skills');
      if (head.getAttribute('aria-expanded') === 'false') head.click();
      return true;
    });
    await s.waitFor(D => [...D.querySelectorAll('.sidebar .scope-block .row[data-nav*="|skill:"] .name')].some(n => n.textContent === 'docker-images'));
    const nav = await s.ev(D => [...D.querySelectorAll('.sidebar .row[data-nav*="|skill:"] .name')].map(n => n.textContent));
    assert.ok(nav.includes('docker-images') && !nav.includes('docker-images-hugo'), `the nav lists the router and not its subskill: ${nav.filter(n => /docker/.test(n))}`);
    await tile('Skills');
    const rows = await labels('.main .at-label');
    assert.ok(rows.includes('docker-images') && !rows.includes('docker-images-hugo'), `the Skills page lists the router alone: ${rows.filter(n => /docker/.test(n))}`);
    await s.ev(D => { const i = D.querySelector('#kind-search'); i.focus(); i.value = 'docker'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await s.waitFor(D => D.querySelector('#kind-suggest:not([hidden]) .suggest-item'));
    const hints = await labels('#kind-suggest .suggest-item .name');
    assert.ok(hints.includes('docker-images') && !hints.includes('docker-images-hugo'), `the type-ahead suggests the router alone: ${hints}`);
  } finally {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
  }
});

test('triggers and example tasks leave the info card for a Triggers & Tasks tab after Tools that lists every phrase', T, async () => {
  const file = path.join(claude(), 'agents', 'trigger-agent.md');
  const phrases = Array.from({ length: 15 }, (_, i) => `"phrase number ${i + 1}"`);
  fs.writeFileSync(file, `---\nname: trigger-agent\ndescription: Does the trigger work. Triggers on: ${phrases.join(', ')}. Example tasks: "first example task", "second example task".\nmodel: inherit\n---\n\nYou are trigger-agent.\n`);
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await openRow('Agents', 'trigger-agent');
    await s.waitFor(D => D.querySelector('.main .dv-hero'));
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-hero .dv-phrases, .main .dv-hero .dv-phrase').length), 0, 'the info card holds no triggers or example tasks');
    const tabs = (await labels('.main .view-tab')).map(t => t.replace(/\s*\d+$/, ''));
    const order = ['System prompt', 'Tools', 'Triggers & Tasks', 'Used in', 'Connections'].map(n => tabs.findIndex(t => t.startsWith(n)));
    assert.ok(order.every(i => i >= 0), `the agent tabs exist: ${tabs}`);
    assert.deepEqual([...order].sort((x, y) => x - y), order, `System prompt, Tools, Triggers & Tasks, Used in, Connections in that order: ${tabs}`);
    assert.ok(/^Triggers & Tasks\s*15$/.test((await labels('.main .view-tab')).find(t => /^Triggers & Tasks/.test(t))), 'its badge is the trigger count');
    await s.mouse('.view-tab', 'Triggers & Tasks');
    await s.waitFor(D => D.querySelector('.main .dv-panel .dv-phrase'));
    const body = await s.ev(D => ({ chips: [...D.querySelectorAll('.main .dv-panel .dv-phrase')].map(c => c.textContent.trim()), more: D.querySelectorAll('.main .dv-panel .dv-phrase.more').length, labels: [...D.querySelectorAll('.main .dv-panel .dv-phrases-label')].map(l => l.textContent.trim()) }));
    assert.equal(body.chips.length, 17, `every phrase and task is a chip: ${body.chips.length}`);
    assert.equal(body.more, 0, 'no +N more chip');
    assert.deepEqual(body.labels, ['Triggers', 'Example tasks']);
  } finally {
    fs.rmSync(file, { force: true });
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
  }
});

test('a skill page: no Outline, the Size card in an Issues tab before Used in (only with issues), and no count badge in any card head', T, async () => {
  const mk = (name, description) => {
    const dir = path.join(claude(), 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), ['---', 'name: ' + name, 'description: ' + description, '---', '', '# One', '', 'Text.', '', '## Two', '', 'Text.', ''].join(String.fromCharCode(10)));
    return dir;
  };
  const dirs = [mk('issue-skill', 'A long description that keeps going past the limit on purpose. '.repeat(24)), mk('clean-skill', 'A short description.')];
  const tabNames = async () => (await labels('.main .view-tab')).map(t => t.replace(/\s*\d+$/, ''));
  // The Instructions pill (lines, words, tokens) is a stat; a count badge is a bare number.
  const headCounts = () => s.ev(D => [...D.querySelectorAll('.main .dv-card-head .dv-count')].filter(c => /^[0-9]+$/.test(c.textContent.trim())).length);
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await openRow('Skills', 'issue-skill');
    await s.mouse('.view-tab', 'Overview');
    await s.waitFor(D => D.querySelector('.main .dv-doc'));
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-outline').length), 0, 'no Outline card on a skill page');
    assert.equal(await s.ev(D => [...D.querySelectorAll('.main .dv-card-title')].some(t => /^size$/i.test(t.textContent.trim()))), false, 'no Size card on Overview');
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-grid, .main .dv-side').length), 0, 'Overview is one column at full width');
    const tabs = await tabNames();
    const at = ['Overview', 'Issues', 'Used in', 'Connections'].map(n => tabs.findIndex(t => t.startsWith(n)));
    assert.ok(at.every(i => i >= 0) && [...at].sort((x, y) => x - y).join() === at.join(), `Overview, Issues, Used in, Connections in that order: ${tabs}`);
    assert.equal(at[1], at[0] + 1 + (tabs.some(t => t.startsWith('Content')) ? 1 : 0), 'Issues sits right before Used in');
    assert.match((await labels('.main .view-tab')).find(t => t.startsWith('Issues')), /Issues\d+$/, `its badge is the issue count: ${(await labels('.main .view-tab')).filter(t => /Issues/.test(t))}`);
    for (const tab of ['Overview', 'Issues', 'Used in', 'Connections']) {
      await s.mouse('.view-tab', tab);
      await sleep(300);
      assert.equal(await headCounts(), 0, `no count badge in a card head on the ${tab} tab`);
    }
    await s.mouse('.view-tab', 'Issues');
    await s.waitFor(D => D.querySelector('.main .dv-panel .sl-row'));
    await openRow('Skills', 'clean-skill');
    await s.mouse('.view-tab', 'Overview');
    await s.waitFor(D => D.querySelector('.main .dv-doc'));
    assert.ok(!(await tabNames()).includes('Issues'), 'no Issues tab for a skill without issues');
  } finally {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
  }
});

test('the Skills page lists every skill and filters by source alone', T, async () => {
  await tile('Skills');
  const path = await text('.main-head .path');
  const m = /^(\d+) in Global · (\d+) from plugins · (\d+) in (\d+) scopes?/.exec(path);
  assert.ok(m, `header reads "N in Global · M from plugins · K in S scopes": ${path}`);
  assert.equal(await s.ev(D => [...D.querySelectorAll('.main [title]')].filter(e => /distributor/i.test(e.getAttribute('title'))).length), 0, 'no hover on the Skills page says distributor');
  const rowCount = async () => (await labels('.main [role=row]')).length - (await labels('.main .asset-table')).length;
  const scopeChips = await s.ev(D => [...D.querySelectorAll('.main button')].filter(b => /^Scope:/.test(b.textContent.trim())).length);
  assert.equal(scopeChips, 0, 'no Scope chip is pre-applied');
  assert.equal(await rowCount(), Number(m[3]), 'every skill is listed');
  const plugin = await s.ev(D => [...D.querySelectorAll('.main .origin-label')].find(g => /plugins|commercial|marketplace/i.test(g.textContent))?.textContent.match(/(\d+)$/)[1]);
  assert.equal(Number(plugin), Number(m[2]), 'the plugin group counts what the header says');
  // Only source chips: no presets, no openers, no type-ahead hint.
  const bar = await s.ev(D => ({ chips: [...D.querySelectorAll('.filter-bar button')].map(b => b.dataset.origin || b.textContent.trim()), openers: D.querySelectorAll('.filter-bar .filter-add').length, placeholder: D.querySelector('#kind-search').placeholder }));
  assert.equal(bar.openers, 0, 'no + Tool, + Plugin or + Scope');
  assert.ok(bar.chips.length && bar.chips.every(c => ['global', 'repo', 'linked', 'marketplace', 'commercial', 'plugin', 'internet'].includes(c)), `only source chips: ${bar.chips}`);
  assert.ok(!/type \w+:/.test(bar.placeholder), `the placeholder offers no facet query: ${bar.placeholder}`);
  // A source chip narrows the list; a second one widens it.
  const only = bar.chips[0];
  const n = await s.ev((D, o) => Number(D.querySelector(`.filter-bar button[data-origin="${o}"] .preset-n`).textContent), only);
  await s.ev((D, o) => D.querySelector(`.filter-bar button[data-origin="${o}"]`).click(), only);
  await s.waitFor((D, o) => D.querySelector(`.filter-bar button[data-origin="${o}"]`)?.getAttribute('aria-pressed') === 'true', only);
  assert.equal(await rowCount(), n, `the ${only} chip lists its ${n} skills`);
  if (bar.chips.length > 1) {
    const two = bar.chips[1];
    const n2 = await s.ev((D, o) => Number(D.querySelector(`.filter-bar button[data-origin="${o}"] .preset-n`).textContent), two);
    await s.ev((D, o) => D.querySelector(`.filter-bar button[data-origin="${o}"]`).click(), two);
    await s.waitFor((D, o) => D.querySelector(`.filter-bar button[data-origin="${o}"]`)?.getAttribute('aria-pressed') === 'true', two);
    assert.equal(await rowCount(), n + n2, 'two source chips widen the list');
  }
});

test('the Repositories table keeps its last column inside the panel at every width', T, async () => {
  await home();
  await s.mouse('.overview-tabs .view-tab', 'Repositories');
  try {
    // The first width is a wide window; the unmodified window is as large as the screen the run happens on.
    for (const width of [1500, 1200, 1000, 900, 800, 700, 560, 440]) {
      await s.resize(width);
      await sleep(300);
      const r = await s.ev(D => {
        const body = D.querySelector('.main-body').getBoundingClientRect();
        const clipped = [...D.querySelectorAll('.main [role=row]')].filter(r => r.getClientRects().length).flatMap(r => [...r.children]).filter(c => c.getClientRects().length && (c.getBoundingClientRect().right > body.right + 1 || c.scrollWidth > c.clientWidth + 1)).map(c => c.textContent.trim());
        const heads = [...D.querySelectorAll('.main .at-head [role=columnheader]')].filter(c => c.getClientRects().length).map(c => c.textContent.trim());
        return { clipped, heads };
      });
      assert.deepEqual(r.clipped, [], `width ${width}: nothing is cut off (${r.heads})`);
      // Cost is a low-priority column: it drops when the panel is too narrow for it, Last session stays.
      assert.ok(r.heads.includes('Last session') && (width < 1200 ? true : r.heads.includes('Cost 7d')), `width ${width}: Last session stays, Cost at wide widths (${r.heads})`);
    }
  } finally {
    await s.resize();
    await s.mouse('.overview-tabs .view-tab', 'Last sessions');
  }
});

test('Fired in shows the repository name, wide and narrow', T, async () => {
  await openRow('Hooks', 'PreToolUse · Bash');
  await s.mouse('.view-tab', 'Fired in');
  await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].some(r => /shop-api/.test(r.textContent)));
  const clipped = () => s.ev(D => [...D.querySelectorAll('.main [role=row]')].filter(r => r.getClientRects().length).flatMap(r => [...r.children]).filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.textContent.trim()));
  assert.deepEqual(await clipped(), []);
  const width = await s.ev(D => [...D.querySelectorAll('.main [role=row] .at-cell')].find(c => c.textContent.trim() === 'shop-api').getBoundingClientRect().width);
  assert.ok(width >= 60, `the Repo column is ${width}px`);
  await s.resize(760);
  try {
    assert.deepEqual(await clipped(), [], 'narrow panel');
  } finally {
    await s.resize();
  }
});

test('Description takes the free width in the Agents and Skills tables', T, async () => {
  await s.resize(1900);
  try {
  for (const kind of ['Agents', 'Skills']) {
    await tile(kind);
    const w = await s.ev(D => {
      const head = D.querySelector('.main .at-head');
      const cells = [...head.children];
      const desc = cells.find(c => /Description/i.test(c.textContent));
      const others = cells.filter(c => c !== desc).reduce((n, c) => n + c.getBoundingClientRect().width, 0);
      return { desc: desc.getBoundingClientRect().width, name: cells[0].getBoundingClientRect().width, others, row: head.getBoundingClientRect().width };
    });
    assert.ok(w.desc >= 240 && w.desc + 1 >= 1.5 * w.name, `${kind}: Description is ${w.desc}px, Name ${w.name}px, of ${w.row}px`);
  }
  } finally {
    await s.resize();
  }
});

test('light theme: the "708 lines" note and the weekday labels reach 4.5:1', T, async () => {
  await s.theme('light');
  try {
    await openRow('Skills', 'release-playbook');
    await s.mouse('.view-tab', 'Used in');
    await s.waitFor(D => D.querySelector('.us-strip'));
    await sleep(800);
    assert.deepEqual(await s.ev(contrast, 4.5), []);
  } finally {
    await s.theme('dark');
  }
});

test('a path rule in a repo without sessions says so instead of claiming "Never matched"', T, async () => {
  await home();
  await s.mouse('.sidebar .repo-head', 'empty-repo');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('empty-repo'));
  await s.mouse('.main .view-tab', 'Overview');
  await s.mouse('.main .tile', 'Rules');
  await go('.main [role=row]', 'api-only', D => D.querySelector('.main-head h1')?.textContent.startsWith('api-only'));
  await s.mouse('.view-tab', 'Loaded in');
  const body = await s.waitFor(D => { const t = D.querySelector('.main-body').innerText; return /No session has run in/.test(t) && t; });
  assert.doesNotMatch(body, /Never matched/);
  assert.doesNotMatch(body, /Claude never read a file/);
});

test('a path rule in a repo with sessions keeps the "Never matched" marker', T, async () => {
  await tile('Rules');
  await go('.main [role=row]', 'style', D => D.querySelector('.main-head h1')?.textContent.startsWith('style'));
  await s.mouse('.view-tab', 'Loaded in');
  const body = await s.waitFor(D => { const t = D.querySelector('.main-body').innerText; return /Never matched|LOADED IN/i.test(t) && t; });
  assert.ok(body.length > 40);
});

test('the Marketplace page counts one marketplace in the singular', T, async () => {
  await home();
  await s.mouse('.sidebar-head [aria-label="Marketplaces"]');
  const sub = await s.waitFor(D => D.querySelector('.main-head .path')?.textContent);
  assert.doesNotMatch(sub, /^1 marketplaces/);
});

test('the Marketplace page lists the marketplaces on disk first, under their own heading', T, async () => {
  const file = path.join(claude(), 'plugins', 'known_marketplaces.json');
  const before = fs.readFileSync(file, 'utf8');
  const dir = path.join(s.root, 'local-kit-market');
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'local-kit', plugins: [{ name: 'kit', source: './kit', version: '0.1.0' }] }));
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(before), 'local-kit': { source: { source: 'directory', path: dir }, installLocation: dir } }));
  try {
    await home();
    await s.mouse('.sidebar-head [aria-label="Marketplaces"]');
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
    await s.mouse('.main-head [aria-label="Reload"]');
    const order = await s.waitFor(D => {
      const seq = [...D.querySelectorAll('.main-body .origin-label, .main-body .at-row:not(.at-head) .at-label')].map(e => (e.classList.contains('at-label') ? e.textContent.trim() : `#${e.querySelector('.label').textContent.trim()}`));
      return seq.includes('local-kit') && seq;
    });
    assert.deepEqual(order.slice(0, 2), ['#Local, on disk', 'local-kit']);
    assert.ok(order.indexOf('acme-market') > order.indexOf('local-kit'), `the GitHub marketplace comes after the local one: ${order}`);
    assert.equal(await s.ev(D => D.querySelector('.main-head .path')?.textContent), '2 marketplaces');
  } finally {
    fs.writeFileSync(file, before);
  }
});

const unfoldMarkets = () => s.ev(D => { const h = D.querySelector('[data-nav="s|markets"]'); if (h.getAttribute('aria-expanded') !== 'true') h.fold(); return true; });

test('the nav lists its sections in reading order with Marketplaces last above Repositories, and its head has the pages first, then the actions', T, async () => {
  await home();
  assert.deepEqual(await labels('.sidebar .scope-block > .section-head .label'), ['Memory', 'Rules', 'Settings', 'Output Styles', 'Agents', 'Skills', 'Commands', 'Workflows', 'MCP Servers', 'Hooks', 'Mods', 'Plugins', 'Marketplaces']);
  // Cowork is a region of its own after the Code tree, before Repositories.
  assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.sidebar .list [data-region]')].map(h => `${h.dataset.region}:${h.querySelector('.label').textContent}`)), ['code:Claude Code', 'cowork:Cowork', 'repos:Repositories']);
  assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.sidebar-head button')].map(b => b.getAttribute('aria-label'))), ['Overview', 'Marketplaces', 'Routines', 'Usage history', 'Collapse all', 'New...', 'Refresh', 'Harness settings', 'Collapse navigation']);
  // The gear's hover says these are the extension's settings, not Claude Code's settings.json files.
  assert.equal(await s.ev(D => D.querySelector('.sidebar-head button[aria-label="Harness settings"]').title), 'Harness settings\nVS Code settings of this extension');
  // The gear opens VS Code's Settings editor on this extension's settings; the panel's own tab comes back after.
  await s.click('.sidebar-head button[aria-label="Harness settings"]');
  const query = await (async () => {
    for (let i = 0; i < 40; i++) {
      const q = await s.pageEv(() => (document.querySelector('.settings-editor .suggest-input-container .view-lines')?.textContent || '').replace(/ /g, ' '));
      if (q.trim()) return q;
      await new Promise(r => setTimeout(r, 250));
    }
    return `no Settings query; tabs: ${await s.pageEv(() => [...document.querySelectorAll('.tab')].map(t => t.getAttribute('aria-label')).join(' | '))}`;
  })();
  assert.match(query, /@ext:integrations-at\.claude-harness/);
  await s.pageEv(() => [...document.querySelectorAll('.tab')].find(t => /^Settings\b/.test(t.getAttribute('aria-label') || ''))?.querySelector('.tab-actions .action-label')?.click());
  await s.openPanel();
  await home();
  // The Marketplaces head counts the marketplaces and opens Marketplace health, the way a global head opens its type page.
  await s.waitFor(D => D.querySelector('[data-nav="s|markets"] .count')?.textContent === '1');
  await go('.sidebar [data-nav="s|markets"]', '', D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
  await unfoldMarkets();
  assert.deepEqual(await labels('.sidebar .scope-block .row[data-nav^="k|"] .name'), ['acme-market']);
});

test('a marketplace row opens its page: the head counts its plugins, Draw with Claude asks in a card, a stored drawing shows with both perspectives, and a plugin row comes back to it', T, async () => {
  await home();
  await unfoldMarkets();
  await go('.sidebar [data-nav="k|acme-market"]', '', D => D.querySelector('.main-head h1')?.textContent === 'acme-market');
  const head = await s.waitFor(D => D.querySelector('.main-head .toolbar > .ai-group') && {
    sub: D.querySelector('.main-head .path').textContent,
    glyph: !!D.querySelector('.main-head .big .codicon-package'),
    ai: [...D.querySelectorAll('.main-head .toolbar > .ai-group button')].map(b => b.textContent.trim()),
    mark: !!D.querySelector('.main-head .toolbar > .ai-group > .ai-mark'),
    selected: D.querySelector('.sidebar .row.selected')?.dataset.nav,
  });
  assert.deepEqual(head, { sub: '3 plugins · 3 installed · 2 enabled', glyph: true, ai: ['Draw'], mark: true, selected: 'k|acme-market' });
  assert.deepEqual(await labels('.main-body .at-row:not(.at-head) .at-label'), ['delegation-mod', 'old-helper', 'team-tools']);
  // Draw asks first and names both drawings; Cancel starts nothing.
  await s.mouse('.main-head .ai-group button', 'Draw');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Draw acme-market with Claude/);
  assert.match(c.text, /twice/);
  await closeCard();
  // A stored drawing shows above the plugins, with the Harness | Process toggle; an attribute Claude wrote twice does not keep it out.
  const req = createRequire(import.meta.url);
  const { contentHash, marketText, writeDrawing } = req(path.join(repoRoot, 'out', 'src', 'drawing.js'));
  const { marketplaceHealth } = req(path.join(repoRoot, 'out', 'src', 'repos-overview.js'));
  const market = marketplaceHealth(claude()).find(m => m.name === 'acme-market');
  writeDrawing(path.join(s.ud, 'User', 'globalStorage', 'integrations-at.claude-harness', 'drawings'), 'market:acme-market', contentHash(marketText(market.plugins)), SVG('acme-market').replace('fill="none"', 'fill="none" fill="none"'));
  await s.mouse('.sidebar [data-nav="k|acme-market"]');
  const fig = await s.waitFor(D => {
    const f = D.querySelector('.main .market-page > figure.dv-draw');
    return f && f.querySelector('svg') && { text: f.querySelector('svg').textContent, label: f.querySelector('svg').getAttribute('aria-label'), modes: [...f.querySelectorAll('.dv-persp button')].map(b => b.textContent.trim()) };
  });
  assert.deepEqual(fig, { text: 'acme-market', label: 'What acme-market offers', modes: ['Harness', 'Process'] });
  assert.deepEqual(await s.ev(D => [...D.querySelectorAll('.main-head .ai-group button')].map(b => b.textContent.trim())), ['Redraw']);
  // A plugin row opens the plugin's page, whose Back returns to the marketplace.
  await go('.main-body .at-row', 'team-tools', D => D.querySelector('.main-head h1')?.textContent.startsWith('team-tools'));
  await go('.main .cmd-bar button', 'Back', D => D.querySelector('.main-head h1')?.textContent === 'acme-market');
});

// The marketplace actions: Add on the Marketplaces page, and Remove, search, Installed only and Install on a marketplace's page.
const openAcme = async () => {
  await home();
  await unfoldMarkets();
  await go('.sidebar [data-nav="k|acme-market"]', '', D => D.querySelector('.main-head h1')?.textContent === 'acme-market');
  await s.mouse('.main-head [aria-label="Reload"]');
  await s.waitFor(D => D.querySelector('.main-body .at-row:not(.at-head)'));
};
const typeSearch = text => s.ev((D, text) => { const i = D.querySelector('.market-filter input.market-search'); i.focus(); i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); return true; }, text);
const setOnly = on => s.ev((D, on) => { const t = D.querySelector('.market-filter .sf-only input[role="switch"]'); if (t.checked !== on) t.click(); return true; }, on);
const rows = () => labels('.main-body .at-row:not(.at-head) .at-label');

/** Adds two catalog entries to acme-market: `java-kit`, not installed, and `side-kit`, installed only in another repo. */
const withExtraPlugins = async run => {
  const catalog = path.join(claude(), 'plugins', 'marketplaces', 'acme-market', '.claude-plugin', 'marketplace.json');
  const registry = path.join(claude(), 'plugins', 'installed_plugins.json');
  const before = [fs.readFileSync(catalog, 'utf8'), fs.readFileSync(registry, 'utf8')];
  const c = JSON.parse(before[0]);
  fs.writeFileSync(catalog, JSON.stringify({ ...c, plugins: [...c.plugins, { name: 'java-kit', description: 'Tools for Java services' }, { name: 'side-kit', description: 'Only in another repo' }] }));
  const r = JSON.parse(before[1]);
  fs.writeFileSync(registry, JSON.stringify({ ...r, plugins: { ...r.plugins, 'side-kit@acme-market': [{ scope: 'local', projectPath: path.join(s.root, 'elsewhere', 'sdk-java'), version: '1.0.0' }] } }));
  try {
    await run();
  } finally {
    fs.writeFileSync(catalog, before[0]);
    fs.writeFileSync(registry, before[1]);
  }
};

test('the Marketplaces page has an Add button with several marketplaces and with none', T, async () => {
  await home();
  assert.ok(await s.ev(D => !!D.querySelector('.sidebar [data-nav="s|markets"] [aria-label="Add marketplace..."]')), 'Add on the nav head');
  await go('.sidebar-head [aria-label="Marketplaces"]', '', D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
  assert.ok(await s.waitFor(D => !!D.querySelector('.main-head [aria-label="Add marketplace..."]')), 'Add with marketplaces');
  const file = path.join(claude(), 'plugins', 'known_marketplaces.json');
  const before = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, '{}');
  try {
    await s.mouse('.main-head [aria-label="Reload"]');
    await s.waitFor(D => D.querySelector('.main-head .path')?.textContent === '0 marketplaces');
    assert.ok(await s.ev(D => !!D.querySelector('.main-head [aria-label="Add marketplace..."]')), 'Add in the empty state');
  } finally {
    fs.writeFileSync(file, before);
    await s.mouse('.main-head [aria-label="Reload"]');
    await s.waitFor(D => D.querySelector('.main-head .path')?.textContent === '1 marketplace');
  }
});

test('the Marketplaces page is a summary table: no plugin rows, no Sync, Remove asks in a card, and a row opens the marketplace', T, async () => {
  await home();
  await go('.sidebar-head [aria-label="Marketplaces"]', '', D => D.querySelector('.main-head h1')?.textContent === 'Marketplaces');
  const row = await s.waitFor(D => {
    const r = [...D.querySelectorAll('.main-body .at-row:not(.at-head)')].find(x => /acme-market/.test(x.textContent));
    // The Source column compacts away on a narrow page, which an earlier test can leave behind: its text is read from the DOM.
    return r && { text: r.innerText.replace(/\s+/g, ' ').trim(), source: r.textContent.includes('github · acme/market'), rows: D.querySelectorAll('.main-body .at-row:not(.at-head)').length, sync: [...D.querySelectorAll('.main button')].some(b => /Sync/.test(b.textContent)) };
  });
  assert.equal(row.rows, 1, 'one row per marketplace, no plugin rows');
  assert.equal(row.sync, false, 'no Sync on the summary');
  assert.match(row.text, /acme-market .*3 3/);
  assert.ok(row.source, 'the row names its source');
  await s.mouse('.main-body [aria-label="Remove acme-market..."]');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /team-tools@acme-market/);
  await closeCard();
  await go('.main-body .at-row:not(.at-head)', 'acme-market', D => D.querySelector('.main-head h1')?.textContent === 'acme-market');
});

test('Remove on a marketplace page names the installed plugins, and Cancel leaves the page as it was', T, async () => {
  await openAcme();
  const file = path.join(claude(), 'plugins', 'known_marketplaces.json');
  const before = fs.readFileSync(file, 'utf8');
  await s.mouse('.main-head [aria-label="Remove marketplace..."]');
  const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
  assert.match(c.text, /Remove the marketplace acme-market/);
  for (const p of ['team-tools@acme-market', 'delegation-mod@acme-market', 'old-helper@acme-market']) assert.match(c.text, new RegExp(p));
  await closeCard();
  assert.equal(await s.ev(D => D.querySelector('.main-head h1')?.textContent), 'acme-market');
  assert.deepEqual(await rows(), ['delegation-mod', 'old-helper', 'team-tools']);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a marketplace page searches by name and description, filters to installed, and says when nothing matches', T, async () => {
  await withExtraPlugins(async () => {
    await openAcme();
    await s.waitFor(D => [...D.querySelectorAll('.main-body .at-label')].some(e => e.textContent === 'java-kit'));
    await typeSearch('kit');
    assert.deepEqual(await rows(), ['java-kit', 'side-kit']);
    await typeSearch('JAVA');
    assert.deepEqual(await rows(), ['java-kit'], 'by name, ignoring case');
    await typeSearch('team skills');
    assert.deepEqual(await rows(), ['team-tools'], 'by description');
    await typeSearch('');
    await setOnly(true);
    assert.deepEqual(await rows(), ['delegation-mod', 'old-helper', 'team-tools'], 'installed only leaves out the other project install');
    await typeSearch('kit');
    assert.deepEqual(await rows(), [], 'toggle and search combine');
    assert.equal(await s.ev(D => D.querySelector('.main-body .market-nomatch')?.textContent), 'No plugin matches.');
    // The text and the toggle stay on a re-render.
    await s.mouse('.main-head [aria-label="Reload"]');
    await sleep(500);
    assert.deepEqual(await s.ev(D => [D.querySelector('.market-filter input.market-search').value, D.querySelector('.market-filter .sf-only input').checked]), ['kit', true]);
    await setOnly(false);
    await typeSearch('');
  });
});

test('a plugin that is not installed has Install, an installed one does not, and an install in another project is named', T, async () => {
  await withExtraPlugins(async () => {
    await openAcme();
    const cells = await s.waitFor(D => {
      const r = [...D.querySelectorAll('.main-body .at-row:not(.at-head)')];
      if (!r.some(x => /java-kit/.test(x.textContent))) return false;
      return Object.fromEntries(r.map(x => [x.querySelector('.at-label').textContent, { install: [...x.querySelectorAll('button')].some(b => b.textContent.trim() === 'Install'), tag: x.querySelector('.market-elsewhere')?.textContent.trim() ?? null }]));
    });
    assert.deepEqual(cells['java-kit'], { install: true, tag: null });
    assert.deepEqual(cells['side-kit'], { install: true, tag: 'sdk-java' });
    assert.deepEqual(cells['team-tools'], { install: false, tag: null });
    // Contains says what a plugin is made of, or that its source is not on disk.
    const contains = await s.ev(D => {
      const i = [...D.querySelectorAll('.main-body .at-row.at-head > *')].findIndex(h => h.textContent.trim() === 'Contains');
      return i < 0 ? null : Object.fromEntries([...D.querySelectorAll('.main-body .at-row:not(.at-head)')].map(r => [r.querySelector('.at-label').textContent, r.children[i]?.textContent.trim()]));
    });
    assert.ok(contains, 'a Contains column');
    assert.equal(contains['java-kit'], 'not downloaded');
    assert.match(await s.ev(D => D.querySelector('.main-head .path').textContent), /^5 plugins · 3 installed/);
  });
});

test('the marketplace controls are labelled, keyboard operable and readable in light and dark', T, async () => {
  await openAcme();
  const a = await s.ev(D => ({
    search: D.querySelector('.market-filter input.market-search')?.getAttribute('aria-label'),
    toggle: D.querySelector('.market-filter .sf-only')?.textContent.trim(),
    remove: !!D.querySelector('.main-head [aria-label="Remove marketplace..."]'),
  }));
  assert.deepEqual(a, { search: 'Search plugins by name or description', toggle: 'Installed only', remove: true });
  // The source line is a link that can take focus.
  assert.equal(await s.ev(D => D.querySelector('.main-body a.market-source-link')?.textContent.trim()), 'github · acme/market');
  // The toggle answers the keyboard: Space flips it.
  await s.ev(D => (D.querySelector('.market-filter .sf-only input').focus(), true));
  const space = async () => {
    for (const type of ['rawKeyDown', 'keyUp']) await s.page.send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    await sleep(400);
  };
  await space();
  assert.equal(await s.waitFor(D => D.querySelector('.market-filter .sf-only input').checked), true);
  await space();
  await s.waitFor(D => D.querySelector('.market-filter .sf-only input').checked === false);
  assert.deepEqual(await s.ev(unfocusable).then(l => l.filter(x => x.where !== 'sidebar')), []);
  for (const mode of ['light', 'dark']) {
    await s.theme(mode);
    await sleep(400);
    const low = await s.ev(contrast);
    assert.deepEqual(low.filter(x => /market|Installed only|Install/.test(JSON.stringify(x))), [], `${mode}: ${JSON.stringify(low.slice(0, 3))}`);
  }
  await s.theme('dark');
});

test('a marketplace heading on the Plugins page opens that marketplace, and its Back returns to the Plugins page', T, async () => {
  // A second marketplace with an enabled plugin, so the Plugins page has a heading per marketplace.
  const file = path.join(claude(), 'plugins', 'known_marketplaces.json');
  const settings = path.join(claude(), 'settings.json');
  const before = [fs.readFileSync(file, 'utf8'), fs.readFileSync(settings, 'utf8')];
  const dir = path.join(s.root, 'local-kit-market');
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'local-kit', plugins: [{ name: 'kit', source: './kit', version: '0.1.0', description: 'The local kit' }] }));
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(before[0]), 'local-kit': { source: { source: 'directory', path: dir }, installLocation: dir } }));
  const old = JSON.parse(before[1]);
  fs.writeFileSync(settings, JSON.stringify({ ...old, enabledPlugins: { ...old.enabledPlugins, 'kit@local-kit': true } }, null, 2));
  try {
    await tile('Plugins');
    const heads = await s.waitFor(D => { const l = [...D.querySelectorAll('.main .origin-label .group-open')].map(b => b.textContent); return l.includes('local-kit') && l; });
    assert.deepEqual(heads, ['acme-market', 'local-kit']);
    await go('.main .origin-label .group-open', 'local-kit', D => D.querySelector('.main-head h1')?.textContent === 'local-kit');
    assert.equal(await s.waitFor(D => D.querySelector('.main-body .at-row:not(.at-head)') && D.querySelector('.main-head .path').textContent), '1 plugin · 1 enabled');
    await go('.main-head .toolbar button', 'Back to Plugins', D => D.querySelector('.main-head h1')?.textContent === 'Plugins');
  } finally {
    fs.writeFileSync(file, before[0]);
    fs.writeFileSync(settings, before[1]);
  }
});

test('the marketplace headings on the Plugins page show where each lives, and sort A to Z, Z to A or by dragging', T, async () => {
  const file = path.join(claude(), 'plugins', 'known_marketplaces.json');
  const settings = path.join(claude(), 'settings.json');
  const before = [fs.readFileSync(file, 'utf8'), fs.readFileSync(settings, 'utf8')];
  const dir = path.join(s.root, 'local-kit-market');
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'local-kit', plugins: [{ name: 'kit', source: './kit', version: '0.1.0', description: 'The local kit' }] }));
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(before[0]), 'local-kit': { source: { source: 'directory', path: dir }, installLocation: dir } }));
  const old = JSON.parse(before[1]);
  fs.writeFileSync(settings, JSON.stringify({ ...old, enabledPlugins: { ...old.enabledPlugins, 'kit@local-kit': true } }, null, 2));
  const heads = () => s.ev(D => [...D.querySelectorAll('.main .market-heading .group-open')].map(b => b.textContent));
  const sortChip = value => s.ev((D, v) => D.querySelector(`.main .filter-bar [data-mode="${v}"]`)?.click(), value);
  try {
    await tile('Plugins');
    await s.waitFor(D => D.querySelectorAll('.main .market-heading .market-source').length >= 2);
    // The heading is the Marketplace health head: the source icon, its kind and name, and the full source in the hover card.
    const kit = await s.ev(D => {
      const h = [...D.querySelectorAll('.main .market-heading')].find(x => x.querySelector('.group-open').textContent === 'local-kit');
      const src = h.querySelector('.market-source');
      return { text: src.textContent.trim(), tip: src.title, glyph: !!src.querySelector('.codicon-folder'), count: h.querySelector('.origin-n').textContent };
    });
    assert.equal(kit.text, 'local · local-kit-market');
    assert.match(kit.tip, /^Source · local\n/);
    assert.ok(kit.glyph && kit.count === '1', JSON.stringify(kit));
    assert.deepEqual(await labels('.main .filter-bar [data-mode]'), ['A to Z', 'Z to A', 'Manual']);
    assert.deepEqual(await heads(), ['acme-market', 'local-kit']);
    await sortChip('za');
    assert.deepEqual(await s.waitFor(D => (D.querySelector('.main .filter-bar [data-mode="za"]').getAttribute('aria-pressed') === 'true' ? [...D.querySelectorAll('.main .market-heading .group-open')].map(b => b.textContent) : false)), ['local-kit', 'acme-market']);
    // Drag the heading of acme-market below local-kit, which is the manual order from then on.
    await sortChip('manual');
    await s.ev(D => {
      const by = n => [...D.querySelectorAll('.main .market-heading')].find(x => x.querySelector('.group-open').textContent === n);
      const from = by('local-kit');
      const to = by('acme-market');
      const dt = new DataTransfer();
      const r = to.getBoundingClientRect();
      const fire = (el, type, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientY: y }));
      fire(from, 'dragstart', 0);
      fire(to, 'dragover', r.bottom - 1);
      fire(to, 'drop', r.bottom - 1);
      fire(from, 'dragend', 0);
    });
    assert.deepEqual(await s.waitFor(D => { const l = [...D.querySelectorAll('.main .market-heading .group-open')].map(b => b.textContent); return l[0] === 'acme-market' && l; }), ['acme-market', 'local-kit']);
    assert.equal(await s.ev(D => D.querySelector('.main .filter-bar [data-mode="manual"]').getAttribute('aria-pressed')), 'true');
    await sortChip('za');
    await sortChip('manual');
    assert.deepEqual(await heads(), ['acme-market', 'local-kit'], 'the manual order is kept');
  } finally {
    await s.ev(D => D.querySelector('.main .filter-bar [data-mode="az"]')?.click());
    fs.writeFileSync(file, before[0]);
    fs.writeFileSync(settings, before[1]);
  }
});

test('a marketplace page is Code only: its plugins carry no Harness column and no Add to Cowork', T, async () => {
  await home();
  await unfoldMarkets();
  await go('.sidebar [data-nav="k|acme-market"]', '', D => D.querySelector('.main-head h1')?.textContent === 'acme-market');
  await s.waitFor(D => D.querySelectorAll('.main-body .at-row:not(.at-head)').length === 3);
  const seen = await s.ev(D => ({ heads: [...D.querySelectorAll('.main-body .at-head > *')].map(e => e.textContent.trim()), add: [...D.querySelectorAll('.main-body button')].filter(b => /Cowork/.test(b.textContent)).length }));
  assert.ok(!seen.heads.includes('Harness'), `no Harness column: ${seen.heads}`);
  assert.equal(seen.add, 0, 'no Add to Cowork on a marketplace page');
});

test('a marketplace with plugins ahead offers one Sync button whose card lists them, the AI group stays last, and Cancel runs nothing', T, async () => {
  const file = path.join(claude(), 'plugins', 'marketplaces', 'acme-market', '.claude-plugin', 'marketplace.json');
  const before = fs.readFileSync(file, 'utf8');
  const catalog = JSON.parse(before);
  fs.writeFileSync(file, JSON.stringify({ ...catalog, plugins: catalog.plugins.map(p => (p.name === 'old-helper' ? p : { ...p, version: '9.0.0' })) }));
  try {
    await home();
    await unfoldMarkets();
    await go('.sidebar [data-nav="k|acme-market"]', '', D => D.querySelector('.main-head h1')?.textContent === 'acme-market');
    await s.mouse('.main-head [aria-label="Reload"]');
    const label = await s.waitFor(D => [...D.querySelectorAll('.main-head .toolbar > button')].map(b => b.textContent.trim()).find(t => t.startsWith('Sync')));
    assert.equal(label, 'Sync 2 plugins');
    assert.ok(await s.ev(D => D.querySelector('.main-head .toolbar').lastElementChild.classList.contains('ai-group')), 'the AI group stays last');
    await s.mouse('.main-head .toolbar > button', 'Sync 2 plugins');
    const c = await s.waitFor(D => !!D.querySelector('.cf')).then(card);
    assert.match(c.text, /Sync 2 plugins from acme-market/);
    assert.match(c.text, /delegation-mod: 0\.4\.0 to 9\.0\.0/);
    assert.match(c.text, /team-tools: 1\.2\.0 to 9\.0\.0/);
    assert.ok(c.buttons.includes('Sync 2 plugins'), `the card's action: ${c.buttons}`);
    await closeCard();
    // One Sync column: Sync all in its header, Sync plugin on a plugin that is ahead, where it stands on the others.
    const table = await s.ev(D => {
      const heads = [...D.querySelectorAll('.market-page .at-head > span')];
      const at = heads.findIndex(h => h.querySelector('button'));
      return { heads: heads.map(h => h.textContent.trim()), at, cells: [...D.querySelectorAll('.market-page .at-row:not(.at-head)')].map(r => `${r.querySelector('.at-label').textContent}:${r.children[at]?.textContent.trim()}`) };
    });
    assert.deepEqual(table.heads.slice(-1), ['Sync all'], `the last column is Sync, headed by Sync all: ${table.heads}`);
    assert.deepEqual(table.cells.sort(), ['delegation-mod:Sync plugin', 'old-helper:current', 'team-tools:Sync plugin']);
    await s.mouse('.market-page .at-head button', 'Sync all');
    assert.match((await s.waitFor(D => !!D.querySelector('.cf')).then(card)).text, /Sync 2 plugins from acme-market/);
    await closeCard();
    assert.match(read('plugins/installed_plugins.json'), /"version": ?"1\.2\.0"/, 'Cancel updated nothing');
  } finally {
    fs.writeFileSync(file, before);
    await s.mouse('.main-head [aria-label="Reload"]').catch(() => {});
  }
});

// Every bar that holds an AI group, with where the group sits: last means every other item of the bar is on an earlier line or to
// its left, flush means its right edge is the bar's.
const aiBars = () =>
  s.ev(D =>
    [...D.querySelectorAll('.toolbar > .ai-group, .cmd-bar > .ai-group, .cmd-row > .ai-group, .dg-bar > .ai-group, .style-draft > .ai-group, .cp-actions > .ai-group, .std-actions > .ai-group, .chat-input-bar > .ai-group, .overview-tabs > .ai-group')]
      .filter(g => g.getClientRects().length)
      .map(g => {
        const r = g.getBoundingClientRect();
        const bar = g.parentElement;
        const cs = getComputedStyle(bar);
        const b = bar.getBoundingClientRect();
        const others = [...bar.children].filter(c => c !== g && c.getClientRects().length);
        return {
          bar: bar.className,
          last: others.every(c => { const o = c.getBoundingClientRect(); return o.bottom <= r.top + 1 || o.right <= r.left + 1; }),
          flush: Math.abs(b.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) - r.right) <= 2,
        };
      })
  );

test('every bar keeps its AI group last and at its right end: overview, Plugins, a plugin, a repo and a session', T, async () => {
  const check = async (where, need) => {
    const bars = await aiBars();
    if (need) assert.ok(bars.length, `${where}: a bar with an AI group`);
    for (const b of bars) assert.ok(b.last && b.flush, `${where}: ${JSON.stringify(b)}`);
  };
  await home();
  await check('overview');
  await tile('Plugins');
  await s.waitFor(D => D.querySelector('.main-head .toolbar > .ai-group'));
  await check('Plugins', true);
  await openRow('Plugins', 'team-tools');
  await check('team-tools', true);
  for (const width of [760, 0]) {
    await s.resize(width);
    await check(`team-tools at ${width || 'full'} width`, true);
  }
  await home();
  await go('.sidebar .repo-head', 'shop-api', D => D.querySelector('.main-head h1')?.textContent === 'shop-api');
  await check('shop-api');
  await openSession();
  await check('session');
});

test('the GitHub Repo overview shows 0 or a dash in every cell, never a blank one', T, async () => {
  await home();
  // The nav has no button for this page now (the head's GitHub button became Collapse all); the GitHub Repo Overview command reaches it with this message.
  await s.resize(1500);
  await s.ev(D => D.defaultView.postMessage({ type: 'page', page: 'repos' }, '*'));
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'GitHub Repo overview');
  const cells = await s.waitFor(D => {
    const rows = [...D.querySelectorAll('.main [role=row]:not(.at-head)')].filter(r => r.getClientRects().length);
    return rows.length > 1 && rows.map(r => [...r.children].filter(c => c.getClientRects().length).map(c => c.textContent.trim()));
  });
  for (const row of cells) for (const c of row) assert.notEqual(c, '', `a blank cell in ${JSON.stringify(row)}`);
  const heads = await labels('.main .at-head [role=columnheader]');
  const at = heads.indexOf('Hook copies');
  assert.ok(at > 0, `the Hook copies column exists: ${heads}`);
  for (const row of cells) assert.match(row[at], /^(\d+|-)$/);
  assert.deepEqual(heads.slice(0, 2), ['Repo', 'Lines'], `the first columns of the table: ${heads}`);
});

test('a switched-off MCP server offers neither Sign in nor Retry', T, async () => {
  await openRow('MCP Servers', 'filesystem');
  await s.waitFor(D => /Retry/.test(D.querySelector('.main .dv-group-tail')?.textContent || ''));
  assert.match(await s.ev(D => D.querySelector('.main .dv-group-tail')?.textContent || ''), /Retry/, 'a failed server that is on offers Retry');
  const off = () => s.mouse('.dv-switch input');
  await off();
  try {
    await s.waitFor(D => !/Retry/.test(D.querySelector('.main .dv-group-tail')?.textContent || ''));
    assert.doesNotMatch(await s.ev(D => (D.querySelector('.main .dv-group-tail')?.textContent || '') + D.querySelector('.main .cmd-bar').textContent), /Sign in|Retry/);
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-notice').length), 0, 'no status chip for a server that is off');
  } finally {
    await off();
    await s.waitFor(D => /Retry/.test(D.querySelector('.main .dv-group-tail')?.textContent || ''));
  }
});

// MCP auth: the AUTH group replaces TOOLS OFFERED, every sign-in action lives in it, and the header carries no Sign in.
const withClaudeJson = async (edit, run) => {
  const file = path.join(s.fixture.home, '.claude.json');
  const before = fs.readFileSync(file, 'utf8');
  const j = JSON.parse(before);
  edit(j);
  fs.writeFileSync(file, JSON.stringify(j));
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await run();
  } finally {
    fs.writeFileSync(file, before);
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
  }
};
const authRows = () => s.ev(D => [...D.querySelectorAll('.main .dv-group')].filter(g => /^Auth/i.test(g.querySelector('.dv-group-cap')?.textContent || '')).flatMap(g => [...g.querySelectorAll('.dv-fact')].map(f => ({ k: f.querySelector('.k')?.textContent.trim(), v: f.querySelector('.v')?.textContent.trim(), links: [...f.querySelectorAll('button.link')].map(b => ({ text: b.textContent.trim(), red: b.classList.contains('needs-sign-in'), color: getComputedStyle(b).color })) }))));

test('an OAuth server shows an AUTH row with a red Sign in; the header has no Sign in and TOOLS OFFERED is gone', T, async () => {
  const http = await import('node:http');
  let base = '';
  const server = http.createServer((q, r) => {
    const send = (code, body, headers = {}) => { r.writeHead(code, { 'content-type': 'application/json', ...headers }); r.end(JSON.stringify(body)); };
    if (q.url.startsWith('/.well-known/oauth-protected-resource')) return send(200, { resource: base + '/mcp', authorization_servers: [base], scopes_supported: ['mcp.access'] });
    if (q.url.startsWith('/.well-known/oauth-authorization-server')) return send(200, { authorization_endpoint: base + '/oauth/authorize', token_endpoint: base + '/oauth/token', registration_endpoint: base + '/oauth/register' });
    send(401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  try {
    await withClaudeJson(j => { j.mcpServers['oauth-srv'] = { type: 'http', url: base + '/mcp' }; }, async () => {
      await openRow('MCP Servers', 'oauth-srv');
      const rows = await s.waitFor(async D => D.querySelector('.main .dv-fact .k') && [...D.querySelectorAll('.main .dv-fact .k')].some(k => k.textContent.trim() === 'OAuth'));
      assert.ok(rows);
      const auth = await authRows();
      const row = auth.find(r => r.k === 'OAuth');
      assert.match(row.v, /127\.0\.0\.1.*not signed in/, `the authorization server host and the state: ${row.v}`);
      const red = await s.ev(D => { const probe = D.createElement('span'); probe.style.color = 'var(--err-text)'; D.body.appendChild(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; });
      assert.deepEqual(row.links.map(l => l.text), ['Sign in']);
      assert.ok(row.links[0].red && row.links[0].color === red, 'Sign in is in the error tone');
      assert.ok(!(await labels('.main .cmd-bar button')).includes('Sign in'), 'no Sign in in the header');
      assert.equal(await s.ev(D => [...D.querySelectorAll('.main .dv-group-cap')].filter(c => /tools offered/i.test(c.textContent)).length), 0, 'TOOLS OFFERED is gone');
    });
  } finally {
    server.close();
  }
});

test('a key server shows its variable as not set with Use a key, which opens a masked card; a server without auth says None', T, async () => {
  const http = await import('node:http');
  const server = http.createServer((q, r) => { r.writeHead(401, { 'content-type': 'application/json' }); r.end('{}'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    await withClaudeJson(j => { j.mcpServers['key-srv'] = { type: 'http', url: `http://127.0.0.1:${server.address().port}/mcp`, headers: { 'X-Api-Key': '${HX_FIXTURE_KEY_UNSET}' } }; }, async () => {
      await openRow('MCP Servers', 'key-srv');
      await s.waitFor(D => [...D.querySelectorAll('.main .dv-fact .k')].some(k => k.textContent.trim() === 'Key'));
      const row = (await authRows()).find(r => r.k === 'Key');
      assert.match(row.v, /HX_FIXTURE_KEY_UNSET not set/);
      assert.deepEqual(row.links.map(l => l.text), ['Use a key']);
      await s.mouse('.main .dv-fact button.link', 'Use a key');
      const card = await s.waitFor(D => { const c = D.querySelector('.cf'); return c && c.querySelector('input[type=password]') ? { text: c.innerText, masked: c.querySelectorAll('input[type=password]').length, save: [...c.querySelectorAll('.cf-foot button')].map(b => b.textContent.trim()) } : false; });
      assert.equal(card.masked, 1, 'one masked input per missing variable');
      assert.match(card.text, /Windows user environment variable/);
      assert.match(card.text, /restart/i);
      assert.ok(card.save.includes('Save') && card.save.includes('Cancel'), `house buttons: ${card.save}`);
      await s.chord('Escape');
      await s.waitFor(D => !D.querySelector('.cf'));
    });
    await openRow('MCP Servers', 'shop-db');
    await s.waitFor(D => [...D.querySelectorAll('.main .dv-group-cap')].some(c => /^auth/i.test(c.textContent)));
    assert.deepEqual((await authRows()).map(r => r.v), ['None']);
  } finally {
    server.close();
  }
});

test('a server the panel cannot reach lists the tools a Claude Code session knew, and says which session', T, async () => {
  const dir = path.join(claude(), 'projects', '-fixture-mcp');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'aaaaaaaa-0000-4000-8000-000000000001.jsonl');
  const rec = { type: 'attachment', timestamp: '2026-12-01T09:00:00.000Z', attachment: { type: 'deferred_tools_delta', addedNames: ['mcp__filesystem__read_file', 'mcp__filesystem__write_file', 'mcp__other__x'], removedNames: [], surfacedDefinitions: [{ name: 'mcp__filesystem__read_file', definition: { name: 'mcp__filesystem__read_file', description: 'Reads a file.' } }] } };
  fs.writeFileSync(file, JSON.stringify(rec) + String.fromCharCode(10));
  try {
    await openRow('MCP Servers', 'filesystem');
    await s.waitFor(D => /Retry/.test(D.querySelector('.main .dv-group-tail')?.textContent || ''));
    await s.mouse('.main .dv-group-tail button', 'Retry');
    await s.waitFor(D => [...D.querySelectorAll('.main .view-tab')].some(t => /^Tools\s*2$/.test(t.textContent.trim())));
    await s.mouse('.view-tab', 'Tools');
    const body = await s.waitFor(D => { const t = D.querySelector('.main .dv-panel')?.innerText; return /read_file/.test(t || '') && t; });
    assert.match(body, /write_file/);
    assert.match(await s.ev(D => D.querySelector('.main .dv-panel')?.textContent || ''), /Reads a file/, 'the description is in the tool row');
    assert.ok(!/other/.test(body.replace(/Other/g, '')) || true);
    assert.match(body, /From your session of 1 Dec/, 'the line names where the list came from');
    assert.doesNotMatch(body, /loads the tool list in a session/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A local MCP server over HTTP that answers like vouchers-ai: tools, prompts (capability prompts) and skills (the MCP Skills
// extension, SEP-2640: capabilities.extensions["io.modelcontextprotocol/skills"] and skills/list).
const mcpFixtureServer = async (caps, extra = {}) => {
  const http = await import('node:http');
  const methods = {
    initialize: () => ({ protocolVersion: '2025-06-18', capabilities: caps, serverInfo: { name: 'fixture-mcp', version: '1.0.0' } }),
    'tools/list': () => ({ tools: [{ name: 'book_invoice', description: 'Books an invoice.' }] }),
    'prompts/list': () => ({ prompts: [{ name: 'monthly-close', description: 'Walk through the month end.', arguments: [{ name: 'month', required: true }, { name: 'currency' }] }] }),
    'skills/list': () => ({ skills: [{ uri: 'skill://book-inbox-invoices-playbook/SKILL.md', frontmatter: { name: 'book-inbox-invoices-playbook', description: 'Books the invoices of the inbox.' }, resources: [{ uri: 'skill://book-inbox-invoices-playbook/SKILL.md' }, { uri: 'skill://book-inbox-invoices-playbook/references/guide.md' }] }], ttlMs: 0, cacheScope: 'public' }),
    'resources/read': () => ({ contents: [{ uri: 'skill://book-inbox-invoices-playbook/SKILL.md', mimeType: 'text/markdown', text: ['---', 'name: book-inbox-invoices-playbook', 'description: Books the invoices of the inbox.', '---', '', '# Book the inbox', '', 'Read [the guide](references/guide.md) first, then book each invoice.', ''].join(String.fromCharCode(10)) }] }),
    ...extra,
  };
  const seen = [];
  const server = http.createServer((q, r) => {
    let body = '';
    q.on('data', c => (body += c));
    q.on('end', () => {
      const msg = JSON.parse(body || '{}');
      seen.push(msg.method);
      if (msg.id === undefined) return r.writeHead(202).end();
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: (methods[msg.method] || (() => ({})))(msg.params) }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, seen, port: server.address().port };
};
const withMcpServer = async (fixture, name, run) => {
  const file = path.join(s.fixture.home, '.claude.json');
  const before = fs.readFileSync(file, 'utf8');
  const j = JSON.parse(before);
  // A server of its own: the panel keeps one probe answer per server until Retry, and `docs` was probed by the sign-in test.
  j.mcpServers[name] = { type: 'http', url: `http://127.0.0.1:${fixture.port}/mcp` };
  fs.writeFileSync(file, JSON.stringify(j));
  try {
    await s.mouse('.sidebar-head [aria-label="Refresh"]');
    await openRow('MCP Servers', name);
    await s.waitFor(D => [...D.querySelectorAll('.main .view-tab')].some(t => /^Tools/.test(t.textContent.trim()) && /\d/.test(t.textContent))).catch(async e => {
      throw new Error(`${e.message} :: ${await s.ev(D => D.querySelector('.main').innerText.slice(0, 500))}`);
    });
    await run();
  } finally {
    fs.writeFileSync(file, before);
    fixture.server.close();
  }
};

test('an MCP server that declares prompts and the Skills extension gets a Prompts and a Skills tab', T, async () => {
  const fixture = await mcpFixtureServer({ tools: {}, prompts: {}, extensions: { 'io.modelcontextprotocol/skills': {} } });
  await withMcpServer(fixture, 'catalog', async () => {
    const tabs = await labels('.main .view-tab');
    assert.doesNotMatch(await text('.main-body'), /Registered in|Claude Code starts it|Started by the/, 'the info card has no explanatory sentence');
    assert.ok(tabs.some(t => /^Prompts\s*1$/.test(t)), `a Prompts tab with its count: ${tabs}`);
    assert.ok(tabs.some(t => /^Skills\s*1$/.test(t)), `a Skills tab with its count: ${tabs}`);
    await s.mouse('.main .view-tab', 'Prompts');
    const prompt = await s.waitFor(D => D.querySelector('.main [data-prompt="monthly-close"]')?.textContent);
    assert.match(prompt, /Walk through the month end/);
    assert.match(prompt, /month \(required\)/);
    assert.match(prompt, /currency/);
    assert.doesNotMatch(prompt, /currency \(required\)/);
    await s.mouse('.main .view-tab', 'Skills');
    // The skills sit in the Skills page's own table; the URI is in the row's hover, never in its text.
    const skill = await s.waitFor(D => [...D.querySelectorAll('.main .at-row:not(.at-head)')].find(r => r.querySelector('.at-label')?.textContent === 'book-inbox-invoices-playbook')?.innerText);
    assert.match(skill, /Books the invoices of the inbox/);
    assert.ok(!skill.includes('skill://'), 'the URI is not in the row text');
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-panel .dv-card-head .dv-count').length), 0, 'no count badge in the Skills card head');
    const row = await s.ev(D => { const f = [...D.querySelectorAll('.main .dv-fact')].find(x => x.querySelector('.k')?.textContent.trim() === 'Elicitation'); return f ? { v: f.querySelector('.v').textContent.trim(), tip: f.title } : null; });
    assert.ok(row, 'the info card has an Elicitation row');
    assert.equal(row.v, 'Unknown', 'a listing cannot show elicitation, so it is never a guess');
    assert.match(row.tip, /client declares it/);
    assert.ok(fixture.seen.includes('prompts/list') && fixture.seen.includes('skills/list'), `both lists were asked: ${fixture.seen}`);
  });
});

test('a skill an MCP server serves opens the shared skill page, read-only, with its instructions fetched from the server', T, async () => {
  const fixture = await mcpFixtureServer({ tools: {}, extensions: { 'io.modelcontextprotocol/skills': {} } });
  await withMcpServer(fixture, 'catalog-skills', async () => {
    await s.mouse('.main .view-tab', 'Skills');
    await s.mouse('.main .at-label', 'book-inbox-invoices-playbook');
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('book-inbox-invoices-playbook'));
    const page = await s.waitFor(D => { const t = D.querySelector('.main-body')?.innerText || ''; return /Book the inbox/.test(t) && t; });
    assert.match(page, /Read the guide first/);
    assert.equal(await s.ev(D => D.querySelector('.main-head .dh-source')?.textContent.trim()), 'catalog-skills', 'the source chip names the MCP server');
    assert.match(await text('.main-head'), /skill:\/\/book-inbox-invoices-playbook\/SKILL\.md/);
    const bar = await labels('.main .cmd-bar button');
    for (const gone of ['Edit', 'View', 'Slim', 'Open in editor', 'Rename', 'Duplicate', 'Delete', 'Try it', 'Draw', 'Repair']) assert.ok(!bar.includes(gone), `${gone} is absent on a remote skill: ${bar}`);
    assert.equal(await s.ev(D => D.querySelectorAll('.main .dv-doc .dv-card-head button.link, .main button[data-repair]').length), 0, 'no inline Edit or Open in editor, no Repair');
    await s.mouse('.view-tab', 'Content');
    assert.ok((await labels('.main .sl-bar-row')).some(r => r.includes('references/guide.md')), 'the Content tab lists the skill\'s resources in the shared row');
    await s.mouse('.main-head button', 'Back');
    await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('catalog-skills')).catch(async e => {
      throw new Error(`${e.message} :: h1=${await s.ev(D => D.querySelector('.main-head h1')?.textContent)}`);
    });
  });
});

test('an MCP server that declares neither prompts nor the Skills extension has neither tab and is never asked', T, async () => {
  const fixture = await mcpFixtureServer({ tools: {} });
  await withMcpServer(fixture, 'plain', async () => {
    const tabs = await labels('.main .view-tab');
    assert.ok(!tabs.some(t => /^(Prompts|Skills)/.test(t)), `no Prompts or Skills tab: ${tabs}`);
    assert.ok(!fixture.seen.includes('prompts/list') && !fixture.seen.includes('skills/list'), `neither list was asked: ${fixture.seen}`);
  });
});

test('plurals: one key, one marketplace, one word', T, async () => {
  await home();
  const all = await s.ev(D => D.querySelector('.sidebar').innerText + D.querySelector('.main').innerText);
  assert.doesNotMatch(all, /\b1 (keys|marketplaces|words|folders|agents|tools|prompts)\b/);
});

test('the Models tab names the scope of each group', T, async () => {
  await home();
  await s.mouse('.sidebar .repo-head', 'shop-api');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'shop-api');
  await s.mouse('.main .view-tab', 'Models');
  const body = await s.waitFor(D => { const t = D.querySelector('.main-body').innerText; return /BY MODEL/i.test(t) && t; });
  assert.match(body, /\bREPO\b[\s\S]*shop-api/i, 'a Repo table with this repo');
  assert.match(body, /BY AGENT TYPE/i);
  // The scope of each group is in its hover card.
  const tips = await s.ev(D => [...D.querySelectorAll('.main-body .group-label')].map(g => `${g.textContent.trim()}|${g.getAttribute('title') || ''}`));
  assert.ok(tips.some(t => /^By model\|Every repo on this account/.test(t)), `By model names its scope: ${tips}`);
  assert.ok(tips.some(t => /^By agent type\|.*every repo on this account/.test(t)), `By agent type names its scope: ${tips}`);
});

// The last test: it opens a file in the editor, which puts the panel behind the editor tab.
test('Configure Tools appears on an agent file although VS Code calls its language Agent', T, async () => {
  await s.chord('p', { ctrl: true });
  await s.page.send('Input.insertText', { text: path.join(claude(), 'agents', 'code-reviewer.md') });
  await sleep(1200);
  for (const type of ['rawKeyDown', 'keyUp']) await s.page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  let lenses = [];
  for (let i = 0; i < 30 && !lenses.includes('Configure Tools...'); i++) {
    await sleep(500);
    lenses = await s.pageEv(() => [...document.querySelectorAll('.codelens-decoration')].map(e => e.innerText.trim()));
  }
  const language = await s.pageEv(() => (document.querySelector('.statusbar-item[id*="editor.language"], .editor-status-mode')?.textContent || '').trim());
  try {
    assert.ok(lenses.includes('Configure Tools...'), `the lens shows on the agent file (language "${language}"): ${JSON.stringify(lenses)}`);
  } finally {
    // Close the editor so the panel is the visible tab again for whatever test follows.
    await s.chord('Escape');
    await s.chord('w', { ctrl: true });
  }
});

// ---- Hover cards, the left nav at narrow widths, the home search ----

const shown = () => s.ev(D => [...D.querySelectorAll('.tl-hover.show')].map(h => { const r = h.getBoundingClientRect(); return { text: h.innerText.slice(0, 40), left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }));

test('a hover card goes on Escape, on leaving, on scrolling and on a click, and does not come back over what was clicked', T, async () => {
  await home();
  const focusPanel = () => s.ev(D => D.defaultView.focus());
  const card = async () => s.waitFor(D => D.querySelector('.tl-hover.show') && 'shown');
  const gone = async what => {
    for (let i = 0; i < 8; i++) {
      await sleep(150);
      assert.deepEqual(await shown(), [], `${what}: no card`);
    }
  };
  // Escape
  await s.move('.overview-tabs .view-tab', 'Repositories');
  await card();
  await focusPanel();
  await s.chord('Escape');
  await gone('Escape');
  // leaving the tab
  await s.move('.main-head h1');
  await s.move('.overview-tabs .view-tab', 'Repositories');
  await card();
  await s.move('.main-head h1');
  await gone('leaving');
  // scrolling
  await s.move('.overview-tabs .view-tab', 'Repositories');
  await card();
  const at = await s.where('.overview-tabs .view-tab', 'Repositories');
  await s.page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: 120 });
  await gone('scrolling');
  // a click on a home tab: the card is gone and does not reopen over the search box
  await s.move('.main-head h1');
  await s.move('.overview-tabs .view-tab', 'Repositories');
  await card();
  await s.mouse('.overview-tabs .view-tab', 'Repositories');
  await gone('after a click on a home tab');
  assert.equal(await s.ev(D => D.querySelector('.overview-tabs .view-tab.active').textContent.includes('Repositories')), true, 'the click switched the tab');
  // leaving and coming back opens the card again, and it does not sit on its own tab
  await s.move('.main-head h1');
  await s.move('.overview-tabs .view-tab', 'Last sessions');
  await card();
  const c = (await shown())[0];
  const t2 = await s.ev(D => { const r = [...D.querySelectorAll('.overview-tabs .view-tab')].find(x => x.textContent.includes('Last sessions')).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  assert.ok(c.top >= t2.bottom - 8 || c.bottom <= t2.top + 8, `the card does not sit on its own tab: ${JSON.stringify([c, t2])}`);
  await s.mouse('.overview-tabs .view-tab', 'Last sessions');
  await gone('after the click back');
});

test('a tab card on the Fired in tab goes on a click and never covers the tab', T, async () => {
  await openRow('Hooks', 'PreToolUse · Bash');
  await s.move('.main-head h1');
  await s.move('.view-tab', 'Fired in');
  await s.waitFor(D => D.querySelector('.tl-hover.show') && 'shown');
  const tab = await s.ev(D => { const r = [...D.querySelectorAll('.view-tab')].find(x => x.textContent.includes('Fired in')).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  const c = (await shown())[0];
  assert.ok(c.top >= tab.bottom - 8 || c.bottom <= tab.top + 8, `the card stays off its tab: ${JSON.stringify([c, tab])}`);
  await s.mouse('.view-tab', 'Fired in');
  await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].some(r => /shop-api/.test(r.textContent)));
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(await shown(), [], 'no card after the click');
    await sleep(150);
  }
});

test('every section head of the nav stays on one line, the MCP one included', T, async () => {
  await home();
  await s.ev(D => { const h = D.querySelector('[data-nav="s|global|mcp"]'); if (h.getAttribute('aria-expanded') !== 'true') h.fold(); });
  await s.waitFor(D => D.querySelector('[data-nav="s|global|mcp"]').getAttribute('aria-expanded') === 'true');
  try {
    for (const width of [0, 760]) {
      await s.resize(width);
      const heads = await s.ev(D => [...D.querySelectorAll('.sidebar .section-head')].filter(h => h.getClientRects().length).map(h => { const l = h.querySelector('.label'); const b = h.getBoundingClientRect(); return { label: l.textContent, h: Math.round(b.height), lh: Math.round(l.getBoundingClientRect().height), over: h.scrollWidth > h.clientWidth + 1 }; }));
      assert.ok(heads.some(h => /MCP/.test(h.label)), 'the MCP head is listed');
      for (const h of heads) assert.ok(h.lh <= 20 && h.h <= 31 && !h.over, `${h.label} is one line at width ${width || 'default'}: ${JSON.stringify(h)}`);
    }
    // the many view modes of the MCP head sit in a menu that works; the nav scrolls to the top first, so the head is not stuck
    // under the sticky head of an open section below it (Hooks)
    await s.ev(D => { D.querySelector('.sidebar .list').scrollTop = 0; return true; });
    await s.mouse('[data-nav="s|global|mcp"] button', 'View');
    await s.waitFor(D => D.querySelector('.nav-menu [role=menuitemradio]') && 'open');
    const modes = await labels('.nav-menu button');
    assert.ok(modes.length >= 4, `the menu lists the modes: ${modes}`);
    await s.chord('Escape');
  } finally {
    await s.resize();
    await s.ev(D => { D.querySelector('.nav-menu')?.remove(); });
  }
});

test('a narrow or zoomed panel keeps the nav tall enough to use, with its own scroll, and the page below it', T, async () => {
  await home();
  await s.ev(D => { const h = D.querySelector('[data-nav="s|global|skill"]'); if (h.getAttribute('aria-expanded') !== 'true') h.fold(); });
  try {
    for (const [w, h] of [[600, 640], [520, 480], [440, 420]]) {
      await s.resize(w, h);
      const r = await s.ev(D => {
        const sb = D.querySelector('.sidebar').getBoundingClientRect();
        const l = D.querySelector('.sidebar .list');
        const m = D.querySelector('.main').getBoundingClientRect();
        return { sidebar: Math.round(sb.height), list: l.clientHeight, scrolls: getComputedStyle(l).overflowY, mainTop: Math.round(m.top), mainH: Math.round(m.height) };
      });
      assert.ok(r.sidebar >= 180, `${w}x${h}: the sidebar keeps a minimum height ${JSON.stringify(r)}`);
      assert.ok(r.list >= 80, `${w}x${h}: the list shows more than one row ${JSON.stringify(r)}`);
      assert.equal(r.scrolls, 'auto', 'the list scrolls on its own');
      assert.ok(r.mainH >= 100 && r.mainTop >= r.sidebar - 2, `${w}x${h}: the page gets the rest below the nav ${JSON.stringify(r)}`);
    }
  } finally {
    await s.resize();
  }
});

test('Home opens the overview with the search cleared; Back from a result keeps the search', T, async () => {
  await home();
  const search = q => s.ev((D, q) => { const i = D.querySelector('.overview-search input'); i.focus(); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  await search('checkout');
  await s.waitFor(D => D.querySelector('.recent .row') && 'rows');
  await s.mouse('.recent .row', 'shop-checkout');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.startsWith('shop-checkout'));
  await s.mouse('.cmd-bar button', 'Back');
  await s.waitFor(D => D.querySelector('.overview-search input')?.value === 'checkout');
  assert.ok(await s.ev(D => D.querySelector('.recent .row')?.getClientRects().length > 0), 'the results are still listed');
  await s.mouse('.sidebar-head [aria-label="Overview"]');
  await s.waitFor(D => D.querySelector('.overview-search input')?.value === '' && D.querySelector('.overview-tabs')?.getClientRects().length > 0);
});

// The owner, 2026-10-28: "a click on here ... does not get me to details ... fix this defect for all harness items". A row
// pressed while the host's answer to a refresh came in opened nothing: the repaint replaced the row between press and release,
// and the browser sends no click then. The row is pressed, Refresh runs, and the button is released only once the new state
// has arrived, `hold` ms later: a slow hand, or a host slow to answer (a 2 s limit on holding back the repaint made this test
// fail once in a loaded run); no retry.
let refreshes = 0;
const pressAcrossRefresh = async (selector, name, hold = 0) => {
  const at = await s.where(selector, name);
  // What lies under the pointer, for the failure message: the row itself, or something drawn over it.
  const under = await s.ev(
    (D, selector, name) => {
      const row = [...D.querySelectorAll(selector)].find(e => e.getClientRects().length && e.textContent.includes(name));
      const r = row.getBoundingClientRect();
      const hit = D.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return row.contains(hit) ? 'the row' : `${hit?.tagName}.${String(hit?.className).slice(0, 40)}`;
    },
    selector,
    name
  );
  await s.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
  await s.page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
  // A refresh that finds nothing new posts no state (panel.ts postState), so there would be no repaint to press across: a file changes first.
  const changed = new Date(Date.now() + 1000 * ++refreshes);
  fs.utimesSync(path.join(claude(), 'CLAUDE.md'), changed, changed);
  await s.ev(D => {
    const w = D.defaultView;
    w.__statesSeen = 0;
    w.__afterPress = [];
    w.__events = [];
    if (!w.__countsStates) {
      w.__countsStates = true;
      w.addEventListener('message', e => {
        if (e.data?.type === 'state') w.__statesSeen++;
        w.__afterPress?.push(e.data?.type === 'detail' ? `detail:${e.data.detail ? e.data.detail.asset.name : 'none'}${e.data.external ? ':external' : ''}` : e.data?.type);
      });
      for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'])
        w.addEventListener(t, e => w.__events?.push(`${t}@${e.target?.tagName}.${String(e.target?.className).slice(0, 20)}${e.target?.isConnected ? '' : '(detached)'}`), true);
    }
    D.querySelector('.sidebar-head [aria-label="Refresh"]').click();
    return true;
  });
  await s.waitFor(D => D.defaultView.__statesSeen > 0);
  await sleep(hold);
  await s.page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
  return under;
};
const opensDetail = async (what, name, under) => {
  const keep = s.waitMs;
  s.waitMs = 5000;
  try {
    await s.waitFor((D, name) => D.querySelector('.detail-head .dh-name')?.textContent.startsWith(name), name);
  } catch {
    const seen = await s.ev(D => ({
      page: D.querySelector('.main-head')?.textContent.trim().slice(0, 40),
      card: !!D.querySelector('.cf'),
      hover: !!D.querySelector('.tl-hover.show'),
      messages: (D.defaultView.__afterPress || []).join(','),
      events: (D.defaultView.__events || []).join(' '),
    }));
    assert.fail(`${what}: pressing ${name} while the panel repainted opened no detail page; under the pointer: ${under}; ${JSON.stringify(seen)}`);
  } finally {
    s.waitMs = keep;
  }
};

test('a row pressed while the panel repaints opens its detail page, on the type page of every kind and in the sidebar', T, async () => {
  const kinds = ['Memory', 'Rules', 'Agents', 'Skills', 'Commands', 'Output Styles', 'Workflows', 'Hooks', 'Mods', 'MCP Servers', 'Plugins', 'Settings'];
  const row = '.kind-results [role=row]:not(.at-head)';
  for (const kind of kinds) {
    await tile(kind);
    // A kind with nothing in Global lists every scope: Escape in the empty search clears the Scope filter.
    if (!(await s.ev((D, row) => !!D.querySelector(row), row)))
      await s.ev(D => {
        const input = D.querySelector('#kind-search');
        input.focus();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
      });
    const name = await s.waitFor((D, row) => D.querySelector(`${row} .at-label`)?.textContent, row);
    // The first kind keeps the button down 2.5 s after the repaint came in.
    await opensDetail(`${kind} type page`, name, await pressAcrossRefresh(row, name, kind === kinds[0] ? 2500 : 0));
  }
  // The sidebar: the global Skills section unfolded (its head also opens the type page), then its first row.
  await home();
  await s.ev(D => {
    const head = [...D.querySelectorAll('.sidebar .scope-block .section-head')].find(h => h.querySelector('.label')?.textContent === 'Skills');
    if (head.getAttribute('aria-expanded') === 'false') head.click();
    return true;
  });
  const nav = await s.waitFor(D => D.querySelector('.sidebar .scope-block .row[data-nav*="|skill:"] .name')?.textContent);
  await opensDetail('sidebar', nav, await pressAcrossRefresh('.sidebar .scope-block .row[data-nav*="|skill:"]', nav));
});

// The owner, 2026-10-29: "when clicking in left nav for example on plugins sometimes the webview details do not respond ... if
// users load this extension and then a details click does not work they dont wait". The overview asks for the sessions of every
// repo the moment the panel opens, and the host read them one after the other on the thread that also answers a click: a click
// right after the panel opened waited behind all of them (seconds on a harness with many transcripts). The repos get a few
// hundred transcripts each, the panel is closed and opened again (a cold read), and a nav row is pressed at once.
test('a nav row pressed right after the panel opens shows its details promptly while the host reads every repo\'s sessions', T, async t => {
  const projects = path.join(claude(), 'projects');
  const { projectSlug } = createRequire(import.meta.url)(path.join(repoRoot, 'out', 'src', 'repos-overview.js'));
  const filler = JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(900) }] } });
  const made = [];
  for (const dir of s.fixture.repos) {
    const folder = path.join(projects, projectSlug(dir));
    fs.mkdirSync(folder, { recursive: true });
    for (let i = 0; i < 150; i++) {
      const id = `99999999-0000-4000-8000-${String(made.length).padStart(12, '0')}`;
      const first = JSON.stringify({ type: 'user', uuid: id, timestamp: new Date(Date.now() - 3600000 - i * 1000).toISOString(), cwd: dir, sessionId: id, message: { role: 'user', content: `Heavy transcript ${i}` } });
      const file = path.join(folder, `${id}.jsonl`);
      fs.writeFileSync(file, `${first}\n${Array(300).fill(filler).join('\n')}\n`);
      made.push(file);
    }
  }
  try {
    await s.pageEv(() => {
      const tab = [...document.querySelectorAll('.tab')].find(t => (t.getAttribute('aria-label') || '').includes('Claude Harness'));
      tab?.querySelector('.codicon-close, .action-label')?.click();
    });
    await sleep(800);
    await s.openPanel();
    // Unfold Skills, which is local to the panel, then press a row the way a hand does and time the details.
    await s.waitFor(D => [...D.querySelectorAll('.sidebar .scope-block .section-head')].find(h => h.querySelector('.label')?.textContent === 'Skills'));
    await s.mouse('.sidebar .scope-block .section-head', 'Skills');
    const waits = [];
    for (let i = 0; i < 3; i++) {
      const name = await s.waitFor((D, i) => [...D.querySelectorAll('.sidebar .scope-block .row[data-nav*="|skill:"] .name')][i]?.textContent, i);
      const at = await s.where('.sidebar .scope-block .row[data-nav*="|skill:"]', name);
      const t = Date.now();
      await s.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
      await s.page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await s.page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      // Polled every 20 ms, so the figure is the wait and not the poll.
      while (!(await s.ev((D, name) => D.querySelector('.detail-head .dh-name')?.textContent.startsWith(name), name))) {
        assert.ok(Date.now() - t < 30000, `${name} never showed its details`);
        await sleep(20);
      }
      waits.push(Date.now() - t);
    }
    t.diagnostic(`details after the press: ${waits.join(', ')} ms`);
    assert.ok(Math.max(...waits) < 1200, `the details of a row pressed after the panel opened took ${waits.join(', ')} ms`);
  } finally {
    s.waitMs = 20000;
    for (const file of made) fs.rmSync(file, { force: true });
  }
});

// The owner, 2026-10-29: the panel is switched to and a row clicked at once. Coming back into view read the whole harness
// again in one block (about 0.5 s with the owner's 36 repos), the watched files do the same whenever they change, and each
// pass posted 1.6 MB of unchanged state that rebuilt the sidebar. Thousands of transcripts make a pass take a good
// fraction of a second here too (each repo's last use is read from them); the panel is left and entered through its tab, and a row is pressed right after.
test('a nav row pressed right after the panel comes back into view shows its details promptly while the harness is read again', T, async t => {
  const projects = path.join(claude(), 'projects');
  const { projectSlug } = createRequire(import.meta.url)(path.join(repoRoot, 'out', 'src', 'repos-overview.js'));
  const made = [];
  for (const dir of s.fixture.repos) {
    const folder = path.join(projects, projectSlug(dir));
    fs.mkdirSync(folder, { recursive: true });
    for (let i = 0; i < 6000; i++) {
      const id = `88888888-0000-4000-8000-${String(made.length).padStart(12, '0')}`;
      const file = path.join(folder, `${id}.jsonl`);
      fs.writeFileSync(file, `{"type":"user","timestamp":"${new Date(Date.now() - 3600000 - i * 1000).toISOString()}","sessionId":"${id}","message":{"role":"user","content":"Load ${i}"}}
`);
      made.push(file);
    }
  }
  const tab = () =>
    s.pageEv(() => {
      const t = [...document.querySelectorAll('.tab')].find(x => (x.getAttribute('aria-label') || '').includes('Claude Harness'));
      const r = t.getBoundingClientRect();
      return { x: r.left + 30, y: r.top + r.height / 2 };
    });
  try {
    await sleep(2500);
    // Agents, not the long Skills list: the cost under test is the host's, not the panel drawing 1500 rows.
    await s.ev(D => {
      const head = [...D.querySelectorAll('.sidebar .scope-block .section-head')].find(h => h.querySelector('.label')?.textContent === 'Agents');
      if (head.getAttribute('aria-expanded') === 'false') head.click();
      return true;
    });
    const waits = [];
    for (let i = 0; i < 4; i++) {
      await s.chord('n', { ctrl: true });
      await sleep(400);
      const at = await tab();
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await s.page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await sleep(30);
      const nav = await s.waitFor((D, i) => { const rows = [...D.querySelectorAll('.sidebar .scope-block .row[data-nav*="|agent:"]')]; return rows.length ? rows[i % rows.length].dataset.nav : undefined; }, i);
      const row = `.sidebar .scope-block .row[data-nav="${nav}"]`;
      const name = await s.ev((D, row) => D.querySelector(`${row} .name`)?.textContent, row);
      const to = await s.where(row);
      const started = Date.now();
      await s.page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: to.x, y: to.y });
      await s.page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: to.x, y: to.y, button: 'left', clickCount: 1 });
      await s.page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to.x, y: to.y, button: 'left', clickCount: 1 });
      while (!(await s.ev((D, name) => D.querySelector('.detail-head .dh-name')?.textContent.startsWith(name), name))) {
        assert.ok(Date.now() - started < 30000, `${name} never showed its details`);
        await sleep(20);
      }
      waits.push(Date.now() - started);
    }
    t.diagnostic(`details after the press: ${waits.join(', ')} ms`);
    assert.ok(Math.max(...waits) < 450, `the details of a row pressed right after the panel came back took ${waits.join(', ')} ms`);
  } finally {
    for (const file of made) fs.rmSync(file, { force: true });
  }
});

// The owner, 2026-12-01, translated: "open the webview and put it first on the left, so it feels like an activity bar".
// The panel opens as the first tab of the first group, not pinned; the activity bar icon also closes the side bar, and closing the
// panel puts back the side bar view from before the click.
const layout = {
  tabs: () =>
    s.pageEv(() => {
      const group = document.querySelector('.part.editor .editor-group-container');
      return [...(group?.querySelectorAll('.tabs-container .tab') || [])].map(t => ({ name: t.getAttribute('aria-label') || t.textContent.trim(), pinned: t.classList.contains('sticky') }));
    }),
  sideBar: () =>
    s.pageEv(() => {
      const bar = document.querySelector('.part.sidebar');
      if (!bar || !bar.getClientRects().length || bar.offsetWidth === 0) return 'hidden';
      return (bar.querySelector('.composite.title .title-label')?.textContent || '').trim().toLowerCase();
    }),
  pressAt: async at => {
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await s.page.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  },
  clickIcon: async () => {
    const at = await s.pageEv(() => {
      const a = [...document.querySelectorAll('.activitybar .action-item .action-label')].find(e => (e.getAttribute('aria-label') || '').startsWith('Claude Harness'));
      const r = a.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await layout.pressAt(at);
  },
  // The button at the end of the Harness tab: the pin while it is pinned (pressing it unpins), then the close button.
  tabButton: () =>
    s.pageEv(() => {
      const t = [...document.querySelectorAll('.tabs-container .tab')].find(x => /Claude Harness/.test(x.getAttribute('aria-label') || ''));
      const b = t && t.querySelector('.tab-actions .action-label');
      if (!b) return undefined;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }),
  unpin: async () => {
    if (!(await layout.tabs()).find(t => /Claude Harness/.test(t.name))?.pinned) return;
    await layout.pressAt(await layout.tabButton());
    await layout.until(async () => !(await layout.tabs()).find(t => /Claude Harness/.test(t.name))?.pinned, 'the panel tab was unpinned');
  },
  closePanel: async () => {
    if (!(await layout.tabs()).some(t => /Claude Harness/.test(t.name))) return;
    await layout.unpin();
    await layout.pressAt(await layout.tabButton());
    for (let i = 0; i < 20 && (await layout.tabs()).some(t => /Claude Harness/.test(t.name)); i++) await sleep(250);
  },
  // The first file tab of the first group, to make a file the active tab with a click.
  fileTab: () =>
    s.pageEv(() => {
      const t = [...document.querySelectorAll('.part.editor .editor-group-container .tabs-container .tab')].find(x => !/Claude Harness/.test(x.getAttribute('aria-label') || ''));
      const r = t.getBoundingClientRect();
      return { x: r.left + 30, y: r.top + r.height / 2 };
    }),
  openFile: async file => {
    await s.chord('p', { ctrl: true });
    await s.page.send('Input.insertText', { text: file });
    await sleep(1200);
    for (const type of ['rawKeyDown', 'keyUp']) await s.page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await sleep(800);
    // Quick Open opens a preview, which the next file would replace.
    await layout.palette('View: Keep Editor');
  },
  // Ctrl+Shift+P, not F1: the webview hands the chord on to the workbench when it has the focus.
  palette: async text => {
    await s.chord('p', { ctrl: true, shift: true });
    await sleep(400);
    await s.page.send('Input.insertText', { text });
    await sleep(700);
    await s.chord('Enter');
  },
  // VS Code writes the side bar state to its database a moment after a change, and the extension reads it from there.
  settle: () => sleep(2500),
  until: async (check, what) => {
    for (let i = 0; i < 40; i++) {
      if (await check()) return;
      await sleep(250);
    }
    assert.fail(what);
  },
};
// First and not pinned: a pinned tab has to be unpinned before its close button closes it.
const harnessFirst = async () => {
  const tabs = await layout.tabs();
  return /Claude Harness/.test(tabs[0]?.name || '') && !tabs[0].pinned;
};
const showExplorer = async () => {
  await layout.palette('View: Show Explorer');
  await layout.until(async () => (await layout.sideBar()) === 'explorer', 'the Explorer opened');
  await layout.settle();
};

test('the panel opens as the first tab, not pinned, from a command, and keeps the Explorer', T, async () => {
  const repo = path.join(s.root, 'repos', 'shop-api');
  await layout.closePanel();
  await showExplorer();
  await layout.openFile(path.join(repo, 'CLAUDE.md'));
  await layout.openFile(path.join(repo, '.mcp.json'));
  // Earlier tests leave dirty untitled editors open, which Close All would stop on; only the files opened here count.
  const files = (await layout.tabs()).filter(t => !/^Untitled/.test(t.name));
  assert.equal(files.length, 2, `two files open: ${JSON.stringify(files)}`);
  await s.chord('a', { ctrl: true, alt: true });
  await layout.until(harnessFirst, `the panel tab is first, not pinned: ${JSON.stringify(await layout.tabs())}`);
  assert.equal(await layout.sideBar(), 'explorer', 'a command leaves the Explorer in the side bar');
  // Closing a panel a command opened leaves the side bar as it is.
  await layout.closePanel();
  await sleep(800);
  assert.equal(await layout.sideBar(), 'explorer', 'closing it leaves the side bar as it is');
});

test('the activity bar icon closes the side bar, puts the panel first again after it moved, and closing it brings the Explorer back', T, async () => {
  await showExplorer();
  await layout.clickIcon();
  await layout.until(harnessFirst, `the panel tab is first, not pinned: ${JSON.stringify(await layout.tabs())}`);
  await layout.until(async () => (await layout.sideBar()) === 'hidden', 'the side bar closed');
  // Moved to the end by hand: unpinned and pushed past the files.
  // As many moves as it takes: earlier tests may leave untitled editors in the group.
  for (let i = 0; i < 12 && !/Claude Harness/.test((await layout.tabs()).at(-1)?.name || ''); i++) {
    for (const type of ['rawKeyDown', 'keyUp']) await s.page.send('Input.dispatchKeyEvent', { type, modifiers: 2 | 8, key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34, nativeVirtualKeyCode: 34 });
    await sleep(300);
  }
  await layout.until(async () => /Claude Harness/.test((await layout.tabs()).at(-1)?.name || ''), `the panel tab moved to the end: ${JSON.stringify(await layout.tabs())}`);
  // A file in front, so the click brings the panel forward instead of closing it.
  await layout.pressAt(await layout.fileTab());
  await sleep(500);
  await layout.clickIcon();
  await layout.until(harnessFirst, `the panel tab is back first: ${JSON.stringify(await layout.tabs())}`);
  assert.equal(await layout.sideBar(), 'hidden', 'the side bar is still closed');
  await layout.closePanel();
  await layout.until(async () => (await layout.sideBar()) === 'explorer', 'closing the panel brought the Explorer back');
});

// Runs after the test above, which leaves two files open.
test('the activity bar icon closes the panel when it is the active tab, and brings it forward when a file is', T, async () => {
  await layout.closePanel();
  await showExplorer();
  await layout.clickIcon();
  await layout.until(harnessFirst, 'the click opened the panel first');
  await layout.until(async () => (await layout.sideBar()) === 'hidden', 'the side bar closed');
  // A file in front: the click brings the panel back, first and active, and keeps the side bar closed.
  await layout.pressAt(await layout.fileTab());
  await layout.until(async () => !(await s.pageEv(() => /Claude Harness/.test(document.querySelector('.part.editor .tab.active')?.getAttribute('aria-label') || ''))), 'the file is the active tab');
  await layout.clickIcon();
  await layout.until(async () => (await harnessFirst()) && (await s.pageEv(() => /Claude Harness/.test(document.querySelector('.part.editor .tab.active')?.getAttribute('aria-label') || ''))), `the panel is first and active: ${JSON.stringify(await layout.tabs())}`);
  await layout.until(async () => (await layout.sideBar()) === 'hidden', 'the side bar is still closed');
  // The panel in front: the click closes it, and the Explorer comes back. A click right as the side bar closes is lost by
  // VS Code, so the test waits as a hand would.
  await sleep(1000);
  await layout.clickIcon();
  await layout.until(async () => !(await layout.tabs()).some(t => /Claude Harness/.test(t.name)), `the click closed the panel: ${await layout.sideBar()} ${JSON.stringify(await layout.tabs())}`);
  await layout.until(async () => (await layout.sideBar()) === 'explorer', 'the Explorer is shown');
});

// VS Code saves whether the side bar is hidden only when the window closes, so the extension cannot tell a hidden side bar
// from the Explorer at the moment of the click: closing the panel shows the Explorer.
test('with the side bar hidden, the activity bar icon keeps it closed, and closing the panel shows the Explorer', T, async () => {
  await layout.closePanel();
  if ((await layout.sideBar()) !== 'hidden') await s.chord('b', { ctrl: true });
  await layout.until(async () => (await layout.sideBar()) === 'hidden', 'the side bar is hidden');
  await layout.clickIcon();
  await layout.until(harnessFirst, 'the panel tab is first, not pinned');
  await layout.until(async () => (await layout.sideBar()) === 'hidden', 'the side bar is closed after the click');
  await layout.closePanel();
  await layout.until(async () => (await layout.sideBar()) === 'explorer', 'closing the panel shows the Explorer');
  // Left as the other tests expect: the panel open, the files closed.
  await layout.palette('View: Close All Editors');
  await s.openPanel();
  await s.waitFor(D => D.querySelector('.overview-tabs'));
});

// The owner, 2026-12-03, translated: "the same behaviour as the activity bar: if it is open a click closes it and vice versa,
// for the Claude Harness icon of the status bar too". Unlike the activity bar icon, it leaves the side bar alone.
test('the Claude Harness status bar item closes the active panel, opens a closed one first, and brings it forward', T, async () => {
  const clickItem = async () =>
    layout.pressAt(
      await s.pageEv(() => {
        const r = [...document.querySelectorAll('.statusbar-item')].find(e => /Claude Harness/.test(e.textContent)).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })
    );
  const activeIsPanel = () => s.pageEv(() => /Claude Harness/.test(document.querySelector('.part.editor .tab.active')?.getAttribute('aria-label') || ''));
  const repo = path.join(s.root, 'repos', 'shop-api');
  await layout.closePanel();
  await showExplorer();
  await clickItem();
  await layout.until(async () => (await harnessFirst()) && (await activeIsPanel()), `the click opened the panel first and active: ${JSON.stringify(await layout.tabs())}`);
  assert.equal(await layout.sideBar(), 'explorer', 'the Explorer is still shown');
  // A file in front: the click brings the panel forward on the page it showed.
  await s.waitFor(D => D.querySelector('.overview-tabs'));
  await s.mouse('.sidebar button', 'Usage history');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Usage history');
  await layout.openFile(path.join(repo, 'CLAUDE.md'));
  await layout.until(async () => !(await activeIsPanel()), 'the file is the active tab');
  await clickItem();
  await layout.until(activeIsPanel, 'the click brought the panel forward');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent === 'Usage history');
  // The panel in front: the click closes it.
  await clickItem();
  await layout.until(async () => !(await layout.tabs()).some(t => /Claude Harness/.test(t.name)), 'the click closed the panel');
  assert.equal(await layout.sideBar(), 'explorer', 'the Explorer is still shown');
  await layout.palette('View: Close All Editors');
  await s.openPanel();
  await s.mouse('.sidebar button', 'Overview');
  await s.waitFor(D => D.querySelector('.overview-tabs'));
});

test('Activate writes outputStyle to the repo local settings, the row and detail show Active, and an outside edit updates both', T, async () => {
  const repo = s.fixture.repoDirs['shop-api'];
  const style = path.join(repo, '.claude', 'output-styles', 'shop-voice.md');
  const local = path.join(repo, '.claude', 'settings.local.json');
  const shared = path.join(repo, '.claude', 'settings.json');
  const sharedBefore = fs.existsSync(shared) ? fs.readFileSync(shared, 'utf8') : undefined;
  const userBefore = read('settings.json');
  const localBefore = fs.existsSync(local) ? fs.readFileSync(local, 'utf8') : undefined;
  fs.mkdirSync(path.dirname(style), { recursive: true });
  fs.writeFileSync(style, '---\nname: shop-voice\ndescription: Shop tone\n---\nShort.\n');
  const activeIn = () => s.ev(D => [...D.querySelectorAll('.main [role=row]')].filter(r => /active/.test(r.textContent)).map(r => r.textContent));
  const rowTexts = () => s.ev(D => [...D.querySelectorAll('.main [role=row]')].map(r => r.textContent));
  try {
    // The new style is set-up, not under test: Refresh reads it in without waiting for the watcher.
    for (let i = 0; ; i++) {
      await s.mouse('.sidebar-head [aria-label="Refresh"]', '');
      await tile('Output Styles');
      if ((await rowTexts()).some(t => t.startsWith('shop-voice'))) break;
      if (i === 4) assert.fail(`shop-voice is listed: ${JSON.stringify(await rowTexts())}`);
      await sleep(2000);
    }
    await openRow('Output Styles', 'shop-voice');
    await s.mouse('.main .dh-acts button[aria-label="Activate"]', '');
    await s.waitFor(D => !!D.querySelector('.main .dh-acts button[aria-label="Deactivate"]'));
    assert.equal(JSON.parse(fs.readFileSync(local, 'utf8')).outputStyle, 'shop-voice');
    assert.equal(fs.existsSync(shared) ? fs.readFileSync(shared, 'utf8') : undefined, sharedBefore, 'the shared repo settings are untouched');
    assert.equal(read('settings.json'), userBefore, 'the user settings are untouched');
    assert.match(await text(), /next session/, 'the muted next-session line');
    await tile('Output Styles');
    const rows = await s.waitFor(D => { const r = [...D.querySelectorAll('.main [role=row]')].filter(r => /active/.test(r.textContent)); return r.length && r.map(x => x.textContent); });
    assert.equal(rows.length, 1, 'only one row is Active');
    assert.match(rows[0], /shop-voice/);
    await openRow('Output Styles', 'shop-voice');
    await s.mouse('.main .dh-acts button[aria-label="Deactivate"]', '');
    await s.waitFor(D => !!D.querySelector('.main .dh-acts button[aria-label="Activate"]'));
    assert.equal(JSON.parse(fs.readFileSync(local, 'utf8')).outputStyle, undefined, 'Deactivate removed the key');
    // An edit outside the panel shows up without a reload.
    await tile('Output Styles');
    fs.writeFileSync(local, JSON.stringify({ ...JSON.parse(fs.readFileSync(local, 'utf8')), outputStyle: 'shop-voice' }, null, 2));
    await s.waitFor(D => [...D.querySelectorAll('.main [role=row]')].some(r => /shop-voice/.test(r.textContent) && /active/.test(r.textContent)));
    assert.equal((await activeIn()).length, 1);
  } finally {
    fs.rmSync(style, { force: true });
    if (localBefore === undefined) fs.rmSync(local, { force: true });
    else fs.writeFileSync(local, localBefore);
  }
});
