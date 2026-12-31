import { beforeEach, describe, expect, it } from "vitest";
import { handle, type Deps, type Env } from "../src/index";
import { NO_PARTNER_CODES } from "../src/codes";
import { reference, refundMode, validStatement, WITHDRAWAL_DAYS } from "../src/withdrawal";

/* POST /withdraw, the EU withdrawal function (src/withdrawal.ts; 0056_withdrawal.sql). Stripe and Supabase are one fake
   fetch: no network and no keys. The fake database keeps the statements the way withdrawal_record and withdrawal_settle
   do (one row per request id, settled once), so the tests check what ends up recorded. */

const ORIGIN = "https://rossfarrow83.github.io";
const ALICE = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2027-04-20T10:00:00Z");
const DAY = 86400;
const at = (daysAgo: number) => Math.floor(NOW.getTime() / 1000) - Math.round(daysAgo * DAY);

interface Row { [k: string]: any }
class Fake {
  statements: Row[] = [];
  sessions = new Map<string, Row>();
  subs = new Map<string, Row>();
  entitlements: Row[] = [];
  invoicePayments: Record<string, Row[]> = {};
  refunds: { params: URLSearchParams; key: string | null }[] = [];
  deleted: string[] = [];
  updated: { id: string; params: URLSearchParams; key: string | null }[] = [];
  tokens: Record<string, string> = { "good-token": ALICE };
  failStripe = false;
  failDb = false;
  calls: string[] = [];
  n = 0;

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input), method = (init.method || "GET").toUpperCase();
    const headers = Object.fromEntries(Object.entries((init.headers || {}) as Record<string, string>));
    this.calls.push(`${method} ${url.hostname}${url.pathname}`);
    const ok = (body: unknown, status = 200) => new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.hostname === "api.stripe.com") {
      expect(headers.Authorization).toBe("Bearer sk_test_x");
      if (this.failStripe) return ok({ error: { type: "api_error" } }, 500);
      const p = url.pathname.replace("/v1/", "");
      if (p.startsWith("checkout/sessions/") && method === "GET") {
        const s = this.sessions.get(p.split("/")[2]);
        if (!s) return ok({ error: { code: "resource_missing" } }, 404);
        return ok({ ...s, subscription: typeof s.subscription === "string" && url.searchParams.get("expand[0]") === "subscription" ? this.subs.get(s.subscription) || s.subscription : s.subscription });
      }
      if (p.startsWith("subscriptions/")) {
        const id = p.split("/")[1], sub = this.subs.get(id);
        if (!sub) return ok({ error: { code: "resource_missing" } }, 404);
        if (method === "GET") return ok(sub);
        if (method === "DELETE") { this.deleted.push(id); sub.status = "canceled"; return ok(sub); }
        if (method === "POST") { const params = new URLSearchParams(String(init.body)); this.updated.push({ id, params, key: headers["Idempotency-Key"] || null }); sub.cancel_at_period_end = params.get("cancel_at_period_end") === "true"; return ok(sub); }
      }
      if (p === "invoice_payments" && method === "GET") return ok({ data: this.invoicePayments[url.searchParams.get("invoice") || ""] || [] });
      if (p === "refunds" && method === "POST") { this.refunds.push({ params: new URLSearchParams(String(init.body)), key: headers["Idempotency-Key"] || null }); return ok({ id: "re_1TestRefund01" }); }
      return ok({ error: { type: "api_error" } }, 500);
    }
    if (url.hostname === "demo.supabase.co") {
      expect(headers.apikey).toBe("service-role-secret");
      if (url.pathname === "/auth/v1/user") {
        const id = this.tokens[(headers.Authorization || "").replace("Bearer ", "")];
        return id ? ok({ id }) : ok({ msg: "bad jwt" }, 401);
      }
      if (this.failDb) return ok({ message: "down" }, 503);
      const path = url.pathname.replace("/rest/v1/", "");
      if (path === "rpc/withdrawal_record") {
        const a = JSON.parse(String(init.body));
        const old = this.statements.find((r) => r.request_id === a.p_request_id);
        if (old) return ok({ id: old.id, received_at: old.received_at, duplicate: true, outcome: old.outcome, refund: old.refund });
        const id = `aaaaaaaa-bbbb-4ccc-8ddd-${String(++this.n).padStart(12, "0")}`;
        const row = { id, request_id: a.p_request_id, name: a.p_name, email: a.p_email, pass: a.p_pass, locale: a.p_locale, signed_in: a.p_signed_in, checkout_session: a.p_session, received_at: NOW.toISOString(), outcome: "received", refund: "none", settled: false, acks: 1 };
        this.statements.push(row);
        return ok({ id, received_at: row.received_at, duplicate: false, outcome: "received", refund: "none" });
      }
      if (path === "rpc/withdrawal_settle") {
        const a = JSON.parse(String(init.body)), row = this.statements.find((r) => r.id === a.p_id);
        if (!row || row.settled) return ok(false);
        Object.assign(row, { settled: true, outcome: a.p_outcome, subscription: a.p_subscription, within: a.p_within, waiver: a.p_waiver, consent: a.p_consent, refund: a.p_refund, refund_ref: a.p_refund_ref, sandbox: a.p_sandbox });
        return ok(true);
      }
      if (path === "entitlements" && method === "GET") {
        const q = url.searchParams;
        expect(q.get("source")).toBe("eq.stripe");
        expect(q.get("revoked_at")).toBe("is.null");
        return ok(this.entitlements.filter((r) => `eq.${r.user_id}` === q.get("user_id") && r.source === "stripe" && !r.revoked_at).map((r) => ({ payment_ref: r.payment_ref })));
      }
    }
    throw new Error("unexpected fetch " + method + " " + input);
  };

  /** A subscription the app made, started `days` ago, with the consent metadata the checkout records (or none). */
  sub(id: string, days: number, { consent = true, status = "active", invoice = "in_test_000001" } = {}) {
    const metadata: Row = { app: "trial-run", pass: "learner", market: "de" };
    if (consent) Object.assign(metadata, { consent: "eu:2026-12-sub-draft", consent_at: "2027-04-01T10:00:00.000Z" });
    this.subs.set(id, { id, object: "subscription", status, start_date: at(days), metadata, latest_invoice: invoice });
    this.invoicePayments[invoice] = [{ id: "inpay_1", status: "paid", payment: { type: "payment_intent", payment_intent: "pi_test_000001" } }];
  }
  session(id: string, sub: string, meta: Row = {}) { this.sessions.set(id, { id, object: "checkout.session", subscription: sub, metadata: { app: "trial-run", pass: "learner", market: "de", ...meta } }); }
}

let fake: Fake;
const env = (over: Partial<Env> = {}): Env => ({
  STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
  SUPABASE_URL: "https://demo.supabase.co", SITE_URL: "https://rossfarrow83.github.io/My-pup/", ALLOWED_ORIGINS: ORIGIN, WITHDRAWAL: "on", ...over
});
const deps = (): Deps => ({ fetch: fake.fetch, now: () => NOW, partners: NO_PARTNER_CODES });
const SESSION = "cs_test_withdraw00000001";
const body = (over: Record<string, unknown> = {}) => ({ name: "Anna Müller", email: "Anna@Example.test", pass: "learner", locale: "de", requestId: "wd-12345678", ...over });
function post(b: unknown, { origin = ORIGIN as string | null, token = "", path = "/withdraw" } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://pay.example.workers.dev${path}`, { method: "POST", headers, body: typeof b === "string" ? b : JSON.stringify(b) });
}
const send = async (b: unknown, opts: Parameters<typeof post>[1] = {}, e: Env = env()) => { const r = await handle(post(b, opts), e, deps()); return { status: r.status, data: (await r.json()) as Record<string, any> }; };

beforeEach(() => { fake = new Fake(); });

describe("the route", () => {
  it("does not exist unless WITHDRAWAL is on", async () => {
    for (const w of [undefined, "off", "yes"]) {
      const r = await send(body(), {}, env({ WITHDRAWAL: w }));
      expect(r.status).toBe(404);
    }
    expect(fake.calls).toEqual([]);
  });
  it("answers only the app's origins, POST only, and needs the Worker configured", async () => {
    expect((await send(body(), { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(body(), { origin: null })).status).toBe(403);
    const g = await handle(new Request("https://pay.example.workers.dev/withdraw", { headers: { Origin: ORIGIN } }), env(), deps());
    expect(g.status).toBe(405);
    expect((await send(body(), {}, env({ SUPABASE_SERVICE_ROLE_KEY: "" }))).status).toBe(503);
    expect(fake.statements).toEqual([]);
  });
  it("is rate limited with the code limiter", async () => {
    const e = env({ CODE_LIMITER: { limit: async () => ({ success: false }) } });
    const r = await send(body(), {}, e);
    expect(r.status).toBe(429);
    expect(fake.statements).toEqual([]);
  });
});

describe("checking the statement", () => {
  it("names each wrong field and records nothing", async () => {
    const r = await send({ name: "", email: "nope", pass: "lifetime", requestId: "x" });
    expect(r.status).toBe(400);
    expect(r.data.fields).toEqual(["requestId", "name", "email", "pass"]);
    expect(fake.statements).toEqual([]);
  });
  it("refuses names that could carry a message or a link", () => {
    for (const name of ["<b>Hi</b>", "Win at example.test/prize", "Call 0800 000 000", "a@b", "   ", "-"]) expect(validStatement({ ...body(), name }).ok, name).toBe(false);
    for (const name of ["Siân O'Neill-Jones", "J. R. R. Tolkien", "Zoë Ångström", "李小龍", "Gruffydd ap Llywelyn"]) expect(validStatement({ ...body(), name }).ok, name).toBe(true);
  });
  it("cleans what it keeps: one space between words, the address in lower case, an unknown language as English", () => {
    const v = validStatement({ ...body(), name: "  Anna   Müller ", locale: "Deutsch", ref: "not-a-session" });
    expect(v.ok && v.s).toMatchObject({ name: "Anna Müller", email: "anna@example.test", locale: "en", ref: null });
  });
  it("too large a body is refused", async () => {
    expect((await send(JSON.stringify({ ...body(), name: "a".repeat(9000) }))).status).toBe(413);
  });
});

describe("a statement from someone who is not signed in", () => {
  it("with no subscription on the device: recorded, nothing ended in Stripe, left for a person", async () => {
    const r = await send(body());
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ ok: true, outcome: "not_found", refund: "none", matched: null, receivedAt: NOW.toISOString(), duplicate: false });
    expect(r.data.reference).toMatch(/^W-[0-9A-F]{8}$/);
    expect(r.data.reference).toBe(reference(r.data.id));
    expect(fake.statements).toHaveLength(1);
    expect(fake.statements[0]).toMatchObject({ name: "Anna Müller", email: "anna@example.test", pass: "learner", locale: "de", signed_in: false, checkout_session: null, settled: true, outcome: "not_found" });
    expect(fake.calls.filter((c) => c.includes("api.stripe.com"))).toEqual([]);
  });
  it("an email address alone never ends anyone's subscription", async () => {
    fake.sub("sub_1AnnaTest01", 3);
    fake.entitlements.push({ user_id: ALICE, source: "stripe", payment_ref: "sub_1AnnaTest01" });
    const r = await send(body({ email: "alice@example.test" }));
    expect(r.data.outcome).toBe("not_found");
    expect(fake.deleted).toEqual([]);
  });
  it("with the subscription bought on this device, within 14 days: cancelled at once; refunds off, so marked for review", async () => {
    fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01");
    const r = await send(body({ ref: SESSION }));
    expect(r.data).toMatchObject({ outcome: "cancelled", refund: "review", matched: "device" });
    expect(fake.deleted).toEqual(["sub_1AnnaTest01"]);
    expect(fake.refunds).toEqual([]);
    expect(fake.statements[0]).toMatchObject({ checkout_session: SESSION, subscription: "sub_1AnnaTest01", within: true, waiver: true, consent: "eu:2026-12-sub-draft", refund: "review", sandbox: true });
  });
  it("on the last day of the 14 days it still counts", async () => {
    fake.sub("sub_1AnnaTest01", WITHDRAWAL_DAYS); fake.session(SESSION, "sub_1AnnaTest01");
    expect((await send(body({ ref: SESSION }))).data.outcome).toBe("cancelled");
  });
  it("after 14 days: treated as ordinary cancelling at the end of the month paid for", async () => {
    fake.sub("sub_1AnnaTest01", WITHDRAWAL_DAYS + 1); fake.session(SESSION, "sub_1AnnaTest01");
    const r = await send(body({ ref: SESSION }), {}, env({ WITHDRAWAL_REFUND: "full" }));
    expect(r.data).toMatchObject({ outcome: "cancel_at_period_end", refund: "none" });
    expect(fake.deleted).toEqual([]);
    expect(fake.updated).toHaveLength(1);
    expect(fake.updated[0].params.get("cancel_at_period_end")).toBe("true");
    expect(fake.updated[0].key).toBe(`withdraw-${r.data.id}`);
    expect(fake.refunds).toEqual([]);
    expect(fake.statements[0].within).toBe(false);
  });
  it("a subscription that already ended: nothing to do", async () => {
    fake.sub("sub_1AnnaTest01", 2, { status: "canceled" }); fake.session(SESSION, "sub_1AnnaTest01");
    const r = await send(body({ ref: SESSION }));
    expect(r.data).toMatchObject({ outcome: "already_ended", refund: "none" });
    expect(fake.deleted).toEqual([]);
  });
  it("a session that is not ours, a gift, or unknown to Stripe: not matched", async () => {
    fake.sub("sub_1AnnaTest01", 2);
    for (const meta of [{ app: "someone-else" }, { kind: "gift" }]) {
      fake = Object.assign(new Fake(), {}); fake.sub("sub_1AnnaTest01", 2); fake.session(SESSION, "sub_1AnnaTest01", meta);
      expect((await send(body({ ref: SESSION }))).data.outcome).toBe("not_found");
      expect(fake.deleted).toEqual([]);
    }
    fake = new Fake();
    expect((await send(body({ ref: SESSION }))).data.outcome).toBe("not_found");
  });
  it("Stripe failing: the statement is still recorded, and marked for a person", async () => {
    fake.sub("sub_1AnnaTest01", 2); fake.session(SESSION, "sub_1AnnaTest01"); fake.failStripe = true;
    const r = await send(body({ ref: SESSION }));
    expect(r.status).toBe(200);
    expect(r.data.outcome).toBe("cancel_failed");
    expect(fake.statements[0]).toMatchObject({ settled: true, outcome: "cancel_failed" });
  });
  it("the database down: nothing claimed, the app is told to try again", async () => {
    fake.failDb = true;
    const r = await send(body());
    expect(r.status).toBe(502);
    expect(r.data.error).toBe("server");
  });
});

describe("a statement from someone signed in", () => {
  it("their own website plan is found through the account", async () => {
    fake.sub("sub_1AliceTest01", 5);
    fake.entitlements.push({ user_id: ALICE, source: "stripe", payment_ref: "sub_1AliceTest01" }, { user_id: "22222222-2222-4222-8222-222222222222", source: "stripe", payment_ref: "sub_1OtherTest01" });
    const r = await send(body(), { token: "good-token" });
    expect(r.data).toMatchObject({ outcome: "cancelled", matched: "account" });
    expect(fake.deleted).toEqual(["sub_1AliceTest01"]);
    expect(fake.statements[0].signed_in).toBe(true);
  });
  it("a token that is not valid counts as signed out", async () => {
    fake.sub("sub_1AliceTest01", 5);
    fake.entitlements.push({ user_id: ALICE, source: "stripe", payment_ref: "sub_1AliceTest01" });
    const r = await send(body(), { token: "forged" });
    expect(r.data.outcome).toBe("not_found");
    expect(fake.statements[0].signed_in).toBe(false);
  });
});

describe("repeats", () => {
  it("the same request twice: one statement, one cancellation, the same answer", async () => {
    fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01");
    const a = await send(body({ ref: SESSION }));
    const b = await send(body({ ref: SESSION, name: "Someone Else" }));
    expect(fake.statements).toHaveLength(1);
    expect(fake.deleted).toEqual(["sub_1AnnaTest01"]);
    expect(b.data).toMatchObject({ id: a.data.id, reference: a.data.reference, receivedAt: a.data.receivedAt, outcome: "cancelled", duplicate: true });
    expect(fake.statements[0].name).toBe("Anna Müller");
  });
  it("a retry after a crash before settling carries on", async () => {
    fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01");
    fake.statements.push({ id: "aaaaaaaa-bbbb-4ccc-8ddd-999999999999", request_id: "wd-12345678", received_at: NOW.toISOString(), outcome: "received", refund: "none", settled: false });
    const r = await send(body({ ref: SESSION }));
    expect(r.data).toMatchObject({ outcome: "cancelled", duplicate: true, id: "aaaaaaaa-bbbb-4ccc-8ddd-999999999999" });
    expect(fake.statements).toHaveLength(1);
  });
});

describe("refunds, only as configured (DRAFT FOR LEGAL REVIEW, P174)", () => {
  it("the setting: off unless full or no_waiver", () => {
    expect([undefined, "", "on", "yes", "FULL"].map(refundMode)).toEqual(["off", "off", "off", "off", "off"]);
    expect(refundMode("full")).toBe("full");
    expect(refundMode("no_waiver")).toBe("no_waiver");
  });
  it("full: the latest paid invoice is refunded in full, once", async () => {
    fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01");
    const r = await send(body({ ref: SESSION }), {}, env({ WITHDRAWAL_REFUND: "full" }));
    expect(r.data).toMatchObject({ outcome: "cancelled", refund: "refunded" });
    expect(fake.refunds).toHaveLength(1);
    expect(fake.refunds[0].params.get("payment_intent")).toBe("pi_test_000001");
    expect(fake.refunds[0].params.get("amount")).toBeNull();
    expect(fake.refunds[0].params.get("reason")).toBe("requested_by_customer");
    expect(fake.refunds[0].key).toBe(`withdraw-refund-${r.data.id}`);
    expect(fake.statements[0]).toMatchObject({ refund: "refunded", refund_ref: "re_1TestRefund01" });
  });
  it("no_waiver: refunds only when the checkout recorded no consent to start at once", async () => {
    fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01");
    expect((await send(body({ ref: SESSION }), {}, env({ WITHDRAWAL_REFUND: "no_waiver" }))).data.refund).toBe("review");
    fake = new Fake(); fake.sub("sub_1AnnaTest01", 3, { consent: false }); fake.session(SESSION, "sub_1AnnaTest01");
    const r = await send(body({ ref: SESSION }), {}, env({ WITHDRAWAL_REFUND: "no_waiver" }));
    expect(r.data.refund).toBe("refunded");
    expect(fake.statements[0].waiver).toBe(false);
  });
  it("no paid invoice to refund: refund_failed, for a person", async () => {
    fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01"); fake.invoicePayments = {};
    expect((await send(body({ ref: SESSION }), {}, env({ WITHDRAWAL_REFUND: "full" }))).data.refund).toBe("refund_failed");
  });
  it("never a refund when nothing was cancelled", async () => {
    const r = await send(body(), {}, env({ WITHDRAWAL_REFUND: "full" }));
    expect(r.data.refund).toBe("none");
    expect(fake.refunds).toEqual([]);
  });
});

describe("logs", () => {
  it("never hold the name, the address or an id", async () => {
    const lines: string[] = [];
    const orig = console.log;
    console.log = (...a: unknown[]) => { lines.push(a.join(" ")); };
    try { fake.sub("sub_1AnnaTest01", 3); fake.session(SESSION, "sub_1AnnaTest01"); await send(body({ ref: SESSION })); } finally { console.log = orig; }
    const all = lines.join("\n");
    expect(all).toContain("\"event\":\"withdrawal\"");
    for (const s of ["Anna", "example.test", "sub_1", "cs_test", "W-", "aaaaaaaa"]) expect(all).not.toContain(s);
  });
});
