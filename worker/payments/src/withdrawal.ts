/* The EU withdrawal function, the Worker's side (POST /withdraw; docs/withdrawal.md; 0056_withdrawal.sql).
   DRAFT FOR LEGAL REVIEW (LEGAL P173 to P175).

   The app's two steps ("Withdraw from contract here", then "Confirm withdrawal here") send one withdrawal statement:
   the person's name, the email address for the acknowledgement, which plan, and, when there is one, the Checkout
   session of a subscription bought on that device (the same proof /portal accepts). Signed in, the account's own
   website subscriptions count too. Nothing else identifies a subscription: an email address alone never ends one.

   1. Record it first (withdrawal_record): the database stamps the time it was received and queues the acknowledgement
      email (a service email through the email Worker's outbox: nothing is sent while that Worker's SENDING is off).
      The same requestId twice gives the same row, so a double tap or a retry records one statement.
   2. Find the subscription (the device's Checkout session, else the signed-in account's plan) and end it in Stripe:
      - received within 14 days of the subscription starting: cancelled at once (DELETE /v1/subscriptions/:id); Stripe
        then sends customer.subscription.deleted and the webhook ends the plan's row as before;
      - later than that: it is no longer a withdrawal, so it is treated as the ordinary cancelling the paywall promises
        (at the end of the month paid for: cancel_at_period_end). An ASSUMPTION for the lawyer (P174);
      - already ended: nothing to do; not found, or Stripe failed: left for a person (handled_at in the table).
   3. Refunds only as WITHDRAWAL_REFUND says (P174): "off" (as shipped) refunds nothing here and marks a withdrawal in
      time "review", for a person to decide; "full" refunds the latest paid invoice in full; "no_waiver" does that only
      when the checkout recorded no consent to start at once (the subscription's consent metadata, consent.ts).
   4. Settle the row (withdrawal_settle, once) and answer with the reference, the time received and what happened.

   Logs: outcome, refund state, how it was matched. Never the name, the address or any id. */
import { isPass } from "./prices";
import { stripe, StripeError, type Fetch } from "./stripe";
import { rpc, stripeSubscriptionsOf, type Db } from "./supabase";

export const APP = "trial-run";
export const WITHDRAWAL_DAYS = 14;
const DAY = 864e5;
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,250}$/;
const SUB_ID = /^sub_[A-Za-z0-9]{6,250}$/;
/* A name: letters (any script), spaces, apostrophes, full stops, commas and hyphens. No digits, links or markup: the
   name goes into an email to the address given, so it must not be able to carry a message of its own. */
const NAME = /^[\p{L}\p{M}' .,-]{1,80}$/u;
const EMAIL = /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/;
const ENDED = ["canceled", "unpaid", "incomplete_expired"];

export type Outcome = "received" | "cancelled" | "cancel_at_period_end" | "already_ended" | "not_found" | "cancel_failed";
export type Refund = "none" | "review" | "refunded" | "refund_failed";
export type RefundMode = "off" | "full" | "no_waiver";

export interface WithdrawEnv { STRIPE_SECRET_KEY: string; WITHDRAWAL_REFUND?: string }
export interface WithdrawCtx { env: WithdrawEnv; fetch: Fetch; now: () => Date; db: Db; user: string | null }
export interface WithdrawResult { status: number; body: Record<string, unknown> }

/** "W-1A2B3C4D": the first 8 hex digits of the statement's id, as the email shows it (0056 email_claim_due). */
export const reference = (id: string) => "W-" + id.replace(/-/g, "").slice(0, 8).toUpperCase();
export const refundMode = (v: unknown): RefundMode => (v === "full" || v === "no_waiver" ? v : "off");

/** Checks the statement. Returns the cleaned fields, or the names of the fields that are wrong. */
export function validStatement(b: Record<string, unknown>): { ok: true; s: { requestId: string; name: string; email: string; pass: "learner" | "household"; ref: string | null; locale: string } } | { ok: false; fields: string[] } {
  const bad: string[] = [];
  const requestId = typeof b.requestId === "string" ? b.requestId : "";
  if (!REQUEST_ID.test(requestId)) bad.push("requestId");
  const name = typeof b.name === "string" ? b.name.normalize("NFC").replace(/\s+/g, " ").trim() : "";
  if (!NAME.test(name) || !/\p{L}/u.test(name)) bad.push("name");
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL.test(email)) bad.push("email");
  if (!isPass(b.pass)) bad.push("pass");
  const ref = typeof b.ref === "string" && SESSION_ID.test(b.ref) ? b.ref : null;
  const locale = typeof b.locale === "string" && /^[a-z]{2}(-[a-z]{2})?$/.test(b.locale) ? b.locale : "en";
  if (bad.length) return { ok: false, fields: bad };
  return { ok: true, s: { requestId, name, email, pass: b.pass as "learner" | "household", ref, locale } };
}

interface Found { sub: Record<string, any>; via: "device" | "account" }

/* The subscription the statement is about: the one bought on this device (its Checkout session), else the signed-in
   account's own website plan. Only subscriptions this app made (metadata app) count. */
async function findSubscription(ctx: WithdrawCtx, ref: string | null): Promise<Found | null> {
  const key = ctx.env.STRIPE_SECRET_KEY;
  if (ref) {
    try {
      const s = await stripe(ctx.fetch, key, "GET", `checkout/sessions/${ref}`, { expand: ["subscription"] });
      const m = s.metadata || {};
      if (m.app === APP && m.kind !== "gift" && s.subscription && typeof s.subscription === "object") return { sub: s.subscription, via: "device" };
    } catch (e) { if (!(e instanceof StripeError && e.status === 404)) throw e; }
  }
  if (ctx.user) {
    for (const id of await stripeSubscriptionsOf(ctx.db, ctx.user)) {
      try {
        const sub = await stripe(ctx.fetch, key, "GET", `subscriptions/${id}`);
        if (sub.metadata && sub.metadata.app === APP) return { sub, via: "account" };
      } catch (e) { if (!(e instanceof StripeError && e.status === 404)) throw e; }
    }
  }
  return null;
}

/* The latest paid invoice's payment, refunded in full. Stripe's invoice payments (API 2025 and later) give the payment
   intent; check this against Stripe's current API in test mode before switching refunds on (README). */
async function refundLatest(ctx: WithdrawCtx, sub: Record<string, any>, statementId: string): Promise<{ refund: Refund; ref: string | null }> {
  const key = ctx.env.STRIPE_SECRET_KEY;
  const inv = typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice && sub.latest_invoice.id;
  if (!inv) return { refund: "refund_failed", ref: null };
  try {
    const pays = await stripe(ctx.fetch, key, "GET", "invoice_payments", { invoice: inv, status: "paid" });
    const pay = (Array.isArray(pays.data) ? pays.data : []).find((p: any) => p && p.payment && typeof p.payment.payment_intent === "string");
    if (!pay) return { refund: "refund_failed", ref: null };
    const r = await stripe(ctx.fetch, key, "POST", "refunds", { payment_intent: pay.payment.payment_intent, reason: "requested_by_customer", metadata: { app: APP, kind: "withdrawal", withdrawal: statementId } }, `withdraw-refund-${statementId}`);
    return typeof r.id === "string" && /^re_[A-Za-z0-9]{6,250}$/.test(r.id) ? { refund: "refunded", ref: r.id } : { refund: "refund_failed", ref: null };
  } catch (e) { if (e instanceof StripeError) return { refund: "refund_failed", ref: null }; throw e; }
}

export async function withdraw(b: Record<string, unknown>, ctx: WithdrawCtx): Promise<WithdrawResult> {
  const v = validStatement(b);
  if (!v.ok) return { status: 400, body: { error: "bad_request", fields: v.fields } };
  const s = v.s;
  /* 1. Recorded before anything else, so the statement is never lost. */
  const rec = await rpc<{ id: string; received_at: string; duplicate: boolean; outcome: Outcome; refund: Refund }>(ctx.db, "withdrawal_record",
    { p_request_id: s.requestId, p_name: s.name, p_email: s.email, p_pass: s.pass, p_locale: s.locale, p_signed_in: !!ctx.user, p_session: s.ref });
  if (!rec || typeof rec.id !== "string") throw new Error("db_withdrawal_record");
  const answer = (outcome: Outcome, refund: Refund, via: string | null, duplicate: boolean): WithdrawResult => ({ status: 200, body: { ok: true, id: rec.id, reference: reference(rec.id), receivedAt: rec.received_at, outcome, refund, matched: via, duplicate } });
  if (rec.duplicate && rec.outcome !== "received") return answer(rec.outcome, rec.refund, null, true);

  /* 2. The subscription, and ending it. */
  const sandbox = /^sk_test_/.test(ctx.env.STRIPE_SECRET_KEY || "");
  let outcome: Outcome = "not_found", refund: Refund = "none", refundRef: string | null = null, within: boolean | null = null, waiver: boolean | null = null, consent: string | null = null, subId: string | null = null;
  let found: Found | null = null;
  try { found = await findSubscription(ctx, s.ref); } catch (e) { if (e instanceof StripeError) outcome = "cancel_failed"; else throw e; }
  if (found) {
    const sub = found.sub, m = sub.metadata || {};
    subId = typeof sub.id === "string" && SUB_ID.test(sub.id) ? sub.id : null;
    consent = typeof m.consent === "string" ? m.consent.slice(0, 80) : null;
    waiver = !!(consent && /^(eu|uk):/.test(consent) && m.consent_at);
    const started = typeof sub.start_date === "number" ? sub.start_date * 1000 : NaN;
    within = Number.isFinite(started) ? Date.parse(rec.received_at) - started <= WITHDRAWAL_DAYS * DAY : null;
    if (!subId) outcome = "cancel_failed";
    else if (ENDED.includes(String(sub.status))) outcome = "already_ended";
    else {
      try {
        if (within === false) { await stripe(ctx.fetch, ctx.env.STRIPE_SECRET_KEY, "POST", `subscriptions/${subId}`, { cancel_at_period_end: true, metadata: { withdrawal: rec.id } }, `withdraw-${rec.id}`); outcome = "cancel_at_period_end"; }
        else { await stripe(ctx.fetch, ctx.env.STRIPE_SECRET_KEY, "DELETE", `subscriptions/${subId}`); outcome = "cancelled"; }
      } catch (e) { if (e instanceof StripeError) outcome = "cancel_failed"; else throw e; }
    }
    /* 3. Refunds: only for a withdrawal in time that ended the subscription, and only as configured. */
    if (outcome === "cancelled" && within !== false) {
      const mode = refundMode(ctx.env.WITHDRAWAL_REFUND);
      if (mode === "full" || (mode === "no_waiver" && !waiver)) ({ refund, ref: refundRef } = await refundLatest(ctx, sub, rec.id));
      else refund = "review";
    }
  }

  /* 4. Settled once; a second attempt for the same statement keeps the first result in the database. */
  await rpc(ctx.db, "withdrawal_settle", { p_id: rec.id, p_outcome: outcome, p_subscription: subId, p_within: within, p_waiver: waiver, p_consent: consent, p_refund: refund, p_refund_ref: refundRef, p_sandbox: sandbox });
  console.log(JSON.stringify({ event: "withdrawal", outcome, refund, matched: found ? found.via : null, within, duplicate: !!rec.duplicate }));
  return answer(outcome, refund, found ? found.via : null, !!rec.duplicate);
}
