import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKILLS_EXTENSION, describeServer, readResource } from '../../src/probe';

const init = (capabilities: object) => ({ id: 1, result: { serverInfo: { name: 's', version: '1' }, capabilities } });

// A caller that answers from a table and records every method it was asked.
const caller = (answers: Record<string, object[]>) => {
  const asked: string[] = [];
  const pages = new Map<string, number>();
  return {
    asked,
    call: async (method: string, params: object) => {
      asked.push(method);
      const list = answers[method] ?? [];
      const at = (params as { cursor?: string }).cursor ? Number((params as { cursor: string }).cursor) : 0;
      pages.set(method, at);
      return { result: list[at] as Record<string, unknown> };
    },
  };
};

test('a resource is read over the same session, and a skill carries its files from the manifest', async () => {
  const http = await import('node:http');
  const seen: string[] = [];
  const server = http.createServer((q, r) => {
    let body = '';
    q.on('data', c => (body += c));
    q.on('end', () => {
      const msg = JSON.parse(body || '{}') as { id?: number; method?: string; params?: { uri?: string } };
      seen.push(`${msg.method}:${q.headers['x-key'] ?? ''}`);
      if (msg.id === undefined) return r.writeHead(202).end();
      const result = msg.method === 'resources/read' ? { contents: [{ uri: msg.params?.uri, text: '# the skill' }] } : { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 's' } };
      r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    });
  });
  await new Promise<void>(res => server.listen(0, '127.0.0.1', res));
  try {
    const text = await readResource(`http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`, { 'x-key': 'k' }, 'skill://a/SKILL.md');
    assert.equal(text, '# the skill');
    assert.ok(seen.includes('resources/read:k'), 'the probe\'s headers are sent');
  } finally {
    server.close();
  }
  const c = caller({ 'tools/list': [{ tools: [] }], 'skills/list': [{ skills: [{ uri: 'skill://a/SKILL.md', frontmatter: { name: 'a', description: 'd' }, resources: [{ uri: 'skill://a/SKILL.md' }, { uri: 'skill://a/references/x.md' }] }, { uri: 'skill://b/SKILL.md', frontmatter: { name: 'b', description: 'd' }, resources: 'dynamic' }] }] });
  const info = await describeServer(init({ extensions: { [SKILLS_EXTENSION]: {} } }), c.call);
  assert.deepEqual(info.skills?.map(s => s.resources), [['SKILL.md', 'references/x.md'], undefined]);
});

test('a server without the prompts capability or the Skills extension is asked for tools only', async () => {
  const c = caller({ 'tools/list': [{ tools: [{ name: 'a', description: ' d ' }] }], 'prompts/list': [{ prompts: [{ name: 'p' }] }], 'skills/list': [{ skills: [] }] });
  const info = await describeServer(init({ tools: {} }), c.call);
  assert.deepEqual(c.asked, ['tools/list']);
  assert.deepEqual(info.tools, [{ name: 'a', description: 'd' }]);
  assert.equal(info.prompts, undefined);
  assert.equal(info.skills, undefined);
  assert.equal(info.elicitation?.state, 'unknown', 'elicitation is not declared by servers, so it is never guessed');
});

test('prompts with their arguments and skills from skills/list are read, following nextCursor', async () => {
  const c = caller({
    'tools/list': [{ tools: [] }],
    'prompts/list': [{ prompts: [{ name: 'close', description: 'Month end', arguments: [{ name: 'month', required: true }, { name: 'cur' }] }], nextCursor: '1' }, { prompts: [{ name: 'second' }] }],
    'skills/list': [{ skills: [{ uri: 'skill://x/SKILL.md', frontmatter: { name: 'x', description: 'Does x.' }, resources: 'dynamic' }] }],
  });
  const info = await describeServer(init({ prompts: {}, extensions: { [SKILLS_EXTENSION]: {} } }), c.call);
  assert.deepEqual(info.prompts, [
    { name: 'close', description: 'Month end', arguments: [{ name: 'month', required: true }, { name: 'cur', required: false }] },
    { name: 'second', description: '', arguments: [] },
  ]);
  assert.deepEqual(info.skills, [{ name: 'x', description: 'Does x.', uri: 'skill://x/SKILL.md', resources: undefined }]);
});
