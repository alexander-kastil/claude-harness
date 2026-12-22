import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIMITS_CACHE_MS, LimitsCache, capWindows, splitByModel, windowSpan, withBreakdown, withCaps, withSpend, READ_TIMEOUT_MS, UNAVAILABLE, USAGE_REQUEST, parseUsage, readUsageLimits, type SpawnLines, type UsageLimits
} from '../../src/usage-limits';

// 5.4: the spec's scenarios, in local time
const at = (day: number, h: number, m = 0, month = 11) => new Date(2026, month, day, h, m).getTime();

test('capWindows: rolling 5 hours sums the responses inside it', () => {
  const spend = [{ at: at(2, 13), cost: 4 }, { at: at(2, 15, 30), cost: 2.2 }];
  const [w] = capWindows(spend, { fiveHour: 10 }, at(2, 17));
  assert.equal(w.label, 'Last 5 hours');
  assert.ok(Math.abs((w.spent ?? 0) - 6.2) < 1e-9);
  assert.equal(w.cap, 10);
  assert.ok(Math.abs(w.utilization - 0.62) < 1e-9);
  assert.equal(w.resetsAt, undefined);
});

test('capWindows: a response that left the rolling window no longer counts', () => {
  const spend = [{ at: at(2, 13), cost: 4 }, { at: at(2, 15, 30), cost: 2.2 }];
  const [w] = capWindows(spend, { fiveHour: 10 }, at(2, 18, 30));
  assert.ok(Math.abs((w.spent ?? 0) - 2.2) < 1e-9);
  assert.ok(Math.abs(w.utilization - 0.22) < 1e-9);
});

test('capWindows: the month starts on the 1st and resets on the next 1st', () => {
  const spend = [{ at: at(30, 12, 0, 10), cost: 80 }, { at: at(1, 9), cost: 15 }];
  const [w] = capWindows(spend, { month: 100 }, at(2, 10));
  assert.equal(w.label, 'This month');
  assert.equal(w.spent, 15);
  assert.equal(w.utilization, 0.15);
  assert.equal(w.resetsAt, new Date(2027, 0, 1).getTime());
});

test('capWindows: rolling 30 days, between the 7-day window and the month', () => {
  const now = at(2, 10);
  const DAY = 24 * 60 * 60 * 1000;
  const spend = [{ at: now - 31 * DAY, cost: 20 }, { at: now - 10 * DAY, cost: 12 }];
  const ws = capWindows(spend, { sevenDay: 5, thirtyDay: 50, month: 100 }, now);
  assert.deepEqual(ws.map(w => w.id), ['seven_day', 'thirty_day', 'month']);
  const w = ws[1];
  assert.equal(w.label, 'Last 30 days');
  assert.equal(w.spent, 12);
  assert.equal(w.utilization, 0.24);
  assert.equal(w.resetsAt, undefined);
});

test('capWindows: only set caps give a window, 0 is no cap', () => {
  const ws = capWindows([{ at: at(2, 9), cost: 1 }], { fiveHour: 0, month: 50 }, at(2, 10));
  assert.deepEqual(ws.map(w => w.id), ['month']);
  assert.deepEqual(capWindows([], {}, at(2, 10)), []);
});

test('capWindows: over the cap keeps the real share', () => {
  const [w] = capWindows([{ at: at(2, 9), cost: 12.5 }], { sevenDay: 10 }, at(2, 10));
  assert.equal(w.utilization, 1.25);
});

// 5.5
test('withCaps ignores the caps on a subscription and does not read spend', async () => {
  const sub = parseUsage(PRO, at(2, 10));
  let reads = 0;
  const l = await withCaps(sub, { month: 50 }, async () => (reads++, []));
  assert.equal(l, sub);
  assert.equal(reads, 0);
});

test('withCaps gives an API key sign-in its cap windows, and none without caps', async () => {
  const api = parseUsage({ subscription_type: null, rate_limits_available: false }, at(2, 10));
  const l = await withCaps(api, { month: 50 }, async () => [{ at: at(2, 9), cost: 5 }]);
  assert.deepEqual(l.windows.map(w => [w.id, w.utilization]), [['month', 0.1]]);
  assert.deepEqual((await withCaps(api, {}, async () => [])).windows, []);
});

// 5.3
test('LimitsCache reuses a fresh read, reads again when stale or forced, and shares a running read', async () => {
  let clock = 1000;
  let reads = 0;
  const cache = new LimitsCache(async (): Promise<UsageLimits> => ({ auth: 'subscription', windows: [], checkedAt: clock + reads++ * 0 }), () => clock);
  const [a, b] = await Promise.all([cache.get(), cache.get()]);
  assert.equal(reads, 1);
  assert.equal(a, b);
  clock += LIMITS_CACHE_MS - 1;
  await cache.get();
  assert.equal(reads, 1, 'fresh cache skips the spawn');
  await cache.get(true);
  assert.equal(reads, 2, 'force bypasses the cache');
  clock += LIMITS_CACHE_MS;
  await cache.get();
  assert.equal(reads, 3, 'stale cache reads again');
  cache.clear();
  await cache.get();
  assert.equal(reads, 4, 'clear drops the cache');
});

// Shape recorded in the spike (task 5.1), Claude Code 2.1.334 on a Pro plan; trimmed.
const PRO = {
  session: { total_cost_usd: 0, model_usage: {} },
  subscription_type: 'pro',
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 28, utilization_precise: 27.4, resets_at: '2026-12-02T20:20:00.370849+00:00' },
    seven_day: { utilization: 19, utilization_precise: 18.9, resets_at: '2026-12-07T08:00:00.370871+00:00' },
    seven_day_opus: null,
    seven_day_sonnet: null,
    seven_day_oauth_apps: null,
    tangelo: null
  }
};

// 5.2
test('parseUsage keeps known windows in order, with precise utilization and reset time', () => {
  const l = parseUsage(PRO, 1);
  assert.equal(l.auth, 'subscription');
  assert.equal(l.plan, 'pro');
  assert.deepEqual(l.windows.map(w => w.id), ['five_hour', 'seven_day']);
  assert.equal(l.windows[0].label, 'Session (5 hr)');
  assert.ok(Math.abs(l.windows[0].utilization - 0.274) < 1e-9);
  assert.equal(l.windows[0].resetsAt, Date.parse('2026-12-02T20:20:00.370Z'));
  assert.equal(l.error, undefined);
});

test('parseUsage orders windows by the known list, not by the response', () => {
  const l = parseUsage({ ...PRO, rate_limits: { seven_day: PRO.rate_limits.seven_day, five_hour: PRO.rate_limits.five_hour } }, 1);
  assert.deepEqual(l.windows.map(w => w.id), ['five_hour', 'seven_day']);
});

test('parseUsage reads no plan and no limits as an API key sign-in', () => {
  const l = parseUsage({ session: {}, subscription_type: null, rate_limits_available: false, rate_limits: null }, 1);
  assert.equal(l.auth, 'apiKey');
  assert.deepEqual(l.windows, []);
  assert.equal(l.error, undefined);
});

test('parseUsage reports an unknown shape as unavailable', () => {
  for (const bad of [undefined, null, 'x', [], { something: 1 }]) {
    const l = parseUsage(bad, 1);
    assert.equal(l.auth, 'unknown');
    assert.equal(l.error, UNAVAILABLE);
  }
});

/** A fake process: answers with `lines` after the request, or ends with `exit`. */
function fake(lines: string[], exit?: { code: number | null; error?: string }): { spawn: SpawnLines; input: string[][]; stopped: () => number } {
  const input: string[][] = [];
  let stops = 0;
  const spawn: SpawnLines = (req, onLine, timeoutMs) => {
    assert.equal(timeoutMs, READ_TIMEOUT_MS);
    input.push(req);
    let end: (v: { code: number | null; error?: string }) => void = () => {};
    const done = new Promise<{ code: number | null; error?: string }>(r => (end = r));
    queueMicrotask(() => {
      for (const l of lines) onLine(l);
      if (exit) end(exit);
    });
    return { done, stop: () => { stops++; end({ code: 0 }); } };
  };
  return { spawn, input, stopped: () => stops };
}

const response = (subtype: string, body: unknown, id = 'harness-usage') =>
  JSON.stringify({ type: 'control_response', response: { subtype, request_id: id, response: body } });

test('readUsageLimits sends only the usage request and stops the process on the answer', async () => {
  const f = fake(['not json', '{"type":"system"}', response('success', PRO)]);
  const l = await readUsageLimits(f.spawn, () => 5);
  assert.deepEqual(f.input, [[USAGE_REQUEST]]);
  assert.equal(JSON.parse(USAGE_REQUEST).request.subtype, 'get_usage');
  assert.equal(l.auth, 'subscription');
  assert.equal(l.checkedAt, 5);
  assert.equal(f.stopped(), 1);
});

test('readUsageLimits handles an API key answer', async () => {
  const l = await readUsageLimits(fake([response('success', { subscription_type: null, rate_limits_available: false })]).spawn);
  assert.equal(l.auth, 'apiKey');
});

test('readUsageLimits ignores answers to other requests', async () => {
  const l = await readUsageLimits(fake([response('success', PRO, 'other')], { code: 0 }).spawn);
  assert.equal(l.auth, 'unknown');
  assert.ok(l.error);
});

test('readUsageLimits reports an error answer as unavailable', async () => {
  const err = JSON.stringify({ type: 'control_response', response: { subtype: 'error', request_id: 'harness-usage', error: 'Unsupported' } });
  const l = await readUsageLimits(fake([err]).spawn);
  assert.equal(l.error, UNAVAILABLE);
});

test('readUsageLimits reports claude missing', async () => {
  const l = await readUsageLimits(fake([], { code: null, error: 'Claude Code was not found.' }).spawn);
  assert.equal(l.error, 'Claude Code was not found.');
  assert.deepEqual(l.windows, []);
});

test('readUsageLimits reports a timeout', async () => {
  const l = await readUsageLimits(fake([], { code: null }).spawn);
  assert.equal(l.error, 'Claude Code did not answer in time.');
});

test('readUsageLimits reports a process that exits without answering', async () => {
  const l = await readUsageLimits(fake([], { code: 1 }).spawn);
  assert.match(l.error ?? '', /exited early/);
});

// usage-limits-model-breakdown: the used share of a window split by model
const close = (a: number | undefined, b: number) => assert.ok(Math.abs((a ?? NaN) - b) < 1e-9, `${a} != ${b}`);

test('splitByModel: a subscription session splits its percentage by local cost, costliest first', () => {
  const now = at(2, 18);
  const w = { id: 'five_hour', label: 'Session (5 hr)', utilization: 0.05, resetsAt: at(2, 21) };
  const spend = [{ at: at(2, 17), cost: 4, model: 'claude-sonnet-5-5' }, { at: at(2, 16, 30), cost: 6, model: 'claude-opus-5-5' }];
  const { models } = splitByModel(w, spend, now);
  assert.deepEqual(models?.map(m => m.model), ['claude-opus-5-5', 'claude-sonnet-5-5']);
  close(models?.[0].share, 0.03);
  close(models?.[0].cost, 6);
  close(models?.[1].share, 0.02);
  close(models?.reduce((n, m) => n + m.share, 0), 0.05);
});

test('splitByModel: an API key cap splits against the cap', () => {
  const spend = [{ at: at(2, 13), cost: 4, model: 'opus' }, { at: at(2, 15, 30), cost: 2.2, model: 'haiku' }];
  const now = at(2, 17);
  const [w] = capWindows(spend, { fiveHour: 10 }, now);
  const { models } = splitByModel(w, spend, now);
  close(models?.[0].share, 0.4);
  close(models?.[1].share, 0.22);
});

test('splitByModel: a response before the window starts is not counted', () => {
  const w = { id: 'five_hour', label: 'Session (5 hr)', utilization: 0.1, resetsAt: at(2, 21) };
  const spend = [{ at: at(2, 15, 30), cost: 3, model: 'opus' }, { at: at(2, 17), cost: 1, model: 'sonnet' }];
  const { models } = splitByModel(w, spend, at(2, 18));
  assert.deepEqual(models?.map(m => m.model), ['sonnet']);
  close(models?.[0].share, 0.1);
});

test('windowSpan: from the reset minus the length, rolling without a reset, the local month', () => {
  assert.equal(windowSpan('five_hour', at(2, 21), at(2, 18)), at(2, 16));
  assert.equal(windowSpan('five_hour', undefined, at(2, 18)), at(2, 13));
  assert.equal(windowSpan('month', new Date(2027, 0, 1).getTime(), at(2, 10)), at(1, 0));
  assert.equal(windowSpan('seven_day_opus', undefined, at(2, 10)), undefined);
});

test('splitByModel: the month cap counts from the 1st', () => {
  const spend = [{ at: at(30, 12, 0, 10), cost: 80, model: 'opus' }, { at: at(1, 9), cost: 15, model: 'sonnet' }];
  const now = at(2, 10);
  const [w] = capWindows(spend, { month: 100 }, now);
  const { models } = splitByModel(w, spend, now);
  assert.deepEqual(models?.map(m => m.model), ['sonnet']);
  close(models?.[0].share, 0.15);
});

test('splitByModel: no breakdown without local spend or for a per-model window', () => {
  const week = { id: 'seven_day', label: 'Weekly (7 day)', utilization: 0.12, resetsAt: at(7, 9) };
  assert.equal(splitByModel(week, [], at(2, 10)).models, undefined);
  const opus = { id: 'seven_day_opus', label: 'Weekly Opus', utilization: 0.3, resetsAt: at(7, 9) };
  assert.equal(splitByModel(opus, [{ at: at(2, 9), cost: 5, model: 'opus' }], at(2, 10)).models, undefined);
});

test('withBreakdown: every window of the limits, at the time they were checked', () => {
  const limits: UsageLimits = {
    auth: 'subscription',
    checkedAt: at(2, 18),
    windows: [
      { id: 'five_hour', label: 'Session (5 hr)', utilization: 0.05, resetsAt: at(2, 21) },
      { id: 'seven_day_opus', label: 'Weekly Opus', utilization: 0.3, resetsAt: at(7, 9) }
    ]
  };
  const out = withBreakdown(limits, [{ at: at(2, 17), cost: 2, model: 'opus' }]);
  assert.equal(out.windows[0].models?.length, 1);
  assert.equal(out.windows[1].models, undefined);
});

test('withBreakdown: the shares of every window add up to its percentage', () => {
  const now = at(2, 18);
  const limits: UsageLimits = {
    auth: 'subscription', checkedAt: now,
    windows: [
      { id: 'five_hour', label: 'Session (5 hr)', utilization: 0.07, resetsAt: at(2, 21) },
      { id: 'seven_day', label: 'Weekly (7 day)', utilization: 0.31, resetsAt: at(7, 9) }
    ]
  };
  const spend = [
    { at: at(2, 17), cost: 1.37, model: 'opus' }, { at: at(2, 16, 10), cost: 0.83, model: 'sonnet' },
    { at: at(2, 17, 40), cost: 0.29, model: 'haiku' }, { at: at(1, 12), cost: 3.1, model: 'opus' }
  ];
  for (const w of withBreakdown(limits, spend).windows) {
    assert.ok(w.models?.length, w.id);
    close(w.models?.reduce((n, m) => n + m.share, 0), w.utilization);
  }
});

test('withSpend: a failed spend read leaves the limits as read, and a failed breakdown keeps the caps', async () => {
  const api: UsageLimits = { auth: 'apiKey', checkedAt: at(2, 10), windows: [] };
  const failing = async (): Promise<never> => { throw new Error('EACCES'); };
  assert.deepEqual(await withSpend(api, { month: 50 }, failing), api);
  const sub: UsageLimits = { auth: 'subscription', checkedAt: at(2, 18), windows: [{ id: 'five_hour', label: 'Session (5 hr)', utilization: 0.05, resetsAt: at(2, 21) }] };
  assert.deepEqual(await withSpend(sub, {}, failing), sub);
  let reads = 0;
  const once = async () => { if (reads++) throw new Error('second read'); return [{ at: at(2, 9), cost: 5, model: 'opus' }]; };
  const capped = await withSpend(api, { month: 50 }, once);
  assert.equal(capped.windows[0].id, 'month');
  assert.equal(capped.windows[0].models, undefined);
});
