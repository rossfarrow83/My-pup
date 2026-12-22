/* Overall spend cap for the AI helper: a daily and a monthly limit on answers, so a launch spike (or abuse that gets
   past the per-visitor limit in ratelimit.ts) cannot run up an open-ended Anthropic bill. When a limit is reached the
   Worker answers 503 with { resting: true } and the app says "the helper is resting, try later" (js/ask.js).

   Configuration (wrangler.toml [vars]; all optional, the defaults are ASSUMPTIONS for the owner to change):
     COST_PER_ANSWER_USD    estimated cost of one answer, default "0.06" (an estimate, not a measured price: check the
                            Anthropic Console's usage page after the first real week and set this to what it shows)
     DAILY_SPEND_CAP_USD    default "30"  -> 500 answers a UTC day at $0.06
     MONTHLY_SPEND_CAP_USD  default "300" -> 5,000 answers a UTC calendar month at $0.06
     DAILY_ANSWER_CAP       optional, a cap in answers instead of dollars; the smaller of the two applies
     MONTHLY_ANSWER_CAP     optional, likewise
   "off" switches a cap off. "0" means rest now (a kill switch that needs no code change).
   The Anthropic Console workspace spend limit (worker/ask/README.md step 3) stays the hard stop; this is the soft one.

   Storage: the same Workers KV namespace as the per-visitor limit (RATE_LIMIT). No Durable Object is needed.
   KV allows about one write a second to a single key, so each counter is split over SHARDS keys: an answer adds one to
   a random shard, and a check reads and adds up all of them. KV is eventually consistent (a read can be up to about a
   minute behind a write made elsewhere), and two answers that land on the same shard at the same moment can count as
   one, so the count is approximate and can run a little past the cap during a burst. That is the accepted trade-off;
   docs/launch-capacity.md says how much headroom to leave. Keys: "spend:d:YYYY-MM-DD:n" (kept 3 days) and
   "spend:m:YYYY-MM:n" (kept 40 days). They hold a count only: no question, no visitor, nothing personal. */

export interface BudgetEnv {
  COST_PER_ANSWER_USD?: string;
  DAILY_SPEND_CAP_USD?: string;
  MONTHLY_SPEND_CAP_USD?: string;
  DAILY_ANSWER_CAP?: string;
  MONTHLY_ANSWER_CAP?: string;
}

export const DEFAULTS = { costPerAnswer: 0.06, dailyUsd: 30, monthlyUsd: 300 } as const;
export const SHARDS = 8;
const DAY_TTL = 3 * 86400;
const MONTH_TTL = 40 * 86400;

/** Answers allowed per period; Infinity when no cap applies. */
export interface Caps { day: number; month: number; costPerAnswer: number }

/** A number from a setting: undefined when empty, "off" -> Infinity, otherwise a finite number >= 0 (else the fallback). */
function setting(raw: string | undefined, fallback: number | undefined): number | undefined {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return fallback;
  if (s === "off" || s === "none") return Infinity;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function capsFrom(env: BudgetEnv): Caps {
  const cost = setting(env.COST_PER_ANSWER_USD, DEFAULTS.costPerAnswer);
  const costPerAnswer = cost !== undefined && Number.isFinite(cost) && cost > 0 ? cost : DEFAULTS.costPerAnswer;
  const answersFor = (usd: number | undefined) => (usd === undefined || usd === Infinity ? Infinity : Math.floor(usd / costPerAnswer + 1e-9));
  const pick = (usd: number | undefined, answers: number | undefined) => Math.min(answersFor(usd), answers === undefined ? Infinity : Math.floor(answers));
  return {
    day: pick(setting(env.DAILY_SPEND_CAP_USD, DEFAULTS.dailyUsd), setting(env.DAILY_ANSWER_CAP, undefined)),
    month: pick(setting(env.MONTHLY_SPEND_CAP_USD, DEFAULTS.monthlyUsd), setting(env.MONTHLY_ANSWER_CAP, undefined)),
    costPerAnswer
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
export function periods(nowMs: number): { day: string; month: string; dayEnds: number; monthEnds: number } {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  return {
    day: `${y}-${pad(m + 1)}-${pad(day)}`,
    month: `${y}-${pad(m + 1)}`,
    dayEnds: Date.UTC(y, m, day + 1),
    monthEnds: Date.UTC(y, m + 1, 1)
  };
}

const keys = (prefix: string) => Array.from({ length: SHARDS }, (_, i) => `${prefix}:${i}`);
async function total(kv: KVNamespace, prefix: string): Promise<number> {
  const vals = await Promise.all(keys(prefix).map((k) => kv.get(k)));
  return vals.reduce((s, v) => s + (parseInt(v ?? "0", 10) || 0), 0);
}

export interface Usage {
  day: { answers: number; cap: number; period: string };
  month: { answers: number; cap: number; period: string };
  costPerAnswer: number;
  /** false when a cap is reached */
  allowed: boolean;
  /** seconds until the period that is full starts again (0 when allowed) */
  retryAfter: number;
}

/** Reads the counters. Throws if KV cannot be read; the caller decides what to do then. */
export async function readUsage(kv: KVNamespace, env: BudgetEnv, nowMs: number = Date.now()): Promise<Usage> {
  const caps = capsFrom(env), p = periods(nowMs);
  const [day, month] = await Promise.all([total(kv, `spend:d:${p.day}`), total(kv, `spend:m:${p.month}`)]);
  const dayFull = day >= caps.day, monthFull = month >= caps.month;
  const until = monthFull ? p.monthEnds : dayFull ? p.dayEnds : nowMs;
  return {
    day: { answers: day, cap: caps.day, period: p.day },
    month: { answers: month, cap: caps.month, period: p.month },
    costPerAnswer: caps.costPerAnswer,
    allowed: !dayFull && !monthFull,
    retryAfter: Math.max(0, Math.ceil((until - nowMs) / 1000))
  };
}

/** Counts one answer (one random shard of the day's counter and of the month's). Never throws. */
export async function recordAnswer(kv: KVNamespace, nowMs: number = Date.now(), shard: number = Math.floor(Math.random() * SHARDS)): Promise<void> {
  const p = periods(nowMs), s = Math.min(SHARDS - 1, Math.max(0, shard | 0));
  const bump = async (key: string, ttl: number) => {
    try {
      const n = parseInt((await kv.get(key)) ?? "0", 10) || 0;
      await kv.put(key, String(n + 1), { expirationTtl: ttl });
    } catch {
      console.error(JSON.stringify({ event: "budget_write_failed" }));
    }
  };
  await Promise.all([bump(`spend:d:${p.day}:${s}`, DAY_TTL), bump(`spend:m:${p.month}:${s}`, MONTH_TTL)]);
}

/** Per cent of a cap used, for /health (0 to 100; null when there is no cap). */
export const pct = (answers: number, cap: number): number | null =>
  cap === Infinity ? null : cap <= 0 ? 100 : Math.min(100, Math.round((answers / cap) * 100));

/** A cap as JSON (Infinity is not JSON): null when there is none. */
export const capJson = (cap: number): number | null => (cap === Infinity ? null : cap);
