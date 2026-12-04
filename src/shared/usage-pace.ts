// Level, elapsed share and pace of a usage window, shared by the status bar item (src/quota.ts) and the Current limits
// block (src/webview/usage-limits.ts), so both views judge a window the same way. No node or vscode imports.
import type { LimitWindow } from '../usage-limits';

export type Thresholds = { warn: number; crit: number };
export type Level = 'ok' | 'high' | 'critical';

export const DEFAULT_THRESHOLDS: Thresholds = { warn: 75, crit: 90 };

const HOUR = 3600_000;
const PERIODS: Record<string, number> = { five_hour: 5 * HOUR, seven_day: 7 * 24 * HOUR, seven_day_opus: 7 * 24 * HOUR, seven_day_sonnet: 7 * 24 * HOUR, thirty_day: 30 * 24 * HOUR };

/** Length of a window in ms; the month cap's is the current calendar month's. */
export function periodOf(id: string, resetsAt?: number): number | undefined {
  if (id === 'month' && resetsAt !== undefined) {
    const end = new Date(resetsAt);
    return resetsAt - new Date(end.getFullYear(), end.getMonth() - 1, 1).getTime();
  }
  return PERIODS[id];
}

/** Level of a used share (0..1) against thresholds in percent. */
export const levelOf = (utilization: number, t: Thresholds = DEFAULT_THRESHOLDS): Level => {
  const pct = utilization * 100;
  return pct >= t.crit ? 'critical' : pct >= t.warn ? 'high' : 'ok';
};

/** Share of the window already gone, 0..100; none for a rolling window (no reset) or an unknown length. */
export function elapsedOf(w: Pick<LimitWindow, 'id' | 'resetsAt'>, now: number): number | undefined {
  if (w.resetsAt === undefined) return undefined;
  const period = periodOf(w.id, w.resetsAt);
  if (!period) return undefined;
  return Math.min(100, Math.max(0, 100 - ((w.resetsAt - now) / period) * 100));
}

export type Pace = { elapsed: number | undefined; word: string | undefined; projected: number | undefined };

/**
 * Used share against the share of the window already gone: 40 % used is calm 10 % into a window and urgent 90 % into it.
 * "Ahead of pace", "On pace" or "Under pace" within 10 points; "Critical" past the critical threshold; no projection before 5 %.
 * A rolling window has no pace.
 */
export function paceOf(w: Pick<LimitWindow, 'id' | 'resetsAt' | 'utilization'>, now: number, t: Thresholds = DEFAULT_THRESHOLDS): Pace {
  const pct = w.utilization * 100;
  const elapsed = elapsedOf(w, now);
  const projected = elapsed !== undefined && elapsed >= 5 ? (pct / elapsed) * 100 : undefined;
  if (levelOf(w.utilization, t) === 'critical') return { elapsed, word: 'Critical', projected };
  if (elapsed === undefined) return { elapsed, word: undefined, projected };
  const word = pct > elapsed + 10 ? 'Ahead of pace' : pct < elapsed - 10 ? 'Under pace' : 'On pace';
  return { elapsed, word, projected };
}

/** "Ahead of pace · 85% at reset", "On pace", or empty. */
export const paceText = (p: Pace): string => [p.word, p.projected === undefined ? '' : `${Math.round(p.projected)}% at reset`].filter(Boolean).join(' · ');
