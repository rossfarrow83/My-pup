import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apnsAdapter, fcmAdapter, webAdapter, type PushAdapter } from "../src/adapters";
import worker, { handle, purge, scheduled, sendDue, type Deps, type Env } from "../src/index";
import type { DueRow } from "../src/plan";
import { b64u, unb64u } from "../src/webpush";
import { decrypt } from "./decrypt";
import pkg from "../package.json";

/* Supabase and the push services are replaced by fakes: no network and no keys. The fake database answers the three
   functions the Worker calls (live_push_due, live_push_claim, push_report) and keeps live_pings, so a second run
   finds what the first one claimed. The SQL side has its own checks in supabase/tests/live_check.sql. */

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADA = "11111111-1111-4111-8111-111111111111", BEN = "22222222-2222-4222-8222-222222222222";
const OPEN = "2026-12-14T12:00:00Z";
const at = (min: number) => new Date(Date.parse(OPEN) + min * 60_000);

interface Browser { id: string; ua: CryptoKeyPair; auth: Uint8Array; endpoint: string; p256dh: string }
async function browser(id: string, host = "fcm.googleapis.com"): Promise<Browser> {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const p256dh = b64u((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  return { id, ua, auth: crypto.getRandomValues(new Uint8Array(16)), endpoint: `https://${host}/send/${id}`, p256dh };
}
const sub = (b: Browser) => ({ id: b.id, platform: "web" as const, endpoint: b.endpoint, p256dh: b.p256dh, auth: b64u(b.auth) });

async function vapid() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return { publicKey: b64u((await crypto.subtle.exportKey("raw", kp.publicKey)) as ArrayBuffer), privateKey: ((await crypto.subtle.exportKey("jwk", kp.privateKey)) as JsonWebKey).d! };
}

class Fake {
  rows: DueRow[] = [];
  pings = new Set<string>();
  reports: { p_ok: string[]; p_failed: string[]; p_gone: string[] }[] = [];
  purged = 0;
  calls: string[] = [];
  /** What each push service received, decrypted. */
  got: { id: string; headers: Record<string, string>; msg: any }[] = [];
  status: Record<string, number> = {};
  browsers: Record<string, Browser> = {};
  claimNothing = false;

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    const headers = (init.headers || {}) as Record<string, string>;
    const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.hostname === "demo.supabase.co") {
      expect(headers.apikey).toBe("service-role-secret");
      const fn = url.pathname.replace("/rest/v1/rpc/", "");
      this.calls.push(fn);
      const body = JSON.parse(String(init.body || "{}"));
      if (fn === "live_push_due") {
        const now = Date.parse(body.p_now);
        return ok(this.rows.filter((r) => Date.parse(r.at) <= now && Date.parse(r.at) + r.win_min * 60_000 > now)
          .map((r) => ({ ...r, pinged: this.pings.has(`${r.trial_id}|${r.moment_id}|${r.user_id}`) ? "duty" : null })));
      }
      if (fn === "live_push_claim") {
        if (this.claimNothing) return ok([]);
        const out = [];
        for (const x of body.p_rows) { const k = `${x.trial_id}|${x.moment_id}|${x.user_id}`; if (!this.pings.has(k)) { this.pings.add(k); out.push(x); } }
        return ok(out);
      }
      if (fn === "push_report") { this.reports.push(body); return ok(null); }
      if (fn === "purge_old_live_data") { this.purged++; return ok(null); }
      return ok({ message: "no such function" }, 404);
    }
    if (url.hostname === "fcm.googleapis.com" || url.hostname === "updates.push.services.mozilla.com") {
      const id = url.pathname.split("/").pop()!;
      const b = this.browsers[id];
      const msg = JSON.parse(await decrypt(new Uint8Array(init.body as Uint8Array), b.ua, b.auth));
      this.got.push({ id, headers, msg });
      return new Response("", { status: this.status[id] ?? 201 });
    }
    throw new Error("unexpected fetch " + input);
  };
}

let fake: Fake, env: Env, deps: Deps, keys: { publicKey: string; privateKey: string };
let ada: Browser, adaPhone: Browser, ben: Browser;

function rows(extra: Partial<DueRow> = {}): DueRow[] {
  const base = { trial_id: T, moment_id: "2026-12-14-lunch", kind: "meal", grp: "day", at: OPEN, win_min: 30, local_hour: 12, reminders: true, quiet_from: null, quiet_to: null, pinged: null };
  return [
    { ...base, user_id: ADA, first_name: "Ada", on_duty: true, subs: [sub(ada), sub(adaPhone)], ...extra },
    { ...base, user_id: BEN, first_name: "Ben", on_duty: false, subs: [sub(ben)], ...extra }
  ];
}

beforeEach(async () => {
  fake = new Fake();
  keys = await vapid();
  ada = await browser("ada-laptop"); adaPhone = await browser("ada-phone", "updates.push.services.mozilla.com"); ben = await browser("ben-laptop");
  fake.browsers = { [ada.id]: ada, [adaPhone.id]: adaPhone, [ben.id]: ben };
  fake.rows = rows();
  env = { SUPABASE_URL: "https://demo.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret", PUSH_SENDING: "on",
    VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: "mailto:push@example.org", ESCALATE_AFTER_MIN: "10" };
  deps = { fetch: fake.fetch, now: () => at(1) };
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("the master switch", () => {
  it("is off unless PUSH_SENDING is \"on\": nothing is read, claimed or sent", async () => {
    for (const v of [undefined, "", "off", "yes", "ON"]) {
      const r = await sendDue({ ...env, PUSH_SENDING: v }, deps);
      expect(r.mode).toBe("off");
    }
    expect(fake.calls).toEqual([]);
  });
  it("\"log\" works out who would be reminded but claims and sends nothing", async () => {
    const r = await sendDue({ ...env, PUSH_SENDING: "log" }, deps);
    expect(r).toMatchObject({ mode: "log", due: 2, planned: 1, sent: 0 });
    expect(fake.calls).toEqual(["live_push_due"]);
    expect(fake.got).toEqual([]);
  });
  it("does nothing without the Supabase settings", async () => {
    const r = await sendDue({ ...env, SUPABASE_SERVICE_ROLE_KEY: "" }, deps);
    expect(r.mode).toBe("not_configured");
    expect(fake.calls).toEqual([]);
  });
});

describe("a run", () => {
  it("reminds the person on duty on every device, encrypted for each browser", async () => {
    const r = await sendDue(env, deps);
    expect(r).toMatchObject({ mode: "on", planned: 1, claimed: 1, sent: 2, ok: 2, failed: 0, gone: 0 });
    expect(fake.got.map((g) => g.id).sort()).toEqual(["ada-laptop", "ada-phone"]);
    expect(fake.got[0].msg).toEqual({ title: "Pawprentice: Lunch", body: "Your turn. You have 29 minutes.", tag: "trialrun-2026-12-14-lunch", url: "./#trial" });
    const h = fake.got[0].headers;
    expect(h["Content-Encoding"]).toBe("aes128gcm");
    expect(h.TTL).toBe(String(29 * 60));
    expect(h.Urgency).toBe("high");
    expect(h.Topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
    expect(h.Authorization).toMatch(new RegExp(`^vapid t=[^ ]+, k=${keys.publicKey}$`));
    expect(fake.reports).toEqual([{ p_ok: expect.arrayContaining(["ada-laptop", "ada-phone"]), p_failed: [], p_gone: [] }]);
  });

  it("the VAPID token names each push service's own origin", async () => {
    await sendDue(env, deps);
    const aud = fake.got.map((g) => JSON.parse(new TextDecoder().decode(unb64u(g.headers.Authorization.split(" ")[1].slice(2).split(".")[1]))).aud).sort();
    expect(aud).toEqual(["https://fcm.googleapis.com", "https://updates.push.services.mozilla.com"]);
  });

  it("then the others after N minutes if it is still not done, and never anyone twice", async () => {
    await sendDue(env, deps);
    await sendDue(env, { ...deps, now: () => at(5) });
    expect(fake.got.length).toBe(2);
    await sendDue(env, { ...deps, now: () => at(10) });
    expect(fake.got.length).toBe(3);
    expect(fake.got[2]).toMatchObject({ id: "ben-laptop", msg: { body: "Ada’s turn, and it is not done yet. 20 minutes left." } });
    await sendDue(env, { ...deps, now: () => at(11) });
    expect(fake.got.length).toBe(3);
  });

  it("sends nothing a parallel run has already claimed", async () => {
    fake.claimNothing = true;
    const r = await sendDue(env, deps);
    expect(r).toMatchObject({ planned: 1, claimed: 0, sent: 0 });
    expect(fake.got).toEqual([]);
    expect(fake.reports).toEqual([]);
  });

  it("reports devices that failed and devices the push service says are gone", async () => {
    fake.status = { "ada-laptop": 410, "ada-phone": 503 };
    const r = await sendDue(env, deps);
    expect(r).toMatchObject({ ok: 0, failed: 1, gone: 1 });
    expect(fake.reports).toEqual([{ p_ok: [], p_failed: ["ada-phone"], p_gone: ["ada-laptop"] }]);
  });

  it("drops a subscription whose keys could never work, without sending", async () => {
    fake.rows = rows();
    fake.rows[0].subs = [{ ...sub(ada), p256dh: "AAAA" }];
    const r = await sendDue(env, deps);
    expect(r.gone).toBe(1);
    expect(fake.got).toEqual([]);
  });

  it("keeps within MAX_SENDS; the rest go on the next run", async () => {
    const r = await sendDue({ ...env, MAX_SENDS: "1" }, { ...deps, now: () => at(10) });
    expect(r.planned).toBe(1);
    expect(fake.got.length).toBe(2); /* the first person is always sent, whatever the limit */
    const r2 = await sendDue({ ...env, MAX_SENDS: "1" }, { ...deps, now: () => at(10) });
    expect(r2.planned).toBe(1);
    expect(fake.got.map((g) => g.id)).toContain("ben-laptop");
  });

  it("reminds the others at once when the person on duty only has devices no adapter is set up for", async () => {
    fake.rows = rows();
    fake.rows[0].subs = [{ id: "ada-iphone", platform: "apns", endpoint: "ab".repeat(32) }];
    const r = await sendDue(env, deps);
    expect(r).toMatchObject({ planned: 1, sent: 1 });
    expect(fake.got[0]).toMatchObject({ id: "ben-laptop" });
    expect(fake.pings.has(`${T}|2026-12-14-lunch|${ADA}`)).toBe(false); /* left for when APNs is set up */
  });

  it("sends no Web Push without a full VAPID set-up (and a contact that is mailto: or https:)", async () => {
    for (const bad of [{ VAPID_PRIVATE_KEY: "" }, { VAPID_SUBJECT: "" }, { VAPID_SUBJECT: "push@example.org" }]) {
      const r = await sendDue({ ...env, ...bad }, deps);
      expect(r).toMatchObject({ planned: 0, sent: 0 });
    }
    expect(fake.got).toEqual([]);
  });

  it("a failing database call fails the run loudly (the cron logs it) without sending", async () => {
    const r = sendDue(env, { ...deps, fetch: async () => new Response("down", { status: 503 }) });
    await expect(r).rejects.toThrow("db_live_push_due_503");
  });
});

describe("cron and routes", () => {
  it("the daily cron purges old live data whatever the master switch says", async () => {
    await scheduled("41 3 * * *", { ...env, PUSH_SENDING: "off" }, deps);
    expect(fake.purged).toBe(1);
    expect(await purge({ ...env, SUPABASE_URL: "" }, deps)).toBe(false);
  });
  it("the minute cron sends", async () => {
    await scheduled("* * * * *", env, deps);
    expect(fake.got.length).toBe(2);
  });
  it("GET /health says whether sending is on, and nothing else is served", async () => {
    const res = await handle(new Request("https://push.example.workers.dev/health"), { ...env, PUSH_SENDING: undefined });
    expect(await res.json()).toEqual({ ok: true, version: pkg.version, sending: "off" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((await handle(new Request("https://push.example.workers.dev/"), env)).status).toBe(404);
    expect((await worker.fetch(new Request("https://push.example.workers.dev/health"), env)).status).toBe(200);
  });
});

/* The app adapters are checked against fakes of Apple's and Google's APIs, as documented. They have NOT been tried
   against the real services: README.md, "APNs" and "FCM". */
describe("APNs adapter (untested against Apple)", () => {
  const msg = { title: "Pawprentice: Lunch", body: "Your turn. You have 29 minutes.", tag: "trialrun-2026-12-14-lunch", url: "./#trial", ttl: 1740 };
  async function p8() {
    const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", kp.privateKey)) as ArrayBuffer);
    return { kp, pem: "-----BEGIN PRIVATE KEY-----\n" + btoa(String.fromCharCode(...der)).replace(/(.{64})/g, "$1\n") + "\n-----END PRIVATE KEY-----" };
  }

  it("is not ready without its settings, and skips", async () => {
    const a = apnsAdapter({ keyId: "K", teamId: "T" }, async () => { throw new Error("no"); });
    expect(a.ready()).toBe(false);
    expect(await a.send({ id: "x", platform: "apns", endpoint: "ab".repeat(32) }, msg, at(0))).toBe("skipped");
  });

  it("posts an alert with a signed provider token, and maps Apple's answers", async () => {
    const { kp, pem } = await p8();
    const seen: { url: string; headers: Record<string, string>; body: any }[] = [];
    let status = 200, reason = "";
    const a = apnsAdapter({ keyId: "KEY123", teamId: "TEAM123", topic: "com.pawprentice.app", env: "sandbox", key: pem }, async (u, init = {}) => {
      seen.push({ url: u, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(reason ? JSON.stringify({ reason }) : "", { status });
    });
    expect(a.ready()).toBe(true);
    const s = { id: "x", platform: "apns" as const, endpoint: "ab".repeat(32) };
    expect(await a.send(s, msg, at(0))).toBe("ok");
    expect(seen[0].url).toBe("https://api.sandbox.push.apple.com/3/device/" + "ab".repeat(32));
    expect(seen[0].headers).toMatchObject({ "apns-topic": "com.pawprentice.app", "apns-push-type": "alert", "apns-priority": "10" });
    expect(seen[0].body.aps.alert).toEqual({ title: msg.title, body: msg.body });
    const [h, c, sig] = seen[0].headers.authorization.replace("bearer ", "").split(".");
    expect(JSON.parse(new TextDecoder().decode(unb64u(h)))).toEqual({ alg: "ES256", kid: "KEY123" });
    expect(JSON.parse(new TextDecoder().decode(unb64u(c))).iss).toBe("TEAM123");
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, unb64u(sig), new TextEncoder().encode(h + "." + c))).toBe(true);
    status = 410; expect(await a.send(s, msg, at(0))).toBe("gone");
    status = 400; reason = "BadDeviceToken"; expect(await a.send(s, msg, at(0))).toBe("gone");
    status = 429; reason = "TooManyRequests"; expect(await a.send(s, msg, at(0))).toBe("failed");
    expect(await a.send({ ...s, endpoint: "not-a-token" }, msg, at(0))).toBe("gone");
    expect(new Set(seen.map((x) => x.headers.authorization)).size).toBe(1); /* the token is reused */
  });
});

describe("FCM adapter (untested against Google)", () => {
  const msg = { title: "Pawprentice: Lunch", body: "Your turn. You have 29 minutes.", tag: "trialrun-2026-12-14-lunch", url: "./#trial", ttl: 1740 };

  it("gets an access token from the service account once, then sends HTTP v1 messages", async () => {
    const kp = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", kp.privateKey)) as ArrayBuffer);
    const sa = JSON.stringify({ client_email: "push@demo-project.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\n" + btoa(String.fromCharCode(...der)) + "\n-----END PRIVATE KEY-----\n" });
    const seen: { url: string; init: RequestInit }[] = [];
    let status = 200, code = "";
    const a: PushAdapter = fcmAdapter({ projectId: "demo-project", serviceAccount: sa }, async (u, init = {}) => {
      seen.push({ url: u, init });
      if (u === "https://oauth2.googleapis.com/token") {
        const form = new URLSearchParams(String(init.body));
        const [h, c, sig] = form.get("assertion")!.split(".");
        expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, unb64u(sig), new TextEncoder().encode(h + "." + c))).toBe(true);
        expect(JSON.parse(new TextDecoder().decode(unb64u(c))).scope).toBe("https://www.googleapis.com/auth/firebase.messaging");
        return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
      }
      return new Response(code ? JSON.stringify({ error: { details: [{ errorCode: code }] } }) : "{}", { status });
    });
    expect(a.ready()).toBe(true);
    const s = { id: "y", platform: "fcm" as const, endpoint: "device-token-1" };
    expect(await a.send(s, msg, at(0))).toBe("ok");
    const send = seen[1];
    expect(send.url).toBe("https://fcm.googleapis.com/v1/projects/demo-project/messages:send");
    expect((send.init.headers as Record<string, string>).Authorization).toBe("Bearer ya29.test");
    const body = JSON.parse(String(send.init.body));
    expect(body.message).toMatchObject({ token: "device-token-1", notification: { title: msg.title, body: msg.body }, android: { priority: "HIGH", ttl: "1740s" } });
    status = 404; expect(await a.send(s, msg, at(0))).toBe("gone");
    status = 400; code = "UNREGISTERED"; expect(await a.send(s, msg, at(0))).toBe("gone");
    status = 400; code = "INVALID_ARGUMENT"; expect(await a.send(s, msg, at(0))).toBe("failed");
    expect(seen.filter((x) => x.url.includes("oauth2")).length).toBe(1);
  });

  it("is not ready with a missing or broken service account", () => {
    expect(fcmAdapter({ projectId: "p", serviceAccount: "not json" }, fetch).ready()).toBe(false);
    expect(fcmAdapter({ projectId: "", serviceAccount: "{}" }, fetch).ready()).toBe(false);
  });
});

describe("Web Push adapter", () => {
  it("drops subscriptions without keys or with a non-https endpoint", async () => {
    const k = await vapid();
    const a = webAdapter({ ...k, subject: "https://example.org/contact" }, async () => { throw new Error("no fetch"); });
    const msg = { title: "t", body: "b", tag: "x", url: "./#trial", ttl: 60 };
    expect(await a.send({ id: "1", platform: "web", endpoint: "https://push.example/1" }, msg, at(0))).toBe("gone");
    expect(await a.send({ id: "2", platform: "web", endpoint: "http://push.example/2", p256dh: "a", auth: "b" }, msg, at(0))).toBe("gone");
  });

  it("sends only to the browsers' push services, never to any other host (0012_security.sql checks this too)", async () => {
    const k = await vapid();
    const tried: string[] = [];
    const a = webAdapter({ ...k, subject: "https://example.org/contact" }, async (u) => { tried.push(String(u)); return new Response("", { status: 201 }); });
    const msg = { title: "t", body: "b", tag: "x", url: "./#trial", ttl: 60 };
    const b = await browser("b1");
    for (const endpoint of ["https://attacker.example/collect", "https://169.254.169.254/latest/meta-data", "https://localhost/x",
      "https://fcm.googleapis.com.attacker.example/x", "https://fcm.googleapis.com@attacker.example/x", "https://fcm.googleapis.com:8443/x",
      "https://evil.example/web.push.apple.com/x", "https://xnotify.windows.com/x"]) {
      expect(await a.send({ ...sub(b), endpoint }, msg, at(0))).toBe("gone");
    }
    expect(tried).toEqual([]);
    for (const endpoint of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc", "https://wns2-par02p.notify.windows.com/w/?token=abc", "https://android.googleapis.com/gcm/send/abc"]) {
      expect(await a.send({ ...sub(b), endpoint }, msg, at(0))).toBe("ok");
    }
    expect(tried.length).toBe(5);
  });
});
