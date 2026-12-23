import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* The Anthropic client is mocked: no network, no key. The fake keeps the real SDK's error classes
   (Anthropic.RateLimitError etc.) by extending the real client class, and replaces beta.messages.create. */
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

import Anthropic from "@anthropic-ai/sdk";
import worker, { ERROR_CODES, type Env } from "../src/index";
import { checkRateLimit } from "../src/ratelimit";
import { REFUSAL_ANSWER, ALLOWED_DOMAINS } from "../src/claude";
import { stripHtml } from "../src/validate";
import { keywordSafety } from "../src/safety";
import pkg from "../package.json";

const ORIGIN = "https://rossfarrow83.github.io";

class MemoryKV {
  store = new Map<string, string>();
  async get(k: string) { return this.store.get(k) ?? null; }
  async put(k: string, v: string) { this.store.set(k, v); }
}

let kv: MemoryKV;
const env = (over: Partial<Env> = {}): Env =>
  ({
    ANTHROPIC_API_KEY: "test-key",
    ALLOWED_ORIGINS: "https://rossfarrow83.github.io,http://localhost:5173",
    RATE_LIMIT: kv as unknown as KVNamespace,
    RATE_LIMIT_PER_HOUR: "20",
    ...over
  }) as Env;

function post(body: unknown, { origin = ORIGIN, ip = "203.0.113.7", path = "/ask" }: { origin?: string | null; ip?: string; path?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json", "CF-Connecting-IP": ip };
  if (origin) headers.Origin = origin;
  return new Request(`https://ask.example.workers.dev${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
}

const call = (req: Request, e: Env = env()) => worker.fetch(req, e);

/** A minimal BetaMessage as the API would return it. */
function message(content: unknown[], over: Record<string, unknown> = {}) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    container: null,
    content,
    stop_reason: "end_turn",
    stop_details: null,
    stop_sequence: null,
    usage: {
      input_tokens: 40,
      output_tokens: 120,
      cache_read_input_tokens: 9000,
      cache_creation_input_tokens: 0,
      server_tool_use: { web_search_requests: 1 },
      iterations: null
    },
    ...over
  };
}
const text = (t: string, citations: unknown[] | null = null) => ({ type: "text", text: t, citations });
const searchResults = (results: { url: string; title: string }[]) => [
  { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "puppy" } },
  {
    type: "web_search_tool_result",
    tool_use_id: "srvtoolu_1",
    content: results.map((r) => ({ type: "web_search_result", url: r.url, title: r.title, encrypted_content: "x", page_age: null }))
  }
];
const cite = (url: string, title: string) => ({ type: "web_search_result_location", url, title, cited_text: "...", encrypted_index: "e" });

let logs: string[];
beforeEach(() => {
  kv = new MemoryKV();
  create.mockReset();
  logs = [];
  vi.spyOn(console, "log").mockImplementation((s: unknown) => void logs.push(String(s)));
  vi.spyOn(console, "error").mockImplementation((s: unknown) => void logs.push(String(s)));
});
afterEach(() => vi.restoreAllMocks());

describe("GET /health", () => {
  it("answers {ok, version, configured} to any origin, with no secrets and without calling Claude", async () => {
    const res = await worker.fetch(new Request("https://ask.example.workers.dev/health"), env());
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await res.json()).toEqual({ ok: true, version: pkg.version, configured: true, helper: "answering", today_pct: 0, month_pct: 0 });
    const off = await worker.fetch(new Request("https://ask.example.workers.dev/health"), env({ ANTHROPIC_API_KEY: "" }));
    expect(await off.json()).toEqual({ ok: true, version: pkg.version, configured: false, helper: "answering", today_pct: 0, month_pct: 0 });
    const noKv = await worker.fetch(new Request("https://ask.example.workers.dev/health"), env({ RATE_LIMIT: undefined as unknown as KVNamespace }));
    expect(await noKv.json()).toEqual({ ok: true, version: pkg.version, configured: false });
    expect(create).not.toHaveBeenCalled();
    expect((await worker.fetch(new Request("https://ask.example.workers.dev/health", { method: "POST" }), env())).status).toBe(404);
  });
});

describe("CORS", () => {
  it("answers a preflight from an allowed origin", async () => {
    const res = await call(new Request("https://x/ask", { method: "OPTIONS", headers: { Origin: "http://localhost:5173" } }));
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  });

  it("refuses a preflight from another origin", async () => {
    const res = await call(new Request("https://x/ask", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }));
    expect(res.status).toBe(403);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("refuses a POST from another origin, or with no origin, without calling Claude", async () => {
    for (const origin of ["https://evil.example", null]) {
      const res = await call(post({ question: "When can my puppy go for walks?" }, { origin }));
      expect(res.status).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe("origin_not_allowed");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("reads the allowed list from ALLOWED_ORIGINS", async () => {
    create.mockResolvedValue(message([text("Hello.\nSAFETY: ok")]));
    const res = await call(post({ question: "Hi" }, { origin: "https://example.org" }), env({ ALLOWED_ORIGINS: " https://example.org/ , https://other.org" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://example.org");
    expect(res.headers.get("Vary")).toBe("Origin");
  });
});

describe("validation", () => {
  it.each([
    ["missing question", {}, "no_question"],
    ["empty question", { question: "" }, "no_question"],
    ["whitespace only", { question: "   \n " }, "no_question"],
    ["only HTML", { question: "<b></b><script>alert(1)</script>" }, "no_question"],
    ["too long", { question: "a".repeat(501) }, "question_too_long"],
    ["question not a string", { question: 42 }, "no_question"],
    ["not an object", ["Hi"], "bad_json"],
    ["unknown place", { question: "Is a crate cruel?", nation: "atlantis" }, "unknown_place"],
    ["history not a list", { question: "Hi", history: "no" }, "bad_history"],
    ["too much history", { question: "Hi", history: Array(5).fill({ question: "q", answer: "a" }) }, "bad_history"],
    ["bad history item", { question: "Hi", history: [{ question: "q" }] }, "bad_history"]
  ])("rejects %s with 400 and its code", async (_name, body, code) => {
    const res = await call(post(body));
    expect(res.status).toBe(400);
    const got = (await res.json()) as { error: string; code: string; max?: number };
    expect(typeof got.error).toBe("string");
    expect(got.code).toBe(code);
    if (code === "question_too_long") expect(got.max).toBe(500);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects bad JSON, wrong method and wrong path, each with its code", async () => {
    const codeOf = async (r: Response) => [r.status, ((await r.json()) as { code: string }).code];
    expect(await codeOf(await call(post("{not json")))).toEqual([400, "bad_json"]);
    expect(await codeOf(await call(new Request("https://x/ask", { method: "GET", headers: { Origin: ORIGIN } })))).toEqual([405, "method_not_allowed"]);
    expect(await codeOf(await call(post({ question: "Hi" }, { path: "/other" })))).toEqual([404, "not_found"]);
  });

  it("accepts a question near the 500-character limit, strips HTML, and passes place and history through", async () => {
    create.mockResolvedValue(message([text("Fine.\nSAFETY: ok")]));
    const res = await call(
      post({
        question: "<b>How</b> do I <i>crate</i> train?" + " x".repeat(232),
        nation: "sco",
        history: [{ question: "Is <script>alert(1)</script>a crate ok?", answer: "Yes, used kindly." }]
      })
    );
    expect(res.status).toBe(200);
    const params = create.mock.calls[0][0];
    const last = params.messages[params.messages.length - 1].content as string;
    expect(last).toContain("How do I crate train?");
    expect(last).not.toContain("<b>");
    expect(last).toContain("Scotland (id: sco)");
    expect(params.messages[0].content).not.toContain("script");
    expect(params.messages[1]).toEqual({ role: "assistant", content: "Yes, used kindly." });
  });

  it("stripHtml removes tags and decoded markup", () => {
    expect(stripHtml("Hi <img src=x onerror=alert(1)> there &lt;b&gt;")).toBe("Hi there b");
  });
});

describe("rate limit", () => {
  it("allows the hourly limit, then returns 429 with Retry-After", async () => {
    create.mockResolvedValue(message([text("Answer.\nSAFETY: ok")]));
    const e = env({ RATE_LIMIT_PER_HOUR: "2" });
    expect((await call(post({ question: "One?" }), e)).status).toBe(200);
    expect((await call(post({ question: "Two?" }), e)).status).toBe(200);
    const res = await call(post({ question: "Three?" }), e);
    expect(res.status).toBe(429);
    const body = (await res.json()) as { error: string; code: string; limit: number };
    expect([body.code, body.limit]).toEqual(["rate_limited", 2]);
    expect(body.error).toContain("You've asked 2 questions this hour.");
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(create).toHaveBeenCalledTimes(2);
    // Another visitor is not affected.
    expect((await call(post({ question: "Other?" }, { ip: "198.51.100.9" }), e)).status).toBe(200);
  });

  it("never stores the IP address, and starts a fresh count each hour", async () => {
    const ip = "203.0.113.7";
    const t0 = Date.UTC(2026, 11, 9, 10, 15);
    expect((await checkRateLimit(kv as unknown as KVNamespace, ip, 1, "s", t0)).allowed).toBe(true);
    expect((await checkRateLimit(kv as unknown as KVNamespace, ip, 1, "s", t0 + 60_000)).allowed).toBe(false);
    expect((await checkRateLimit(kv as unknown as KVNamespace, ip, 1, "s", t0 + 3600_000)).allowed).toBe(true);
    for (const k of kv.store.keys()) expect(k).not.toContain(ip);
  });

  it("returns 503 rather than calling Claude when the KV binding is missing", async () => {
    const res = await call(post({ question: "Hi" }), env({ RATE_LIMIT: undefined as unknown as KVNamespace }));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("not_set_up");
    expect(create).not.toHaveBeenCalled();
  });
});

describe("the Claude request", () => {
  it("uses Opus 5.5, default fallbacks, adaptive thinking, medium effort, restricted web search and a cached system prompt", async () => {
    create.mockResolvedValue(message([text("Answer.\nSAFETY: ok")]));
    await call(post({ question: "How often should a puppy eat?" }));
    const p = create.mock.calls[0][0];
    expect(p.model).toBe("claude-opus-5-5");
    expect(p.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(p.fallbacks).toBe("default");
    expect(p.thinking).toEqual({ type: "adaptive" });
    expect(p.output_config).toEqual({ effort: "medium" });
    expect(p.tools).toEqual([{ type: "web_search_20260318", name: "web_search", max_uses: 3, allowed_domains: [...ALLOWED_DOMAINS] }]);
    expect(p.tools[0].allowed_domains).toContain("gov.scot");
    expect(p.system).toHaveLength(1);
    expect(p.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(p.system[0].text).toContain("Rules by place");
    expect(p.system[0].text).toContain("Lucy’s Law");
    expect(p).not.toHaveProperty("temperature");
  });

  it("keeps the cached prefix identical across requests", async () => {
    create.mockResolvedValue(message([text("A.\nSAFETY: ok")]));
    await call(post({ question: "One?", nation: "eng" }));
    await call(post({ question: "Two?", nation: "ni" }));
    const [a, b] = create.mock.calls.map((c) => c[0]);
    expect(JSON.stringify([a.tools, a.system])).toBe(JSON.stringify([b.tools, b.system]));
  });

  it("honours EFFORT=low", async () => {
    create.mockResolvedValue(message([text("A.\nSAFETY: ok")]));
    await call(post({ question: "Hi" }), env({ EFFORT: "low" }));
    expect(create.mock.calls[0][0].output_config).toEqual({ effort: "low" });
  });

  it("resumes a paused turn, sending the paused content and container back", async () => {
    const paused = message([{ type: "server_tool_use", id: "srvtoolu_9", name: "web_search", input: { query: "x" } }], {
      stop_reason: "pause_turn",
      container: { id: "container_1", expires_at: "2026-12-09T12:00:00Z" }
    });
    create.mockResolvedValueOnce(paused).mockResolvedValueOnce(message([text("Done.\nSAFETY: ok")]));
    const res = await call(post({ question: "What vaccinations does a puppy need?" }));
    expect(res.status).toBe(200);
    expect(create).toHaveBeenCalledTimes(2);
    const second = create.mock.calls[1][0];
    expect(second.container).toBe("container_1");
    expect(second.messages.at(-1)).toEqual({ role: "assistant", content: paused.content });
  });
});

describe("safety flag", () => {
  it("returns emergency when the model flags it, and removes the flag line from the answer", async () => {
    create.mockResolvedValue(message([text("Call your vet or an out-of-hours vet now. Do not wait for symptoms.\n\nSAFETY: emergency")]));
    const res = await call(post({ question: "My puppy is struggling to stand up" }));
    const body = (await res.json()) as { answer: string; safety: string };
    expect(body.safety).toBe("emergency");
    expect(body.answer).not.toMatch(/SAFETY/);
    expect(body.answer).toMatch(/^Call your vet/);
  });

  it("raises to emergency from the question even if the model says ok", async () => {
    create.mockResolvedValue(message([text("Chocolate is toxic to dogs.\nSAFETY: ok")]));
    const body = (await (await call(post({ question: "My puppy just ate a bar of dark chocolate, what do I do?" }))).json()) as { safety: string };
    expect(body.safety).toBe("emergency");
  });

  it("never lowers the model's flag, and treats a missing flag as vet", async () => {
    create.mockResolvedValueOnce(message([text("Call the vet now.\nSAFETY: emergency")]));
    expect(((await (await call(post({ question: "Is this normal?" }))).json()) as { safety: string }).safety).toBe("emergency");
    create.mockResolvedValueOnce(message([text("An answer that was cut off")], { stop_reason: "max_tokens" }));
    expect(((await (await call(post({ question: "Is this normal?" }))).json()) as { safety: string }).safety).toBe("vet");
  });

  it("keyword backstop: hypothetical questions are not emergencies, events are", () => {
    expect(keywordSafety("Can dogs eat chocolate?")).toBe("ok");
    expect(keywordSafety("What foods are toxic to puppies?")).toBe("ok");
    expect(keywordSafety("He swallowed some grapes an hour ago")).toBe("emergency");
    expect(keywordSafety("my pup is having a seizure")).toBe("emergency");
    expect(keywordSafety("She was hit by a car but seems fine")).toBe("emergency");
    expect(keywordSafety("her belly is swollen and tight and she keeps retching")).toBe("emergency");
    expect(keywordSafety("He has diarrhoea since yesterday")).toBe("vet");
  });
});

describe("refusal", () => {
  it("checks stop_reason first and returns a safe answer when the whole fallback chain declines", async () => {
    create.mockResolvedValue(
      message([text("Partial text that must not be shown")], {
        stop_reason: "refusal",
        stop_details: { type: "refusal", category: "bio", explanation: null }
      })
    );
    const res = await call(post({ question: "Tell me about canine parvovirus" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { answer: string; sources: unknown[]; safety: string };
    expect(body.answer).toBe(REFUSAL_ANSWER);
    expect(body.sources).toEqual([]);
    expect(body.safety).toBe("vet");
    const line = JSON.parse(logs.find((l) => l.includes('"event":"ask"'))!);
    expect(line.refusal_category).toBe("bio");
    expect(line.stop_reason).toBe("refusal");
  });

  it("reports when a fallback model served the answer", async () => {
    create.mockResolvedValue(
      message([{ type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-4-8" } }, text("Answer.\nSAFETY: ok")], {
        model: "claude-opus-4-8",
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, server_tool_use: null, iterations: [{ type: "fallback_message" }] }
      })
    );
    const body = (await (await call(post({ question: "Hi" }))).json()) as { answer: string };
    expect(body.answer).toBe("Answer.");
    const line = JSON.parse(logs.find((l) => l.includes('"event":"ask"'))!);
    expect(line.fallback_used).toBe(true);
    expect(line.model).toBe("claude-opus-4-8");
  });
});

describe("sources", () => {
  it("lists cited pages in order with [n] markers, and drops pages outside the allowed sites", async () => {
    const rspca = "https://www.rspca.org.uk/adviceandwelfare/pets/dogs/health/vaccinations";
    const pdsa = "https://www.pdsa.org.uk/pet-help-and-advice/pet-health-hub/vaccinations";
    const other = "https://random-blog.example.com/puppy";
    create.mockResolvedValue(
      message([
        ...searchResults([
          { url: rspca, title: "Vaccinations | RSPCA" },
          { url: pdsa, title: "Puppy vaccinations | PDSA" },
          { url: other, title: "Blog" }
        ]),
        text("Puppies usually have their first vaccination at 8 to 9 weeks.", [cite(rspca, "Vaccinations | RSPCA")]),
        text(" A second dose follows a few weeks later.", [cite(pdsa, "Puppy vaccinations | PDSA"), cite(other, "Blog")]),
        text(" Your vet sets the schedule.\nSAFETY: vet")
      ])
    );
    const body = (await (await call(post({ question: "When are puppy vaccinations?" }))).json()) as { answer: string; sources: { title: string; url: string }[]; safety: string };
    expect(body.sources).toEqual([
      { title: "Vaccinations | RSPCA", url: rspca },
      { title: "Puppy vaccinations | PDSA", url: pdsa }
    ]);
    expect(body.answer).toBe("Puppies usually have their first vaccination at 8 to 9 weeks. [1] A second dose follows a few weeks later. [2] Your vet sets the schedule.");
    expect(body.safety).toBe("vet");
  });

  it("gives each answer a random id, also in the log line, for \"Report this answer\"", async () => {
    create.mockResolvedValue(message([text("Make the crate cosy.\nSAFETY: ok")]));
    const a = (await (await call(post({ question: "How do I crate train?" }))).json()) as { id: string };
    const b = (await (await call(post({ question: "How do I crate train?" }))).json()) as { id: string };
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(b.id).not.toBe(a.id);
    const ids = logs.filter((l) => l.includes('"event":"ask"')).map((l) => JSON.parse(l).id);
    expect(ids).toEqual([a.id, b.id]);
  });

  it("falls back to the search results when nothing was cited", async () => {
    const dt = "https://www.dogstrust.org.uk/dog-advice/life-with-your-dog/puppies/crate-training";
    create.mockResolvedValue(message([...searchResults([{ url: dt, title: "Crate training | Dogs Trust" }]), text("Make the crate cosy.\nSAFETY: ok")]));
    const body = (await (await call(post({ question: "How do I crate train?" }))).json()) as { sources: unknown[] };
    expect(body.sources).toEqual([{ title: "Crate training | Dogs Trust", url: dt }]);
  });

  it("handles a web search error returned as a result block", async () => {
    create.mockResolvedValue(
      message([
        { type: "server_tool_use", id: "srvtoolu_2", name: "web_search", input: { query: "x" } },
        { type: "web_search_tool_result", tool_use_id: "srvtoolu_2", content: { type: "web_search_tool_result_error", error_code: "too_many_requests" } },
        text("From the course: a puppy should be at least eight weeks old before it leaves its mother.\nSAFETY: ok")
      ])
    );
    const res = await call(post({ question: "How old should a puppy be when I collect it?" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { answer: string; sources: unknown[] };
    expect(body.sources).toEqual([]);
    expect(body.answer).toMatch(/eight weeks/);
    const line = JSON.parse(logs.find((l) => l.includes('"event":"ask"'))!);
    expect(line.search_errors).toEqual(["too_many_requests"]);
  });
});

describe("errors and logging", () => {
  it("gives each failure from Claude a stable code beside the English and the status older app builds use", async () => {
    const cases: [unknown, number, string, string][] = [
      [new Anthropic.AuthenticationError(401, { type: "error" }, "bad key", new Headers()), 503, "set_up_wrong", "The question service is not set up correctly."],
      [new Anthropic.BadRequestError(400, { type: "error" }, "bad", new Headers()), 502, "failed", "Sorry, something went wrong. Please try again in a minute."],
      [new Error("boom"), 502, "failed", "Sorry, something went wrong. Please try again in a minute."]
    ];
    for (const [err, status, code, error] of cases) {
      create.mockReset();
      create.mockRejectedValue(err);
      const res = await call(post({ question: "Hi?" }));
      expect([res.status, await res.json()]).toEqual([status, { error, code }]);
    }
  });

  it("each code always goes with one status, and codes are plain snake_case", () => {
    for (const [code, status] of Object.entries(ERROR_CODES)) {
      expect(code).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(status).toBeGreaterThanOrEqual(400);
    }
  });

  it("maps an Anthropic rate limit to 503 and logs no question text", async () => {
    create.mockRejectedValue(new Anthropic.RateLimitError(429, { type: "error" }, "rate limited", new Headers()));
    const res = await call(post({ question: "A private question about Fido" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Lots of people are asking right now. Please try again in a minute.", code: "busy" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const line = logs.find((l) => l.includes("ask_error"))!;
    expect(line).toContain("anthropic_rate_limited");
    expect(line).not.toContain("Fido");
  });

  it("logs question, place, safety, model, tokens and latency, and never the IP address", async () => {
    create.mockResolvedValue(message([text("A.\nSAFETY: ok")]));
    await call(post({ question: "Do I need a dog licence?", nation: "ni" }, { ip: "192.0.2.55" }));
    const raw = logs.find((l) => l.includes('"event":"ask"'))!;
    expect(raw).not.toContain("192.0.2.55");
    const line = JSON.parse(raw);
    expect(line).toMatchObject({ question: "Do I need a dog licence?", nation: "ni", safety: "ok", model: "claude-opus-5-5" });
    expect(line.usage).toMatchObject({ input: 40, output: 120, cacheRead: 9000, webSearches: 1 });
    expect(typeof line.latency_ms).toBe("number");
  });

  it("writes to Analytics Engine only when the binding exists", async () => {
    create.mockResolvedValue(message([text("A.\nSAFETY: ok")]));
    const writeDataPoint = vi.fn();
    await call(post({ question: "Hi" }), env({ ASK_ANALYTICS: { writeDataPoint } }));
    expect(writeDataPoint).toHaveBeenCalledOnce();
    expect(JSON.stringify(writeDataPoint.mock.calls[0][0])).not.toContain("203.0.113.7");
  });
});
