/* Pawprentice email Worker. See README.md and docs/emails.md for set-up.

   Cron (wrangler.toml):
     "* * * * *"   send what is due in the outbox (public.scheduled_sends), each one checked against preferences,
                   suppression and progress at the moment of sending, then marked sent / skipped / retry / failed
     "17 9 * * *"  plan the day's "carry on" reminders and re-engagement emails, queue the lifecycle emails that are
                   due (lifecycle_queue_due, 0031) when LIFECYCLE_EMAILS = "on", and purge old outbox rows
   From the preferences page and the app (browser origins in ALLOWED_ORIGINS only):
     GET  /prefs?t=TOKEN                                   -> {reminders, marketing, never}
     POST /prefs      {t, reminders?, marketing?, wording?, never?}
     POST /unsubscribe {t, c}                              c: reminders | marketing | checkins | lifecycle | all | never
     GET  /me/prefs   (signed in)                          -> {reminders, marketing, never}
     POST /me/prefs   (signed in) {reminders?, marketing?, wording?}
   From mail apps (no browser origin):
     GET  /u/TOKEN?c=...   the unsubscribe link in the footer: only redirects to the preferences page (link
                           scanners open links, so a GET never changes anything)
     POST /u/TOKEN?c=...   RFC 8058 one-click unsubscribe (the List-Unsubscribe-Post header): unsubscribes at once
   From the provider:
     POST /webhooks/resend     Svix signature checked
     POST /webhooks/postmark   HTTP basic auth checked
   From the app and the website (store readiness, src/store.ts; browser origins in ALLOWED_ORIGINS only):
     POST /review/sign-in {email, code}                    the App Review demo account (REVIEW_DEMO = "on")
     POST /forms/waitlist {..., turnstile_token}           join.html, checked with Turnstile, then saved
     POST /forms/concern  {..., turnstile_token}           support.html, checked with Turnstile, then submit_concern()
     POST /forms/directory {p, turnstile_token}            provider-apply.html, checked with Turnstile, then directory_apply()
   GET /health                                           -> {ok, version, sending, provider} (admin console Service health)

   Nothing is sent unless SENDING = "on" and EMAIL_PROVIDER names a provider whose key is set. Logs never hold
   addresses, names, tokens or IP addresses. */
import { emailHash, signPref, verifyPref, type Fetch } from "./crypto";
import { pickProvider, type EmailProvider, type OutMessage } from "./providers";
import { decide, type Claimed } from "./policy";
import { planReminders, type Candidate } from "./plan";
import { render, isTemplate, items, CATEGORY, LIFECYCLE_MARKETING } from "./render";
import { rest, rpc, userFromToken, type Db } from "./supabase";
import { basicAuthOk, postmarkEvent, resendEvent, verifySvix, type HookEvent } from "./webhooks";
import { concernForm, directoryForm, reviewSignIn, waitlistForm, type StoreEnv } from "./store";
import { withSecurityHeaders } from "../../shared/security-headers";
import { version as VERSION } from "../package.json";

export interface Env extends StoreEnv {
  /** Secret. Supabase service role key: bypasses row-level security, so it must never reach a browser. */
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** Secret. Signs the tokens in unsubscribe and preference links. A long random string; changing it breaks old links. */
  UNSUBSCRIBE_SECRET: string;
  /** Secret, with EMAIL_PROVIDER = "resend". */
  RESEND_API_KEY?: string;
  /** Secret. The Resend webhook's signing secret (whsec_...). */
  RESEND_WEBHOOK_SECRET?: string;
  /** Secret, with EMAIL_PROVIDER = "postmark". */
  POSTMARK_SERVER_TOKEN?: string;
  /** Secret. "user:password" set in the Postmark webhook URL (https://user:password@.../webhooks/postmark). */
  POSTMARK_WEBHOOK_AUTH?: string;
  SUPABASE_URL: string;
  SITE_URL: string;
  WORKER_URL: string;
  ALLOWED_ORIGINS: string;
  EMAIL_PROVIDER?: string;
  EMAIL_FROM: string;
  EMAIL_FROM_MARKETING?: string;
  REPLY_TO?: string;
  COMPANY_NAME?: string;
  COMPANY_ADDRESS?: string;
  POSTMARK_STREAM?: string;
  POSTMARK_BROADCAST_STREAM?: string;
  SENDING?: string;
  REMINDERS_NEED_CONSENT?: string;
  /** "on": the daily cron also queues the lifecycle emails that are due (lifecycle_queue_due, 0031). */
  LIFECYCLE_EMAILS?: string;
  PASS_RECEIPTS?: string;
  /** The moderator's address for moderator alerts (supabase/migrations/0010_moderator_alerts.sql). Empty: no alerts. */
  MODERATOR_EMAIL?: string;
}

export interface Deps { fetch: Fetch; now: () => Date; provider?: EmailProvider }

export const MAX_BODY = 4 * 1024;
export const MAX_FORM_BODY = 8 * 1024;
export const MAX_WEBHOOK_BODY = 256 * 1024;
export const BATCH = 25;

const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line));

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra } });
}
const origins = (env: Env) => (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const cors = (origin: string) => ({ "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" });
const db = (env: Env, deps: Deps): Db => ({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, fetch: deps.fetch });
const bearer = (req: Request) => { const h = req.headers.get("Authorization") || ""; return h.startsWith("Bearer ") ? h.slice(7).trim() : ""; };
const slash = (u: string) => (u || "").replace(/\/*$/, "/");

async function readJson(req: Request, max: number): Promise<Record<string, any> | null> {
  const raw = await req.text();
  if (raw.length > max) return null;
  try { const b = JSON.parse(raw); return b && typeof b === "object" && !Array.isArray(b) ? b : null; } catch { return null; }
}

/* ---------- Preferences ---------- */

interface PrefRow { id: string; email_hash: string; reminders: boolean; marketing: boolean; user_id?: string | null }
export type Choice = "reminders" | "marketing" | "checkins" | "lifecycle" | "all" | "never";
export const CHOICES: Choice[] = ["reminders", "marketing", "checkins", "lifecycle", "all", "never"];
/** Which unsubscribe link each category of email carries. Invites go to people who never signed up: "never". */
export const UNSUB_CHOICE: Record<string, Choice> = { reminders: "reminders", marketing: "marketing", invite: "never", checkins: "checkins", lifecycle: "lifecycle" };
const toChoice = (c: unknown): Choice | null => (c === "invites" ? "never" : CHOICES.includes(c as Choice) ? (c as Choice) : null);

async function prefById(d: Db, id: string): Promise<PrefRow | null> {
  const rows = await rest(d, "GET", `email_preferences?id=eq.${id}&select=id,email_hash,reminders,marketing,user_id`);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}
async function neverEmail(d: Db, hash: string): Promise<boolean> {
  const rows = await rest(d, "GET", `email_suppression?email_hash=eq.${hash}&select=reason`);
  return Array.isArray(rows) && rows.length > 0;
}
async function event(d: Db, row: Record<string, unknown>, prefer = "return=minimal"): Promise<any> {
  return rest(d, "POST", "email_events" + (row.provider_event_id ? "?on_conflict=provider,provider_event_id" : ""), row, prefer);
}

/** Applies an unsubscribe choice to one preferences row. */
async function unsubscribe(d: Db, p: PrefRow, c: Choice, source: string): Promise<void> {
  if (c === "never") {
    await rest(d, "POST", "email_suppression?on_conflict=email_hash", { email_hash: p.email_hash, reason: "do_not_contact", note: "unsubscribe:" + source }, "resolution=ignore-duplicates,return=minimal");
  }
  const patch: Record<string, boolean> = {};
  if (c === "reminders" || c === "all" || c === "never") patch.reminders = false;
  if (c === "marketing" || c === "all" || c === "never") patch.marketing = false;
  if (Object.keys(patch).length) await rest(d, "PATCH", `email_preferences?id=eq.${p.id}`, patch, "return=minimal");
  /* Check-in emails (0024) are switched off on the person's enrolment, which also cancels what is waiting. */
  if ((c === "checkins" || c === "all" || c === "never") && p.user_id) await rpc(d, "checkin_emails_off", { p_user: p.user_id });
  /* Lifecycle emails (0031) the same way: their settings row is deleted and what is waiting cancelled. */
  if ((c === "lifecycle" || c === "all" || c === "never") && p.user_id) await rpc(d, "lifecycle_emails_off", { p_user: p.user_id });
  await event(d, { email_hash: p.email_hash, event: "unsubscribed", detail: { choice: c, source } });
  log({ event: "email_unsubscribed", choice: c, source });
}

const WORDING_MAX = 2000;

/** Sets preferences from the preferences page or the app. Turning marketing on needs the exact wording the person
    saw, which is stored with the time (consent has to be provable). "never" here can only be turned off if the
    person asked for it themselves: a bounce or complaint stays. */
async function setPrefs(d: Db, p: PrefRow, b: Record<string, any>, source: "preferences" | "app"): Promise<Response | null> {
  const patch: Record<string, unknown> = {};
  if (typeof b.reminders === "boolean") patch.reminders = b.reminders;
  if (b.marketing === false) patch.marketing = false;
  if (b.marketing === true) {
    const wording = typeof b.wording === "string" ? b.wording.trim() : "";
    if (!wording || wording.length > WORDING_MAX) return json({ error: "wording_required" }, 400);
    Object.assign(patch, { marketing: true, marketing_wording: wording, marketing_source: source, marketing_at: new Date().toISOString() });
  }
  if (b.never === true) {
    await rest(d, "POST", "email_suppression?on_conflict=email_hash", { email_hash: p.email_hash, reason: "do_not_contact", note: "preferences" }, "resolution=ignore-duplicates,return=minimal");
    Object.assign(patch, { reminders: false, marketing: false });
  } else if (b.never === false || patch.reminders === true || patch.marketing === true) {
    await rest(d, "DELETE", `email_suppression?email_hash=eq.${p.email_hash}&reason=eq.do_not_contact`, undefined, "return=minimal");
  }
  if (Object.keys(patch).length) await rest(d, "PATCH", `email_preferences?id=eq.${p.id}`, patch, "return=minimal");
  await event(d, { email_hash: p.email_hash, event: "preferences", detail: { reminders: patch.reminders, marketing: patch.marketing, never: b.never === true ? true : b.never === false ? false : undefined, source } });
  return null;
}

async function prefsView(d: Db, id: string) {
  const p = await prefById(d, id);
  if (!p) return null;
  return { p, view: { reminders: p.reminders, marketing: p.marketing, never: await neverEmail(d, p.email_hash) } };
}

/* ---------- Webhooks ---------- */

async function applyHook(d: Db, e: HookEvent): Promise<void> {
  if (e.kind === "ignored") return;
  const hash = e.email ? await emailHash(e.email) : null;
  const inserted = await event(d, {
    email_hash: hash, event: e.kind, provider: e.provider, provider_event_id: e.eventId,
    detail: { hard: e.kind === "bounced" ? e.hard : undefined, message_id: e.messageId || undefined }
  }, "resolution=ignore-duplicates,return=representation");
  if (!Array.isArray(inserted) || !inserted.length) return;   // seen before
  if (!hash) return;
  if ((e.kind === "bounced" && e.hard) || e.kind === "complained") {
    await rest(d, "POST", "email_suppression?on_conflict=email_hash", { email_hash: hash, reason: e.kind === "complained" ? "complaint" : "hard_bounce", note: e.provider }, "resolution=ignore-duplicates,return=minimal");
  }
  /* A spam complaint is the strongest "stop": no reminders or marketing either, even if the suppression is lifted. */
  if (e.kind === "complained") await rest(d, "PATCH", `email_preferences?email_hash=eq.${hash}`, { reminders: false, marketing: false }, "return=minimal");
  if (e.kind === "unsubscribed") await rest(d, "PATCH", `email_preferences?email_hash=eq.${hash}`, { marketing: false }, "return=minimal");
  log({ event: "email_webhook", provider: e.provider, kind: e.kind, hard: e.hard });
}

/* ---------- Sending ---------- */

/* The withdrawal acknowledgement (0056): what can have happened, and the date and time it was received, in the person's
   language, in UTC (said so in the text), with seconds left out. */
const WD_OUTCOMES = ["received", "cancelled", "cancel_at_period_end", "already_ended", "not_found", "cancel_failed"];
const WD_REFUNDS = ["none", "review", "refunded", "refund_failed"];
const INTL_LOCALE: Record<string, string> = { en: "en-GB", de: "de-DE", cy: "cy-GB" };
export function whenText(iso: string, locale: string): string {
  const base = String(locale || "en").toLowerCase(), l = INTL_LOCALE[base] || INTL_LOCALE[base.split("-")[0]] || "en-GB";
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC", timeZoneName: "short" };
  try { return new Intl.DateTimeFormat(l, opts).format(new Date(iso)); } catch { return new Intl.DateTimeFormat("en-GB", opts).format(new Date(iso)); }
}

const validAddress = (a?: string) => { const v = (a || "").trim(); return /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(v) && v.length <= 254 ? v : null; };
const configured = (env: Env) => !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
const sendingOn = (env: Env) => env.SENDING === "on" && configured(env) && !!env.EMAIL_FROM && !!env.SITE_URL;

export interface SendReport { claimed: number; sent: number; skipped: number; retry: number; failed: number }

/** Builds the message for one claimed row. Exported for tests. */
export async function compose(row: Claimed, env: Env): Promise<OutMessage> {
  const site = slash(env.SITE_URL);
  const vars: Record<string, string> = { ...(row.vars || {}), siteUrl: site };
  if (row.first_name) vars.name = row.first_name;
  if (row.confirm_token) vars.confirmUrl = site + "join.html?confirm=" + encodeURIComponent(row.confirm_token);
  if (row.ref) {
    vars.code = row.ref;
    if (row.template === "certificate") vars.checkUrl = site + "verify.html?code=" + encodeURIComponent(row.ref);
    if (row.template === "household_invite") vars.inviteUrl = site + "#invite=" + encodeURIComponent(row.ref);
    if (row.template === "partner_invite") vars.inviteUrl = site + "#partner=" + encodeURIComponent(row.ref);
  }
  /* The check-in email only ever says which check-in (1, 6 or 12 months): nothing else from the outbox row. */
  if (row.template === "checkin_due") {
    if (!/^(1|6|12)$/.test(String(vars.wave ?? ""))) throw new Error("bad_wave");
    for (const k of Object.keys(vars)) if (!["wave", "siteUrl", "name"].includes(k)) delete vars[k];
  }
  /* A Kickstarter reward code (0028_kickops.sql): the code, its redeem link and nothing else. The code is checked for
     its shape, so a stray outbox value can never become a link. */
  if (row.template === "backer_code") {
    if (!row.ref || !/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/.test(row.ref)) throw new Error("bad_code");
    vars.redeemUrl = site + "#redeem=" + encodeURIComponent(row.ref);
    for (const k of Object.keys(vars)) if (!["code", "redeemUrl", "siteUrl"].includes(k)) delete vars[k];
  }
  /* A partner's bulk invitation (0034_partners2.sql): the organisation's name and the #partner= link, nothing else.
     The invite code is checked for its shape (random_code's alphabet), so a stray outbox value never becomes a link. */
  if (row.template === "partner_bulk_invite") {
    if (!row.ref || !/^[A-HJ-NP-Z2-9]{8,16}$/.test(row.ref)) throw new Error("bad_invite");
    if (!vars.org || !/^[^<>{}]{1,80}$/.test(String(vars.org))) throw new Error("bad_org");
    vars.inviteUrl = site + "#partner=" + encodeURIComponent(row.ref);
    for (const k of Object.keys(vars)) if (!["org", "inviteUrl", "siteUrl"].includes(k)) delete vars[k];
  }
  /* The acknowledgement of an EU withdrawal (0056_withdrawal.sql; docs/withdrawal.md): what the person sent and when it
     was received, in their language, with the date and time in UTC. Every value is checked for its shape, and the plan's
     name, what happened and the refund line are the template's own wording (its "label" items), never the row's text. */
  if (row.template === "withdrawal_ack") {
    const ok = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(String(vars.receivedAt ?? "")) && ["learner", "household"].includes(String(vars.plan))
      && /^W-[0-9A-F]{8}$/.test(String(vars.reference ?? "")) && WD_OUTCOMES.includes(String(vars.outcome)) && WD_REFUNDS.includes(String(vars.refund));
    if (!ok || !row.ref) throw new Error("bad_withdrawal");
    const L = Object.fromEntries(items("withdrawal_ack", row.locale).filter((x) => x.kind === "label").map((x) => [x.id, x.text]));
    const full = /^[\p{L}\p{M}' .,-]{1,80}$/u.test(String(vars.fullName ?? "")) ? String(vars.fullName) : "";
    const out: Record<string, string> = { siteUrl: vars.siteUrl, reference: String(vars.reference), when: whenText(String(vars.receivedAt), row.locale), email: String(row.email || ""),
      planName: L["plan_" + vars.plan], outcomeText: L["outcome_" + vars.outcome] || "", refundText: vars.refund === "none" ? "" : L["refund_" + vars.refund] || "" };
    out.fullName = full || "-";   /* only if the row was changed by hand: the database keeps letters and punctuation only */
    if (vars.name) out.name = vars.name;
    for (const k of Object.keys(vars)) delete vars[k];
    Object.assign(vars, out);
  }
  /* "We are live on Kickstarter" (0028): the campaign's https address, and the first name if the sign-up gave one. */
  if (row.template === "campaign_live") {
    if (!/^https:\/\/[^\s"<>]{4,300}$/.test(String(vars.campaignUrl ?? ""))) throw new Error("bad_campaign_url");
    for (const k of Object.keys(vars)) if (!["campaignUrl", "siteUrl", "name"].includes(k)) delete vars[k];
  }
  /* The lifecycle emails (0031): only the puppy's name if the database gave one (it does not today, so the layout's
     "your puppy" is used), and for the countdown how many days. Nothing else from the outbox row, never a date. */
  if (row.category === "lifecycle") {
    if (row.template === "lifecycle_week" || row.template === "lifecycle_tomorrow") {
      if (!/^(7|1)$/.test(String(vars.days ?? ""))) throw new Error("bad_days");
    }
    if (vars.puppy != null && !/^[\p{L}\p{M}' .-]{1,40}$/u.test(String(vars.puppy))) delete vars.puppy;
    for (const k of Object.keys(vars)) if (!["puppy", "days", "siteUrl", "name"].includes(k)) delete vars[k];
  }
  if (row.template === "moderator_alert") {
    vars.adminUrl = site + "admin/";
    for (const k of ["count", "meetup", "person", "concern", "ai_answer"]) vars[k] = /^\d{1,6}$/.test(String(vars[k] ?? "")) ? String(vars[k]) : "0";
  }
  const token = row.pref_id && env.UNSUBSCRIBE_SECRET ? await signPref(env.UNSUBSCRIBE_SECRET, row.pref_id) : null;
  const choice = UNSUB_CHOICE[row.category];
  const unsub = token && choice && env.WORKER_URL ? `${env.WORKER_URL.replace(/\/+$/, "")}/u/${token}?c=${choice}` : undefined;
  const out = render({
    template: row.template, locale: row.locale, vars, category: row.category,
    links: { unsubscribe: unsub, preferences: token ? `${site}email-preferences.html?t=${encodeURIComponent(token)}` : undefined, privacy: site + "privacy.html" },
    company: { name: env.COMPANY_NAME || "", address: env.COMPANY_ADDRESS || "" }
  });
  const headers: Record<string, string> = {};
  if (unsub) { headers["List-Unsubscribe"] = `<${unsub}>`; headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"; }
  return {
    to: row.email as string,
    from: marketingKind(row) && env.EMAIL_FROM_MARKETING ? env.EMAIL_FROM_MARKETING : env.EMAIL_FROM,
    replyTo: env.REPLY_TO || undefined,
    subject: out.subject, html: out.html, text: out.text, headers,
    tags: { template: row.template, category: row.category },
    idempotencyKey: row.id, category: marketingKind(row) ? "marketing" : row.category
  };
}
/** Marketing in kind: the marketing category, and the lifecycle emails the plan marks as marketing (sender and stream). */
const marketingKind = (row: Claimed) => row.category === "marketing" || (row.category === "lifecycle" && LIFECYCLE_MARKETING.includes(row.template));

export async function sendDue(env: Env, deps: Deps): Promise<SendReport> {
  const r: SendReport = { claimed: 0, sent: 0, skipped: 0, retry: 0, failed: 0 };
  if (!sendingOn(env)) return r;
  const d = db(env, deps);
  const provider = deps.provider || pickProvider(env, deps.fetch);
  const rows = ((await rpc(d, "email_claim_due", { p_limit: BATCH })) || []) as Claimed[];
  r.claimed = rows.length;
  for (const claimed of rows) {
    /* The moderator alert has no address in the database: it goes to MODERATOR_EMAIL (skipped when that is empty). */
    const row: Claimed = claimed.template === "moderator_alert" ? { ...claimed, email: validAddress(env.MODERATOR_EMAIL), email_hash: null } : claimed;
    const mark = (p_status: string, p_reason?: string, p_provider_id?: string) =>
      rpc(d, "email_mark", { p_id: row.id, p_status, p_provider: provider.name, p_provider_id: p_provider_id ?? null, p_reason: p_reason ?? null });
    try {
      if (!isTemplate(row.template) || CATEGORY[row.template] !== row.category) { await mark("failed", "unknown_template"); r.failed++; continue; }
      const dec = decide(row, env);
      if (!dec.send) { await mark("skipped", dec.reason); r.skipped++; continue; }
      let msg: OutMessage;
      try { msg = await compose(row, env); } catch { await mark("failed", "render_error"); r.failed++; continue; }
      const res = await provider.send(msg);
      if (res.ok) { await mark("sent", undefined, res.id); r.sent++; }
      else {
        if (res.suppress && row.email_hash) {
          await rest(d, "POST", "email_suppression?on_conflict=email_hash", { email_hash: row.email_hash, reason: res.suppress, note: provider.name }, "resolution=ignore-duplicates,return=minimal");
        }
        if (res.retry) { await mark("retry", res.error); r.retry++; } else { await mark("failed", res.error); r.failed++; }
      }
    } catch {
      /* Left as "sending": email_claim_due puts it back after 15 minutes, so a crash cannot send it twice at once. */
      r.retry++;
    }
  }
  if (rows.length) log({ event: "email_send_batch", provider: provider.name, ...r });
  return r;
}

export async function planDaily(env: Env, deps: Deps): Promise<{ planned: number }> {
  if (!sendingOn(env)) return { planned: 0 };
  const d = db(env, deps);
  const cands = ((await rpc(d, "email_reminder_candidates")) || []) as Candidate[];
  const planned = planReminders(cands, deps.now(), { remindersNeedConsent: env.REMINDERS_NEED_CONSENT === "on" });
  if (planned.length) await rest(d, "POST", "scheduled_sends?on_conflict=dedupe_key", planned, "resolution=ignore-duplicates,return=minimal");
  /* Lifecycle emails (0031_lifecycle.sql): the database works out who is due and applies the caps. Off unless
     LIFECYCLE_EMAILS = "on" (the owner may schedule lifecycle_queue_due with pg_cron instead). */
  let lifecycle = 0;
  if (env.LIFECYCLE_EMAILS === "on") lifecycle = Number(await rpc(d, "lifecycle_queue_due")) || 0;
  await rpc(d, "purge_old_email_data");
  log({ event: "email_planned", candidates: cands.length, planned: planned.length, lifecycle });
  return { planned: planned.length + lifecycle };
}

export async function scheduled(cron: string, env: Env, deps: Deps): Promise<unknown> {
  return cron === "* * * * *" ? sendDue(env, deps) : planDaily(env, deps);
}

/* ---------- Routing ---------- */

/** Every response, from every route and error path, carries the security headers (worker/shared/security-headers.ts). */
export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  return withSecurityHeaders(await route(req, env, deps));
}

async function route(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const origin = (req.headers.get("Origin") || "").replace(/\/+$/, "");
  const allowed = !!origin && origins(env).includes(origin);
  const h = allowed ? cors(origin) : {};
  const d = db(env, deps);
  try {
    if (path === "/health") return json({ ok: true, version: VERSION, sending: sendingOn(env), provider: env.EMAIL_PROVIDER || "log" }, 200, { "Access-Control-Allow-Origin": "*" });

    if (path === "/webhooks/resend" || path === "/webhooks/postmark") {
      if (req.method !== "POST") return json({ error: "method" }, 405, { Allow: "POST" });
      if (!configured(env)) return json({ error: "not_configured" }, 503);
      const raw = await req.text();
      if (raw.length > MAX_WEBHOOK_BODY) return json({ error: "too_large" }, 413);
      let e: HookEvent;
      if (path === "/webhooks/resend") {
        if (!env.RESEND_WEBHOOK_SECRET) return json({ error: "not_configured" }, 503);
        const hd = { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") };
        if (!(await verifySvix(env.RESEND_WEBHOOK_SECRET, hd, raw, Math.floor(deps.now().getTime() / 1000)))) return json({ error: "signature" }, 401);
        let body: Record<string, any>; try { body = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }
        e = resendEvent(hd.id as string, body);
      } else {
        if (!env.POSTMARK_WEBHOOK_AUTH) return json({ error: "not_configured" }, 503);
        if (!basicAuthOk(req.headers.get("Authorization"), env.POSTMARK_WEBHOOK_AUTH)) return json({ error: "auth" }, 401, { "WWW-Authenticate": 'Basic realm="webhooks"' });
        let body: Record<string, any>; try { body = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }
        e = postmarkEvent(body);
      }
      await applyHook(d, e);
      return json({ ok: true }, 200);
    }

    const u = path.match(/^\/u\/([^/]{10,100})$/);
    if (u) {
      const token = decodeURIComponent(u[1]);
      const c = toChoice(url.searchParams.get("c")) || "all";
      if (req.method === "GET" || req.method === "HEAD") {
        /* Never acts on a GET: mail scanners follow links. The page shows what this link would do and asks. */
        return new Response(null, { status: 303, headers: { Location: `${slash(env.SITE_URL)}email-preferences.html?t=${encodeURIComponent(token)}&c=${c}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
      }
      if (req.method !== "POST") return json({ error: "method" }, 405, { Allow: "GET, POST" });
      if (!configured(env)) return json({ error: "not_configured" }, 503);
      const id = await verifyPref(env.UNSUBSCRIBE_SECRET, token);
      if (!id) return json({ error: "bad_token" }, 400);
      const p = await prefById(d, id);
      if (!p) return json({ ok: true }, 200);   // already erased: nothing left to unsubscribe
      await unsubscribe(d, p, c, "one_click");
      return json({ ok: true }, 200);
    }

    /* Store readiness (src/store.ts): the App Review demo sign-in and the Turnstile-checked forms. */
    const store: Record<string, typeof reviewSignIn> = { "/review/sign-in": reviewSignIn, "/forms/waitlist": waitlistForm, "/forms/concern": concernForm, "/forms/directory": directoryForm };
    if (store[path]) {
      if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: h });
      if (!allowed) return json({ error: "origin" }, 403, h);
      if (req.method !== "POST") return json({ error: "method" }, 405, { ...h, Allow: "POST, OPTIONS" });
      /* a directory application carries its consent wording, so it may be a little larger than the other forms */
      const b = await readJson(req, path === "/forms/directory" ? 12 * 1024 : MAX_FORM_BODY); if (!b) return json({ error: "bad_json" }, 400, h);
      const r = await store[path](b, env, deps.fetch);
      return json(r.body, r.status, h);
    }

    const routes: Record<string, string[]> = { "/prefs": ["GET", "POST"], "/unsubscribe": ["POST"], "/me/prefs": ["GET", "POST"] };
    if (!routes[path]) return json({ error: "not_found" }, 404);
    if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: h });
    if (!allowed) return json({ error: "origin" }, 403, h);
    if (!routes[path].includes(req.method)) return json({ error: "method" }, 405, { ...h, Allow: routes[path].join(", ") + ", OPTIONS" });
    if (!configured(env) || !env.UNSUBSCRIBE_SECRET) return json({ error: "not_configured" }, 503, h);
    const withH = (res: Response) => { for (const [k, v] of Object.entries(h as Record<string, string>)) res.headers.set(k, v); return res; };

    if (path === "/me/prefs") {
      const user = await userFromToken(d, bearer(req));
      if (!user) return json({ error: "sign_in" }, 401, h);
      const id = (await rpc(d, "email_prefs_id", { p_email: user.email, p_user: user.id })) as string;
      if (req.method === "POST") {
        const b = await readJson(req, MAX_BODY); if (!b) return json({ error: "bad_json" }, 400, h);
        const p = await prefById(d, id); if (!p) return json({ error: "not_found" }, 404, h);
        const bad = await setPrefs(d, p, { reminders: b.reminders, marketing: b.marketing, wording: b.wording }, "app");
        if (bad) return withH(bad);
      }
      const v = await prefsView(d, id);
      return v ? json(v.view, 200, h) : json({ error: "not_found" }, 404, h);
    }

    const b = req.method === "POST" ? await readJson(req, MAX_BODY) : null;
    if (req.method === "POST" && !b) return json({ error: "bad_json" }, 400, h);
    const id = await verifyPref(env.UNSUBSCRIBE_SECRET, req.method === "GET" ? url.searchParams.get("t") : b?.t);
    if (!id) return json({ error: "bad_token" }, 400, h);
    const v = await prefsView(d, id);
    if (!v) return json({ error: "not_found" }, 404, h);
    if (path === "/unsubscribe") {
      const c = toChoice(b?.c); if (!c) return json({ error: "bad_request" }, 400, h);
      await unsubscribe(d, v.p, c, "page");
    } else if (req.method === "POST") {
      const bad = await setPrefs(d, v.p, b as Record<string, any>, "preferences");
      if (bad) return withH(bad);
    } else {
      return json(v.view, 200, h);
    }
    const after = await prefsView(d, id);
    return json(after ? after.view : { reminders: false, marketing: false, never: true }, 200, h);
  } catch (e) {
    const kind = e instanceof Error && e.message.startsWith("db_") ? e.message : "internal";
    console.error(JSON.stringify({ event: "email_error", path: path.startsWith("/u/") ? "/u" : path, kind }));
    return path.startsWith("/webhooks/") ? json({ error: "server" }, 500) : json({ error: "server" }, 502, h);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env, { fetch: (i, init) => fetch(i, init), now: () => new Date() });
  },
  async scheduled(ctrl: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(scheduled(ctrl.cron, env, { fetch: (i, init) => fetch(i, init), now: () => new Date() }).then(() => undefined));
  }
} satisfies ExportedHandler<Env>;
