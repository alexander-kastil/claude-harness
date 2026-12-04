// README screenshots from the test fixture: a separate VS Code window (scratch user data and a scratch home with made-up repos,
// sessions, plugins and MCP servers, never the owner's own data) loads the working tree in Dracula Theme Soft and writes the
// README shots straight into docs/images at 1x, cropped to the page area. Nothing is pressed that writes: only pages, tabs and rows.
//
//   npm run shots                         all shots
//   npm run shots -- session editor       only these (session, editor, agents-used, marketplaces, map-denied, mcp, handover, plugin-hunter, automation-hunter)
//
// SHOTS_SESSION  a phrase of the title of the listed session to open (default: the listed session with the most agents)
// SHOTS_AGENT    the agent to open in the editor (default: code-reviewer)
// SHOTS_ROOT     the scratch folder of the window and its fixture (default: D:/claude-scratch/demo)
// SHOTS_OUT      where the PNGs go (default: docs/images)
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Session, sleep } from './harness.mjs';
import { repoRoot } from './fixture.mjs';

const OUT = path.resolve(process.env.SHOTS_OUT || path.join(repoRoot, 'docs', 'images'));
const HEIGHT = 1000;
const HOME = os.homedir();
const wanted = process.argv.slice(2);
const want = name => !wanted.length || wanted.includes(name);

/** The owner's Dracula Theme copied read-only into the instance's extensions folder and registered there; without it the window
 *  falls back to Default Dark Modern without an error. */
function installDracula(ext) {
  const root = path.join(HOME, '.vscode', 'extensions');
  const dir = fs.readdirSync(root).find(d => d.startsWith('dracula-theme.theme-dracula-'));
  if (!dir) throw new Error('Dracula Theme is not installed in ~/.vscode/extensions');
  fs.cpSync(path.join(root, dir), path.join(ext, dir), { recursive: true });
  const version = dir.replace('dracula-theme.theme-dracula-', '');
  const entry = { identifier: { id: 'dracula-theme.theme-dracula' }, version, location: { $mid: 1, path: '/' + path.join(ext, dir).replaceAll('\\', '/'), scheme: 'file' }, relativeLocation: dir, metadata: { installedTimestamp: Date.now(), source: 'vsix', targetPlatform: 'undefined' } };
  fs.writeFileSync(path.join(ext, 'extensions.json'), JSON.stringify([entry]));
}

/** The test fixture's window (a scratch home with made-up repos, sessions and plugins, never the owner's own), in Dracula Theme Soft. */
class FixtureSession extends Session {
  settings(extra = {}) {
    installDracula(this.ext);
    super.settings({ 'workbench.colorTheme': 'Dracula Theme Soft', ...extra });
  }
}

const s = new FixtureSession({ root: process.env.SHOTS_ROOT || 'D:/claude-scratch/demo', port: Number(process.env.UI_PORT || 9512), livePid: process.pid });
s.waitMs = 30000;

/** The window sized so the page area (the webview right of its own nav column) is `width` CSS pixels wide, at 1x: the width of
 *  the image it replaces. */
async function frame(width, height) {
  let w = width + 320;
  let h = height ? height + 150 : 1400;
  for (let i = 0; i < 4; i++) {
    await s.page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(800);
    const main = await s.ev(D => {
      const r = D.querySelector('.main').getBoundingClientRect();
      return { width: Math.round(r.width), height: Math.round(r.height) };
    });
    if (main.width === width && (!height || main.height === height)) return;
    w += width - main.width;
    if (height) h += height - main.height;
  }
}

async function closeSideBar() {
  const open = await s.pageEv(() => !!document.querySelector('.part.sidebar')?.getClientRects().length);
  if (open) await s.chord('b', { ctrl: true });
  await sleep(600);
}

/** One PNG of the union of the visible matches of `selectors`, at most `maxHeight` CSS pixels tall. */
async function shoot(name, selectors, { width, height, maxHeight = HEIGHT, pad = 0, prepare } = {}) {
  await closeSideBar();
  await frame(width, height);
  // What the resize would undo (a focused chip's hover card, a scroll position) is set after it.
  if (prepare) await prepare();
  const box = await s.ev(
    (D, selectors, pad) => {
      const rects = selectors.flatMap(sel => [...D.querySelectorAll(sel)].filter(e => e.getClientRects().length).slice(0, 1).map(e => e.getBoundingClientRect()));
      if (!rects.length) return null;
      const f = D.defaultView.frameElement.getBoundingClientRect();
      const x = Math.min(...rects.map(r => r.left)), y = Math.min(...rects.map(r => r.top));
      const right = Math.max(...rects.map(r => r.right)), bottom = Math.max(...rects.map(r => r.bottom)) + pad;
      return { x: x + f.left, y: y + f.top, width: right - x, height: bottom - y };
    },
    selectors,
    pad
  );
  if (!box) return console.log(`skip ${name}: nothing matched ${selectors.join(', ')}`);
  const outer = await s.pageEv(() => {
    const f = [...document.querySelectorAll('iframe.webview')].find(e => e.getClientRects().length).getBoundingClientRect();
    return { x: f.left, y: f.top };
  });
  const clip = { x: box.x + outer.x, y: box.y + outer.y, width: box.width, height: Math.min(box.height, maxHeight), scale: 1 };
  const shot = await s.page.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: !prepare });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  // The next step clicks with real window coordinates, which an emulated size breaks.
  await s.page.send('Emulation.clearDeviceMetricsOverride');
  await sleep(600);
  console.log(`wrote ${path.relative(repoRoot, file)} (${Math.round(clip.width)} x ${Math.round(clip.height)})`);
}

const home = async () => {
  await s.mouse('.sidebar-head [aria-label="Overview"]', '');
  await s.waitFor(D => D.querySelector('.overview-tabs'));
};

async function sessionShots() {
  await home();
  await s.mouse('.overview-tabs .view-tab', 'Last sessions');
  await sleep(3000);
  // The listed session with the most agents (the Agents column), unless SHOTS_SESSION names one by a phrase of its title.
  const label = await s.ev((D, phrase) => {
    const rows = [...D.querySelectorAll('.main [role=row]')].filter(e => e.getClientRects().length && e.querySelector('.at-label') && !e.textContent.includes('\\'));
    const agents = r => Number(r.querySelectorAll('.at-fact')[2]?.textContent) || 0;
    const row = phrase ? rows.find(r => r.textContent.includes(phrase)) : rows.sort((a, b) => agents(b) - agents(a))[0];
    return row ? row.querySelector('.at-label').textContent.slice(0, 40) : null;
  }, process.env.SHOTS_SESSION || '');
  if (!label) return console.log('skip session: no session in the list');
  console.log(`session: "${label}"`);
  await s.mouse('.main [role=row]', label);
  await s.waitFor(D => D.querySelector('.cost-card') && D.querySelector('.kpis'));
  await s.mouse('.view-tabs .view-tab', 'Delegation map');
  await sleep(800);
  await s.ev(D => (D.querySelector('.main-body').scrollTop = 0));
  await sleep(300);
  // What it cost, who spent it, the four KPIs and the start of the Delegation map.
  await shoot('session-overview', ['.main-head', '.cost-card', '.kpis', '.recent'], { width: 1280, maxHeight: 1016, pad: 8 });
}

async function editorShot() {
  const name = process.env.SHOTS_AGENT || 'code-reviewer';
  if (!name) return console.log('skip editor: no global agent');
  console.log(`editor: ${name}`);
  await home();
  await s.mouse('.main .overview .tile', 'Agents');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.trim() === 'Agents');
  await s.mouse('.main [role=row]', name);
  await s.waitFor((D, n) => D.querySelector('.detail-head .dh-name')?.textContent.startsWith(n), name);
  await s.mouse('.main .dv-doc .dv-card-head button.link', 'Edit');
  await sleep(600);
  await shoot('feature-editor', ['.main'], { width: 1280, maxHeight: 812 });
}

// The hunters keep their cards in the owner's own history, so these two pages get the made-up weather and nameserver cards the
// shots always showed, sent to the page as the host would (nothing is read from or written to the owner's hunts).
const now = Date.now();
const weather = (kind, name, why, repoSame) => ({ kind, name, include: true, why, global: { path: `~/.claude/${kind}s/${name}`, replace: true }, repos: [{ repo: 'weather-app', path: `weather-app/.claude/${kind}s/${name}`, same: repoSame, replace: true }] });
const PLUGIN = {
  markets: [{ name: 'local-market', location: 'C:/demo/market', kind: 'directory', owned: true, categorized: false, categories: [] }],
  picked: 'local-market',
  catalog: ['forecast', 'radar', 'alerts', 'units', 'geocode', 'tiles'].map(n => ({ asset: weather('skill', n, '', false), description: n })).concat(['weather-reviewer', 'data-checker', 'map-helper'].map(n => ({ asset: weather('agent', n, '', false), description: n }))),
  proposals: [
    {
      id: 'ph-a', prompt: 'Search all weather related skills and agents of my harness and put them into one plugin.', created: now, name: 'weather-kit', category: '',
      description: 'Search all weather related skills and agents of my harness and put them into one plugin.',
      assets: [weather('skill', 'forecast', 'The forecast skill, with the copy in weather-app.', false), weather('agent', 'weather-reviewer', 'Reviews the data pipelines.', false)],
    },
  ],
  chat: [
    { role: 'owner', text: 'Search all weather related skills and agents of my harness and put them into one plugin.', at: now - 5000, card: 'ph-a' },
    { role: 'claude', text: 'I found the forecast skill and the weather-reviewer agent. Both exist globally and in weather-app, so I put them on the card as one plugin.', at: now - 4000, card: 'ph-a' },
  ],
  created: {},
};
const BROWSER = {
  procedures: ['registrar-records', 'registrar-nameservers', 'dns-check', 'cert-renew', 'invoice-export', 'portal-login', 'report-download', 'form-submit'].map(name => ({ name, keep: 'guided', how: 'a guided browser run with the saved click path' })),
  source: 'C:/demo/skills/browser-automations/SKILL.md',
  cards: [
    {
      id: 'bh-a', prompt: 'Develop the nameservers procedure', created: now, name: 'registrar-nameservers', goal: 'Point a domain at the hosting provider nameservers.', keep: 'guided', stage: 'prototype',
      steps: [
        { text: 'Sign in to the registrar admin page', manual: true },
        { text: 'Open the domain list and pick example.test', manual: false },
        { text: 'Open the nameserver settings', manual: false },
        { text: 'Replace both nameservers with the provider values', manual: false },
        { text: 'Confirm the change and wait for the success banner', manual: false },
      ],
    },
  ],
  chat: [
    { role: 'owner', text: 'Develop the nameservers procedure.', at: now - 5000, card: 'bh-a' },
    { role: 'claude', text: 'No API covers nameservers, so it stays a guided browser run. Sign-in is the one manual step.', at: now - 4000, card: 'bh-a' },
  ],
  created: {},
};

async function hunterShot(title, file, message, info, ready, size) {
  await home();
  await s.mouse('.hunt-cta button', title);
  await s.waitFor((D, t) => D.querySelector('.main-head h1')?.textContent.trim() === t, title);
  await sleep(1500);
  await s.ev((D, m) => D.defaultView.dispatchEvent(new MessageEvent('message', { data: m })), { type: message, info });
  await s.waitFor((D, r) => D.querySelector(r), ready);
  const tab = await s.ev(D => D.querySelector('.view-tab.active')?.textContent.trim() || '');
  if (!/^New hunt/.test(tab)) await s.mouse('.view-tabs .view-tab', 'New hunt');
  await sleep(800);
  await shoot(file, ['.main'], { ...size, maxHeight: size.height });
}

const openType = async (tile, title) => {
  await home();
  await s.mouse('.main .overview .tile', tile);
  await s.waitFor((D, t) => D.querySelector('.main-head h1')?.textContent.trim() === t, title || tile);
};

async function agentsUsedShot() {
  await openType('Agents');
  // Until the usage index exists the Used column says "not counted yet": the button builds it from the fixture's transcripts.
  if (await s.ev(D => !!D.querySelector('.main .count-usage'))) await s.mouse('.main .count-usage', '');
  await s.waitFor(D => !D.querySelector('.main .count-usage') && [...D.querySelectorAll('.main .at-row .at-fact')].some(c => /ago/.test(c.textContent)));
  await sleep(500);
  await shoot('agents-used', ['.main-head', '.kind-search', '.kind-results'], { width: 1280, maxHeight: 496 });
}

async function marketplacesShot() {
  // A marketplace on disk beside the fixture's hosted one, with one plugin installed behind its latest version.
  const claude = s.fixture.claude;
  const dir = path.join(s.root, 'local-market');
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'local-market', plugins: [{ name: 'docs-kit', source: './docs-kit', version: '0.3.0' }] }));
  const edit = (rel, change) => {
    const file = path.join(claude, 'plugins', rel);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(j);
    fs.writeFileSync(file, JSON.stringify(j, null, 2));
  };
  edit('known_marketplaces.json', j => (j['local-market'] = { source: { source: 'directory', path: dir }, installLocation: dir }));
  edit('installed_plugins.json', j => (j.plugins['docs-kit@local-market'] = [{ scope: 'user', installPath: path.join(dir, 'docs-kit'), version: '0.2.0' }]));
  await home();
  await s.mouse('.sidebar-head [aria-label="Refresh"]', '');
  await s.mouse('.sidebar-head [aria-label="Marketplaces"]', '');
  // The summary lists marketplaces only, so wait for the directory marketplace's row.
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.trim() === 'Marketplaces' && /local-market/.test(D.querySelector('.main-body')?.textContent || ''));
  await sleep(500);
  await shoot('marketplace-health', ['.main-head', '.main-body'], { width: 1280, maxHeight: 472 });
  // The hosted marketplace's own page: search, Installed only, Contains, Install and the source link.
  await s.mouse('.main-body .at-row:not(.at-head)', 'acme-market');
  await s.waitFor(D => D.querySelector('.main-head h1')?.textContent.trim() === 'acme-market' && /team-tools/.test(D.querySelector('.main-body')?.textContent || ''));
  await sleep(500);
  await shoot('marketplace-page', ['.main-head', '.main-body'], { width: 1280, maxHeight: 472 });
}

async function mapDeniedShot() {
  await home();
  await s.mouse('.overview-tabs .view-tab', 'Last sessions');
  await sleep(3000);
  const label = await s.ev((D, phrase) => {
    const rows = [...D.querySelectorAll('.main [role=row]')].filter(e => e.getClientRects().length && e.querySelector('.at-label'));
    const row = rows.find(r => r.textContent.includes(phrase));
    return row ? row.querySelector('.at-label').textContent.slice(0, 40) : null;
  }, process.env.SHOTS_SESSION || 'Add the checkout endpoint');
  if (!label) return console.log('skip map-denied: the checkout session is not listed');
  await s.mouse('.main [role=row]', label);
  await s.waitFor(D => D.querySelector('.cost-card') && D.querySelector('.kpis'));
  // The session's own events (a mod's log) are read after the page opens: read the session again so they are in.
  await sleep(4000);
  await s.mouse('.main-head .cmd-bar button', 'Reload');
  await s.waitFor(D => D.querySelector('.cost-card') && D.querySelector('.kpis'));
  await s.mouse('.view-tabs .view-tab', 'Delegation map');
  await s.waitFor(D => D.querySelector('.dg-modes [data-mode="timeline"]'));
  await s.ev(D => D.querySelector('.dg-modes [data-mode="timeline"]').click());
  await s.waitFor(D => D.querySelector('[data-toggle="mods"]'));
  if (!(await s.ev(D => D.querySelector('[data-toggle="mods"]').getAttribute('aria-pressed') === 'true'))) await s.ev(D => D.querySelector('[data-toggle="mods"]').click());
  await s.waitFor(D => D.querySelector('.dg-stop')).catch(async e => {
    throw new Error(`${e.message} :: marks=${await s.ev(D => [...D.querySelectorAll('.dg-mark, .dg-chip')].map(m => m.className).join('|'))} mods=${await s.ev(D => D.querySelector('[data-toggle="mods"]')?.outerHTML.slice(0, 160))}`);
  });
  const prepare = async () => {
    await s.ev(D => D.querySelector('.dg-bar').scrollIntoView({ block: 'start' }));
    await sleep(500);
    await s.ev(D => D.querySelector('.dg-stop').focus());
    await s.waitFor(D => D.querySelector('.hc'));
    await sleep(500);
  };
  await shoot('feature-map-denied', ['.main', '.hc'], { width: 1280, maxHeight: 900, prepare });
}

// A made-up MCP server over HTTP: it answers like a real one once a Bearer token is sent, and says 401 with the OAuth discovery
// documents otherwise, so its page shows the OAuth and Key rows of the AUTH group, the Tools table and the Prompts and Skills tabs.
async function mcpFixture(requireToken) {
  let base = '';
  const methods = {
    initialize: () => ({ protocolVersion: '2025-06-18', capabilities: { tools: {}, prompts: {}, extensions: { 'io.modelcontextprotocol/skills': {} } }, serverInfo: { name: 'billing-mcp', version: '1.0.0' } }),
    'tools/list': () => ({ tools: [['book_invoice', 'Books an invoice and returns its number.'], ['list_inbox', 'Lists the documents waiting in the inbox.'], ['match_payment', 'Matches a bank payment to an open invoice.'], ['close_month', 'Closes the month and writes the summary.'], ['export_report', 'Exports a report as a PDF.']].map(([name, description]) => ({ name, description })) }),
    'prompts/list': () => ({ prompts: [{ name: 'monthly-close', description: 'Walk through the month end.', arguments: [{ name: 'month', required: true }, { name: 'currency' }] }] }),
    'skills/list': () => ({ skills: [{ uri: 'skill://book-inbox-invoices/SKILL.md', frontmatter: { name: 'book-inbox-invoices', description: 'Books the invoices of the inbox.' }, resources: [] }] }),
  };
  const server = http.createServer((q, r) => {
    const send = (code, body, headers = {}) => {
      r.writeHead(code, { 'content-type': 'application/json', ...headers });
      r.end(JSON.stringify(body));
    };
    if (q.url.startsWith('/.well-known/oauth-protected-resource')) return send(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['mcp.access'] });
    if (q.url.startsWith('/.well-known/oauth-authorization-server')) return send(200, { authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register` });
    let body = '';
    q.on('data', c => (body += c));
    q.on('end', () => {
      if (requireToken || !/^Bearer /.test(q.headers.authorization || '')) return send(401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
      const msg = JSON.parse(body || '{}');
      if (msg.id === undefined) return r.writeHead(202).end();
      send(200, { jsonrpc: '2.0', id: msg.id, result: (methods[msg.method] || (() => ({})))(msg.params) });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return { server, url: `${base}/mcp` };
}

async function mcpShots() {
  const signedIn = await mcpFixture(false);
  const signedOut = await mcpFixture(true);
  const file = path.join(s.fixture.home, '.claude.json');
  const before = fs.readFileSync(file, 'utf8');
  try {
    const j = JSON.parse(before);
    j.mcpServers['billing-mcp'] = { type: 'http', url: signedIn.url, headers: { 'X-Api-Key': '${BILLING_API_KEY}' } };
    j.mcpServers['reports-mcp'] = { type: 'http', url: signedOut.url };
    fs.writeFileSync(file, JSON.stringify(j));
    fs.writeFileSync(path.join(s.fixture.claude, '.credentials.json'), JSON.stringify({ mcpOAuth: { billing: { serverName: 'billing-mcp', serverUrl: signedIn.url, accessToken: 'fixture-token' } } }));
    await s.mouse('.sidebar-head [aria-label="Refresh"]', '');
    await openType('MCP Servers');
    await s.mouse('.main [role=row]', 'reports-mcp');
    await s.waitFor(D => [...D.querySelectorAll('.main .dv-fact .k')].some(k => k.textContent.trim() === 'OAuth'));
    await sleep(500);
    await shoot('mcp-sign-in', ['.main-head', '.main-body'], { width: 1280, maxHeight: 424 });
    await openType('MCP Servers');
    await s.mouse('.main [role=row]', 'billing-mcp');
    await s.waitFor(D => [...D.querySelectorAll('.main .view-tab')].some(t => /^Skills/.test(t.textContent.trim())) && [...D.querySelectorAll('.main .dv-fact .k')].some(k => k.textContent.trim() === 'Key'));
    await s.mouse('.main .view-tab', 'Tools');
    await s.waitFor(D => /book_invoice/.test(D.querySelector('.main .dv-panel')?.textContent || ''));
    await sleep(500);
    await shoot('mcp-server-tools', ['.main-head', '.main-body'], { width: 1280, maxHeight: 580 });
    await s.mouse('.main .view-tab', 'Skills');
    await s.waitFor(D => /book-inbox-invoices/.test(D.querySelector('.main .dv-panel')?.textContent || ''));
    await sleep(500);
    await shoot('mcp-server-auth', ['.main-head', '.main-body'], { width: 1280, maxHeight: 460 });
  } finally {
    fs.writeFileSync(file, before);
    signedIn.server.close();
    signedOut.server.close();
  }
}

// The desktop app's data is the synthetic test/fixtures/cowork-desktop, Downloads a scratch folder and the sessions API a loopback server.
const handoverSetup = async () => {
  const PORT = Number(process.env.CHATS_API_PORT || 9646);
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [{ id: 'cse_fixture1', title: 'Fixture cloud session', status: 'idle', user_message_count: 7, updated_at: new Date(Date.now() - 36e5).toISOString() }] }));
  });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  process.env.CLAUDE_HARNESS_SESSIONS_URL = `http://127.0.0.1:${PORT}/v1/code/sessions`;
  const data = path.join(s.root, 'cowork-desktop-data');
  fs.rmSync(data, { recursive: true, force: true });
  fs.cpSync(path.join(repoRoot, 'test', 'fixtures', 'cowork-desktop'), data, { recursive: true });
  process.env.CLAUDE_HARNESS_LOCALAPPDATA = data;
  const downloads = path.join(s.root, 'downloads');
  fs.rmSync(downloads, { recursive: true, force: true });
  fs.mkdirSync(downloads, { recursive: true });
  fs.writeFileSync(path.join(downloads, 'fixture-notes.md'), '# Fixture notes\n');
  process.env.CLAUDE_HARNESS_DOWNLOADS = downloads;
  return server;
};

async function handoverShot() {
  fs.writeFileSync(path.join(s.fixture.claude, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'synthetic-token', expiresAt: Date.now() + 3600_000 } }));
  await home();
  await s.mouse('.hunt-cta button', 'Cowork Handover');
  await s.waitFor(D => /Fixture research chat/.test(D.querySelector('.hv-inbox')?.innerText || ''));
  await s.mouse('.main .cmd-bar button', 'Reload');
  await s.waitFor(D => /Fixture cloud session/.test(D.querySelector('.hv-inbox')?.innerText || ''));
  await s.mouse('.hv-group .at-row', 'Fixture research chat');
  await s.waitFor(D => D.querySelector('.hv-source-title')?.textContent === 'Fixture research chat');
  await s.ev(D => {
    D.defaultView.postMessage({ type: 'handoverSeed', seed: { title: 'Fixture research chat', source: 'chat', snapshot: 'You: Please research the fixture topic.', files: [{ name: 'outputs/report.md', file: 'x', include: true, missing: false }, { name: 'outputs/old-chart.png', file: 'gone', include: true, missing: true }, { name: 'uploads/fixture-brief.txt', file: 'y', include: false, missing: false }] } }, '*');
  });
  await s.waitFor(D => D.querySelector('.hv-file.missing'));
  const set = (sel, value) => s.ev((D, sel, value) => { const i = D.querySelector(sel); i.value = value; i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, value);
  await set('.hv-task', 'Finish the fixture report.');
  await s.ev(D => {
    for (const [k, v] of [['Rules the chat set', 'Every draft image is used'], ['What exists', 'report.md'], ['Still to write', 'The summary']]) {
      const f = [...D.querySelectorAll('.hv-field')].find(x => x.querySelector('.hv-label')?.textContent === k);
      f.querySelector('textarea').value = v;
      f.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true }));
    }
    D.querySelector('.hv-state').open = true;
  });
  await sleep(500);
  await shoot('cowork-handover', ['.main'], { width: 1142, height: 811, maxHeight: 811 });
}

let handoverServer;
try {
  if (want('handover')) handoverServer = await handoverSetup();
  await s.start();
  await s.openPanel();
  await s.waitFor(D => D.querySelector('.overview-tabs'));
  const bg = await s.ev(D => getComputedStyle(D.documentElement).getPropertyValue('--vscode-editor-background').trim().toLowerCase());
  if (bg !== '#282a36') throw new Error(`The window is not in Dracula Theme Soft (editor background ${bg || 'unset'})`);
  if (want('session')) await sessionShots();
  if (want('editor')) await editorShot();
  if (want('agents-used')) await agentsUsedShot();
  if (want('marketplaces')) await marketplacesShot();
  if (want('map-denied')) await mapDeniedShot();
  if (want('mcp')) await mcpShots();
  if (want('handover')) await handoverShot();
  if (want('plugin-hunter')) await hunterShot('Plugin Hunter', 'plugin-hunter', 'hunt', PLUGIN, '.hunt-split .hunt-card', { width: 906, height: 712 });
  if (want('automation-hunter')) await hunterShot('Automation Hunter', 'browser-automation-hunter', 'browserHunt', BROWSER, '.bh-page .hunt-card .bh-step', { width: 1342, height: 811 });
} catch (e) {
  console.error(`shots failed: ${e.message}`);
  process.exitCode = 1;
} finally {
  s.stop();
  handoverServer?.close();
}
