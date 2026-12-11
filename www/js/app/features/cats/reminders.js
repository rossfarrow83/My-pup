/* Reminders for the kitten's live trial (cats flag, a kitten chosen), like the puppy's: a local notification at each
   moment of the kitten routine in the iOS and Android apps, or a browser notification while a tab is open. They go
   through features/trial/reminders.js (remExt), so the wording, the permission flow and the Reminders card are the
   same as the puppy trial's, and on Android they stay ordinary, inexact alarms (features/store/native.js). The
   kitten trial already has its own "Add to calendar" link, so the card leaves the calendar file out.

   With more than one person in the household, each reminder says whose turn it is (the rota). Live households
   (liveHouseholds flag) share the kitten's live trial between phones: features/cats/share.js. */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBoot } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { lnPlugin, liveListen, liveSchedule, remExt, reminderCardHtml, webNote, webShowNote } from "../trial/reminders.js";
import { catMode } from "./species.js";
import { shared, who } from "../household.js";
import "./share.js";
import { catCoverIdx, catExt, catIsMe, catLive, catMomentWords } from "./trial.js";

const remDef = () => ({ native: "off", web: "off", inexact: false });
/* The kitten's live trial (running or just finished), with its reminder settings. */
function kLive() {
  const tt = S.cat && S.cat.trial;
  if (!tt || !catLive(tt)) return null;
  if (!tt.live.rem) {
    /* A new trial: the choices made for the last live trial carry over, as in the puppy trial. */
    tt.live.rem = remDef();
    if (lnPlugin() && S.liveSetup.remNative === "on") tt.live.rem.native = "on";
    try { if (webNote() && S.liveSetup.remWeb === "on" && Notification.permission === "granted") tt.live.rem.web = "on"; } catch (e) { /* no notifications here */ }
  }
  if (!Array.isArray(tt.live.remSeen)) tt.live.remSeen = [];
  return tt;
}
const running = (tt) => !!(tt && tt.status === "running");
function noteFor(x) {
  const w = catMomentWords(x.k), i = catCoverIdx(x.g || "day");
  const turn = shared() ? (catIsMe(i) ? t("trial.reminders.your_turn") : t("trial.reminders.s_turn", { i: who(i) })) : "";
  return { label: w.label, what: w.what || "", title: t("trial.reminders.text", { label: w.label }), body: t("trial.reminders.you_have_minutes", { v1: turn, count: x.win }) };
}
/* The routine's moments still due, in time order. */
export function kittenUpcoming() {
  const tt = kLive(); if (!tt) return [];
  const now = Date.now();
  return tt.live.moments.filter((x) => x.st === "due" && x.at + x.win * 60000 > now).sort((a, b) => a.at - b.at)
    .map((x) => Object.assign({ id: x.id, k: x.k, kind: x.kind, at: x.at, win: x.win, forecast: false }, noteFor(x)));
}
function src() {
  const tt = kLive(); if (!tt) return null;
  return { id: tt.live.id, rem: tt.live.rem, running: running(tt), moments: kittenUpcoming };
}
export function kittenReminderHtml() { const tt = kLive(); return tt && running(tt) ? reminderCardHtml(tt.live.rem, { calendar: false }) : ""; }

/* A browser notification when a moment opens while a tab is open. */
function webBeat() {
  const tt = kLive(); if (!tt || !running(tt) || tt.live.rem.web !== "on") return;
  const now = Date.now();
  for (const x of tt.live.moments) {
    if (x.st !== "due" || now < x.at || now - x.at > 2 * 60000 || tt.live.remSeen.includes(x.id)) continue;
    tt.live.remSeen.push(x.id);
    webShowNote(tt.live.rem, noteFor(x), "trialrun-" + x.id);
  }
}

let lastKey = null;
if (catMode) {
  addStrings("kitten-live");
  remExt.src = src;
  catExt.rota.push(() => liveSchedule());
  onAfterRender(() => {
    const tt = kLive(), key = tt && running(tt) ? tt.live.id : null;
    /* The card goes under the kitten's Today panel. */
    const old = document.getElementById("rem-card"); if (old) old.remove();
    const today = S.view === "trial" && document.getElementById("today");
    if (today && key) today.insertAdjacentHTML("afterend", kittenReminderHtml());
    if (key !== lastKey) { lastKey = key; if (key) liveListen(); liveSchedule(); }
  }, 36);
  onBoot(() => {
    const again = () => { const tt = kLive(); if (tt && running(tt)) liveSchedule(); };
    document.addEventListener("visibilitychange", again);
    setInterval(webBeat, 15000);
  });
}
