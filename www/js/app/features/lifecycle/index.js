/* Lifecycle messages (the lifecycle flag, off by default; docs/lifecycle.md): welcome, nudges and a countdown to the
   day the puppy comes home, as small cards on the Road and in Me; the same steps by email for people who ask; phone
   reminders for the countdown through features/notify (no scheduler of its own).

   - The plan is data: content/<locale>/lifecycle.json, worked out by plan.js. One card at a time, each dismissable,
     never in the way (no dialog, no focus taken). At most one nudge a week, none after three ignored.
   - Everything about the cards stays on this phone (trialrun.lifecycle.v1), including the puppy day date. Usage
     statistics (with consent only) get the step id and shown / opened / dismissed, never a date or a name.
   - Emails (emails flag, signed in): only after the person ticks the consent sentence in Messages, which is recorded
     with its version (lifecycle_set in supabase/migrations/0031_lifecycle.sql). The date goes to the server only if
     they also tick "keep my puppy day date with my account". The app reports the milestones the plan stops on
     (lifecycle_note), so the emails stop once the thing is done. The server applies the same caps again.
   - Only for the puppy course: the wording is about a puppy (the kitten and rescue courses show nothing). */
import { addStrings, onContent } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { LOCALE, fill, formatDate, plainJson, t } from "../../core/i18n.js";
import { RENDER, VIEWS, onAfterRender, onBoot, onChange, registerAction, registerMeCard, registerView } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, RM, esc, focusView, meHead, toast } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { catMode } from "../cats/species.js";
import { STOPS, stopInfo } from "../road.js";
import { allPassed, certReady } from "../screens.js";
import { notifyExt } from "../trial/reminders.js";
import { LC_DAY, LC_STEPS, lcDays, lcDeviceTimes, lcDismissKey, lcMidnight, lcPick, lcRules, lcSteps, lcValidYmd, lcYmd } from "./plan.js";
import { onOtherTab } from "../../core/tabs.js";
registerMeCard("lc-card", "progress");
registerMeCard("lc-me", "reminders");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

addStrings("lifecycle");
let PLAN = { items: [] };
onContent("lifecycle", (c) => { PLAN = c || { items: [] }; });

export const LC_KEY = "trialrun.lifecycle.v1";
export const LC_CONSENT_VERSION = "lc-1";
export const LC_NOTIFY_ID = 46000;   // features/notify NT_RANGES.lifecycle: 46000-46009
const MILESTONES = ["first_stop", "test_ready", "certificate", "arrived", "companion"];

/* ---------- The stored state (on this phone only) ---------- */
const DEF = () => ({ v: 1, off: false, steps: {}, arrival: "", start: 0, at: {}, dismissed: {}, nudges: [], shown: {}, device: false,
  email: { on: false, sync: false }, noted: [] });
const okMs = (v) => typeof v === "number" && isFinite(v) && v > 946684800000 && v < 4102444800000;
export function lcClean(d) {
  const o = DEF();
  if (!d || typeof d !== "object") return o;
  o.off = d.off === true;
  for (const k of LC_STEPS) if (d.steps && d.steps[k] === false) o.steps[k] = false;
  o.arrival = lcValidYmd(d.arrival) ? d.arrival : "";
  o.start = okMs(d.start) ? d.start : 0;
  for (const k of ["test_ready", "certificate"]) if (d.at && okMs(d.at[k])) o.at[k] = d.at[k];
  for (const k of LC_STEPS) if (d.dismissed && typeof d.dismissed[k] === "string" && d.dismissed[k].length <= 30) o.dismissed[k] = d.dismissed[k];
  o.nudges = (Array.isArray(d.nudges) ? d.nudges : []).filter((n) => n && LC_STEPS.includes(n.id) && okMs(n.at)).slice(-20)
    .map((n) => ({ id: n.id, at: n.at, acted: n.acted === true, done: n.done === true }));
  for (const k of LC_STEPS) if (d.shown && d.shown[k] === true) o.shown[k] = true;
  o.device = d.device === true;
  o.email = { on: !!(d.email && d.email.on === true), sync: !!(d.email && d.email.sync === true) };
  o.noted = (Array.isArray(d.noted) ? d.noted : []).filter((m) => MILESTONES.includes(m));
  return o;
}
let ST = null;
export function lcState() {
  if (!ST) { let d = null; try { d = JSON.parse(localStorage.getItem(LC_KEY) || "null"); } catch (e) { d = null; } ST = lcClean(d); }
  return ST;
}
/* Another tab or window saved it (core/tabs.js): read it again. */
onOtherTab(LC_KEY, () => { ST = null; return true; });
function keep() { try { localStorage.setItem(LC_KEY, JSON.stringify(ST)); } catch (e) { /* this visit only */ } }

/* ---------- What has happened (read from the app, never asked) ---------- */
const courseOk = () => !catMode && S && S.track !== "rescue";
/* The companion's record (companion flag), read without loading the companion: whether the puppy is home. */
function companionPet() {
  try { const d = JSON.parse(localStorage.getItem("trialrun.companion.v1") || "null"); return d && d.pet && typeof d.pet === "object" ? d.pet : null; } catch (e) { return null; }
}
export function lcFacts(now = Date.now()) {
  const st = lcState(), pet = companionPet();
  const testAt = STOPS.findIndex((s) => s.items.includes("mc")), tIdx = testAt > 0 ? testAt : STOPS.length - 2;
  const firstStop = !!(STOPS[0] && stopInfo(STOPS[0]).done);
  const testReady = tIdx > 0 && STOPS.slice(0, tIdx).every((s) => stopInfo(s).done);
  const home = !!(pet && lcValidYmd(pet.arrived) && lcDays(pet.arrived, now) >= 0);
  return {
    start: st.start, at: st.at, arrival: st.arrival, first_stop: firstStop, test_ready: testReady, test_passed: !!allPassed(),
    certificate: !!certReady(), arrival_set: !!st.arrival,
    arrived: home || (!!st.arrival && lcDays(st.arrival, now) >= 1), companion: !!pet
  };
}
/* Notes when things first happened (the start, test ready, certificate): the plan counts from them. */
function noteTimes(f, now) {
  const st = lcState(); let changed = false;
  if (!st.start) { const t0 = S.onboard && okMs(S.onboard.t0) ? S.onboard.t0 : now; st.start = Math.min(t0, now); changed = true; }
  for (const k of ["test_ready", "certificate"]) if (f[k] && !st.at[k]) { st.at[k] = now; changed = true; }
  if (changed) keep();
}

/* ---------- Wording ---------- */
const cap = (s) => (s ? s[0].toLocaleUpperCase(LOCALE.intl) + s.slice(1) : s);
const puppyName = () => { const p = companionPet(); const n = p && typeof p.name === "string" ? p.name.trim().slice(0, 40) : ""; return n || t("lifecycle.your_puppy"); };
function word(s, vars) {
  let v = s;
  if (v && typeof v === "object") { let c = "other"; try { c = new Intl.PluralRules(LOCALE.intl).select(vars.count); } catch (e) { c = vars.count === 1 ? "one" : "other"; } v = v[c] != null ? v[c] : v.other; }
  const out = fill(String(v == null ? "" : v), vars);
  return /^\{\w+\}/.test(String(v)) ? cap(out) : out;
}
const companionOn = () => flag("companion") && !companionPet();
function cardText(step, now) {
  const vars = { puppy: puppyName() };
  let title = step.title;
  if (step.kind === "countdown") {
    const left = lcDays(now, lcState().arrival);
    vars.count = left;
    title = left <= 0 ? step.titleToday || step.title : left === 1 ? step.titleTomorrow || step.title : step.title;
  }
  const alt = step.kind === "handoff" && companionOn() && step.bodyCompanion;
  return { title: word(title, vars), body: word(alt ? step.bodyCompanion : step.body, vars), action: word(alt ? step.actionCompanion : step.action, vars) };
}

/* ---------- The card ---------- */
const seenNow = new Set();
function currentStep(now = Date.now()) {
  if (!courseOk() || !S.onboard || !S.onboard.done) return null;
  noteTimes(lcFacts(now), now);
  return lcPick(PLAN, lcFacts(now), lcState(), now);
}
function cardHtml(step, now, where) {
  const c = cardText(step, now), fresh = !seenNow.has(step.id) && !RM();
  return `<section class="card lc-card${fresh ? " lc-new" : ""}" id="lc-card" data-step="${esc(step.id)}" aria-labelledby="lc-card-h">
    <p class="small lc-from">${esc(t("lifecycle.region"))}</p>${where === "me" ? meHead(esc(c.title), "", 'id="lc-card-h"') : `<h2 class="h3" id="lc-card-h">${esc(c.title)}</h2>`}${c.body ? `<p>${esc(c.body)}</p>` : ""}
    <div class="row wrap"><button class="btn" data-act="lcgo" data-step="${esc(step.id)}">${esc(c.action)}</button>
    <button class="btn ghost" data-act="lcdismiss" data-step="${esc(step.id)}" aria-label="${esc(t("lifecycle.dismiss_label", { title: c.title }))}">${esc(t("lifecycle.dismiss"))}</button></div></section>`;
}
function shown(step, now) {
  const st = lcState();
  seenNow.add(step.id);
  if (step.kind === "nudge") {
    const mine = st.nudges.filter((n) => n.id === step.id).sort((a, b) => b.at - a.at)[0];
    const current = mine && !mine.done && !mine.acted && now - mine.at < lcRules(PLAN).ignoredAfterDays * LC_DAY;
    if (!current) { st.nudges.push({ id: step.id, at: now, acted: false, done: false }); keep(); }
  }
  if (!st.shown[step.id]) { st.shown[step.id] = true; keep(); track("lifecycle_message", { step: step.id, action: "shown" }); }
}
function meCard() {
  const st = lcState();
  const status = st.off ? t("lifecycle.me_all_off") : t("lifecycle.me_on") + (st.email.on ? " " + t("lifecycle.me_emails_on") : "");
  return `<div class="card" id="lc-me">${meHead(esc(t("lifecycle.me_title")))}<p class="small">${esc(t("lifecycle.me_lede"))}</p>
    <p class="small">${esc(status)}</p><button class="btn ghost" data-go="lifecycle">${esc(t("lifecycle.me_choose"))}</button></div>`;
}
onAfterRender(() => {
  const view = $("#view"); if (!view || !courseOk()) return;
  const now = Date.now();
  if ((S.view === "road" || S.view === "me") && !$("#lc-card")) {
    const step = currentStep(now);
    if (step) {
      const html = cardHtml(step, now, S.view);
      const head = S.view === "road" ? view.querySelector(".road-head") : view.querySelector(":scope > h1, :scope > h2");
      if (head) head.insertAdjacentHTML("afterend", html); else view.insertAdjacentHTML("afterbegin", html);
      shown(step, now);
    }
  }
  if (S.view === "me" && !$("#lc-me")) {
    /* just before "Start over" (the last card, whatever other features add after it) */
    const cards = view.querySelectorAll(":scope > .card"), reset = view.querySelector(':scope > .card [data-act="reset"]'), last = (reset && reset.closest(".card")) || cards[cards.length - 1];
    if (last) last.insertAdjacentHTML("beforebegin", meCard()); else view.insertAdjacentHTML("beforeend", meCard());
  }
  if (S.view !== "lifecycle") { dateMsg = ""; emailMsg = ""; deviceMsg = ""; }
  syncSoon();
}, 640);

registerAction("lcdismiss", (d) => {
  const st = lcState(), step = lcSteps(PLAN).find((s) => s.id === d.step); if (!step) return;
  st.dismissed[step.id] = lcDismissKey(step, lcFacts(), Date.now());
  for (const n of st.nudges) if (n.id === step.id && !n.acted) n.done = true;
  keep();
  track("lifecycle_message", { step: step.id, action: "dismissed" });
  const card = $("#lc-card"); if (card) card.remove();
  toast(t("lifecycle.dismissed"));
  focusView();
});
registerAction("lcgo", (d) => {
  const st = lcState(), step = lcSteps(PLAN).find((s) => s.id === d.step); if (!step) return;
  for (const n of st.nudges) if (n.id === step.id && !n.done) n.acted = true;
  keep();
  track("lifecycle_message", { step: step.id, action: "opened" });
  const to = step.kind === "handoff" && companionOn() && step.goCompanion ? step.goCompanion : String(step.go || "");
  const m = /^stop:(\d+)$/.exec(to);
  if (m) { S.stop = +m[1]; return go("stop"); }
  return go(VIEWS[to] ? to : "road");
});

/* ---------- The server (signed in, emails flag): the person's own choices, with their session ---------- */
const cloud = () => (window.TRCloud && TRCloud.enabled ? TRCloud : null);
function base() {
  const c = window.TR_CONFIG || {}, url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s/]+(:\d+)?$/.test(url) && c.supabaseAnonKey ? { url, key: c.supabaseAnonKey } : null;
}
const emailsOffered = () => flag("emails") && !!cloud() && !!base();
const signedIn = () => { const c = cloud(); return !!(c && base() && c.user && c.user()); };
async function rpc(name, args) {
  const b = base(), c = cloud();
  if (!b || !c) return { ok: false, code: "disabled" };
  if (navigator.onLine === false) return { ok: false, code: "offline" };
  let tok = null; try { tok = await c.accessToken(); } catch (e) { tok = null; }
  if (!tok || !tok.ok) return { ok: false, code: "not_signed_in" };
  let res;
  try {
    res = await fetch(b.url + "/rest/v1/rpc/" + name, { method: "POST", credentials: "omit", cache: "no-store",
      headers: { apikey: b.key, Authorization: "Bearer " + tok.token, Accept: "application/json", "Content-Type": "application/json" }, body: plainJson(args || {}) });
  } catch (e) { return { ok: false, code: "network" }; }
  let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) return { ok: false, code: data && typeof data.message === "string" ? data.message : "http_" + res.status };
  return { ok: true, data };
}
const stepsOff = () => LC_STEPS.filter((k) => lcState().steps[k] === false);
/* Sends the person's choices: on (with the consent sentence they ticked, as shown) or off. */
async function sendSettings(on) {
  const st = lcState();
  if (!on) return rpc("lifecycle_set", { p_emails: false });
  return rpc("lifecycle_set", { p_emails: true, p_steps_off: stepsOff(), p_arrival: st.email.sync && st.arrival ? st.arrival : null,
    p_wording: t("lifecycle.email_wording"), p_version: LC_CONSENT_VERSION, p_locale: LOCALE.id });
}
/* The milestones the plan stops on, once each, while the emails are on. The server says false when they were turned
   off elsewhere (the unsubscribe link in an email): the phone then shows them off too. */
let syncing = false, syncT = null, checked = false;
function syncSoon() { if (!syncT) syncT = setTimeout(() => { syncT = null; syncMilestones(); }, 1200); }
async function syncMilestones() {
  const st = lcState();
  if (syncing || !st.email.on || !signedIn() || !courseOk()) return;
  const f = lcFacts(), list = MILESTONES.filter((m) => f[m]);
  if (checked && list.every((m) => st.noted.includes(m))) return;
  syncing = true;
  const r = await rpc("lifecycle_note", { p_milestones: list });
  syncing = false;
  if (!r.ok) return;
  if (r.data === false) { st.email = { on: false, sync: false }; st.noted = []; keep(); emailMsg = t("lifecycle.email_turned_off"); if (S.view === "lifecycle" || S.view === "me") render(); return; }
  checked = true; st.noted = list; keep();
}
/* After signing in (or at start, signed in): what the account holds. */
async function readMine() {
  const st = lcState();
  if (!emailsOffered() || !signedIn()) { if (st.email.on) { st.email = { on: false, sync: false }; st.noted = []; keep(); } return; }
  const r = await rpc("lifecycle_mine", {});
  if (!r.ok) return;
  const d = r.data && typeof r.data === "object" ? r.data : null;
  const was = st.email.on;
  st.email = { on: !!(d && d.emails), sync: !!(d && d.arrival_date) };
  if (d && lcValidYmd(d.arrival_date) && !st.arrival) st.arrival = d.arrival_date;
  if (!st.email.on) st.noted = [];
  keep();
  if (was && !st.email.on) emailMsg = t("lifecycle.email_turned_off");
  if (S.view === "lifecycle" || S.view === "me") render();
  syncMilestones();
}
onBoot(() => {
  setTimeout(() => { readMine(); planDevice(); }, 1500);
  const c = cloud();
  if (c && typeof c.onChange === "function") c.onChange(() => { readMine(); });
});

/* ---------- Phone reminders for the countdown: through features/notify (nativePush flag) ---------- */
const deviceOffered = () => typeof notifyExt.submit === "function";
function deviceTitle(days) {
  const puppy = puppyName(), v = { puppy, count: days };
  const s = days <= 0 ? t("lifecycle.device.title_today", v) : days === 1 ? t("lifecycle.device.title_tomorrow", v) : t("lifecycle.device.title", v);
  return s.startsWith(puppy) ? cap(s) : s;
}
export function lcDeviceItems(now = Date.now()) {
  const st = lcState();
  if (!st.device || st.off || !courseOk()) return [];
  return lcDeviceTimes(PLAN, lcFacts(now), st, now).slice(0, 10).map((x, i) => ({ id: LC_NOTIFY_ID + i, at: x.at, win: 8 * 60, cat: "lifecycle", route: "pass",
    title: deviceTitle(x.days), body: t("lifecycle.device.body") }));
}
function planDevice() { if (deviceOffered()) { try { notifyExt.submit("lifecycle", lcDeviceItems()); } catch (e) { /* reminders are a bonus */ } } }

/* ---------- Me, Messages (view "lifecycle") ---------- */
let dateMsg = "", emailMsg = "", deviceMsg = "", busy = false;
const longDate = (ymd) => formatDate(lcMidnight(ymd), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
function vSettings() {
  const st = lcState(), today = lcYmd(Date.now()), max = lcYmd(lcMidnight(today) + 365 * 864e5 + 12 * 36e5);
  const steps = lcSteps(PLAN).map((s) => `<label class="check"><input type="checkbox" data-lcstep="${esc(s.id)}"${st.steps[s.id] === false ? "" : " checked"}> ${esc(t("lifecycle.step." + s.id))}</label>`).join("");
  const cards = st.off ? "" : `<div class="card"><fieldset><legend class="h3">${esc(t("lifecycle.cards_h"))}</legend><p class="small" id="lc-cards-hint">${esc(t("lifecycle.cards_hint"))}</p>${steps}</fieldset></div>`;
  const date = `<div class="card" id="lc-date-card"><h2 class="h3">${esc(t("lifecycle.date_h"))}</h2>
    <p class="small" id="lc-date-now">${esc(st.arrival ? longDate(st.arrival) : t("lifecycle.date_none"))}</p>
    <label for="lc-date">${esc(t("lifecycle.date_label"))}</label>
    <input type="date" id="lc-date" value="${esc(st.arrival)}" min="${today}" max="${max}" aria-describedby="lc-date-hint">
    <p class="small" id="lc-date-hint">${esc(t("lifecycle.date_hint"))}</p>
    <div class="row wrap"><button class="btn" data-act="lcdatesave">${esc(t("lifecycle.date_save"))}</button>${st.arrival ? `<button class="btn ghost" data-act="lcdateclear">${esc(t("lifecycle.date_clear"))}</button>` : ""}</div>
    <p class="small" id="lc-date-msg" role="status" aria-live="polite">${esc(dateMsg)}</p></div>`;
  const device = st.off || !deviceOffered() ? "" : `<div class="card" id="lc-device-card"><h2 class="h3">${esc(t("lifecycle.device_h"))}</h2>
    <label class="check"><input type="checkbox" id="lc-device"${st.device ? " checked" : ""}${st.arrival ? "" : " disabled"} aria-describedby="lc-device-msg"> ${esc(t("lifecycle.device_label"))}</label>
    <p class="small" id="lc-device-msg" role="status" aria-live="polite">${esc(deviceMsg || (st.arrival ? "" : t("lifecycle.device_needs_date")))}</p></div>`;
  let email = "";
  if (!st.off && emailsOffered()) {
    email = signedIn()
      ? `<div class="card" id="lc-email-card"><h2 class="h3">${esc(t("lifecycle.email_h"))}</h2>
        <label class="check"><input type="checkbox" id="lc-email"${st.email.on ? " checked" : ""}${busy ? " disabled" : ""}> <span id="lc-email-wording">${esc(t("lifecycle.email_wording"))}</span></label>
        <p class="small">${esc(t("lifecycle.email_marketing_note"))}</p>
        <label class="check"><input type="checkbox" id="lc-sync"${st.email.sync ? " checked" : ""}${st.email.on && st.arrival && !busy ? "" : " disabled"}> ${esc(t("lifecycle.email_sync"))}</label>
        <p class="small" id="lc-email-msg" role="status" aria-live="polite">${esc(emailMsg)}</p></div>`
      : `<div class="card" id="lc-email-card"><h2 class="h3">${esc(t("lifecycle.email_h"))}</h2><p class="small">${esc(t("lifecycle.email_signin"))}</p>
        <p class="small" id="lc-email-msg" role="status" aria-live="polite">${esc(emailMsg)}</p></div>`;
  }
  const all = st.off
    ? `<div class="card" id="lc-off"><p>${esc(t("lifecycle.me_all_off"))}</p><button class="btn" data-act="lcallon">${esc(t("lifecycle.all_on"))}</button></div>`
    : `<button class="btn ghost" data-act="lcalloff" id="lc-alloff">${esc(t("lifecycle.all_off"))}</button>`;
  return `<button class="btn ghost" data-go="me" data-me="lc-me" style="align-self:flex-start">${esc(t("lifecycle.back"))}</button>
    <h1 class="h2">${esc(t("lifecycle.title"))}</h1><p class="lede">${esc(t("lifecycle.lede"))}</p>
    ${st.off ? all : ""}${cards}${date}${device}${email}${st.off ? "" : all}`;
}
registerView("lifecycle", vSettings, { tab: "me" });

onChange("[data-lcstep]", (el) => {
  const st = lcState(), k = el.dataset.lcstep; if (!LC_STEPS.includes(k)) return;
  if (el.checked) delete st.steps[k]; else st.steps[k] = false;
  keep(); planDevice();
  if (st.email.on) sendSettings(true).then((r) => { emailMsg = r.ok ? t("lifecycle.saved") : t("lifecycle.email_failed"); const m = $("#lc-email-msg"); if (m) m.textContent = emailMsg; });
  else toast(t("lifecycle.saved"));
});

async function setDate(v) {
  const st = lcState();
  st.arrival = v;
  if (!v) st.device = false;
  /* A new date is a new countdown: its dismissals and the hand-off start again. */
  delete st.dismissed.countdown; delete st.dismissed.arrived; delete st.dismissed.certificate;
  keep(); planDevice();
  dateMsg = v ? t("lifecycle.date_saved") : t("lifecycle.date_removed");
  if (st.email.on && (st.email.sync || !v)) {
    if (!v) st.email.sync = false;
    const r = await sendSettings(true);
    if (!r.ok) emailMsg = t("lifecycle.email_failed");
  }
  render();
  const m = $("#lc-date-msg"); if (m) m.textContent = dateMsg;
}
registerAction("lcdatesave", () => {
  const el = $("#lc-date"), v = el ? String(el.value || "").trim() : "", today = lcYmd(Date.now());
  if (!lcValidYmd(v) || lcDays(today, v) < 0 || lcDays(today, v) > 365) {
    dateMsg = t("lifecycle.date_bad");
    const m = $("#lc-date-msg"); if (m) m.textContent = dateMsg;
    if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); }
    return;
  }
  setDate(v);
});
registerAction("lcdateclear", () => { setDate(""); });

onChange("#lc-device", async (el) => {
  const st = lcState();
  if (!el.checked) { st.device = false; keep(); planDevice(); deviceMsg = t("lifecycle.saved"); render(); return; }
  if (!st.arrival) { el.checked = false; return; }
  const r = typeof notifyExt.ask === "function" ? await notifyExt.ask("lifecycle") : "denied";
  st.device = r === "granted"; keep(); planDevice();
  deviceMsg = r === "granted" ? t("lifecycle.saved") : r === "denied" ? t("lifecycle.device_denied") : "";
  if (S.view === "lifecycle") render();
});

onChange("#lc-email", async (el) => {
  const st = lcState(), on = !!el.checked;
  busy = true; emailMsg = t("lifecycle.email_saving");
  const m = $("#lc-email-msg"); if (m) m.textContent = emailMsg;
  const r = await sendSettings(on);
  busy = false;
  if (r.ok) {
    st.email = { on, sync: on ? st.email.sync : false }; st.noted = []; keep();
    emailMsg = t("lifecycle.email_saved");
    if (on) syncMilestones();
  } else emailMsg = t("lifecycle.email_failed");
  render();
});
onChange("#lc-sync", async (el) => {
  const st = lcState(), before = st.email.sync;
  st.email.sync = !!el.checked; keep();
  busy = true;
  const r = await sendSettings(true);
  busy = false;
  if (!r.ok) { st.email.sync = before; keep(); emailMsg = t("lifecycle.email_failed"); } else emailMsg = t("lifecycle.email_saved");
  render();
});

registerAction("lcalloff", async () => {
  const st = lcState();
  st.off = true; st.device = false; keep(); planDevice();
  if (st.email.on && signedIn()) { const r = await sendSettings(false); if (r.ok) { st.email = { on: false, sync: false }; st.noted = []; keep(); } }
  toast(t("lifecycle.all_off_done"));
  render(); focusView();
});
registerAction("lcallon", () => {
  const st = lcState();
  st.off = false; st.nudges = []; keep(); planDevice();
  toast(t("lifecycle.all_on_done"));
  render(); focusView();
});

/* ---------- Looks (injected here, so nothing loads with the flag off) ---------- */
if (!document.getElementById("lc-style")) {
  const s = document.createElement("style");
  s.id = "lc-style";
  s.textContent = ".lc-card{border-left:4px solid var(--green)}.lc-card .lc-from{margin:0 0 4px}.lc-card h2{margin-top:0}"
    + "@media (prefers-reduced-motion: no-preference){.lc-card.lc-new{animation:lc-in .25s ease-out both}}"
    + "@keyframes lc-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}";
  document.head.appendChild(s);
}

/* For the tests and the console. */
export const lcPlan = () => PLAN;
export const lcCurrent = () => { const s = currentStep(); return s ? s.id : null; };
export { lcPick };
