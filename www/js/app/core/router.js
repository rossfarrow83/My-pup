/* Views, tabs and the top bar: go(view), render(), and the view registry (core/registry.js). */
import { localFrom, setLocalFrom } from "../features/local.js";
import { breed } from "../features/match.js";
import { allPassed } from "../features/screens.js";
import { t, whenStrings } from "./i18n.js";
import { laterFailed, laterPending } from "./lazy.js";
import { plateSvg } from "./mark.js";
import { VIEWS, VIEW_TABS, registerClick, runHooks, waitingView } from "./registry.js";
import { S, save } from "./state.js";
import { $, esc, focusKey, focusView, restoreFocus } from "./ui.js";

export const TAB_ICONS = {
  road: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 22 C8 16 16 15 16 10 S10 4 10 2" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="16" cy="10" r="2.2" fill="currentColor"/></svg>`,
  trial: `<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="15.5" rx="5" ry="4.2" fill="currentColor"/><ellipse cx="5.6" cy="10" rx="2" ry="2.6" fill="currentColor"/><ellipse cx="9.4" cy="6.2" rx="2" ry="2.6" fill="currentColor"/><ellipse cx="14.6" cy="6.2" rx="2" ry="2.6" fill="currentColor"/><ellipse cx="18.4" cy="10" rx="2" ry="2.6" fill="currentColor"/></svg>`,
  learn: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.5 C6 4.5 9 4.8 12 6.5 C15 4.8 18 4.5 21 5.5 V19 C18 18 15 18.3 12 20 C9 18.3 6 18 3 19 Z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/><path d="M12 6.5 V20" stroke="currentColor" stroke-width="2"/></svg>`,
  me: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M4 21 C5 15.5 19 15.5 20 21" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>`
};
/* ---------- Views ---------- */
export function updateTop() {
  const passed = allPassed();
  $("#top").innerHTML = `<div class="mark">${plateSvg(passed ? "P" : "L", passed ? t("mark.p_plate_passed") : t("mark.l_plate_learner_owner"))}</div>
    <div class="brand"><b>${t("router.brand_name")}</b><span>${passed ? t("router.passed") : t("router.learner_owner")}${S.pup.name ? " · " + esc(S.pup.name) : breed() ? " · " + esc(breed().name) : ""}</span></div>
    <div class="xp" aria-label="${t("router.points", { count: S.xp })}">${t("router.pts", { count: S.xp })}</div>`;
}
/* Four tabs. Older screens keep their own names (and deep links) and sit under one of the four. */
export const TABS = [];
whenStrings(() => { TABS.length = 0; TABS.push(["road", t("router.road")], ["trial", t("router.puppy")], ["learn", t("router.learn")], ["me", t("router.me")]); });
/* The tab a view sits under, as registered with registerView(name, fn, { tab }). */
export const tabOf = (v) => { const t = VIEW_TABS[v]; return (typeof t === "function" ? t() : t) || "road"; };
export function tabs() {
  $("#tabs").setAttribute("aria-label", t("router.sections"));
  $("#tabs").innerHTML = TABS.map(([id, l]) => `<button class="tab" data-go="${id}" ${tabOf(S.view) === id ? 'aria-current="page"' : ""}>${TAB_ICONS[id]}<span>${l}</span></button>`).join("");
}
export function afterRender() {}
export function setHash(v) { if (location.hash !== "#" + v) { try { history.replaceState(null, "", "#" + v); } catch (e) { location.hash = v; } } }
export function go(v) { if (v === "home") v = "road"; S.view = v; if (v !== "learn") S.learn.open = null; if (v !== "test") S.prac.on = false; save(); render(); $("#view").scrollTop = 0; setHash(v); focusView(); }
registerClick((d) => d.go, (d, b, e) => {
  if (d.go === "local") setLocalFrom(S.view === "me" ? "me" : S.view === "local" ? localFrom : "road"); if (d.go === "learn" && S.view === "learn" && b.classList.contains("tab")) S.learn.open = null; return go(d.go);
}, 20);
/* While the flag-gated modules that load after the first screen are on their way (core/lazy.js), only the Road and
   the first run are drawn: every other screen may hold a card, a view or a lock from one of them. Any other screen
   shows this instead (the top and tabs in place, a heading for focusView() and a status line), and main.js draws it
   again once they have run. A screen one of them adds is not known yet, so it is not sent back to the Road. */
const FIRST_VIEWS = ["road", "intro"];
export const waitsForLater = (v) => laterPending() && !FIRST_VIEWS.includes(v);
function laterLoadingHtml() {
  const tab = TABS.find(([id]) => id === tabOf(S.view));
  return `<div id="later-loading" aria-busy="true"><h1 class="sr-only">${esc(tab ? tab[1] : t("router.road"))}</h1><div class="card" role="status"><p>${t("router.loading")}</p></div></div>`;
}
/* A screen whose module could not be loaded after the first screen (core/lazy.js laterFailed: a file that did not
   arrive) says so, with Try again (features/robust.js reloads the page), instead of quietly showing the Road. */
const screenFailed = (v) => !VIEWS[v] && laterFailed.length > 0 && !FIRST_VIEWS.includes(v) && !laterPending();
function failedHtml() {
  const tab = TABS.find(([id]) => id === tabOf(S.view));
  return `<div id="later-failed"><h1 class="h2">${esc(tab ? tab[1] : t("router.road"))}</h1><div class="card"><p>${t("robust.screen_failed")}</p><button class="btn" data-act="rbreload">${t("robust.try_again")}</button></div></div>`;
}
export function render() {
  if (S.view === "home") S.view = "road";
  if (!VIEWS[S.view] && !waitsForLater(S.view) && !screenFailed(S.view)) S.view = "road";
  if (S.view === "intro" && S.onboard.done && !S.onboard.replay) S.view = "road";
  const keep = focusKey();
  runHooks("before");
  updateTop(); tabs();
  $("#app").classList.toggle("intro", S.view === "intro");
  $("#view").innerHTML = waitsForLater(S.view) ? waitingView(S.view, laterLoadingHtml) : screenFailed(S.view) ? failedHtml() : VIEWS[S.view]();
  runHooks("after");
  afterRender();
  restoreFocus(keep);
}
