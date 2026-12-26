import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle, type Deps, type Env } from "../src/index";
import { TURNSTILE_VERIFY, campaignFrom, campaignTag } from "../src/store";

/* The launch kit's waitlist sign-up (docs/launch-kit.md, 0042_launch_kit.sql): with LAUNCH_KIT = "on" and launch: true
   in the body, /forms/waitlist calls launch_join() and answers with the person's invite code and status key. Supabase
   and Cloudflare Turnstile are stand-ins: no network and no real keys. */

const ORIGIN = "https://rossfarrow83.github.io";
const NOW = new Date("2027-02-20T10:00:00Z");
const ENV: Env = {
  SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", SUPABASE_ANON_KEY: "anon-key",
  UNSUBSCRIBE_SECRET: "unsubscribe-secret-for-tests-only", SITE_URL: "https://rossfarrow83.github.io/My-pup/", WORKER_URL: "https://email.example.workers.dev",
  ALLOWED_ORIGINS: ORIGIN, EMAIL_PROVIDER: "log", EMAIL_FROM: "Pawprentice <hello@example.test>", SENDING: "off",
  TURNSTILE_SECRET: "turnstile-secret", LAUNCH_KIT: "on"
};
const KEY = "k".repeat(43);

interface Call { url: string; headers: Record<string, string>; body: string }
class Fake {
  calls: Call[] = [];
  turnstile: Record<string, unknown> = { success: true, action: "waitlist" };
  join: { status: number; body: unknown } = { status: 200, body: { code: "K7PX2M9QRT", key: KEY } };
  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    this.calls.push({ url: input, headers: (init.headers || {}) as Record<string, string>, body: String(init.body || "") });
    const ok = (body: unknown, status = 200) => new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (input === TURNSTILE_VERIFY) return ok(this.turnstile);
    const u = new URL(input);
    if (u.pathname === "/rest/v1/rpc/launch_join") return ok(this.join.body, this.join.status);
    if (u.pathname === "/rest/v1/waitlist") return ok(null, 201);
    return ok({ message: "unexpected " + input }, 500);
  };
  to = (path: string) => this.calls.filter((c) => c.url.endsWith(path));
}

let fake: Fake, deps: Deps, lines: string[];
beforeEach(() => {
  fake = new Fake(); deps = { fetch: fake.fetch, now: () => NOW }; lines = [];
  vi.spyOn(console, "log").mockImplementation((s: unknown) => { lines.push(String(s)); });
});
afterEach(() => vi.restoreAllMocks());

const req = (body: unknown) => new Request("https://email.example.workers.dev/forms/waitlist",
  { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const WAIT = { email: "Rosie@Example.test", first_name: "Rosie", nation: "sco", plans_when: "1_3_months", marketing_consent: false, consent_wording: "Yes, send me occasional emails.", turnstile_token: "tok" };
const ROW = { email: "rosie@example.test", first_name: "Rosie", nation: "sco", plans_when: "1_3_months", marketing_consent: false, consent_wording: "Yes, send me occasional emails." };

describe("launch kit: /forms/waitlist", () => {
  it("with launch: true, checks Turnstile, then calls launch_join with the service role and returns the code and key", async () => {
    const res = await handle(req({ ...WAIT, launch: true, invite: "abcdefgh23" }), ENV, deps);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true, code: "K7PX2M9QRT", key: KEY });
    expect(fake.calls[0].url).toBe(TURNSTILE_VERIFY);
    const call = fake.to("/rest/v1/rpc/launch_join")[0];
    expect(call.headers.Authorization).toBe("Bearer service-role-secret");
    expect(JSON.parse(call.body)).toEqual({ p: { ...ROW, invite: "ABCDEFGH23", campaign: {}, campaign_consent: null } });
    expect(fake.to("/rest/v1/waitlist").length).toBe(0);
  });
  it("campaign tags go only with a consent, cleaned to short codes; anything else is dropped", async () => {
    await handle(req({ ...WAIT, launch: true, campaign: { source: "TikTok", medium: "Social Video", campaign: "launch week!", content: "<b>x</b>", term: "puppy", email: "x@example.test" }, campaign_consent: "form" }), ENV, deps);
    expect(JSON.parse(fake.to("/rest/v1/rpc/launch_join")[0].body).p).toMatchObject({ campaign: { source: "tiktok", medium: "social_video", campaign: "launch_week_", content: "b_x_b_" }, campaign_consent: "form" });
    await handle(req({ ...WAIT, launch: true, campaign: { source: "tiktok" } }), ENV, deps);
    await handle(req({ ...WAIT, launch: true, campaign: { source: "tiktok" }, campaign_consent: "yes please" }), ENV, deps);
    await handle(req({ ...WAIT, launch: true, campaign: ["tiktok"], campaign_consent: "analytics" }), ENV, deps);
    for (const c of fake.to("/rest/v1/rpc/launch_join").slice(1)) expect(JSON.parse(c.body).p).toMatchObject({ campaign: {}, campaign_consent: null });
  });
  it("a malformed invite code is left out, not refused", async () => {
    for (const invite of ["ABCDEFGHI1", "short", 12345, { a: 1 }, "<script>"]) {
      const res = await handle(req({ ...WAIT, launch: true, invite }), ENV, deps);
      expect(res.status).toBe(201);
    }
    for (const c of fake.to("/rest/v1/rpc/launch_join")) expect("invite" in JSON.parse(c.body).p).toBe(false);
  });
  it("without the switch, or without launch: true, the row is saved exactly as before and the extra fields are ignored", async () => {
    for (const [env, body] of [[{ ...ENV, LAUNCH_KIT: "off" }, { ...WAIT, launch: true, invite: "ABCDEFGH23" }], [ENV, { ...WAIT, invite: "ABCDEFGH23", campaign: { source: "x" }, campaign_consent: "form" }]] as [Env, Record<string, unknown>][]) {
      const res = await handle(req(body), env, deps);
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(fake.to("/rest/v1/rpc/launch_join").length).toBe(0);
    for (const c of fake.to("/rest/v1/waitlist")) expect(JSON.parse(c.body)).toEqual(ROW);
  });
  it("nothing is saved when Turnstile fails, and the form's own checks still apply", async () => {
    fake.turnstile = { success: false };
    expect((await handle(req({ ...WAIT, launch: true }), ENV, deps)).status).toBe(403);
    fake.turnstile = { success: true, action: "waitlist" };
    expect((await handle(req({ ...WAIT, launch: true, email: "nope" }), ENV, deps)).status).toBe(400);
    expect(fake.to("/rest/v1/rpc/launch_join").length).toBe(0);
  });
  it("the database's hourly limit is passed on as 429; its checks as 400; anything else as a server error", async () => {
    fake.join = { status: 400, body: { code: "P0001", message: "too_many_requests" } };
    let res = await handle(req({ ...WAIT, launch: true }), ENV, deps);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_requests" });
    fake.join = { status: 400, body: { code: "P0001", message: "invalid_input" } };
    expect((await handle(req({ ...WAIT, launch: true }), ENV, deps)).status).toBe(400);
    fake.join = { status: 500, body: { message: "boom" } };
    expect((await handle(req({ ...WAIT, launch: true }), ENV, deps)).status).toBe(502);
    fake.join = { status: 200, body: { code: "not a code", key: KEY } };
    expect((await handle(req({ ...WAIT, launch: true }), ENV, deps)).status).toBe(502);
  });
  it("logs never hold the address, the name, the code, the key or the campaign", async () => {
    await handle(req({ ...WAIT, launch: true, invite: "ABCDEFGH23", campaign: { source: "secretsource" }, campaign_consent: "analytics" }), ENV, deps);
    const all = lines.join("\n");
    expect(all).toContain('"launch":true');
    expect(all).not.toMatch(/rosie|Rosie|K7PX2M9QRT|ABCDEFGH23|kkkkkkkk|secretsource/);
  });
});

describe("launch kit: campaign tags", () => {
  it("are cleaned like the app cleans them", () => {
    expect(campaignTag(" Instagram Reels ")).toBe("instagram_reels");
    expect(campaignTag("__x")).toBe("x");
    expect(campaignTag("a".repeat(60))).toHaveLength(40);
    expect(campaignTag(7)).toBe("");
    expect(campaignFrom({ campaign: { source: "" }, campaign_consent: "form" })).toEqual({ campaign: {}, campaign_consent: null });
  });
});
