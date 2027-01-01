/* Notifications, first-class and the same on the web and in the apps (nativePush flag, off by default; loaded with
   later(...) in main.js, so with the flag off nothing here is fetched and every reminder works exactly as before).
   docs/notifications.md is the full description.

   Every feature that reminds goes through this one module (features/trial/reminders.js notifyExt):
   - the live trials (the hour-by-hour trial, the simulation's and the kitten's) hand over their moments ("live");
   - the companion hands over the care dates the person entered ("dates");
   - a check-in the person agreed to (checkins flag) gets one nudge on the day it is due ("checkins"), here;
   - meet-ups (meetups flag) hand over the day-before reminders of the meet-ups the person is going to ("meetups").
   It then
   - asks once, explain-first: a card says what will come and when before the system prompt; never on the first
     launch on its own, and after "Not now" it does not offer again for 7 days;
   - keeps per-category switches, quiet hours (22:00 to 07:00 by default; only night wakings the person opted into
     come in them) and a daily cap, all in Me (features/notify/policy.js does the sums);
   - schedules everything together with @capacitor/local-notifications (each source keeps its own ids, so cancelling
     one source never touches another), at most 60 at a time (iOS keeps 64);
   - opens the right screen when a reminder is tapped, whether the app was running or not (route in extra).
   Settings stay on this phone (trialrun.notify.v1), not in the synced progress. Remote push for the native apps:
   features/notify/push.js. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { VIEWS, onAfterRender, onBoot, onChange, registerAction, registerMeCard, registerView, showMeCard } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, meHead, meSubHead, toast } from "../../core/ui.js";
import { longDate, pad2 } from "../../core/util.js";
import { lnPlugin, notifyExt, screenMod, shared, webNote, whenScreen } from "../screens-ext.js";
import { NOTIFY_CAPS, NOTIFY_CATS, notifyDefaults, notifyAllowNow, notifyPlan } from "./policy.js";
import { onOtherTab } from "../../core/tabs.js";
registerMeCard("nt-me", "reminders");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("notify");

export const NOTIFY_KEY = "trialrun.notify.v1";
export const NT_NOT_NOW_MS = 7 * 864e5;
export const NT_MAX_PENDING = 60;
/* Notification ids each source owns (the live trial 41000-41999, the companion 43000-43099, check-ins 44000-44009, meet-ups 45000-45049, the lifecycle countdown 46000-46009, the first run's one reminder 47000, onboarding2 flag). */
export const NT_RANGES = { live: [41000, 1000], dates: [43000, 100], checkins: [44000, 10], lifecycle: [46000, 10], meetups: [45000, 50], onboarding2: [47000, 1] };
const CHECKIN_ID = 44000, CHECKIN_HOUR = 10;

/* ---------- What is kept on this phone ---------- */
let mem = null;
export function ntPrefs() {
  if (mem) return mem;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(NOTIFY_KEY) || "null"); } catch (e) { d = null; }
  const def = notifyDefaults();
  mem = d && typeof d === "object" && d.v === 1 ? d : { v: 1 };
  mem.cats = Object.assign(def.cats, mem.cats && typeof mem.cats === "object" ? mem.cats : {});
  mem.quiet = mem.quiet && typeof mem.quiet === "object" ? mem.quiet : def.quiet;
  if (!NOTIFY_CAPS.includes(mem.cap)) mem.cap = def.cap;
  mem.notNowAt = +mem.notNowAt || 0;
  mem.launches = +mem.launches || 0;
  if (!mem.shown || typeof mem.shown !== "object") mem.shown = { day: "", n: 0 };
  return mem;
}
/* Another tab or window saved the settings (core/tabs.js): read them again. */
onOtherTab(NOTIFY_KEY, () => { mem = null; return true; });
export function ntKeep() { try { localStorage.setItem(NOTIFY_KEY, JSON.stringify(ntPrefs())); } catch (e) { /* this visit only */ } }
const policyPrefs = () => { const p = ntPrefs(); return { cats: p.cats, quiet: p.quiet, cap: p.cap }; };
export const ntCoolingOff = (now = Date.now()) => !!ntPrefs().notNowAt && now - ntPrefs().notNowAt < NT_NOT_NOW_MS;
export const ntFirstLaunch = () => ntPrefs().launches <= 1;

/* ---------- Where notifications can be shown ---------- */
export const ntKind = () => (lnPlugin() ? "native" : webNote() ? "web" : null);
/* "granted" | "denied" | "prompt" | "unsupported", as last checked (ntPerm()) */
export const NT = { perm: "prompt", ask: null, msg: "" };
export async function ntPerm() {
  const k = ntKind();
  if (!k) return (NT.perm = "unsupported");
  try {
    if (k === "native") { const ln = lnPlugin(), p = typeof ln.checkPermissions === "function" ? await ln.checkPermissions() : null; const d = p && p.display; NT.perm = d === "granted" ? "granted" : d === "denied" ? "denied" : "prompt"; }
    else NT.perm = Notification.permission === "granted" ? "granted" : Notification.permission === "denied" ? "denied" : "prompt";
  } catch (e) { NT.perm = "prompt"; }
  return NT.perm;
}
async function systemPrompt() {
  const k = ntKind();
  try {
    if (k === "native") { const p = await lnPlugin().requestPermissions(); NT.perm = p && p.display === "granted" ? "granted" : "denied"; }
    else if (k === "web") { const p = await Notification.requestPermission(); NT.perm = p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt"; }
  } catch (e) { NT.perm = "denied"; }
  return NT.perm;
}

/* ---------- One permission flow: explain first, then the system prompt ---------- */
/* What a feature calls instead of asking the system itself. Resolves "granted", "denied" or "later" (not now, or the
   person went elsewhere). cat: the category the feature is asking for, switched on when they allow. */
export async function ntAsk(cat) {
  const st = await ntPerm();
  if (st === "granted") { turnOn(cat); return "granted"; }
  if (st === "denied" || st === "unsupported") return "denied";
  if (NT.ask) NT.ask.resolve("later");
  return new Promise((resolve) => { NT.ask = { cat, back: S.view === "notify" ? "me" : S.view, resolve }; go("notify"); });
}
function turnOn(cat, nights) {
  const p = ntPrefs();
  if (cat && NOTIFY_CATS.includes(cat)) p.cats[cat] = true;
  if (nights) p.cats.nights = true;
  ntKeep();
}
/* "Allow notifications" on the explain card (the screen, or the offer on the trial screen). */
async function allow() {
  const a = NT.ask, nights = !!($("#nt-nights") && $("#nt-nights").checked);
  const st = await systemPrompt();
  if (st === "granted") { ntPrefs().notNowAt = 0; turnOn(a ? a.cat : "moments", nights); ntReschedule(); } else ntKeep();
  if (a) { NT.ask = null; a.resolve(st === "granted" ? "granted" : "denied"); go(a.back || "me"); return; }
  /* The offer on the trial screen: the live trial's own reminders switch on as if its button had been pressed. */
  const R = screenMod("trialReminders");   // drawn only once the course's screens are in (core/router.js)
  if (st !== "prompt" && R) { if (ntKind() === "native") await R.remindOn(); else await R.remindWeb(); }
  render();
}
function notNow() {
  const a = NT.ask;
  ntPrefs().notNowAt = Date.now(); ntKeep();
  toast(t("notify.ask.later_toast"));
  if (a) { NT.ask = null; a.resolve("later"); go(a.back || "me"); return; }
  render();
}

const hh = (h) => pad2(h) + ":00";
const quietLine = () => { const q = ntPrefs().quiet; return q.from == null || q.from === q.to ? t("notify.ask.no_quiet") : t("notify.ask.quiet", { from: hh(q.from), to: hh(q.to) }); };
/* A live trial is running on this phone (its reminder settings, or null). */
const liveRem = () => { try { const R = screenMod("trialReminders"); return R ? R.remOf() : null; } catch (e) { return null; } };   // none before the screens are in
function explainHtml(cat, offer) {
  const why = ["moments", "dates", "checkins"].includes(cat) ? cat : "general";
  const nights = cat === "moments" && liveRem() ? `<label class="check"><input type="checkbox" id="nt-nights"${ntPrefs().cats.nights ? " checked" : ""}> ${t("notify.ask.nights")}</label>` : "";
  return `<p>${t("notify.ask.why." + why)}</p><p>${quietLine()}</p><p>${t("notify.ask.cap", { count: ntPrefs().cap })}</p>${nights}
    <p class="small">${ntKind() === "native" ? t("notify.ask.next_phone") : t("notify.ask.next_browser")}</p>
    <div class="row wrap"><button class="btn" data-act="ntallow">${t("notify.ask.allow")}</button><button class="btn ghost" data-act="ntlater">${t("notify.ask.not_now")}</button></div>`
    + (offer ? "" : `<p class="small">${t("notify.ask.change_in_me")}</p>`);
}
function vAsk() {
  const a = NT.ask;
  return `<h1 class="h2" id="nt-ask-h">${t("notify.ask.title")}</h1><div class="card" id="nt-ask">${explainHtml(a ? a.cat : null, false)}</div>`;
}
registerView("notify", vAsk, { tab: "me" });
registerAction("ntallow", () => { allow(); });
registerAction("ntlater", () => { notNow(); });

/* The offer on the trial screen while a live trial runs and reminders are not on: the same explain card. Never on the
   first launch, never while "Not now" holds, never once the system has been asked. */
function offerWanted() {
  const R = liveRem();
  if (!R || NT.perm !== "prompt" || ntFirstLaunch() || ntCoolingOff()) return false;
  return ntKind() === "native" ? R.native === "off" : ntKind() === "web" ? R.web === "off" : false;
}
const offerHtml = () => `<div class="card" id="nt-offer" role="region" aria-labelledby="nt-offer-h"><h3 id="nt-offer-h">${t("notify.offer.title")}</h3>${explainHtml("moments", true)}</div>`;

/* ---------- Scheduling: every source together ---------- */
const SOURCES = new Map();
export let NT_PLANNED = [];
const ours = (id) => Object.values(NT_RANGES).some(([a, n]) => id >= a && id < a + n);
let chain = Promise.resolve();
export function ntSubmit(source, items) { SOURCES.set(source, Array.isArray(items) ? items : []); return ntReschedule(); }
export function ntReschedule() { const p = chain.then(applyNow); chain = p.catch(() => ({})); return chain; }
/* The check-in nudge (checkins flag): 10:00 on the day the next check-in the person agreed to is due. Read from the
   check-ins module through window.TR, so this module never loads it. */
function checkinItems(now) {
  const T = window.TR || {};
  if (!flag("checkins") || typeof T.ciNextDue !== "function" || typeof T.ciMine !== "function") return [];
  let next = null; try { const st = T.ciMine(); if (st && st.consent) next = T.ciNextDue(st, now); } catch (e) { next = null; }
  if (!next || !next.date) return [];
  const [y, m, d] = next.date.split("-").map(Number), at = new Date(y, m - 1, d, CHECKIN_HOUR).getTime();
  return [{ id: CHECKIN_ID, at, win: 8 * 60, cat: "checkins", route: "checkin", title: t("notify.checkin.title"), body: t("notify.checkin.body"), extra: { checkin: next.wave } }];
}
export function ntWanted(now = Date.now()) {
  const all = [];
  for (const list of SOURCES.values()) all.push(...list);
  all.push(...checkinItems(now));
  return notifyPlan(all, policyPrefs(), now).slice(0, NT_MAX_PENDING);
}
async function applyNow() {
  const ln = lnPlugin(); if (!ln) return {};
  let ids = [];
  if (typeof ln.getPending === "function") { try { const p = await ln.getPending(); ids = ((p && p.notifications) || []).map((n) => +n.id).filter(ours); } catch (e) { ids = []; } }
  else ids = Object.values(NT_RANGES).flatMap(([a, n]) => Array.from({ length: Math.min(n, 200) }, (x, i) => a + i));
  if (ids.length && typeof ln.cancel === "function") await ln.cancel({ notifications: ids.map((id) => ({ id })) });
  if ((await ntPerm()) !== "granted") { NT_PLANNED = []; return {}; }
  const list = ntWanted();
  NT_PLANNED = list;
  if (!list.length) return {};
  const r = await ln.schedule({ notifications: list.map((x) => ({ id: x.id, title: x.title, body: x.body, schedule: { at: new Date(x.at), allowWhileIdle: true },
    extra: Object.assign({}, x.extra || {}, { route: x.route || "", cat: x.cat }) })) });
  return r || {};
}
/* For the tests and the console: what is scheduled now. */
export const notifyPlanned = () => NT_PLANNED.map((x) => ({ id: x.id, at: x.at, cat: x.cat, route: x.route, title: x.title, shifted: !!x.shifted }));

/* Browser notifications while a tab is open: the same categories, quiet hours and cap. */
function webGate(n, tag) {
  const cat = (n && n.cat) || (/night/.test(String(tag)) ? "nights" : "moments"), p = ntPrefs(), day = new Date().toDateString();
  if (p.shown.day !== day) p.shown = { day, n: 0 };
  if (!notifyAllowNow(cat, policyPrefs(), Date.now(), p.shown.n)) return false;
  p.shown.n++; ntKeep();
  return true;
}

/* ---------- Tapping a reminder: the right screen, warm or cold start ---------- */
let pendingRoute = null;
/* fn() once the course's screens are in (they may load after the first screen), so a tap can open one of them. */
export const ntWhenViews = (fn) => whenScreen("me", fn);
export function ntRouteTo(route) {
  const r = String(route || "").replace(/^\.?\/?#/, "");
  const v = VIEWS[r] && r !== "take" && r !== "intro" ? r : "trial";
  if (!(window.TR && window.TR.interactive)) { pendingRoute = v; return; }
  if (S.view !== v) go(v); else render();
}
export function ntRouteOf(data) {
  if (!data || typeof data !== "object") return "";
  if (typeof data.route === "string" && data.route) return data.route;
  if (typeof data.url === "string") { const m = /#([\w-]+)/.exec(data.url); if (m) return m[1]; }
  return "";
}
function listen() {
  const ln = lnPlugin(); if (!ln || typeof ln.addListener !== "function") return;
  try {
    const r = ln.addListener("localNotificationActionPerformed", (a) => { const n = a && a.notification; ntWhenViews(() => notifyExt.routeTo(notifyExt.routeOf(n && n.extra) || "trial")); });   // ntRouteTo unless deepLinks (features/polish/deeplinks.js)
    if (r && typeof r.catch === "function") r.catch(() => {});
  } catch (e) { /* no listener: the reminder still opens the app */ }
}

/* ---------- Me: the Notifications card ---------- */
const catShown = (c) => {
  if (c === "checkins") return flag("checkins");
  if (c === "seasonal") return flag("seasons");
  if (c === "dates") return flag("companion");
  if (c === "lifecycle") return flag("lifecycle");
  if (c === "meetups") return flag("meetups");
  if (c === "handovers") return flag("liveHouseholds") || shared();   // the server's reminders need live households
  return true;
};
function statusHtml() {
  const k = ntKind();
  if (!k) return `<p class="small">${t("notify.me.unsupported")}</p>`;
  if (NT.perm === "granted") return `<p class="small">${k === "native" ? t("notify.me.on_phone") : t("notify.me.on_browser")}</p>`;
  if (NT.perm === "denied") return `<p class="small">${k === "native" ? t("notify.me.denied_phone") : t("notify.me.denied_browser")}</p>`;
  const later = ntCoolingOff() ? `<p class="small">${t("notify.me.not_now", { date: longDate(ntPrefs().notNowAt + NT_NOT_NOW_MS) })}</p>` : "";
  return `${later}<button class="btn ghost" data-act="ntturnon">${t("notify.me.turn_on")}</button>`;
}
export function ntMeCardHtml() {
  const p = ntPrefs(), q = p.quiet, none = q.from == null || q.from === q.to;
  const cats = NOTIFY_CATS.filter(catShown).map((c) => `<label class="check"><input type="checkbox" data-ntcat="${c}"${p.cats[c] ? " checked" : ""} aria-describedby="nt-h-${c}"> ${t("notify.cat." + c)}</label><p class="small" id="nt-h-${c}">${t("notify.cat_hint." + c)}</p>`).join("");
  const hours = Array.from({ length: 24 }, (x, h) => h);
  const opt = (v, cur, label) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${label}</option>`;
  const push = typeof notifyExt.pushHtml === "function" ? notifyExt.pushHtml() : "";
  return `<div class="card" id="nt-me">${meHead(t("notify.me.title"))}${statusHtml()}
    <fieldset class="nt-cats"><legend>${t("notify.me.cats")}</legend>${cats}</fieldset>
    ${meSubHead(t("notify.me.quiet_title"))}<p class="small" id="nt-quiet-text">${t("notify.me.quiet_text")}</p>
    <div class="pair"><div><label for="nt-qf">${t("notify.me.from")}</label><select id="nt-qf" class="sel" aria-describedby="nt-quiet-text">${opt("", none ? "" : q.from, t("notify.me.no_quiet"))}${hours.map((h) => opt(h, none ? "" : q.from, hh(h))).join("")}</select></div>
    <div><label for="nt-qt">${t("notify.me.to")}</label><select id="nt-qt" class="sel"${none ? " disabled" : ""}>${hours.map((h) => opt(h, none ? 7 : q.to, hh(h))).join("")}</select></div></div>
    <label for="nt-cap">${t("notify.me.cap_label")}</label><select id="nt-cap" class="sel">${NOTIFY_CAPS.map((n) => opt(n, p.cap, t("notify.me.cap_n", { count: n }))).join("")}</select>
    ${push}<p class="small" id="nt-msg" role="status" aria-live="polite">${esc(NT.msg)}</p></div>`;
}
function placeMe() {
  if (S.view !== "me" || $("#nt-me")) return;
  const settings = document.querySelector('#view [data-act="sound"]'), card = settings && settings.closest(".card");
  if (card) card.insertAdjacentHTML("beforebegin", ntMeCardHtml());
  else { const v = $("#view"); if (v) v.insertAdjacentHTML("beforeend", ntMeCardHtml()); }
}
export function ntRedrawMe() { const n = $("#nt-me"); if (n) n.outerHTML = ntMeCardHtml(); }
function changed(msg) {
  ntKeep(); NT.msg = msg || t("notify.me.saved");
  const m = $("#nt-msg"); if (m) m.textContent = NT.msg;
  ntReschedule();
  if (typeof notifyExt.prefsChanged === "function") notifyExt.prefsChanged(ntPrefs());
}
registerAction("ntturnon", () => { ntAsk(null).then(() => { if (S.view === "me") { render(); showMeCard("nt-me", { focus: true }); } }); });
onChange("[data-ntcat]", (el) => { const c = el.dataset.ntcat; if (!NOTIFY_CATS.includes(c)) return; ntPrefs().cats[c] = !!el.checked; changed(); });
onChange("#nt-qf, #nt-qt", () => {
  const f = $("#nt-qf").value, to = +$("#nt-qt").value, p = ntPrefs();
  p.quiet = f === "" ? { from: null, to: null } : { from: +f, to };
  const sel = $("#nt-qt"); if (sel) sel.disabled = f === "";
  changed();
});
onChange("#nt-cap", (el) => { const n = +el.value; if (NOTIFY_CAPS.includes(n)) { ntPrefs().cap = n; changed(); } });

/* ---------- Wiring ---------- */
notifyExt.submit = ntSubmit;
notifyExt.ask = ntAsk;
notifyExt.tap = true;
notifyExt.web = webGate;
notifyExt.prefs = ntPrefs;
notifyExt.redraw = ntRedrawMe;
notifyExt.routeTo = ntRouteTo;
notifyExt.routeOf = ntRouteOf;
ntPrefs().launches++; ntKeep();
listen();
onBoot(() => {
  ntPerm().then(() => { if (S.view === "me" || S.view === "trial") render(); ntReschedule(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") ntPerm().then(ntReschedule); });
});
let lastView = null;
onAfterRender(() => {
  if (pendingRoute) { const r = pendingRoute; pendingRoute = null; setTimeout(() => ntRouteTo(r), 0); }
  /* Went somewhere else from the explain screen: the same as "not now" for that request, without the 7 days. */
  if (NT.ask && S.view !== "notify") { const a = NT.ask; NT.ask = null; a.resolve("later"); }
  if (S.view !== lastView) {
    if (lastView === "me") NT.msg = "";
    /* After a check-in is agreed to, answered or put off, its nudge moves on. */
    if (lastView === "checkin" || lastView === "checkins") ntReschedule();
    lastView = S.view;
  }
  placeMe();
  const old = $("#nt-offer");
  if (S.view === "trial" && offerWanted()) { if (!old) { const rc = $("#rem-card"); if (rc) rc.insertAdjacentHTML("beforebegin", offerHtml()); } }
  else if (old) old.remove();
}, 70);
