import { describe, expect, it } from "vitest";
import { compose, sendDue, type Env } from "../src/index";
import { decide, type Claimed } from "../src/policy";
import { CATEGORY, render } from "../src/render";
import type { EmailProvider, OutMessage, SendResult } from "../src/providers";

/* A partner's bulk invitation (supabase/migrations/0034_partners2.sql, docs/partners2.md): one service email per
   address a verified partner uploaded after confirming each person agreed to it. The database reads the address at
   sending time, only while the invite is open; vars carry the organisation's name only. The SQL side is in
   supabase/tests/partners2_check.sql. All addresses here are made up. */

const ENV = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", UNSUBSCRIBE_SECRET: "unsubscribe-secret-for-tests-only",
  SITE_URL: "https://example.org/app/", WORKER_URL: "https://email.example.workers.dev", ALLOWED_ORIGINS: "https://example.org",
  EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", EMAIL_FROM_MARKETING: "Pawprentice News <news@example.org>",
  COMPANY_NAME: "Pawprentice Ltd", COMPANY_ADDRESS: "1 High Street, Leeds", SENDING: "on"
} as Env;
const CODE = "K7QMXRAPZ2";
const row = (over: Partial<Claimed> = {}): Claimed => ({
  id: "55555555-5555-4555-8555-555555555555", template: "partner_bulk_invite" as Claimed["template"], category: "service" as Claimed["category"],
  locale: "en", attempts: 1, email: "adopter1@example.test", email_hash: "b".repeat(64), pref_id: null, reminders: true, marketing: false,
  suppressed: false, passed: false, confirmed: false, first_name: null, vars: { org: "Happy Paws Rescue" }, ref: CODE, confirm_token: null, ...over
});

describe("the partner bulk invitation", () => {
  it("is a service email, matching the database", () => expect(CATEGORY.partner_bulk_invite).toBe("service"));

  it("is sent unless suppressed, without an address or without an invite", () => {
    expect(decide(row(), ENV)).toEqual({ send: true });
    expect(decide(row({ suppressed: true }), ENV)).toEqual({ send: false, reason: "suppressed" });
    expect(decide(row({ email: null }), ENV)).toEqual({ send: false, reason: "no_address" });   // cancelled, accepted or expired
    expect(decide(row({ ref: null }), ENV)).toEqual({ send: false, reason: "no_invite" });
  });

  it("carries the organisation and the invite link, nothing else, and says why it came", async () => {
    const m = await compose(row({ vars: { org: "Happy Paws Rescue", note: "<b>x</b>", puppy: "Biscuit" } as Record<string, string>, first_name: "Should not show" }), ENV);
    expect(m.subject).toBe("Happy Paws Rescue invited you to Pawprentice");
    expect(m.text).toContain("Accept the invite: https://example.org/app/#partner=" + CODE);
    expect(m.html).toContain('href="https://example.org/app/#partner=' + CODE + '"');
    expect(m.text).toContain("You are getting this one email because Happy Paws Rescue gave us your address to invite you");
    expect(m.text).not.toMatch(/Biscuit|<b>|Should not show/);
    expect(m.text).not.toMatch(/Unsubscribe/);
    expect(m.from).toBe("Pawprentice <hello@example.org>");
    expect(m.tags).toEqual({ template: "partner_bulk_invite", category: "service" });
  });

  it("refuses an invite code or organisation name that is not the right shape", async () => {
    for (const bad of ["javascript:alert(1)", "abcdefgh", "SHORT", "AAAAAAAAAAAAAAAAA", "AAAA0AAAAA"]) {
      await expect(compose(row({ ref: bad }), ENV)).rejects.toThrow(/bad_invite/);
    }
    for (const org of ["", "<script>", "x".repeat(81)]) await expect(compose(row({ vars: { org } }), ENV)).rejects.toThrow(/bad_org/);
  });

  it("has Welsh and German drafts", () => {
    const vars = { org: "Happy Paws Rescue", inviteUrl: "https://example.org/#partner=" + CODE };
    const cy = render({ template: "partner_bulk_invite", locale: "cy", vars, category: "service", links: {}, company: { name: "", address: "" } });
    expect(cy.lang).toBe("cy");
    expect(cy.subject).toBe("Mae Happy Paws Rescue wedi eich gwahodd i Pawprentice");
    const de = render({ template: "partner_bulk_invite", locale: "de", vars, category: "service", links: {}, company: { name: "", address: "" } });
    expect(de.subject).toBe("Happy Paws Rescue hat dich zu Pawprentice eingeladen");
    expect(de.text).toContain("Einladung annehmen: https://example.org/#partner=" + CODE);
  });

  it("goes out from the outbox; a bad row is marked failed", async () => {
    class Provider implements EmailProvider {
      name = "log" as const;
      sent: OutMessage[] = [];
      async send(m: OutMessage): Promise<SendResult> { this.sent.push(m); return { ok: true, id: "log-" + this.sent.length }; }
    }
    const marks: Record<string, unknown>[] = [], provider = new Provider();
    const rows = [row({ id: "b1" }), row({ id: "b2", email: null }), row({ id: "b3", ref: "bad" })];
    const fetch = async (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname.replace(/^\/rest\/v1\//, "");
      if (path === "rpc/email_claim_due") return new Response(JSON.stringify(rows.splice(0)), { status: 200 });
      if (path === "rpc/email_mark") { marks.push(JSON.parse(String(init.body))); return new Response("", { status: 200 }); }
      return new Response("{}", { status: 500 });
    };
    const r = await sendDue(ENV, { fetch, now: () => new Date("2027-07-01T10:00:00Z"), provider });
    expect(r).toMatchObject({ claimed: 3, sent: 1, skipped: 1, failed: 1 });
    expect(provider.sent.map((m) => m.to)).toEqual(["adopter1@example.test"]);
    expect(marks.map((m) => [m.p_id, m.p_status])).toEqual([["b1", "sent"], ["b2", "skipped"], ["b3", "failed"]]);
  });
});
