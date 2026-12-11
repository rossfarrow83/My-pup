/* RevenueCat webhooks (App Store and Google Play purchases made in the app).

   RevenueCat sends one POST per event, with the Authorization header set to the value chosen in its dashboard
   (a Worker secret here, REVENUECAT_WEBHOOK_AUTH). The passes are non-consumable products learner_pass and
   household_pass; RevenueCat reports a one-off purchase as NON_RENEWING_PURCHASE, and a store refund as
   CANCELLATION. The app uses the Supabase user id as RevenueCat's app user id once someone signs in, so web and
   app share one set of passes. A purchase made before sign-in arrives with an anonymous id ($RCAnonymousID:...),
   which the app sends to /claim after sign-in. */
import type { Pass } from "./prices";
import type { Grant, Source } from "./supabase";
import { isUuid } from "./supabase";

export const PRODUCTS: Record<string, Pass> = { learner_pass: "learner", household_pass: "household" };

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
  | { kind: "revoke"; source: Source; source_ref: string }
  | { kind: "ignore"; why: string };

export function rcAction(e: RcEvent): RcAction {
  const pass = passOf(e.product_id);
  const source = e.store ? STORES[e.store] : undefined;
  const ref = e.transaction_id || e.original_transaction_id || "";
  if (e.type === "TEST") return { kind: "ignore", why: "test" };
  if (!pass) return { kind: "ignore", why: "not_a_pass" };
  if (!source) return { kind: "ignore", why: "other_store" }; // web purchases come from the Stripe webhook directly
  if (!ref) return { kind: "ignore", why: "no_transaction" };
  if (e.type === "NON_RENEWING_PURCHASE" || e.type === "INITIAL_PURCHASE") {
    const ids = [e.app_user_id, e.original_app_user_id, ...(e.aliases || [])].filter((x): x is string => typeof x === "string");
    const user = ids.find(isUuid) || null;
    const anon = ids.find((x) => ANON.test(x)) || null;
    return { kind: "grant", grant: { user_id: user, pass, source, source_ref: ref.slice(0, 200), claim_ref: anon ? anon.slice(0, 200) : null, sandbox: e.environment === "SANDBOX" } };
  }
  if (e.type === "CANCELLATION") return { kind: "revoke", source, source_ref: ref };
  return { kind: "ignore", why: "event_type" };
}
