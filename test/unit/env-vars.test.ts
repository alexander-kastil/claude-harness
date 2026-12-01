import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { IGNORED_IN_SETTINGS, MASK, applyEnvChange, envWriteProblem, isSecret, loadEnvCatalog, readEnvVars, revealEnvVar, writeEnvVar } from '../../src/env-vars';

const CATALOG = path.join(__dirname, '..', '..', '..', 'assets', 'env-vars', 'catalog.json');
const catalog = () => loadEnvCatalog(CATALOG);
const tmp = (what: string) => fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), `env-vars-${what}-`));
const rowOf = (data: ReturnType<typeof readEnvVars>, name: string) => {
  const row = data.rows.find(r => r.name === name);
  assert.ok(row, `${name} has a row`);
  return row;
};
const read = (text: string | undefined, env: NodeJS.ProcessEnv = {}) => readEnvVars(catalog(), '/home/x/.claude/settings.json', text, env);

// 8.1
test('the bundled catalog has the documented variables, no repeats and none Claude Code sets itself', () => {
  const c = catalog();
  assert.ok(c.size > 300, `${c.size} variables`);
  const names = (JSON.parse(fs.readFileSync(CATALOG, 'utf8')).variables as { name: string }[]).map(v => v.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(c.has('API_TIMEOUT_MS'));
  for (const set of ['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE', 'CLAUDE_PID']) assert.equal(c.has(set), false, set);
  assert.equal(c.get('TASK_MAX_OUTPUT_LENGTH')?.deprecated, true);
  assert.notEqual(c.get('API_TIMEOUT_MS')?.deprecated, true);
  assert.doesNotMatch(c.get('API_TIMEOUT_MS')?.purpose ?? '', /\]\(/, 'links are plain text');
});

test('every ignored variable is in the catalog, apart from the ones Claude Code sets itself', () => {
  const missing = IGNORED_IN_SETTINGS.filter(n => !catalog().has(n));
  assert.deepEqual(missing.sort(), ['CLAUDE_CODE_ACCOUNT_UUID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_REMOTE']);
});

// 8.2
test('a row says where its value comes from: the file, the environment, or both', () => {
  const data = read(JSON.stringify({ env: { API_TIMEOUT_MS: '1200000', BASH_DEFAULT_TIMEOUT_MS: '300000' } }), { API_TIMEOUT_MS: '600000', HTTPS_PROXY: 'http://proxy:8080', PATH: '/bin' });
  const both = rowOf(data, 'API_TIMEOUT_MS');
  assert.equal(both.file, '1200000');
  assert.equal(both.env, '600000');
  assert.equal(rowOf(data, 'BASH_DEFAULT_TIMEOUT_MS').env, undefined);
  const fromEnv = rowOf(data, 'HTTPS_PROXY');
  assert.equal(fromEnv.file, undefined);
  assert.equal(fromEnv.env, 'http://proxy:8080');
  assert.equal(data.rows.some(r => r.name === 'PATH'), false, 'an undocumented variable of the environment is left out');
  const unset = rowOf(data, 'CLAUDE_CODE_MAX_OUTPUT_TOKENS');
  assert.equal(unset.file, undefined);
  assert.equal(unset.env, undefined);
  assert.ok(unset.purpose);
});

test('secrets are masked in both places and revealed one at a time', () => {
  const text = JSON.stringify({ env: { ANTHROPIC_API_KEY: 'sk-file' } });
  const env = { ANTHROPIC_API_KEY: 'sk-env', ANTHROPIC_AUTH_TOKEN: 'tok' };
  const data = read(text, env);
  const key = rowOf(data, 'ANTHROPIC_API_KEY');
  assert.equal(key.secret, true);
  assert.equal(key.file, MASK);
  assert.equal(key.env, MASK);
  assert.equal(rowOf(data, 'ANTHROPIC_AUTH_TOKEN').env, MASK);
  assert.doesNotMatch(JSON.stringify(data), /sk-file|sk-env|"tok"/, 'no secret value leaves the host');
  assert.deepEqual(revealEnvVar(text, env, 'ANTHROPIC_API_KEY'), { file: 'sk-file', env: 'sk-env' });
  assert.equal(isSecret('AWS_BEARER_TOKEN_BEDROCK'), true);
  assert.equal(isSecret('CLAUDE_CODE_API_KEY_HELPER_TTL_MS'), false);
  assert.equal(isSecret('CLAUDE_CODE_MAX_OUTPUT_TOKENS'), false);
});

test('ignored, deprecated and undocumented variables carry their marks', () => {
  const data = read(JSON.stringify({ env: { CLAUDE_CODE_RESTRICTED: '1', MY_TOOL_FLAG: 'on' } }));
  const ignored = rowOf(data, 'CLAUDE_CODE_RESTRICTED');
  assert.equal(ignored.ignored, true);
  assert.equal(ignored.file, '1');
  assert.equal(rowOf(data, 'CLAUDE_CODE_DISABLE_DANGEROUS_RM_TIMEOUT').ignored, true);
  assert.equal(rowOf(data, 'TASK_MAX_OUTPUT_LENGTH').deprecated, true);
  const mine = rowOf(data, 'MY_TOOL_FLAG');
  assert.equal(mine.documented, false);
  assert.equal(mine.purpose, undefined);
  assert.equal(mine.file, 'on');
});

test('a missing file is an empty env; an invalid one is an error without rows', () => {
  const missing = read(undefined);
  assert.equal(missing.exists, false);
  assert.equal(missing.error, undefined);
  assert.ok(missing.rows.length > 300);
  const broken = read('{ "env": ');
  assert.ok(broken.error);
  assert.deepEqual(broken.rows, []);
});

// 8.3
test('a change writes one variable, keeps comments and CRLF, and removing the last one removes env', () => {
  const text = '{\r\n  // mine\r\n  "model": "opus",\r\n  "env": { "A_VAR": "1", "B_VAR": "2" }\r\n}\r\n';
  const set = applyEnvChange(text, 'C_VAR', 'x');
  assert.ok(set.includes('// mine'));
  assert.equal(set.replace(/\r\n/g, '').includes('\n'), false, 'CRLF kept');
  const parse = (t: string) => JSON.parse(t.replace(/\/\/.*$/gm, ''));
  assert.deepEqual(parse(set).env, { A_VAR: '1', B_VAR: '2', C_VAR: 'x' });
  const one = applyEnvChange(text, 'A_VAR', undefined);
  assert.deepEqual(parse(one).env, { B_VAR: '2' });
  const none = applyEnvChange(one, 'B_VAR', undefined);
  assert.equal('env' in parse(none), false);
  assert.equal(parse(none).model, 'opus');
  assert.equal(applyEnvChange(text, 'NOT_THERE', undefined), text, 'removing a missing variable changes nothing');
  assert.deepEqual(JSON.parse(applyEnvChange('', 'A_VAR', '1')), { env: { A_VAR: '1' } });
  assert.throws(() => applyEnvChange('[1]', 'A_VAR', '1'));
});

test('names and values are checked; ignored and deprecated variables cannot be given a value but can be removed', () => {
  const c = catalog();
  assert.ok(envWriteProblem(c, 'MY VAR', '1'));
  assert.ok(envWriteProblem(c, '', '1'));
  assert.ok(envWriteProblem(c, '1VAR', '1'));
  assert.equal(envWriteProblem(c, 'MY_TOOL_FLAG', 'on'), undefined);
  assert.equal(envWriteProblem(c, 'API_TIMEOUT_MS', '1200000'), undefined);
  assert.match(envWriteProblem(c, 'CLAUDE_CODE_RESTRICTED', '1') ?? '', /launches Claude Code/);
  assert.match(envWriteProblem(c, 'TASK_MAX_OUTPUT_LENGTH', '1') ?? '', /deprecated/);
  assert.equal(envWriteProblem(c, 'CLAUDE_CODE_RESTRICTED', undefined), undefined);
  assert.equal(envWriteProblem(c, 'TASK_MAX_OUTPUT_LENGTH', undefined), undefined);
});

test('the write reads the file again and creates it when missing', () => {
  const file = path.join(tmp('write'), 'nested', 'settings.json');
  writeEnvVar(file, 'API_TIMEOUT_MS', '1200000');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { env: { API_TIMEOUT_MS: '1200000' } });
  fs.writeFileSync(file, JSON.stringify({ model: 'sonnet', env: { API_TIMEOUT_MS: '1200000' } }));
  writeEnvVar(file, 'BASH_DEFAULT_TIMEOUT_MS', '300000');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { model: 'sonnet', env: { API_TIMEOUT_MS: '1200000', BASH_DEFAULT_TIMEOUT_MS: '300000' } });
});
