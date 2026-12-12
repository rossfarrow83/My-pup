/* Universal links (iOS) and App Links (Android) (appLinks flag, off by default; docs/store-review.md).

   When someone taps one of the site's links on a phone with the app installed, the system opens the app instead of
   the browser, if the site publishes www/.well-known/apple-app-site-association and assetlinks.json and the app is
   built with the matching entitlement and intent filter. @capacitor/app then reports the address ("appUrlOpen", or
   getLaunchUrl when the link started the app) and it is routed here to the same places the website uses:
     .../#partner=CODE   a partner invitation (features/partners/invite.js, registerLinkRoute("partner"))
     .../#invite=CODE    a household invitation (main.js)
     .../#take=...       a hand-over (main.js)
     .../verify.html?code=CODE   the certificate check page, opened inside the app.
   Only addresses on the site's own host (brand.json siteUrl, or config.js appLinkHosts for a custom domain) are
   followed; anything else is ignored. Setting location.hash goes through main.js's usual hashchange handler, so a
   link opened in the app behaves exactly as it does on the website. With the flag off, or on the website, nothing
   here runs. */
import { BRAND } from "../../core/brand.js";
import { flag } from "../../core/flags.js";
import { onBoot } from "../../core/registry.js";
import { HOSTED } from "../../core/site.js";
import { plugin } from "./native.js";

export const ON = flag("appLinks") && flag("deepLinks") !== true;   // deepLinks: features/polish/deeplinks.js listens instead
const HASH = /^(partner|invite|take)=[^\s<>"']{1,4000}$/;
const CODE = /^[A-Za-z0-9_-]{1,64}$/;

export function linkHosts() {
  const c = window.TR_CONFIG || {}, out = [];
  [BRAND.siteUrl, HOSTED].forEach((u) => { try { if (u) out.push(new URL(u).hostname.toLowerCase()); } catch (e) { /* not an address */ } });
  (Array.isArray(c.appLinkHosts) ? c.appLinkHosts : []).forEach((h) => { if (typeof h === "string" && /^[a-z0-9.-]+$/i.test(h)) out.push(h.toLowerCase()); });
  return out;
}

/* Where an opened address should go: { hash } for the app's own routes, { page } for verify.html, or null. */
export function routeFor(url) {
  let u; try { u = new URL(String(url || "")); } catch (e) { return null; }
  if (u.protocol !== "https:" || !linkHosts().includes(u.hostname.toLowerCase())) return null;
  if (/\/verify\.html$/.test(u.pathname)) {
    const code = u.searchParams.get("code") || "";
    return { page: "verify.html" + (CODE.test(code) ? "?code=" + encodeURIComponent(code) : "") };
  }
  const h = u.hash.replace(/^#/, "");
  return HASH.test(h) ? { hash: h } : null;
}

let last = { url: "", at: 0 };
export function openUrl(url) {
  const r = routeFor(url); if (!r) return false;
  /* A link that starts the app can arrive twice (launch address and appUrlOpen): follow it once. */
  if (last.url === url && Date.now() - last.at < 3000) return true;
  last = { url, at: Date.now() };
  if (r.page) { location.href = r.page; return true; }
  if (location.hash.slice(1) === r.hash) { location.hash = ""; }   // the same link twice still opens it
  location.hash = r.hash;
  return true;
}

if (ON) {
  onBoot(() => {
    const app = plugin("App"); if (!app) return;
    try {
      const r = app.addListener("appUrlOpen", (e) => { openUrl(e && e.url); });
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch (e) { /* links open the website instead */ }
    try {
      const p = app.getLaunchUrl();
      if (p && typeof p.then === "function") p.then((l) => { if (l && l.url) setTimeout(() => openUrl(l.url), 0); }, () => {});
    } catch (e) { /* no launch address */ }
  });
}
