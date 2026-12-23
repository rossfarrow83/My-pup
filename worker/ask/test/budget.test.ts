import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* The overall spend cap (src/budget.ts): the helper rests once the day's or the month's answers reach the cap.
   Claude is mocked as in worker.test.ts; KV is an in-memory stand-in. No network. */
const create = vi.fn();
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic extends actual.default {
    constructor(opts: ConstructorParameters<typeof actual.default>[0]) {
      super(opts);
      (this as unknown as { beta: unknown }).beta = { messages: { create } };
    }
  }
  return { ...actual, default: FakeAnthropic };
});

import worker, { RESTING_MESSAGE, type Env } from "../src/index";
import { CACHE_MS, SHARDS, capsFrom, forgetUsage, periods, pct, readUsage, readUsageCached, recordAnswer } from "../src/budget";

const ORIGIN = "https://rossfarrow83.github.io";

class MemoryKV {
  store = new Map<string, string>();
  puts: { key: string; ttl?: number }[] = [];
  failReads = false;
  failWrites = false;
  reads = 0;
  async get(k: string) { this.reads++; if (this.failReads && k.startsWith("spend:")) throw new Error("kv down"); return this.store.get(k) ?? null; }
  async put(k: string, v: string, o?: { expirationTtl?: number }) { if (this.failWrites) throw new Error("kv 429"); this.puts.push({ key: k, ttl: o?.expirationTtl }); this.store.set(k, v); }
}
let kv: MemoryKV;
const env = (over: Partial<Env> = {}): Env =>
  ({ ANTHROPIC_API_KEY: "test-key", ALLOWED_ORIGINS: ORIGIN, RATE_LIMIT: kv as unknown as KVNamespace, RATE_LIMIT_PER_HOUR: "1000", ...over }) as Env;
const post = (ip = "203.0.113.7") =>
  new Request("https://ask.example.workers.dev/ask", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, "CF-Connecting-IP": ip }, body: JSON.stringify({ question: "When can my puppy go for walks?" }) });
const answer = () => ({
  id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", container: null,
  content: [{ type: "text", text: "After the vaccinations.\nSAFETY: ok", citations: null }],
  stop_reason: "end_turn", stop_details: null, stop_sequence: null,
  usage: { input_tokens: 40, output_tokens: 120, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 1 }, iterations: null }
});
/** Puts n answers into today's and this month's counters, spread over the shards. */
function seed(n: number, which: "d" | "m" | "both" = "both", now = Date.now()) {
  const p = periods(now);
  for (let i = 0; i < SHARDS; i++) {
    const share = Math.floor(n / SHARDS) + (i < n % SHARDS ? 1 : 0);
    if (which !== "m") kv.store.set(`spend:d:${p.day}:${i}`, String(share));
    if (which !== "d") kv.store.set(`spend:m:${p.month}:${i}`, String(share));
  }
  forgetUsage(kv as unknown as KVNamespace);   // changed by hand: the Worker's short memory of the counters is out of date
}

let logs: string[];
beforeEach(() => {
  kv = new MemoryKV();
  create.mockReset();
  create.mockResolvedValue(answer());
  logs = [];
  vi.spyOn(console, "log").mockImplementation((s: unknown) => void logs.push(String(s)));
  vi.spyOn(console, "error").mockImplementation((s: unknown) => void logs.push(String(s)));
});
afterEach(() => vi.restoreAllMocks());

describe("caps from the settings", () => {
  it("defaults: $30 a day and $300 a month at an estimated $0.06 an answer", () => {
    expect(capsFrom({})).toEqual({ day: 500, month: 5000, costPerAnswer: 0.06 });
  });
  it("answer caps and dollar caps: the smaller applies; off removes a cap; 0 rests; nonsense falls back to the default", () => {
    expect(capsFrom({ DAILY_SPEND_CAP_USD: "6", COST_PER_ANSWER_USD: "0.05" }).day).toBe(120);
    expect(capsFrom({ DAILY_SPEND_CAP_USD: "30", DAILY_ANSWER_CAP: "100" }).day).toBe(100);
    expect(capsFrom({ DAILY_SPEND_CAP_USD: "off", DAILY_ANSWER_CAP: "100" }).day).toBe(100);
    expect(capsFrom({ DAILY_SPEND_CAP_USD: "off", MONTHLY_SPEND_CAP_USD: "OFF" })).toMatchObject({ day: Infinity, month: Infinity });
    expect(capsFrom({ DAILY_SPEND_CAP_USD: "0" }).day).toBe(0);
    expect(capsFrom({ DAILY_SPEND_CAP_USD: "lots", COST_PER_ANSWER_USD: "-1" })).toEqual({ day: 500, month: 5000, costPerAnswer: 0.06 });
  });
  it("periods are UTC days and months, with when each ends", () => {
    const p = periods(Date.UTC(2026, 11, 31, 23, 30));
    expect(p).toEqual({ day: "2026-12-31", month: "2026-12", dayEnds: Date.UTC(2027, 0, 1), monthEnds: Date.UTC(2027, 0, 1) });
  });
  it("pct", () => {
    expect(pct(250, 500)).toBe(50);
    expect(pct(900, 500)).toBe(100);
    expect(pct(3, Infinity)).toBeNull();
    expect(pct(0, 0)).toBe(100);
  });
});

describe("counting", () => {
  it("one answer adds one to a shard of the day's and of the month's counter, with an expiry, and nothing else", async () => {
    const now = Date.UTC(2026, 11, 22, 10);
    await recordAnswer(kv as unknown as KVNamespace, now, 3);
    await recordAnswer(kv as unknown as KVNamespace, now, 3);
    await recordAnswer(kv as unknown as KVNamespace, now, 5);
    expect(Object.fromEntries(kv.store)).toEqual({ "spend:d:2026-12-22:3": "2", "spend:m:2026-12:3": "2", "spend:d:2026-12-22:5": "1", "spend:m:2026-12:5": "1" });
    expect(kv.puts.every((p) => (p.key.startsWith("spend:d:") ? p.ttl === 3 * 86400 : p.ttl === 40 * 86400))).toBe(true);
    const u = await readUsage(kv as unknown as KVNamespace, {}, now);
    expect(u.day.answers).toBe(3);
    expect(u.month.answers).toBe(3);
    expect(u.allowed).toBe(true);
  });
  it("a failed write is logged and does not throw", async () => {
    kv.failWrites = true;
    await expect(recordAnswer(kv as unknown as KVNamespace)).resolves.toBeUndefined();
    expect(logs.some((l) => l.includes("budget_write_failed"))).toBe(true);
  });
  it("an answered question is counted once; a refused or invalid one is not", async () => {
    expect((await worker.fetch(post(), env())).status).toBe(200);
    const bad = new Request("https://ask.example.workers.dev/ask", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: "{}" });
    expect((await worker.fetch(bad, env())).status).toBe(400);
    const u = await readUsage(kv as unknown as KVNamespace, {});
    expect([u.day.answers, u.month.answers]).toEqual([1, 1]);
  });
});

describe("resting", () => {
  it("at the daily cap: 503, resting: true, the friendly message, Retry-After to UTC midnight, and no Claude call", async () => {
    seed(500);
    const res = await worker.fetch(post(), env());
    expect(res.status).toBe(503);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const body = (await res.json()) as { error: string; code: string; resting: boolean };
    expect(body).toEqual({ error: RESTING_MESSAGE, code: "resting", resting: true });
    expect(body.error).toMatch(/resting/);
    const ra = Number(res.headers.get("Retry-After"));
    const p = periods(Date.now());
    expect(ra).toBeGreaterThan(0);
    expect(ra).toBeLessThanOrEqual(Math.ceil((p.dayEnds - Date.now()) / 1000) + 1);
    expect(create).not.toHaveBeenCalled();
    expect(logs.some((l) => l.includes('"event":"resting"') && l.includes('"period":"day"'))).toBe(true);
  });
  it("one below the cap still answers, and that answer fills it", async () => {
    seed(499);
    expect((await worker.fetch(post(), env())).status).toBe(200);
    expect((await worker.fetch(post(), env())).status).toBe(503);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("at the monthly cap (with today under its own): rests until the 1st of next month", async () => {
    seed(5000, "m");
    const res = await worker.fetch(post(), env());
    expect(res.status).toBe(503);
    const p = periods(Date.now());
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(Math.floor((p.dayEnds - Date.now()) / 1000) - 1);
    expect(logs.some((l) => l.includes('"period":"month"'))).toBe(true);
  });
  it('"0" rests at once (a kill switch); "off" never rests', async () => {
    expect((await worker.fetch(post(), env({ DAILY_SPEND_CAP_USD: "0" }))).status).toBe(503);
    seed(100000);
    expect((await worker.fetch(post(), env({ DAILY_SPEND_CAP_USD: "off", MONTHLY_SPEND_CAP_USD: "off" }))).status).toBe(200);
  });
  it("a resting helper does not use up the visitor's hourly questions", async () => {
    seed(500);
    for (let i = 0; i < 3; i++) await worker.fetch(post(), env({ RATE_LIMIT_PER_HOUR: "2" }));
    expect([...kv.store.keys()].some((k) => k.startsWith("rl:"))).toBe(false);
  });
  it("if the counters cannot be read, the question goes ahead and the failure is logged", async () => {
    kv.failReads = true;
    const res = await worker.fetch(post(), env());
    expect(res.status).toBe(200);
    expect(create).toHaveBeenCalledTimes(1);
    expect(logs.some((l) => l.includes("budget_read_failed"))).toBe(true);
  });
});

describe("admin visibility", () => {
  it("/health shows answering or resting and the share of each cap used, never the counts or dollars", async () => {
    seed(125);
    let j = await (await worker.fetch(new Request("https://ask.example.workers.dev/health"), env())).json();
    expect(j).toMatchObject({ ok: true, helper: "answering", today_pct: 25, month_pct: 3 });
    expect(JSON.stringify(j)).not.toMatch(/usd|answers/);
    seed(500);
    j = await (await worker.fetch(new Request("https://ask.example.workers.dev/health"), env())).json();
    expect(j).toMatchObject({ helper: "resting", today_pct: 100 });
    j = await (await worker.fetch(new Request("https://ask.example.workers.dev/health"), env({ DAILY_SPEND_CAP_USD: "off", MONTHLY_SPEND_CAP_USD: "off" }))).json();
    expect(j).toMatchObject({ helper: "answering", today_pct: null, month_pct: null });
  });
  it("/health does not turn each request into 16 KV reads: the counters are read at most once in CACHE_MS (security review 2, #36)", async () => {
    seed(125);
    for (let i = 0; i < 50; i++) expect((await worker.fetch(new Request("https://ask.example.workers.dev/health"), env())).status).toBe(200);
    expect(kv.reads).toBe(2 * SHARDS);
    /* questions share the same memory, and an answer given here is added to it at once (no stale "answering") */
    seed(499);
    expect((await worker.fetch(post(), env())).status).toBe(200);
    const before = kv.reads;
    expect((await worker.fetch(post(), env())).status).toBe(503);
    expect(kv.reads - before).toBe(0);
    expect(create).toHaveBeenCalledTimes(1);
    /* after CACHE_MS the counters are read again */
    const k = kv as unknown as KVNamespace, t0 = Date.now();
    forgetUsage(k);
    await readUsageCached(k, {}, t0);
    const r0 = kv.reads;
    await readUsageCached(k, {}, t0 + CACHE_MS - 1);
    expect(kv.reads).toBe(r0);
    await readUsageCached(k, {}, t0 + CACHE_MS);
    expect(kv.reads).toBe(r0 + 2 * SHARDS);
  });
  it("/usage: 404 without USAGE_TOKEN set, 401 with a wrong or missing token, the full counters with the right one", async () => {
    seed(30);
    const get = (auth?: string, e: Env = env({ USAGE_TOKEN: "s3cret-token" })) =>
      worker.fetch(new Request("https://ask.example.workers.dev/usage", { headers: auth ? { Authorization: auth } : {} }), e);
    expect((await get("Bearer s3cret-token", env())).status).toBe(404);
    expect((await get()).status).toBe(401);
    expect((await get("Bearer wrong")).status).toBe(401);
    expect((await get("s3cret-token")).status).toBe(401);
    const res = await get("Bearer s3cret-token");
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const j = await res.json();
    expect(j).toMatchObject({
      helper: "answering", cost_per_answer_usd: 0.06,
      today: { answers: 30, cap_answers: 500, estimated_usd: 1.8, cap_usd: 30 },
      month: { answers: 30, cap_answers: 5000, estimated_usd: 1.8, cap_usd: 300 }
    });
  });
});
