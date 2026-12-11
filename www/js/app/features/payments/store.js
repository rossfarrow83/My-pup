/* In-app purchases in the iOS and Android apps, through RevenueCat (@revenuecat/purchases-capacitor, reached as
   window.Capacitor.Plugins.Purchases: there is no bundler).

   storeBuild() is true inside the native apps. A store build shows only store prices and store purchase buttons:
   no web prices, no Stripe checkout, no code box and no link to buying on the web (Apple 3.1.1 and 3.1.1(a),
   Google Payments policy). The paywall reads storeBuild() for every one of those decisions.

   Products are non-consumable: learner_pass and household_pass. In RevenueCat, the entitlement "learner" is
   attached to both products and "household" to household_pass (docs/payments.md). Family Sharing stays off. */
import { setStorePass } from "./entitlements.js";

export const PRODUCT_IDS = { learner: "learner_pass", household: "household_pass" };
const PASS_OF = { learner_pass: "learner", household_pass: "household" };

export function isNative() { try { const C = window.Capacitor; return !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform()); } catch (e) { return false; } }
export const storeBuild = () => isNative();
export function platform() { try { return window.Capacitor.getPlatform(); } catch (e) { return ""; } }
export function rcPlugin() {
  try { const C = window.Capacitor; if (!isNative()) return null; return (C.Plugins && C.Plugins.Purchases) || (typeof C.registerPlugin === "function" ? C.registerPlugin("Purchases") : null); } catch (e) { return null; }
}
const rcKey = () => { const c = window.TR_CONFIG || {}; return platform() === "ios" ? c.revenuecatIosKey : platform() === "android" ? c.revenuecatAndroidKey : ""; };

/* What the paywall shows in a store build. products: { learner: { priceString, product }, household: ... }. */
export const IAP = { state: "off", products: {}, msg: "" };

/* The best pass in a RevenueCat CustomerInfo, or null. */
export function passFromCustomerInfo(ci) {
  if (!ci) return null;
  const active = (ci.entitlements && ci.entitlements.active) || {};
  if (active.household) return "household";
  if (active.learner) return "learner";
  const bought = (ci.allPurchasedProductIdentifiers || []).map((id) => PASS_OF[String(id).split(":")[0]]).filter(Boolean);
  return bought.includes("household") ? "household" : bought.includes("learner") ? "learner" : null;
}
function apply(ci) { const pass = passFromCustomerInfo(ci); setStorePass(pass, platform()); return pass; }

let started = null;
/* Configure RevenueCat once (with the account's user id when signed in, so app and web share passes), load the
   two products for their store prices, and read what this store account already owns. */
export function rcStart(userId) {
  if (started) return started;
  const rc = rcPlugin(), key = rcKey();
  if (!rc || !key) { IAP.state = rc ? "nokey" : "off"; return Promise.resolve(false); }
  IAP.state = "loading";
  started = (async () => {
    try {
      await rc.configure({ apiKey: key, appUserID: userId || null });
      const got = await rc.getProducts({ productIdentifiers: Object.values(PRODUCT_IDS), type: "NON_SUBSCRIPTION" });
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

/* Buy a pass. Resolves to { ok, pass } | { cancelled: true } | { error: true }. */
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
export function rcReset() { started = null; IAP.state = "off"; IAP.products = {}; IAP.msg = ""; }
