/* Pawprentice insurer hand-off Worker. OFF: read docs/insurer-handoff.md first (FCA, ASA, data protection).
   Nothing is passed on unless INSURER_LEADS = "on", the insurer is in partners_insurers with active = true, and the
   request carries the person's explicit consent in the exact current wording, naming that insurer and the fields.

   From the app (browser origins in ALLOWED_ORIGINS only):
     POST /lead      {insurer, requestId, first_name, email, puppy_age_weeks?, breed?, postcode_district?, locale,
                      consent: {granted: true, wording, version, fields}}      -> {ok, lead_id, withdraw_token, forwarded}
     POST /withdraw  {lead_id, token}                                         -> {ok, insurer_told}
   For fee reconciliation (no browser; Authorization: Bearer ADMIN_TOKEN):
     GET  /admin/referrals?month=YYYY-MM                                      -> CSV, no personal data
   Cron (every 15 minutes): retries leads that could not be delivered (for 24 hours, while consent stands), retries
   withdrawal notices, and deletes lead details 30 days after delivery (purge_old_insurer_leads).

   Logs never hold names, emails, postcodes or tokens. */
import STR from "../../../www/content/en/strings-insurer.json";
import { adapterFor, type AdapterEnv, type Fetch, type Insurer, type Lead } from "./adapters";
import { withSecurityHeaders } from "../../shared/security-headers";
import { version as VERSION } from "../package.json";

export interface Env extends AdapterEnv {
  /** Secret. Supabase service role key. */
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** Secret. Bearer token for GET /admin/referrals. */
  ADMIN_TOKEN?: string;
  SUPABASE_URL: string;
  ALLOWED_ORIGINS: string;
  INSURER_LEADS?: string;
  REQUIRE_SIGN_IN?: string;
}
export interface Deps { fetch: Fetch; now: () => Date; uuid?: () => string; token?: () => string }

export const CONSENT_VERSION = "1";
export const FIELDS = ["first_name", "email", "puppy_age", "breed", "postcode_district"] as const;
export const MAX_BODY = 4 * 1024;
const S = STR as Record<string, string>;

const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line));
const json = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra } });
const origins = (env: Env) => (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const cors = (o: string): Record<string, string> => ({ "Access-Control-Allow-Origin": o, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" });
const bearer = (req: Request) => { const h = req.headers.get("Authorization") || ""; return h.startsWith("Bearer ") ? h.slice(7).trim() : ""; };
export const fill = (text: string, vars: Record<string, string>) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
/** The exact consent sentence for this insurer: what the app shows, and the only wording accepted. */
export const consentWording = (insurerName: string) => fill(S["insurer.consent_wording"], { insurer: insurerName });
/** Recorded with a withdrawal. Not shown to anyone, so it lives here rather than in the app's wording files. */
export const withdrawWording = (insurerName: string) => `I withdraw my consent for Pawprentice to share my details with ${insurerName}.`;

/* ---------- Small helpers ---------- */
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const emailHash = (e: string) => sha256(String(e || "").trim().toLowerCase());
function safeEqual(a: string, b: string) { let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }
function randomToken() { const b = crypto.getRandomValues(new Uint8Array(32)); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class DbError extends Error { constructor(public status: number, what: string) { super(`db_${what}_${status}`); } }
async function rest(env: Env, deps: Deps, method: string, path: string, body?: unknown, prefer?: string): Promise<any> {
  const headers: Record<string, string> = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
  if (prefer) headers.Prefer = prefer;
  const res = await deps.fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new DbError(res.status, path.split("?")[0]);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}
async function userFromToken(env: Env, deps: Deps, token: string): Promise<string | null> {
  if (!token) return null;
  const res = await deps.fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = (await res.json().catch(() => null)) as { id?: string } | null;
  return u && typeof u.id === "string" && UUID.test(u.id) ? u.id : null;
}

/* ---------- Validation ---------- */
export interface LeadInput { insurer: string; requestId: string; first_name: string; email: string; puppy_age_weeks: number | null; breed: string | null; postcode_district: string | null; locale: string; consent: { wording: string; version: string; fields: string[] } }

/** "EH6 4AB", "eh6" or "EH64AB" -> "EH6". Anything that is not a UK postcode district is refused. */
export function district(raw: unknown): string | null | false {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string" || raw.length > 10) return false;
  const v = raw.toUpperCase().replace(/\s+/g, "");
  const full = /^([A-Z]{1,2}[0-9][A-Z0-9]?)([0-9][A-Z]{2})$/.exec(v);
  const d = full ? full[1] : v;
  return /^[A-Z]{1,2}[0-9][A-Z0-9]?$/.test(d) ? d : false;
}

export function parseLead(b: Record<string, any>): LeadInput | { error: string } {
  const c = b.consent;
  if (!c || c.granted !== true) return { error: "consent_required" };
  if (typeof c.wording !== "string" || typeof c.version !== "string" || !Array.isArray(c.fields)) return { error: "consent_required" };
  const fields = [...new Set<string>(c.fields.filter((f: unknown): f is string => typeof f === "string"))].sort();
  if (fields.length !== FIELDS.length || fields.join() !== [...FIELDS].sort().join()) return { error: "consent_fields" };
  if (typeof b.insurer !== "string" || !/^[a-z0-9-]{2,40}$/.test(b.insurer)) return { error: "bad_request" };
  if (typeof b.requestId !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(b.requestId)) return { error: "bad_request" };
  const name = typeof b.first_name === "string" ? b.first_name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 40 || /[<>{}\\/@]|https?:/i.test(name)) return { error: "bad_fields" };
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/.test(email)) return { error: "bad_fields" };
  let age: number | null = null;
  if (b.puppy_age_weeks != null && b.puppy_age_weeks !== "") {
    if (!Number.isInteger(b.puppy_age_weeks) || b.puppy_age_weeks < 0 || b.puppy_age_weeks > 520) return { error: "bad_fields" };
    age = b.puppy_age_weeks;
  }
  let breed: string | null = null;
  if (b.breed != null && b.breed !== "") {
    if (typeof b.breed !== "string") return { error: "bad_fields" };
    breed = b.breed.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60) || null;
  }
  const d = district(b.postcode_district);
  if (d === false) return { error: "bad_fields" };
  const locale = typeof b.locale === "string" && /^[a-z]{2}(-[a-z]{2})?$/.test(b.locale) ? b.locale : "en";
  return { insurer: b.insurer, requestId: b.requestId, first_name: name, email, puppy_age_weeks: age, breed, postcode_district: d, locale, consent: { wording: c.wording, version: c.version, fields } };
}

/* ---------- Leads ---------- */
async function activeInsurer(env: Env, deps: Deps, id: string): Promise<Insurer | null> {
  const rows = await rest(env, deps, "GET", `partners_insurers?id=eq.${encodeURIComponent(id)}&active=is.true&select=id,name,delivery,endpoint,leads_email`);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}
async function insurerById(env: Env, deps: Deps, id: string): Promise<Insurer | null> {
  const rows = await rest(env, deps, "GET", `partners_insurers?id=eq.${encodeURIComponent(id)}&select=id,name,delivery,endpoint,leads_email`);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

/** Passes one stored lead on and records the outcome. Exported for tests. */
export async function deliver(env: Env, deps: Deps, ins: Insurer, row: Record<string, any>, consent: { wording: string; version: string; at: string }): Promise<boolean> {
  const lead: Lead = { id: row.id, first_name: row.first_name, email: row.email, puppy_age_weeks: row.puppy_age_weeks, breed: row.breed, postcode_district: row.postcode_district, consent };
  const res = await adapterFor(ins, deps.fetch, env).forward(ins, lead);
  const attempts = (row.attempts || 0) + 1;
  if (res.ok) {
    const at = deps.now().toISOString();
    await rest(env, deps, "PATCH", `insurer_leads?id=eq.${row.id}`, { status: "forwarded", forwarded_at: at, attempts, last_error: null }, "return=minimal");
    await rest(env, deps, "POST", "insurer_referrals?on_conflict=lead_id", { lead_id: row.id, insurer_id: ins.id, forwarded_at: at, insurer_ref: res.reference }, "resolution=ignore-duplicates,return=minimal");
    log({ event: "insurer_lead_forwarded", insurer: ins.id });
    return true;
  }
  await rest(env, deps, "PATCH", `insurer_leads?id=eq.${row.id}`, { status: res.retry && attempts < 5 ? "pending" : "failed", attempts, last_error: res.error.slice(0, 200) }, "return=minimal");
  log({ event: "insurer_lead_not_forwarded", insurer: ins.id, error: res.error, attempts });
  return false;
}

const LEADS_PER_DAY = 3;
async function createLead(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "too_large" }, 413, h);
  let b: Record<string, any>;
  try { b = JSON.parse(raw); if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; } catch { return json({ error: "bad_json" }, 400, h); }
  const p = parseLead(b);
  if ("error" in p) return json({ error: p.error }, 400, h);
  const ins = await activeInsurer(env, deps, p.insurer);
  if (!ins) return json({ error: "no_partner" }, 404, h);
  /* The consent must be the exact current sentence, naming this insurer. Anything else: nothing is shared. */
  if (p.consent.version !== CONSENT_VERSION || p.consent.wording !== consentWording(ins.name)) return json({ error: "consent_mismatch" }, 400, h);
  const user = await userFromToken(env, deps, bearer(req));
  if (env.REQUIRE_SIGN_IN !== "off" && !user) return json({ error: "sign_in" }, 401, h);

  const again = await rest(env, deps, "GET", `insurer_leads?request_id=eq.${p.requestId}&select=id,status`);
  if (Array.isArray(again) && again[0]) return json({ ok: true, lead_id: again[0].id, duplicate: true, forwarded: again[0].status === "forwarded" }, 200, h);

  /* At most LEADS_PER_DAY a day per account and per address: the address is typed in the app, so without this one
     account could pass on any number of other people's addresses. */
  const since = encodeURIComponent(new Date(deps.now().getTime() - 86_400_000).toISOString());
  const hash = await emailHash(p.email);
  const [byUser, byEmail] = await Promise.all([
    user ? rest(env, deps, "GET", `insurer_leads?user_id=eq.${user}&created_at=gt.${since}&select=id&limit=${LEADS_PER_DAY}`) : [],
    rest(env, deps, "GET", `insurer_consents?email_hash=eq.${encodeURIComponent(hash)}&granted=is.true&created_at=gt.${since}&select=id&limit=${LEADS_PER_DAY}`)
  ]);
  if ((Array.isArray(byUser) && byUser.length >= LEADS_PER_DAY) || (Array.isArray(byEmail) && byEmail.length >= LEADS_PER_DAY)) {
    return json({ error: "too_many_requests" }, 429, h);
  }

  const leadId = deps.uuid ? deps.uuid() : crypto.randomUUID();
  const token = deps.token ? deps.token() : randomToken();
  const at = deps.now().toISOString();
  const [consent] = await rest(env, deps, "POST", "insurer_consents", {
    insurer_id: ins.id, user_id: user, email_hash: hash, lead_id: leadId, granted: true,
    wording: p.consent.wording, version: p.consent.version, fields: p.consent.fields, locale: p.locale
  }, "return=representation");
  const row = { id: leadId, insurer_id: ins.id, user_id: user, consent_id: consent.id, request_id: p.requestId, first_name: p.first_name, email: p.email, puppy_age_weeks: p.puppy_age_weeks, breed: p.breed, postcode_district: p.postcode_district, withdraw_token_hash: await sha256(token), attempts: 0 };
  try { await rest(env, deps, "POST", "insurer_leads", row, "return=minimal"); }
  catch (e) {
    if (e instanceof DbError && e.status === 409) return json({ ok: true, lead_id: null, duplicate: true, forwarded: false }, 200, h);
    throw e;
  }
  const forwarded = await deliver(env, deps, ins, row, { wording: p.consent.wording, version: p.consent.version, at });
  return json({ ok: true, lead_id: leadId, withdraw_token: token, forwarded }, 200, h);
}

/* ---------- Withdrawal ---------- */
async function notifyWithdrawal(env: Env, deps: Deps, ins: Insurer, leadId: string): Promise<boolean> {
  const res = await adapterFor(ins, deps.fetch, env).withdraw(ins, leadId);
  if (res.ok) await rest(env, deps, "PATCH", `insurer_referrals?lead_id=eq.${leadId}`, { withdrawal_sent_at: deps.now().toISOString() }, "return=minimal");
  log({ event: "insurer_withdrawal_notice", insurer: ins.id, ok: res.ok });
  return res.ok;
}

async function withdraw(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "too_large" }, 413, h);
  let b: Record<string, any>;
  try { b = JSON.parse(raw); if (!b || typeof b !== "object") throw 0; } catch { return json({ error: "bad_json" }, 400, h); }
  const leadId = b.lead_id;
  if (typeof leadId !== "string" || !UUID.test(leadId)) return json({ error: "bad_request" }, 400, h);
  const [leads, consents, refs] = await Promise.all([
    rest(env, deps, "GET", `insurer_leads?id=eq.${leadId}&select=id,insurer_id,user_id,status,withdraw_token_hash`),
    rest(env, deps, "GET", `insurer_consents?lead_id=eq.${leadId}&select=insurer_id,user_id,email_hash,granted,version&order=created_at.asc`),
    rest(env, deps, "GET", `insurer_referrals?lead_id=eq.${leadId}&select=lead_id,withdrawn_at`)
  ]);
  const lead = Array.isArray(leads) ? leads[0] : null;
  const granted = Array.isArray(consents) ? consents.find((c: any) => c.granted) : null;
  if (!granted) return json({ error: "not_found" }, 404, h);
  if (lead) {
    /* While we still hold the details, the withdraw token (kept on the device) or the account that shared them. */
    const user = await userFromToken(env, deps, bearer(req));
    const tokenOk = typeof b.token === "string" && b.token.length <= 100 && safeEqual(await sha256(b.token), lead.withdraw_token_hash);
    if (!tokenOk && !(user && user === lead.user_id)) return json({ error: "forbidden" }, 403, h);
  }
  /* After the 30-day purge only the lead id is left to prove it: a random id only the person's device has. */
  if (consents.some((c: any) => c.granted === false)) return json({ ok: true, already: true }, 200, h);
  const ins = await insurerById(env, deps, granted.insurer_id);
  if (!ins) return json({ error: "not_found" }, 404, h);
  await rest(env, deps, "POST", "insurer_consents", {
    insurer_id: ins.id, user_id: granted.user_id, email_hash: granted.email_hash, lead_id: leadId, granted: false,
    wording: withdrawWording(ins.name), version: granted.version, fields: [], locale: "en"
  }, "return=minimal");
  if (lead) await rest(env, deps, "DELETE", `insurer_leads?id=eq.${leadId}`, undefined, "return=minimal");
  const ref = Array.isArray(refs) ? refs[0] : null;
  let told = false;
  if (ref) {
    await rest(env, deps, "PATCH", `insurer_referrals?lead_id=eq.${leadId}`, { withdrawn_at: deps.now().toISOString() }, "return=minimal");
    told = await notifyWithdrawal(env, deps, ins, leadId);
  }
  log({ event: "insurer_consent_withdrawn", insurer: ins.id, had_forwarded: !!ref, told });
  return json({ ok: true, insurer_told: ref ? told : null }, 200, h);
}

/* ---------- Cron ---------- */
export async function cron(env: Env, deps: Deps): Promise<{ retried: number; notices: number }> {
  let retried = 0, notices = 0;
  if (!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)) return { retried, notices };
  const now = deps.now().getTime();
  if (env.INSURER_LEADS === "on") {
    const since = new Date(now - 24 * 3600000).toISOString(), settled = new Date(now - 2 * 60000).toISOString();
    const rows = (await rest(env, deps, "GET", `insurer_leads?status=eq.pending&attempts=lt.5&created_at=gt.${since}&created_at=lt.${settled}&select=*&order=created_at.asc&limit=20`)) || [];
    for (const row of rows) {
      const cs = (await rest(env, deps, "GET", `insurer_consents?lead_id=eq.${row.id}&select=granted,wording,version,created_at&order=created_at.asc`)) || [];
      const yes = cs.find((c: any) => c.granted);
      if (!yes || cs.some((c: any) => c.granted === false)) continue;   // never without standing consent
      const ins = await activeInsurer(env, deps, row.insurer_id);
      if (!ins) continue;
      if (await deliver(env, deps, ins, row, { wording: yes.wording, version: yes.version, at: yes.created_at })) retried++;
    }
  }
  /* Withdrawal notices are sent even with INSURER_LEADS off: turning the feature off must not strand a withdrawal. */
  const week = new Date(now - 7 * 24 * 3600000).toISOString();
  const pending = (await rest(env, deps, "GET", `insurer_referrals?withdrawn_at=gt.${week}&withdrawal_sent_at=is.null&select=lead_id,insurer_id&limit=20`)) || [];
  for (const r of pending) {
    const ins = await insurerById(env, deps, r.insurer_id);
    if (ins && (await notifyWithdrawal(env, deps, ins, r.lead_id))) notices++;
  }
  await rest(env, deps, "POST", "rpc/purge_old_insurer_leads", {});
  return { retried, notices };
}

/* ---------- Reconciliation ---------- */
async function referralsCsv(url: URL, env: Env, deps: Deps): Promise<Response> {
  const m = /^(\d{4})-(\d{2})$/.exec(url.searchParams.get("month") || "");
  if (!m || +m[2] < 1 || +m[2] > 12) return json({ error: "bad_request" }, 400);
  const from = new Date(Date.UTC(+m[1], +m[2] - 1, 1)).toISOString(), to = new Date(Date.UTC(+m[1], +m[2], 1)).toISOString();
  const rows = (await rest(env, deps, "GET", `insurer_referrals?and=(forwarded_at.gte.${from},forwarded_at.lt.${to})&select=lead_id,insurer_id,forwarded_at,insurer_ref,withdrawn_at,fee_status,fee_pence&order=forwarded_at.asc`)) || [];
  const cols = ["lead_id", "insurer_id", "forwarded_at", "insurer_ref", "withdrawn_at", "fee_status", "fee_pence"];
  /* Quoted where needed, and a leading = + - @ neutralised so a spreadsheet never runs an insurer reference as a formula. */
  const cell = (v: unknown) => { let s = v == null ? "" : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(","), ...rows.map((r: any) => cols.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
  return new Response(csv, { status: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="referrals-${m[1]}-${m[2]}.csv"`, "Cache-Control": "no-store" } });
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
  const configured = !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  try {
    if (path === "/health") return json({ ok: true, version: VERSION, leads: env.INSURER_LEADS === "on" }, 200, { "Access-Control-Allow-Origin": "*" });
    if (path === "/admin/referrals") {
      if (req.method !== "GET") return json({ error: "method" }, 405, { Allow: "GET" });
      if (!env.ADMIN_TOKEN || !configured) return json({ error: "not_configured" }, 503);
      if (!safeEqual(bearer(req), env.ADMIN_TOKEN)) return json({ error: "auth" }, 401);
      return await referralsCsv(url, env, deps);
    }
    if (path !== "/lead" && path !== "/withdraw") return json({ error: "not_found" }, 404);
    if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: h });
    if (!allowed) return json({ error: "origin" }, 403, h);
    if (req.method !== "POST") return json({ error: "method" }, 405, { ...h, Allow: "POST, OPTIONS" });
    if (!configured) return json({ error: "not_configured" }, 503, h);
    /* Withdrawal always works, even with the feature switched off. */
    if (path === "/withdraw") return await withdraw(req, env, deps, h);
    if (env.INSURER_LEADS !== "on") return json({ error: "off" }, 503, h);
    return await createLead(req, env, deps, h);
  } catch (e) {
    const kind = e instanceof Error && e.message.startsWith("db_") ? e.message : "internal";
    console.error(JSON.stringify({ event: "insurer_error", path, kind }));
    return json({ error: "server" }, 502, h);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env, { fetch: (i, init) => fetch(i, init), now: () => new Date() });
  },
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(cron(env, { fetch: (i, init) => fetch(i, init), now: () => new Date() }).then(() => undefined));
  }
} satisfies ExportedHandler<Env>;
