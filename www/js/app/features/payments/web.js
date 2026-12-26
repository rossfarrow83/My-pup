/* Web purchases through the payments Worker (worker/payments): Stripe Checkout for the monthly subscription,
   confirming it, Stripe's billing page (cancel), pilot and partner codes, and attaching passes bought before sign-in to the account. Never used in a store build.
   Every call resolves (never rejects) to an object with ok, so the paywall can always show something. */
import { plainJson } from "../../core/i18n.js";
import { installId, webRefs } from "./entitlements.js";

export const payUrl = () => String((window.TR_CONFIG && window.TR_CONFIG.paymentsUrl) || "").replace(/\/+$/, "");
export const webPayOn = () => !!payUrl() && /^https?:$/.test(location.protocol) && !window.claude && !/claude/i.test(location.hostname);

async function token() {
  try { if (window.TRCloud && TRCloud.enabled && TRCloud.user()) { const r = await TRCloud.accessToken(); return r && r.ok ? r.token : ""; } } catch (e) { /* signed out */ }
  return "";
}
async function call(method, path, body, auth) {
  if (!payUrl()) return { ok: false, error: "not_set_up" };
  const headers = { "Content-Type": "application/json" };
  const tk = auth ? await token() : "";
  if (tk) headers.Authorization = "Bearer " + tk;
  try {
    const res = await fetch(payUrl() + path, { method, headers, body: body ? plainJson(body) : undefined, cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    return Object.assign({ ok: res.ok }, data, { status: res.status });
  } catch (e) { return { ok: false, error: "offline" }; }
}
const requestId = () => { try { return crypto.randomUUID(); } catch (e) { return installId() + "-" + Date.now().toString(36); } };

/* Start a Stripe Checkout. Resolves to { ok, url } (the page to go to) or { ok: false, error }. */
export const startCheckout = ({ pass, market, variant, code }) => call("POST", "/checkout", { pass, market, variant: variant || undefined, code: code || undefined, consent: true, requestId: requestId() }, true);
export const confirmSession = (id) => call("GET", "/session?id=" + encodeURIComponent(id));
/* Stripe's billing page for the subscription started with this Checkout session (cancel, change card). { ok, url }. */
export const openPortal = (ref) => call("POST", "/portal", { ref });
export const checkCode = (code) => call("POST", "/code", { code });
export const redeemCode = (code) => call("POST", "/redeem", { code }, true);
/* After sign-in: attach this device's earlier purchases to the account. extra: a RevenueCat anonymous id. */
export const claimRefs = (extra) => { const refs = webRefs().concat(extra ? [extra] : []); return refs.length ? call("POST", "/claim", { refs }, true) : Promise.resolve({ ok: true, claimed: 0 }); };
