import { beforeEach, describe, expect, it } from "vitest";
import { compose, handle, planDaily, scheduled, sendDue, type Deps, type Env } from "../src/index";
import { b64u, emailHash, hmac, signPref, verifyPref } from "../src/crypto";
import { decide, type Claimed } from "../src/policy";
import { planReminders, type Candidate } from "../src/plan";
import { logOnly, postmark, resend, type EmailProvider, type OutMessage, type SendResult } from "../src/providers";
import { postmarkEvent, resendEvent, verifySvix } from "../src/webhooks";
import pkg from "../package.json";

/* Supabase and the email provider are replaced by fakes: no network and no keys. The fake database keeps the few
   tables the Worker touches in memory and understands the PostgREST filters it uses, so the tests check what ends
   up stored. The SQL side (claiming, marking, RLS) has its own tests in supabase/tests/email_check.sql. */

const ORIGIN = "https://rossfarrow83.github.io";
const ALICE = "11111111-1111-4111-8111-111111111111";
const PREF = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2027-04-20T10:00:00Z");
const SECRET = "unsubscribe-secret-for-tests-only";

const ENV: Env = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", UNSUBSCRIBE_SECRET: SECRET,
  SITE_URL: "https://rossfarrow83.github.io/My-pup/", WORKER_URL: "https://email.example.workers.dev", ALLOWED_ORIGINS: ORIGIN,
  EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", REPLY_TO: "help@example.org",
  COMPANY_NAME: "Pawprentice Ltd", COMPANY_ADDRESS: "1 High Street, Leeds", SENDING: "on",
  RESEND_WEBHOOK_SECRET: "whsec_" + btoa("resend-webhook-secret-123"), POSTMARK_WEBHOOK_AUTH: "hook:pass"
};

interface Row { [k: string]: any }
class FakeDb {
  prefs: Row[] = [];
  suppression: Row[] = [];
  events: Row[] = [];
  outbox: Row[] = [];
  queue: Claimed[] = [];
  marks: Row[] = [];
  candidates: Candidate[] = [];
  purged = 0;
  tokens: Record<string, { id: string; email: string }> = { "good-token": { id: ALICE, email: "alice@example.org" } };
  calls: { method: string; path: string }[] = [];
  failMark = false;
  checkinsOff: string[] = [];
  lifecycleOff: string[] = [];

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input), method = (init.method || "GET").toUpperCase();
    const headers = (init.headers || {}) as Record<string, string>;
    const ok = (body: unknown, status = 200) => new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    expect(url.hostname).toBe("demo.supabase.co");
    expect(headers.apikey).toBe("service-role-secret");
    const path = url.pathname.replace(/^\/rest\/v1\//, "");
    this.calls.push({ method, path });
    if (url.pathname === "/auth/v1/user") {
      const u = this.tokens[(headers.Authorization || "").replace("Bearer ", "")];
      return u ? ok(u) : ok({ msg: "bad jwt" }, 401);
    }
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const prefer = headers.Prefer || "";
    const eq = (k: string) => { const v = url.searchParams.get(k); return v && v.startsWith("eq.") ? v.slice(3) : null; };
    switch (path) {
      case "rpc/email_claim_due": { const q = this.queue; this.queue = []; return ok(q); }
      case "rpc/email_mark": if (this.failMark) return ok({ message: "down" }, 503); this.marks.push(body); return ok(null);
      case "rpc/email_reminder_candidates": return ok(this.candidates);
      case "rpc/purge_old_email_data": this.purged++; return ok(null);
      case "rpc/checkin_emails_off": this.checkinsOff.push(body.p_user); return ok(null);
      case "rpc/lifecycle_emails_off": this.lifecycleOff.push(body.p_user); return ok(null);
      case "rpc/email_prefs_id": {
        const h = await emailHash(body.p_email);
        let p = this.prefs.find((x) => x.email_hash === h);
        if (!p) { p = { id: "33333333-3333-4333-8333-333333333333", email_hash: h, user_id: body.p_user, reminders: true, marketing: false }; this.prefs.push(p); }
        return ok(p.id);
      }
      case "email_preferences": {
        const id = eq("id"), h = eq("email_hash");
        const match = this.prefs.filter((p) => (id ? p.id === id : true) && (h ? p.email_hash === h : true));
        if (method === "GET") return ok(match.map(({ id, email_hash, reminders, marketing, user_id }) => ({ id, email_hash, reminders, marketing, user_id: user_id ?? null })));
        if (method === "PATCH") { for (const p of match) Object.assign(p, body); return ok(null); }
        break;
      }
      case "email_suppression": {
        const h = eq("email_hash"), reason = eq("reason");
        if (method === "GET") return ok(this.suppression.filter((s) => s.email_hash === h).map((s) => ({ reason: s.reason })));
        if (method === "POST") { if (!this.suppression.some((s) => s.email_hash === body.email_hash)) this.suppression.push(body); return ok(null); }
        if (method === "DELETE") { this.suppression = this.suppression.filter((s) => !(s.email_hash === h && (!reason || s.reason === reason))); return ok(null); }
        break;
      }
      case "email_events": {
        if (body.provider_event_id && this.events.some((e) => e.provider === body.provider && e.provider_event_id === body.provider_event_id)) return ok(prefer.includes("representation") ? [] : null);
        this.events.push(body);
        return ok(prefer.includes("representation") ? [body] : null);
      }
      case "scheduled_sends": {
        expect(url.searchParams.get("on_conflict")).toBe("dedupe_key");
        expect(prefer).toContain("ignore-duplicates");
        for (const r of body) if (!this.outbox.some((o) => o.dedupe_key === r.dedupe_key)) this.outbox.push(r);
        return ok(null);
      }
    }
    return ok({ message: "unexpected " + method + " " + path }, 500);
  };
}

function claimed(over: Partial<Claimed> = {}): Claimed {
  return {
    id: "44444444-4444-4444-8444-444444444444", template: "stalled_1", category: "reminders", locale: "en", attempts: 1,
    email: "alice@example.org", email_hash: "a".repeat(64), pref_id: PREF, reminders: true, marketing: false, suppressed: false,
    passed: false, confirmed: false, first_name: "Alice", vars: { puppy: "Biscuit" }, ref: null, confirm_token: null, ...over
  };
}

class FakeProvider implements EmailProvider {
  name = "resend" as const;
  sent: OutMessage[] = [];
  next: SendResult[] = [];
  async send(m: OutMessage): Promise<SendResult> { this.sent.push(m); return this.next.shift() || { ok: true, id: "msg_" + this.sent.length }; }
}

let fake: FakeDb, provider: FakeProvider, deps: Deps;
beforeEach(() => {
  fake = new FakeDb(); provider = new FakeProvider();
  deps = { fetch: fake.fetch, now: () => NOW, provider };
});

const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("https://email.example.workers.dev" + path, { method, headers: { Origin: ORIGIN, "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });

/* ---------- Tokens ---------- */

describe("preference tokens", () => {
  it("round-trip, and refuse tampering, another secret and junk", async () => {
    const t = await signPref(SECRET, PREF);
    expect(await verifyPref(SECRET, t)).toBe(PREF);
    expect(await verifyPref("other-secret", t)).toBeNull();
    expect(await verifyPref(SECRET, t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"))).toBeNull();
    expect(await verifyPref(SECRET, PREF.replace("2222", "3333") + "." + t.split(".")[1])).toBeNull();
    for (const junk of [null, "", "x.y", 42, "a".repeat(200)]) expect(await verifyPref(SECRET, junk)).toBeNull();
    expect(await verifyPref("", t)).toBeNull();
  });
});

/* ---------- Policy ---------- */

describe("who gets what (policy)", () => {
  const env = { UNSUBSCRIBE_SECRET: SECRET, WORKER_URL: ENV.WORKER_URL };
  it("suppressed addresses get nothing at all, even service emails", () => {
    expect(decide(claimed({ suppressed: true, template: "welcome", category: "service" }), env)).toEqual({ send: false, reason: "suppressed" });
  });
  it("reminders stop on completion or when turned off, and can be made to need consent", () => {
    expect(decide(claimed(), env)).toEqual({ send: true });
    expect(decide(claimed({ passed: true }), env)).toMatchObject({ send: false, reason: "completed" });
    expect(decide(claimed({ reminders: false }), env)).toMatchObject({ reason: "reminders_off" });
    expect(decide(claimed(), { ...env, REMINDERS_NEED_CONSENT: "on" })).toMatchObject({ reason: "no_consent" });
    expect(decide(claimed({ marketing: true }), { ...env, REMINDERS_NEED_CONSENT: "on" })).toEqual({ send: true });
  });
  it("re-engagement is marketing: only with consent", () => {
    expect(decide(claimed({ template: "reengage", category: "marketing" }), env)).toMatchObject({ reason: "no_consent" });
    expect(decide(claimed({ template: "reengage", category: "marketing", marketing: true }), env)).toEqual({ send: true });
  });
  it("nothing that needs an unsubscribe link goes without one", () => {
    expect(decide(claimed(), {})).toMatchObject({ reason: "no_unsubscribe_link" });
    expect(decide(claimed({ pref_id: null }), env)).toMatchObject({ reason: "no_unsubscribe_link" });
    expect(decide(claimed({ template: "welcome", category: "service" }), {})).toEqual({ send: true });
  });
  it("waitlist confirmations only while unconfirmed; receipts only when switched on; certificates need a code", () => {
    expect(decide(claimed({ template: "waitlist_confirm", category: "service", confirm_token: "tok" }), env)).toEqual({ send: true });
    expect(decide(claimed({ template: "waitlist_confirm", category: "service", confirmed: true }), env)).toMatchObject({ reason: "already_confirmed" });
    expect(decide(claimed({ template: "pass_receipt", category: "service" }), env)).toMatchObject({ reason: "receipts_off" });
    expect(decide(claimed({ template: "pass_receipt", category: "service" }), { ...env, PASS_RECEIPTS: "on" })).toEqual({ send: true });
    expect(decide(claimed({ template: "certificate", category: "service" }), env)).toMatchObject({ reason: "no_certificate" });
  });
});

/* ---------- Planning ---------- */

describe("the 2 / 5 / 12 day plan", () => {
  const day = 86400000;
  const cand = (idleDays: number, over: Partial<Candidate> = {}): Candidate => ({
    user_id: ALICE, last_active: new Date(NOW.getTime() - idleDays * day - 3600000).toISOString(), passed: false, reminders: true,
    marketing: false, suppressed: false, sent: [], last_reengage: null, locale: "en", ...over
  });
  const plan = (c: Candidate, o = {}) => planReminders([c], NOW, o).map((p) => p.template);
  it("sends the first on day 2, the second on day 5 and the third on day 12, each once", () => {
    expect(plan(cand(1))).toEqual([]);
    expect(plan(cand(2))).toEqual(["stalled_1"]);
    expect(plan(cand(5), { })).toEqual([]);                       // not without the first one
    expect(plan(cand(5, { sent: ["stalled_1"] }))).toEqual(["stalled_2"]);
    expect(plan(cand(12, { sent: ["stalled_1", "stalled_2"] }))).toEqual(["stalled_3"]);
    expect(plan(cand(13, { sent: ["stalled_1", "stalled_2", "stalled_3"] }))).toEqual([]);
    expect(plan(cand(3, { sent: ["stalled_1"] }))).toEqual([]);
  });
  it("stops on completion, suppression, or reminders off", () => {
    expect(plan(cand(2, { passed: true }))).toEqual([]);
    expect(plan(cand(2, { suppressed: true }))).toEqual([]);
    expect(plan(cand(2, { reminders: false }))).toEqual([]);
    expect(plan(cand(2), { remindersNeedConsent: true })).toEqual([]);
  });
  it("does not send the series to someone who left months ago", () => expect(plan(cand(60))).toEqual([]));
  it("'your puppy misses you' only with marketing consent, after the reminders, every 90 days at most", () => {
    expect(plan(cand(30))).toEqual([]);
    expect(plan(cand(30, { marketing: true }))).toEqual(["reengage"]);
    expect(plan(cand(30, { marketing: true, last_reengage: new Date(NOW.getTime() - 40 * day).toISOString() }))).toEqual([]);
    expect(plan(cand(30, { marketing: true, last_reengage: new Date(NOW.getTime() - 91 * day).toISOString() }))).toEqual(["reengage"]);
    expect(plan(cand(15, { marketing: true, sent: ["stalled_1", "stalled_2"] }))).toEqual(["stalled_3"]);
  });
  it("uses stable dedupe keys and a short expiry", () => {
    const [p] = planReminders([cand(2)], NOW);
    expect(p.dedupe_key).toBe(`stalled_1:${ALICE}`);
    expect(Date.parse(p.expires_at) - NOW.getTime()).toBe(2 * day);
    expect(planReminders([cand(2, { locale: "../x" })], NOW)[0].locale).toBe("en");
  });
  it("planDaily writes to the outbox with ignore-duplicates, so a second run adds nothing", async () => {
    fake.candidates = [cand(2), cand(5, { user_id: "55555555-5555-4555-8555-555555555555", sent: ["stalled_1"] })];
    expect(await planDaily(ENV, deps)).toEqual({ planned: 2 });
    expect(await scheduled("17 9 * * *", ENV, deps)).toEqual({ planned: 2 });
    expect(fake.outbox.map((o) => o.template).sort()).toEqual(["stalled_1", "stalled_2"]);
    expect(fake.purged).toBe(2);
  });
  it("plans nothing while sending is off", async () => {
    fake.candidates = [cand(2)];
    expect(await planDaily({ ...ENV, SENDING: "off" }, deps)).toEqual({ planned: 0 });
    expect(fake.calls).toEqual([]);
  });
});

/* ---------- Sending ---------- */

describe("sending what is due", () => {
  it("does nothing at all unless SENDING is on and the settings are there", async () => {
    fake.queue = [claimed()];
    for (const env of [{ ...ENV, SENDING: "off" }, { ...ENV, SENDING: undefined }, { ...ENV, EMAIL_FROM: "" }, { ...ENV, SUPABASE_SERVICE_ROLE_KEY: "" }]) {
      expect(await sendDue(env, deps)).toMatchObject({ claimed: 0 });
    }
    expect(fake.calls).toEqual([]);
    expect(provider.sent).toEqual([]);
  });

  it("sends a reminder with one-click unsubscribe headers, idempotency key and both versions", async () => {
    fake.queue = [claimed()];
    expect(await scheduled("* * * * *", ENV, deps)).toMatchObject({ claimed: 1, sent: 1 });
    const m = provider.sent[0];
    const token = await signPref(SECRET, PREF);
    expect(m.to).toBe("alice@example.org");
    expect(m.idempotencyKey).toBe(claimed().id);
    expect(m.headers["List-Unsubscribe"]).toBe(`<https://email.example.workers.dev/u/${token}?c=reminders>`);
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.html).toContain("Hi Alice,");
    expect(m.text).toContain("Alice");
    expect(m.text).toContain(`email-preferences.html?t=${encodeURIComponent(token)}`);
    expect(m.tags).toEqual({ template: "stalled_1", category: "reminders" });
    expect(fake.marks).toEqual([{ p_id: claimed().id, p_status: "sent", p_provider: "resend", p_provider_id: "msg_1", p_reason: null }]);
  });

  it("service emails have no List-Unsubscribe header; links are built from SITE_URL", async () => {
    fake.queue = [
      claimed({ id: "a1", template: "waitlist_confirm", category: "service", confirm_token: "tok-123", pref_id: PREF }),
      claimed({ id: "a2", template: "certificate", category: "service", ref: "TR-ABCD-1234" }),
      claimed({ id: "a3", template: "household_invite", category: "invite", ref: "HOUSE1", vars: { inviter: "Sam" } }),
      claimed({ id: "a4", template: "partner_invite", category: "invite", ref: "PART1", vars: { org: "Happy Paws" } })
    ];
    expect(await sendDue(ENV, deps)).toMatchObject({ sent: 4 });
    const [conf, cert, house, part] = provider.sent;
    expect(conf.headers).toEqual({});
    expect(conf.text).toContain("https://rossfarrow83.github.io/My-pup/join.html?confirm=tok-123");
    expect(cert.text).toContain("https://rossfarrow83.github.io/My-pup/verify.html?code=TR-ABCD-1234");
    expect(house.text).toContain("https://rossfarrow83.github.io/My-pup/#invite=HOUSE1");
    expect(house.headers["List-Unsubscribe"]).toMatch(/\?c=never>$/);
    expect(part.text).toContain("#partner=PART1");
    expect(part.text).toContain("Happy Paws");
  });

  it("skips (and records why) instead of sending against preferences", async () => {
    fake.queue = [claimed({ id: "b1", passed: true }), claimed({ id: "b2", suppressed: true }), claimed({ id: "b3", template: "reengage", category: "marketing" })];
    expect(await sendDue(ENV, deps)).toMatchObject({ claimed: 3, sent: 0, skipped: 3 });
    expect(provider.sent).toEqual([]);
    expect(fake.marks.map((m) => [m.p_id, m.p_status, m.p_reason])).toEqual([["b1", "skipped", "completed"], ["b2", "skipped", "suppressed"], ["b3", "skipped", "no_consent"]]);
  });

  it("retries temporary failures, fails permanent ones, and suppresses inactive recipients", async () => {
    fake.queue = [claimed({ id: "c1" }), claimed({ id: "c2" }), claimed({ id: "c3" })];
    provider.next = [{ ok: false, retry: true, error: "resend_429_" }, { ok: false, retry: false, error: "resend_422_" }, { ok: false, retry: false, error: "postmark_inactive_recipient", suppress: "hard_bounce" }];
    expect(await sendDue(ENV, deps)).toMatchObject({ retry: 1, failed: 2 });
    expect(fake.marks.map((m) => m.p_status)).toEqual(["retry", "failed", "failed"]);
    expect(fake.suppression).toEqual([{ email_hash: "a".repeat(64), reason: "hard_bounce", note: "resend" }]);
  });

  it("an unknown template or a template in the wrong category is failed, not sent", async () => {
    fake.queue = [claimed({ id: "d1", template: "nope" as any }), claimed({ id: "d2", template: "welcome", category: "marketing" })];
    expect(await sendDue(ENV, deps)).toMatchObject({ failed: 2, sent: 0 });
  });

  it("if marking fails after sending, the row is left for the stuck-row recovery and the provider's idempotency key", async () => {
    fake.queue = [claimed()];
    fake.failMark = true;
    expect(await sendDue(ENV, deps)).toMatchObject({ sent: 0, retry: 1 });
    expect(provider.sent).toHaveLength(1);
  });

  it("uses the marketing sender for marketing", async () => {
    const m = await compose(claimed({ template: "reengage", category: "marketing", marketing: true }), { ...ENV, EMAIL_FROM_MARKETING: "Pawprentice News <news@news.example.org>" });
    expect(m.from).toBe("Pawprentice News <news@news.example.org>");
    expect(m.subject).toBe("Biscuit misses you");
    expect(m.headers["List-Unsubscribe"]).toMatch(/\?c=marketing>$/);
  });

  it("the log provider (the default) sends nothing over the network", async () => {
    const calls: string[] = [];
    fake.queue = [claimed()];
    const d: Deps = { fetch: async (i, init) => { calls.push(String(i)); return fake.fetch(String(i), init); }, now: () => NOW };
    expect(await sendDue(ENV, d)).toMatchObject({ sent: 1 });
    expect(calls.some((c) => !c.startsWith("https://demo.supabase.co"))).toBe(false);
    expect(fake.marks[0]).toMatchObject({ p_provider: "log", p_provider_id: "log-" + claimed().id });
  });
});

/* ---------- Providers ---------- */

describe("provider adapters", () => {
  const msg: OutMessage = { to: "a@example.org", from: "T <t@example.org>", subject: "S", html: "<p>H</p>", text: "H", headers: { "List-Unsubscribe": "<https://x/u>" }, tags: { template: "stalled_1", category: "reminders" }, idempotencyKey: "row-1", category: "reminders" };
  it("Resend: bearer key, Idempotency-Key, text and headers", async () => {
    let seen: any;
    const p = resend(async (u, init) => { seen = { u, init }; return new Response(JSON.stringify({ id: "re_1" }), { status: 200 }); }, "re_key");
    expect(await p.send(msg)).toEqual({ ok: true, id: "re_1" });
    expect(seen.u).toBe("https://api.resend.com/emails");
    expect(seen.init.headers).toMatchObject({ Authorization: "Bearer re_key", "Idempotency-Key": "row-1" });
    const b = JSON.parse(seen.init.body);
    expect(b).toMatchObject({ to: ["a@example.org"], text: "H", headers: { "List-Unsubscribe": "<https://x/u>" } });
    expect(b.tags).toEqual([{ name: "template", value: "stalled_1" }, { name: "category", value: "reminders" }]);
  });
  it("Resend: 429 and 5xx retry, 4xx does not, no key refuses", async () => {
    const r = (s: number) => resend(async () => new Response(JSON.stringify({ name: "x" }), { status: s }), "k").send(msg);
    expect(await r(429)).toMatchObject({ ok: false, retry: true });
    expect(await r(503)).toMatchObject({ ok: false, retry: true });
    expect(await r(422)).toMatchObject({ ok: false, retry: false });
    expect(await resend(async () => new Response("{}"), "").send(msg)).toMatchObject({ ok: false, error: "not_configured" });
    expect(await resend(async () => { throw new Error("net"); }, "k").send(msg)).toMatchObject({ retry: true, error: "network" });
  });
  it("Postmark: server token, broadcast stream for marketing, no tracking, 406 suppresses", async () => {
    let seen: any;
    const p = postmark(async (u, init) => { seen = { u, init }; return new Response(JSON.stringify({ ErrorCode: 0, MessageID: "pm-1" }), { status: 200 }); }, "pm_tok", { transactional: "outbound", broadcast: "broadcast" });
    expect(await p.send(msg)).toEqual({ ok: true, id: "pm-1" });
    expect(seen.init.headers["X-Postmark-Server-Token"]).toBe("pm_tok");
    let b = JSON.parse(seen.init.body);
    expect(b).toMatchObject({ To: "a@example.org", MessageStream: "outbound", TrackOpens: false, TrackLinks: "None", Headers: [{ Name: "List-Unsubscribe", Value: "<https://x/u>" }] });
    await p.send({ ...msg, category: "marketing" });
    b = JSON.parse(seen.init.body);
    expect(b.MessageStream).toBe("broadcast");
    const bad = postmark(async () => new Response(JSON.stringify({ ErrorCode: 406, Message: "inactive" }), { status: 422 }), "t", { transactional: "o", broadcast: "b" });
    expect(await bad.send(msg)).toEqual({ ok: false, retry: false, error: "postmark_inactive_recipient", suppress: "hard_bounce" });
  });
  it("the log provider records and never fails", async () => {
    const p = logOnly();
    expect(await p.send(msg)).toEqual({ ok: true, id: "log-row-1" });
    expect(p.sent).toHaveLength(1);
  });
});

/* ---------- Unsubscribe and preferences ---------- */

describe("unsubscribe and preferences", () => {
  let token: string;
  beforeEach(async () => {
    token = await signPref(SECRET, PREF);
    fake.prefs = [{ id: PREF, email_hash: "b".repeat(64), user_id: ALICE, reminders: true, marketing: true }];
  });

  it("a GET on the footer link never unsubscribes: it redirects to the preferences page", async () => {
    const res = await handle(new Request(`https://email.example.workers.dev/u/${token}?c=reminders`), ENV, deps);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe(`https://rossfarrow83.github.io/My-pup/email-preferences.html?t=${encodeURIComponent(token)}&c=reminders`);
    expect(fake.prefs[0].reminders).toBe(true);
    expect(fake.calls).toEqual([]);
  });

  it("RFC 8058 one-click POST unsubscribes at once, with no Origin", async () => {
    const res = await handle(new Request(`https://email.example.workers.dev/u/${token}?c=marketing`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }), ENV, deps);
    expect(res.status).toBe(200);
    expect(fake.prefs[0]).toMatchObject({ reminders: true, marketing: false });
    expect(fake.events[0]).toMatchObject({ event: "unsubscribed", email_hash: "b".repeat(64), detail: { choice: "marketing", source: "one_click" } });
    expect(JSON.stringify(fake.events)).not.toContain("example.org");
  });

  it("one-click from an invite email means never email this address", async () => {
    await handle(new Request(`https://email.example.workers.dev/u/${token}?c=never`, { method: "POST", body: "List-Unsubscribe=One-Click" }), ENV, deps);
    expect(fake.suppression).toEqual([{ email_hash: "b".repeat(64), reason: "do_not_contact", note: "unsubscribe:one_click" }]);
  });

  it("one-click from a check-in email turns check-in emails off (0024) and nothing else", async () => {
    const res = await handle(new Request(`https://email.example.workers.dev/u/${token}?c=checkins`, { method: "POST", body: "List-Unsubscribe=One-Click" }), ENV, deps);
    expect(res.status).toBe(200);
    expect(fake.checkinsOff).toEqual([ALICE]);
    expect(fake.prefs[0]).toMatchObject({ reminders: true, marketing: true });
    expect(fake.suppression).toEqual([]);
    expect(fake.events[0]).toMatchObject({ event: "unsubscribed", detail: { choice: "checkins", source: "one_click" } });
  });

  it("unsubscribing from everything also turns check-in and lifecycle emails off", async () => {
    await handle(new Request(`https://email.example.workers.dev/u/${token}?c=all`, { method: "POST", body: "List-Unsubscribe=One-Click" }), ENV, deps);
    expect(fake.checkinsOff).toEqual([ALICE]);
    expect(fake.lifecycleOff).toEqual([ALICE]);
    expect(fake.prefs[0]).toMatchObject({ reminders: false, marketing: false });
  });

  it("refuses a forged token", async () => {
    const forged = PREF + ".AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const res = await handle(new Request(`https://email.example.workers.dev/u/${forged}?c=all`, { method: "POST" }), ENV, deps);
    expect(res.status).toBe(400);
    expect(fake.prefs[0].marketing).toBe(true);
  });

  it("GET /prefs shows choices without the address; POST /unsubscribe changes them", async () => {
    let res = await handle(req("GET", `/prefs?t=${encodeURIComponent(token)}`), ENV, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const body = await res.json();
    expect(body).toEqual({ reminders: true, marketing: true, never: false });
    res = await handle(req("POST", "/unsubscribe", { t: token, c: "all" }), ENV, deps);
    expect(await res.json()).toEqual({ reminders: false, marketing: false, never: false });
    res = await handle(req("POST", "/unsubscribe", { t: token, c: "never" }), ENV, deps);
    expect(await res.json()).toEqual({ reminders: false, marketing: false, never: true });
  });

  it("turning marketing on needs the exact wording, which is stored with the time and source", async () => {
    fake.prefs[0].marketing = false;
    let res = await handle(req("POST", "/prefs", { t: token, marketing: true }), ENV, deps);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "wording_required" });
    res = await handle(req("POST", "/prefs", { t: token, marketing: true, wording: "Send me occasional news and offers from Pawprentice." }), ENV, deps);
    expect(res.status).toBe(200);
    expect(fake.prefs[0]).toMatchObject({ marketing: true, marketing_wording: "Send me occasional news and offers from Pawprentice.", marketing_source: "preferences" });
    expect(typeof fake.prefs[0].marketing_at).toBe("string");
  });

  it("turning something back on lifts a do-not-contact the person set, but never a bounce or complaint", async () => {
    fake.suppression = [{ email_hash: "b".repeat(64), reason: "do_not_contact" }];
    await handle(req("POST", "/prefs", { t: token, reminders: true }), ENV, deps);
    expect(fake.suppression).toEqual([]);
    fake.suppression = [{ email_hash: "b".repeat(64), reason: "complaint" }];
    await handle(req("POST", "/prefs", { t: token, reminders: true, never: false }), ENV, deps);
    expect(fake.suppression).toHaveLength(1);
  });

  it("browser endpoints need an allowed origin and the settings", async () => {
    expect((await handle(req("GET", `/prefs?t=${token}`, undefined, { Origin: "https://evil.example" }), ENV, deps)).status).toBe(403);
    expect((await handle(req("OPTIONS", "/prefs"), ENV, deps)).status).toBe(204);
    expect((await handle(req("GET", `/prefs?t=${token}`), { ...ENV, UNSUBSCRIBE_SECRET: "" }, deps)).status).toBe(503);
    expect((await handle(req("DELETE", "/prefs"), ENV, deps)).status).toBe(405);
    expect((await handle(req("POST", "/prefs", "not json"), ENV, deps)).status).toBe(400);
    expect((await handle(req("POST", "/unsubscribe", { t: token, c: "everything" }), ENV, deps)).status).toBe(400);
    expect((await handle(req("GET", "/nope"), ENV, deps)).status).toBe(404);
  });

  it("/me/prefs works from the app with a Supabase session, and refuses without one", async () => {
    expect((await handle(req("GET", "/me/prefs"), ENV, deps)).status).toBe(401);
    let res = await handle(req("GET", "/me/prefs", undefined, { Authorization: "Bearer good-token" }), ENV, deps);
    expect(await res.json()).toEqual({ reminders: true, marketing: false, never: false });
    res = await handle(req("POST", "/me/prefs", { reminders: false }, { Authorization: "Bearer good-token" }), ENV, deps);
    expect(await res.json()).toEqual({ reminders: false, marketing: false, never: false });
    res = await handle(req("POST", "/me/prefs", { never: true }, { Authorization: "Bearer good-token" }), ENV, deps);
    expect(((await res.json()) as { never: boolean }).never).toBe(false);   // "never" is only for the preferences page
  });

  it("GET /health says whether sending is on, without secrets", async () => {
    const res = await handle(new Request("https://email.example.workers.dev/health"), ENV, deps);
    expect(await res.json()).toEqual({ ok: true, version: pkg.version, sending: true, provider: "log" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});

/* ---------- Webhooks ---------- */

async function svixHeaders(secret: string, id: string, ts: number, body: string) {
  const key = Uint8Array.from(atob(secret.replace("whsec_", "")), (c) => c.charCodeAt(0));
  const sig = b64u(await hmac(key, `${id}.${ts}.${body}`)).replace(/-/g, "+").replace(/_/g, "/");
  return { "svix-id": id, "svix-timestamp": String(ts), "svix-signature": `v1,${sig}=` };
}

describe("bounce and complaint webhooks", () => {
  const ts = Math.floor(NOW.getTime() / 1000);
  const hook = async (body: Record<string, unknown>, id = "msg_abc", at = ts, secret = ENV.RESEND_WEBHOOK_SECRET as string) => {
    const raw = JSON.stringify(body);
    return handle(new Request("https://email.example.workers.dev/webhooks/resend", { method: "POST", headers: await svixHeaders(secret, id, at, raw), body: raw }), ENV, deps);
  };

  it("checks the Svix signature and its age", async () => {
    const raw = "{}";
    const h = await svixHeaders(ENV.RESEND_WEBHOOK_SECRET as string, "id1", ts, raw);
    expect(await verifySvix(ENV.RESEND_WEBHOOK_SECRET as string, { id: "id1", timestamp: String(ts), signature: h["svix-signature"] }, raw, ts)).toBe(true);
    expect(await verifySvix(ENV.RESEND_WEBHOOK_SECRET as string, { id: "id1", timestamp: String(ts), signature: h["svix-signature"] }, raw + " ", ts)).toBe(false);
    expect(await verifySvix(ENV.RESEND_WEBHOOK_SECRET as string, { id: "id1", timestamp: String(ts), signature: h["svix-signature"] }, raw, ts + 600)).toBe(false);
    expect((await hook({ type: "email.bounced", data: { to: ["x@example.org"] } }, "id2", ts, "whsec_" + btoa("wrong"))).status).toBe(401);
    expect(fake.events).toEqual([]);
  });

  it("a hard bounce suppresses the address (stored as a hash), once, however often it is delivered", async () => {
    const body = { type: "email.bounced", data: { to: ["Bounce@Example.org"], email_id: "re_1", bounce: { type: "Permanent" } } };
    expect((await hook(body)).status).toBe(200);
    expect((await hook(body)).status).toBe(200);
    const h = await emailHash("bounce@example.org");
    expect(fake.suppression).toEqual([{ email_hash: h, reason: "hard_bounce", note: "resend" }]);
    expect(fake.events).toHaveLength(1);
    expect(JSON.stringify([fake.events, fake.suppression])).not.toMatch(/example\.org/i);
  });

  it("a soft bounce is only recorded", async () => {
    await hook({ type: "email.bounced", data: { to: ["s@example.org"], bounce: { type: "Transient" } } });
    expect(fake.suppression).toEqual([]);
    expect(fake.events[0]).toMatchObject({ event: "bounced", detail: { hard: false } });
  });

  it("a complaint suppresses and turns reminders and marketing off", async () => {
    const h = await emailHash("c@example.org");
    fake.prefs = [{ id: PREF, email_hash: h, reminders: true, marketing: true }];
    await hook({ type: "email.complained", data: { to: ["c@example.org"] } });
    expect(fake.suppression[0]).toMatchObject({ reason: "complaint" });
    expect(fake.prefs[0]).toMatchObject({ reminders: false, marketing: false });
  });

  it("Postmark: basic auth, bounces, complaints and broadcast unsubscribes", async () => {
    const pm = (body: unknown, auth = "Basic " + btoa("hook:pass")) => handle(new Request("https://email.example.workers.dev/webhooks/postmark", { method: "POST", headers: { Authorization: auth }, body: JSON.stringify(body) }), ENV, deps);
    expect((await pm({ RecordType: "Bounce" }, "Basic " + btoa("hook:wrong"))).status).toBe(401);
    await pm({ RecordType: "Bounce", ID: 1, Type: "HardBounce", Email: "pm@example.org", BouncedAt: "2027-04-20" });
    expect(fake.suppression[0]).toMatchObject({ reason: "hard_bounce", note: "postmark" });
    const h = await emailHash("u@example.org");
    fake.prefs = [{ id: PREF, email_hash: h, reminders: true, marketing: true }];
    await pm({ RecordType: "SubscriptionChange", Recipient: "u@example.org", SuppressSending: true, SuppressionReason: "ManualSuppression", ChangedAt: "2027-04-20T10:00:00Z" });
    expect(fake.prefs[0]).toMatchObject({ reminders: true, marketing: false });
  });

  it("normalises provider events", () => {
    expect(resendEvent("i", { type: "email.delivered", data: { to: ["a@b.c"] } })).toMatchObject({ kind: "delivered", email: "a@b.c" });
    expect(resendEvent("i", { type: "email.opened" })).toMatchObject({ kind: "ignored" });
    expect(postmarkEvent({ RecordType: "SpamComplaint", Email: "a@b.c", ID: 2 })).toMatchObject({ kind: "complained", hard: true });
    expect(postmarkEvent({ RecordType: "Bounce", Type: "SoftBounce", Email: "a@b.c" })).toMatchObject({ kind: "bounced", hard: false });
    expect(postmarkEvent({ RecordType: "Open" })).toMatchObject({ kind: "ignored" });
  });

  it("webhooks need their secret configured", async () => {
    const res = await handle(new Request("https://email.example.workers.dev/webhooks/resend", { method: "POST", body: "{}" }), { ...ENV, RESEND_WEBHOOK_SECRET: undefined }, deps);
    expect(res.status).toBe(503);
  });
});
