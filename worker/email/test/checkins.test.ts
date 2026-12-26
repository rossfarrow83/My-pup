import { describe, expect, it } from "vitest";
import { compose, type Env } from "../src/index";
import { signPref } from "../src/crypto";
import { decide, type Claimed } from "../src/policy";
import { CATEGORY, render } from "../src/render";

/* The outcome check-in email (template checkin_due, category checkins; supabase/migrations/0024_checkins.sql,
   docs/outcomes.md): queued only for people who agreed to check-ins and asked for these emails. Here: it says which
   check-in and nothing else, carries its own one-click unsubscribe (c=checkins), and the suppression list still wins. */

const PREF = "22222222-2222-4222-8222-222222222222";
const SECRET = "unsubscribe-secret-for-tests-only";
const ENV = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", UNSUBSCRIBE_SECRET: SECRET,
  SITE_URL: "https://example.org/app/", WORKER_URL: "https://email.example.workers.dev", ALLOWED_ORIGINS: "https://example.org",
  EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", COMPANY_NAME: "Pawprentice Ltd", COMPANY_ADDRESS: "1 High Street, Leeds", SENDING: "on"
} as Env;
const row = (over: Partial<Claimed> = {}): Claimed => ({
  id: "44444444-4444-4444-8444-444444444444", template: "checkin_due" as Claimed["template"], category: "checkins" as Claimed["category"], locale: "en", attempts: 1,
  email: "alice@example.org", email_hash: "a".repeat(64), pref_id: PREF, reminders: false, marketing: false, suppressed: false,
  passed: true, confirmed: false, first_name: "Alice", vars: { wave: "6", species: "dog", puppy: "Biscuit" }, ref: null, confirm_token: null, ...over
});

describe("the check-in email", () => {
  it("is in its own category, matching the database", () => expect(CATEGORY.checkin_due).toBe("checkins"));

  it("is sent with reminders and marketing off, and after passing (a separate consent), unless suppressed", () => {
    expect(decide(row(), ENV)).toEqual({ send: true });
    expect(decide(row({ suppressed: true }), ENV)).toEqual({ send: false, reason: "suppressed" });
    expect(decide(row({ pref_id: null }), ENV)).toEqual({ send: false, reason: "no_unsubscribe_link" });
    expect(decide(row(), { ...ENV, WORKER_URL: "" })).toEqual({ send: false, reason: "no_unsubscribe_link" });
  });

  it("says which check-in, links to it, and has its own one-click unsubscribe", async () => {
    const m = await compose(row(), ENV);
    const token = await signPref(SECRET, PREF);
    expect(m.subject).toBe("Your 6-month check-in is ready");
    expect(m.text).toContain("https://example.org/app/#checkin");
    expect(m.headers["List-Unsubscribe"]).toBe(`<https://email.example.workers.dev/u/${token}?c=checkins>`);
    expect(m.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(m.text).toContain("Stop check-in emails: https://email.example.workers.dev/u/");
    expect(m.text).toContain("You are getting this because you agreed to check-ins");
    expect(m.text).not.toMatch(/Biscuit|dog/);   // nothing about the animal from the outbox row
    expect(m.tags).toEqual({ template: "checkin_due", category: "checkins" });
  });

  it("refuses a wave that is not 1, 6 or 12", async () => {
    await expect(compose(row({ vars: { wave: "7" } }), ENV)).rejects.toThrow(/bad_wave/);
    await expect(compose(row({ vars: {} }), ENV)).rejects.toThrow(/bad_wave/);
  });

  it("has a Welsh draft", () => {
    const cy = render({ template: "checkin_due", locale: "cy", vars: { wave: "12", siteUrl: "https://example.org/" }, category: "checkins", links: { unsubscribe: "https://w.example.org/u/t?c=checkins" }, company: { name: "", address: "" } });
    expect(cy.lang).toBe("cy");
    expect(cy.subject).toBe("Mae’ch gwiriad 12 mis yn barod");
    expect(cy.text).toContain("Atal e-byst y gwiriadau");
  });
});
