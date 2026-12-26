/* Native notifications (0027_native_push.sql, docs/notifications.md): the categories each person allows, the payload
   the apps read when a reminder is tapped, and POST /native/test. Apple's and Google's APIs, Supabase's REST and Auth
   APIs are fakes: no network and no keys. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleWith, nativeTest, resetTestLimit, sendDue, testMessage, type Deps, type Env } from "../src/index";
import { allows, categoryOf, plan, type DueRow } from "../src/plan";
import { compose } from "../src/messages";
import { unb64u } from "../src/webpush";

const T = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADA = "11111111-1111-4111-8111-111111111111", BEN = "22222222-2222-4222-8222-222222222222";
const OPEN = "2026-12-14T12:00:00Z";
const at = (min: number) => new Date(Date.parse(OPEN) + min * 60_000);
const IPHONE = "ab".repeat(32), ANDROID = "fcm-token:" + "x".repeat(40);
const USER_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZGEifQ.c2lnbmF0dXJlLWZvci10ZXN0cw";

async function p8() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", kp.privateKey)) as ArrayBuffer);
  return { kp, pem: "-----BEGIN PRIVATE KEY-----\n" + btoa(String.fromCharCode(...der)).replace(/(.{64})/g, "$1\n") + "\n-----END PRIVATE KEY-----" };
}
async function serviceAccount() {
  const kp = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", kp.privateKey)) as ArrayBuffer);
  return { kp, json: JSON.stringify({ client_email: "push@demo-project.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\n" + btoa(String.fromCharCode(...der)) + "\n-----END PRIVATE KEY-----\n" }) };
}

/** Supabase (REST and Auth), Apple and Google, as fakes that record what they were sent. */
class Fake {
  rows: DueRow[] = [];
  pings = new Set<string>();
  reports: { p_ok: string[]; p_failed: string[]; p_gone: string[] }[] = [];
  subs: { id: string; user_id: string; platform: string; endpoint: string }[] = [];
  apple: { url: string; headers: Record<string, string>; body: any }[] = [];
  google: { url: string; headers: Record<string, string>; body: any }[] = [];
  tokens = 0;
  appleStatus = 200; appleReason = "";
  googleStatus = 200; googleCode = "";
  users: Record<string, string> = { [USER_JWT]: ADA };
  queries: string[] = [];

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    const headers = (init.headers || {}) as Record<string, string>;
    const reply = (body: unknown, status = 200) => new Response(body == null ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.hostname === "demo.supabase.co") {
      expect(headers.apikey).toBe("service-role-secret");
      if (url.pathname === "/auth/v1/user") {
        const uid = this.users[(headers.Authorization || "").replace("Bearer ", "")];
        return uid ? reply({ id: uid, aud: "authenticated" }) : reply({ msg: "invalid JWT" }, 401);
      }
      if (url.pathname === "/rest/v1/push_subscriptions") {
        this.queries.push(url.search);
        const uid = (url.searchParams.get("user_id") || "").replace("eq.", "");
        return reply(this.subs.filter((s) => s.user_id === uid && s.platform !== "web").map(({ id, platform, endpoint }) => ({ id, platform, endpoint })));
      }
      const fn = url.pathname.replace("/rest/v1/rpc/", "");
      const body = JSON.parse(String(init.body || "{}"));
      if (fn === "live_push_due") return reply(this.rows.map((r) => ({ ...r, pinged: this.pings.has(`${r.trial_id}|${r.moment_id}|${r.user_id}`) ? "duty" : null })));
      if (fn === "live_push_claim") {
        const out = [];
        for (const x of body.p_rows) { const k = `${x.trial_id}|${x.moment_id}|${x.user_id}`; if (!this.pings.has(k)) { this.pings.add(k); out.push(x); } }
        return reply(out);
      }
      if (fn === "push_report") { this.reports.push(body); return reply(null); }
      return reply({ message: "no such function" }, 404);
    }
    if (url.hostname === "api.sandbox.push.apple.com" || url.hostname === "api.push.apple.com") {
      this.apple.push({ url: input, headers, body: JSON.parse(String(init.body)) });
      return new Response(this.appleReason ? JSON.stringify({ reason: this.appleReason }) : "", { status: this.appleStatus });
    }
    if (url.hostname === "oauth2.googleapis.com") { this.tokens++; return reply({ access_token: "ya29.test", expires_in: 3600 }); }
    if (url.hostname === "fcm.googleapis.com" && url.pathname.startsWith("/v1/projects/")) {
      this.google.push({ url: input, headers, body: JSON.parse(String(init.body)) });
      return reply(this.googleCode ? { error: { details: [{ errorCode: this.googleCode }] } } : { name: "projects/demo-project/messages/1" }, this.googleStatus);
    }
    throw new Error("unexpected fetch " + input);
  };
}

let fake: Fake, env: Env, deps: Deps, apple: Awaited<ReturnType<typeof p8>>;
let google: Awaited<ReturnType<typeof serviceAccount>>;

function rows(extra: Partial<DueRow> = {}, kind = "meal"): DueRow[] {
  const base = { trial_id: T, moment_id: "2026-12-14-" + (kind === "night" ? "night" : "lunch"), kind, grp: "day", at: OPEN, win_min: 30, local_hour: 12, reminders: true, quiet_from: null, quiet_to: null, pinged: null };
  return [
    { ...base, user_id: ADA, first_name: "Ada", on_duty: true, subs: [{ id: "ada-iphone", platform: "apns", endpoint: IPHONE }] },
    { ...base, user_id: BEN, first_name: "Ben", on_duty: false, subs: [{ id: "ben-android", platform: "fcm", endpoint: ANDROID }], ...extra }
  ];
}

beforeEach(async () => {
  fake = new Fake();
  apple = await p8();
  google = await serviceAccount();
  fake.rows = rows();
  fake.subs = [
    { id: "ada-iphone", user_id: ADA, platform: "apns", endpoint: IPHONE },
    { id: "ada-android", user_id: ADA, platform: "fcm", endpoint: ANDROID },
    { id: "ben-iphone", user_id: BEN, platform: "apns", endpoint: "cd".repeat(32) }
  ];
  env = {
    SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", PUSH_SENDING: "on", ESCALATE_AFTER_MIN: "10",
    APNS_KEY: apple.pem, APNS_KEY_ID: "KEY123", APNS_TEAM_ID: "TEAM123", APNS_TOPIC: "com.pawprentice.app", APNS_ENV: "sandbox",
    FCM_PROJECT_ID: "demo-project", FCM_SERVICE_ACCOUNT: google.json
  };
  deps = { fetch: fake.fetch, now: () => at(1) };
  resetTestLimit();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("categories (0027)", () => {
  it("name each reminder as the app's Notifications settings do", () => {
    expect(categoryOf("meal", "duty")).toBe("moments");
    expect(categoryOf("meal", "escalate")).toBe("handovers");
    expect(categoryOf("night", "duty")).toBe("nights");
    expect(categoryOf("night", "escalate")).toBe("nights");
  });
  it("a row without categories (a database before 0027) allows everything", () => {
    expect(allows({ kind: "meal" }, "duty")).toBe(true);
    expect(allows({ kind: "night", categories: null }, "escalate")).toBe(true);
    expect(allows({ kind: "night", categories: ["nights"] }, "duty")).toBe(true);
    expect(allows({ kind: "night", categories: ["nights"] }, "escalate")).toBe(false);
    expect(allows({ kind: "night", categories: ["moments", "handovers"] }, "duty")).toBe(false);
  });
  it("the person on duty who turned moments off is not reminded, and counts as unreachable", () => {
    const r = rows();
    r[0].categories = ["handovers"]; r[1].categories = ["moments", "handovers"];
    const out = plan(r, at(1), 10);
    expect(out.map((p) => `${p.user_id === ADA ? "Ada" : "Ben"}:${p.stage}:${p.cat}`)).toEqual(["Ben:escalate:handovers"]);
  });
  it("the others are not told about a hand-over they turned off", () => {
    const r = rows({ categories: ["moments"] });
    expect(plan(r, at(15), 10).map((p) => p.user_id)).toEqual([ADA]);
  });
  it("night wakings need the nights category", () => {
    const r = rows({}, "night");
    r[0].categories = ["moments", "handovers"];
    r[1].categories = ["moments", "handovers", "nights"];
    expect(plan(r, at(1), 10).map((p) => `${p.user_id === ADA ? "Ada" : "Ben"}:${p.stage}:${p.cat}`)).toEqual(["Ben:escalate:nights"]);
  });
  it("the reminder carries the screen to open and its category, for the apps", () => {
    const [p] = plan(rows(), at(1), 10);
    expect(compose(p)).toMatchObject({ route: "trial", cat: "moments", url: "./#trial" });
  });
});

describe("a run with the apps' keys set (mocked APNs and FCM)", () => {
  it("sends to the iPhone through APNs and the Android phone through FCM, with the screen to open", async () => {
    deps = { fetch: fake.fetch, now: () => at(15) };
    const r = await sendDue(env, deps);
    expect(r).toMatchObject({ mode: "on", claimed: 2, sent: 2, ok: 2 });
    expect(fake.apple).toHaveLength(1);
    expect(fake.apple[0].url).toBe("https://api.sandbox.push.apple.com/3/device/" + IPHONE);
    expect(fake.apple[0].headers["apns-topic"]).toBe("com.pawprentice.app");
    expect(fake.apple[0].body).toMatchObject({ aps: { alert: { title: "Pawprentice: Lunch" } }, route: "trial", cat: "moments", url: "./#trial" });
    const [h, c, sig] = fake.apple[0].headers.authorization.replace("bearer ", "").split(".");
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, apple.kp.publicKey, unb64u(sig), new TextEncoder().encode(h + "." + c))).toBe(true);
    expect(fake.google).toHaveLength(1);
    expect(fake.google[0].url).toBe("https://fcm.googleapis.com/v1/projects/demo-project/messages:send");
    expect(fake.google[0].body.message).toMatchObject({ token: ANDROID, data: { route: "trial", cat: "handovers", url: "./#trial" } });
    expect(fake.reports[0]).toEqual({ p_ok: ["ada-iphone", "ben-android"], p_failed: [], p_gone: [] });
  });
  it("respects the categories the database returns", async () => {
    fake.rows = rows({ categories: [] });
    fake.rows[0].categories = ["moments"];
    deps = { fetch: fake.fetch, now: () => at(15) };
    const r = await sendDue(env, deps);
    expect(r.sent).toBe(1);
    expect(fake.google).toHaveLength(0);
  });
  it("without the APNs and FCM keys, the apps' devices are skipped and nothing reaches Apple or Google", async () => {
    const bare = { ...env, APNS_KEY: undefined, FCM_SERVICE_ACCOUNT: undefined };
    deps = { fetch: fake.fetch, now: () => at(15) };
    const r = await sendDue(bare, deps);
    expect(r.planned).toBe(0);
    expect(fake.apple.length + fake.google.length + fake.tokens).toBe(0);
  });
});

describe("POST /native/test", () => {
  const post = (auth?: string) => new Request("https://push.example.workers.dev/native/test", { method: "POST", headers: auth ? { Authorization: auth } : {} });

  it("sends one test to each of the person's app devices, and reports them", async () => {
    const res = await handleWith(post("Bearer " + USER_JWT), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: 2 });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(fake.apple.map((x) => x.url)).toEqual(["https://api.sandbox.push.apple.com/3/device/" + IPHONE]);
    expect(fake.apple[0].body).toMatchObject({ aps: { alert: { title: "Pawprentice", body: testMessage().body } }, route: "me", cat: "test" });
    expect(fake.google[0].body.message.token).toBe(ANDROID);
    expect(fake.queries[0]).toContain("user_id=eq." + ADA);
    expect(fake.queries[0]).toContain("platform=in.(apns,fcm)");
    expect(fake.reports).toEqual([{ p_ok: ["ada-iphone", "ada-android"], p_failed: [], p_gone: [] }]);
  });
  it("only for a signed-in person: no token, a bad token, or a token Supabase refuses", async () => {
    for (const auth of [undefined, "Basic abc", "Bearer short", "Bearer " + USER_JWT.replace("e", "f")]) {
      const res = await handleWith(post(auth), env, deps);
      expect(res.status, String(auth)).toBe(401);
      expect(await res.json()).toEqual({ error: "not_signed_in" });
    }
    expect(fake.apple.length + fake.google.length).toBe(0);
  });
  it("\"not configured\", and nothing sent, without the Supabase settings, the apps' keys or PUSH_SENDING = on", async () => {
    for (const e of [
      { ...env, SUPABASE_URL: undefined },
      { ...env, APNS_KEY: undefined, FCM_SERVICE_ACCOUNT: undefined },
      { ...env, PUSH_SENDING: "log" },
      { ...env, PUSH_SENDING: undefined }
    ]) {
      resetTestLimit();
      const res = await handleWith(post("Bearer " + USER_JWT), e, deps);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "not_configured" });
    }
    expect(fake.apple.length + fake.google.length + fake.tokens + fake.reports.length).toBe(0);
  });
  it("only APNs set: only the iPhone is tried", async () => {
    const res = await handleWith(post("Bearer " + USER_JWT), { ...env, FCM_SERVICE_ACCOUNT: undefined }, deps);
    expect(await res.json()).toEqual({ ok: true, sent: 1 });
    expect(fake.google).toHaveLength(0);
  });
  it("no app devices: says so", async () => {
    fake.subs = [];
    const res = await handleWith(post("Bearer " + USER_JWT), env, deps);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "no_devices" });
  });
  it("a device Apple says is gone is removed, and the answer says it failed", async () => {
    fake.subs = [fake.subs[0]];
    fake.appleStatus = 410;
    const res = await handleWith(post("Bearer " + USER_JWT), env, deps);
    expect(res.status).toBe(502);
    expect(fake.reports).toEqual([{ p_ok: [], p_failed: [], p_gone: ["ada-iphone"] }]);
  });
  it("at most one test a minute per person", async () => {
    expect((await nativeTest(post("Bearer " + USER_JWT), env, deps)).status).toBe(200);
    expect((await nativeTest(post("Bearer " + USER_JWT), env, { ...deps, now: () => at(1.5) })).status).toBe(429);
    expect((await nativeTest(post("Bearer " + USER_JWT), env, { ...deps, now: () => at(2.1) })).status).toBe(200);
  });
  it("answers the browser's preflight, and nothing but POST", async () => {
    const pre = await handleWith(new Request("https://push.example.workers.dev/native/test", { method: "OPTIONS" }), env, deps);
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
    expect((await handleWith(new Request("https://push.example.workers.dev/native/test"), env, deps)).status).toBe(404);
  });
  it("never logs who asked or their tokens", async () => {
    const spy = vi.spyOn(console, "log");
    await handleWith(post("Bearer " + USER_JWT), env, deps);
    const out = spy.mock.calls.flat().join("\n");
    expect(out).not.toContain(ADA);
    expect(out).not.toContain(IPHONE);
    expect(out).not.toContain(USER_JWT);
  });
});
