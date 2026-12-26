/* RevenueCat webhooks (App Store and Google Play subscriptions started in the app).

   RevenueCat sends one POST per event, with the Authorization header set to the value chosen in its dashboard
   (a Worker secret here, REVENUECAT_WEBHOOK_AUTH). The products are monthly subscriptions in one group:
   plan_monthly ("learner") and plan_monthly_second_person ("household", the plan with the add-on seat).
   - INITIAL_PURCHASE, RENEWAL, UNCANCELLATION: a row per store transaction (source_ref), all with the subscription's
     original transaction id as payment_ref; the newest replaces the others (supersede), so a move between levels
     leaves one active row.
   - CANCELLATION: in RevenueCat this means auto-renew was turned off, and access goes on until EXPIRATION; only a
     refund (cancel_reason CUSTOMER_SUPPORT) takes it away at once.
   - EXPIRATION: the subscription ran out: every row of it ends.
   - PRODUCT_CHANGE, BILLING_ISSUE and the rest: nothing here (the store's next RENEWAL or EXPIRATION says what
     happened; during a billing retry the store's grace period keeps access).
   The app uses the Supabase user id as RevenueCat's app user id once someone signs in, so web and
   app share one set of passes. A purchase made before sign-in arrives with an anonymous id ($RCAnonymousID:...),
   which the app sends to /claim after sign-in. */
import type { Pass } from "./prices";
import type { Grant, Source } from "./supabase";
import { isUuid } from "./supabase";

export const PRODUCTS: Record<string, Pass> = { plan_monthly: "learner", plan_monthly_second_person: "household" };

export interface RcEvent {
  id: string;
  type: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  transaction_id?: string;
  original_transaction_id?: string;
  store?: string;
  environment?: string;
  cancel_reason?: string;
}

const STORES: Record<string, Source> = { APP_STORE: "app_store", PLAY_STORE: "play_store" };
const ANON = /^\$RCAnonymousID:/;

/** The pass a product id unlocks (Google may append ":base-plan" style suffixes; only the product part counts). */
export const passOf = (productId: string | undefined): Pass | null => (productId ? PRODUCTS[productId.split(":")[0]] || null : null);

export type RcAction =
  | { kind: "grant"; grant: Grant }
  | { kind: "revoke"; by: { payment_ref?: string; source?: Source; source_ref?: string }; reason: "store_refund" | "ended" }
  | { kind: "ignore"; why: string };

export function rcAction(e: RcEvent): RcAction {
  const pass = passOf(e.product_id);
  const source = e.store ? STORES[e.store] : undefined;
  const ref = (e.transaction_id || e.original_transaction_id || "").slice(0, 200);
  const sub = (e.original_transaction_id || e.transaction_id || "").slice(0, 200);
  if (e.type === "TEST") return { kind: "ignore", why: "test" };
  if (!pass) return { kind: "ignore", why: "not_a_pass" };
  if (!source) return { kind: "ignore", why: "other_store" }; // web purchases come from the Stripe webhook directly
  if (!ref) return { kind: "ignore", why: "no_transaction" };
  if (e.type === "INITIAL_PURCHASE" || e.type === "RENEWAL" || e.type === "UNCANCELLATION") {
    const ids = [e.app_user_id, e.original_app_user_id, ...(e.aliases || [])].filter((x): x is string => typeof x === "string");
    const user = ids.find(isUuid) || null;
    const anon = ids.find((x) => ANON.test(x)) || null;
    return { kind: "grant", grant: { user_id: user, pass, source, source_ref: ref, payment_ref: sub, claim_ref: anon ? anon.slice(0, 200) : null, sandbox: e.environment === "SANDBOX" } };
  }
  if (e.type === "CANCELLATION") return e.cancel_reason === "CUSTOMER_SUPPORT" ? { kind: "revoke", by: { payment_ref: sub }, reason: "store_refund" } : { kind: "ignore", why: "renewal_off" };
  if (e.type === "EXPIRATION") return { kind: "revoke", by: { payment_ref: sub }, reason: "ended" };
  return { kind: "ignore", why: "event_type" };
}
