import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  GLOBAL_CONFIG,
  MANAGED_ONLY,
  applySettingChange,
  buildForm,
  docsUrl,
  findRow,
  loadSchema,
  supplementOverlap,
  validateSettingValue,
  writeSetting,
} from '../../src/settings-form';

const BUNDLED = path.join(__dirname, '..', '..', '..', 'assets', 'schema', 'claude-code-settings.json');
const EXTRA = path.join(__dirname, '..', '..', '..', 'assets', 'schema', 'claude-code-settings.extra.json');
const tmp = (what: string) => fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), `settings-form-${what}-`));
const bundled = () => loadSchema(BUNDLED, EXTRA);
const readProps = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')).properties;
const form = (text?: string) => buildForm(bundled(), text);
const row = (key: string, text?: string) => {
  const r = findRow(form(text), key);
  assert.ok(r, `${key} has a row`);
  return r;
};

// 1.2
/** Hidden keys the docs list but the bundled schema does not define yet; refreshing the bundled schema shrinks this list. */
const NOT_IN_BUNDLED_SCHEMA = [
  'allowClaudeInChromeWithManagedMcp',
  'allowedProviders',
  'availableModelsMatch',
  'deniedModels',
  'disableCommandPluginSources',
  'disableDesktopLocalSessions',
  'disableDirectMcpSkills',
  'disableRemotePreviewScripts',
  'enforceAnthropicSignIn',
  'gatewayInternalNetworks',
  'managedSourcesBehavior',
  'modelPricing',
  'claudeInChromeDefaultEnabled',
  'copyFullResponse',
  'copyOnSelect',
  'defaultToAgentsView',
  'leftArrowOpensAgents',
  'prStatusFooterEnabled',
];

test('every hidden key is in the bundled schema or in the known list of keys it lacks', () => {
  const schema = bundled().schema;
  type Node = { properties?: Record<string, Node> };
  const get = (key: string) => key.split('.').reduce<Node | undefined>((n, p) => n?.properties?.[p], schema as Node);
  const missing = [...MANAGED_ONLY, ...GLOBAL_CONFIG].filter(key => !get(key));
  assert.deepEqual(missing.sort(), [...NOT_IN_BUNDLED_SCHEMA].sort());
});

// 1.3
test('the schema is the bundled one, read once; a file without properties is refused', () => {
  const loaded = loadSchema(BUNDLED);
  assert.ok(Object.keys(loaded.schema.properties ?? {}).length > 100);
  assert.equal(loadSchema(BUNDLED), loaded, 'kept in memory');
  const bad = path.join(tmp('load'), 'schema.json');
  fs.writeFileSync(bad, '{ "nope": 1 }');
  assert.throws(() => loadSchema(bad), /no properties/);
});

// 1.4
test('each property gets the control of its shape', () => {
  assert.equal(row('verbose').control, 'boolean');
  const effort = row('effortLevel');
  assert.equal(effort.control, 'enum');
  assert.ok(effort.options?.includes('high'));
  assert.equal(row('availableModels').control, 'stringList');
  assert.equal(row('cleanupPeriodDays').control, 'integer');
  assert.equal(row('cleanupPeriodDays').minimum, 1);
  const attribution = row('attribution');
  assert.equal(attribution.control, 'group');
  assert.deepEqual(attribution.children?.map(c => c.key).filter(k => k === 'attribution.commit' || k === 'attribution.pr'), ['attribution.commit', 'attribution.pr']);
  assert.equal(row('attribution.commit').control, 'string');
  assert.equal(row('env').control, 'link');
  assert.equal(row('env').link, 'envVars');
  assert.equal(row('permissions').control, 'link');
  assert.equal(row('permissions').link, 'permissions');
  assert.equal(row('statusLine').link, 'statusLine');
  assert.equal(row('enabledPlugins').link, 'plugins');
  assert.equal(row('extraKnownMarketplaces').link, 'marketplaces');
  assert.equal(row('hooks').control, 'readonlyJson');
  const theme = row('theme');
  assert.equal(theme.control, 'string');
  assert.ok(theme.options?.includes('dark'));
});

test('managed-only and global-config keys are hidden, also inside a group', () => {
  const f = form();
  for (const key of ['allowManagedHooksOnly', 'managedMcpServers', 'diffTool', 'autoConnectIde']) assert.equal(findRow(f, key), undefined, key);
  assert.equal(findRow(f, 'sandbox.bwrapPath'), undefined);
  assert.ok(findRow(f, 'sandbox'));
});

test('a key neither the schema nor the supplement knows is not in the form, and the file is still valid', () => {
  const f = form(JSON.stringify({ someFutureKey: { a: 1 }, copyOnSelect: true, model: 'opus' }));
  assert.equal(findRow(f, 'someFutureKey'), undefined);
  assert.equal(findRow(f, 'copyOnSelect'), undefined);
  assert.ok(findRow(f, 'model'));
  assert.equal(f.error, undefined);
});

// 7.2
test('the supplement adds the documented keys the schema lacks, nested ones included', () => {
  const time = row('timeFormat');
  assert.equal(time.control, 'string');
  assert.deepEqual(time.options, ['auto', '12-hour', '24-hour', '24-hour-utc']);
  assert.equal(time.default, 'auto');
  assert.equal(row('crossSessionInbound').control, 'enum');
  assert.equal(row('maxProseWidth').minimum, 40);
  const settings = row('modelSettings', JSON.stringify({ modelSettings: { opus: { effortLevel: 'high' } } }));
  assert.equal(settings.control, 'readonlyJson');
  assert.equal(settings.defined, true);
  assert.equal(row('sandbox.allowNestedUserNamespaces').control, 'boolean');
  assert.equal(row('worktree.location').control, 'string');
  assert.ok(row('sandbox.enabled'), 'the schema children of sandbox stay');
  assert.equal(findRow(form(), 'keybindingFlavor'), undefined, 'a key the docs call obsolete is not supplemented');
});

test('the schema wins over the supplement for a key both define', () => {
  const dir = tmp('merge');
  const schemaFile = path.join(dir, 'schema.json');
  const extraFile = path.join(dir, 'extra.json');
  fs.writeFileSync(schemaFile, JSON.stringify({ properties: { verbose: { type: 'boolean', description: 'from the schema' }, sandbox: { type: 'object', properties: { enabled: { type: 'boolean' } } } } }));
  fs.writeFileSync(extraFile, JSON.stringify({ properties: { verbose: { type: 'string', description: 'from the supplement' }, timeZone: { type: 'string' }, sandbox: { type: 'object', properties: { enabled: { type: 'string' }, extra: { type: 'boolean' } } } } }));
  const f = buildForm(loadSchema(schemaFile, extraFile), '{}');
  assert.equal(f.rows.filter(r => r.key === 'verbose').length, 1);
  assert.equal(findRow(f, 'verbose')?.description, 'from the schema');
  assert.equal(findRow(f, 'verbose')?.control, 'boolean');
  assert.ok(findRow(f, 'timeZone'));
  assert.deepEqual(supplementOverlap(readProps(schemaFile), readProps(extraFile)), ['verbose', 'sandbox.enabled']);
});

// 11.1
test('the documentation links open the settings page and the environment variables page', () => {
  assert.equal(docsUrl('settings'), 'https://code.claude.com/docs/en/settings');
  assert.equal(docsUrl('envVars'), 'https://code.claude.com/docs/en/env-vars');
});

// 7.3
test('the supplement holds no key the bundled schema already defines (drop them after a schema refresh)', () => {
  assert.deepEqual(supplementOverlap(readProps(BUNDLED), readProps(EXTRA)), []);
});

// 1.5
test('rows say whether the file defines them, with value, default and deprecation', () => {
  const verbose = row('verbose', '{}');
  assert.equal(verbose.defined, false);
  assert.equal('value' in verbose, false);
  const model = row('model', '{ "model": "opus" }');
  assert.equal(model.defined, true);
  assert.equal(model.value, 'opus');
  assert.equal(row('cleanupPeriodDays').default, 30);
  assert.equal(row('includeCoAuthoredBy').deprecated, true);
  assert.equal(row('verbose').deprecated, false);
  const commit = row('attribution.commit', '{ "attribution": { "commit": "x" } }');
  assert.equal(commit.defined, true);
  assert.equal(commit.value, 'x');
});

// 1.6
test('a missing file is an empty object; an invalid one is an error without rows', () => {
  const missing = form(undefined);
  assert.equal(missing.error, undefined);
  assert.ok(missing.rows.length > 50);
  const broken = form('{ "model": ');
  assert.ok(broken.error);
  assert.deepEqual(broken.rows, []);
  assert.ok(form('[1, 2]').error);
});

// 2.1
test('a change writes one key and keeps comments and CRLF', () => {
  const text = '{\r\n  // mine\r\n  "model": "opus",\r\n  "theme": "dark"\r\n}\r\n';
  const next = applySettingChange(text, ['theme'], 'light');
  assert.ok(next.includes('// mine'));
  assert.ok(next.includes('"theme": "light"'));
  assert.ok(next.includes('"model": "opus"'));
  assert.equal(next.replace(/\r\n/g, '').includes('\n'), false);
});

test('a child changes alone, undefined removes, an empty text is {}, a non-object throws', () => {
  const text = '{\n  "attribution": { "commit": "a", "pr": "b" }\n}\n';
  const next = JSON.parse(applySettingChange(text, ['attribution', 'commit'], 'c'));
  assert.deepEqual(next.attribution, { commit: 'c', pr: 'b' });
  assert.deepEqual(JSON.parse(applySettingChange('{ "verbose": true, "model": "x" }', ['verbose'], undefined)), { model: 'x' });
  assert.deepEqual(JSON.parse(applySettingChange('', ['verbose'], true)), { verbose: true });
  assert.deepEqual(JSON.parse(applySettingChange('{ "attribution": { "commit": "a" }, "model": "x" }', ['attribution', 'commit'], undefined)), { model: 'x' }, 'the last child takes its group with it');
  assert.throws(() => applySettingChange('[1]', ['verbose'], true));
  assert.throws(() => applySettingChange('{ "a": ', ['verbose'], true));
});

// 2.2
test('the write reads the file again, keeps a change made since, and creates a missing file', () => {
  const dir = tmp('write');
  const file = path.join(dir, 'nested', 'settings.json');
  writeSetting(file, ['verbose'], true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { verbose: true });
  const drawn = form(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, '{ "verbose": true, "model": "sonnet" }');
  assert.ok(findRow(drawn, 'model'));
  writeSetting(file, ['theme'], 'dark');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { verbose: true, model: 'sonnet', theme: 'dark' });
});

// 2.3
test('values are checked against the control before any write', () => {
  assert.ok(validateSettingValue(row('cleanupPeriodDays'), 'abc'));
  assert.ok(validateSettingValue(row('cleanupPeriodDays'), 0));
  assert.ok(validateSettingValue(row('cleanupPeriodDays'), 2.5));
  assert.equal(validateSettingValue(row('cleanupPeriodDays'), 14), undefined);
  assert.ok(validateSettingValue(row('effortLevel'), 'ultra'));
  assert.equal(validateSettingValue(row('effortLevel'), 'high'), undefined);
  assert.ok(validateSettingValue(row('verbose'), 'yes'));
  assert.ok(validateSettingValue(row('availableModels'), ['a', 1]));
  assert.ok(validateSettingValue(row('env'), { A: '1' }), 'env is edited on the Environment variables page');
  assert.ok(validateSettingValue(row('permissions'), {}));
  assert.ok(validateSettingValue(row('hooks'), {}));
  assert.equal(validateSettingValue(row('verbose'), undefined), undefined);
});
