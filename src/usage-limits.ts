// Usage limits: how much of the subscription's session and weekly limits is used, read from the `claude` CLI itself
// (`get_usage` control request in SDK mode), and, for API key sign-ins, spend against caps the user sets.
// No node imports: the host injects the process, and the webview uses the types.

export type LimitsAuth = 'subscription' | 'apiKey' | 'unknown';

export interface LimitWindow {
  id: string;
  label: string;
  /** Used share, 0..1; may exceed 1 for a cap that was passed. */
  utilization: number;
  /** Epoch ms of the reset; absent for rolling windows. */
  resetsAt?: number;
  /** API key caps only: spend in the window and the cap, in USD. */
  spent?: number;
  cap?: number;
  /** How the used share splits by model, from this machine's transcripts, costliest first; absent without local spend. */
  models?: ModelShare[];
}

/** One model's part of a window: its cost at API list prices and its slice of `utilization` (the slices add up to it). */
export interface ModelShare {
  model: string;
  cost: number;
  share: number;
}

export interface UsageLimits {
  auth: LimitsAuth;
  windows: LimitWindow[];
  /** Plan name as the CLI reports it (`pro`, `max`), subscriptions only. */
  plan?: string;
  checkedAt: number;
  /** Why the limits could not be read. */
  error?: string;
}

/** Windows shown, in this order; the CLI reports many more keys, mostly internal and null. */
export const KNOWN_WINDOWS: { id: string; label: string }[] = [
  { id: 'five_hour', label: 'Session (5 hr)' },
  { id: 'seven_day', label: 'Weekly (7 day)' },
  { id: 'seven_day_opus', label: 'Weekly Opus' },
  { id: 'seven_day_sonnet', label: 'Weekly Sonnet' }
];

export const CONSOLE_LIMITS_URL = 'https://console.anthropic.com/settings/limits';
export const UNAVAILABLE ='Limits are unavailable with this Claude Code version.';
export const READ_TIMEOUT_MS = 20000;
export const LIMITS_CACHE_MS = 2 * 60 * 1000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The `response` object of a successful `get_usage` control response, read into windows and the sign-in kind. */
export function parseUsage(response: unknown, now: number): UsageLimits {
  if (!isObject(response) || !('rate_limits_available' in response || 'subscription_type' in response)) {
    return { auth: 'unknown', windows: [], checkedAt: now, error: UNAVAILABLE };
  }
  const plan = typeof response.subscription_type === 'string' ? response.subscription_type : undefined;
  const available = response.rate_limits_available === true;
  // Same rule as the official extension: no limits and no plan means an API key (or cloud provider) sign-in.
  if (!available && !plan) return { auth: 'apiKey', windows: [], checkedAt: now };
  const limits = isObject(response.rate_limits) ? response.rate_limits : {};
  const windows: LimitWindow[] = [];
  for (const { id, label } of KNOWN_WINDOWS) {
    const w = limits[id];
    if (!isObject(w) || typeof w.utilization !== 'number') continue;
    const precise = typeof w.utilization_precise === 'number' ? w.utilization_precise : w.utilization;
    const resetsAt = typeof w.resets_at === 'string' ? Date.parse(w.resets_at) : Number.NaN;
    windows.push({ id, label, utilization: precise / 100, ...(Number.isFinite(resetsAt) ? { resetsAt } : {}) });
  }
  return { auth: 'subscription', windows, plan, checkedAt: now };
}

/** One priced response from the local transcripts. */
export interface SpendEntry {
  at: number;
  cost: number;
  model?: string;
}

/** USD caps for API key sign-ins; unset or 0 means no cap. */
export interface ApiCaps {
  fiveHour?: number;
  sevenDay?: number;
  thirtyDay?: number;
  month?: number;
}

const HOUR = 60 * 60 * 1000;
/** Long enough to cover the longest cap window, a 31-day month. */
export const RECENT_SPEND_MS = 31 * 24 * HOUR;

const WINDOW_MS: Record<string, number> = { five_hour: 5 * HOUR, seven_day: 7 * 24 * HOUR, thirty_day: 30 * 24 * HOUR };

/** Start of the span a window counts: the local month from the 1st, the window's length before its reset, or rolling to `now`. */
export function windowSpan(id: string, resetsAt: number | undefined, now: number): number | undefined {
  if (id === 'month') {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  }
  const length = WINDOW_MS[id];
  if (length === undefined) return undefined;
  return resetsAt === undefined ? now - length : resetsAt - length;
}

/** Spend against each set cap: 5 hours, 7 days and 30 days rolling to `now`, the month from the 1st in local time. */
export function capWindows(spend: SpendEntry[], caps: ApiCaps, now: number): LimitWindow[] {
  const d = new Date(now);
  const nextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  const defs: { id: string; label: string; cap?: number; resetsAt?: number }[] = [
    { id: 'five_hour', label: 'Last 5 hours', cap: caps.fiveHour },
    { id: 'seven_day', label: 'Last 7 days', cap: caps.sevenDay },
    { id: 'thirty_day', label: 'Last 30 days', cap: caps.thirtyDay },
    { id: 'month', label: 'This month', cap: caps.month, resetsAt: nextMonth }
  ];
  const out: LimitWindow[] = [];
  for (const { id, label, cap, resetsAt } of defs) {
    if (typeof cap !== 'number' || cap <= 0) continue;
    const since = windowSpan(id, undefined, now) ?? now;
    const spent = spend.reduce((sum, e) => (e.at > since && e.at <= now ? sum + e.cost : sum), 0);
    out.push({ id, label, utilization: spent / cap, spent, cap, ...(resetsAt === undefined ? {} : { resetsAt }) });
  }
  return out;
}

/** Windows of one model family: their whole share is that model's, so they get no breakdown. */
const PER_MODEL = new Set(['seven_day_opus', 'seven_day_sonnet']);

/** The window with its used share split by model in proportion to the local cost inside its span; unchanged when there is none. */
export function splitByModel(w: LimitWindow, spend: SpendEntry[], now: number): LimitWindow {
  if (PER_MODEL.has(w.id)) return w;
  // A cap window has no real reset to count back from (the month's is the next 1st): it counts its rolling span.
  const since = windowSpan(w.id, w.cap === undefined ? w.resetsAt : undefined, now);
  if (since === undefined) return w;
  const costs = new Map<string, number>();
  for (const e of spend) if (e.at > since && e.at <= now) costs.set(e.model ?? 'other', (costs.get(e.model ?? 'other') ?? 0) + e.cost);
  const total = [...costs.values()].reduce((a, b) => a + b, 0);
  if (!(total > 0)) return w;
  const models = [...costs].map(([model, cost]) => ({ model, cost, share: (w.utilization * cost) / total })).sort((a, b) => b.cost - a.cost || a.model.localeCompare(b.model));
  return { ...w, models };
}

/** Every window of the limits with its breakdown by model. */
export const withBreakdown = (limits: UsageLimits, spend: SpendEntry[]): UsageLimits =>
  limits.windows.length ? { ...limits, windows: limits.windows.map(w => splitByModel(w, spend, limits.checkedAt)) } : limits;

/** An API key sign-in gets the cap windows; a subscription keeps the CLI's windows and ignores the caps. */
export async function withCaps(limits: UsageLimits, caps: ApiCaps, spend: () => Promise<SpendEntry[]>): Promise<UsageLimits> {
  if (limits.auth !== 'apiKey' || !(caps.fiveHour || caps.sevenDay || caps.thirtyDay || caps.month)) return limits;
  return { ...limits, windows: capWindows(await spend(), caps, limits.checkedAt) };
}

/**
 * The limits with their caps and per-model breakdown from one shared spend read. A failed read never breaks the
 * block: without the caps it gives back the limits as read, without the breakdown the capped limits.
 */
export async function withSpend(limits: UsageLimits, caps: ApiCaps, spend: () => Promise<SpendEntry[]>): Promise<UsageLimits> {
  let capped: UsageLimits;
  try {
    capped = await withCaps(limits, caps, spend);
  } catch {
    return limits;
  }
  if (!capped.windows.length) return capped;
  try {
    return withBreakdown(capped, await spend());
  } catch {
    return capped;
  }
}

/** The last read, kept in memory for `LIMITS_CACHE_MS`: a fresh one is reused, `force` reads again, two callers share one read. */
export class LimitsCache {
  private last: UsageLimits | undefined;
  private running: Promise<UsageLimits> | undefined;

  constructor(
    private readonly reader: () => Promise<UsageLimits>,
    private readonly now: () => number = Date.now
  ) {}

  get(force = false): Promise<UsageLimits> {
    const last = this.last;
    if (!force && last && this.now() - last.checkedAt < LIMITS_CACHE_MS) return Promise.resolve(last);
    this.running ??= this.reader()
      .then(l => (this.last = l))
      .finally(() => (this.running = undefined));
    return this.running;
  }

  clear(): void {
    this.last = undefined;
  }

  /** The last read, however old, without reading. */
  peek(): UsageLimits | undefined {
    return this.last;
  }
}

/** Starts `claude` in SDK mode, writes `input` lines and hands every stdout line to `onLine` until `stop` is called. */
export type SpawnLines = (input: string[], onLine: (line: string) => void, timeoutMs: number) => {
  done: Promise<{ code: number | null; error?: string }>;
  stop: () => void;
};

const REQUEST_ID = 'harness-usage';
export const USAGE_REQUEST = JSON.stringify({ type: 'control_request', request_id: REQUEST_ID, request: { subtype: 'get_usage' } });

/** Asks the CLI for its usage and parses the answer; the process is stopped as soon as the answer arrives. */
export function readUsageLimits(spawnLines: SpawnLines, now: () => number = Date.now): Promise<UsageLimits> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (limits: UsageLimits): void => {
      if (settled) return;
      settled = true;
      proc.stop();
      resolve(limits);
    };
    const proc = spawnLines([USAGE_REQUEST], line => {
      let msg: unknown;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!isObject(msg) || msg.type !== 'control_response' || !isObject(msg.response)) return;
      const r = msg.response;
      if (r.request_id !== REQUEST_ID) return;
      if (r.subtype === 'success') finish(parseUsage(r.response, now()));
      else finish({ auth: 'unknown', windows: [], checkedAt: now(), error: UNAVAILABLE });
    }, READ_TIMEOUT_MS);
    proc.done.then(
      ({ code, error }) =>
        finish({
          auth: 'unknown',
          windows: [],
          checkedAt: now(),
          error: error ?? (code === null ? 'Claude Code did not answer in time.' : 'Claude Code was not found or exited early.')
        }),
      () => finish({ auth: 'unknown', windows: [], checkedAt: now(), error: 'Claude Code was not found.' })
    );
  });
}
