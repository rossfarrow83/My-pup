/* Reminders for the simulation's live trial (sim2 flag). They come from the simulation's own moments: the routine
   plan's moments on the real clock (store.js livePlanned, from momentsForDay) and the night wakings the model
   expects (forecastNightWakings), not from the hour-by-hour trial's fixed list. They go through the same local
   notifications, browser notifications and calendar file as that trial: features/trial/reminders.js hands over to
   this module through remExt.src, and the Reminders card and its buttons are the same. On Android every reminder
   stays an ordinary, inexact alarm: the plugin is wrapped in features/store/native.js (isExactNotification: false).

   When are they worked out again? When the trial starts or ends, when reminders are switched on, when a moment is
   answered, and whenever the app goes to the background or comes back (the night forecast follows what was done). */
import { t } from "../../core/i18n.js";
import { onAfterRender, onBoot } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { ymd } from "../../core/util.js";
import { lnPlugin, liveListen, liveSchedule, remExt, reminderCardHtml, webNote, webShowNote } from "../trial/reminders.js";
import { forecastNightWakings } from "../sim/index.js";
import { shareTurn } from "./share.js";
import { liveAt, liveEndT, liveNowT, livePlanned, sim, simData } from "./store.js";
import { SIM_WANTED } from "./load.js";

const FORECAST_DAYS = 2;
export const remDef = () => ({ native: "off", web: "off", inexact: false });
/* The running sim live trial's state, or null. An old (hour-by-hour) trial still running on this phone keeps its own reminders. */
export function simLive() {
  const st = S.sim;
  if (!st || st.mode !== "live" || !st.live || S.trial.status === "running") return null;
  if (!st.live.rem) st.live.rem = remDef();
  if (!Array.isArray(st.live.seen)) st.live.seen = [];
  return st;
}
const running = (st) => !!(st && st.phase === "play" && sim() && sim().s.t < liveEndT());

/* The night wakings the model expects, worked out at most once per simulated minute. */
let fc = { key: "", list: [] };
function nights() {
  const m = sim(), st = S.sim, key = st.seed + ":" + m.s.t + ":" + st.live.answered.length;
  if (fc.key !== key) {
    const until = Math.min(liveEndT(), Math.max(m.s.t, liveNowT()) + FORECAST_DAYS * 1440);
    let list = [];
    try { list = forecastNightWakings(m, until, st.plan.moments ? st.plan : null); } catch (e) { list = []; }
    fc = { key, list };
  }
  return fc.list;
}
const nightWin = () => { const mo = simData().schedule.routinePlan.moments.find((x) => x.onNightWaking); return (mo && mo.windowMinutes) || 20; };

export const MOMENT_KEYS = ["wake", "breakfast", "afterbreakfast", "train1", "lunch", "afterlunch", "walk", "dinner", "afterdinner", "train2", "bed", "night"];
/* A reminder's wording: the same sentences as the hour-by-hour trial's reminders. */
export function noteFor(x) {
  const label = t("sim.ui.moment." + (MOMENT_KEYS.includes(x.k) ? x.k : "other"));
  const turn = shareTurn(x.g);
  return { label, title: t("trial.reminders.text", { label }), body: t("trial.reminders.you_have_minutes", { v1: turn + (x.kind === "night" ? t("trial.reminders.the_puppy_is_awake_and") : ""), count: x.win }) };
}
/* Every moment still to come in the trial, with the expected night wakings, in time order. */
export function upcoming(withNights = true) {
  const st = S.sim, m = sim(); if (!m) return [];
  const from = Math.max(m.s.t, liveNowT()) - 60, out = livePlanned(from).filter((x) => !x.done);
  if (withNights) {
    const win = nightWin(); let last = -Infinity, n = 0;
    for (const tt of nights()) {
      if (tt - last < win) continue;
      last = tt;
      const at = liveAt(tt);
      out.push({ id: ymd(new Date(at)) + "-night" + (++n), k: "night", kind: "night", g: "night", t: tt, at, win, command: { type: "nightTrip", calm: true }, forecast: true });
    }
  }
  return out.sort((a, b) => a.at - b.at).map((x) => Object.assign(x, noteFor(x), { what: "" }));
}

/* ---------- Hand-over from features/trial/reminders.js ---------- */
function src() {
  const st = simLive(); if (!st) return null;
  return { id: "sim" + (st.seed >>> 0).toString(36), rem: st.live.rem, running: running(st), moments: () => upcoming(true) };
}
export function reminderHtml() { const st = simLive(); return st && running(st) ? reminderCardHtml(st.live.rem) : ""; }

/* Starting a live trial: the choices made for the last live trial carry over (as in the hour-by-hour trial). */
export function remindersAtStart() {
  const st = simLive(); if (!st) return;
  if (lnPlugin() && S.liveSetup.remNative === "on") st.live.rem.native = "on";
  try { if (webNote() && S.liveSetup.remWeb === "on" && Notification.permission === "granted") st.live.rem.web = "on"; } catch (e) { /* no notifications here */ }
}

/* Browser notifications while a tab is open: a moment opening, or the puppy waking in the night. */
function webBeat() {
  const st = simLive(); if (!st || !running(st) || st.live.rem.web !== "on") return;
  const now = Date.now(), m = sim();
  for (const x of livePlanned(liveNowT() - 5)) {
    if (x.done || now < x.at || now - x.at > 2 * 60000 || st.live.seen.includes(x.id)) continue;
    st.live.seen.push(x.id); if (st.live.seen.length > 100) st.live.seen.shift();
    const n = noteFor(x); webShowNote(st.live.rem, n, "trialrun-" + x.id);
  }
  const na = m.s.nightAwake;
  if (na && m.s.t - na.since <= 2) {
    const id = "night-" + na.since;
    if (!st.live.seen.includes(id)) { st.live.seen.push(id); webShowNote(st.live.rem, noteFor({ k: "night", kind: "night", g: "night", win: nightWin() }), "trialrun-" + id); }
  }
}

let lastKey = null;
if (SIM_WANTED) {
  remExt.src = src;
  /* Start, end or a different trial: schedule again (or cancel). */
  onAfterRender(() => {
    const st = simLive(), key = st && running(st) ? String(st.seed) : null;
    if (key === lastKey) return;
    lastKey = key;
    if (key) liveListen();
    liveSchedule();
  }, 61);
  onBoot(() => {
    const again = () => { const st = simLive(); if (st && running(st)) liveSchedule(); };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("pagehide", again);
    setInterval(webBeat, 15000);
  }, 901);
}
/* For the tests: what would be scheduled now. */
export const simReminderList = () => (simLive() ? upcoming(true).map((x) => ({ id: x.id, k: x.k, at: x.at, win: x.win, title: x.title, body: x.body, forecast: !!x.forecast })) : []);
