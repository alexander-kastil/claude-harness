// Builds assets/env-vars/catalog.json, the catalog of the Environment variables page, from Claude Code's env-vars documentation.
// Maintenance, like the bundled settings schema: download the page's Markdown and run
//   curl -sSL https://code.claude.com/docs/en/env-vars.md -o env-vars.md
//   node scripts/env-vars-catalog.mjs env-vars.md
// It reads the `| `NAME` | purpose |` rows of the `## Variables` section, turns Markdown links into their text, marks a variable
// deprecated when its row says it was removed, deprecated or has no effect, and leaves out the variables Claude Code sets itself
// in its subprocesses. The catalog is written only when the table was found and is not empty.
// Exit 0 written, 1 the page did not have the table, 2 bad arguments.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(repo, 'assets', 'env-vars', 'catalog.json');
const [source] = process.argv.slice(2);
if (!source || source === '--help') {
  console.error('usage: node scripts/env-vars-catalog.mjs <env-vars.md>');
  process.exit(2);
}

/** Variables Claude Code sets itself: their rows say so in the first words. */
const AUTOMATIC = /^(Set automatically|Set by Claude Code|Claude Code sets this|Set to `1` in subprocesses Claude Code spawns)/;
/** Rows of variables that were removed, deprecated or no longer do anything: they say so first, or call the variable a no-op. */
const DEPRECATED = /(?:^(?:Removed in v|\[DEPRECATED\]|Deprecated\b|Accepted for compatibility))|(?:\bnow a no-op\b)/;

const lines = readFileSync(source, 'utf8').split(/\r?\n/);
const start = lines.findIndex(l => /^## Variables\s*$/.test(l));
if (start < 0) {
  console.error(`${source}: no "## Variables" section; the catalog was not changed.`);
  process.exit(1);
}
const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
const text = s =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\([[\]|*_])/g, '$1')
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const seen = new Set();
const catalog = [];
let automatic = 0;
for (const line of lines.slice(start, end < 0 ? undefined : end)) {
  const m = /^\| `([A-Za-z_][A-Za-z0-9_]*)` \| (.*) \|\s*$/.exec(line);
  if (!m) continue;
  const [, name, rawPurpose] = m;
  const purpose = text(rawPurpose);
  if (AUTOMATIC.test(purpose)) {
    automatic++;
    continue;
  }
  if (seen.has(name)) continue;
  seen.add(name);
  catalog.push({ name, purpose, ...(DEPRECATED.test(purpose) ? { deprecated: true } : {}) });
}
if (!catalog.length) {
  console.error(`${source}: the Variables table had no rows; the catalog was not changed.`);
  process.exit(1);
}
catalog.sort((a, b) => a.name.localeCompare(b.name));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ source: 'https://code.claude.com/docs/en/env-vars', variables: catalog }, null, 1) + '\n');
console.log(`${catalog.length} variables (${catalog.filter(v => v.deprecated).length} deprecated, ${automatic} set by Claude Code left out) -> ${out}`);
