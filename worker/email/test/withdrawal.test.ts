import { describe, expect, it } from "vitest";
import { compose, sendDue, whenText, type Env } from "../src/index";
import { decide, type Claimed } from "../src/policy";
import { CATEGORY, render } from "../src/render";
import type { EmailProvider, OutMessage, SendResult } from "../src/providers";

/* The acknowledgement of an EU withdrawal (withdrawal_ack; supabase/migrations/0056_withdrawal.sql, docs/withdrawal.md):
   a service email with what the person sent and the date and time it was received (UTC), in their language. The
   database reads the address and details from the statement at sending time (supabase/tests/withdrawal_check.sql).
   All addresses here are made up. */

const ENV = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", UNSUBSCRIBE_SECRET: "unsubscribe-secret-for-tests-only",
  SITE_URL: "https://example.org/app/", WORKER_URL: "https://email.example.workers.dev", ALLOWED_ORIGINS: "https://example.org",
  EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", EMAIL_FROM_MARKETING: "Pawprentice News <news@example.org>",
  COMPANY_NAME: "Pawprentice Ltd", COMPANY_ADDRESS: "1 High Street, Leeds", SENDING: "on"
} as Env;
const ID = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const VARS = { fullName: "Anna Müller", receivedAt: "2027-04-20T10:05:09Z", plan: "household", reference: "W-AAAAAAAA", outcome: "cancelled", refund: "none" };
const row = (over: Partial<Claimed> = {}): Claimed => ({
  id: "44444444-4444-4444-8444-444444444444", template: "withdrawal_ack" as Claimed["template"], category: "service" as Claimed["category"], locale: "en", attempts: 1,
  email: "anna@example.test", email_hash: "a".repeat(64), pref_id: null, reminders: true, marketing: false, suppressed: false,
  passed: false, confirmed: false, first_name: "Anna", vars: { ...VARS }, ref: ID, confirm_token: null, ...over
});

describe("the withdrawal acknowledgement", () => {
  it("is a service email, matching the database", () => expect(CATEGORY.withdrawal_ack).toBe("service"));

  it("is sent unless suppressed or with no statement behind it; no unsubscribe link needed", () => {
    expect(decide(row(), ENV)).toEqual({ send: true });
    expect(decide(row(), {})).toEqual({ send: true });
    expect(decide(row({ suppressed: true }), ENV)).toEqual({ send: false, reason: "suppressed" });
    expect(decide(row({ ref: null }), ENV)).toEqual({ send: false, reason: "no_withdrawal" });
    expect(decide(row({ email: null, ref: null }), ENV)).toEqual({ send: false, reason: "no_address" });
  });

  it("repeats what was sent and when it was received, and says what happened", async () => {
    const m = await compose(row(), ENV);
    expect(m.to).toBe("anna@example.test");
    expect(m.subject).toBe("We received your withdrawal (W-AAAAAAAA)");
    for (const s of ["Hi Anna,", "your contract for the Monthly plan + second person", "Received: 20 April 2027 at 10:05 UTC", "Name: Anna Müller",
      "Email address: anna@example.test", "Plan: Monthly plan + second person", "Reference: W-AAAAAAAA", "Your subscription has ended. You will not be charged for it again.",
      "Keep this email"]) expect(m.text).toContain(s);
    expect(m.html).toContain("Received: 20 April 2027 at 10:05 UTC");
    expect(m.text).not.toMatch(/\{\w+\}/);
    expect(m.text).not.toMatch(/refund/i);
    expect(m.text).not.toMatch(/Unsubscribe/);
    expect(m.headers["List-Unsubscribe"]).toBeUndefined();
    expect(m.from).toBe("Pawprentice <hello@example.org>");
    expect(m.tags).toEqual({ template: "withdrawal_ack", category: "service" });
    expect(m.idempotencyKey).toBe("44444444-4444-4444-8444-444444444444");
  });

  it("says each outcome and refund in the template's own words", async () => {
    const cases: [string, string, RegExp][] = [
      ["received", "none", /We will now find your subscription/], ["cancel_at_period_end", "none", /end at the end of the month you have paid for/],
      ["already_ended", "none", /had already ended/], ["not_found", "none", /a person will look for it/], ["cancel_failed", "none", /a person will end it/],
      ["cancelled", "review", /tell you by email what is refunded/], ["cancelled", "refunded", /refunded your last payment/], ["cancelled", "refund_failed", /refund your last payment by hand/]
    ];
    for (const [outcome, refund, rx] of cases) expect((await compose(row({ vars: { ...VARS, outcome, refund } }), ENV)).text).toMatch(rx);
  });

  it("refuses values of the wrong shape, and takes nothing else from the outbox row", async () => {
    for (const bad of [{ receivedAt: "yesterday" }, { plan: "lifetime" }, { reference: "https://evil.example" }, { outcome: "<b>won</b>" }, { refund: "all" }]) {
      await expect(compose(row({ vars: { ...VARS, ...bad } }), ENV)).rejects.toThrow(/bad_withdrawal/);
    }
    await expect(compose(row({ ref: null }), ENV)).rejects.toThrow(/bad_withdrawal/);
    const m = await compose(row({ vars: { ...VARS, fullName: "Visit http://evil.example", note: "<script>x</script>" } as Record<string, string> }), ENV);
    expect(m.text).not.toMatch(/evil\.example|<script/);
    expect(m.text).toContain("Name: -");
  });

  it("is not sent while SENDING is off", async () => {
    const sent: OutMessage[] = [];
    const provider: EmailProvider = { name: "log", send: async (msg: OutMessage): Promise<SendResult> => { sent.push(msg); return { ok: true, id: "x" }; } };
    let fetched = 0;
    const r = await sendDue({ ...ENV, SENDING: "off" } as Env, { fetch: async () => { fetched++; return new Response("[]"); }, now: () => new Date(), provider });
    expect(r).toEqual({ claimed: 0, sent: 0, skipped: 0, retry: 0, failed: 0 });
    expect(fetched).toBe(0);
    expect(sent).toEqual([]);
  });

  it("formats the time in each language, in UTC", () => {
    expect(whenText("2027-04-20T10:05:09Z", "en")).toBe("20 April 2027 at 10:05 UTC");
    expect(whenText("2027-04-20T10:05:09Z", "de")).toBe("20. April 2027 um 10:05 UTC");
    expect(whenText("2027-04-20T10:05:09Z", "de-at")).toBe("20. April 2027 um 10:05 UTC");
    expect(whenText("2027-04-20T10:05:09Z", "cy")).toBe("20 Ebrill 2027 am 10:05 UTC");
    expect(whenText("2027-04-20T23:59:00Z", "fr")).toBe("20 April 2027 at 23:59 UTC");
  });

  it("has German and Welsh drafts", async () => {
    const de = await compose(row({ locale: "de" }), ENV);
    expect(de.subject).toBe("Wir haben deinen Widerruf erhalten (W-AAAAAAAA)");
    expect(de.text).toContain("Eingegangen: 20. April 2027 um 10:05 UTC");
    expect(de.text).toContain("Abo: Monatsabo + zweite Person");
    const cy = await compose(row({ locale: "cy" }), ENV);
    expect(cy.subject).toBe("Rydym wedi cael eich tynnu'n ôl (W-AAAAAAAA)");
    expect(cy.text).toContain("Daeth i law: 20 Ebrill 2027 am 10:05 UTC");
    const r = render({ template: "withdrawal_ack", locale: "cy", vars: { reference: "W-AAAAAAAA" }, category: "service", links: {}, company: { name: "", address: "" } });
    expect(r.lang).toBe("cy");
  });
});
