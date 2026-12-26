import { describe, expect, it } from "vitest";
import { compose, handle, planDaily, sendDue, type Deps, type Env } from "../src/index";
import { signPref } from "../src/crypto";
import { decide, type Claimed } from "../src/policy";
import { CATEGORY, LIFECYCLE_MARKETING, TEMPLATES, render } from "../src/render";
import type { EmailProvider, OutMessage, SendResult } from "../src/providers";

/* The lifecycle emails (supabase/migrations/0031_lifecycle.sql, docs/lifecycle.md): nudges and the puppy day countdown,
   only for people who turned them on in the app. The database decides who is due and applies the caps (queue and claim,
   supabase/tests/lifecycle_check.sql); here: the Worker honours what the claim says, sends nothing without SENDING,
   carries its own one-click unsubscribe (c=lifecycle) and puts nothing from the outbox row in the email but the puppy's
   name and the number of days. All addresses are made up; nothing leaves the test. */

const PREF = "22222222-2222-4222-8222-222222222222";
const ALICE = "11111111-1111-4111-8111-111111111111";
const SECRET = "unsubscribe-secret-for-tests-only";
const ENV = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", UNSUBSCRIBE_SECRET: SECRET,
  SITE_URL: "https://example.org/app/", WORKER_URL: "https://email.example.workers.dev", ALLOWED_ORIGINS: "https://example.org",
  EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", EMAIL_FROM_MARKETING: "Pawprentice News <news@example.org>",
  COMPANY_NAME: "Pawprentice Ltd", COMPANY_ADDRESS: "1 High Street, Leeds", SENDING: "on"
} as Env;
const LC = ["lifecycle_first_stop", "lifecycle_test_ready", "lifecycle_week", "lifecycle_tomorrow", "lifecycle_arrival"] as const;
const row = (over: Partial<Claimed> = {}): Claimed => ({
  id: "44444444-4444-4444-8444-444444444444", template: "lifecycle_first_stop" as Claimed["template"], category: "lifecycle" as Claimed["category"],
  locale: "en", attempts: 1, email: "person1@example.test", email_hash: "a".repeat(64), pref_id: PREF, reminders: true, marketing: false,
  suppressed: false, passed: false, confirmed: false, first_name: "Testone", vars: {}, ref: null, confirm_token: null, ...over
});

/* A stand-in for Supabase: records the calls and answers the few the Worker makes here. */
function fakeDb(queue: Claimed[] = []) {
  const calls: { path: string; body: any }[] = [];
  const fetch = async (input: string, init: RequestInit = {}) => {
    const url = new URL(input), path = url.pathname.replace(/^\/rest\/v1\//, "");
    const body = init.body ? JSON.parse(String(init.body)) : null;
    expect(url.hostname).toBe("demo.supabase.co");
    calls.push({ path, body });
    const ok = (b: unknown) => new Response(b === null ? "" : JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    if (path === "rpc/email_claim_due") { const q = queue.splice(0); return ok(q); }
    if (path === "rpc/email_reminder_candidates") return ok([]);
    if (path === "rpc/lifecycle_queue_due") return ok(3);
    if (path === "email_preferences") return ok([{ id: PREF, email_hash: "b".repeat(64), reminders: true, marketing: true, user_id: ALICE }]);
    return ok(null);
  };
  return { calls, fetch };
}
class Provider implements EmailProvider {
  name = "resend" as const;
  sent: OutMessage[] = [];
  async send(m: OutMessage): Promise<SendResult> { this.sent.push(m); return { ok: true, id: "msg_" + this.sent.length }; }
}

describe("lifecycle emails: categories", () => {
  it("are five templates in their own category, matching the database", () => {
    for (const t of LC) { expect(TEMPLATES).toContain(t); expect(CATEGORY[t]).toBe("lifecycle"); }
    expect(LIFECYCLE_MARKETING).toEqual(["lifecycle_arrival"]);
  });
});

describe("lifecycle emails: who gets them (decided again at sending)", () => {
  it("go when the claim says they may, never without an unsubscribe link or to a suppressed address", () => {
    expect(decide(row(), ENV)).toEqual({ send: true });
    expect(decide(row({ pref_id: null }), ENV)).toEqual({ send: false, reason: "no_unsubscribe_link" });
    expect(decide(row(), { ...ENV, UNSUBSCRIBE_SECRET: "" })).toEqual({ send: false, reason: "no_unsubscribe_link" });
    expect(decide(row({ suppressed: true }), ENV)).toEqual({ send: false, reason: "suppressed" });
    expect(decide(row({ email: null }), ENV)).toEqual({ send: false, reason: "no_address" });
  });
  it("stop when the thing was done, a rule says no, or the emails are off", () => {
    expect(decide(row({ passed: true, reminders: false, vars: { skip: "done" } }), ENV)).toEqual({ send: false, reason: "completed" });
    for (const why of ["off", "step_off", "cap", "gap", "ignored", "changed", "not_due"]) {
      expect(decide(row({ reminders: false, vars: { skip: why } }), ENV)).toEqual({ send: false, reason: "lifecycle_" + why });
    }
    expect(decide(row({ reminders: false }), ENV)).toEqual({ send: false, reason: "lifecycle_off" });
    expect(decide(row({ reminders: false, vars: { skip: "<x>" } }), ENV)).toEqual({ send: false, reason: "lifecycle_x" });
  });
  it("the marketing-type email also needs recorded marketing consent", () => {
    const a = (o: Partial<Claimed> = {}) => row({ template: "lifecycle_arrival" as Claimed["template"], ...o });
    expect(decide(a(), ENV)).toEqual({ send: false, reason: "no_consent" });
    expect(decide(a({ marketing: true }), ENV)).toEqual({ send: true });
    expect(decide(row({ marketing: false }), ENV)).toEqual({ send: true });   // service type: the lifecycle opt-in is enough
  });
});

describe("lifecycle emails: what they say", () => {
  it("a nudge: its own one-click unsubscribe (c=lifecycle), the right link and footer, the service sender", async () => {
    const m = await compose(row(), ENV);
    const token = await signPref(SECRET, PREF);
    expect(m.subject).toBe("Stop 1 is waiting for you");
    expect(m.text).toContain("Hi Testone,");
    expect(m.text).toContain("Carry on with stop 1: https://example.org/app/#road");
    expect(m.headers["List-Unsubscribe"]).toBe(`<https://email.example.workers.dev/u/${token}?c=lifecycle>`);
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.text).toContain("Stop these emails: https://email.example.workers.dev/u/");
    expect(m.text).toContain("You are getting this because you asked in the Pawprentice app for emails");
    expect(m.from).toBe("Pawprentice <hello@example.org>");
    expect(m.category).toBe("lifecycle");
    expect(m.tags).toEqual({ template: "lifecycle_first_stop", category: "lifecycle" });
  });
  it("the countdown: the puppy fallback, never a date or anything else from the outbox row", async () => {
    const m = await compose(row({ template: "lifecycle_week" as Claimed["template"], vars: { days: "7", date: "2027-05-01", skip: "", note: "<b>x</b>" } as Record<string, string> }), ENV);
    expect(m.subject).toBe("A week until your puppy comes home");
    expect(m.text).toContain("Your puppy is due home in a week.");
    expect(m.text).toContain("not veterinary advice");
    expect(m.text).not.toMatch(/2027-05-01|<b>/);
    const t = await compose(row({ template: "lifecycle_tomorrow" as Claimed["template"], vars: { days: "1", puppy: "Biscuit" } }), ENV);
    expect(t.subject).toBe("Biscuit comes home tomorrow");
    const odd = await compose(row({ template: "lifecycle_tomorrow" as Claimed["template"], vars: { days: "1", puppy: "<script>" } }), ENV);
    expect(odd.subject).toBe("Your puppy comes home tomorrow");
    await expect(compose(row({ template: "lifecycle_week" as Claimed["template"], vars: { days: "3" } }), ENV)).rejects.toThrow(/bad_days/);
    await expect(compose(row({ template: "lifecycle_tomorrow" as Claimed["template"], vars: {} }), ENV)).rejects.toThrow(/bad_days/);
  });
  it("the marketing-type email: the marketing sender and stream, and its own footer", async () => {
    const m = await compose(row({ template: "lifecycle_arrival" as Claimed["template"], marketing: true }), ENV);
    expect(m.from).toBe("Pawprentice News <news@example.org>");
    expect(m.category).toBe("marketing");
    expect(m.tags.category).toBe("lifecycle");
    expect(m.text).toContain("agreed to news and tips from Pawprentice");
    expect(m.headers["List-Unsubscribe"]).toContain("?c=lifecycle");
  });
  it("has German and Welsh drafts, with the lifecycle footer", () => {
    for (const [loc, subject, unsub] of [["de", "Station 1 wartet auf dich", "Diese E-Mails beenden"], ["cy", "Mae arhosfan 1 yn aros amdanoch chi", "Atal yr e-byst hyn"]]) {
      const r = render({ template: "lifecycle_first_stop", locale: loc, vars: { siteUrl: "https://example.org/" }, category: "lifecycle", links: { unsubscribe: "https://w.example.org/u/t?c=lifecycle" }, company: { name: "", address: "" } });
      expect(r.lang).toBe(loc);
      expect(r.subject).toBe(subject);
      expect(r.text).toContain(unsub);
    }
  });
  it("no veterinary claims in any of them, in any language", () => {
    for (const t of LC) for (const loc of ["en", "de", "cy"]) {
      const r = render({ template: t, locale: loc, vars: { siteUrl: "https://example.org/", days: "7" }, category: "lifecycle", links: {}, company: { name: "", address: "" } });
      expect(r.text).not.toMatch(/\b(vaccin|diagnos|dose|treatment|medicine|Impf|Dosis|brechiad)/i);
    }
  });
});

describe("lifecycle emails: the Worker's switches", () => {
  it("the daily cron queues lifecycle emails only with LIFECYCLE_EMAILS on, and nothing at all with SENDING off", async () => {
    const now = () => new Date("2027-04-20T10:00:00Z");
    let db = fakeDb();
    await planDaily(ENV, { fetch: db.fetch, now });
    expect(db.calls.map((c) => c.path)).not.toContain("rpc/lifecycle_queue_due");
    db = fakeDb();
    expect(await planDaily({ ...ENV, LIFECYCLE_EMAILS: "on" }, { fetch: db.fetch, now })).toEqual({ planned: 3 });
    expect(db.calls.map((c) => c.path)).toContain("rpc/lifecycle_queue_due");
    db = fakeDb();
    expect(await planDaily({ ...ENV, LIFECYCLE_EMAILS: "on", SENDING: "off" }, { fetch: db.fetch, now })).toEqual({ planned: 0 });
    expect(db.calls).toEqual([]);
  });
  it("sending: a claimed lifecycle email the claim refused is marked skipped with the reason, not sent", async () => {
    const db = fakeDb([row({ reminders: false, vars: { skip: "gap" } }), row({ id: "55555555-5555-4555-8555-555555555555" })]);
    const p = new Provider();
    const r = await sendDue(ENV, { fetch: db.fetch, now: () => new Date(), provider: p } as Deps);
    expect(r).toMatchObject({ claimed: 2, sent: 1, skipped: 1 });
    expect(db.calls.filter((c) => c.path === "rpc/email_mark").map((c) => [c.body.p_status, c.body.p_reason])).toEqual([["skipped", "lifecycle_gap"], ["sent", null]]);
    const off = fakeDb([row()]);
    expect(await sendDue({ ...ENV, SENDING: "off" }, { fetch: off.fetch, now: () => new Date(), provider: p } as Deps)).toMatchObject({ claimed: 0, sent: 0 });
    expect(off.calls).toEqual([]);
  });
  it("one-click unsubscribe with c=lifecycle turns lifecycle emails off and nothing else", async () => {
    const db = fakeDb();
    const token = await signPref(SECRET, PREF);
    const res = await handle(new Request(`https://email.example.workers.dev/u/${token}?c=lifecycle`, { method: "POST", body: "List-Unsubscribe=One-Click" }), ENV, { fetch: db.fetch, now: () => new Date() } as Deps);
    expect(res.status).toBe(200);
    expect(db.calls.find((c) => c.path === "rpc/lifecycle_emails_off")?.body).toEqual({ p_user: ALICE });
    expect(db.calls.some((c) => c.path === "email_preferences" && c.body)).toBe(false);   // reminders and marketing untouched
    expect(db.calls.some((c) => c.path === "rpc/checkin_emails_off")).toBe(false);
    const ev = db.calls.find((c) => c.path === "email_events");
    expect(ev?.body).toMatchObject({ event: "unsubscribed", detail: { choice: "lifecycle", source: "one_click" } });
  });
});
