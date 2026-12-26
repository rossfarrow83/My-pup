import { describe, expect, it } from "vitest";
import { compose, sendDue, type Env } from "../src/index";
import { signPref } from "../src/crypto";
import { decide, type Claimed } from "../src/policy";
import { CATEGORY, render } from "../src/render";
import type { EmailProvider, OutMessage, SendResult } from "../src/providers";

/* The two Kickstarter operations emails (supabase/migrations/0028_kickops.sql, docs/kickstarter-operations.md):
   backer_code    a backer's reward code, queued only by an admin from the console's Campaign tab (service)
   campaign_live  "we are live on Kickstarter", once, to confirmed back.html sign-ups (marketing: the database sets
                  "marketing" only for them, and only with no unsubscribe since)
   The SQL side (who is queued, the code wiped from the outbox, the claim) is in supabase/tests/kickops_check.sql.
   All addresses here are made up. */

const PREF = "22222222-2222-4222-8222-222222222222";
const SECRET = "unsubscribe-secret-for-tests-only";
const CODE = "K7QM-3XRA-PZ2D-HN8W";
const ENV = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", UNSUBSCRIBE_SECRET: SECRET,
  SITE_URL: "https://example.org/app/", WORKER_URL: "https://email.example.workers.dev", ALLOWED_ORIGINS: "https://example.org",
  EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", EMAIL_FROM_MARKETING: "Pawprentice News <news@example.org>",
  COMPANY_NAME: "Pawprentice Ltd", COMPANY_ADDRESS: "1 High Street, Leeds", SENDING: "on"
} as Env;
const row = (over: Partial<Claimed> = {}): Claimed => ({
  id: "44444444-4444-4444-8444-444444444444", template: "backer_code" as Claimed["template"], category: "service" as Claimed["category"], locale: "en", attempts: 1,
  email: "backer1@example.test", email_hash: "a".repeat(64), pref_id: PREF, reminders: true, marketing: false, suppressed: false,
  passed: false, confirmed: false, first_name: null, vars: {}, ref: CODE, confirm_token: null, ...over
});
const live = (over: Partial<Claimed> = {}) => row({ template: "campaign_live" as Claimed["template"], category: "marketing" as Claimed["category"], ref: null,
  email: "signup1@example.test", first_name: "Testone", marketing: true, confirmed: true, vars: { campaignUrl: "https://www.kickstarter.com/projects/example/test" }, ...over });

describe("the backer code email", () => {
  it("is a service email, matching the database", () => expect(CATEGORY.backer_code).toBe("service"));

  it("is sent unless suppressed or without a code; no unsubscribe link needed", () => {
    expect(decide(row(), ENV)).toEqual({ send: true });
    expect(decide(row({ pref_id: null }), {})).toEqual({ send: true });
    expect(decide(row({ suppressed: true }), ENV)).toEqual({ send: false, reason: "suppressed" });
    expect(decide(row({ ref: null }), ENV)).toEqual({ send: false, reason: "no_code" });
    expect(decide(row({ email: null, ref: null }), ENV)).toEqual({ send: false, reason: "no_address" });   // the code changed while it waited
  });

  it("carries the code and its redeem link, and nothing else from the outbox row", async () => {
    const m = await compose(row({ vars: { puppy: "Biscuit", note: "<b>x</b>" } as Record<string, string> }), ENV);
    expect(m.subject).toBe("Your Pawprentice Kickstarter reward code");
    expect(m.text).toContain(CODE);
    expect(m.text).toContain("Redeem your reward: https://example.org/app/#redeem=" + CODE);
    expect(m.html).toContain('href="https://example.org/app/#redeem=' + CODE + '"');
    expect(m.text).toContain("Hello,");                                   // no name is kept for backers
    expect(m.text).not.toMatch(/Biscuit|<b>/);
    expect(m.text).toContain("You are getting this because you backed Pawprentice on Kickstarter");
    expect(m.text).not.toMatch(/Unsubscribe/);
    expect(m.headers["List-Unsubscribe"]).toBeUndefined();
    expect(m.from).toBe("Pawprentice <hello@example.org>");
    expect(m.tags).toEqual({ template: "backer_code", category: "service" });
    expect(m.idempotencyKey).toBe("44444444-4444-4444-8444-444444444444");
  });

  it("refuses anything that is not a code", async () => {
    for (const bad of ["javascript:alert(1)", "AAAA-BBBB-CCCC", "aaaa-bbbb-cccc-dddd", "AAAA-BBBB-CCCC-DDD0", "handled"]) {
      await expect(compose(row({ ref: bad }), ENV)).rejects.toThrow(/bad_code/);
    }
  });

  it("has Welsh and German drafts", () => {
    const cy = render({ template: "backer_code", locale: "cy", vars: { code: CODE, redeemUrl: "https://example.org/#redeem=" + CODE }, category: "service", links: {}, company: { name: "", address: "" } });
    expect(cy.lang).toBe("cy");
    expect(cy.subject).toBe("Eich cod gwobr Kickstarter Pawprentice");
    const de = render({ template: "backer_code", locale: "de", vars: { code: CODE, redeemUrl: "https://example.org/#redeem=" + CODE }, category: "service", links: {}, company: { name: "", address: "" } });
    expect(de.subject).toBe("Dein Pawprentice-Code für deine Kickstarter-Belohnung");
    expect(de.text).toContain("Belohnung einlösen: https://example.org/#redeem=" + CODE);
  });
});

describe("the launch email", () => {
  it("is marketing, matching the database: only with consent, always with an unsubscribe link", () => {
    expect(CATEGORY.campaign_live).toBe("marketing");
    expect(decide(live(), ENV)).toEqual({ send: true });
    expect(decide(live({ marketing: false }), ENV)).toEqual({ send: false, reason: "no_consent" });
    expect(decide(live({ suppressed: true }), ENV)).toEqual({ send: false, reason: "suppressed" });
    expect(decide(live({ pref_id: null }), ENV)).toEqual({ send: false, reason: "no_unsubscribe_link" });
  });

  it("links to the campaign, says why it came, and has one-click unsubscribe", async () => {
    const m = await compose(live({ vars: { campaignUrl: "https://www.kickstarter.com/projects/example/test", other: "x" } }), ENV);
    const token = await signPref(SECRET, PREF);
    expect(m.subject).toBe("Pawprentice is live on Kickstarter");
    expect(m.text).toContain("Hi Testone,");
    expect(m.text).toContain("See the campaign: https://www.kickstarter.com/projects/example/test");
    expect(m.text).toContain("because you asked us to tell you when the Pawprentice Kickstarter campaign launched");
    expect(m.headers["List-Unsubscribe"]).toBe(`<https://email.example.workers.dev/u/${token}?c=marketing>`);
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.from).toBe("Pawprentice News <news@example.org>");
  });

  it("refuses a campaign address that is not https", async () => {
    for (const bad of ["http://example.org", "javascript:alert(1)", "", "https://x y"]) {
      await expect(compose(live({ vars: { campaignUrl: bad } }), ENV)).rejects.toThrow(/bad_campaign_url/);
    }
  });

  it("has Welsh and German drafts", () => {
    const cy = render({ template: "campaign_live", locale: "cy", vars: { campaignUrl: "https://www.kickstarter.com/projects/example/test" }, category: "marketing", links: { unsubscribe: "https://w.example.org/u/t?c=marketing" }, company: { name: "", address: "" } });
    expect(cy.subject).toBe("Mae Pawprentice yn fyw ar Kickstarter");
    expect(cy.text).toContain("Dad-danysgrifio");
    const de = render({ template: "campaign_live", locale: "de", vars: { campaignUrl: "https://www.kickstarter.com/projects/example/test" }, category: "marketing", links: {}, company: { name: "", address: "" } });
    expect(de.subject).toBe("Pawprentice ist jetzt auf Kickstarter");
  });
});

describe("sending them from the outbox", () => {
  class Provider implements EmailProvider {
    name = "log" as const;
    sent: OutMessage[] = [];
    async send(m: OutMessage): Promise<SendResult> { this.sent.push(m); return { ok: true, id: "log-" + this.sent.length }; }
  }
  const fakeDb = (rows: Claimed[], marks: Record<string, unknown>[]) => async (input: string, init: RequestInit = {}) => {
    const path = new URL(input).pathname.replace(/^\/rest\/v1\//, "");
    if (path === "rpc/email_claim_due") return new Response(JSON.stringify(rows.splice(0)), { status: 200 });
    if (path === "rpc/email_mark") { marks.push(JSON.parse(String(init.body))); return new Response("", { status: 200 }); }
    return new Response(JSON.stringify({ message: "unexpected " + path }), { status: 500 });
  };

  it("sends a live code, skips a dead one, and marks a bad one failed", async () => {
    const marks: Record<string, unknown>[] = [], provider = new Provider();
    const rows = [row({ id: "s1" }), row({ id: "s2", email: null, ref: null }), row({ id: "s3", ref: "not-a-code" })];
    const r = await sendDue(ENV, { fetch: fakeDb(rows, marks), now: () => new Date("2027-07-01T10:00:00Z"), provider });
    expect(r).toMatchObject({ claimed: 3, sent: 1, skipped: 1, failed: 1 });
    expect(provider.sent.map((m) => m.to)).toEqual(["backer1@example.test"]);
    expect(marks.map((m) => [m.p_id, m.p_status, m.p_reason])).toEqual([["s1", "sent", null], ["s2", "skipped", "no_address"], ["s3", "failed", "render_error"]]);
  });

  it("sends nothing while SENDING is off", async () => {
    const marks: Record<string, unknown>[] = [], provider = new Provider();
    const r = await sendDue({ ...ENV, SENDING: "off" }, { fetch: fakeDb([row()], marks), now: () => new Date(), provider });
    expect(r.claimed).toBe(0);
    expect(provider.sent).toEqual([]);
  });
});
