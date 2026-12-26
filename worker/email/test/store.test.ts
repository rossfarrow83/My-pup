import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compose, handle, sendDue, type Deps, type Env } from "../src/index";
import { decide, type Claimed } from "../src/policy";
import { render } from "../src/render";
import { TURNSTILE_VERIFY } from "../src/store";
import type { EmailProvider, OutMessage, SendResult } from "../src/providers";

/* Store readiness in the email Worker: the moderator alert (0010_moderator_alerts.sql), the App Review demo sign-in
   and the Turnstile-checked waitlist and concern forms. Supabase, Supabase Auth and Cloudflare Turnstile are fakes:
   no network and no real keys. */

const ORIGIN = "https://rossfarrow83.github.io";
const NOW = new Date("2027-04-20T10:00:00Z");
const DEMO = "app.review@trialrun.example";
const ENV: Env = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", SUPABASE_ANON_KEY: "anon-key",
  UNSUBSCRIBE_SECRET: "unsubscribe-secret-for-tests-only", SITE_URL: "https://rossfarrow83.github.io/My-pup/", WORKER_URL: "https://email.example.workers.dev",
  ALLOWED_ORIGINS: ORIGIN + ",capacitor://localhost", EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.org>", SENDING: "on",
  MODERATOR_EMAIL: "moderator@example.org",
  REVIEW_DEMO: "on", REVIEW_DEMO_EMAIL: DEMO, REVIEW_DEMO_CODE: "4815162342", REVIEW_LIMITER: { limit: async () => ({ success: true }) },
  TURNSTILE_SECRET: "turnstile-secret"
};

interface Call { url: string; method: string; headers: Record<string, string>; body: string }
class Fake {
  calls: Call[] = [];
  queue: Claimed[] = [];
  marks: Record<string, unknown>[] = [];
  turnstile: Record<string, unknown> = { success: true, action: "waitlist", hostname: "rossfarrow83.github.io" };
  link: { status: number; body: unknown } = { status: 200, body: { id: "u1", email: DEMO, hashed_token: "hashed-token-123", verification_type: "magiclink", action_link: "https://demo.supabase.co/auth/v1/verify?token=x" } };
  concern: { status: number; body: unknown } = { status: 200, body: "ABCD2345" };
  directory: { status: number; body: unknown } = { status: 200, body: "DTEST234" };
  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const headers = (init.headers || {}) as Record<string, string>;
    const call = { url: input, method: (init.method || "GET").toUpperCase(), headers, body: String(init.body || "") };
    this.calls.push(call);
    const ok = (body: unknown, status = 200) => new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (input === TURNSTILE_VERIFY) return ok(this.turnstile);
    const u = new URL(input);
    if (u.pathname === "/auth/v1/admin/generate_link") return ok(this.link.body, this.link.status);
    if (u.pathname === "/rest/v1/rpc/review_demo_reset") return ok("0f000000-0000-0000-0000-000000000003");
    if (u.pathname === "/rest/v1/rpc/submit_concern") return ok(this.concern.body, this.concern.status);
    if (u.pathname === "/rest/v1/rpc/directory_apply") return ok(this.directory.body, this.directory.status);
    if (u.pathname === "/rest/v1/waitlist") return ok(null, 201);
    if (u.pathname === "/rest/v1/rpc/email_claim_due") { const q = this.queue; this.queue = []; return ok(q); }
    if (u.pathname === "/rest/v1/rpc/email_mark") { this.marks.push(JSON.parse(call.body)); return ok(null); }
    return ok({ message: "unexpected " + input }, 500);
  };
  to = (path: string) => this.calls.filter((c) => c.url.endsWith(path));
}

class Provider implements EmailProvider {
  name = "resend" as const;
  sent: OutMessage[] = [];
  async send(m: OutMessage): Promise<SendResult> { this.sent.push(m); return { ok: true, id: "msg_" + this.sent.length }; }
}

let fake: Fake, provider: Provider, deps: Deps;
beforeEach(() => { fake = new Fake(); provider = new Provider(); deps = { fetch: fake.fetch, now: () => NOW, provider }; vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

const req = (path: string, body: unknown, origin = ORIGIN, method = "POST") =>
  new Request("https://email.example.workers.dev" + path, { method, headers: { Origin: origin, "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined });
const alert = (vars: Record<string, string> = { count: "2", concern: "1", ai_answer: "1" }): Claimed => ({
  id: "55555555-5555-4555-8555-555555555555", template: "moderator_alert" as Claimed["template"], category: "staff" as Claimed["category"], locale: "en", attempts: 1,
  email: null, email_hash: null, pref_id: null, reminders: true, marketing: false, suppressed: false, passed: false, confirmed: false,
  first_name: null, vars, ref: "ABCD2345", confirm_token: null
});

describe("moderator alert", () => {
  it("goes to MODERATOR_EMAIL, links to the admin console and fills every count", async () => {
    fake.queue = [alert()];
    const r = await sendDue(ENV, deps);
    expect(r).toMatchObject({ claimed: 1, sent: 1 });
    const m = provider.sent[0];
    expect(m.to).toBe("moderator@example.org");
    expect(m.subject).toContain("(2)");
    expect(m.text).toContain("https://rossfarrow83.github.io/My-pup/admin/");
    expect(m.text).toMatch(/Meet-ups: 0\. People: 0\. Concerns from the support page: 1\. AI answers: 1\./);
    expect(m.headers["List-Unsubscribe"]).toBeUndefined();
    expect(m.html).not.toContain("email-preferences.html");
    expect(fake.marks[0]).toMatchObject({ p_status: "sent" });
  });
  it("is skipped, never sent anywhere else, when MODERATOR_EMAIL is empty or not an address", async () => {
    for (const MODERATOR_EMAIL of ["", "not an address", undefined]) {
      fake.queue = [alert()];
      await sendDue({ ...ENV, MODERATOR_EMAIL }, deps);
    }
    expect(provider.sent.length).toBe(0);
    expect(fake.marks.map((x) => x.p_reason)).toEqual(["no_address", "no_address", "no_address"]);
  });
  it("counts that are not small numbers become 0", async () => {
    const m = await compose({ ...alert({ count: "<b>9</b>", meetup: "1e9" }), email: "moderator@example.org" }, ENV);
    expect(m.text).toContain("Meet-ups: 0.");
    expect(m.subject).toContain("(0)");
  });
  it("is a staff email: sent whenever there is an address, with the staff footer", () => {
    expect(decide({ ...alert(), email: "m@example.org" }, {})).toEqual({ send: true });
    const vars = { adminUrl: "https://example.org/admin/", count: "1", meetup: "1", person: "0", concern: "0", ai_answer: "0" };
    const out = render({ template: "moderator_alert", locale: "en", vars, category: "staff", links: {}, company: { name: "", address: "" } });
    expect(out.text).toContain("you are a moderator");
    /* German and Welsh drafts, with their own staff footer */
    for (const [loc, footer] of [["de", "weil du für Pawprentice moderierst"], ["cy", "am eich bod yn gymedrolwr ar gyfer Pawprentice"]]) {
      const r = render({ template: "moderator_alert", locale: loc, vars, category: "staff", links: {}, company: { name: "", address: "" } });
      expect(r.lang).toBe(loc);
      expect(r.text).toContain(footer);
      expect(r.text).toContain("https://example.org/admin/");
    }
  });
});

describe("App Review demo sign-in", () => {
  const signIn = (body: unknown, env: Env = ENV, origin = ORIGIN) => handle(req("/review/sign-in", body, origin), env, deps);
  it("signs the demo address in with the fixed code: a token hash, and the account put back to its seeded state", async () => {
    const res = await signIn({ email: " App.Review@TrialRun.example ", code: "48151 62342" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token_hash: "hashed-token-123", type: "magiclink" });
    const gl = fake.to("/auth/v1/admin/generate_link")[0];
    expect(gl.headers.Authorization).toBe("Bearer service-role-secret");
    expect(JSON.parse(gl.body)).toEqual({ type: "magiclink", email: DEMO });
    expect(JSON.parse(fake.to("/rpc/review_demo_reset")[0].body)).toEqual({ p_email: DEMO });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  });
  it("works from the iOS app's origin when it is allowed", async () => {
    const res = await signIn({ email: DEMO, code: "4815162342" }, ENV, "capacitor://localhost");
    expect(res.status).toBe(200);
  });
  it("refuses a wrong code, another address and junk, the same way, without asking Supabase", async () => {
    for (const body of [{ email: DEMO, code: "4815162343" }, { email: "someone@example.org", code: "4815162342" }, { email: DEMO }, { code: 4815162342 }, {}]) {
      const res = await signIn(body);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "invalid_code" });
    }
    expect(fake.calls.length).toBe(0);
  });
  it("is not there unless switched on with an address and a code of 8 to 10 digits", async () => {
    for (const env of [{ ...ENV, REVIEW_DEMO: "off" }, { ...ENV, REVIEW_DEMO_EMAIL: "" }, { ...ENV, REVIEW_DEMO_CODE: "123456" }, { ...ENV, REVIEW_DEMO_CODE: "abcdefghij" }]) {
      const res = await signIn({ email: DEMO, code: env.REVIEW_DEMO_CODE || "" }, env);
      expect(res.status).toBe(404);
    }
    expect(fake.calls.length).toBe(0);
  });
  it("refuses other origins and other methods", async () => {
    expect((await signIn({ email: DEMO, code: "4815162342" }, ENV, "https://evil.example")).status).toBe(403);
    expect((await handle(req("/review/sign-in", null, ORIGIN, "GET"), ENV, deps)).status).toBe(405);
    expect((await handle(new Request("https://email.example.workers.dev/review/sign-in", { method: "OPTIONS", headers: { Origin: ORIGIN } }), ENV, deps)).status).toBe(204);
  });
  it("uses the rate limiter", async () => {
    const env = { ...ENV, REVIEW_LIMITER: { limit: async () => ({ success: false }) } };
    const res = await signIn({ email: DEMO, code: "4815162342" }, env);
    expect(res.status).toBe(429);
    expect(fake.calls.length).toBe(0);
  });
  it("is not there without the rate limiter (an 8-digit code could be guessed without it)", async () => {
    const res = await signIn({ email: DEMO, code: "4815162342" }, { ...ENV, REVIEW_LIMITER: undefined });
    expect(res.status).toBe(404);
    expect(fake.calls.length).toBe(0);
  });
  it("refuses when the rate limiter fails, rather than letting every try through", async () => {
    const env = { ...ENV, REVIEW_LIMITER: { limit: async () => { throw new Error("limiter down"); } } };
    const res = await signIn({ email: DEMO, code: "4815162342" }, env);
    expect(res.status).toBe(429);
    expect(fake.calls.length).toBe(0);
  });
  it("says server when Supabase Auth gives no token", async () => {
    fake.link = { status: 422, body: { msg: "User not found" } };
    const res = await signIn({ email: DEMO, code: "4815162342" });
    expect(res.status).toBe(502);
    expect(fake.to("/rpc/review_demo_reset").length).toBe(0);
  });
  it("never logs the address, the code or the token", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((s: string) => { lines.push(s); });
    await signIn({ email: DEMO, code: "4815162342" });
    await signIn({ email: DEMO, code: "0000000000" });
    expect(lines.join("\n")).not.toMatch(/review@|4815162342|0000000000|hashed-token/);
  });
});

describe("Turnstile-checked forms", () => {
  const WAIT = { email: "Rosie@Example.org", first_name: "Rosie", nation: "sco", plans_when: "1_3_months", marketing_consent: true, consent_wording: "Yes, send me occasional emails.", turnstile_token: "tok" };
  it("waitlist: checks the token with Cloudflare, then saves the row with the service role", async () => {
    const res = await handle(req("/forms/waitlist", WAIT), ENV, deps);
    expect(res.status).toBe(201);
    const ts = fake.calls[0];
    expect(ts.url).toBe(TURNSTILE_VERIFY);
    expect(new URLSearchParams(ts.body).get("secret")).toBe("turnstile-secret");
    expect(new URLSearchParams(ts.body).get("response")).toBe("tok");
    expect(new URLSearchParams(ts.body).has("remoteip")).toBe(false);
    const row = fake.to("/rest/v1/waitlist")[0];
    expect(row.headers.Authorization).toBe("Bearer service-role-secret");
    expect(JSON.parse(row.body)).toEqual({ email: "rosie@example.org", first_name: "Rosie", nation: "sco", plans_when: "1_3_months", marketing_consent: true, consent_wording: "Yes, send me occasional emails." });
  });
  it("waitlist: nothing is saved when the token fails, is for another form or another site, or is missing", async () => {
    const cases: [Record<string, unknown>, Env, Record<string, unknown>][] = [
      [{ success: false, "error-codes": ["invalid-input-response"] }, ENV, WAIT],
      [{ success: true, action: "concern" }, ENV, WAIT],
      [{ success: true, action: "waitlist", hostname: "evil.example" }, { ...ENV, TURNSTILE_HOSTNAMES: "rossfarrow83.github.io" }, WAIT],
      [{ success: true }, ENV, { ...WAIT, turnstile_token: "" }]
    ];
    for (const [answer, env, body] of cases) {
      fake.turnstile = answer;
      const res = await handle(req("/forms/waitlist", body), env, deps);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "turnstile_failed" });
    }
    expect(fake.to("/rest/v1/waitlist").length).toBe(0);
  });
  it("waitlist: refuses a bad address and over-long fields after the check", async () => {
    expect((await handle(req("/forms/waitlist", { ...WAIT, email: "not-an-email" }), ENV, deps)).status).toBe(400);
    expect((await handle(req("/forms/waitlist", { ...WAIT, first_name: "x".repeat(41) }), ENV, deps)).status).toBe(400);
    expect((await handle(req("/forms/waitlist", { ...WAIT, consent_wording: "" }), ENV, deps)).status).toBe(400);
    expect(fake.to("/rest/v1/waitlist").length).toBe(0);
  });
  it("waitlist: an optional source tags the row (back.html sends \"kickstarter\"); without one the row is as before", async () => {
    const res = await handle(req("/forms/waitlist", { email: "kit@example.org", marketing_consent: false, consent_wording: "Yes, send me occasional emails.", source: "kickstarter", turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(201);
    expect(JSON.parse(fake.to("/rest/v1/waitlist")[0].body)).toEqual({ email: "kit@example.org", first_name: null, nation: null, plans_when: null, marketing_consent: false, consent_wording: "Yes, send me occasional emails.", source: "kickstarter" });
    expect((await handle(req("/forms/waitlist", { ...WAIT, source: "join" }), ENV, deps)).status).toBe(201);
    expect(JSON.parse(fake.to("/rest/v1/waitlist")[1].body).source).toBe("join");
    expect((await handle(req("/forms/waitlist", { ...WAIT, source: "" }), ENV, deps)).status).toBe(201);
    expect("source" in JSON.parse(fake.to("/rest/v1/waitlist")[2].body)).toBe(false);
  });
  it("waitlist: an unknown or malformed source is refused and nothing is saved", async () => {
    for (const source of ["facebook", "KICKSTARTER", "kickstarter ", 7, ["kickstarter"], { a: 1 }, "x".repeat(500)]) {
      const res = await handle(req("/forms/waitlist", { ...WAIT, source }), ENV, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_input" });
    }
    expect(fake.to("/rest/v1/waitlist").length).toBe(0);
  });
  it("both forms are off until TURNSTILE_SECRET is set", async () => {
    const env = { ...ENV, TURNSTILE_SECRET: "" };
    expect((await handle(req("/forms/waitlist", WAIT), env, deps)).status).toBe(503);
    expect((await handle(req("/forms/concern", { p_category: "other", p_details: "Something happened at a walk.", turnstile_token: "tok" }), env, deps)).status).toBe(503);
    expect(fake.calls.length).toBe(0);
  });
  it("concern: checks the token, then calls submit_concern with the public key and returns the reference", async () => {
    fake.turnstile = { success: true, action: "concern" };
    const res = await handle(req("/forms/concern", { p_category: "safeguarding", p_about: "Walk", p_details: "Something happened at a walk.", p_email: "", turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toBe("ABCD2345");
    const c = fake.to("/rest/v1/rpc/submit_concern")[0];
    expect(c.headers.Authorization).toBe("Bearer anon-key");
    expect(JSON.parse(c.body)).toEqual({ p_category: "safeguarding", p_about: "Walk", p_details: "Something happened at a walk.", p_email: null });
  });
  it("concern: the database's own error codes reach the page; anything else is a server error", async () => {
    fake.turnstile = { success: true, action: "concern" };
    fake.concern = { status: 400, body: { code: "P0001", message: "too_many_reports" } };
    let res = await handle(req("/forms/concern", { p_category: "other", p_details: "Something happened.", turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ message: "too_many_reports" });
    fake.concern = { status: 500, body: { message: "internal details" } };
    res = await handle(req("/forms/concern", { p_category: "other", p_details: "Something happened.", turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ message: "server" });
    fake.turnstile = { success: false };
    res = await handle(req("/forms/concern", { p_category: "other", p_details: "Something happened.", turnstile_token: "tok" }), ENV, deps);
    expect(await res.json()).toEqual({ message: "turnstile_failed" });
  });
});

describe("the directory application form (provider-apply.html)", () => {
  const P = { type: "groomer", business_name: "Example Test Grooming", town: "Testtown", nation: "eng", areas: ["ZZ1"], contact_name: "Test Person", contact_email: "applicant@example.org" };
  it("checks the token with action directory, then calls directory_apply with the public key and returns the reference", async () => {
    fake.turnstile = { success: true, action: "directory" };
    const res = await handle(req("/forms/directory", { p: P, turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toBe("DTEST234");
    const c = fake.to("/rest/v1/rpc/directory_apply")[0];
    expect(c.headers.Authorization).toBe("Bearer anon-key");
    expect(JSON.parse(c.body)).toEqual({ p: P });
  });
  it("refuses a failed token, a missing application, and is off without TURNSTILE_SECRET", async () => {
    fake.turnstile = { success: false };
    let res = await handle(req("/forms/directory", { p: P, turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ message: "turnstile_failed" });
    fake.turnstile = { success: true, action: "directory" };
    res = await handle(req("/forms/directory", { p: [1], turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(400);
    res = await handle(req("/forms/directory", { p: P, turnstile_token: "tok" }), { ...ENV, TURNSTILE_SECRET: "" }, deps);
    expect(res.status).toBe(503);
    expect(fake.to("/rest/v1/rpc/directory_apply").length).toBe(0);
  });
  it("passes the database's own codes through; anything else is a server error", async () => {
    fake.turnstile = { success: true, action: "directory" };
    for (const code of ["no_breeders", "already_applied", "too_many_requests", "invalid_input"]) {
      fake.directory = { status: 400, body: { code: "P0001", message: code } };
      const res = await handle(req("/forms/directory", { p: P, turnstile_token: "tok" }), ENV, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ message: code });
    }
    fake.directory = { status: 500, body: { message: "internal details" } };
    const res = await handle(req("/forms/directory", { p: P, turnstile_token: "tok" }), ENV, deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ message: "server" });
  });
});
