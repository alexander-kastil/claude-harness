import * as fs from 'node:fs';
import * as path from 'node:path';
import { applySettingChange, parseSettings } from './settings-form';
import type { EnvVarRow, EnvVarsData } from './shared/messages';

/**
 * Variables Claude Code ignores in every settings file and reads from the environment that launches it only, so a value in
 * the env block does nothing. Source: "Variables Claude Code ignores in `env`" of
 * https://code.claude.com/docs/en/settings-reference.md, read on 2026-12-01; only the ones ignored "from every file", because
 * the project and local restrictions of that section do not apply to the user's settings.json. Review it with the catalog.
 */
export const IGNORED_IN_SETTINGS: readonly string[] = [
  'CLAUDE_CODE_REMOTE',
  'CLAUDE_CODE_ACCOUNT_UUID',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_PROJECT_DIR_NAME',
  'CLAUDE_CODE_RESTRICTED',
  'CLAUDE_CODE_DISABLE_POWERSHELL_CMD_RM_DENY',
  'CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT',
  'CLAUDE_CODE_DISABLE_SUBSTITUTION_RM_PROMPT',
  'CLAUDE_CODE_DISABLE_INLINE_SHELL_RM_PROMPT',
  'CLAUDE_CODE_STRICT_INLINE_SHELL_RM_PROMPT',
  'CLAUDE_CODE_DISABLE_MOUNTED_DRIVE_RM_PROMPT',
  'CLAUDE_CODE_DISABLE_ULTRAREVIEW_TRUST_CHECK',
  'CLAUDE_CODE_EVEN_MORE_DANGEROUSLY_SKIP_PERMISSIONS',
  'CLAUDE_CODE_WARN_DISK_FREE_GIB',
  'CLAUDE_CODE_WARN_MEMORY_FREE_GIB',
];

/** A name that ends in a key, a token, a password or a secret (AWS_BEARER_TOKEN_BEDROCK has it inside): its values are masked. */
const SECRET = /(?:(?:_KEY|_TOKEN|_SECRET|_PASSWORD|_PASSPHRASE)$)|(?:BEARER_TOKEN)/;
export const isSecret = (name: string) => SECRET.test(name.toUpperCase());

/** What a masked value shows. */
export const MASK = '••••••••';

/** An environment variable name Claude Code and a shell take. */
const NAME = /^[A-Za-z_]\w*$/;

export interface CatalogEntry {
  name: string;
  purpose: string;
  deprecated?: boolean;
}

let cache: { file: string; entries: Map<string, CatalogEntry> } | undefined;

/** The catalog bundled with the extension (assets/env-vars/catalog.json, built by scripts/env-vars-catalog.mjs), read once. */
export function loadEnvCatalog(file: string): Map<string, CatalogEntry> {
  if (cache?.file === file) return cache.entries;
  const json = JSON.parse(fs.readFileSync(file, 'utf8')) as { variables?: CatalogEntry[] };
  if (!Array.isArray(json.variables) || !json.variables.length) throw new Error('The environment variables catalog is empty.');
  const entries = new Map(json.variables.map(v => [v.name, v]));
  cache = { file, entries };
  return entries;
}

/** The env block of a settings.json text, string values only; a missing file is an empty block. */
function envOf(text: string | undefined): { env: Record<string, string> } | { error: string } {
  const parsed = parseSettings(text);
  if ('error' in parsed) return parsed;
  const block = parsed.json.env;
  const env: Record<string, string> = {};
  if (block && typeof block === 'object' && !Array.isArray(block))
    for (const [k, v] of Object.entries(block)) env[k] = typeof v === 'string' ? v : JSON.stringify(v);
  return { env };
}

const mask = (name: string, value: string | undefined) => (value !== undefined && isSecret(name) ? MASK : value);

/**
 * The page's rows: every documented variable, every variable of the file's env block, and the documented ones the given
 * environment sets. Other variables of the environment (PATH and the like) are left out. Secret values are masked.
 */
export function readEnvVars(catalog: Map<string, CatalogEntry>, file: string, text: string | undefined, processEnv: NodeJS.ProcessEnv): EnvVarsData {
  const exists = text !== undefined;
  const parsed = envOf(text);
  if ('error' in parsed) return { file, exists, error: parsed.error, rows: [] };
  const names = new Set([...catalog.keys(), ...Object.keys(parsed.env)]);
  const rows: EnvVarRow[] = [...names].sort((a, b) => a.localeCompare(b)).map(name => {
    const entry = catalog.get(name);
    const row: EnvVarRow = { name, documented: !!entry, secret: isSecret(name), ignored: IGNORED_IN_SETTINGS.includes(name), deprecated: entry?.deprecated === true };
    if (entry) row.purpose = entry.purpose;
    if (name in parsed.env) row.file = mask(name, parsed.env[name]);
    const fromEnv = processEnv[name];
    if (entry && fromEnv !== undefined) row.env = mask(name, fromEnv);
    return row;
  });
  return { file, exists, rows };
}

/** A secret's values in clear, for the one variable the page asked about. */
export function revealEnvVar(text: string | undefined, processEnv: NodeJS.ProcessEnv, name: string): { file?: string; env?: string } {
  const parsed = envOf(text);
  const file = 'env' in parsed ? parsed.env[name] : undefined;
  return { file, env: processEnv[name] };
}

/** Why a variable cannot be set to `value` (or removed, when `value` is undefined), or undefined when it can. */
export function envWriteProblem(catalog: Map<string, CatalogEntry>, name: string, value: string | undefined): string | undefined {
  if (!NAME.test(name)) return `"${name}" is not a variable name: letters, digits and _ only, not starting with a digit.`;
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return `${name} takes text.`;
  if (IGNORED_IN_SETTINGS.includes(name)) return `Claude Code ignores ${name} in settings files; set it in the environment that launches Claude Code.`;
  if (catalog.get(name)?.deprecated) return `${name} is deprecated or has no effect.`;
  return undefined;
}

/** The text of a settings file with one variable of env set, or removed when `value` is undefined; removing the last one removes env. */
export function applyEnvChange(text: string, name: string, value: string | undefined): string {
  const parsed = envOf(text);
  if ('error' in parsed) throw new Error('The settings file is not a valid JSON object.');
  if (value === undefined) {
    if (!(name in parsed.env)) return text;
    const rest = Object.keys(parsed.env).filter(k => k !== name);
    return applySettingChange(text, rest.length ? ['env', name] : ['env'], undefined);
  }
  return applySettingChange(text, ['env', name], value);
}

/** Writes one variable of the env block, reading the file right before; creates the file and its folder when missing. */
export function writeEnvVar(file: string, name: string, value: string | undefined): void {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {}
  const next = applyEnvChange(text, name, value);
  if (next === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next, 'utf8');
}
