import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_THRESHOLDS, elapsedOf, levelOf, paceOf, paceText, periodOf } from '../../src/shared/usage-pace';

const HOUR = 3600_000;
const now = Date.UTC(2026, 11, 3, 12);

test('levels follow the default thresholds', () => {
  assert.equal(levelOf(0.74), 'ok');
  assert.equal(levelOf(0.8), 'high');
  assert.equal(levelOf(0.92), 'critical');
  assert.deepEqual(DEFAULT_THRESHOLDS, { warn: 75, crit: 90 });
});

test('levels follow configured thresholds', () => {
  assert.equal(levelOf(0.65, { warn: 60, crit: 85 }), 'high');
  assert.equal(levelOf(0.86, { warn: 60, crit: 85 }), 'critical');
});

test('the session elapsed share counts back from its reset', () => {
  assert.equal(elapsedOf({ id: 'five_hour', resetsAt: now + HOUR }, now), 80);
});

test('a rolling window has no elapsed share and no pace', () => {
  assert.equal(elapsedOf({ id: 'five_hour' }, now), undefined);
  assert.deepEqual(paceOf({ id: 'seven_day', utilization: 0.4 }, now), { elapsed: undefined, word: undefined, projected: undefined });
});

test('ahead of pace with a projection', () => {
  const p = paceOf({ id: 'five_hour', resetsAt: now + 4 * HOUR, utilization: 0.4 }, now);
  assert.equal(p.word, 'Ahead of pace');
  assert.equal(paceText(p), 'Ahead of pace · 200% at reset');
});

test('on pace and under pace', () => {
  assert.equal(paceOf({ id: 'five_hour', resetsAt: now + 2.5 * HOUR, utilization: 0.5 }, now).word, 'On pace');
  assert.equal(paceOf({ id: 'five_hour', resetsAt: now + 2.5 * HOUR, utilization: 0.24 }, now).word, 'Under pace');
});

test('too early to project', () => {
  const week = periodOf('seven_day')!;
  const p = paceOf({ id: 'seven_day', resetsAt: now + week * 0.98, utilization: 0.01 }, now);
  assert.equal(paceText(p), 'On pace');
});

test('a critical window says Critical', () => {
  assert.equal(paceOf({ id: 'five_hour', resetsAt: now + HOUR, utilization: 0.95 }, now).word, 'Critical');
});

test('the month cap spans its calendar month', () => {
  const reset = new Date(2027, 0, 1).getTime();
  assert.equal(periodOf('month', reset), reset - new Date(2026, 11, 1).getTime());
});
