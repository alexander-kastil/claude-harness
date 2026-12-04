// The status bar usage item's text, colour, hover rows and reading state, kept free of vscode so the unit tests can check them.
import type { LimitWindow, UsageLimits } from './usage-limits';
import { countdown } from './countdown';
import { levelOf, paceOf, type Level, type Thresholds } from './shared/usage-pace';

/** Windows of one model family: shown in the hover only, never in the text or the colour. */
export const PER_MODEL = new Set(['seven_day_opus', 'seven_day_sonnet']);

/** Short names in the item's text, in this order. A cap's 7 days is rolling, so it is `7d`, not the plan's `wk`. */
const SUBSCRIPTION: [string, string][] = [['five_hour', '5h'], ['seven_day', 'wk']];
const CAPS: [string, string][] = [['five_hour', '5h'], ['seven_day', '7d'], ['thirty_day', '30d'], ['month', 'mo']];

/** `Usage-Max`, `Usage-Pro`, `Usage-API`, or `Usage` for a subscription the CLI names no plan for. */
export function usageLabel(l: Pick<UsageLimits, 'auth' | 'plan'>): string {
  if (l.auth === 'apiKey') return 'Usage-API';
  const plan = l.plan?.trim();
  return plan ? `Usage-${plan[0].toUpperCase()}${plan.slice(1)}` : 'Usage';
}

/** The plan as the hover's head names it: "Max plan", "API key", or none. */
export function planName(l: Pick<UsageLimits, 'auth' | 'plan'>): string | undefined {
  if (l.auth === 'apiKey') return 'API key';
  const plan = l.plan?.trim();
  return plan ? `${plan[0].toUpperCase()}${plan.slice(1)} plan` : undefined;
}

/** The windows the text and the colour count: the plan's session and week, or every configured cap. */
export function countedWindows(l: UsageLimits): LimitWindow[] {
  return l.windows.filter(w => !PER_MODEL.has(w.id) && (l.auth !== 'apiKey' || w.cap !== undefined));
}

/** `$(dashboard) Usage-Max 5h 24% · wk 40%`; empty when there is nothing to show, which hides the item. */
export function statusText(l: UsageLimits | undefined): string {
  if (!l || l.error) return '';
  const names = l.auth === 'apiKey' ? CAPS : SUBSCRIPTION;
  const counted = countedWindows(l);
  const parts = names.flatMap(([id, short]) => {
    const w = counted.find(x => x.id === id);
    return w ? [`${short} ${Math.round(w.utilization * 100)}%`] : [];
  });
  return parts.length ? `$(dashboard) ${usageLabel(l)} ${parts.join(' · ')}` : '';
}

/** The item's background level: the highest counted window against the thresholds. */
export function itemLevel(l: UsageLimits, t: Thresholds): Level {
  const top = Math.max(...countedWindows(l).map(w => w.utilization), 0);
  return levelOf(top, t);
}

const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString('en-US')}`;

/** One bar of the hover: what it says and draws, before it becomes Markdown and SVG. */
export type HoverRow = {
  label: string;
  percent: number;
  level: Level;
  /** Share of the window gone, for the tick; none for a rolling window. */
  elapsed: number | undefined;
  pace: string | undefined;
  /** Time left to the reset, `hh:mm` or `dd:hh:mm`; empty for a rolling window. */
  left: string;
  /** `$20.00 of $50.00` for a cap; empty otherwise. */
  amount: string;
  /** The first row of its section, which a rule precedes. */
  first: boolean;
};

/** The hover's bars: the plan's windows (or the caps) first, then the per-model windows in their own section. */
export function hoverRows(l: UsageLimits, now: number, t: Thresholds): HoverRow[] {
  const row = (w: LimitWindow, first: boolean): HoverRow => {
    const { elapsed, word } = paceOf(w, now, t);
    return {
      label: w.label,
      percent: w.utilization * 100,
      level: levelOf(w.utilization, t),
      elapsed,
      pace: word,
      left: w.resetsAt === undefined ? '' : countdown(w.resetsAt - now, w.id === 'five_hour'),
      amount: w.cap !== undefined && w.spent !== undefined ? `${usd(w.spent)} of ${usd(w.cap)}` : '',
      first
    };
  };
  return [...countedWindows(l).map((w, i) => row(w, i === 0)), ...l.windows.filter(w => PER_MODEL.has(w.id)).map((w, i) => row(w, i === 0))];
}

/** What the item holds between polls. */
export type Reading = { limits: UsageLimits | undefined; stale: boolean; failures: number };

/** One poll's outcome: a good read replaces the reading; a failed one keeps the last values, marked stale. */
export function nextReading(prev: Reading, read: UsageLimits | undefined): Reading {
  if (read && !read.error) return { limits: read, stale: false, failures: 0 };
  return { limits: prev.limits, stale: !!prev.limits, failures: prev.failures + 1 };
}
