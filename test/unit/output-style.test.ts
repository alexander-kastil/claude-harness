import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { setOutputStyle, styleName } from '../../src/harness';

const tmp = () => fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'output-style-'));

test('setOutputStyle adds the key and keeps the other keys and comments', () => {
  const file = path.join(tmp(), 'settings.local.json');
  fs.writeFileSync(file, '{\n  // kept\n  "disabledMcpjsonServers": ["a"]\n}\n');
  setOutputStyle(file, 'terse');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /\/\/ kept/);
  assert.match(text, /"disabledMcpjsonServers": \["a"\]/);
  assert.match(text, /"outputStyle": "terse"/);
});

test('setOutputStyle with undefined removes the key and nothing else', () => {
  const file = path.join(tmp(), 'settings.json');
  fs.writeFileSync(file, '{\n  "model": "opus",\n  "outputStyle": "terse"\n}\n');
  setOutputStyle(file, undefined);
  assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "model": "opus"\n}\n');
  const first = path.join(tmp(), 'settings.json');
  fs.writeFileSync(first, '{\n  "outputStyle": "terse",\n  "x": ["a"]\n}\n');
  setOutputStyle(first, undefined);
  assert.equal(fs.readFileSync(first, 'utf8'), '{\n  "x": ["a"]\n}\n');
});

test('setOutputStyle replaces an existing value in place', () => {
  const file = path.join(tmp(), 'settings.json');
  fs.writeFileSync(file, '{\n  "x": ["a"],\n  "outputStyle": "terse"\n}\n');
  setOutputStyle(file, 'other');
  assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "x": ["a"],\n  "outputStyle": "other"\n}\n');
});

test('setOutputStyle creates a missing file with only outputStyle', () => {
  const file = path.join(tmp(), '.claude', 'settings.local.json');
  setOutputStyle(file, 'terse');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { outputStyle: 'terse' });
});

test('setOutputStyle refuses a malformed file, names it and leaves it unchanged', () => {
  const file = path.join(tmp(), 'settings.local.json');
  fs.writeFileSync(file, '{ "model": ');
  assert.throws(() => setOutputStyle(file, 'terse'), (e: Error) => e.message.includes(file));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ "model": ');
});

test('styleName is the frontmatter name, else the file name without .md', () => {
  const dir = tmp();
  const named = path.join(dir, 'file-name.md');
  fs.writeFileSync(named, '---\nname: Fancy Style\ndescription: x\n---\nBody\n');
  assert.equal(styleName(named), 'Fancy Style');
  const bare = path.join(dir, 'terse.md');
  fs.writeFileSync(bare, 'Body only\n');
  assert.equal(styleName(bare), 'terse');
});
