/* Pawprentice push Worker: reminders for shared live trials (the liveHouseholds flag). See README.md and
   docs/live-households.md for set-up.

   Cron (wrangler.toml):
     "* * * * *"   live_push_due(now) -> plan (duty first, then the others) -> live_push_claim (so nobody is
                   reminded twice, even by overlapping runs) -> send to each device -> push_report
     "41 3 * * *"  purge_old_live_data(): the retention in docs/live-households.md
   GET /health -> {ok, version, sending}
   POST /native/test (Authorization: Bearer <the person's Supabase access token>) -> sends one test notification to
                   the person's iPhone and Android app devices (APNs, FCM). "not_configured" (503) unless the Supabase
                   settings, PUSH_SENDING = "on" and the APNs or FCM keys are set; nothing is sent then. The app's
                   Notifications card calls it (www/js/app/features/notify/push.js; docs/notifications.md).

   Nothing is sent unless PUSH_SENDING = "on" (and the Supabase settings and at least one adapter are set up).
   Logs hold counts and outcomes only: never names, endpoints, tokens or IP addresses. */
import { apnsAdapter, fcmAdapter, webAdapter, type PushAdapter, type SendOutcome } from "./adapters";
import { compose, type Message } from "./messages";
import { fit, plan, type DueRow, type Sub } from "./plan";
import { rpc, type Db, type Fetch } from "./supabase";
import { withSecurityHeaders } from "../../shared/security-headers";
import { version as VERSION } from "../package.json";
import brand from "../../../www/brand.json";

export interface Env {
  /** Secret. Supabase service role key: bypasses row-level security, so it must never reach a browser. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Secret. Web Push: the VAPID private key (base64url, 32 bytes). */
  VAPID_PRIVATE_KEY?: string;
  /** Secret. APNs: the .p8 key's PEM text. */
  APNS_KEY?: string;
  /** Secret. FCM: the service account JSON. */
  FCM_SERVICE_ACCOUNT?: string;
  SUPABASE_URL?: string;
  PUSH_SENDING?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_SUBJECT?: string;
  ESCALATE_AFTER_MIN?: string;
  MAX_SENDS?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
  APNS_ENV?: string;
  FCM_PROJECT_ID?: string;
}

export interface Deps { fetch: Fetch; now: () => Date; adapters?: PushAdapter[] }

export interface RunResult { mode: string; due: number; planned: number; claimed: number; sent: number; ok: number; failed: number; gone: number; skipped: number }

const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line));
const mode = (env: Env) => (env.PUSH_SENDING === "on" ? "on" : env.PUSH_SENDING === "log" ? "log" : "off");
const db = (env: Env, deps: Deps): Db => ({ url: env.SUPABASE_URL || "", key: env.SUPABASE_SERVICE_ROLE_KEY || "", fetch: deps.fetch });
const num = (v: string | undefined, d: number) => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) ? n : d; };

export function adaptersFor(env: Env, fetch: Fetch): PushAdapter[] {
  return [
    webAdapter({ publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT }, fetch),
    apnsAdapter({ keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID, topic: env.APNS_TOPIC, env: env.APNS_ENV, key: env.APNS_KEY }, fetch),
    fcmAdapter({ projectId: env.FCM_PROJECT_ID, serviceAccount: env.FCM_SERVICE_ACCOUNT }, fetch)
  ];
}

/** Runs at most `limit` sends at a time. */
async function pool<T>(items: T[], limit: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  const next = async (): Promise<void> => { while (i < items.length) { const x = items[i++]; await fn(x); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, next));
}

export async function sendDue(env: Env, deps: Deps): Promise<RunResult> {
  const m = mode(env);
  const r: RunResult = { mode: m, due: 0, planned: 0, claimed: 0, sent: 0, ok: 0, failed: 0, gone: 0, skipped: 0 };
  if (m === "off") return r;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) { log({ at: "push", outcome: "not_configured" }); return { ...r, mode: "not_configured" }; }
  const now = deps.now(), d = db(env, deps);
  const adapters = deps.adapters || adaptersFor(env, deps.fetch);
  const byPlatform = new Map(adapters.map((a) => [a.platform, a]));
  const usable = (s: Sub) => { const a = byPlatform.get(s.platform); return !!a && a.ready(); };

  const rows = ((await rpc(d, "live_push_due", { p_now: now.toISOString() })) || []) as DueRow[];
  r.due = rows.length;
  /* Only devices an adapter that is set up can reach count: someone on duty with only an iPhone, while APNs is not
     set up, cannot be reached, so the others are reminded at once. */
  const planned = plan(rows.map((x) => ({ ...x, subs: (Array.isArray(x.subs) ? x.subs : []).filter(usable) })), now, num(env.ESCALATE_AFTER_MIN, 10));
  const batch = fit(planned, Math.max(1, num(env.MAX_SENDS, 40)));
  r.planned = batch.length;
  if (m === "log" || !batch.length) { log({ at: "push", ...r }); return r; }

  const claimed = ((await rpc(d, "live_push_claim", { p_rows: batch.map((p) => ({ trial_id: p.trial_id, moment_id: p.moment_id, user_id: p.user_id, stage: p.stage })) })) || []) as { trial_id: string; moment_id: string; user_id: string }[];
  const mine = new Set(claimed.map((c) => `${c.trial_id}|${c.moment_id}|${c.user_id}`));
  const go = batch.filter((p) => mine.has(`${p.trial_id}|${p.moment_id}|${p.user_id}`));
  r.claimed = go.length;

  const ok: string[] = [], failed: string[] = [], gone: string[] = [];
  const jobs = go.flatMap((p) => { const msg = compose(p); return p.subs.map((s) => ({ s, msg })); });
  await pool(jobs, 6, async ({ s, msg }) => {
    let out: SendOutcome;
    try { out = await byPlatform.get(s.platform)!.send(s, msg, now); } catch (e) { out = "failed"; }
    r.sent++;
    if (out === "ok") ok.push(s.id); else if (out === "gone") gone.push(s.id); else if (out === "failed") failed.push(s.id); else r.skipped++;
  });
  r.ok = ok.length; r.failed = failed.length; r.gone = gone.length;
  /* sends finish in any order (six at a time): report in the order the subscriptions came, so the report is stable */
  const at = new Map(jobs.map((j, i) => [j.s.id, i]));
  for (const l of [ok, failed, gone]) l.sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0));
  if (ok.length || failed.length || gone.length) {
    try { await rpc(d, "push_report", { p_ok: ok, p_failed: failed, p_gone: gone }); }
    catch (e) { log({ at: "push_report", outcome: "error", error: String((e as Error).message || e) }); }
  }
  log({ at: "push", ...r });
  return r;
}

/** Retention: runs whenever Supabase is set up, whatever PUSH_SENDING says. */
export async function purge(env: Env, deps: Deps): Promise<boolean> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
  await rpc(db(env, deps), "purge_old_live_data", {});
  log({ at: "purge", outcome: "ok" });
  return true;
}

export async function scheduled(cron: string, env: Env, deps: Deps): Promise<void> {
  if (cron === "41 3 * * *") { await purge(env, deps); return; }
  await sendDue(env, deps);
}

/** Every response, from every route and error path, carries the security headers (worker/shared/security-headers.ts). */
export async function handle(req: Request, env: Env): Promise<Response> {
  return withSecurityHeaders(await route(req, env));
}

async function route(req: Request, env: Env, deps: Deps = live()): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname === "/health") {
    return new Response(JSON.stringify({ ok: true, version: VERSION, sending: mode(env) }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
  }
  if (url.pathname === "/native/test") {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method === "POST") return nativeTest(req, env, deps);
  }
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

/* ---------- POST /native/test ----------
   One test notification to the signed-in person's app devices, so they (and the owner, when setting up APNs and FCM)
   can see the whole path works. Who they are comes from their Supabase access token, checked with Supabase's Auth
   API; nothing in the request names a device. At most one test a minute per person (per Worker instance). Web Push
   devices are left out: the browser shows the app's own test. */

/* The app calls this from capacitor://localhost, https://localhost or the PWA's origin, with a bearer token and no
   cookies, so any origin may ask. */
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "600",
  "Cache-Control": "no-store"
};
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const TESTS = new Map<string, number>();
const TEST_EVERY_MS = 60_000;

export function testMessage(): Message {
  const name = (brand as { name: string }).name;
  return { title: name, body: "Notifications are working on this phone.", tag: "trialrun-test", url: "./#me", route: "me", cat: "test", ttl: 600 };
}

/** The person behind a Supabase access token, or null. */
async function whoIs(env: Env, deps: Deps, token: string): Promise<string | null> {
  const res = await deps.fetch(`${env.SUPABASE_URL!.replace(/\/+$/, "")}/auth/v1/user`, {
    method: "GET",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return null;
  const j = (await res.json().catch(() => null)) as { id?: string } | null;
  return j && typeof j.id === "string" && /^[0-9a-f-]{36}$/i.test(j.id) ? j.id : null;
}

export async function nativeTest(req: Request, env: Env, deps: Deps): Promise<Response> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "not_configured" }, 503);
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(req.headers.get("Authorization") || "");
  if (!m) return json({ error: "not_signed_in" }, 401);
  const uid = await whoIs(env, deps, m[1]).catch(() => null);
  if (!uid) return json({ error: "not_signed_in" }, 401);
  const adapters = (deps.adapters || adaptersFor(env, deps.fetch)).filter((a) => a.platform !== "web" && a.ready());
  if (mode(env) !== "on" || !adapters.length) { log({ at: "native_test", outcome: "not_configured" }); return json({ error: "not_configured" }, 503); }
  const now = deps.now();
  const last = TESTS.get(uid);
  if (last && now.getTime() - last < TEST_EVERY_MS) return json({ error: "too_many_requests" }, 429);
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const res = await deps.fetch(`${base}/rest/v1/push_subscriptions?select=id,platform,endpoint&user_id=eq.${uid}&platform=in.(apns,fcm)&failures=lt.10&order=created_at.desc&limit=10`, {
    method: "GET",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, Accept: "application/json" }
  });
  if (!res.ok) return json({ error: "failed" }, 502);
  const byPlatform = new Map(adapters.map((a) => [a.platform, a]));
  const subs = ((await res.json().catch(() => [])) as Sub[]).filter((s) => byPlatform.has(s.platform));
  if (!subs.length) return json({ error: "no_devices" }, 404);
  TESTS.set(uid, now.getTime());
  const msg = testMessage(), ok: string[] = [], failed: string[] = [], gone: string[] = [];
  for (const s of subs) {
    let out: SendOutcome;
    try { out = await byPlatform.get(s.platform)!.send(s, msg, now); } catch (e) { out = "failed"; }
    if (out === "ok") ok.push(s.id); else if (out === "gone") gone.push(s.id); else if (out === "failed") failed.push(s.id);
  }
  try { await rpc(db(env, deps), "push_report", { p_ok: ok, p_failed: failed, p_gone: gone }); }
  catch (e) { log({ at: "push_report", outcome: "error", error: String((e as Error).message || e) }); }
  log({ at: "native_test", devices: subs.length, ok: ok.length, failed: failed.length, gone: gone.length });
  return ok.length ? json({ ok: true, sent: ok.length }, 200) : json({ error: "failed", gone: gone.length }, 502);
}

/** For tests: the route with fakes in place of the network and the clock. */
export async function handleWith(req: Request, env: Env, deps: Deps): Promise<Response> {
  return withSecurityHeaders(await route(req, env, deps));
}

/** For tests: forget the one-a-minute limit. */
export function resetTestLimit(): void { TESTS.clear(); }

const live = (): Deps => ({ fetch: (i, init) => fetch(i, init), now: () => new Date() });

export default {
  fetch: (req: Request, env: Env) => handle(req, env),
  scheduled: (ev: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(scheduled(ev.cron, env, live()).catch((e) => log({ at: "cron", outcome: "error", error: String((e as Error).message || e) })));
  }
};
