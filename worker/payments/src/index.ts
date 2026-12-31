/* Pawprentice payments Worker. See README.md for set-up.

   The consumer price is a monthly subscription (December 2026): the plan, plus an optional add-on seat for a second
   person (www/content/en/prices.json). On the website one Stripe subscription carries both as two lines.

   From the web app (browser origins in ALLOWED_ORIGINS only):
     POST /checkout  {pass, market, variant?, code?, consent: true, requestId}  -> {url, id}   a Stripe Checkout page (a subscription)
     GET  /session?id=cs_...                                                    -> {paid, refunded, ended, pass, market}
     POST /portal    {ref: cs_...}                                              -> {url}   Stripe's billing page (cancel, change card)
     POST /code      {code, market, pass}                                       -> {ok, kind, percentOff?, amountOff?}
     POST /redeem    {code}                    (signed in)                      -> {ok, pass}   partner free passes
     POST /claim     {refs: [...]}             (signed in)                      -> {ok, claimed}
     POST /gift      {gift, market, consent: true, requestId}  (signed in)      -> {url, id}   a gift (GIFTS = "on"; 0033_referrals.sql)
     POST /withdraw  {name, email, pass, ref?, locale?, requestId}  (signed in or not) -> {ok, reference, receivedAt, outcome, refund}
                     the EU withdrawal function (WITHDRAWAL = "on"; 0056_withdrawal.sql; src/withdrawal.ts)
     GET  /health                                                              -> {ok, version, configured}   admin console Service health
   From Stripe and RevenueCat (no browser):
     POST /webhooks/stripe        Stripe-Signature checked; writes or ends entitlements (subscription started, ended)
     POST /webhooks/revenuecat    Authorization checked; writes or revokes entitlements

   "Signed in" means an Authorization: Bearer <Supabase access token> header, which the Worker checks with Supabase.
   Every key is a Worker secret. Logs never hold names, emails, card details, IP addresses or tokens. */
import { checkoutMessage, consentText, CONSENT_VERSION, GIFT_CONSENT_VERSION, giftCheckoutMessage, giftConsentText, PASS_NAME, renewalText } from "./consent";
import { databasePartnerCodes, findCode, NO_PARTNER_CODES, normaliseCode, validCode, type PartnerCodes } from "./codes";
import { giftPrice, INTERVAL, isPass, PRODUCTS, priceFor } from "./prices";
import { rcAction, type RcEvent } from "./revenuecat";
import { safeEqual, stripe, StripeError, verifyStripeSignature, type Fetch } from "./stripe";
import { claim, eventSeen, grant, isUuid, recordEvent, revoke, rpc, supersede, userFromToken, type Db } from "./supabase";
import { withdraw } from "./withdrawal";
import { withSecurityHeaders } from "../../shared/security-headers";
import { version as VERSION } from "../package.json";

export interface Env {
  /** Secret. Stripe secret key (sk_live_... or sk_test_...). */
  STRIPE_SECRET_KEY: string;
  /** Secret. The signing secret of the Stripe webhook endpoint (whsec_...). */
  STRIPE_WEBHOOK_SECRET: string;
  /** Secret. Supabase service role key: bypasses row-level security, so it must never reach a browser. */
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** Secret. The exact Authorization header value set on the RevenueCat webhook. */
  REVENUECAT_WEBHOOK_AUTH?: string;
  SUPABASE_URL: string;
  SITE_URL: string;
  ALLOWED_ORIGINS: string;
  PRICE_TEST?: string;
  STRIPE_AUTOMATIC_TAX?: string;
  STRIPE_TERMS_CONSENT?: string;
  /** "on": POST /gift and the gift branches of the Stripe webhook (needs 0033_referrals.sql). Off by default. */
  GIFTS?: string;
  /** "on": partner codes issued in the admin console (0033) work in /code and /redeem. Off by default. */
  PARTNER_CODES?: string;
  /** "on": POST /withdraw, the EU withdrawal function (needs 0056_withdrawal.sql). Off by default. */
  WITHDRAWAL?: string;
  /** What /withdraw refunds (DRAFT FOR LEGAL REVIEW, P174): "off" (default: nothing here, a person decides), "full"
      (the latest paid invoice, for a withdrawal in time) or "no_waiver" (the same, only when the checkout recorded no
      consent to start at once). */
  WITHDRAWAL_REFUND?: string;
  /** Optional Cloudflare rate limiting binding (wrangler.toml): limits /code, /redeem and /checkout per IP address, so
      codes cannot be tried in bulk and Stripe's API limits are not used up. */
  CODE_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

export interface Deps { fetch: Fetch; now: () => Date; partners: PartnerCodes }

export const MAX_BODY = 8 * 1024;
export const MAX_WEBHOOK_BODY = 256 * 1024;
/* Money for the wording on Stripe's page: "$6.99". */
const money = (amount: number, currency: string) => { try { return new Intl.NumberFormat("en-GB", { style: "currency", currency: currency.toUpperCase(), currencyDisplay: "narrowSymbol" }).format(amount / 100); } catch { return `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`; } };
/* Subscription states that still give access (past_due: Stripe is retrying a failed payment). */
const LIVE = ["active", "trialing", "past_due"];
const ENDED = ["canceled", "unpaid", "incomplete_expired"];
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,250}$/;
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;
const APP = "trial-run";

const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line));

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra } });
}

const origins = (env: Env) => (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
const cors = (origin: string) => ({ "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" });
const db = (env: Env, deps: Deps): Db => ({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, fetch: deps.fetch });
const bearer = (req: Request) => { const h = req.headers.get("Authorization") || ""; return h.startsWith("Bearer ") ? h.slice(7).trim() : ""; };

async function readJson(req: Request, max: number): Promise<{ ok: true; body: Record<string, any> } | { ok: false; res: Response }> {
  const raw = await req.text();
  if (raw.length > max) return { ok: false, res: json({ error: "too_large" }, 413) };
  try { const body = JSON.parse(raw); if (body && typeof body === "object" && !Array.isArray(body)) return { ok: true, body }; } catch { /* below */ }
  return { ok: false, res: json({ error: "bad_json" }, 400) };
}

/* ---------- Browser endpoints ---------- */

async function checkout(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const b = r.body;
  if (b.consent !== true) return json({ error: "consent_required" }, 400, h);
  if (typeof b.requestId !== "string" || !REQUEST_ID.test(b.requestId)) return json({ error: "bad_request" }, 400, h);
  const priced = priceFor(b.market, b.pass, b.variant, env.PRICE_TEST === "on");
  if (!priced) return json({ error: isPass(b.pass) ? "not_on_sale" : "bad_request" }, 400, h);
  const user = await userFromToken(db(env, deps), bearer(req));
  const kind = priced.market.withdrawal;
  const consentAt = deps.now().toISOString();
  const meta = { app: APP, pass: priced.pass, market: priced.market.id, variant: priced.variant || "", user_id: user || "", consent: `${kind}:${CONSENT_VERSION}`, consent_at: consentAt, consent_text: consentText(kind, priced.pass) };
  const recurring = { interval: INTERVAL };
  /* One subscription: the plan, and for "household" the add-on seat as a second line. */
  const lines: Record<string, unknown>[] = [{ quantity: 1, price_data: { currency: priced.currency, unit_amount: priced.plan, recurring, tax_behavior: "inclusive", product_data: { name: "Monthly plan", description: "The full course for one person. Renews every month until you cancel.", metadata: { product: PRODUCTS.plan } } } }];
  if (priced.seat) lines.push({ quantity: 1, price_data: { currency: priced.currency, unit_amount: priced.seat, recurring, tax_behavior: "inclusive", product_data: { name: "Second person", description: "Add-on: the plan for a second person in your household. Renews every month until you cancel.", metadata: { product: PRODUCTS.seat } } } });
  const total = money(priced.amount, priced.currency);
  const params: Record<string, unknown> = {
    mode: "subscription",
    line_items: lines,
    success_url: `${env.SITE_URL}?checkout={CHECKOUT_SESSION_ID}#paid`,
    cancel_url: `${env.SITE_URL}?checkout=cancelled#paywall`,
    client_reference_id: user || undefined,
    metadata: meta,
    /* The subscription keeps the consent, and its description (on the invoices Stripe emails) repeats it with the renewal terms (to check on a test receipt). */
    subscription_data: { metadata: meta, description: `${PASS_NAME[priced.pass]}. ${consentText(kind, priced.pass)} ${renewalText(total)}`.slice(0, 500) },
    custom_text: { submit: { message: checkoutMessage(kind, priced.pass, total) } },
    locale: priced.market.id === "de" || priced.market.id === "at" ? "de" : "en-GB"
  };
  if (env.STRIPE_AUTOMATIC_TAX === "on") params.automatic_tax = { enabled: true };
  if (env.STRIPE_TERMS_CONSENT === "on") params.consent_collection = { terms_of_service: "required" };
  const code = normaliseCode(b.code);
  if (code) {
    const found = await findCode(deps.fetch, env.STRIPE_SECRET_KEY, deps.partners, code, deps.now());
    if (!found || found.kind !== "discount") return json({ error: "unknown_code" }, 400, h);
    params.discounts = [found.promotionCode ? { promotion_code: found.promotionCode } : { coupon: found.coupon }];
  } else params.allow_promotion_codes = true;
  const s = await stripe(deps.fetch, env.STRIPE_SECRET_KEY, "POST", "checkout/sessions", params, `checkout-${b.requestId}`);
  log({ event: "checkout_created", pass: priced.pass, market: priced.market.id, variant: priced.variant, signed_in: !!user, code: !!code, mode: "subscription" });
  return json({ url: s.url, id: s.id }, 200, h);
}

async function session(url: URL, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const id = url.searchParams.get("id") || "";
  if (!SESSION_ID.test(id)) return json({ error: "bad_request" }, 400, h);
  let s: Record<string, any>;
  try { s = await stripe(deps.fetch, env.STRIPE_SECRET_KEY, "GET", `checkout/sessions/${id}`, { expand: ["subscription"] }); }
  catch (e) { if (e instanceof StripeError && e.status === 404) return json({ error: "not_found" }, 404, h); throw e; }
  const m = s.metadata || {};
  if (m.app !== APP || !isPass(m.pass) || m.kind === "gift") return json({ error: "not_found" }, 404, h);
  /* The subscription decides: live while active (or while Stripe retries a failed payment); ended once cancelled
     and run out, unpaid, or never paid. "refunded" stays for older app versions: it means "no longer active". */
  const sub = s.subscription && typeof s.subscription === "object" ? s.subscription : null;
  const status = sub ? String(sub.status || "") : "";
  const ended = !!sub && ENDED.includes(status);
  const paid = s.status === "complete" && (s.payment_status === "paid" || s.payment_status === "no_payment_required") && !!sub && LIVE.includes(status);
  return json({ paid, refunded: ended, ended, renews: !!sub && LIVE.includes(status) && sub.cancel_at_period_end !== true, pass: m.pass, market: m.market || null }, 200, h);
}

/* Stripe's billing page for the subscription started with this Checkout session: cancel (at the end of the month
   paid for, set in the portal settings) or change the card. Whoever holds the session id (kept on the buyer's device
   only) can open it, as with /session. */
async function portal(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const id = typeof r.body.ref === "string" ? r.body.ref : "";
  if (!SESSION_ID.test(id)) return json({ error: "bad_request" }, 400, h);
  let s: Record<string, any>;
  try { s = await stripe(deps.fetch, env.STRIPE_SECRET_KEY, "GET", `checkout/sessions/${id}`); }
  catch (e) { if (e instanceof StripeError && e.status === 404) return json({ error: "not_found" }, 404, h); throw e; }
  const m = s.metadata || {};
  const customer = typeof s.customer === "string" ? s.customer : s.customer && s.customer.id;
  if (m.app !== APP || m.kind === "gift" || !customer) return json({ error: "not_found" }, 404, h);
  const p = await stripe(deps.fetch, env.STRIPE_SECRET_KEY, "POST", "billing_portal/sessions", { customer, return_url: `${env.SITE_URL}#me` });
  log({ event: "portal_opened" });
  return json({ url: p.url }, 200, h);
}

async function code(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const c = normaliseCode(r.body.code);
  if (!validCode(c)) return json({ ok: false, error: "unknown_code" }, 404, h);
  const found = await findCode(deps.fetch, env.STRIPE_SECRET_KEY, deps.partners, c, deps.now());
  log({ event: "code_checked", found: !!found, kind: found ? found.kind : null, partner: !!(found && found.partner) });
  if (!found) return json({ ok: false, error: "unknown_code" }, 404, h);
  return json({ ok: true, kind: found.kind, percentOff: found.percentOff ?? null, amountOff: found.amountOff ?? null, currency: found.currency ?? null, pass: found.pass ?? null }, 200, h);
}

/* A gift (docs/referrals.md): the gift row was made by the signed-in buyer in the database (gift_create, with its
   message and send date, which never pass through here or Stripe). This only takes the payment. No price test, no
   codes: always the market's normal price. The code is made later, in the database, when the buyer asks for it. */
async function gift(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const b = r.body;
  if (b.consent !== true) return json({ error: "consent_required" }, 400, h);
  if (typeof b.requestId !== "string" || !REQUEST_ID.test(b.requestId) || !isUuid(b.gift)) return json({ error: "bad_request" }, 400, h);
  const user = await userFromToken(db(env, deps), bearer(req));
  if (!user) return json({ error: "signed_out" }, 401, h);
  const info = await rpc<{ pass?: string } | null>(db(env, deps), "gift_checkout_info", { p_gift: b.gift, p_user: user });
  if (!info || !isPass(info.pass)) return json({ error: "not_found" }, 404, h);
  const priced = giftPrice(b.market, info.pass);
  if (!priced) return json({ error: "not_on_sale" }, 400, h);
  const meta = { app: APP, kind: "gift", gift_id: b.gift, pass: priced.pass, market: priced.market.id, user_id: user, months: String(priced.months), consent: `gift:${GIFT_CONSENT_VERSION}`, consent_at: deps.now().toISOString(), consent_text: giftConsentText(priced.pass, priced.months) };
  const params: Record<string, unknown> = {
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: priced.currency, unit_amount: priced.amount, tax_behavior: "inclusive", product_data: { name: `Gift: ${PASS_NAME[priced.pass]}, ${priced.months} months`, description: "A single-use gift code. Paid once: it does not renew." } } }],
    success_url: `${env.SITE_URL}?gift={CHECKOUT_SESSION_ID}#gifts`,
    cancel_url: `${env.SITE_URL}?gift=cancelled#giftbuy`,
    client_reference_id: user,
    metadata: meta,
    payment_intent_data: { metadata: meta, description: `Gift: ${PASS_NAME[priced.pass]}. ${giftConsentText(priced.pass, priced.months)}` },
    custom_text: { submit: { message: giftCheckoutMessage(priced.pass, priced.months) } },
    locale: priced.market.id === "de" || priced.market.id === "at" ? "de" : "en-GB",
    submit_type: "pay"
  };
  if (env.STRIPE_AUTOMATIC_TAX === "on") params.automatic_tax = { enabled: true };
  if (env.STRIPE_TERMS_CONSENT === "on") params.consent_collection = { terms_of_service: "required" };
  const s = await stripe(deps.fetch, env.STRIPE_SECRET_KEY, "POST", "checkout/sessions", params, `gift-${b.requestId}`);
  log({ event: "gift_checkout_created", pass: priced.pass, market: priced.market.id });
  return json({ url: s.url, id: s.id }, 200, h);
}

async function redeem(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const user = await userFromToken(db(env, deps), bearer(req));
  if (!user) return json({ ok: false, error: "signed_out" }, 401, h);
  const c = normaliseCode(r.body.code);
  const found = validCode(c) ? await findCode(deps.fetch, env.STRIPE_SECRET_KEY, deps.partners, c, deps.now()) : null;
  if (!found || found.kind !== "free_pass" || !found.pass) return json({ ok: false, error: "unknown_code" }, 404, h);
  if (!(await deps.partners.redeem(c, user))) return json({ ok: false, error: "code_used" }, 409, h);
  if (!deps.partners.grantsPass) await grant(db(env, deps), { user_id: user, pass: found.pass, source: "partner", source_ref: `${c}:${user}` });
  log({ event: "partner_pass", pass: found.pass });
  return json({ ok: true, pass: found.pass }, 200, h);
}

async function claimRefs(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const user = await userFromToken(db(env, deps), bearer(req));
  if (!user) return json({ ok: false, error: "signed_out" }, 401, h);
  const refs = (Array.isArray(r.body.refs) ? r.body.refs : []).filter((x: unknown): x is string => typeof x === "string" && (SESSION_ID.test(x) || /^\$RCAnonymousID:[A-Za-z0-9]{8,64}$/.test(x))).slice(0, 20);
  const n = await claim(db(env, deps), user, refs);
  log({ event: "claimed", refs: refs.length, claimed: n });
  return json({ ok: true, claimed: n }, 200, h);
}

/* The EU withdrawal function (src/withdrawal.ts). Works signed in or not; signed in, the account's own plan counts. */
async function withdrawal(req: Request, env: Env, deps: Deps, h: Record<string, string>): Promise<Response> {
  const r = await readJson(req, MAX_BODY); if (!r.ok) return r.res;
  const user = await userFromToken(db(env, deps), bearer(req));
  const out = await withdraw(r.body, { env, fetch: deps.fetch, now: deps.now, db: db(env, deps), user });
  return json(out.body, out.status, h);
}

/* ---------- Webhooks ---------- */

async function stripeWebhook(req: Request, env: Env, deps: Deps): Promise<Response> {
  const raw = await req.text();
  if (raw.length > MAX_WEBHOOK_BODY) return json({ error: "too_large" }, 413);
  const ok = await verifyStripeSignature(req.headers.get("Stripe-Signature"), raw, env.STRIPE_WEBHOOK_SECRET, Math.floor(deps.now().getTime() / 1000));
  if (!ok) { log({ event: "stripe_webhook_rejected" }); return json({ error: "bad_signature" }, 400); }
  let ev: Record<string, any>;
  try { ev = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }
  if (typeof ev.id !== "string" || typeof ev.type !== "string") return json({ error: "bad_event" }, 400);
  const d = db(env, deps);
  if (await eventSeen(d, ev.id)) return json({ received: true, duplicate: true }, 200);
  const o = (ev.data && ev.data.object) || {};
  let outcome = "ignored";
  const gifts = env.GIFTS === "on";
  if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") {
    const m = o.metadata || {};
    if (m.kind === "gift") {
      /* A gift gives nobody a pass now: the database marks it paid, and the recipient's pass comes when they redeem it. */
      if (gifts && m.app === APP && isUuid(m.gift_id) && o.payment_status === "paid")
        outcome = "gift_" + (await rpc<string>(d, "gift_mark_paid", { p_gift: m.gift_id, p_session: o.id, p_payment: typeof o.payment_intent === "string" ? o.payment_intent : null, p_market: m.market || null, p_sandbox: ev.livemode === false }));
      else outcome = "gift_ignored";
    } else if (m.app === APP && isPass(m.pass) && (o.payment_status === "paid" || o.payment_status === "no_payment_required") && typeof o.subscription === "string") {
      /* A subscription started: one row for it, found again by the subscription id (payment_ref) when it ends. */
      await grant(d, { user_id: isUuid(m.user_id) ? m.user_id : isUuid(o.client_reference_id) ? o.client_reference_id : null, pass: m.pass, source: "stripe", source_ref: o.id, payment_ref: o.subscription, claim_ref: o.id, market: m.market || null, price_variant: m.variant || null, sandbox: ev.livemode === false });
      await supersede(d, o.subscription, o.id, deps.now().toISOString());
      outcome = "granted";
    }
  } else if (ev.type === "customer.subscription.deleted" || ev.type === "customer.subscription.updated") {
    /* Cancelled and run out, or unpaid after Stripe's retries: the plan ends. A cancellation that waits for the end
       of the month (cancel_at_period_end) changes nothing until Stripe sends customer.subscription.deleted. */
    if (o.metadata && o.metadata.app === APP && typeof o.id === "string" && (ev.type === "customer.subscription.deleted" || ENDED.includes(String(o.status))))
      outcome = (await revoke(d, { payment_ref: o.id }, "ended", deps.now().toISOString())) ? "ended" : "nothing_to_end";
  } else if (ev.type === "charge.refunded") {
    // Only a full refund takes the pass away; a partial goodwill refund leaves it.
    if (o.refunded === true && typeof o.payment_intent === "string") {
      outcome = (await revoke(d, { payment_ref: o.payment_intent }, "refund", deps.now().toISOString())) ? "revoked" : "nothing_to_revoke";
      /* An unredeemed gift's code stops working; a redeemed one is flagged for an admin (0033 gift_refunded). */
      if (gifts && outcome === "nothing_to_revoke") outcome = "gift_" + (await rpc<string>(d, "gift_refunded", { p_payment: o.payment_intent, p_reason: "refund" }));
    }
  } else if (ev.type === "charge.dispute.created") {
    if (typeof o.payment_intent === "string") {
      outcome = (await revoke(d, { payment_ref: o.payment_intent }, "chargeback", deps.now().toISOString())) ? "revoked" : "nothing_to_revoke";
      if (gifts && outcome === "nothing_to_revoke") outcome = "gift_" + (await rpc<string>(d, "gift_refunded", { p_payment: o.payment_intent, p_reason: "chargeback" }));
    }
  }
  await recordEvent(d, ev.id, "stripe", ev.type);
  log({ event: "stripe_webhook", type: ev.type, outcome, livemode: ev.livemode === true });
  return json({ received: true }, 200);
}

async function revenuecatWebhook(req: Request, env: Env, deps: Deps): Promise<Response> {
  const auth = req.headers.get("Authorization") || "";
  if (!env.REVENUECAT_WEBHOOK_AUTH || !safeEqual(auth, env.REVENUECAT_WEBHOOK_AUTH)) { log({ event: "revenuecat_webhook_rejected" }); return json({ error: "unauthorised" }, 401); }
  const r = await readJson(req, MAX_WEBHOOK_BODY); if (!r.ok) return r.res;
  const e = r.body.event as RcEvent | undefined;
  if (!e || typeof e.id !== "string" || typeof e.type !== "string") return json({ error: "bad_event" }, 400);
  const d = db(env, deps);
  if (await eventSeen(d, "rc:" + e.id)) return json({ received: true, duplicate: true }, 200);
  const a = rcAction(e);
  let outcome: string = a.kind;
  if (a.kind === "grant") { await grant(d, a.grant); if (a.grant.payment_ref) await supersede(d, a.grant.payment_ref, a.grant.source_ref, deps.now().toISOString()); }
  else if (a.kind === "revoke") outcome = (await revoke(d, a.by, a.reason, deps.now().toISOString())) ? "revoked" : "nothing_to_revoke";
  await recordEvent(d, "rc:" + e.id, "revenuecat", e.type);
  log({ event: "revenuecat_webhook", type: e.type, outcome, why: a.kind === "ignore" ? a.why : undefined, sandbox: e.environment === "SANDBOX" });
  return json({ received: true }, 200);
}

/* ---------- Routing ---------- */

/** Every response, from every route and error path, carries the security headers (worker/shared/security-headers.ts). */
export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  return withSecurityHeaders(await route(req, env, deps));
}

async function route(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url), path = url.pathname;
  const configured = !!(env.STRIPE_SECRET_KEY && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
  const origin = (req.headers.get("Origin") || "").replace(/\/+$/, "");
  const allowed = origin !== "" && origins(env).includes(origin);
  const h: Record<string, string> = allowed ? cors(origin) : { Vary: "Origin" };
  try {
    /* GET /health: {ok, version, configured} for the admin console's Service health screen (docs/operations.md). Public, no secrets. */
    if (path === "/health" && req.method === "GET") return json({ ok: true, version: VERSION, configured }, 200, { "Access-Control-Allow-Origin": "*" });
    if (path === "/webhooks/stripe" || path === "/webhooks/revenuecat") {
      if (req.method !== "POST") return json({ error: "method" }, 405, { Allow: "POST" });
      if (!configured || (path === "/webhooks/stripe" && !env.STRIPE_WEBHOOK_SECRET)) return json({ error: "not_configured" }, 503);
      return path === "/webhooks/stripe" ? await stripeWebhook(req, env, deps) : await revenuecatWebhook(req, env, deps);
    }
    const routes: Record<string, string> = { "/checkout": "POST", "/session": "GET", "/portal": "POST", "/code": "POST", "/redeem": "POST", "/claim": "POST" };
    if (env.GIFTS === "on") routes["/gift"] = "POST";
    if (env.WITHDRAWAL === "on") routes["/withdraw"] = "POST";
    if (!routes[path]) return json({ error: "not_found" }, 404);
    if (req.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers: h });
    if (!allowed) return json({ error: "origin" }, 403, h);
    if (req.method !== routes[path]) return json({ error: "method" }, 405, { ...h, Allow: routes[path] + ", OPTIONS" });
    if (!configured) return json({ error: "not_configured" }, 503, h);
    if (env.CODE_LIMITER && (path === "/code" || path === "/redeem" || path === "/checkout" || path === "/gift" || path === "/withdraw")) {
      /* Keyed by the IP address, which is used for nothing else and never logged. A limiter error lets the request on. */
      const r = await env.CODE_LIMITER.limit({ key: req.headers.get("CF-Connecting-IP") || "unknown" }).catch(() => ({ success: true }));
      if (!r.success) { log({ event: "rate_limited", path }); return json({ ok: false, error: "too_many_requests" }, 429, h); }
    }
    if (path === "/checkout") return await checkout(req, env, deps, h);
    if (path === "/session") return await session(url, env, deps, h);
    if (path === "/portal") return await portal(req, env, deps, h);
    if (path === "/code") return await code(req, env, deps, h);
    if (path === "/redeem") return await redeem(req, env, deps, h);
    if (path === "/gift") return await gift(req, env, deps, h);
    if (path === "/withdraw") return await withdrawal(req, env, deps, h);
    return await claimRefs(req, env, deps, h);
  } catch (e) {
    const kind = e instanceof StripeError ? e.message : e instanceof Error && e.message.startsWith("db_") ? e.message : "internal";
    console.error(JSON.stringify({ event: "payments_error", path, kind }));
    // A webhook that fails gets a 500, so Stripe or RevenueCat retries it later.
    return path.startsWith("/webhooks/") ? json({ error: "server" }, 500) : json({ error: "server" }, 502, h);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const f: Fetch = (i, init) => fetch(i, init);
    const partners = env.PARTNER_CODES === "on" ? databasePartnerCodes({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, fetch: f }) : NO_PARTNER_CODES;
    return handle(req, env, { fetch: f, now: () => new Date(), partners });
  }
} satisfies ExportedHandler<Env>;
