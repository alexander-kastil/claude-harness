import * as fs from 'node:fs';
import * as path from 'node:path';
import { applyEdits, modify, parse as parseJsonc } from 'jsonc-parser';
import type { ParseError } from 'jsonc-parser';
import type { SettingsControl, SettingsForm, SettingsFormRow, SettingsLink } from './shared/messages';

/**
 * The schema ships with the extension in assets/schema/claude-code-settings.json and is refreshed as part of its maintenance,
 * from https://json.schemastore.org/claude-code-settings.json; the form never downloads it. A key the bundled schema does not
 * define is not in the form, and the JSON tab shows it.
 */

/**
 * Keys that take effect only in managed settings, so the user file never honors them and the form hides them.
 * Source: the Scope column ("Managed") of https://code.claude.com/docs/en/settings-reference.md, read on 2026-12-01.
 * Review it when the bundled schema is refreshed: a managed-only key missing here shows as an editable row that does nothing.
 */
export const MANAGED_ONLY: readonly string[] = [
  'allowAllClaudeAiMcps',
  'allowClaudeInChromeWithManagedMcp',
  'allowedChannelPlugins',
  'allowedProviders',
  'allowManagedHooksOnly',
  'allowManagedMcpServersOnly',
  'allowManagedPermissionRulesOnly',
  'availableModelsMatch',
  'blockedMarketplaces',
  'browserExternalPageTools',
  'channelsEnabled',
  'claudeMd',
  'deniedModels',
  'disableBrowserExternalNavigation',
  'disableCommandPluginSources',
  'disableDesktopLocalSessions',
  'disableDirectMcpSkills',
  'disableMobileSimulatorTools',
  'disableRemotePreviewScripts',
  'disableSideloadFlags',
  'enforceAnthropicSignIn',
  'forceRemoteSettingsRefresh',
  'gatewayInternalNetworks',
  'managedMcpServers',
  'managedSourcesBehavior',
  'modelPricing',
  'parentSettingsBehavior',
  'pluginSuggestionMarketplaces',
  'pluginTrustMessage',
  'policyHelper',
  'requiredMaximumVersion',
  'requiredMinimumVersion',
  'sandbox.bwrapPath',
  'sandbox.filesystem.allowManagedReadPathsOnly',
  'sandbox.network.allowManagedDomainsOnly',
  'sandbox.socatPath',
  'sshHostAllowlist',
  'strictKnownMarketplaces',
  'strictPluginOnlyCustomization',
  'wslInheritsWindowsSettings',
];

/**
 * Keys that Claude Code reads only from ~/.claude.json ("Global config" in the same Scope column, read on 2026-12-01):
 * in settings.json they do nothing, so the form hides them like the managed-only keys.
 */
export const GLOBAL_CONFIG: readonly string[] = [
  'autoConnectIde',
  'autoInstallIdeExtension',
  'claudeInChromeDefaultEnabled',
  'copyFullResponse',
  'copyOnSelect',
  'defaultToAgentsView',
  'diffTool',
  'externalEditorContext',
  'leftArrowOpensAgents',
  'permissionExplainerEnabled',
  'prStatusFooterEnabled',
  'teammateDefaultModel',
];

/** Keys another panel of the extension edits: the form shows them read-only with a link there. */
export const LINKED: Readonly<Record<string, SettingsLink>> = {
  permissions: 'permissions',
  statusLine: 'statusLine',
  enabledPlugins: 'plugins',
  extraKnownMarketplaces: 'marketplaces',
  env: 'envVars',
};

/** Objects of general configuration the form edits as a group of their properties. */
export const EDITABLE_GROUPS: readonly string[] = ['attribution', 'worktree', 'sandbox', 'voice', 'autoMode'];

type Schema = Record<string, unknown> & { properties?: Record<string, JsonSchema> };
type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  description?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  $ref?: string;
};

export interface LoadedSchema {
  schema: Schema;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

let cache: { key: string; loaded: LoadedSchema } | undefined;

/** Adds to `target` the properties of `extra` it lacks; an object both define gets its missing children the same way. `target` always wins. */
function mergeMissing(target: Record<string, JsonSchema>, extra: Record<string, JsonSchema>): void {
  for (const [key, node] of Object.entries(extra)) {
    const have = target[key];
    if (!have) target[key] = node;
    else if (isObject(node.properties) && isObject(have.properties)) mergeMissing(have.properties, node.properties);
    else if (isObject(node.properties) && !have.$ref) target[key] = { ...have, properties: { ...node.properties } };
  }
}

/** The paths of `extra` that `schema` already defines: entries to drop from the supplement after a schema refresh. */
export function supplementOverlap(schema: Record<string, JsonSchema>, extra: Record<string, JsonSchema>, prefix = ''): string[] {
  return Object.entries(extra).flatMap(([key, node]) => {
    const have = schema[key];
    if (!have) return [];
    if (isObject(node.properties)) return supplementOverlap(have.properties ?? {}, node.properties, `${prefix}${key}.`);
    return [`${prefix}${key}`];
  });
}

const readSchemaFile = (file: string): Schema => {
  const schema = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isObject(schema) || !isObject(schema.properties)) throw new Error(`${path.basename(file)} has no properties.`);
  return schema as Schema;
};

/**
 * The schema bundled with the extension, with the keys of the bundled supplement it lacks (claude-code-settings.extra.json:
 * keys the settings reference documents before SchemaStore has them). Read once and kept in memory.
 */
export function loadSchema(bundledFile: string, extraFile?: string): LoadedSchema {
  const key = `${bundledFile}|${extraFile ?? ''}`;
  if (cache?.key === key) return cache.loaded;
  const schema = readSchemaFile(bundledFile);
  if (extraFile) mergeMissing(schema.properties ?? {}, readSchemaFile(extraFile).properties ?? {});
  const loaded: LoadedSchema = { schema };
  cache = { key, loaded };
  return loaded;
}

/** Resolves a local `#/...` reference; anything else stays as it is. */
function deref(schema: Schema, node: JsonSchema | undefined): JsonSchema {
  if (!node) return {};
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/')) {
    const target = node.$ref
      .slice(2)
      .split('/')
      .reduce<unknown>((o, k) => (isObject(o) ? o[k] : undefined), schema);
    if (isObject(target)) return { ...(target as JsonSchema), description: node.description ?? (target as JsonSchema).description };
  }
  return node;
}

const typesOf = (node: JsonSchema): string[] => {
  if (Array.isArray(node.type)) return node.type;
  return node.type ? [node.type] : [];
};

/** The control of a schema node that is not a group, a link or env: a simple one when its shape is known, else read-only JSON. */
function simpleControl(schema: Schema, raw: JsonSchema): { control: SettingsControl; options?: string[] } {
  const node = deref(schema, raw);
  if (Array.isArray(node.enum) && node.enum.length && node.enum.every(v => typeof v === 'string')) return { control: 'enum', options: node.enum as string[] };
  const variants = node.anyOf ?? node.oneOf;
  if (variants?.length) {
    const resolved = variants.map(v => deref(schema, v));
    if (resolved.every(v => typesOf(v).length === 1 && typesOf(v)[0] === 'string')) {
      const options = resolved.flatMap(v => (Array.isArray(v.enum) ? v.enum.filter((x): x is string => typeof x === 'string') : []));
      const closed = resolved.every(v => Array.isArray(v.enum));
      return closed ? { control: 'enum', options } : { control: 'string', options: options.length ? options : undefined };
    }
    return { control: 'readonlyJson' };
  }
  const types = typesOf(node);
  if (types.length !== 1) return { control: 'readonlyJson' };
  switch (types[0]) {
    case 'boolean':
      return { control: 'boolean' };
    case 'string':
      return { control: 'string' };
    case 'integer':
      return { control: 'integer' };
    case 'number':
      return { control: 'number' };
    case 'array': {
      const items = deref(schema, node.items);
      return typesOf(items).length === 1 && typesOf(items)[0] === 'string' && !items.enum ? { control: 'stringList' } : { control: 'readonlyJson' };
    }
    default:
      return { control: 'readonlyJson' };
  }
}

const hidden = (key: string) => MANAGED_ONLY.includes(key) || GLOBAL_CONFIG.includes(key);

function makeRow(schema: Schema, key: string, raw: JsonSchema, value: unknown, defined: boolean, group: boolean): SettingsFormRow {
  const node = deref(schema, raw);
  const description = (raw.description ?? node.description ?? '').trim();
  const row: SettingsFormRow = { key, description, control: 'readonlyJson', defined, deprecated: /\bdeprecated\b/i.test(description) };
  if (defined) row.value = value;
  if (node.default !== undefined) row.default = node.default;
  if (typeof node.minimum === 'number') row.minimum = node.minimum;
  if (typeof node.maximum === 'number') row.maximum = node.maximum;
  const top = !key.includes('.');
  if (top && LINKED[key]) return { ...row, control: 'link', link: LINKED[key] };
  if (top && group && EDITABLE_GROUPS.includes(key) && isObject(node.properties)) {
    const current = isObject(value) ? value : {};
    const children = Object.entries(node.properties)
      .filter(([child]) => !hidden(`${key}.${child}`))
      .map(([child, childNode]) => {
        const c = makeRow(schema, `${key}.${child}`, childNode, current[child], child in current, false);
        return c;
      });
    return { ...row, control: 'group', children };
  }
  const simple = simpleControl(schema, raw);
  return { ...row, ...simple };
}

/** The official documentation page of the settings form or of the Environment variables page; the pages link to it from their head only. */
export function docsUrl(target: 'settings' | 'envVars'): string {
  return target === 'settings' ? 'https://code.claude.com/docs/en/settings' : 'https://code.claude.com/docs/en/env-vars';
}

/** Parses the text of settings.json; an empty or missing file is `{}`. */
export function parseSettings(text: string | undefined): { json: Record<string, unknown> } | { error: string } {
  if (!text?.trim()) return { json: {} };
  const errors: ParseError[] = [];
  const json = parseJsonc(text, errors, { allowTrailingComma: true });
  if (errors.length || !isObject(json)) return { error: 'The file is not a valid JSON object.' };
  return { json };
}

/** The rows of the form for the text of a settings.json: the schema's properties, the hidden keys left out. Keys the schema lacks stay in the JSON tab. */
export function buildForm(loaded: LoadedSchema, text: string | undefined): SettingsForm {
  const parsed = parseSettings(text);
  if ('error' in parsed) return { rows: [], error: parsed.error };
  const json = parsed.json;
  const rows = Object.entries(loaded.schema.properties ?? {})
    .filter(([key]) => !hidden(key))
    .map(([key, node]) => makeRow(loaded.schema, key, node, json[key], key in json, true));
  return { rows };
}

/** Finds the row of a key, a group's child included. */
export function findRow(form: SettingsForm, key: string): SettingsFormRow | undefined {
  for (const row of form.rows) {
    if (row.key === key) return row;
    const child = row.children?.find(c => c.key === key);
    if (child) return child;
  }
  return undefined;
}

/** Why a value cannot be written to a row, or undefined when it can. `undefined` (remove the key) is always allowed on an editable row. */
export function validateSettingValue(row: SettingsFormRow, value: unknown): string | undefined {
  if (row.control === 'link' || row.control === 'readonlyJson' || row.control === 'group') return `${row.key} is not edited in the form.`;
  if (value === undefined) return undefined;
  switch (row.control) {
    case 'boolean':
      return typeof value === 'boolean' ? undefined : `${row.key} takes true or false.`;
    case 'string':
      return typeof value === 'string' ? undefined : `${row.key} takes text.`;
    case 'enum':
      return typeof value === 'string' && row.options?.includes(value) ? undefined : `${row.key} takes one of: ${(row.options ?? []).join(', ')}.`;
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `${row.key} takes a number.`;
      if (row.control === 'integer' && !Number.isInteger(value)) return `${row.key} takes a whole number.`;
      if (row.minimum !== undefined && value < row.minimum) return `${row.key} is at least ${row.minimum}.`;
      if (row.maximum !== undefined && value > row.maximum) return `${row.key} is at most ${row.maximum}.`;
      return undefined;
    }
    case 'stringList':
      return Array.isArray(value) && value.every(v => typeof v === 'string') ? undefined : `${row.key} takes a list of text values.`;
  }
}

/** The text of a settings file with one key set, or removed when `value` is undefined; every other key, comment and the line endings stay. */
export function applySettingChange(text: string, jsonPath: string[], value: unknown): string {
  const source = text.trim() ? text : '{}';
  const parsed = parseSettings(source);
  if ('error' in parsed) throw new Error('The settings file is not a valid JSON object.');
  const eol = /\r\n/.test(source) ? '\r\n' : '\n';
  const next = applyEdits(source, modify(source, jsonPath, value, { formattingOptions: { insertSpaces: true, tabSize: 2, eol } }));
  // Removing the last child of a group removes the group too, so it reads as not set instead of an empty object.
  if (value === undefined && jsonPath.length > 1) {
    const after = parseSettings(next);
    const parent = 'error' in after ? undefined : jsonPath.slice(0, -1).reduce<unknown>((n, k) => (n && typeof n === 'object' ? (n as Record<string, unknown>)[k] : undefined), after.json);
    if (parent && typeof parent === 'object' && !Array.isArray(parent) && !Object.keys(parent).length) return applySettingChange(next, jsonPath.slice(0, -1), undefined);
  }
  return next;
}

/**
 * Writes one key of a settings file. The file is read again right before the write, so a change made by someone else since
 * the form was drawn stays; the file and its folder are created when they do not exist.
 */
export function writeSetting(file: string, jsonPath: string[], value: unknown): void {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {}
  const next = applySettingChange(text, jsonPath, value);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next, 'utf8');
}
