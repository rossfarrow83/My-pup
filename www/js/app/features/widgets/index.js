/* Home-screen widgets and the night-shift Live Activity (widgets flag, off by default; loaded with later(...) in
   main.js, so with the flag off nothing here is fetched). docs/widgets.md is the full description.

   Only in the iOS and Android apps, and only when the app's own widget plugin is there (TrialRunWidgets: Android
   android/app/src/main/java/com/example/trialrun/widgets/; iOS ios/App/App/TrialRunWidgetsPlugin.swift and the
   extension in ios/App/TrialRunWidgets/, which the owner adds in Xcode). On the website, or in an app build without
   the plugin, this module does nothing at all: no wording is fetched, no hook registers, nothing shows and nothing is
   stored.

   What it hands the plugin (widgetState(), as one JSON string the phone keeps for its widgets; never sent anywhere):
     v, updated, expires  the version, when it was made, and when the widget stops showing it (WG_TTL_MS later), so a
                          widget never keeps old details for long if the app is not opened again (or the flag goes off)
     name                 the puppy's (or kitten's) name as the person typed it, or the app's "Your puppy"
     mood, moodText       happy | needy | asleep (the trial's own puppy face) | awake | ready, and its word
     next                 { task, time, at, until, open, line }: the next routine moment of a live trial (night wakings
                          and the simulation's forecasts left out), or the Road's next step (no time); null if none
     night                { from, to, inShift, line, fromLine, untilLine, countdownLabel, startsInLabel, endsInLabel,
                          activity }: the current or next night shift (the live trial's quiet hours) while a live
                          trial runs, else null. activity: show the Live Activity now (iOS only, if the person turned
                          it on in Me, from 2 hours before it starts)
     labels               { title, next, night, note }: fixed wording in the person's language
   Nothing else: not the person's own name, household names, scores, answers, account or device ids. The wording
   comes from content/<locale>/widgets.json and never gives health advice (the note says to phone the vet).

   When: after every render, every 30 seconds while the app is open, and when it goes to the background; only when
   something changed (or the last copy is an hour old). Cleared: before the first run is done (and so after "Start
   again from scratch"), when "Show my puppy on the widget" is unticked in Me, and when the person signs out or
   deletes their account (until they tick the box again or sign in again). Choices: trialrun.widgets.v1. */
import { addStrings, onContent, plain } from "../../core/content.js";
import { fill, plainText, t } from "../../core/i18n.js";
import { onAfterRender, onBoot, onChange, registerMeCard } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { $, esc, meHead } from "../../core/ui.js";
import { hm } from "../../core/util.js";
import { Pname } from "../puppy/growth.js";
import { nextStep } from "../road.js";
import { mdef } from "../trial/live.js";
import { isLive } from "../trial/quick.js";
import { remExt } from "../trial/reminders.js";
import { liveMood } from "../trial/view.js";
import { onOtherTab } from "../../core/tabs.js";
registerMeCard("wg-me", "reminders");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

export const WIDGETS_KEY = "trialrun.widgets.v1";
export const WG_TTL_MS = 12 * 3600e3;
export const WG_REFRESH_MS = 3600e3;
export const WG_ACTIVITY_LEAD_MS = 2 * 3600e3;
export const WG_MOODS = ["happy", "needy", "asleep", "awake", "ready"];

/* The app's own widget plugin, only inside the native app (never the website or the Claude preview). */
export function wgPlugin() {
  try {
    const C = window.Capacitor;
    if (window.claude || !C || !C.Plugins || typeof C.isNativePlatform !== "function" || !C.isNativePlatform()) return null;
    const P = C.Plugins.TrialRunWidgets;
    return P && typeof P.publish === "function" && typeof P.clear === "function" ? P : null;
  } catch (e) { return null; }
}
const ON = !!wgPlugin();

/* ---------- What is kept on this phone ---------- */
let mem = null;
export function widgetPrefs() {
  if (mem) return mem;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(WIDGETS_KEY) || "null"); } catch (e) { d = null; }
  mem = d && typeof d === "object" && d.v === 1 ? d : { v: 1 };
  mem.show = mem.show !== false;
  mem.live = mem.live === true;
  mem.signedOut = mem.signedOut === true;
  return mem;
}
/* Another tab or window saved the settings (core/tabs.js): read them again. */
onOtherTab(WIDGETS_KEY, () => { mem = null; return true; });
function keep() { try { localStorage.setItem(WIDGETS_KEY, JSON.stringify(widgetPrefs())); } catch (e) { /* this visit only */ } }

/* ---------- The widget's wording (content/<locale>/widgets.json) ---------- */
const W = {};
const w = (id, vars) => (W[id] == null ? "" : fill(W[id], vars || {}));

/* ---------- The night shift: the live trial's quiet hours { from, to } (whole hours) ---------- */
/* The night shift going on at now, or the next one, as { from, to } (ms); cut at the trial's end; null when none. */
export function nightShift(q, now, end) {
  if (!q || !Number.isFinite(q.from) || !Number.isFinite(q.to) || q.from === q.to) return null;
  const b = new Date(now);
  for (let d = -1; d <= 2; d++) {
    const from = new Date(b.getFullYear(), b.getMonth(), b.getDate() + d, q.from).getTime();
    const to = new Date(b.getFullYear(), b.getMonth(), b.getDate() + d + (q.from < q.to ? 0 : 1), q.to).getTime();
    if (to <= now) continue;
    if (Number.isFinite(end) && from >= end) return null;
    return { from, to: Number.isFinite(end) ? Math.min(to, end) : to };
  }
  return null;
}

/* The live trial running on this phone, as { moments: [{ task, at, win }], quiet, end }, or null. The hour-by-hour
   trial's own, or another host's through remExt.src (the simulation's, the kitten's; features/trial/reminders.js). */
function liveNow() {
  let o = null;
  try { o = remExt.src ? remExt.src() : null; } catch (e) { o = null; }
  if (o) {
    if (!o.running) return null;
    let all = [];
    try { all = o.moments() || []; } catch (e) { all = []; }
    const kt = S.cat && S.cat.trial && S.cat.trial.live && S.cat.trial.status === "running" ? S.cat.trial.live : null;
    const quiet = kt && kt.quiet ? kt.quiet : { from: S.liveSetup.from, to: S.liveSetup.to };
    const end = kt && kt.end ? kt.end : all.reduce((m, x) => Math.max(m, x.at + (x.win || 0) * 60000), 0) || undefined;
    return { moments: all.filter((x) => !x.forecast && x.kind !== "night").map((x) => ({ task: widgetText(x.label), at: x.at, win: x.win })), quiet, end };
  }
  const tt = S.trial;
  if (!isLive(tt) || tt.status !== "running") return null;
  const L = tt.live;
  return { moments: L.moments.filter((x) => x.st === "due" && x.kind !== "night").map((x) => ({ task: widgetText(mdef(x).label), at: x.at, win: x.win })), quiet: L.quiet, end: L.end };
}
const widgetText = (s) => plainText(s).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

function moodOf(live, night, now) {
  if (S.trial && S.trial.status === "running") { try { const m = liveMood(); if (WG_MOODS.includes(m)) return m; } catch (e) { /* not drawn yet */ } }
  if (live) return night && now >= night.from ? "asleep" : "awake";
  return "ready";
}

/* ---------- The state the widgets show ---------- */
export function widgetState(now = Date.now()) {
  const live = liveNow(), caps = WG.caps || {};
  let next = null, night = null;
  if (live) {
    const x = live.moments.filter((m) => m.at + m.win * 60000 > now).sort((a, b) => a.at - b.at)[0];
    if (x) {
      const until = x.at + x.win * 60000, open = now >= x.at;
      next = { task: x.task, time: hm(x.at), at: x.at, until, open, line: open ? w("next-now", { task: x.task, until: hm(until) }) : w("next-at", { time: hm(x.at), task: x.task }) };
    }
    const n = nightShift(live.quiet, now, live.end);
    if (n) {
      const inShift = now >= n.from, fromLine = w("night-from", { time: hm(n.from) }), untilLine = w("night-until", { time: hm(n.to) });
      const startsInLabel = w("night-starts-in"), endsInLabel = w("night-ends-in");
      /* Both lines go, so a widget can switch from "starts" to "until" on its own when the night shift begins. */
      night = { from: n.from, to: n.to, inShift, line: inShift ? untilLine : fromLine, fromLine, untilLine,
        countdownLabel: inShift ? endsInLabel : startsInLabel, startsInLabel, endsInLabel,
        activity: !!(caps.liveActivities && widgetPrefs().live && (inShift || n.from - now <= WG_ACTIVITY_LEAD_MS)) };
    }
  } else {
    let n = null; try { n = nextStep(); } catch (e) { n = null; }
    const task = n ? widgetText(n.label) : "";
    if (task) next = { task, time: "", at: null, until: null, open: false, line: task };
  }
  const mood = moodOf(live, night, now);
  return {
    v: 1, updated: now, expires: now + WG_TTL_MS,
    name: widgetText(Pname()).slice(0, 20),
    mood, moodText: w("mood-" + mood),
    next, night,
    labels: { title: w("title"), next: w("next"), night: w("night"), note: w("note") }
  };
}

/* ---------- Handing it to the plugin ---------- */
/* caps: what the plugin says it can do ({ widgets, liveActivities }); last: what was last handed over (for the tests). */
export const WG = { caps: null, last: undefined, sentAt: 0, msg: "" };
const shown = () => { const p = widgetPrefs(); return p.show && !p.signedOut && !!(S.onboard && S.onboard.done); };
const sameAs = (st) => JSON.stringify(Object.assign({}, st, { updated: 0, expires: 0 }));
let chain = Promise.resolve(), lastKey = null;
export function widgetsSync(force) {
  const P = wgPlugin(); if (!P) return chain;
  const now = Date.now(), st = shown() ? widgetState(now) : null, key = st ? sameAs(st) : "";
  if (!force && key === lastKey && (!st || now - WG.sentAt < WG_REFRESH_MS)) return chain;
  lastKey = key; WG.last = st; WG.sentAt = now;
  chain = chain.then(() => (st ? P.publish({ json: JSON.stringify(st) }) : P.clear())).catch(() => { /* the widget is optional: never break the app */ });
  redrawPreview();
  return chain;
}
/* Clears the widget now (signing out, deleting the account). */
export function widgetsClear() { lastKey = null; return widgetsSync(true); }

/* ---------- Me: the Home screen widget card (in the app only) ---------- */
function previewHtml() {
  const st = shown() ? widgetState() : null;
  if (!st) return `<p class="small" id="wg-now">${widgetPrefs().signedOut ? t("widgets.me.signed_out") : t("widgets.me.empty")}</p>`;
  const rows = [st.name + " · " + st.moodText];
  if (st.next) rows.push(st.labels.next + ": " + st.next.line);
  if (st.night) rows.push(st.labels.night + ": " + st.night.line);
  return `<p class="small" id="wg-now">${t("widgets.me.now")}</p><ul class="small" id="wg-preview">${rows.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`;
}
/* The card's "Your widget shows now" follows each new state while Me is open. */
function redrawPreview() { const n = $("#wg-show-now"); if (n) n.innerHTML = previewHtml(); }
export function widgetsMeHtml() {
  const p = widgetPrefs(), caps = WG.caps || {};
  const live = caps.liveActivities ? `<label class="check"><input type="checkbox" data-wg="live"${p.live ? " checked" : ""} aria-describedby="wg-live-h"> ${t("widgets.me.live")}</label><p class="small" id="wg-live-h">${t("widgets.me.live_hint")}</p>` : "";
  return `<div class="card" id="wg-me">${meHead(t("widgets.me.title"))}<p class="small">${t("widgets.me.text")}</p><div id="wg-show-now">${previewHtml()}</div>
    <label class="check"><input type="checkbox" data-wg="show"${p.show && !p.signedOut ? " checked" : ""} aria-describedby="wg-show-h"> ${t("widgets.me.show")}</label><p class="small" id="wg-show-h">${t("widgets.me.show_hint")}</p>
    ${live}<p class="small" id="wg-msg" role="status" aria-live="polite">${esc(WG.msg)}</p></div>`;
}
function placeMe() {
  if (S.view !== "me" || $("#wg-me")) return;
  const nt = $("#nt-me"), settings = document.querySelector('#view [data-act="sound"]'), card = settings && settings.closest(".card");
  if (nt) nt.insertAdjacentHTML("afterend", widgetsMeHtml());
  else if (card) card.insertAdjacentHTML("beforebegin", widgetsMeHtml());
  else { const v = $("#view"); if (v) v.insertAdjacentHTML("beforeend", widgetsMeHtml()); }
}
function redrawMe() {
  const n = $("#wg-me"); if (!n) return;
  const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.wg : null;
  n.outerHTML = widgetsMeHtml();
  if (f) { const el = document.querySelector(`#wg-me [data-wg="${f}"]`); if (el) el.focus(); }
}

/* ---------- Signing out clears the widget ---------- */
let wasIn = null;
function watchAccount() {
  const C = window.TRCloud;
  if (!C || !C.enabled || typeof C.onChange !== "function") return;
  try { wasIn = !!(C.user && C.user()); } catch (e) { wasIn = false; }
  /* Signed in again since the widget was cleared (a sign-in link opens the app afresh): show the puppy again. */
  if (wasIn && widgetPrefs().signedOut) { widgetPrefs().signedOut = false; keep(); }
  C.onChange((user) => {
    const now = !!user;
    if (wasIn && !now) { widgetPrefs().signedOut = true; keep(); widgetsClear(); redrawMe(); }
    else if (!wasIn && now && widgetPrefs().signedOut) { widgetPrefs().signedOut = false; keep(); widgetsSync(true); redrawMe(); }
    wasIn = now;
  });
}

/* ---------- Wiring (the app only) ---------- */
if (ON) {
  addStrings("widgets");
  onContent("widgets", (c) => { for (const x of (c.items || []).map(plain)) W[x.id] = x.text; });
  onChange("[data-wg]", (el) => {
    const p = widgetPrefs(), k = el.dataset.wg;
    if (k === "show") { p.show = !!el.checked; if (el.checked) p.signedOut = false; }
    else if (k === "live") p.live = !!el.checked;
    else return;
    keep(); WG.msg = t("widgets.me.saved");
    widgetsSync(true).then(redrawMe);
  });
  onBoot(() => {
    const P = wgPlugin();
    if (P && typeof P.info === "function") {
      Promise.resolve().then(() => P.info()).then((r) => { WG.caps = r && typeof r === "object" ? { widgets: r.widgets !== false, liveActivities: r.liveActivities === true } : null; },
        () => { WG.caps = null; }).then(() => { widgetsSync(true); redrawMe(); });
    }
    watchAccount();
    setInterval(() => { if (document.visibilityState !== "hidden") widgetsSync(); }, 30000);
    document.addEventListener("visibilitychange", () => widgetsSync(true));
  });
  let lastView = null;
  onAfterRender(() => {
    if (S.view !== lastView) { if (lastView === "me") WG.msg = ""; lastView = S.view; }
    widgetsSync();
    placeMe();
  }, 75);
}
