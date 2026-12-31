/* Writes to the entitlements and payment_events tables (supabase/migrations/0003_entitlements.sql) through
   Supabase's REST API with the service role key. The key is a Worker secret and never leaves the Worker.
   Every write is safe to repeat: grants ignore a row that already exists (one row per Stripe session or store
   transaction), and revokes only touch rows that are not revoked yet. */
import type { Fetch } from "./stripe";
import type { Pass } from "./prices";

export interface Db { url: string; key: string; fetch: Fetch }

export type Source = "stripe" | "app_store" | "play_store" | "partner" | "admin" | "gift";
export interface Grant {
  user_id: string | null;
  pass: Pass;
  source: Source;
  source_ref: string;
  payment_ref?: string | null;
  claim_ref?: string | null;
  market?: string | null;
  price_variant?: string | null;
  sandbox?: boolean;
}

export class DbError extends Error {
  constructor(public status: number, public what: string) { super(`db_${what}_${status}`); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

async function rest(db: Db, method: string, path: string, body?: unknown, prefer?: string): Promise<any> {
  const headers: Record<string, string> = { apikey: db.key, Authorization: `Bearer ${db.key}`, "Content-Type": "application/json" };
  if (prefer) headers.Prefer = prefer;
  const res = await db.fetch(`${db.url.replace(/\/+$/, "")}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new DbError(res.status, path.split("?")[0]);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/** Adds a pass. Repeating the same grant changes nothing (unique source + source_ref; duplicates are ignored, so
    a late or repeated "paid" event never brings back a refunded pass). */
export async function grant(db: Db, g: Grant): Promise<void> {
  await rest(db, "POST", "entitlements?on_conflict=source,source_ref", [{ sandbox: false, ...g }], "resolution=ignore-duplicates,return=minimal");
}

export type RevokeReason = "refund" | "chargeback" | "store_refund" | "admin" | "ended";

/** Marks passes as refunded, charged back or ended (a subscription that was cancelled and ran out, or was replaced
    by the other level; "ended" needs 0052_subscriptions.sql). Returns how many rows changed. */
export async function revoke(db: Db, by: { payment_ref?: string; source?: Source; source_ref?: string }, reason: RevokeReason, nowIso: string): Promise<number> {
  const q = by.payment_ref ? `payment_ref=eq.${encodeURIComponent(by.payment_ref)}` : `source=eq.${by.source}&source_ref=eq.${encodeURIComponent(by.source_ref || "")}`;
  const rows = await rest(db, "PATCH", `entitlements?${q}&revoked_at=is.null`, { revoked_at: nowIso, revoke_reason: reason }, "return=representation");
  return Array.isArray(rows) ? rows.length : 0;
}

/** A subscription's newest period or level replaces the earlier rows of the same subscription (payment_ref is the
    Stripe subscription id or the store's original transaction id): every other active row of it ends, so moving
    between the plan and the plan + second person never leaves both active. */
export async function supersede(db: Db, paymentRef: string, keepSourceRef: string, nowIso: string): Promise<number> {
  const rows = await rest(db, "PATCH", `entitlements?payment_ref=eq.${encodeURIComponent(paymentRef)}&source_ref=neq.${encodeURIComponent(keepSourceRef)}&revoked_at=is.null`, { revoked_at: nowIso, revoke_reason: "ended" }, "return=representation");
  return Array.isArray(rows) ? rows.length : 0;
}

/** Was this webhook event already handled? */
export async function eventSeen(db: Db, id: string): Promise<boolean> {
  const rows = await rest(db, "GET", `payment_events?id=eq.${encodeURIComponent(id)}&select=id`);
  return Array.isArray(rows) && rows.length > 0;
}

/** Records an event as handled (after it was processed, so a failure part-way is retried by the sender). */
export async function recordEvent(db: Db, id: string, source: "stripe" | "revenuecat", type: string): Promise<void> {
  await rest(db, "POST", "payment_events?on_conflict=id", [{ id, source, type: type.slice(0, 80) }], "resolution=ignore-duplicates,return=minimal");
}

/** Attaches passes bought before sign-in (claim_ref is the Checkout session id or RevenueCat's anonymous id held
    on the buyer's device) to the signed-in account. Only rows with no account yet can be claimed. */
export async function claim(db: Db, userId: string, refs: string[]): Promise<number> {
  if (!refs.length) return 0;
  const list = refs.map((r) => `"${r.replace(/["\\]/g, "")}"`).join(",");
  const rows = await rest(db, "PATCH", `entitlements?claim_ref=in.(${encodeURIComponent(list)})&user_id=is.null`, { user_id: userId }, "return=representation");
  return Array.isArray(rows) ? rows.length : 0;
}

/** The signed-in user behind a Supabase access token, checked by Supabase itself. Null if the token is not valid. */
export async function userFromToken(db: Db, token: string): Promise<string | null> {
  if (!token) return null;
  const res = await db.fetch(`${db.url.replace(/\/+$/, "")}/auth/v1/user`, { headers: { apikey: db.key, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = (await res.json().catch(() => null)) as { id?: string } | null;
  return u && isUuid(u.id) ? u.id : null;
}

/** Calls a database function that only the service role may run (0033_referrals.sql: gift_checkout_info,
    gift_mark_paid, gift_refunded, partner_code_lookup, partner_code_redeem_for). */
export async function rpc<T = unknown>(db: Db, name: string, args: Record<string, unknown>): Promise<T> {
  return (await rest(db, "POST", `rpc/${name}`, args)) as T;
}

/** The Stripe subscriptions behind a signed-in person's active website plans (payment_ref is the sub_... id since the
    monthly plan, 0052). For the withdrawal function: a signed-in person's statement names their own subscription. */
export async function stripeSubscriptionsOf(db: Db, userId: string): Promise<string[]> {
  const rows = await rest(db, "GET", `entitlements?user_id=eq.${encodeURIComponent(userId)}&source=eq.stripe&revoked_at=is.null&select=payment_ref`);
  return (Array.isArray(rows) ? rows : []).map((r: { payment_ref?: unknown }) => r.payment_ref).filter((x): x is string => typeof x === "string" && /^sub_[A-Za-z0-9]{6,250}$/.test(x));
}
