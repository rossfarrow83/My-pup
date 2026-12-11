/* Billing for partner plans: the interface a payments branch implements. Nothing in this file takes payment.

   Where partner plans may be sold (see the store launch plan, sections 2.3, 3.6 and 3.7, and docs/partner-guide.md):
   - Only on the web: by invoice (Stripe Invoicing or the accountant's software) or Stripe Checkout on this portal.
     Never inside the iOS or Android apps: no prices, buttons, links or "redeem a code" box there.
   - A partner's plan may give the people it invites something (for example a pass). That is redeemed on the
     website, then reaches the app through the person's account (Apple 3.1.3(b): the passes must also be sold as
     in-app purchases). The app's #partner= link only joins a group: it never unlocks anything.
   - To check with the lawyer before the iOS submission: whether a partner-funded pass, redeemed on the web and
     used in the iOS app, is safe under Apple 3.1.1 and 3.1.3(b). The store plan calls it the closest call.

   How a payments branch plugs in, without editing this file: load a script before portal.js (there is a slot in
   www/partners/index.html) that sets window.TRPartnerBilling to an object with the methods of STUB below. Every
   method returns a Promise of { ok: true, ... } or { ok: false, error: { code, message } }, like TRCloud.

     capabilities()                          -> { checkout, invoices, pilotCodes } (booleans; the portal hides what is false)
     startCheckout(org, planId)              -> { ok, url }  (the portal sends the browser to url: Stripe Checkout)
     requestInvoice(org, planId, details)    -> { ok }       (details: { contact_name, contact_email, po_number?, vat_number? })
     listInvoices(org)                       -> { ok, invoices: [{ number, issued_at, amount_pence, status, url? }] }
     issuePilotCodes(org, { count, kind, pass?, percentOff? })
                                             -> { ok, codes: [{ code, kind, expires_at }] }
     listPilotCodes(org)                     -> { ok, codes: [{ code, kind, expires_at, redeemed }] }

   Codes a partner issues are the payments Worker's partner codes (worker/payments/src/codes.ts, PartnerCode):
   kind "discount" (a Stripe coupon, percentOff) or "free_pass" (pass "learner" or "household"), with the
   organisation's id as partnerId. The Worker's PartnerCodes provider (find, redeem) must read the same codes.
   People redeem them on the website only, signed in, through the paywall's code box and the Worker's POST /redeem,
   so a free pass reaches the app through the account. The portal never redeems codes itself.

   org is the organisation from TRCloud.partnerOrgs(): { id, name, type, plan, plan_until, ... }. The plan and its end
   date are changed only by the payments back end (a webhook with the service key) or an admin, never by this page:
   the database refuses it from a partner's own account. */

export const BILLING_VERSION = 1;
const BILLING_METHODS = ["capabilities", "startCheckout", "requestInvoice", "listInvoices", "issuePilotCodes", "listPilotCodes"];

/* Inside the iOS or Android app (Capacitor), billing is never offered. */
export const isStoreBuild = () => !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());

const NOT_READY = "Online billing is not set up yet. We will send you an invoice; nothing is charged on this page.";
const STORE = "Plans are not sold in the app. Please use the partner portal on the website.";
const no = (code, message) => Promise.resolve({ ok: false, error: { code, message } });

/* The default until the payments branch provides one: does nothing, and says so. */
export const STUB = {
  name: "none",
  capabilities: () => Promise.resolve({ ok: true, checkout: false, invoices: false, pilotCodes: false }),
  startCheckout: () => no("not_ready", NOT_READY),
  requestInvoice: () => no("not_ready", NOT_READY),
  listInvoices: () => Promise.resolve({ ok: true, invoices: [] }),
  issuePilotCodes: () => no("not_ready", NOT_READY),
  listPilotCodes: () => Promise.resolve({ ok: true, codes: [] })
};

function provider() {
  const p = window.TRPartnerBilling;
  return p && BILLING_METHODS.every((m) => typeof p[m] === "function") ? p : STUB;
}

/* What the portal calls. Refuses everything in a store build, and turns anything unexpected into a friendly error. */
export const billing = {};
for (const m of BILLING_METHODS) {
  billing[m] = async (...args) => {
    if (isStoreBuild()) return { ok: false, error: { code: "store_build", message: STORE } };
    try {
      const r = await provider()[m](...args);
      return r && typeof r.ok === "boolean" ? r : { ok: false, error: { code: "unknown", message: NOT_READY } };
    } catch (e) {
      return { ok: false, error: { code: "unknown", message: NOT_READY } };
    }
  };
}
billing.providerName = () => provider().name || "custom";

/* The plans (www/data/partner-plans.json): prices and limits. */
export const PLANS = [];
export async function loadPlans(base = "../") {
  try {
    const r = await fetch(base + "data/partner-plans.json", { cache: "no-cache" });
    const d = r.ok ? await r.json() : null;
    if (d && Array.isArray(d.plans)) { PLANS.length = 0; PLANS.push(...d.plans.filter((p) => p && typeof p.id === "string")); }
  } catch (e) { /* the plan section says it could not load */ }
  return PLANS;
}
export const planById = (id) => PLANS.find((p) => p.id === id) || null;
