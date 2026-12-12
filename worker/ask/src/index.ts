/* Trial Run "Ask about your puppy" Worker.
   POST /ask  {question, nation?, history?}  ->  {id, answer, sources:[{title,url}], safety: "ok"|"vet"|"emergency"}
   GET  /health -> {ok, version, configured} (the admin console's Service health screen; no secrets)
   id is a random id for this answer, also in the log line, so a "Report this answer" report (ai_answer_reports in
   supabase/migrations/0009_store.sql) can be matched to the logged exchange. It identifies the answer, not the person. */
import Anthropic from "@anthropic-ai/sdk";
import { AskTimeout, askClaude, effortFrom, MODEL, type AskResult } from "./claude";
import { checkRateLimit } from "./ratelimit";
import { checkInput, MAX_BODY_BYTES, type AskInput } from "./validate";
import { withSecurityHeaders } from "../../shared/security-headers";
import { version as VERSION } from "../package.json";

export interface Env {
  /** Secret: `wrangler secret put ANTHROPIC_API_KEY`. */
  ANTHROPIC_API_KEY: string;
  /** Comma-separated list of origins allowed to call the Worker from a browser. */
  ALLOWED_ORIGINS: string;
  /** KV namespace used for the per-visitor hourly counter. */
  RATE_LIMIT: KVNamespace;
  /** Questions per visitor per hour. Default 20. */
  RATE_LIMIT_PER_HOUR?: string;
  /** Optional secret used to key the visitor hash. Falls back to the API key. */
  RATE_LIMIT_SECRET?: string;
  /** "low" or "medium" (default). */
  EFFORT?: string;
  /** Optional Workers Analytics Engine dataset. Off unless the binding is added in wrangler.toml. */
  ASK_ANALYTICS?: AnalyticsEngineDataset;
}

const allowedOrigins = (env: Env): string[] =>
  (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra }
  });
}

/** One log line per answered question. No IP address, no names, no origin, no user agent. */
function logAnswer(env: Env, input: AskInput, r: AskResult, latencyMs: number, effort: string, id: string): void {
  const line = {
    event: "ask",
    id,
    question: input.question,
    nation: input.nation ?? null,
    history_turns: input.history.length,
    safety: r.safety,
    model: r.meta.model,
    requested_model: MODEL,
    effort,
    fallback_used: r.meta.fallbackUsed,
    stop_reason: r.meta.stopReason,
    refusal_category: r.meta.refusalCategory,
    search_errors: r.meta.searchErrors,
    sources: r.sources.length,
    resumes: r.meta.resumes,
    usage: r.meta.usage,
    latency_ms: latencyMs
  };
  console.log(JSON.stringify(line));
  if (env.ASK_ANALYTICS) {
    try {
      const u = r.meta.usage;
      env.ASK_ANALYTICS.writeDataPoint({
        indexes: [r.safety],
        blobs: [input.question, input.nation ?? "", r.safety, r.meta.model, r.meta.stopReason ?? "", r.meta.fallbackUsed ? "fallback" : ""],
        doubles: [u.input, u.output, u.cacheRead, u.cacheWrite, u.webSearches, latencyMs]
      });
    } catch {
      /* analytics is best-effort */
    }
  }
}

/** Every response, from every route and error path, carries the security headers (worker/shared/security-headers.ts). */
export async function handle(request: Request, env: Env, makeClient: (env: Env) => Anthropic): Promise<Response> {
  return withSecurityHeaders(await route(request, env, makeClient));
}

async function route(request: Request, env: Env, makeClient: (env: Env) => Anthropic): Promise<Response> {
  const url = new URL(request.url);
  const origin = (request.headers.get("Origin") || "").replace(/\/+$/, "");
  const originOk = origin !== "" && allowedOrigins(env).includes(origin);
  const cors = originOk ? corsHeaders(origin) : { Vary: "Origin" };

  /* GET /health: {ok, version, configured} for the admin console's Service health screen (docs/operations.md). Public, no secrets. */
  if (url.pathname === "/health" && request.method === "GET") {
    return json({ ok: true, version: VERSION, configured: !!(env.ANTHROPIC_API_KEY && env.RATE_LIMIT) }, 200, { "Access-Control-Allow-Origin": "*" });
  }
  if (url.pathname !== "/ask") return json({ error: "Not found." }, 404, cors);

  if (request.method === "OPTIONS") {
    return originOk ? new Response(null, { status: 204, headers: cors }) : new Response(null, { status: 403, headers: { Vary: "Origin" } });
  }
  if (request.method !== "POST") return json({ error: "Use POST." }, 405, { ...cors, Allow: "POST, OPTIONS" });
  if (!originOk) return json({ error: "This site is not allowed to use this service." }, 403, { Vary: "Origin" });

  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > MAX_BODY_BYTES) return json({ error: "That request is too large." }, 413, cors);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "That request is too large." }, 413, cors);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Send a JSON object with a question." }, 400, cors);
  }
  const checked = checkInput(body);
  if (!checked.ok) return json({ error: checked.error }, checked.status, cors);
  const input = checked.value;

  if (!env.ANTHROPIC_API_KEY || !env.RATE_LIMIT) {
    console.error(JSON.stringify({ event: "config_error", missing: !env.ANTHROPIC_API_KEY ? "ANTHROPIC_API_KEY" : "RATE_LIMIT" }));
    return json({ error: "The question service is not set up yet." }, 503, cors);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const limit = Math.max(1, parseInt(env.RATE_LIMIT_PER_HOUR || "20", 10) || 20);
  const rl = await checkRateLimit(env.RATE_LIMIT, ip, limit, env.RATE_LIMIT_SECRET || env.ANTHROPIC_API_KEY);
  if (!rl.allowed) {
    console.log(JSON.stringify({ event: "rate_limited" }));
    return json(
      { error: `You've asked ${limit} questions this hour. Please try again later. If you're worried about your puppy's health, call your vet.` },
      429,
      { ...cors, "Retry-After": String(rl.retryAfter) }
    );
  }

  const effort = effortFrom(env.EFFORT);
  const started = Date.now();
  try {
    const result = await askClaude(makeClient(env), input, effort);
    const id = crypto.randomUUID();
    logAnswer(env, input, result, Date.now() - started, effort, id);
    return json({ id, answer: result.answer, sources: result.sources, safety: result.safety }, 200, cors);
  } catch (err) {
    const latency = Date.now() - started;
    // Most specific first. Never log the question body with the error, only what kind of failure it was.
    let status = 502, kind = "api_error", message = "Sorry, something went wrong. Please try again in a minute.";
    if (err instanceof AskTimeout) { status = 504; kind = "timeout"; message = "That took too long. Please try again."; }
    else if (err instanceof Anthropic.RateLimitError) { status = 503; kind = "anthropic_rate_limited"; message = "Lots of people are asking right now. Please try again in a minute."; }
    else if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) { status = 503; kind = "anthropic_auth"; message = "The question service is not set up correctly."; }
    else if (err instanceof Anthropic.BadRequestError) { kind = "anthropic_bad_request"; }
    else if (err instanceof Anthropic.APIConnectionError) { kind = "anthropic_connection"; }
    else if (err instanceof Anthropic.APIError) { kind = `anthropic_${err.status ?? "error"}`; }
    else { kind = "internal"; }
    console.error(JSON.stringify({ event: "ask_error", kind, status: err instanceof Anthropic.APIError ? err.status : null, nation: input.nation ?? null, latency_ms: latency }));
    return json({ error: message }, status, cors);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, (e) => new Anthropic({ apiKey: e.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 90_000 }));
  }
} satisfies ExportedHandler<Env>;
