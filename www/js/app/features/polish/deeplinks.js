/* One router for universal links (iOS), App Links (Android) and notification taps (deepLinks flag, off by default;
   docs/store-polish.md). The map itself is features/polish/linkmap.js (pure, shared with scripts/app-links.mjs).

   With the flag on:
   - links: with appLinks on too, in the iOS and Android apps, this listens for the address that opened the app
     (@capacitor/app "appUrlOpen" and getLaunchUrl) in place of features/store/links.js (which then stands down), on the
     same hosts (brand.json siteUrl, config.js appLinkHosts). Besides the invitation, hand-over and certificate links it
     already followed, a link to one of the screens in LINK_VIEWS (https://<site>/#me) opens that screen.
   - notification taps: with nativePush on, notify/index.js and notify/push.js call notifyExt.routeTo(notifyExt.routeOf(
     data)); this replaces both with the same map, so a reminder may also carry a full link on the site (an invitation).
     Unknown routes still open the trial screen; the hand-over and the first run are still never opened.
   Either way the route opens the same way: a screen with go() (held until the app is interactive on a cold start), a
   link route through location.hash (main.js's usual hashchange handler, as on the website), the certificate check page
   with location.href. A link that arrives twice (launch address and appUrlOpen) is followed once.
   With the flag off this module is not fetched and both old paths are unchanged. */
import { flag } from "../../core/flags.js";
import { VIEWS, onBoot } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { notifyExt, whenScreen } from "../screens-ext.js";
import { plugin } from "../store/native.js";
import { linkHosts } from "../store/links.js";
import { routeOfNotification, routeOfUrl, targetOf } from "./linkmap.js";

export const DL_ON = flag("deepLinks") === true;
const views = () => Object.keys(VIEWS);
/* fn() once the course's screens are in (they may load after the first screen), so their views can be opened. */
export const dlWhenViews = (fn) => whenScreen("me", fn);

/* The route an outside address or a notification asks for ("" for an address to ignore). */
export const dlRouteOfUrl = (url) => routeOfUrl(url, linkHosts(), views());
export const dlRouteOfNotification = (data) => routeOfNotification(data, linkHosts(), views());

let last = { key: "", at: 0 };
/* Opens a route. Returns false when there is nothing to open. On a cold start it waits until the first screen is
   on and answers taps (TR.interactive), checking every 50 ms for up to 30 seconds. */
export function dlOpen(route, tries = 0) {
  const t = targetOf(route, views()); if (!t) return false;
  if (!(window.TR && window.TR.interactive)) { if (tries < 600) setTimeout(() => dlOpen(route, tries + 1), 50); return true; }
  if (t.page) { location.href = t.page; return true; }
  if (t.hash) { if (location.hash.slice(1) === t.hash) location.hash = ""; location.hash = t.hash; return true; }
  if (S.view !== t.view) go(t.view); else render();
  return true;
}
/* An address that opened the app. */
export function dlOpenUrl(url) {
  const r = dlRouteOfUrl(url); if (!r) return false;
  if (last.key === String(url) && Date.now() - last.at < 3000) return true;
  last = { key: String(url), at: Date.now() };
  return dlOpen(r);
}

if (DL_ON) {
  /* Notification taps (notify/index.js and notify/push.js go through notifyExt). Kept as routes, so the "|| 'trial'"
     fallback in those callers still applies. */
  notifyExt.routeOf = (data) => dlRouteOfNotification(data);
  notifyExt.routeTo = (route) => { if (!dlOpen(route)) dlOpen("trial"); };
  onBoot(() => {
    if (flag("appLinks") !== true) return;
    const app = plugin("App"); if (!app) return;
    try {
      const r = app.addListener("appUrlOpen", (e) => { dlWhenViews(() => dlOpenUrl(e && e.url)); });
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch (e) { /* links open the website instead */ }
    try {
      const p = app.getLaunchUrl();
      if (p && typeof p.then === "function") p.then((l) => { if (l && l.url) setTimeout(() => dlWhenViews(() => dlOpenUrl(l.url)), 0); }, () => {});
    } catch (e) { /* no launch address */ }
  });
}
