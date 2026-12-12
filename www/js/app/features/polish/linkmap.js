/* One map from an outside address to a place in the app, for universal links (iOS), App Links (Android) and
   notification taps (deepLinks flag; docs/store-polish.md). Pure: no imports, no browser globals, so the Node script
   scripts/app-links.mjs builds apple-app-site-association from the same lists the app routes with.

   Everything is a "route": a short string the app knows how to open.
     "<view>"                  a screen, such as "trial" or "me" (only views that are registered, never take or intro)
     "partner=CODE", "invite=CODE", "take=..."   the link routes main.js and the partner portal already handle
     "verify.html?code=CODE"   the certificate check page
   routeOfUrl() turns an https address into a route (or "" to ignore it); routeOfNotification() does the same for a
   notification's data (its route, or the #view or link in its url), falling back to the trial screen as before. */

/* Link routes that carry a value (the website handles them through location.hash). */
export const VALUE_ROUTES = ["partner", "invite", "take"];
/* Screens a web address may open in the app. apple-app-site-association claims exactly these fragments, so on iPhone
   any other address on the site (sign-in links included) keeps opening in the browser. */
export const LINK_VIEWS = ["road", "trial", "learn", "test", "me", "pass", "practise", "thisweek", "checkin", "companion", "lifecycle", "notify"];
/* Never opened from outside: the hand-over screen needs its link's data, and the first run is not a destination. */
export const NEVER_VIEWS = ["take", "intro"];

const VALUE = /^(partner|invite|take)=[^\s<>"']{1,4000}$/;
const CODE = /^[A-Za-z0-9_-]{1,64}$/;
const VIEW = /^[a-z][\w-]{0,40}$/;

const parse = (u, base) => { try { return new URL(String(u || ""), base); } catch (e) { return null; } };
const hostOk = (u, hosts) => !!u && u.protocol === "https:" && (hosts || []).map((h) => String(h).toLowerCase()).includes(u.hostname.toLowerCase());
const viewOk = (v, views) => VIEW.test(v) && !NEVER_VIEWS.includes(v) && (views || []).includes(v);

/* Route of a fragment ("#partner=X", "#me", "#home"). */
function routeOfHash(hash, views, { allowTake = true, linkViewsOnly = true } = {}) {
  let h = String(hash || "").replace(/^#/, "");
  if (h === "home") h = "road";
  if (VALUE.test(h)) return !allowTake && h.startsWith("take=") ? "" : h;
  if (viewOk(h, views) && (!linkViewsOnly || LINK_VIEWS.includes(h))) return h;
  return "";
}

/* An https address on one of the site's hosts -> a route, or "" (ignored: the app stays where it is). */
export function routeOfUrl(url, hosts, views) {
  const u = parse(url);
  if (!hostOk(u, hosts)) return "";
  if (/\/verify\.html$/.test(u.pathname)) {
    const code = u.searchParams.get("code") || "";
    return "verify.html" + (CODE.test(code) ? "?code=" + encodeURIComponent(code) : "");
  }
  return routeOfHash(u.hash, views);
}

/* A notification's data ({ route, url }) -> a route. A route it names wins; otherwise the #view in its url (relative,
   as the website's Web Push sends it, or an https link on the site, which may also carry an invitation). Never the
   hand-over or the first run; anything unknown opens the trial screen, as it always has. */
export function routeOfNotification(data, hosts, views) {
  const d = data && typeof data === "object" ? data : {};
  if (typeof d.route === "string" && d.route) {
    const r = routeOfHash(d.route.replace(/^\.?\/?#/, ""), views, { allowTake: false, linkViewsOnly: false });
    if (r) return r;
  }
  if (typeof d.url === "string" && d.url) {
    const abs = /^https:/i.test(d.url) ? parse(d.url) : null;
    if (abs) {
      if (hostOk(abs, hosts)) {
        const r = /\/verify\.html$/.test(abs.pathname) ? routeOfUrl(d.url, hosts, views) : routeOfHash(abs.hash, views, { allowTake: false, linkViewsOnly: false });
        if (r) return r;
      }
    } else {
      const m = /#([\w=-]+)/.exec(d.url);
      const r = m ? routeOfHash(m[1], views, { allowTake: false, linkViewsOnly: false }) : "";
      if (r) return r;
    }
  }
  return "trial";
}

/* What a route asks for: { view }, { hash } (a link route) or { page } (the certificate check), or null. */
export function targetOf(route, views) {
  const r = String(route || "");
  if (/^verify\.html(\?code=[A-Za-z0-9_-]{1,64})?$/.test(r)) return { page: r };
  if (VALUE.test(r)) return { hash: r };
  if (viewOk(r, views)) return { view: r };
  return null;
}

/* apple-app-site-association "components" for a site served from pathPrefix ("/" at the root of its domain). */
export function aasaComponents(pathPrefix = "/") {
  const p = pathPrefix.endsWith("/") ? pathPrefix : pathPrefix + "/";
  const out = [{ "/": p + "verify.html", "?": { code: "*" }, comment: "Certificate check" }];
  const names = { partner: "Partner invitation", invite: "Household invitation", take: "Hand-over link" };
  for (const page of [p, p + "index.html"]) {
    for (const v of VALUE_ROUTES) out.push({ "/": page, "#": v + "=*", comment: names[v] });
    for (const v of LINK_VIEWS) out.push({ "/": page, "#": v, comment: "Screen: " + v });
  }
  return out;
}
