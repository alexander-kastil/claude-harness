import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { scanElicitation } from '../../src/mcp-elicitation';

const tree = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-elicit-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
};

test('a server whose source calls ElicitAsync is found with its file and line; bin, obj and node_modules are skipped', () => {
  const root = tree({
    'src/Tools/A.cs': 'class A {\n  void M(IMcpServer server) {\n    var caps = server.ClientCapabilities?.Elicitation;\n  }\n}\n',
    'node_modules/x/index.js': 'elicitInput()',
    'obj/gen.cs': 'ElicitAsync',
  });
  try {
    assert.deepEqual(scanElicitation(root), { file: 'src/Tools/A.cs', line: 3 });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('TypeScript and Python calls count, and a source without any gives nothing', () => {
  const ts = tree({ 'server.ts': 'const r = await server.server.elicitInput({ message: "x" });\n' });
  const py = tree({ 'srv/main.py': 'async def t(ctx):\n    r = await ctx.elicit("ok?", None)\n' });
  const none = tree({ 'a.ts': 'export const x = 1;\n' });
  try {
    assert.deepEqual(scanElicitation(ts), { file: 'server.ts', line: 1 });
    assert.deepEqual(scanElicitation(py), { file: 'srv/main.py', line: 2 });
    assert.equal(scanElicitation(none), undefined);
  } finally {
    for (const r of [ts, py, none]) fs.rmSync(r, { recursive: true, force: true });
  }
});
