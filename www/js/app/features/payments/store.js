/* In-app purchases in the iOS and Android apps, through RevenueCat (@revenuecat/purchases-capacitor, reached as
   window.Capacitor.Plugins.Purchases: there is no bundler).

   storeBuild() is true inside the native apps. A store build shows only store prices and store purchase buttons:
   no web prices, no Stripe checkout, no code box and no link to buying on the web (Apple 3.1.1 and 3.1.1(a),
   Google Payments policy). The paywall reads storeBuild() for every one of those decisions.

   Products are auto-renewing monthly subscriptions in one subscription group (docs/payments.md): plan_monthly (the
   plan, one person) and plan_monthly_second_person (the plan with the add-on seat for a second person). A store
   subscription cannot carry an add-on line the way a Stripe subscription can, so in the apps the add-on is the
   higher level of the same group, priced at the plan + the seat; the store then handles upgrades, downgrades and
   cancelling. In RevenueCat, the entitlement "learner" is attached to both products and "household" to
   plan_monthly_second_person. Access follows the ACTIVE entitlements only, so it ends when a subscription
   lapses. Family Sharing stays off. */
import { setStorePass } from "./entitlements.js";

export const PRODUCT_IDS = { learner: "plan_monthly", household: "plan_monthly_second_person" };
const PASS_OF = { plan_monthly: "learner", plan_monthly_second_person: "household" };

export function isNative() { try { const C = window.Capacitor; return !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform()); } catch (e) { return false; } }
export const storeBuild = () => isNative();
export function platform() { try { return window.Capacitor.getPlatform(); } catch (e) { return ""; } }
export function rcPlugin() {
  try { const C = window.Capacitor; if (!isNative()) return null; return (C.Plugins && C.Plugins.Purchases) || (typeof C.registerPlugin === "function" ? C.registerPlugin("Purchases") : null); } catch (e) { return null; }
}
const rcKey = () => { const c = window.TR_CONFIG || {}; return platform() === "ios" ? c.revenuecatIosKey : platform() === "android" ? c.revenuecatAndroidKey : ""; };

/* What the paywall shows in a store build. products: { learner: { priceString, product }, household: ... }.
   manageUrl: the store's own "manage subscription" page from RevenueCat (CustomerInfo.managementURL), if any. */
export const IAP = { state: "off", products: {}, msg: "", manageUrl: "" };

/* The best pass in a RevenueCat CustomerInfo, or null. Only ACTIVE entitlements count: a subscription that was
   cancelled and has run out, or was refunded, unlocks nothing. */
export function passFromCustomerInfo(ci) {
  if (!ci) return null;
  const active = (ci.entitlements && ci.entitlements.active) || {};
  if (active.household) return "household";
  if (active.learner) return "learner";
  return null;
}
function apply(ci) {
  const pass = passFromCustomerInfo(ci);
  IAP.manageUrl = ci && typeof ci.managementURL === "string" && /^https:\/\//.test(ci.managementURL) ? ci.managementURL : "";
  setStorePass(pass, platform()); return pass;
}

let started = null;
/* Configure RevenueCat once (with the account's user id when signed in, so app and web share passes), load the
   two subscriptions for their store prices, and read what this store account already has. */
export function rcStart(userId) {
  if (started) return started;
  const rc = rcPlugin(), key = rcKey();
  if (!rc || !key) { IAP.state = rc ? "nokey" : "off"; return Promise.resolve(false); }
  IAP.state = "loading";
  started = (async () => {
    try {
      await rc.configure({ apiKey: key, appUserID: userId || null });
      const got = await rc.getProducts({ productIdentifiers: Object.values(PRODUCT_IDS), type: "SUBSCRIPTION" });
      for (const p of (got && got.products) || []) { const pass = PASS_OF[p.identifier]; if (pass) IAP.products[pass] = { priceString: p.priceString, product: p }; }
      const info = await rc.getCustomerInfo();
      apply(info && info.customerInfo);
      IAP.state = Object.keys(IAP.products).length ? "ready" : "noproducts";
      return true;
    } catch (e) { IAP.state = "error"; return false; }
  })();
  return started;
}
export async function rcAppUserId() { const rc = rcPlugin(); try { const r = rc && (await rc.getAppUserID()); return (r && r.appUserID) || ""; } catch (e) { return ""; } }
export async function rcLogIn(userId) { const rc = rcPlugin(); if (!rc || !started || !userId) return; try { await started; const r = await rc.logIn({ appUserID: userId }); apply(r && r.customerInfo); } catch (e) { /* keep the local pass */ } }

/* Start a subscription (or move to the other level). Resolves to { ok, pass } | { cancelled: true } | { error: true }. */
export async function rcBuy(pass) {
  const rc = rcPlugin(), item = IAP.products[pass];
  if (!rc || !item) return { error: true };
  try { const r = await rc.purchaseStoreProduct({ product: item.product }); return { ok: true, pass: apply(r && r.customerInfo) || pass }; }
  catch (e) { return e && (e.userCancelled || e.code === "1" || e.code === 1) ? { cancelled: true } : { error: true }; }
}
/* Restore purchases (Apple requires a way to do this). Resolves to { ok, pass } | { error: true }. */
export async function rcRestore() {
  const rc = rcPlugin(); if (!rc) return { error: true };
  try { await started; const r = await rc.restorePurchases(); return { ok: true, pass: apply(r && r.customerInfo) }; } catch (e) { return { error: true }; }
}
/* iOS only: Apple's own sheet for App Store offer codes (allowed in the app, unlike our own code box). */
export async function rcRedeemSheet() { const rc = rcPlugin(); try { if (rc && platform() === "ios") await rc.presentCodeRedemptionSheet(); } catch (e) { /* nothing to do */ } }
/* For tests: forget the started RevenueCat session. */
export function rcReset() { started = null; IAP.state = "off"; IAP.products = {}; IAP.msg = ""; IAP.manageUrl = ""; }
