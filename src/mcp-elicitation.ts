// Whether an MCP server uses elicitation. A server declares nothing about it (the client declares the capability, the server sends
// `elicitation/create` during a call), and Claude Code's session records hold no elicitation record. The one reliable, read-only signal
// is the server's own source when it lies on this machine, beside the config file: a call to the SDK's elicitation method.
import * as fs from 'fs';
import * as path from 'path';

export interface ElicitationHit {
  /** The file, relative to the folder scanned, and the line of the call. */
  file: string;
  line: number;
}

// C#: ElicitAsync, ClientCapabilities.Elicitation. TypeScript: elicitInput, elicitation/create. Python: ctx.elicit(.
const CALL = /\bElicitAsync\b|ClientCapabilities\??\.Elicitation|\belicitInput\s*\(|elicitation\/create|\bctx\.elicit\s*\(/;
const SOURCE = /\.(cs|ts|tsx|js|mjs|cjs|py)$/i;
const SKIP = new Set(['node_modules', 'bin', 'obj', '.git', 'dist', 'out', 'build', '__pycache__', '.venv', 'venv', '.vs']);
const MAX_FILES = 4000;
const MAX_BYTES = 1_000_000;
const TTL = 5 * 60_000;
const cache = new Map<string, { at: number; hit: ElicitationHit | undefined }>();

/** The first call to an elicitation method in the source under a folder; cached for a few minutes per folder. */
export function scanElicitation(root: string): ElicitationHit | undefined {
  const cached = cache.get(root);
  if (cached && Date.now() - cached.at < TTL) return cached.hit;
  let seen = 0;
  const walk = (dir: string, depth: number): ElicitationHit | undefined => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return undefined;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP.has(e.name) || e.name.startsWith('.') || depth > 8) continue;
        const hit = walk(full, depth + 1);
        if (hit) return hit;
      } else if (SOURCE.test(e.name) && seen++ < MAX_FILES) {
        try {
          if (fs.statSync(full).size > MAX_BYTES) continue;
          const lines = fs.readFileSync(full, 'utf8').split('\n');
          const at = lines.findIndex(l => CALL.test(l));
          if (at >= 0) return { file: path.relative(root, full).replace(/\\/g, '/'), line: at + 1 };
        } catch {
          // unreadable
        }
      }
    }
    return undefined;
  };
  const hit = walk(root, 0);
  cache.set(root, { at: Date.now(), hit });
  return hit;
}
