/* Store readiness routes (docs/store-review.md). They live in this Worker because it already holds the Supabase
   service role key; none of them sends an email.

     POST /review/sign-in  {email, code}
         The App Review demo account. App Review cannot open a magic link, so one configured address may sign in with
         a fixed code: both are Worker secrets (REVIEW_DEMO_EMAIL, REVIEW_DEMO_CODE) and REVIEW_DEMO must be "on".
         On a match the Worker asks Supabase Auth (admin API) for a one-time sign-in token for that address, puts the
         account back to its seeded state (review_demo_reset() in 0009_store.sql) and returns the token's hash, which
         the app exchanges for a session (supabase-js verifyOtp with token_hash). Nothing is emailed. Any other
         address or code gets the same "invalid_code" answer; with the switch off the route says "not_found".
         Needs the Cloudflare rate limiting binding REVIEW_LIMITER (wrangler.toml): without it the route is off, and if
         the limiter errors the try is refused.

     POST /forms/waitlist  {email, first_name, nation, plans_when, marketing_consent, consent_wording, source?, turnstile_token}
     POST /forms/concern   {p_category, p_about, p_details, p_email, turnstile_token}
         The waitlist (join.html) and "Report a concern" (support.html) forms, when config.js has a Turnstile site key
         and waitlistUrl or concernUrl pointing here. The Cloudflare Turnstile token is checked with Cloudflare
         (TURNSTILE_SECRET) before anything is saved. Off ("not_configured") until TURNSTILE_SECRET is set.
         The waitlist row is saved with the service role (so the public insert policy can be dropped once this is
         live: docs/store-review.md); the concern goes through submit_concern() with the public key, exactly as the
         page would, so its checks and rate limits still apply.
         source (optional): which page the sign-up came from, one of WAITLIST_SOURCES ("kickstarter" from back.html's
         "Tell me when it launches"). Saved in waitlist.source (0020_waitlist_source.sql); left out when not sent, so
         join.html's sign-ups are saved exactly as before. Anything else is refused with "invalid_input".

     POST /forms/directory {p, turnstile_token}
         provider-apply.html (the verified provider directory, docs/directory.md), when config.js has directoryApplyUrl
         and a Turnstile site key. After the Turnstile check (action "directory") the application goes through
         directory_apply() (0026_directory.sql) with the public key, exactly as the page would, so its checks and rate
         limits still apply. Nothing is ever approved here: every application waits for staff.

   Logs: the route and the outcome only. Never addresses, codes, tokens or IP addresses. */
import { safeEqual, type Fetch } from "./crypto";
import { rest, rpc, type Db } from "./supabase";

export interface StoreEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** Public (anon) key, for submit_concern() from /forms/concern. */
  SUPABASE_ANON_KEY?: string;
  /** "on" to allow the demo sign-in. Turn it "off" once the app is approved. */
  REVIEW_DEMO?: string;
  /** Secret. The demo account's address (create the account once in the Supabase dashboard). */
  REVIEW_DEMO_EMAIL?: string;
  /** Secret. The fixed code: 8 to 10 digits, random. Shorter codes switch the route off. */
  REVIEW_DEMO_CODE?: string;
  /** Cloudflare rate limiting binding (wrangler.toml). The demo sign-in is off without it. */
  REVIEW_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Secret. The Turnstile widget's secret key. */
  TURNSTILE_SECRET?: string;
  /** Optional: comma-separated hostnames the Turnstile token must come from (for example "trialrun.example"). */
  TURNSTILE_HOSTNAMES?: string;
}

export const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

type Reply = { status: number; body: unknown };
const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line));
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/* ---------- App Review demo account ---------- */

/* Needs the rate limiter too: without it an 8-digit code could be found by trying them all. */
export const demoOn = (env: StoreEnv) =>
  env.REVIEW_DEMO === "on" && !!env.REVIEW_DEMO_EMAIL && /^\d{8,10}$/.test(env.REVIEW_DEMO_CODE || "") && !!env.SUPABASE_URL && !!env.SUPABASE_SERVICE_ROLE_KEY
  && !!env.REVIEW_LIMITER;

export async function reviewSignIn(b: Record<string, any>, env: StoreEnv, fetch: Fetch): Promise<Reply> {
  if (!demoOn(env)) return { status: 404, body: { error: "not_found" } };
  /* One key for everyone, so spreading tries over many addresses does not help. A limiter error counts as limited. */
  const r = await env.REVIEW_LIMITER!.limit({ key: "review-demo" }).catch(() => ({ success: false }));
  if (!r.success) { log({ event: "review_demo", outcome: "rate_limited" }); return { status: 429, body: { error: "too_many_requests" } }; }
  const email = str(b.email, 254).toLowerCase(), code = str(b.code, 20).replace(/\s/g, "");
  const want = (env.REVIEW_DEMO_EMAIL as string).trim().toLowerCase();
  const match = safeEqual(email, want) && safeEqual(code, env.REVIEW_DEMO_CODE as string);
  if (!match) { log({ event: "review_demo", outcome: "refused" }); return { status: 401, body: { error: "invalid_code" } }; }

  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const res = await fetch(`${base}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "magiclink", email: want })
  });
  const link = (await res.json().catch(() => null)) as Record<string, any> | null;
  const props = link && (link.properties || link);
  const tokenHash = props && typeof props.hashed_token === "string" ? props.hashed_token : "";
  if (!res.ok || !tokenHash) { log({ event: "review_demo", outcome: "auth_error", status: res.status }); return { status: 502, body: { error: "server" } }; }
  const d: Db = { url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, fetch };
  const uid = await rpc(d, "review_demo_reset", { p_email: want });
  log({ event: "review_demo", outcome: "signed_in", seeded: !!uid });
  const type = props.verification_type === "signup" ? "signup" : "magiclink";
  return { status: 200, body: { token_hash: tokenHash, type } };
}

/* ---------- Turnstile ---------- */

export async function turnstileOk(token: unknown, action: string, env: StoreEnv, fetch: Fetch): Promise<boolean> {
  if (!env.TURNSTILE_SECRET || typeof token !== "string" || !token || token.length > 2048) return false;
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  let out: Record<string, any> | null = null;
  try {
    const res = await fetch(TURNSTILE_VERIFY, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() });
    out = res.ok ? ((await res.json()) as Record<string, any>) : null;
  } catch { out = null; }
  if (!out || out.success !== true) return false;
  if (out.action && out.action !== action) return false;
  const hosts = (env.TURNSTILE_HOSTNAMES || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (hosts.length && !hosts.includes(String(out.hostname || "").toLowerCase())) return false;
  return true;
}

export const formsOn = (env: StoreEnv) => !!env.TURNSTILE_SECRET && !!env.SUPABASE_URL && !!env.SUPABASE_SERVICE_ROLE_KEY;

/** Pages that may tag a waitlist sign-up. Keep in step with the check on waitlist.source (0020_waitlist_source.sql). */
export const WAITLIST_SOURCES = ["join", "kickstarter"];

const EMAIL_RX = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;

/** The waitlist form, after the Turnstile check. Mirrors the table's own checks (0001_init.sql) so bad input is
    refused with a clear code rather than a database error. */
export async function waitlistForm(b: Record<string, any>, env: StoreEnv, fetch: Fetch): Promise<Reply> {
  if (!formsOn(env)) return { status: 503, body: { error: "not_configured" } };
  if (!(await turnstileOk(b.turnstile_token, "waitlist", env, fetch))) { log({ event: "form", form: "waitlist", outcome: "turnstile_failed" }); return { status: 403, body: { error: "turnstile_failed" } }; }
  const row = {
    email: str(b.email, 300).toLowerCase(), first_name: str(b.first_name, 60) || null, nation: str(b.nation, 30) || null,
    plans_when: str(b.plans_when, 60) || null, marketing_consent: b.marketing_consent === true, consent_wording: str(b.consent_wording, 2100)
  };
  if (row.email.length > 254 || !EMAIL_RX.test(row.email)) return { status: 400, body: { error: "invalid_email" } };
  if (b.source !== undefined && b.source !== null && b.source !== "") {
    if (typeof b.source !== "string" || !WAITLIST_SOURCES.includes(b.source)) return { status: 400, body: { error: "invalid_input" } };
    (row as Record<string, unknown>).source = b.source;
  }
  if ((row.first_name && row.first_name.length > 40) || (row.nation && row.nation.length > 20) || (row.plans_when && row.plans_when.length > 40)
      || !row.consent_wording || row.consent_wording.length > 2000) return { status: 400, body: { error: "invalid_input" } };
  const d: Db = { url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, fetch };
  await rest(d, "POST", "waitlist", row, "return=minimal");
  log({ event: "form", form: "waitlist", outcome: "saved", marketing: row.marketing_consent, source: (row as Record<string, unknown>).source || "join" });
  return { status: 201, body: { ok: true } };
}

/** "Report a concern", after the Turnstile check: submit_concern() with the public key, as support.html would call it.
    Returns the reference (a JSON string), or the database's error code as {message}, like PostgREST. */
export async function concernForm(b: Record<string, any>, env: StoreEnv, fetch: Fetch): Promise<Reply> {
  if (!formsOn(env) || !env.SUPABASE_ANON_KEY) return { status: 503, body: { message: "not_configured" } };
  if (!(await turnstileOk(b.turnstile_token, "concern", env, fetch))) { log({ event: "form", form: "concern", outcome: "turnstile_failed" }); return { status: 403, body: { message: "turnstile_failed" } }; }
  const args = { p_category: str(b.p_category, 40), p_about: str(b.p_about, 300) || null, p_details: str(b.p_details, 2100), p_email: str(b.p_email, 300) || null };
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/submit_concern`, {
    method: "POST", headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(args)
  });
  const out = (await res.json().catch(() => null)) as unknown;
  if (res.ok && typeof out === "string") { log({ event: "form", form: "concern", outcome: "saved" }); return { status: 200, body: out }; }
  const code = out && typeof (out as { message?: unknown }).message === "string" ? (out as { message: string }).message : "";
  const known = ["invalid_input", "invalid_email", "too_many_reports", "too_many_requests"].includes(code) ? code : "";
  log({ event: "form", form: "concern", outcome: known || "error", status: res.status });
  if (known) return { status: res.status >= 400 && res.status < 500 ? res.status : 400, body: { message: known } };
  return { status: 502, body: { message: "server" } };
}

/** The verified provider directory's application (provider-apply.html), after the Turnstile check: directory_apply() with
    the public key, as the page would call it. Returns the reference (a JSON string), or the database's error code as
    {message}, like PostgREST. The application itself is never logged. */
export async function directoryForm(b: Record<string, any>, env: StoreEnv, fetch: Fetch): Promise<Reply> {
  if (!formsOn(env) || !env.SUPABASE_ANON_KEY) return { status: 503, body: { message: "not_configured" } };
  if (!(await turnstileOk(b.turnstile_token, "directory", env, fetch))) { log({ event: "form", form: "directory", outcome: "turnstile_failed" }); return { status: 403, body: { message: "turnstile_failed" } }; }
  if (!b.p || typeof b.p !== "object" || Array.isArray(b.p)) return { status: 400, body: { message: "invalid_input" } };
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/directory_apply`, {
    method: "POST", headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ p: b.p })
  });
  const out = (await res.json().catch(() => null)) as unknown;
  if (res.ok && typeof out === "string") { log({ event: "form", form: "directory", outcome: "saved" }); return { status: 200, body: out }; }
  const code = out && typeof (out as { message?: unknown }).message === "string" ? (out as { message: string }).message : "";
  const known = ["invalid_input", "invalid_email", "no_breeders", "already_applied", "too_many_requests"].includes(code) ? code : "";
  log({ event: "form", form: "directory", outcome: known || "error", status: res.status });
  if (known) return { status: res.status >= 400 && res.status < 500 ? res.status : 400, body: { message: known } };
  return { status: 502, body: { message: "server" } };
}
