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

/** Spend against each set cap: 5 hours, 7 days and 30 days rolling to `now`, the month from the 1st in local time. */
export function capWindows(spend: SpendEntry[], caps: ApiCaps, now: number): LimitWindow[] {
  const d = new Date(now);
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const nextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  const defs: { id: string; label: string; cap?: number; since: number; resetsAt?: number }[] = [
    { id: 'five_hour', label: 'Last 5 hours', cap: caps.fiveHour, since: now - 5 * HOUR },
    { id: 'seven_day', label: 'Last 7 days', cap: caps.sevenDay, since: now - 7 * 24 * HOUR },
    { id: 'thirty_day', label: 'Last 30 days', cap: caps.thirtyDay, since: now - 30 * 24 * HOUR },
    { id: 'month', label: 'This month', cap: caps.month, since: monthStart, resetsAt: nextMonth }
  ];
  const out: LimitWindow[] = [];
  for (const { id, label, cap, since, resetsAt } of defs) {
    if (typeof cap !== 'number' || cap <= 0) continue;
    const spent = spend.reduce((sum, e) => (e.at > since && e.at <= now ? sum + e.cost : sum), 0);
    out.push({ id, label, utilization: spent / cap, spent, cap, ...(resetsAt === undefined ? {} : { resetsAt }) });
  }
  return out;
}

/** An API key sign-in gets the cap windows; a subscription keeps the CLI's windows and ignores the caps. */
export async function withCaps(limits: UsageLimits, caps: ApiCaps, spend: () => Promise<SpendEntry[]>): Promise<UsageLimits> {
  if (limits.auth !== 'apiKey' || !(caps.fiveHour || caps.sevenDay || caps.thirtyDay || caps.month)) return limits;
  return { ...limits, windows: capWindows(await spend(), caps, limits.checkedAt) };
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
