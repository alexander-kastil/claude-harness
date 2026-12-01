import * as assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { TokenStore, bearerFor, discover, oauthState, signIn, signOut, varRefs } from '../../src/mcp-auth';
import { sessionToolsOf, toolPrefix, toolsInTranscript } from '../../src/mcp-session-tools';

const memoryStore = (): TokenStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: async k => data.get(k), store: async (k, v) => void data.set(k, v), delete: async k => void data.delete(k) };
};

test('${VAR} references are found by name, and a default means it is not missing', () => {
  assert.deepEqual(varRefs('{"X-Api-Key":"${VOUCHERS_MCP_KEY}","a":"${TOKEN_B}x","c":"${WITH_DEFAULT:-none}"}'), ['VOUCHERS_MCP_KEY', 'TOKEN_B']);
  assert.deepEqual(varRefs('no variables here, $HOME and {BRACES}'), []);
});

// A fake authorization server and MCP server in one: discovery, dynamic registration, PKCE S256, the token endpoint and refresh.
async function fakeServer() {
  const seen = { registered: 0, refreshed: 0 };
  let challenge = '';
  let redirect = '';
  let refreshOk = true;
  let base = '';
  const server = http.createServer((q, r) => {
    const url = new URL(q.url ?? '/', base);
    const send = (code: number, body: unknown, headers: Record<string, string> = {}) => (r.writeHead(code, { 'content-type': 'application/json', ...headers }), r.end(JSON.stringify(body)));
    let body = '';
    q.on('data', c => (body += c));
    q.on('end', () => {
      if (url.pathname === '/.well-known/oauth-protected-resource') return send(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['mcp.access', 'offline_access'] });
      if (url.pathname === '/.well-known/oauth-authorization-server') return send(200, { authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register`, code_challenge_methods_supported: ['S256'] });
      if (url.pathname === '/oauth/register') {
        seen.registered++;
        const reg = JSON.parse(body) as { token_endpoint_auth_method: string; redirect_uris: string[] };
        assert.equal(reg.token_endpoint_auth_method, 'none');
        redirect = reg.redirect_uris[0];
        return send(201, { client_id: 'client-1' });
      }
      if (url.pathname === '/oauth/token') {
        const form = new URLSearchParams(body);
        if (form.get('grant_type') === 'authorization_code') {
          const ok = form.get('client_id') === 'client-1' && crypto.createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === challenge && form.get('code') === 'the-code';
          return ok ? send(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 }) : send(400, { error: 'invalid_grant' });
        }
        seen.refreshed++;
        return refreshOk && form.get('refresh_token') === 'refresh-1' ? send(200, { access_token: 'access-2', expires_in: 3600 }) : send(400, { error: 'invalid_grant' });
      }
      send(401, {}, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
    });
  });
  await new Promise<void>(res => server.listen(0, '127.0.0.1', res));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { base, seen, server, setRefreshOk: (v: boolean) => (refreshOk = v), onAuthorize: (u: string) => { const a = new URL(u); challenge = a.searchParams.get('code_challenge') ?? ''; assert.equal(a.searchParams.get('code_challenge_method'), 'S256'); return { redirect: a.searchParams.get('redirect_uri') ?? redirect, state: a.searchParams.get('state') ?? '' }; } };
}

test('OAuth: discovery, registration of a public client, PKCE sign-in, the stored bearer, its refresh and sign-out', async () => {
  const fake = await fakeServer();
  const store = memoryStore();
  try {
    const meta = await discover(`${fake.base}/mcp`, `Bearer resource_metadata="${fake.base}/.well-known/oauth-protected-resource"`);
    assert.ok(meta?.registration_endpoint, 'the server registers clients');
    assert.deepEqual(meta?.scopes, ['mcp.access', 'offline_access']);
    assert.equal(await oauthState(`${fake.base}/mcp`, store), 'signed-out');
    await signIn(`${fake.base}/mcp`, meta!, store, async url => {
      const { redirect, state } = fake.onAuthorize(url);
      await fetch(`${redirect}?code=the-code&state=${state}`);
    });
    assert.equal(fake.seen.registered, 1);
    assert.equal(await bearerFor(`${fake.base}/mcp`, store), 'access-1');
    assert.equal(await oauthState(`${fake.base}/mcp`, store), 'signed-in');
    // The access token runs out: the refresh token gets a new one.
    const key = [...store.data.keys()][0];
    store.data.set(key, JSON.stringify({ ...JSON.parse(store.data.get(key)!), expiresAt: Date.now() - 1000 }));
    assert.equal(await bearerFor(`${fake.base}/mcp`, store), 'access-2');
    assert.equal(fake.seen.refreshed, 1);
    // The refresh fails: no bearer, and the state says the sign-in expired.
    fake.setRefreshOk(false);
    store.data.set(key, JSON.stringify({ ...JSON.parse(store.data.get(key)!), expiresAt: Date.now() - 1000 }));
    assert.equal(await bearerFor(`${fake.base}/mcp`, store), undefined);
    assert.equal(await oauthState(`${fake.base}/mcp`, store), 'expired');
    await signOut(`${fake.base}/mcp`, store);
    assert.equal(await oauthState(`${fake.base}/mcp`, store), 'signed-out');
  } finally {
    fake.server.close();
  }
});

test('OAuth is found without a 401: the path variant of the well-known name, then the root', async () => {
  let base = '';
  const server = http.createServer((q, r) => {
    const send = (body: unknown) => (r.writeHead(200, { 'content-type': 'application/json' }), r.end(JSON.stringify(body)));
    if (q.url === '/.well-known/oauth-protected-resource/mcp') return send({ resource: `${base}/mcp`, authorization_servers: [base] });
    if (q.url === '/.well-known/oauth-authorization-server') return send({ authorization_endpoint: `${base}/a`, token_endpoint: `${base}/t`, registration_endpoint: `${base}/r` });
    r.writeHead(404).end();
  });
  await new Promise<void>(res => server.listen(0, '127.0.0.1', res));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const meta = await discover(`${base}/mcp`);
    assert.equal(meta?.registration_endpoint, `${base}/r`);
  } finally {
    server.close();
  }
});

test('a server without a protected resource has no OAuth to discover', async () => {
  const server = http.createServer((q, r) => (r.writeHead(404), r.end()));
  await new Promise<void>(res => server.listen(0, '127.0.0.1', res));
  try {
    assert.equal(await discover(`http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`), undefined);
  } finally {
    server.close();
  }
});

test('session records: the tools of a server come from the newest transcript that listed them, with their descriptions', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-sess-'));
  try {
    const dir = path.join(root, 'proj');
    fs.mkdirSync(dir);
    const rec = (names: string[], removed: string[], defs: object[], at: string) => JSON.stringify({ type: 'attachment', timestamp: at, attachment: { type: 'deferred_tools_delta', addedNames: names, removedNames: removed, surfacedDefinitions: defs } }) + '\n';
    const older = path.join(dir, 'old.jsonl');
    const newer = path.join(dir, 'new.jsonl');
    fs.writeFileSync(older, rec(['mcp__claude_ai_Vouchers_AI__old_tool'], [], [], '2026-10-01T10:00:00.000Z'));
    fs.writeFileSync(newer, 'not json\n' + rec(['mcp__claude_ai_Vouchers_AI__list_vouchers', 'mcp__claude_ai_Vouchers_AI__gone', 'mcp__other__x'], [], [{ name: 'mcp__claude_ai_Vouchers_AI__list_vouchers', definition: { description: ' Lists vouchers. ' } }], '2026-12-01T10:00:00.000Z') + rec([], ['mcp__claude_ai_Vouchers_AI__gone'], [], '2026-12-01T10:05:00.000Z'));
    fs.utimesSync(older, new Date('2026-10-01'), new Date('2026-10-01'));
    assert.equal(toolPrefix('claude.ai Vouchers AI'), 'mcp__claude_ai_Vouchers_AI__');
    assert.equal(toolPrefix('vouchers-ai'), 'mcp__vouchers-ai__');
    const found = sessionToolsOf('claude.ai Vouchers AI', root);
    assert.deepEqual(found?.tools, [{ name: 'list_vouchers', description: 'Lists vouchers.' }]);
    assert.equal(found?.session, 'new');
    assert.equal(sessionToolsOf('vouchers-ai', root), undefined, 'a server no session listed has none');
    assert.equal(toolsInTranscript(older, 'mcp__other__'), undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
