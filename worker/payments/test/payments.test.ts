import { beforeEach, describe, expect, it, vi } from "vitest";
import { handle, type Deps, type Env } from "../src/index";
import { databasePartnerCodes, NO_PARTNER_CODES, type PartnerCodes } from "../src/codes";
import { formEncode, hmacHex, verifyStripeSignature } from "../src/stripe";
import { priceFor, giftPrice, GIFTS, MARKETS, PRICE_TEST, PRODUCTS } from "../src/prices";
import { passOf, rcAction } from "../src/revenuecat";
import pkg from "../package.json";

/* Stripe and Supabase are both replaced by one fake fetch: no network and no keys. The fake keeps an in-memory
   entitlements table that understands the few PostgREST filters the Worker uses, so the tests check what ends up
   stored, not just which URLs were called. */

const ORIGIN = "https://rossfarrow83.github.io";
const ALICE = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2027-04-20T10:00:00Z");

interface Row { [k: string]: any }
class Fake {
  rows: Row[] = [];
  events = new Set<string>();
  sessions = new Map<string, Row>();
  created: { params: URLSearchParams; key: string | null }[] = [];
  portals: URLSearchParams[] = [];
  promos: Record<string, Row> = {};
  tokens: Record<string, string> = { "good-token": ALICE };
  calls: { method: string; url: string; headers: Record<string, string> }[] = [];
  failDb = false;
  n = 0;
  /* Database functions (POST /rest/v1/rpc/<name>), answered by the test; every call is kept. */
  rpcs: Record<string, (args: Record<string, any>) => unknown> = {};
  rpcCalls: { name: string; args: Record<string, any> }[] = [];

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input), method = (init.method || "GET").toUpperCase();
    const headers = Object.fromEntries(Object.entries((init.headers || {}) as Record<string, string>));
    this.calls.push({ method, url: input, headers });
    const ok = (body: unknown, status = 200) => new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.hostname === "api.stripe.com") {
      expect(headers.Authorization).toBe("Bearer sk_test_x");
      const p = url.pathname.replace("/v1/", "");
      if (p === "checkout/sessions" && method === "POST") {
        const params = new URLSearchParams(String(init.body));
        const key = headers["Idempotency-Key"] || null;
        const again = this.created.findIndex((c) => c.key && c.key === key);
        const id = again >= 0 ? `cs_test_session${String(again).padStart(6, "0")}` : `cs_test_session${String(this.created.length).padStart(6, "0")}`;
        if (again < 0) this.created.push({ params, key });
        return ok({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
      }
      if (p.startsWith("checkout/sessions/") && method === "GET") {
        const s = this.sessions.get(p.split("/")[2]);
        return s ? ok(s) : ok({ error: { type: "invalid_request_error", code: "resource_missing" } }, 404);
      }
      if (p === "billing_portal/sessions" && method === "POST") {
        const params = new URLSearchParams(String(init.body));
        this.portals.push(params);
        return ok({ id: "bps_1", url: "https://billing.stripe.com/p/session/test_1" });
      }
      if (p === "promotion_codes") {
        const promo = this.promos[url.searchParams.get("code") || ""];
        return ok({ data: promo ? [promo] : [] });
      }
      return ok({ error: { type: "api_error" } }, 500);
    }
    if (url.hostname === "demo.supabase.co") {
      expect(headers.apikey).toBe("service-role-secret");
      if (url.pathname === "/auth/v1/user") {
        const id = this.tokens[(headers.Authorization || "").replace("Bearer ", "")];
        return id ? ok({ id }) : ok({ msg: "bad jwt" }, 401);
      }
      if (this.failDb) return ok({ message: "down" }, 503);
      expect(headers.Authorization).toBe("Bearer service-role-secret");
      const table = url.pathname.replace("/rest/v1/", "");
      if (table.startsWith("rpc/")) {
        const name = table.slice(4), args = JSON.parse(String(init.body || "{}"));
        this.rpcCalls.push({ name, args });
        if (!this.rpcs[name]) return ok({ code: "PGRST202", message: "not found" }, 404);
        return ok(this.rpcs[name](args) ?? null);
      }
      const q = new URLSearchParams(url.search);
      const match = (r: Row) => [...q.entries()].every(([k, v]) => {
        if (k === "on_conflict" || k === "select") return true;
        if (v === "is.null") return r[k] == null;
        if (v.startsWith("eq.")) return String(r[k]) === v.slice(3);
        if (v.startsWith("neq.")) return String(r[k]) !== v.slice(4);
        if (v.startsWith("in.(")) return v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).includes(r[k]);
        throw new Error("filter " + k + "=" + v);
      });
      if (table === "payment_events") {
        if (method === "GET") return ok([...this.events].filter((id) => id === q.get("id")!.slice(3)).map((id) => ({ id })));
        for (const e of JSON.parse(String(init.body))) this.events.add(e.id);
        return ok(null, 201);
      }
      if (table === "entitlements" && method === "POST") {
        expect(headers.Prefer).toContain("resolution=ignore-duplicates");
        for (const r of JSON.parse(String(init.body))) if (!this.rows.some((x) => x.source === r.source && x.source_ref === r.source_ref)) this.rows.push({ revoked_at: null, ...r });
        return ok(null, 201);
      }
      if (table === "entitlements" && method === "PATCH") {
        const changed = this.rows.filter(match);
        for (const r of changed) Object.assign(r, JSON.parse(String(init.body)));
        return ok(changed);
      }
    }
    throw new Error("unexpected fetch " + method + " " + input);
  };
}

let fake: Fake;
const env = (over: Partial<Env> = {}): Env => ({
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
  REVENUECAT_WEBHOOK_AUTH: "Bearer rc-hook-secret",
  SUPABASE_URL: "https://demo.supabase.co",
  SITE_URL: "https://rossfarrow83.github.io/My-pup/",
  ALLOWED_ORIGINS: "https://rossfarrow83.github.io,http://localhost:5173",
  PRICE_TEST: "off",
  ...over
});
const deps = (over: Partial<Deps> = {}): Deps => ({ fetch: fake.fetch, now: () => NOW, partners: NO_PARTNER_CODES, ...over });
const call = (req: Request, e: Env = env(), d: Deps = deps()) => handle(req, e, d);

function post(path: string, body: unknown, { origin = ORIGIN as string | null, token = "" } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://pay.example.workers.dev${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
}
const get = (path: string, origin = ORIGIN) => new Request(`https://pay.example.workers.dev${path}`, { headers: { Origin: origin } });
const checkoutBody = (over: Record<string, unknown> = {}) => ({ pass: "learner", market: "uk", consent: true, requestId: "req-12345678", ...over });

async function stripeHook(event: Record<string, unknown>, { secret = "whsec_test", at = Math.floor(NOW.getTime() / 1000), tamper = false } = {}) {
  const body = JSON.stringify(event);
  const sig = await hmacHex(secret, `${at}.${body}`);
  return new Request("https://pay.example.workers.dev/webhooks/stripe", { method: "POST", headers: { "Stripe-Signature": `t=${at},v1=${sig}` }, body: tamper ? body.replace("learner", "household") : body });
}
const completed = (over: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
  id: "evt_paid_1", type: "checkout.session.completed", livemode: false,
  data: { object: { id: "cs_test_session000000", mode: "subscription", payment_status: "paid", subscription: "sub_1", payment_intent: null, client_reference_id: null, metadata: { app: "trial-run", pass: "learner", market: "uk", variant: "", user_id: "", ...meta }, ...over } }
});
const rcHook = (event: Record<string, unknown>, auth = "Bearer rc-hook-secret") =>
  new Request("https://pay.example.workers.dev/webhooks/revenuecat", { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({ api_version: "1.0", event }) });

beforeEach(() => { fake = new Fake(); vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("GET /health", () => {
  it("answers {ok, version, configured} to any origin, with no secrets and no calls out", async () => {
    const res = await call(new Request("https://pay.example.workers.dev/health"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await res.json()).toEqual({ ok: true, version: pkg.version, configured: true });
    expect(await (await call(new Request("https://pay.example.workers.dev/health"), env({ STRIPE_SECRET_KEY: "" }))).json()).toEqual({ ok: true, version: pkg.version, configured: false });
    expect(fake.calls.length).toBe(0);
  });
});

describe("prices", () => {
  it("come from www/content/en/prices.json: $6.99 a month, +$3 a month for a second person, one market per country", () => {
    expect(priceFor("uk", "learner", null, false)).toMatchObject({ plan: 699, seat: 0, amount: 699, currency: "usd" });
    expect(priceFor("uk", "household", null, false)).toMatchObject({ plan: 699, seat: 300, amount: 999, currency: "usd" });
    expect(priceFor("de", "learner", null, false)).toMatchObject({ amount: 699, currency: "usd" });
    expect(priceFor("at", "household", null, false)).toMatchObject({ amount: 999 });
    expect(priceFor("ch", "learner", null, false)).toMatchObject({ amount: 699 });
    expect(priceFor("eu-later", "learner", null, false)).toBeNull();
    expect(priceFor("uk", "lifetime", null, false)).toBeNull();
    const countries = MARKETS.filter((m) => m.onSale).map((m) => m.country);
    expect(new Set(countries).size).toBe(countries.length);
    expect(PRODUCTS).toEqual({ plan: "plan_monthly", planWithSeat: "plan_monthly_second_person", seat: "second_person_monthly" });
  });
  it("has no price test variants until the owner picks some; a variant (a stand-in here) replaces the plan's price only when on", () => {
    expect(PRICE_TEST.variants).toEqual([]);
    PRICE_TEST.variants.push({ key: "t", amount: 599 });
    try {
      expect(priceFor("uk", "learner", "t", true)).toMatchObject({ amount: 599, variant: "t" });
      expect(priceFor("uk", "household", "t", true)).toMatchObject({ amount: 899, seat: 300, variant: "t" });
      expect(priceFor("uk", "learner", "t", false)).toMatchObject({ amount: 699, variant: null });
      expect(priceFor("uk", "learner", "zz", true)).toMatchObject({ amount: 699, variant: null });
      expect(priceFor("de", "learner", "t", true)).toMatchObject({ amount: 699, variant: null });
    } finally { PRICE_TEST.variants.length = 0; }
  });
  it("gifts are not on sale until the owner decides (months of the plan, paid once)", () => {
    expect(GIFTS.onSale).toBe(false);
    expect(giftPrice("uk", "learner")).toBeNull();
  });
});

describe("POST /checkout", () => {
  it("creates a monthly subscription Checkout at the market's price, with the waiver and renewal wording", async () => {
    const res = await call(post("/checkout", checkoutBody()));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const body = (await res.json()) as { url: string };
    expect(body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const p = fake.created[0].params;
    expect(p.get("mode")).toBe("subscription");
    expect(p.get("line_items[0][price_data][unit_amount]")).toBe("699");
    expect(p.get("line_items[0][price_data][currency]")).toBe("usd");
    expect(p.get("line_items[0][price_data][recurring][interval]")).toBe("month");
    expect(p.get("line_items[0][price_data][tax_behavior]")).toBe("inclusive");
    expect(p.get("line_items[0][price_data][product_data][metadata][product]")).toBe("plan_monthly");
    expect(p.get("line_items[1][price_data][unit_amount]")).toBeNull();
    expect(p.get("success_url")).toBe("https://rossfarrow83.github.io/My-pup/?checkout={CHECKOUT_SESSION_ID}#paid");
    expect(p.get("cancel_url")).toBe("https://rossfarrow83.github.io/My-pup/?checkout=cancelled#paywall");
    expect(p.get("custom_text[submit][message]")).toMatch(/lose your 14-day right to cancel.*cancel the subscription at any time.*\$6\.99 a month\. It renews automatically every month until you cancel/);
    expect(p.get("subscription_data[description]")).toMatch(/^Monthly plan\. .*lose your 14-day right to cancel/);
    expect(p.get("metadata[consent]")).toBe("uk:2026-12-sub-draft");
    expect(p.get("metadata[consent_at]")).toBe(NOW.toISOString());
    expect(p.get("subscription_data[metadata][pass]")).toBe("learner");
    expect(p.get("allow_promotion_codes")).toBe("true");
    expect(p.get("client_reference_id")).toBeNull();
    expect(fake.created[0].key).toBe("checkout-req-12345678");
    /* A subscription Checkout takes no one-off payment settings. */
    expect([...p.keys()].some((k) => /payment_intent_data|submit_type/.test(k))).toBe(false);
  });
  it("adds the second-person seat as its own monthly line, and uses the EU wording and German page for Germany and Austria", async () => {
    await call(post("/checkout", checkoutBody({ market: "de", pass: "household", requestId: "req-de-000001" })));
    const p = fake.created[0].params;
    expect(p.get("line_items[0][price_data][unit_amount]")).toBe("699");
    expect(p.get("line_items[1][price_data][unit_amount]")).toBe("300");
    expect(p.get("line_items[1][price_data][recurring][interval]")).toBe("month");
    expect(p.get("line_items[1][price_data][product_data][metadata][product]")).toBe("second_person_monthly");
    expect(p.get("custom_text[submit][message]")).toMatch(/right of withdrawal.*\$9\.99 a month/);
    expect(p.get("locale")).toBe("de");
  });
  it("attaches the purchase to a signed-in account checked with Supabase", async () => {
    await call(post("/checkout", checkoutBody(), { token: "good-token" }));
    const p = fake.created[0].params;
    expect(p.get("client_reference_id")).toBe(ALICE);
    expect(p.get("metadata[user_id]")).toBe(ALICE);
    await call(post("/checkout", checkoutBody({ requestId: "req-other-0001" }), { token: "forged" }));
    expect(fake.created[1].params.get("client_reference_id")).toBeNull();
  });
  it("refuses without the consent tick, for unknown passes, and where passes are not on sale", async () => {
    expect((await call(post("/checkout", checkoutBody({ consent: false })))).status).toBe(400);
    expect(await (await call(post("/checkout", checkoutBody({ consent: "yes" })))).json()).toEqual({ error: "consent_required" });
    expect(await (await call(post("/checkout", checkoutBody({ pass: "lifetime" })))).json()).toEqual({ error: "bad_request" });
    expect(await (await call(post("/checkout", checkoutBody({ market: "eu-later" })))).json()).toEqual({ error: "not_on_sale" });
    expect(await (await call(post("/checkout", checkoutBody({ requestId: "x" })))).json()).toEqual({ error: "bad_request" });
    expect(fake.created.length).toBe(0);
  });
  it("is idempotent: a double tap with the same request id makes one session", async () => {
    const a = (await (await call(post("/checkout", checkoutBody()))).json()) as { id: string };
    const b = (await (await call(post("/checkout", checkoutBody()))).json()) as { id: string };
    expect(a.id).toBe(b.id);
    expect(fake.created.length).toBe(1);
  });
  it("charges a price test variant (a stand-in) only when PRICE_TEST is on", async () => {
    PRICE_TEST.variants.push({ key: "t", amount: 599 });
    try {
      await call(post("/checkout", checkoutBody({ variant: "t" })));
      expect(fake.created[0].params.get("line_items[0][price_data][unit_amount]")).toBe("699");
      await call(post("/checkout", checkoutBody({ variant: "t", requestId: "req-variant-01" })), env({ PRICE_TEST: "on" }));
      expect(fake.created[1].params.get("line_items[0][price_data][unit_amount]")).toBe("599");
      expect(fake.created[1].params.get("metadata[variant]")).toBe("t");
    } finally { PRICE_TEST.variants.length = 0; }
  });
  it("applies a pilot code (Stripe promotion code) and refuses an unknown one", async () => {
    fake.promos.PILOT50 = { id: "promo_123", active: true, coupon: { percent_off: 50 } };
    await call(post("/checkout", checkoutBody({ code: " pilot50 " })));
    const p = fake.created[0].params;
    expect(p.get("discounts[0][promotion_code]")).toBe("promo_123");
    expect(p.get("allow_promotion_codes")).toBeNull();
    const bad = await call(post("/checkout", checkoutBody({ code: "NOPE1", requestId: "req-nope-0001" })));
    expect(bad.status).toBe(400);
    expect(fake.created.length).toBe(1);
  });
  it("only answers allowed browser origins, and says when it is not set up", async () => {
    expect((await call(post("/checkout", checkoutBody(), { origin: "https://evil.example" }))).status).toBe(403);
    expect((await call(post("/checkout", checkoutBody(), { origin: null }))).status).toBe(403);
    const pre = await call(new Request("https://pay.example.workers.dev/checkout", { method: "OPTIONS", headers: { Origin: ORIGIN } }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
    expect((await call(post("/checkout", checkoutBody()), env({ STRIPE_SECRET_KEY: "" }))).status).toBe(503);
    expect((await call(get("/checkout"))).status).toBe(405);
    expect((await call(get("/nothing"))).status).toBe(404);
  });
});

describe("GET /session", () => {
  const session = (over: Record<string, unknown> = {}) => ({ id: "cs_test_abcdefghijkl", status: "complete", payment_status: "paid", metadata: { app: "trial-run", pass: "household", market: "uk" }, subscription: { id: "sub_1", status: "active", cancel_at_period_end: false }, customer: "cus_1", customer_details: { email: "a@example.com" }, ...over });
  it("confirms a live subscription without returning personal details", async () => {
    fake.sessions.set("cs_test_abcdefghijkl", session());
    const body = await (await call(get("/session?id=cs_test_abcdefghijkl"))).json();
    expect(body).toEqual({ paid: true, refunded: false, ended: false, renews: true, pass: "household", market: "uk" });
    fake.sessions.set("cs_test_abcdefghijkl", session({ subscription: { id: "sub_1", status: "past_due", cancel_at_period_end: true } }));
    expect(await (await call(get("/session?id=cs_test_abcdefghijkl"))).json()).toMatchObject({ paid: true, ended: false, renews: false });
  });
  it("says an ended subscription is no longer active, and hides sessions from other apps", async () => {
    fake.sessions.set("cs_test_abcdefghijkl", session({ subscription: { id: "sub_1", status: "canceled" } }));
    expect(await (await call(get("/session?id=cs_test_abcdefghijkl"))).json()).toMatchObject({ paid: false, refunded: true, ended: true });
    fake.sessions.set("cs_test_otherappxyz", session({ id: "cs_test_otherappxyz", metadata: { pass: "learner" } }));
    expect((await call(get("/session?id=cs_test_otherappxyz"))).status).toBe(404);
    expect((await call(get("/session?id=cs_test_missingmissing"))).status).toBe(404);
    expect((await call(get("/session?id=../../charges"))).status).toBe(400);
    expect(fake.calls.find((c) => c.url.includes("checkout/sessions/cs_test_abcdefghijkl"))!.url).toContain("expand%5B0%5D=subscription");
  });
});

describe("POST /portal", () => {
  it("opens Stripe's billing page for the subscription's customer, coming back to Me", async () => {
    fake.sessions.set("cs_test_abcdefghijkl", { id: "cs_test_abcdefghijkl", customer: "cus_1", metadata: { app: "trial-run", pass: "learner" } });
    const res = await call(post("/portal", { ref: "cs_test_abcdefghijkl" }));
    expect(await res.json()).toEqual({ url: "https://billing.stripe.com/p/session/test_1" });
    expect(fake.portals[0].get("customer")).toBe("cus_1");
    expect(fake.portals[0].get("return_url")).toBe("https://rossfarrow83.github.io/My-pup/#me");
  });
  it("refuses bad refs, other apps' sessions, gifts and other origins", async () => {
    expect((await call(post("/portal", { ref: "nope" }))).status).toBe(400);
    fake.sessions.set("cs_test_otherappxyz", { id: "cs_test_otherappxyz", customer: "cus_2", metadata: { pass: "learner" } });
    expect((await call(post("/portal", { ref: "cs_test_otherappxyz" }))).status).toBe(404);
    fake.sessions.set("cs_test_giftgiftgift", { id: "cs_test_giftgiftgift", customer: "cus_3", metadata: { app: "trial-run", kind: "gift", pass: "learner" } });
    expect((await call(post("/portal", { ref: "cs_test_giftgiftgift" }))).status).toBe(404);
    expect((await call(post("/portal", { ref: "cs_test_abcdefghijkl" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect(fake.portals.length).toBe(0);
  });
});

describe("codes", () => {
  it("POST /code checks a pilot code and says what it gives", async () => {
    fake.promos.PILOT50 = { id: "promo_123", active: true, coupon: { percent_off: 50 } };
    expect(await (await call(post("/code", { code: "pilot50" }))).json()).toMatchObject({ ok: true, kind: "discount", percentOff: 50 });
    const res = await call(post("/code", { code: "unknown" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, error: "unknown_code" });
  });
  it("with the CODE_LIMITER binding, code checks, redemptions and checkouts are limited per address", async () => {
    fake.promos.PILOT50 = { id: "promo_123", active: true, coupon: { percent_off: 50 } };
    const keys: string[] = [];
    const limited = env({ CODE_LIMITER: { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: false }; } } });
    for (const path of ["/code", "/redeem", "/checkout"]) {
      const req = post(path, { code: "pilot50" });
      req.headers.set("CF-Connecting-IP", "203.0.113.9");
      const res = await call(req, limited);
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ ok: false, error: "too_many_requests" });
    }
    expect(fake.calls.length).toBe(0);
    expect(keys).toEqual(["203.0.113.9", "203.0.113.9", "203.0.113.9"]);
    const allowed = env({ CODE_LIMITER: { limit: async () => ({ success: true }) } });
    expect((await call(post("/code", { code: "pilot50" }), allowed)).status).toBe(200);
  });
  it("an expired promotion code is not accepted", async () => {
    fake.promos.OLD = { id: "promo_old", active: true, expires_at: Math.floor(NOW.getTime() / 1000) - 60, coupon: { percent_off: 50 } };
    expect((await call(post("/code", { code: "OLD" }))).status).toBe(404);
  });
  it("partner codes go through the PartnerCodes interface; free passes need sign-in and are granted once", async () => {
    const used = new Set<string>();
    const partners: PartnerCodes = {
      async find(code) { return code === "RESCUE-FREE" ? { code, partnerId: "p1", kind: "free_pass", pass: "learner" } : null; },
      async redeem(code) { if (used.has(code)) return false; used.add(code); return true; }
    };
    const d = deps({ partners });
    expect(await (await call(post("/code", { code: "rescue-free" }), env(), d)).json()).toMatchObject({ ok: true, kind: "free_pass", pass: "learner" });
    expect((await call(post("/redeem", { code: "RESCUE-FREE" }), env(), d)).status).toBe(401);
    expect(await (await call(post("/redeem", { code: "RESCUE-FREE" }, { token: "good-token" }), env(), d)).json()).toEqual({ ok: true, pass: "learner" });
    expect(fake.rows).toEqual([expect.objectContaining({ user_id: ALICE, pass: "learner", source: "partner" })]);
    expect((await call(post("/redeem", { code: "RESCUE-FREE" }, { token: "good-token" }), env(), d)).status).toBe(409);
    expect((await call(post("/checkout", checkoutBody({ code: "RESCUE-FREE" })), env(), d)).status).toBe(400);
  });
  it("without a partner portal there are no partner codes", async () => {
    expect((await call(post("/redeem", { code: "ANYTHING" }, { token: "good-token" }))).status).toBe(404);
  });
});

describe("Stripe webhook", () => {
  it("rejects a missing, wrong, tampered or stale signature", async () => {
    const ev = completed();
    expect((await call(new Request("https://pay.example.workers.dev/webhooks/stripe", { method: "POST", body: JSON.stringify(ev) }))).status).toBe(400);
    expect((await call(await stripeHook(ev, { secret: "whsec_wrong" }))).status).toBe(400);
    expect((await call(await stripeHook(ev, { tamper: true }))).status).toBe(400);
    expect((await call(await stripeHook(ev, { at: Math.floor(NOW.getTime() / 1000) - 3600 }))).status).toBe(400);
    expect(fake.rows.length).toBe(0);
  });
  it("a completed subscription Checkout writes one entitlement, found again by the subscription id; repeats change nothing", async () => {
    const ev = completed({}, { user_id: ALICE });
    expect((await call(await stripeHook(ev))).status).toBe(200);
    expect(fake.rows).toEqual([expect.objectContaining({ user_id: ALICE, pass: "learner", source: "stripe", source_ref: "cs_test_session000000", payment_ref: "sub_1", claim_ref: "cs_test_session000000", market: "uk", sandbox: true, revoked_at: null })]);
    const again = await call(await stripeHook(ev));
    expect(await again.json()).toEqual({ received: true, duplicate: true });
    await call(await stripeHook({ ...ev, id: "evt_paid_2", type: "checkout.session.async_payment_succeeded" }));
    expect(fake.rows.length).toBe(1);
    expect(fake.rows[0].revoked_at).toBeNull();
  });
  it("an anonymous purchase is stored without an account, ready to be claimed", async () => {
    await call(await stripeHook(completed()));
    expect(fake.rows[0].user_id).toBeNull();
    expect((await call(post("/claim", { refs: ["cs_test_session000000"] }))).status).toBe(401);
    const res = await call(post("/claim", { refs: ["cs_test_session000000", "not a ref", "$RCAnonymousID:abcdef123456"] }, { token: "good-token" }));
    expect(await res.json()).toEqual({ ok: true, claimed: 1 });
    expect(fake.rows[0].user_id).toBe(ALICE);
    const other = "22222222-2222-4222-8222-222222222222";
    fake.tokens["bob-token"] = other;
    expect(await (await call(post("/claim", { refs: ["cs_test_session000000"] }, { token: "bob-token" }))).json()).toEqual({ ok: true, claimed: 0 });
    expect(fake.rows[0].user_id).toBe(ALICE);
  });
  it("unpaid sessions, sessions without a subscription, other apps and other events grant nothing", async () => {
    await call(await stripeHook(completed({ payment_status: "unpaid" })));
    await call(await stripeHook({ ...completed({ subscription: null }), id: "evt_nosub" }));
    await call(await stripeHook({ ...completed({}, { app: "other" }), id: "evt_other" }));
    await call(await stripeHook({ id: "evt_x", type: "customer.created", data: { object: {} } }));
    expect(fake.rows.length).toBe(0);
    expect(fake.events.size).toBe(4);
  });
  it("the plan ends when the subscription ends (cancelled and run out, or unpaid); cancelling for the end of the month changes nothing yet", async () => {
    await call(await stripeHook(completed({}, { user_id: ALICE })));
    const sub = (type: string, o: Record<string, unknown>, id: string) => stripeHook({ id, type, data: { object: { id: "sub_1", metadata: { app: "trial-run", pass: "learner" }, ...o } } });
    await call(await sub("customer.subscription.updated", { status: "active", cancel_at_period_end: true }, "evt_cancel_later"));
    expect(fake.rows[0].revoked_at).toBeNull();
    await call(await sub("customer.subscription.updated", { status: "past_due" }, "evt_retrying"));
    expect(fake.rows[0].revoked_at).toBeNull();
    await call(await sub("customer.subscription.deleted", { status: "canceled" }, "evt_ended"));
    expect(fake.rows[0]).toMatchObject({ revoked_at: NOW.toISOString(), revoke_reason: "ended" });
    await call(await stripeHook({ ...completed({}, { user_id: ALICE }), id: "evt_late_paid" }));
    expect(fake.rows.length).toBe(1);
    expect(fake.rows[0].revoked_at).toBe(NOW.toISOString());
    fake.rows.push({ source: "stripe", source_ref: "cs_2", payment_ref: "sub_2", revoked_at: null });
    await call(await stripeHook({ id: "evt_unpaid", type: "customer.subscription.updated", data: { object: { id: "sub_2", status: "unpaid", metadata: { app: "trial-run" } } } }));
    expect(fake.rows[1].revoke_reason).toBe("ended");
    fake.rows.push({ source: "stripe", source_ref: "cs_3", payment_ref: "sub_3", revoked_at: null });
    await call(await stripeHook({ id: "evt_otherapp", type: "customer.subscription.deleted", data: { object: { id: "sub_3", status: "canceled", metadata: { app: "other" } } } }));
    expect(fake.rows[2].revoked_at).toBeNull();
  });
  it("a new Checkout for the same subscription replaces the earlier row", async () => {
    fake.rows.push({ source: "stripe", source_ref: "cs_old", payment_ref: "sub_1", pass: "learner", revoked_at: null });
    await call(await stripeHook(completed({}, { pass: "household", user_id: ALICE })));
    expect(fake.rows.find((r) => r.source_ref === "cs_old")).toMatchObject({ revoke_reason: "ended" });
    expect(fake.rows.find((r) => r.source_ref === "cs_test_session000000")).toMatchObject({ pass: "household", revoked_at: null });
  });
  it("a full refund or a chargeback found by payment intent still revokes (older one-off rows)", async () => {
    fake.rows.push({ source: "stripe", source_ref: "cs_1", payment_ref: "pi_1", revoked_at: null });
    await call(await stripeHook({ id: "evt_partial", type: "charge.refunded", data: { object: { payment_intent: "pi_1", refunded: false, amount_refunded: 500 } } }));
    expect(fake.rows[0].revoked_at).toBeNull();
    await call(await stripeHook({ id: "evt_refund", type: "charge.refunded", data: { object: { payment_intent: "pi_1", refunded: true } } }));
    expect(fake.rows[0]).toMatchObject({ revoked_at: NOW.toISOString(), revoke_reason: "refund" });
    fake.rows.push({ source: "stripe", source_ref: "cs_2", payment_ref: "pi_2", revoked_at: null });
    await call(await stripeHook({ id: "evt_dispute", type: "charge.dispute.created", data: { object: { payment_intent: "pi_2" } } }));
    expect(fake.rows[1].revoke_reason).toBe("chargeback");
  });
  it("answers 500 when the database is down, so Stripe retries, and records nothing", async () => {
    fake.failDb = true;
    expect((await call(await stripeHook(completed()))).status).toBe(500);
    fake.failDb = false;
    expect(fake.events.size).toBe(0);
    expect((await call(await stripeHook(completed()))).status).toBe(200);
    expect(fake.rows.length).toBe(1);
  });
  it("signature helper: accepts any of several v1 signatures", async () => {
    const at = 1_800_000_000, sig = await hmacHex("s", `${at}.body`);
    expect(await verifyStripeSignature(`t=${at},v1=deadbeef,v1=${sig}`, "body", "s", at + 10)).toBe(true);
    expect(await verifyStripeSignature(`t=${at},v0=${sig}`, "body", "s", at)).toBe(false);
    expect(await verifyStripeSignature(null, "body", "s", at)).toBe(false);
  });
});

describe("RevenueCat webhook", () => {
  const purchase = (over: Record<string, unknown> = {}) => ({ id: "rc_evt_1", type: "INITIAL_PURCHASE", app_user_id: ALICE, original_app_user_id: "$RCAnonymousID:abc123def456", aliases: [], product_id: "plan_monthly_second_person", transaction_id: "2000000123", original_transaction_id: "2000000123", store: "APP_STORE", environment: "PRODUCTION", ...over });
  it("needs the shared Authorization value", async () => {
    expect((await call(rcHook(purchase(), "Bearer wrong"))).status).toBe(401);
    expect((await call(rcHook(purchase()), env({ REVENUECAT_WEBHOOK_AUTH: "" }))).status).toBe(401);
    expect(fake.rows.length).toBe(0);
  });
  it("a new App Store or Google Play subscription writes an entitlement for the account, once", async () => {
    await call(rcHook(purchase()));
    await call(rcHook(purchase()));
    await call(rcHook(purchase({ id: "rc_evt_2", product_id: "plan_monthly", transaction_id: "GPA.1234", original_transaction_id: "GPA.1234", store: "PLAY_STORE", environment: "SANDBOX", app_user_id: "$RCAnonymousID:zzz999yyy888", original_app_user_id: "$RCAnonymousID:zzz999yyy888" })));
    expect(fake.rows).toEqual([
      expect.objectContaining({ user_id: ALICE, pass: "household", source: "app_store", source_ref: "2000000123", payment_ref: "2000000123", claim_ref: "$RCAnonymousID:abc123def456", sandbox: false }),
      expect.objectContaining({ user_id: null, pass: "learner", source: "play_store", source_ref: "GPA.1234", payment_ref: "GPA.1234", claim_ref: "$RCAnonymousID:zzz999yyy888", sandbox: true })
    ]);
  });
  it("a renewal (or a move to the other level) replaces the earlier row; turning auto-renew off keeps access; expiry ends it", async () => {
    await call(rcHook(purchase()));
    await call(rcHook(purchase({ id: "rc_evt_renew", type: "RENEWAL", product_id: "plan_monthly", transaction_id: "2000000456" })));
    expect(fake.rows.map((r) => [r.source_ref, r.pass, r.revoke_reason || null])).toEqual([["2000000123", "household", "ended"], ["2000000456", "learner", null]]);
    await call(rcHook(purchase({ id: "rc_evt_off", type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE", transaction_id: "2000000456" })));
    expect(fake.rows[1].revoked_at).toBeNull();
    await call(rcHook(purchase({ id: "rc_evt_exp", type: "EXPIRATION", transaction_id: "2000000456" })));
    expect(fake.rows[1]).toMatchObject({ revoke_reason: "ended", revoked_at: NOW.toISOString() });
  });
  it("a store refund (CANCELLATION for customer support) revokes; other products, stores and event types are ignored", async () => {
    await call(rcHook(purchase()));
    await call(rcHook(purchase({ id: "rc_evt_refund", type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT" })));
    expect(fake.rows[0]).toMatchObject({ revoke_reason: "store_refund" });
    expect(rcAction(purchase({ product_id: "coins_100" }) as any)).toEqual({ kind: "ignore", why: "not_a_pass" });
    expect(rcAction(purchase({ product_id: "learner_pass" }) as any)).toEqual({ kind: "ignore", why: "not_a_pass" });
    expect(rcAction(purchase({ store: "STRIPE" }) as any)).toEqual({ kind: "ignore", why: "other_store" });
    expect(rcAction(purchase({ type: "TEST" }) as any)).toEqual({ kind: "ignore", why: "test" });
    expect(rcAction(purchase({ type: "BILLING_ISSUE" }) as any)).toEqual({ kind: "ignore", why: "event_type" });
    expect(rcAction(purchase({ type: "NON_RENEWING_PURCHASE" }) as any)).toEqual({ kind: "ignore", why: "event_type" });
    expect(passOf("plan_monthly:monthly-base")).toBe("learner");
  });
});

describe("form encoding", () => {
  it("encodes nested objects and arrays the way Stripe expects", () => {
    expect(formEncode({ a: 1, b: { c: "x y" }, d: [{ e: 2 }], f: ["g"], skip: undefined })).toBe("a=1&b%5Bc%5D=x%20y&d%5B0%5D%5Be%5D=2&f%5B0%5D=g");
  });
});

/* ---------- Gifts and partner codes (the referrals flag; supabase/migrations/0033_referrals.sql) ---------- */
describe("gifts (GIFTS = on)", () => {
  const GIFT = "22222222-2222-4222-8222-222222222222";
  const giftEnv = () => env({ GIFTS: "on" });
  const giftBody = (over: Record<string, unknown> = {}) => ({ gift: GIFT, market: "uk", consent: true, requestId: "gift-12345678", ...over });
  beforeEach(() => {
    fake.rpcs.gift_checkout_info = (a) => (a.p_gift === GIFT && a.p_user === ALICE ? { pass: "household" } : null);
    fake.rpcs.gift_mark_paid = () => "paid";
    fake.rpcs.gift_refunded = () => "revoked";
  });
  it("is off unless the Worker's GIFTS setting is on", async () => {
    expect((await call(post("/gift", giftBody(), { token: "good-token" }))).status).toBe(404);
    expect(fake.created.length).toBe(0);
  });
  it("needs sign-in, the tick, and a gift of the buyer's own that is waiting for payment", async () => {
    expect((await call(post("/gift", giftBody()), giftEnv())).status).toBe(401);
    expect((await call(post("/gift", giftBody({ consent: false }), { token: "good-token" }), giftEnv())).status).toBe(400);
    expect((await call(post("/gift", giftBody({ gift: "not-a-uuid" }), { token: "good-token" }), giftEnv())).status).toBe(400);
    expect((await call(post("/gift", giftBody({ gift: "33333333-3333-4333-8333-333333333333" }), { token: "good-token" }), giftEnv())).status).toBe(404);
    expect((await call(post("/gift", giftBody({ market: "eu-later" }), { token: "good-token" }), giftEnv())).status).toBe(400);
    expect((await call(post("/gift", giftBody(), { token: "good-token" }), giftEnv())).status).toBe(400);
    expect(fake.created.length).toBe(0);
  });
  it("is not on sale while prices.json says gifts are paused (the monthly plan)", async () => {
    expect(await (await call(post("/gift", giftBody(), { token: "good-token" }), giftEnv())).json()).toEqual({ error: "not_on_sale" });
    expect(fake.created.length).toBe(0);
  });
  it("once on sale: months of the normal monthly price for the pass the database says, never a price from the browser or a price test", async () => {
    GIFTS.onSale = true;
    let res: Response;
    try { res = await call(post("/gift", giftBody({ pass: "learner", amount: 1, variant: "a" }), { token: "good-token" }), env({ GIFTS: "on", PRICE_TEST: "on" })); } finally { GIFTS.onSale = false; }
    expect(res.status).toBe(200);
    const p = fake.created[0].params;
    const uk = MARKETS.find((m) => m.id === "uk")!;
    expect(p.get("mode")).toBe("payment");
    expect(p.get("line_items[0][price_data][unit_amount]")).toBe(String((uk.plan + uk.seat) * GIFTS.months));
    expect(p.get("line_items[0][price_data][recurring][interval]")).toBeNull();
    expect(p.get("line_items[0][price_data][product_data][name]")).toBe(`Gift: Monthly plan + second person, ${GIFTS.months} months`);
    expect(p.get("metadata[kind]")).toBe("gift");
    expect(p.get("metadata[gift_id]")).toBe(GIFT);
    expect(p.get("metadata[consent]")).toMatch(/^gift:/);
    expect(p.get("success_url")).toBe("https://rossfarrow83.github.io/My-pup/?gift={CHECKOUT_SESSION_ID}#gifts");
    expect(p.get("allow_promotion_codes")).toBeNull();
    expect(p.get("discounts[0][coupon]")).toBeNull();
    expect(fake.created[0].key).toBe("gift-gift-12345678");
    /* The message and the send date never reach Stripe. */
    expect([...p.values()].join(" ")).not.toMatch(/birthday|send_on/i);
  });
  it("a paid gift is marked paid in the database and gives nobody a pass", async () => {
    const ev = completed({ id: "cs_test_gift000000", payment_intent: "pi_gift" }, { kind: "gift", gift_id: GIFT, pass: "household", user_id: ALICE });
    expect((await call(await stripeHook(ev), giftEnv())).status).toBe(200);
    expect(fake.rows.length).toBe(0);
    expect(fake.rpcCalls).toEqual([{ name: "gift_mark_paid", args: { p_gift: GIFT, p_session: "cs_test_gift000000", p_payment: "pi_gift", p_market: "uk", p_sandbox: true } }]);
  });
  it("with GIFTS off, a gift payment is ignored (and never granted as a pass)", async () => {
    const ev = completed({}, { kind: "gift", gift_id: GIFT, pass: "household", user_id: ALICE });
    expect((await call(await stripeHook(ev))).status).toBe(200);
    expect(fake.rows.length).toBe(0);
    expect(fake.rpcCalls.length).toBe(0);
  });
  it("a refund or chargeback of a gift asks the database to revoke its code; a pass refund does not", async () => {
    await call(await stripeHook({ id: "evt_gift_refund", type: "charge.refunded", data: { object: { payment_intent: "pi_gift", refunded: true } } }), giftEnv());
    expect(fake.rpcCalls).toEqual([{ name: "gift_refunded", args: { p_payment: "pi_gift", p_reason: "refund" } }]);
    await call(await stripeHook({ id: "evt_gift_dispute", type: "charge.dispute.created", data: { object: { payment_intent: "pi_gift2" } } }), giftEnv());
    expect(fake.rpcCalls[1]).toEqual({ name: "gift_refunded", args: { p_payment: "pi_gift2", p_reason: "chargeback" } });
    fake.rows.push({ source: "stripe", source_ref: "cs_1", payment_ref: "pi_1", revoked_at: null });
    await call(await stripeHook({ id: "evt_pass_refund", type: "charge.refunded", data: { object: { payment_intent: "pi_1", refunded: true } } }), giftEnv());
    expect(fake.rows[0].revoke_reason).toBe("refund");
    expect(fake.rpcCalls.length).toBe(2);
  });
});

describe("partner codes from the admin console (PARTNER_CODES = on)", () => {
  const CODE = "K7QM-3XRA-PZ2D-HN8W";
  it("are looked up and used in the database, which writes the pass itself (no code in any record here)", async () => {
    const db = { url: "https://demo.supabase.co", key: "service-role-secret", fetch: fake.fetch };
    const used = new Set<string>();
    fake.rpcs.partner_code_lookup = (a) => (a.p_code === CODE ? { id: "pc-1", pass: "learner", expires_at: "2027-12-31T00:00:00Z" } : null);
    fake.rpcs.partner_code_redeem_for = (a) => { if (a.p_code !== CODE) return { ok: false, error: "code_invalid" }; if (used.has(a.p_user)) return { ok: true, already: true }; used.add(a.p_user); return { ok: true, kind: "partner", pass: "learner" }; };
    const d = deps({ partners: databasePartnerCodes(db) });
    expect(await (await call(post("/code", { code: CODE.toLowerCase() }), env(), d)).json()).toMatchObject({ ok: true, kind: "free_pass", pass: "learner" });
    expect(await (await call(post("/redeem", { code: CODE }, { token: "good-token" }), env(), d)).json()).toEqual({ ok: true, pass: "learner" });
    expect(fake.rows.length).toBe(0);
    expect((await call(post("/redeem", { code: CODE }, { token: "good-token" }), env(), d)).status).toBe(409);
    expect((await call(post("/code", { code: "PILOT50" }), env(), d)).status).toBe(404);
    expect(fake.rpcCalls.filter((c) => c.name === "partner_code_lookup").length).toBe(3);
  });
});
