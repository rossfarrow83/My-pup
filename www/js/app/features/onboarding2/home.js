/* After the first run, second version (onboarding2 flag, on as shipped since December 2026; docs/onboarding2.md). Loaded with index.js,
   only with the flag on; with it off nothing here is fetched and the Road and the tabs are exactly as before.

   - The Road's "Your next step" card, under the title: the next step itself, the stop it belongs to, a time estimate
     where there is one ("About 2 min", ESTIMATES below), how much is left on the stop, and Start. For someone coming
     back after a while (RETURN_AFTER) it opens with "Welcome back. Pick up where you left off" and Carry on. With an
     answer from the first run: "Picked for you" (the lesson or exercise that matches what they are most unsure
     about, WORRY_ITEMS) and, for a household, a pointer to the household card in Me. Once, after the first run: a
     one-line tip about the tabs. The stops stay in their order: suggestions never lock or unlock anything.
   - A celebration when a stop is finished: on the next visit to the Road, a card with the puppy happy, a burst of
     paws (not with reduced motion), the stop's sound and a buzz only when the person has them on, and "Next up".
   - A reminder offer, only after something of value (a lesson or a stop finished), only in the iOS and Android apps
     with the notifications flag (nativePush) on, through its one permission flow (features/notify, read through
     window.TR so this module never loads it): one reminder tomorrow at about the same time, then nothing. Never
     offered again after an answer.
   - First-visit cards on Puppy, Learn and Me for someone new to that tab, each with one action and "Got it"; a small
     dot on tabs not visited yet. Me gets a "Getting started" card (change the answers, show the tips again).
   - Small motion: a short fade when the screen changes, a press on buttons and the loading state as a skeleton;
     none of it with reduced motion (css/onboarding2.css). */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, onBoot, registerAction, registerMeCard, soundCue } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save, saveLocal } from "../../core/state.js";
import { $, RM, announce, esc, meHead, toast } from "../../core/ui.js";
import { catMode } from "../cats/species.js";
import { breed } from "../match.js";
import { dogBody } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { ITEMS, STOPS, nextStep, roadState, stopsDone } from "../road.js";
import { course, ob2, step, worryLabel } from "./index.js";

registerMeCard("ob2-me", "settings");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* Minutes a step takes, shown as "About n min". Estimates from the content itself (a lesson is a few cards and one
   question, which the Learn tab already calls "about 90 seconds"; the breed matcher is seven questions); to check
   against the pilot. Steps not listed (the trial, the test, the record) show no estimate. */
export const ESTIMATES = { wee: 1, match: 3, ctype: 3, ad: 3, place: 2, snack: 3, sit: 3, walk: 3, "rescue-week": 3, "cat-litter": 3, "cat-read": 3, "cat-wand": 3, "cat-scratch": 3 };
export const minutesOf = (k) => (ESTIMATES[k] || (/^l\d+$/.test(k) ? 2 : 0));
/* What each answer to "What are you most unsure about?" points to, per course (road item ids). */
export const WORRY_ITEMS = {
  puppy: { toilet: "l5", nights: "l5", choosing: "ad", time: "l1", health: "l11", training: "l8" },
  cat: { toilet: "l7", nights: "l5", choosing: "ad", time: "l1", health: "l11", training: "l8" },
  rescue: { toilet: "l8", nights: "l6", choosing: "ad", time: "l1", health: "l11", training: "l7" }
};
/* Away this long, the next-step card says "Welcome back". */
export const RETURN_AFTER = 30 * 60 * 1000;
/* The one reminder's notification id (features/notify NT_RANGES.onboarding2). */
export const OB2_REMIND_ID = 47000;

const itemDone = (k) => !!(ITEMS[k] && ITEMS[k].done());
const bits = { returning: false, first: true, cel: 0, celBurst: false, lastView: "" };

/* ---------- The Road: the next-step card ---------- */
function pickedHtml(n) {
  const o = ob2(), k = o.worry && o.worry !== "none" ? (WORRY_ITEMS[course()] || {})[o.worry] : "";
  if (!k || !ITEMS[k] || itemDone(k) || k === n.item) return "";
  const m = minutesOf(k);
  return `<button class="ob2-picked" ${ITEMS[k].attrs} data-picked="${esc(k)}"><span class="ob2-kick">${t("onboarding2.next.picked")}</span>
    <span class="ob2-pt"><b>${esc(ITEMS[k].t)}</b>${m ? ` · ${t("onboarding2.next.minutes", { n: m })}` : ""}</span>
    <span class="small">${t("onboarding2.next.picked_why", { worry: esc(worryLabel(o.worry)) })}</span></button>`;
}
export function nextCardHtml() {
  const n = nextStep(), R = roadState(), x = R.find((s) => s.st.id === n.stop), o = ob2();
  const m = n.item ? minutesOf(n.item) : 0, left = x ? x.its.filter((i) => !i.ok).length : 0;
  const segs = x ? `<span class="ob2-segs" aria-hidden="true">${x.its.map((i) => `<i class="${i.ok ? "on" : ""}"></i>`).join("")}</span>` : "";
  const back = bits.returning;
  const house = o.tips.tour && o.who === "house" && !o.tips.house && !(S.house && S.house.people && S.house.people.filter(Boolean).length > 1)
    ? `<div class="ob2-note"><p class="small">${t("onboarding2.next.house")}</p><div class="row wrap"><button class="btn ghost" data-go="me" data-me="house-card">${t("onboarding2.next.house_go")}</button><button class="btn ghost" data-act="ob2tip" data-tip="house">${t("onboarding2.next.got_it")}</button></div></div>` : "";
  const tour = !o.tips.tour && S.onboard.done ? `<div class="ob2-note" id="ob2-tour"><p class="small">${t("onboarding2.next.tour")}</p><button class="btn ghost" data-act="ob2tip" data-tip="tour">${t("onboarding2.next.got_it")}</button></div>` : "";
  return `<section class="card ob2-next${back ? " back" : ""}" id="ob2-next" aria-labelledby="ob2-next-h">
    <p class="ob2-kick">${back ? t("onboarding2.next.kicker_back") : t("onboarding2.next.kicker")}</p>
    <h2 id="ob2-next-h">${esc(n.label)}</h2>
    <p class="small ob2-meta">${x ? esc(t("onboarding2.next.stop", { id: x.st.id, title: x.st.t })) : ""}${m ? ` · <b>${t("onboarding2.next.minutes", { n: m })}</b>` : ""}</p>
    ${x && x.its.length > 1 ? `<p class="small ob2-left">${segs}${t("onboarding2.next.left", { count: left })}</p>` : ""}
    <button class="btn ob2-go" ${n.attrs}>${back ? t("onboarding2.next.carry_on") : t("onboarding2.next.start")}</button>
    ${pickedHtml(n)}${tour || house}</section>`;
}

/* ---------- The Road: a celebration when a stop is finished ---------- */
/* Stops finished since the last look (S.road.done, which features/progress.js fills; it runs at 20). */
onBeforeRender(() => {
  if (!S || !S.road || !S.onboard.done) return;
  const o = ob2();
  if (!o.celInit) { for (const id of Object.keys(S.road.done)) o.cel[id] = 1; o.celInit = 1; save(); return; }
  for (const id of Object.keys(S.road.done)) if (!o.cel[id]) { o.cel[id] = 1; bits.cel = Math.max(bits.cel, +id); bits.celBurst = true; save(); }
}, 21);
function celHtml() {
  const st = STOPS.find((s) => s.id === bits.cel); if (!st) return "";
  const n = nextStep(), done = stopsDone();
  return `<section class="card ob2-cel" id="ob2-cel" aria-labelledby="ob2-cel-h"><div class="ob2-cel-pup" id="ob2-cel-pup" aria-hidden="true">${dogBody(pupDog(), "happy")}</div>
    <div class="grow"><h2 id="ob2-cel-h">${t("onboarding2.cel.title", { id: st.id })}</h2><p><b>${esc(st.t)}</b></p>
    <p class="small"><span class="ob2-bar10" aria-hidden="true"><i style="width:${done * 10}%"></i></span>${t("onboarding2.next.stops", { done })}</p>
    ${n.stop !== st.id ? `<p class="small">${t("onboarding2.cel.next", { label: esc(n.label) })}</p>` : ""}
    <button class="btn ghost" data-act="ob2celok">${t("onboarding2.cel.ok")}</button></div></section>`;
}
function burst(host) {
  if (RM() || !host) return;
  const b = document.createElement("div"); b.className = "ob2-burst"; b.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 14; i++) { const n = document.createElement("i"), a = (i / 14) * Math.PI * 2, r = 46 + (i % 3) * 16; n.style.setProperty("--x", Math.round(Math.cos(a) * r) + "px"); n.style.setProperty("--y", Math.round(Math.sin(a) * r) + "px"); n.className = "c" + (i % 3); b.appendChild(n); }
  host.appendChild(b); setTimeout(() => b.remove(), 1200);
}
registerAction("ob2celok", () => { bits.cel = 0; render(); const h = $("#ob2-next-h"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } });

/* ---------- The Road: one reminder for tomorrow, offered once, after something of value ---------- */
const N = () => window.TR || {};
const nativeNotify = () => flag("nativePush") && typeof N().ntAsk === "function" && typeof N().ntKind === "function" && N().ntKind() === "native";
function remindWanted() {
  const o = ob2();
  if (o.remind || !nativeNotify() || !S.onboard.done) return false;
  return stopsDone() > 0 || Object.keys(S.learn.done || {}).length > 0;
}
const remindHtml = () => `<section class="card ob2-remind" id="ob2-remind" aria-labelledby="ob2-remind-h"><h2 class="h3" id="ob2-remind-h">${t("onboarding2.remind.title")}</h2><p>${t("onboarding2.remind.body")}</p>
  <div class="row wrap"><button class="btn" data-act="ob2remind">${t("onboarding2.remind.yes")}</button><button class="btn ghost" data-act="ob2noremind">${t("onboarding2.remind.no")}</button></div></section>`;
/* The reminder, as features/notify takes it: about this time tomorrow (its quiet hours and daily cap still apply).
   win is 12 hours so that a time inside quiet hours (22:00 to 07:00 by default) moves to when they end instead of
   being dropped: someone who says yes late in the evening still gets it the next morning. */
export function remindItem(now = Date.now()) {
  const n = nextStep(), m = n.item ? minutesOf(n.item) : 0, at = new Date(now + 864e5); at.setMinutes(0, 0, 0);
  return { id: OB2_REMIND_ID, at: at.getTime(), win: 720, cat: "lifecycle", route: "road", title: t("onboarding2.remind.note_title"), body: m ? t("onboarding2.remind.note_body", { label: n.label, n: m }) : t("onboarding2.remind.note_body_plain", { label: n.label }) };
}
function resubmit() {
  const o = ob2(); if (!o.remindAt || !nativeNotify() || typeof N().ntSubmit !== "function") return;
  N().ntSubmit("onboarding2", o.remindAt > Date.now() ? [Object.assign(remindItem(o.remindAt - 864e5), { at: o.remindAt })] : []);
}
registerAction("ob2remind", async () => {
  const o = ob2(); o.remind = "asked"; save(); step("remind", "yes");
  const r = await N().ntAsk("lifecycle");
  if (r === "granted") { const it = remindItem(); o.remind = "on"; o.remindAt = it.at; save(); N().ntSubmit("onboarding2", [it]); toast(t("onboarding2.remind.set")); }
  else { o.remind = "no"; save(); toast(t("onboarding2.remind.not_set")); }
  if (S.view === "road") render();
});
registerAction("ob2noremind", () => { const o = ob2(); o.remind = "no"; save(); step("remind", "no"); render(); const h = $("#ob2-next-h"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } });

/* ---------- First visit to a tab: one card, one action ---------- */
const TIP_TABS = ["trial", "learn", "me"];
function tipHtml(tab) {
  const o = ob2(); if (o.tips[tab] || !S.onboard.done) return "";
  let go2 = "";
  if (tab === "learn") { if (S.learn.open != null || Object.keys(S.learn.done || {}).length) return ""; if (ITEMS.l1) go2 = `<button class="btn" ${ITEMS.l1.attrs} data-tipgo="learn">${t("onboarding2.tip.learn_go")}</button>`; }
  else if (tab === "trial") {
    if (S.trial.status !== "idle" || S.road.trialDone || (S.sim && ["play", "debrief", "planner", "skip"].includes(S.sim.phase))) return "";
    const k = catMode ? "ctype" : "match";
    if (ITEMS[k] && !breed() && !itemDone(k)) go2 = `<button class="btn" ${ITEMS[k].attrs} data-tipgo="trial">${t("onboarding2.tip.trial_go_breed")}</button>`;
  } else if (tab === "me") { if (stopsDone() > 0) return ""; const n = nextStep(); go2 = `<button class="btn" ${n.attrs} data-tipgo="me">${t("onboarding2.tip.me_go")}</button>`; }
  return `<section class="card ob2-tipcard" id="ob2-tip-${tab}" aria-labelledby="ob2-tip-${tab}-h"><h2 class="h3" id="ob2-tip-${tab}-h">${t("onboarding2.tip." + tab + "_title")}</h2><p>${t("onboarding2.tip." + tab + "_body")}</p>
    <div class="row wrap">${go2}<button class="btn ghost" data-act="ob2tip" data-tip="${tab}">${t("onboarding2.tip.dismiss")}</button></div></section>`;
}
registerAction("ob2tip", (d) => {
  const o = ob2(), k = String(d.tip || ""); if (!/^[a-z]+$/.test(k)) return;
  o.tips[k] = 1; save(); step("tip_" + k, "dismiss");
  render();
  /* focus goes to the next-step card's heading on the Road, else the screen's heading: never lost on the page */
  const h = document.querySelector(S.view === "road" ? "#ob2-next-h" : "#view h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
});
/* Taking a tip's action counts as seeing it (the button's own data-lesson / data-go does the rest). */
document.addEventListener("click", (e) => { const b = e.target && e.target.closest && e.target.closest("[data-tipgo]"); if (b) { const o = ob2(); o.tips[b.dataset.tipgo] = 1; save(); step("tip_" + b.dataset.tipgo, "go"); } }, true);

/* ---------- Me: Getting started ---------- */
function meCardHtml() {
  const o = ob2(), none = t("onboarding2.me.none");
  return `<div class="card" id="ob2-me">${meHead(t("onboarding2.me.title"))}
    <p class="small">${t("onboarding2.me.who", { v: esc(o.who === "me" ? t("onboarding2.you.who_me") : o.who === "house" ? t("onboarding2.you.who_house") : none) })}</p>
    <p class="small">${t("onboarding2.me.worry", { v: esc(o.worry ? worryLabel(o.worry) : none) })}</p>
    <button class="btn ghost" data-act="ob2youchange">${t("onboarding2.me.change")}</button>
    <button class="btn ghost" data-act="ob2tipsagain">${t("onboarding2.me.tips")}</button></div>`;
}
registerAction("ob2tipsagain", () => { const o = ob2(); o.tips = {}; o.tabs = {}; save(); render(); toast(t("onboarding2.me.tips_done")); });

/* ---------- Wiring ---------- */
onBeforeRender(() => {
  if (!bits.first || !S) return;
  bits.first = false;
  /* someone coming back after a while (the progress saved here says when they were last in) */
  const o = ob2(), seen = +o.seen || 0;
  bits.returning = S.onboard.done && seen > 0 && Date.now() - seen > RETURN_AFTER;
  if (bits.returning) step("resume", "shown");
}, 3);
let seenAt = 0;
onAfterRender(() => {
  if (!S) return;
  const o = ob2(), now = Date.now();
  if (now - seenAt > 60000) { seenAt = now; o.seen = now; }
  const view = $("#view"); if (!view) return;
  /* a short fade when the screen changes (not with reduced motion: css) */
  if (bits.lastView && bits.lastView !== S.view) { view.classList.remove("ob2-enter"); void view.offsetWidth; view.classList.add("ob2-enter"); }
  bits.lastView = S.view;
  /* the tabs: visited ones lose their dot */
  const tab = document.querySelector("#tabs [aria-current='page']"); if (tab && tab.dataset.go && !o.tabs[tab.dataset.go]) { o.tabs[tab.dataset.go] = 1; save(); }
  for (const b of document.querySelectorAll("#tabs .tab")) b.classList.toggle("ob2-new", S.onboard.done && !o.tabs[b.dataset.go]);
  if (S.view === "road") {
    const head = view.querySelector(".road-head"); if (!head || $("#ob2-next")) return;
    head.insertAdjacentHTML("afterend", (bits.cel ? celHtml() : "") + (remindWanted() && !bits.cel ? remindHtml() : "") + nextCardHtml());
    if (bits.cel && bits.celBurst) {
      bits.celBurst = false;
      const st = STOPS.find((s) => s.id === bits.cel);
      burst($("#ob2-cel-pup")); soundCue("moment", "stop");
      if (st) announce(t("onboarding2.cel.title", { id: st.id }) + " " + st.t);
      step("cel_" + bits.cel, "shown");
    }
    if (remindWanted() && !bits.cel && !bits.remindSeen) { bits.remindSeen = true; step("remind", "shown"); }
  } else if (TIP_TABS.includes(S.view) && !$(".ob2-tipcard")) {
    const html = tipHtml(S.view); if (!html) return;
    /* after the screen's h1 (or the row that holds it, as on the Puppy tab) and its lede, so the screen still starts
       with its h1 (WCAG 1.3.1; tests/onboarding2.js part 4) */
    let top = view.querySelector("h1");
    while (top && top.parentElement !== view) top = top.parentElement;
    const after = top && top.nextElementSibling && top.nextElementSibling.classList.contains("lede") ? top.nextElementSibling : top;
    if (after) after.insertAdjacentHTML("afterend", html); else view.insertAdjacentHTML("afterbegin", html);
    if (!bits["tip_" + S.view]) { bits["tip_" + S.view] = true; step("tip_" + S.view, "shown"); }
  }
  if (S.view === "me" && !$("#ob2-me")) {
    const end = $("#me-start"); if (end) end.insertAdjacentHTML("beforebegin", meCardHtml()); else view.insertAdjacentHTML("beforeend", meCardHtml());
  }
}, 57);
onBoot(() => {
  ob2();
  /* the reminder is handed to features/notify again at each start (it keeps its sources in memory only) */
  if (flag("nativePush")) setTimeout(resubmit, 0);
  /* when they were last in, kept on this phone only (saveLocal): uploading here would let an older phone, sent to the
     background, overwrite newer progress from another phone (tests/integration/journeys.mjs, the sync journey) */
  document.addEventListener("visibilitychange", () => { if (document.hidden && S && S.ob2) { S.ob2.seen = Date.now(); saveLocal(); } });
});
