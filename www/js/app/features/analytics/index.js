/* Usage statistics: consent, the event catalogue, a few milestone events and the optional first-party store.
   docs/analytics.md has the event list, the privacy rules and the decisions for legal review.

   - Consent: asked once on the Road (after the first run) and changeable in Me, but only when something is set up to
     receive events (PostHog's key in config.js, or the first-party store below). Otherwise nothing shows and nothing
     changes. Default off for everyone: nothing is sent until the person agrees (js/telemetry.js holds the record).
   - Catalogue: only the events and properties in catalogue.js leave the device.
   - Context: each event carries the species (dog or cat), the place (one of the app's 20 places) and the language.
   - Milestones sent from here: app_opened (once a day, with whole days since first use, for day-1 and day-7 return),
     test_passed (all three parts) and certificate_earned (the P-plate is ready), each once per install.
   - First-party store (flags.analytics, with accounts' Supabase address): events go in batches to the
     analytics_ingest database function (supabase/migrations/0014_analytics.sql) with the public key only, never the
     person's session, so they are never linked to an account. Withdrawing deletes this install's rows there. */
import { addStrings } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE, formatDate, plainJson, t } from "../../core/i18n.js";
import { RENDER, onAfterRender, registerAction, registerMeCard } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { $, meHead } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { allPassed, certReady } from "../screens.js";
import { cleanContext, cleanEvent } from "./catalogue.js";
registerMeCard("an-me", "account");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const T = () => window.TRTelemetry || null;
const cfg = window.TR_CONFIG || {};
const BASE = String(cfg.supabaseUrl || "").replace(/\/+$/, "");
/* The first-party store: the flag, and somewhere to send to. */
export const FIRST_PARTY = flag("analytics") && !!(BASE && cfg.supabaseAnonKey);
const MARKS_KEY = "trialrun.analytics.marks.v1";

addStrings("analytics");

/* ---------- The first-party store ---------- */
const queue = [];
let timer = 0;
const BATCH = 50, WAIT_MS = 8000, QUEUE_MAX = 200;
function rpc(name, body, keepalive) {
  return fetch(BASE + "/rest/v1/rpc/" + name, {
    method: "POST", credentials: "omit", cache: "no-store", keepalive: !!keepalive,
    headers: { apikey: cfg.supabaseAnonKey, Authorization: "Bearer " + cfg.supabaseAnonKey, "Content-Type": "application/json" },
    body: plainJson(body)
  }).then((r) => r.status, () => 0);
}
/* Sends what is waiting now (the tests call it as TR.flushAnalytics() instead of waiting). */
export async function flushAnalytics(keepalive) {
  clearTimeout(timer); timer = 0;
  const tel = T(), id = tel && tel.installId ? tel.installId() : null;
  if (!id) { queue.length = 0; return 0; }
  let sent = 0;
  while (queue.length) {
    const batch = queue.splice(0, BATCH);
    const status = await rpc("analytics_ingest", { p_install: id, p_events: batch }, keepalive);
    if (status === 0 && navigator.onLine === false) { queue.unshift(...batch.slice(0, QUEUE_MAX)); break; }   // offline: try again later, this visit only
    if (status >= 200 && status < 300) sent += batch.length;
  }
  return sent;
}
const sink = {
  send(name, props, context) {
    queue.push(Object.assign({ name, props }, context));
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    if (queue.length >= BATCH) flushAnalytics(); else if (!timer) timer = setTimeout(() => flushAnalytics(), WAIT_MS);
  },
  forget(installId) { queue.length = 0; clearTimeout(timer); timer = 0; rpc("analytics_forget", { p_install: installId }); }
};

/* ---------- Hooking into js/telemetry.js ---------- */
const species = () => (S && S.species === "cat" ? "cat" : "dog");
if (T() && typeof T().configure === "function") {
  T().configure({
    clean: cleanEvent,
    context: () => cleanContext({ species: species(), place: S && S.nation, locale: LOCALE.id }),
    sink: FIRST_PARTY ? sink : null
  });
  if (FIRST_PARTY) {
    const out = () => { if (queue.length) flushAnalytics(true); };
    window.addEventListener("pagehide", out);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") out(); });
  }
}
export const asking = () => { const tel = T(); return !!(tel && tel.available && tel.available()); };
export const consentState = () => { const tel = T(); return tel && tel.consent ? tel.consent() : "unset"; };

/* ---------- Milestones (once per install; kept on the device only after the person agrees) ---------- */
const memMarks = {};
function loadMarks() { try { const v = JSON.parse(localStorage.getItem(MARKS_KEY) || "null"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }
function saveMarks(m) { try { localStorage.setItem(MARKS_KEY, JSON.stringify(m)); } catch (e) { /* this visit only */ } }
const localDay = (ms) => { const d = new Date(ms); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const midnight = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
/* Whole calendar days since first use (the first run's start), on this device's calendar. */
export const daysSinceFirst = (now = Date.now()) => Math.max(0, Math.round((midnight(now) - midnight((S.onboard && S.onboard.t0) || now)) / 864e5));
function milestones() {
  const st = consentState();
  if (st === "declined" || !asking()) return;
  const marks = Object.assign(loadMarks(), memMarks), today = localDay(Date.now()), before = JSON.stringify(marks);
  const mark = (key, v) => { marks[key] = memMarks[key] = v; };
  /* Before an answer the marks are in memory only, but what waits for the answer survives a reload on this tab
     (js/telemetry.js): a milestone already waiting is not sent twice. */
  const tel = T(), waiting = (n) => st === "unset" && !!(tel && typeof tel.waiting === "function" && tel.waiting(n));
  if (marks.opened !== today) { if (!waiting("app_opened")) track("app_opened", { days: daysSinceFirst() }); mark("opened", today); }
  if (allPassed() && !marks.test) { if (!waiting("test_passed")) track("test_passed"); mark("test", true); }
  if (certReady() && !marks.cert) { if (!waiting("certificate_earned")) track("certificate_earned"); mark("cert", true); }
  if (st === "granted" && JSON.stringify(marks) !== before) saveMarks(marks);
}

/* ---------- Asking, on the Road ---------- */
let meMsg = "";
function askCard() {
  return `<div class="card" id="an-ask" role="region" aria-labelledby="an-ask-h"><h3 id="an-ask-h">${t("analytics.ask_title")}</h3>
    <p>${t("analytics.ask_intro")}</p><ul><li>${t("analytics.ask_sent")}</li><li>${t("analytics.ask_never")}</li><li>${t("analytics.ask_id")}</li></ul>
    <div class="row wrap"><button class="btn" data-act="anyes">${t("analytics.ask_yes")}</button><button class="btn ghost" data-act="anno">${t("analytics.ask_no")}</button></div>
    <p class="small">${t("analytics.ask_change")} <a href="privacy.html">${t("analytics.ask_more")}</a></p></div>`;
}
function meCard() {
  const st = consentState(), r = T() && T().record ? T().record() : null;
  const date = r && r.at ? formatDate(r.at, { day: "numeric", month: "long", year: "numeric" }) : "";
  const body = st === "granted" ? t("analytics.me_on", { date }) : st === "declined" ? t("analytics.me_off") : t("analytics.me_unset");
  return `<div class="card" id="an-me">${meHead(t("analytics.me_title"))}<p class="small">${body}</p><p class="small">${t("analytics.me_what")}</p>
    ${st === "granted" ? `<button class="btn ghost" data-act="anoff">${t("analytics.me_turn_off")}</button>` : `<button class="btn ghost" data-act="anon">${t("analytics.me_turn_on")}</button>`}
    <p class="small" id="an-me-msg" role="status" aria-live="polite">${meMsg}</p></div>`;
}
function choose(granted) {
  const tel = T(); if (!tel || !tel.setConsent) return;
  tel.setConsent(granted);
  if (!granted) { for (const k of Object.keys(memMarks)) delete memMarks[k]; try { localStorage.removeItem(MARKS_KEY); } catch (e) { /* nothing stored */ } }
  else if (FIRST_PARTY) flushAnalytics();
}
registerAction("anyes", () => { choose(true); meMsg = ""; return RENDER; });
registerAction("anno", () => { choose(false); return RENDER; });
registerAction("anon", () => { choose(true); meMsg = t("analytics.me_turned_on"); return RENDER; });
registerAction("anoff", () => { choose(false); meMsg = FIRST_PARTY ? t("analytics.me_turned_off_deleted") : t("analytics.me_turned_off"); return RENDER; });

onAfterRender(() => {
  if (!asking()) return;
  const view = $("#view"); if (!view) return;
  if (S.view === "road" && S.onboard && S.onboard.done && consentState() === "unset" && !$("#an-ask")) {
    const head = view.querySelector(".road-head"); if (head) head.insertAdjacentHTML("afterend", askCard()); else view.insertAdjacentHTML("afterbegin", askCard());
  }
  if (S.view === "me" && !$("#an-me")) {
    /* just before "Start over" (the last card, whatever other features add after it) */
    const cards = view.querySelectorAll(":scope > .card"), reset = view.querySelector(':scope > .card [data-act="reset"]'), last = (reset && reset.closest(".card")) || cards[cards.length - 1];
    if (last) last.insertAdjacentHTML("beforebegin", meCard()); else view.insertAdjacentHTML("beforeend", meCard());
  }
  if (S.view !== "me") meMsg = "";
  milestones();
}, 600);
