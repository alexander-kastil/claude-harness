// How the panel connects to an MCP server that wants credentials: the ${VAR} names its config references (a key kept in a Windows user
// variable), and MCP's OAuth 2.1 sign-in (discovery, dynamic client registration, PKCE S256, a loopback callback) with the client id and
// tokens in the host's secret store. Nothing here logs a key or a token.
import * as crypto from 'crypto';
import { execFile } from 'child_process';
import * as http from 'http';

export interface TokenStore {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
}

// ---- Keys in environment variables

/** The variable names a text references as ${NAME}; a ${NAME:-default} has its default and is not missing. */
export const varRefs = (text: string): string[] => [...new Set([...text.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_]|:-)[^}]*\}/g)].map(m => m[1]))];

const regQuery = (hive: string, name: string) =>
  new Promise<boolean>(resolve => execFile('reg', ['query', hive, '/v', name], { windowsHide: true }, err => resolve(!err)));

/** Whether a variable is set for this process or, on Windows, for the user or the machine. */
export async function isVarSet(name: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (env[name]) return true;
  if (process.platform !== 'win32') return false;
  return (await regQuery('HKCU\\Environment', name)) || (await regQuery('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', name));
}

/** Stores a Windows user environment variable; the value travels in the child's environment, never on its command line. */
export function setUserVar(name: string, value: string): Promise<void> {
  if (process.platform !== 'win32') return Promise.reject(new Error('A user variable is set on Windows only.'));
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return Promise.reject(new Error('Not a variable name.'));
  return new Promise((resolve, reject) =>
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::SetEnvironmentVariable($env:HX_NAME, $env:HX_VALUE, 'User')"], { windowsHide: true, env: { ...process.env, HX_NAME: name, HX_VALUE: value } }, err => (err ? reject(new Error('Could not set the variable.')) : resolve()))
  );
}

// ---- OAuth

export interface OAuthMeta {
  resource: string;
  authServer: string;
  scopes: string[];
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
}

interface Saved {
  clientId: string;
  access?: string;
  refresh?: string;
  expiresAt?: number;
  tokenEndpoint: string;
  scope?: string;
}

const keyOf = (url: string) => `mcp-oauth:${url}`;
const json = async (url: string): Promise<Record<string, unknown> | undefined> => {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    return res.ok ? ((await res.json()) as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** The authorization server a 401 points to (protected resource metadata), with its endpoints; undefined when the server has no OAuth to offer. */
export async function discover(mcpUrl: string, wwwAuthenticate?: string): Promise<OAuthMeta | undefined> {
  // The metadata a 401 points to, else the path variant (RFC 9728: the well-known name between host and path), else the one at the root.
  const fromHeader = /resource_metadata="([^"]+)"/.exec(wwwAuthenticate ?? '')?.[1];
  const at = new URL(mcpUrl);
  const candidates = [fromHeader, at.pathname.length > 1 ? new URL(`/.well-known/oauth-protected-resource${at.pathname}`, mcpUrl).toString() : undefined, new URL('/.well-known/oauth-protected-resource', mcpUrl).toString()].filter((c): c is string => !!c);
  let prm: { resource?: string; authorization_servers?: string[]; scopes_supported?: string[] } | undefined;
  for (const c of candidates) {
    prm = (await json(c)) as typeof prm;
    if (prm?.authorization_servers?.[0]) break;
  }
  const authServer = prm?.authorization_servers?.[0];
  if (!authServer) return undefined;
  const meta = (await json(`${authServer.replace(/\/$/, '')}/.well-known/oauth-authorization-server`)) as Partial<OAuthMeta> | undefined;
  if (!meta?.authorization_endpoint || !meta.token_endpoint) return undefined;
  return { resource: prm?.resource ?? mcpUrl, authServer, scopes: prm?.scopes_supported ?? [], authorization_endpoint: meta.authorization_endpoint, token_endpoint: meta.token_endpoint, registration_endpoint: meta.registration_endpoint };
}

export const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

async function postForm(url: string, body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(15000) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof data.error === 'string' ? `The server refused: ${data.error}.` : `The server answered ${res.status}.`);
  return data;
}

/** Dynamic client registration of a public client (token auth none). */
export async function register(meta: OAuthMeta, redirectUri: string): Promise<string> {
  if (!meta.registration_endpoint) throw new Error('The server does not register clients.');
  const res = await fetch(meta.registration_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ client_name: 'Claude Harness', redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await res.json().catch(() => ({}))) as { client_id?: string };
  if (!res.ok || !data.client_id) throw new Error('The server did not register the client.');
  return data.client_id;
}

const toSaved = (data: Record<string, unknown>, prev: Saved): Saved => ({
  ...prev,
  access: String(data.access_token ?? ''),
  refresh: typeof data.refresh_token === 'string' ? data.refresh_token : prev.refresh,
  expiresAt: typeof data.expires_in === 'number' ? Date.now() + data.expires_in * 1000 : undefined,
});

/** The browser sign-in: registers a client, opens the authorize URL, catches the callback on 127.0.0.1 and keeps the tokens in the store. */
export async function signIn(mcpUrl: string, meta: OAuthMeta, store: TokenStore, openBrowser: (url: string) => PromiseLike<unknown>, timeoutMs = 180000): Promise<void> {
  const state = crypto.randomBytes(16).toString('base64url');
  const { verifier, challenge } = pkce();
  const server = http.createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as { port: number }).port}/callback`;
  try {
    const clientId = await register(meta, redirectUri);
    const scope = meta.scopes.join(' ');
    const url = new URL(meta.authorization_endpoint);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256', state, resource: meta.resource, ...(scope ? { scope } : {}) })) url.searchParams.set(k, v);
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The sign-in was not finished in time.')), timeoutMs);
      server.on('request', (req, res) => {
        const q = new URL(req.url ?? '/', redirectUri).searchParams;
        res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Signed in. You can close this tab.</p>');
        if (q.get('state') !== state) return;
        clearTimeout(timer);
        const got = q.get('code');
        got ? resolve(got) : reject(new Error('The server did not return a code.'));
      });
      void openBrowser(url.toString());
    });
    const data = await postForm(meta.token_endpoint, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier, resource: meta.resource });
    if (!data.access_token) throw new Error('The server returned no token.');
    await store.store(keyOf(mcpUrl), JSON.stringify(toSaved(data, { clientId, tokenEndpoint: meta.token_endpoint, scope })));
  } finally {
    server.close();
  }
}

const read = async (store: TokenStore, url: string): Promise<Saved | undefined> => {
  try {
    const raw = await store.get(keyOf(url));
    return raw ? (JSON.parse(raw) as Saved) : undefined;
  } catch {
    return undefined;
  }
};

/** The bearer token for a server: the stored one, refreshed when it ran out; undefined when there is none or the refresh failed. */
export async function bearerFor(mcpUrl: string, store: TokenStore): Promise<string | undefined> {
  const saved = await read(store, mcpUrl);
  if (!saved?.access) return undefined;
  if (!saved.expiresAt || saved.expiresAt - 30000 > Date.now()) return saved.access;
  if (!saved.refresh) return undefined;
  try {
    const data = await postForm(saved.tokenEndpoint, { grant_type: 'refresh_token', refresh_token: saved.refresh, client_id: saved.clientId });
    if (!data.access_token) return undefined;
    const next = toSaved(data, saved);
    await store.store(keyOf(mcpUrl), JSON.stringify(next));
    return next.access;
  } catch {
    await store.store(keyOf(mcpUrl), JSON.stringify({ ...saved, access: undefined, expiresAt: undefined }));
    return undefined;
  }
}

export type OAuthState = 'signed-in' | 'expired' | 'signed-out';

/** Whether the store holds a usable sign-in for the server. */
export async function oauthState(mcpUrl: string, store: TokenStore): Promise<OAuthState> {
  const saved = await read(store, mcpUrl);
  if (!saved) return 'signed-out';
  return (await bearerFor(mcpUrl, store)) ? 'signed-in' : 'expired';
}

export const signOut = (mcpUrl: string, store: TokenStore) => store.delete(keyOf(mcpUrl));
