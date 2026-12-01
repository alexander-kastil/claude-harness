import { ChildProcess, execFile, spawn } from 'child_process';

export interface McpInfo {
  server?: string;
  version?: string;
  instructions?: string;
  tools?: { name: string; description: string }[];
  /** `prompts/list`, asked only when the server declares the prompts capability. */
  prompts?: McpPrompt[];
  /** `skills/list` of the MCP Skills extension (SEP-2640), asked only when the server declares `io.modelcontextprotocol/skills`. */
  skills?: McpSkill[];
  /** Whether the server uses elicitation. MCP has no server-side declaration of it, so this is `unknown` until a signal exists. */
  elicitation?: { state: 'supported' | 'unsupported' | 'unknown'; source: string };
  /** The tools of a server the panel cannot ask, from Claude Code's own session records, and where they came from. */
  sessionTools?: { name: string; description: string }[];
  sessionFrom?: string;
  /** What the server wants for a sign-in; the host fills it after the probe, never the probe itself. */
  auth?: McpAuth;
  /** The WWW-Authenticate header of a 401, for the OAuth discovery. */
  wwwAuthenticate?: string;
  error?: string;
  signIn?: boolean;
}

export interface McpAuth {
  /** The ${VAR} names the config references and whether each is set (a key's value is never here). */
  keys: { name: string; set: boolean }[];
  /** OAuth, when a 401 pointed at an authorization server that registers clients, or a sign-in is stored. */
  oauth?: { host: string; state: 'signed-in' | 'expired' | 'signed-out'; registrable: boolean };
  /** A claude.ai connector: the sign-in is claude.ai's. */
  managed?: boolean;
}

export interface McpPrompt {
  name: string;
  description: string;
  arguments: { name: string; required: boolean }[];
}

export interface McpSkill {
  /** Set by the host: the id the skill's own page opens by. */
  id?: string;
  name: string;
  description: string;
  uri: string;
  /** The skill's files, relative to its folder, from the manifest of `skills/list`; none for a dynamic skill. */
  resources?: string[];
}

type Rpc = { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
type Caller = (method: string, params: object) => Promise<Rpc | undefined>;

export const SKILLS_EXTENSION = 'io.modelcontextprotocol/skills';

// Elicitation is a client capability (the client declares `elicitation`, the server sends `elicitation/create` mid-call), and the
// server's `initialize` result has no field for it in spec 2025-11-25. Nothing reliable is read from a server, so the answer is unknown.
export const ELICITATION_UNKNOWN = { state: 'unknown' as const, source: 'MCP has no server-side declaration of elicitation: the client declares it and the server sends elicitation/create during a call, so a listing cannot tell.' };
const MAX_PAGES = 20;

async function listAll(call: Caller, method: string, key: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await call(method, cursor ? { cursor } : {});
    const items = res?.result?.[key];
    if (!Array.isArray(items)) break;
    out.push(...(items as Record<string, unknown>[]));
    cursor = typeof res?.result?.nextCursor === 'string' && res.result.nextCursor ? (res.result.nextCursor as string) : undefined;
    if (!cursor) break;
  }
  return out;
}

/** Tools, then the prompts and skills the server declared in its `initialize` result; a failed optional list leaves its tab out. */
export async function describeServer(init: Rpc, call: Caller): Promise<McpInfo> {
  const serverInfo = (init.result?.serverInfo ?? {}) as { name?: string; version?: string };
  const caps = (init.result?.capabilities ?? {}) as { prompts?: unknown; extensions?: Record<string, unknown> };
  const tools = ((await listAll(call, 'tools/list', 'tools')) as { name: string; description?: string }[]).map(t => ({ name: t.name, description: (t.description ?? '').trim() }));
  let prompts: McpPrompt[] | undefined;
  if (caps.prompts) {
    try {
      prompts = ((await listAll(call, 'prompts/list', 'prompts')) as { name: string; description?: string; arguments?: { name: string; required?: boolean }[] }[]).map(p => ({
        name: p.name,
        description: (p.description ?? '').trim(),
        arguments: (p.arguments ?? []).map(x => ({ name: x.name, required: !!x.required })),
      }));
    } catch {
      prompts = undefined;
    }
  }
  let skills: McpSkill[] | undefined;
  if (caps.extensions && SKILLS_EXTENSION in caps.extensions) {
    try {
      skills = ((await listAll(call, 'skills/list', 'skills')) as { uri?: string; frontmatter?: { name?: string; description?: string }; resources?: { uri?: string }[] | string }[]).map(s => {
        const uri = String(s.uri ?? '');
        const base = uri.slice(0, uri.lastIndexOf('/') + 1);
        const resources = Array.isArray(s.resources) ? s.resources.map(r => String(r.uri ?? '')).filter(u => u.startsWith(base)).map(u => u.slice(base.length)) : undefined;
        return { name: String(s.frontmatter?.name ?? ''), description: String(s.frontmatter?.description ?? '').trim(), uri, resources };
      });
    } catch {
      skills = undefined;
    }
  }
  return { server: serverInfo.name, version: serverInfo.version, instructions: typeof init.result?.instructions === 'string' ? init.result.instructions : undefined, tools, prompts, skills, elicitation: ELICITATION_UNKNOWN };
}

function readRpc(text: string, contentType: string, id: number): Rpc | undefined {
  const messages = contentType.includes('text/event-stream')
    ? text
        .split(/\r?\n/)
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).trim())
    : [text];
  for (const m of messages) {
    try {
      const parsed = JSON.parse(m) as Rpc | Rpc[];
      const found = (Array.isArray(parsed) ? parsed : [parsed]).find(r => r.id === id);
      if (found) return found;
    } catch {
      // not json
    }
  }
  return undefined;
}

/** One MCP session over HTTP: `post` sends a message and, with an id, returns its answer. */
function httpSession(url: string, headers: Record<string, string>) {
  let session: string | undefined;
  const post = async (body: object, id?: number) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers, ...(session ? { 'mcp-session-id': session } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Needs sign-in.'), { signIn: true, www: res.headers.get('www-authenticate') ?? undefined });
    if (!res.ok) throw new Error(`The server answered ${res.status} ${res.statusText}.`);
    session = res.headers.get('mcp-session-id') ?? session;
    return id === undefined ? undefined : readRpc(await res.text(), res.headers.get('content-type') ?? '', id);
  };
  const open = async () => {
    const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-harness', version: '1' } } }, 1);
    if (!init?.result) throw new Error(init?.error?.message ?? 'No answer to initialize.');
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => undefined);
    return init;
  };
  return { post, open };
}

/** The text of one resource of a server (a skill's SKILL.md), read with the same connection and headers the probe uses. */
export async function readResource(url: string, headers: Record<string, string>, uri: string): Promise<string> {
  const { post, open } = httpSession(url, headers);
  await open();
  const res = await post({ jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri } }, 2);
  const contents = (res?.result?.contents ?? []) as { text?: string }[];
  if (typeof contents[0]?.text !== 'string') throw new Error(res?.error?.message ?? 'The server returned no text for it.');
  return contents[0].text;
}

export async function probeHttp(url: string, headers: Record<string, string> = {}): Promise<McpInfo> {
  const { post, open } = httpSession(url, headers);
  try {
    const init = await open();
    let next = 1;
    return await describeServer(init, (method, params) => {
      const id = ++next;
      return post({ jsonrpc: '2.0', id, method, params }, id);
    });
  } catch (e) {
    return { error: (e as Error).name === 'TimeoutError' ? 'The server did not answer within 10 seconds.' : (e as Error).message, signIn: (e as { signIn?: boolean }).signIn, wwwAuthenticate: (e as { www?: string }).www };
  }
}

export interface StdioConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export const expand = (text: string, env: NodeJS.ProcessEnv) => text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_m, name: string, fallback?: string) => env[name] ?? fallback ?? '');
const quote = (arg: string) => (/^[\w@%+=:,./\-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`);

export function probeStdio(config: StdioConfig, cwd: string, timeoutMs = 60000): Promise<McpInfo> {
  const env = { ...process.env, ...Object.fromEntries(Object.entries(config.env ?? {}).map(([k, v]) => [k, expand(String(v), process.env)])) };
  const command = expand(config.command, env);
  const args = (config.args ?? []).map(a => expand(String(a), env));
  const windows = process.platform === 'win32';
  return new Promise(resolve => {
    let child: ChildProcess;
    try {
      child = windows ? spawn([command, ...args].map(quote).join(' '), { cwd, env, shell: true, windowsHide: true }) : spawn(command, args, { cwd, env, windowsHide: true });
    } catch (e) {
      resolve({ error: `Could not start it: ${(e as Error).message}` });
      return;
    }
    const waiting = new Map<number, (r: Rpc) => void>();
    let buffer = '';
    let stderr = '';
    let done = false;
    const finish = (info: McpInfo) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (windows && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined);
      else child.kill();
      resolve(info);
    };
    const timer = setTimeout(() => finish({ error: `The server did not answer within ${timeoutMs / 1000} seconds.` }), timeoutMs);
    const send = (body: object) => child.stdin?.write(`${JSON.stringify(body)}\n`);
    const call = (id: number, method: string, params: object) =>
      new Promise<Rpc>(res => {
        waiting.set(id, res);
        send({ jsonrpc: '2.0', id, method, params });
      });
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        try {
          const msg = JSON.parse(line) as Rpc;
          if (typeof msg.id === 'number' && waiting.has(msg.id)) waiting.get(msg.id)!(msg);
        } catch {
          // not json
        }
      }
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-2000)));
    child.stdin?.on('error', () => undefined);
    child.on('error', e => finish({ error: `Could not start it: ${e.message}` }));
    child.on('exit', code => finish({ error: `It exited with code ${code} before listing its tools.${stderr.trim() ? ` ${stderr.trim().split(/\r?\n/).slice(-3).join(' ')}` : ''}` }));
    void (async () => {
      const init = await call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-harness', version: '1' } });
      if (!init.result) return finish({ error: init.error?.message ?? 'No answer to initialize.' });
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      let next = 1;
      finish(await describeServer(init, (method, params) => call(++next, method, params)));
    })();
  });
}
