// The tools of an MCP server the panel cannot ask itself (a claude.ai connector, a server whose key is not set here), read from
// Claude Code's own session records. A transcript line of `type: "attachment"` whose `attachment.type` is `deferred_tools_delta`
// carries `addedNames` (every tool name `mcp__<server>__<tool>` a session had available), `removedNames`, and in `surfacedDefinitions`
// the definition (name, description) of the tools the session looked up. Only the newest transcripts are read, until the server is found.
import * as fs from 'fs';
import * as path from 'path';

export interface SessionTools {
  tools: { name: string; description: string }[];
  /** The transcript the list came from, and when its record was written. */
  session: string;
  at: string;
}

/** The part of a tool name Claude Code puts between `mcp__` and the tool: the server's name with anything but letters, digits, _ and - replaced by _. */
export const toolPrefix = (serverName: string) => `mcp__${serverName.replace(/[^A-Za-z0-9_-]/g, '_')}__`;

const MAX_FILES = 40;
const cache = new Map<string, { stamp: number; found: SessionTools | undefined }>();

function newestTranscripts(projects: string): { file: string; mtime: number }[] {
  const out: { file: string; mtime: number }[] = [];
  try {
    for (const dir of fs.readdirSync(projects)) {
      const full = path.join(projects, dir);
      let names: string[];
      try {
        names = fs.readdirSync(full);
      } catch {
        continue;
      }
      for (const n of names) {
        if (!n.endsWith('.jsonl')) continue;
        try {
          out.push({ file: path.join(full, n), mtime: fs.statSync(path.join(full, n)).mtimeMs });
        } catch {
          // gone
        }
      }
    }
  } catch {
    return [];
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

/** The last tool list of the server in one transcript, or undefined when the transcript never listed it. */
export function toolsInTranscript(file: string, prefix: string): SessionTools | undefined {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  const names = new Set<string>();
  const descriptions = new Map<string, string>();
  let at = '';
  for (const line of text.split('\n')) {
    if (!line.includes('deferred_tools_delta') || !line.includes(prefix)) continue;
    let rec: { timestamp?: string; attachment?: { type?: string; addedNames?: string[]; removedNames?: string[]; surfacedDefinitions?: { name?: string; definition?: { description?: string } }[] } };
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const a = rec.attachment;
    if (!a || a.type !== 'deferred_tools_delta') continue;
    for (const n of a.addedNames ?? []) if (n.startsWith(prefix)) names.add(n);
    for (const n of a.removedNames ?? []) names.delete(n);
    for (const d of a.surfacedDefinitions ?? []) if (d.name?.startsWith(prefix) && d.definition?.description) descriptions.set(d.name, d.definition.description);
    if (names.size) at = rec.timestamp ?? at;
  }
  if (!names.size) return undefined;
  const tools = [...names].sort().map(n => ({ name: n.slice(prefix.length), description: (descriptions.get(n) ?? '').trim() }));
  return { tools, session: path.basename(file, '.jsonl'), at };
}

/** The tools of a server from the newest transcript that listed them; cached until a newer transcript appears. */
export function sessionToolsOf(serverName: string, projects: string): SessionTools | undefined {
  const prefix = toolPrefix(serverName);
  const files = newestTranscripts(projects);
  const stamp = files[0]?.mtime ?? 0;
  const hit = cache.get(`${projects}|${prefix}`);
  if (hit && hit.stamp === stamp) return hit.found;
  let found: SessionTools | undefined;
  for (const f of files.slice(0, MAX_FILES)) {
    found = toolsInTranscript(f.file, prefix);
    if (found) break;
  }
  cache.set(`${projects}|${prefix}`, { stamp, found });
  return found;
}
