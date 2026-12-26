/* Pawprentice CSP reports Worker (worker/reports; README.md, docs/security-review.md "Policy-violation reports").

   GitHub Pages cannot send HTTP headers, so the app's Content-Security-Policy is a <meta> tag, and a <meta> policy
   cannot name a report-uri or report-to endpoint. Instead, with the cspReports flag on and config.js cspReportUrl set,
   the app listens for securitypolicyviolation events (www/js/app/features/security/csp-reports.js), cuts each one
   down on the phone and sends a batch here. The same route also takes the browsers' own report formats
   (application/csp-report and application/reports+json), for a host that can send the headers later.

   POST /csp       a batch of reports; 204 when taken (even if some were dropped), 4xx otherwise
   GET  /health    { ok, reports: "on" | "off" }

   What is kept, from each report, after cleaning here again (never trusting the phone): the directive, whether it
   was enforced, what was blocked (a keyword such as "inline" or "eval", a scheme such as "data", or an origin, never a
   path or query), the page's path on an allowed origin (no query, no #fragment), the script's path on an allowed
   origin (else its origin), line, column and status. Never the IP address (used only as the rate-limit key, never
   logged), the User-Agent, the code sample, the referrer, the policy text or any query string or fragment.
   Each report is one console.log line (Workers Logs, kept a few days) and, if bound, one Analytics Engine point. */
import { withSecurityHeaders } from "../../shared/security-headers";

export interface Env {
  /** "on" accepts reports; anything else (default "off") answers 503 and keeps nothing. */
  REPORTS?: string;
  /** Comma-separated browser origins whose reports are accepted. */
  ALLOWED_ORIGINS?: string;
  /** Cloudflare Workers rate limiting binding (wrangler.toml). Without it the route is off. */
  REPORT_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Optional Workers Analytics Engine dataset. */
  CSP_REPORTS?: { writeDataPoint(p: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void };
}

export const MAX_BODY = 16 * 1024;
export const MAX_REPORTS = 10;
const FIELD = 200;

export interface Clean {
  directive: string;
  disposition: "enforce" | "report";
  blocked: string;
  page: string;
  source: string;
  line: number;
  column: number;
  status: number;
  app: string;
}

const origins = (env: Env) => (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const KEYWORDS = new Set(["inline", "eval", "wasm-eval", "trusted-types-policy", "trusted-types-sink", "self"]);
const EXTENSION = /^(chrome|moz|safari|safari-web|ms-browser)-extension:/i;
const int = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,8}$/.test(v) ? Number(v) : NaN; return Number.isInteger(n) && n >= 0 && n <= 1e7 ? n : 0; };
/* A path as it can appear in this app: letters, digits and a few marks. Anything else (an encoded email, a token in a
   path segment) is cut at the first odd character. */
const safePath = (p: string) => (/^\/[A-Za-z0-9._~\/-]*/.exec(p) || ["/"])[0].slice(0, FIELD);

/* What was blocked: a keyword, a scheme, or an origin. Never a path or query. */
export function blockedOf(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  if (KEYWORDS.has(s)) return s;
  if (EXTENSION.test(s)) return "extension";
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (scheme && !/^(https?|wss?)$/i.test(scheme[1])) return scheme[1].toLowerCase().slice(0, 20);
  try { const u = new URL(s); return u.origin.slice(0, FIELD); } catch { return "other"; }
}

/* A page or script address: the path when it is on one of our origins, else only the origin. */
export function placeOf(v: unknown, allowed: string[]): { path: string; ours: boolean } {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return { path: "", ours: false };
  if (s.startsWith("/")) return { path: safePath(s), ours: true };
  if (EXTENSION.test(s)) return { path: "extension", ours: false };
  try {
    const u = new URL(s);
    if (allowed.includes(u.origin)) return { path: safePath(u.pathname), ours: true };
    return { path: /^(https?|wss?):$/.test(u.protocol) ? u.origin.slice(0, FIELD) : u.protocol.replace(":", ""), ours: false };
  } catch { return { path: "", ours: false }; }
}

interface Raw { document?: unknown; blocked?: unknown; directive?: unknown; disposition?: unknown; source?: unknown; line?: unknown; column?: unknown; status?: unknown }

/* The three shapes a batch can arrive in, as a list of raw reports. */
export function rawReports(body: unknown, contentType: string): { list: Raw[]; app: string } | null {
  const ct = contentType.toLowerCase();
  if (ct.startsWith("application/csp-report")) {
    const r = body && typeof body === "object" ? (body as Record<string, any>)["csp-report"] : null;
    if (!r || typeof r !== "object") return null;
    return { app: "", list: [{ document: r["document-uri"], blocked: r["blocked-uri"], directive: r["effective-directive"] || r["violated-directive"], disposition: r.disposition, source: r["source-file"], line: r["line-number"], column: r["column-number"], status: r["status-code"] }] };
  }
  if (ct.startsWith("application/reports+json")) {
    if (!Array.isArray(body)) return null;
    return { app: "", list: body.filter((x) => x && typeof x === "object" && x.type === "csp-violation" && x.body && typeof x.body === "object").map((x) => {
      const b = x.body as Record<string, unknown>;
      return { document: b.documentURL || x.url, blocked: b.blockedURL, directive: b.effectiveDirective, disposition: b.disposition, source: b.sourceFile, line: b.lineNumber, column: b.columnNumber, status: b.statusCode };
    }) };
  }
  /* The app's own batch (text/plain, so the browser sends it without a preflight): { v: 1, app, reports: [...] }. */
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.v !== 1 || !Array.isArray(b.reports)) return null;
  const app = typeof b.app === "string" && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(b.app) ? b.app : "";
  return { app, list: b.reports.filter((x) => x && typeof x === "object").map((x) => {
    const r = x as Record<string, unknown>;
    return { document: r.page, blocked: r.blocked, directive: r.directive, disposition: r.disposition, source: r.source, line: r.line, column: r.column, status: r.status };
  }) };
}

/* One raw report, cleaned; null when it is not ours to keep (another site's page, a browser extension). */
export function clean(r: Raw, allowed: string[], app: string): Clean | null {
  const page = placeOf(r.document, allowed);
  if (!page.ours) return null;
  const blocked = blockedOf(r.blocked), source = placeOf(r.source, allowed);
  if (blocked === "extension" || source.path === "extension") return null;
  const d = typeof r.directive === "string" ? r.directive.trim().split(/\s+/)[0].toLowerCase() : "";
  return {
    directive: /^[a-z-]{1,40}$/.test(d) ? d : "unknown",
    disposition: r.disposition === "report" ? "report" : "enforce",
    blocked, page: page.path, source: source.path,
    line: int(r.line), column: int(r.column), status: int(r.status), app
  };
}

async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra } });

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const allowed = origins(env);
  const origin = (req.headers.get("Origin") || "").replace(/\/+$/, "");
  const cors: Record<string, string> = origin && allowed.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" }
    : { Vary: "Origin" };

  if (path === "/health") return json({ ok: true, reports: env.REPORTS === "on" ? "on" : "off" }, 200);
  if (path !== "/csp") return json({ error: "not_found" }, 404);
  if (req.method === "OPTIONS") return new Response(null, { status: cors["Access-Control-Allow-Origin"] ? 204 : 403, headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405, { ...cors, Allow: "POST, OPTIONS" });
  /* A browser always sends Origin on the app's cross-origin fetch; the browsers' own report formats may not, and are
     then judged by the page address inside each report. */
  if (origin && !allowed.includes(origin)) return json({ error: "origin" }, 403, cors);
  if (env.REPORTS !== "on" || !env.REPORT_LIMITER) return json({ error: "off" }, 503, cors);

  const len = Number(req.headers.get("Content-Length") || "0");
  if (len > MAX_BODY) return json({ error: "too_large" }, 413, cors);
  /* Keyed by the IP address, which is used for nothing else and never logged. A limiter error drops the batch. */
  const lim = await env.REPORT_LIMITER.limit({ key: req.headers.get("CF-Connecting-IP") || "unknown" }).catch(() => ({ success: false }));
  if (!lim.success) return json({ error: "too_many_requests" }, 429, { ...cors, "Retry-After": "60" });

  const text = await readCapped(req, MAX_BODY);
  if (text === null) return json({ error: "too_large" }, 413, cors);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400, cors); }
  const raw = rawReports(body, req.headers.get("Content-Type") || "text/plain");
  if (!raw) return json({ error: "bad_request" }, 400, cors);

  let kept = 0;
  for (const r of raw.list.slice(0, MAX_REPORTS)) {
    const c = clean(r, allowed, raw.app);
    if (!c) continue;
    kept++;
    console.log(JSON.stringify({ event: "csp_report", ...c }));
    try {
      env.CSP_REPORTS?.writeDataPoint({ indexes: [c.directive], blobs: [c.directive, c.disposition, c.blocked, c.page, c.source, c.app], doubles: [c.line, c.column, c.status] });
    } catch { /* analytics is best effort */ }
  }
  const dropped = raw.list.length - kept;
  if (dropped > 0) console.log(JSON.stringify({ event: "csp_dropped", count: dropped }));
  return new Response(null, { status: 204, headers: { ...cors, "Cache-Control": "no-store" } });
}

/** Every response carries the security headers (worker/shared/security-headers.ts). */
export async function handle(req: Request, env: Env): Promise<Response> {
  try { return withSecurityHeaders(await route(req, env)); }
  catch { console.error(JSON.stringify({ event: "reports_error" })); return withSecurityHeaders(json({ error: "server" }, 500)); }
}

export default {
  fetch: (req: Request, env: Env) => handle(req, env)
} satisfies ExportedHandler<Env>;
