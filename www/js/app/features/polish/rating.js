/* The stores' rating prompt in the iOS and Android apps (ratingPrompt flag, off by default; docs/store-polish.md).
   The rules are in rating-rules.js; this module watches for a positive moment and, when the rules allow it, asks the
   operating system for the store's own prompt. It draws nothing and has no wording: the app never asks "Are you
   happy?" first (store rules forbid that), and on the website, where there is no store prompt, it does nothing.

   The adapter: no in-app review plugin is a dependency yet, so this uses one only if the native build registered it:
   @capacitor-community/in-app-review ("InAppReview") or @capawesome/capacitor-app-review ("AppReview"), both with
   requestReview(). Without either, ratingAdapter() is null and nothing is ever asked (docs/store-polish.md says which
   to add). Neither plugin tells the app whether the prompt was shown or what was chosen, and nothing is sent anywhere:
   the record (launch count, first start, the times the prompt was asked for) stays on the phone (trialrun.rating.v1).

   Moments, each seen as a change while the app is open: the certificate earned (certReady), the test passed
   (allPassed), a simulation trial that ends "as good as a careful carer" for the puppy's welfare. */
import { flag } from "../../core/flags.js";
import { onAfterRender } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { allPassed, certReady } from "../screens.js";
import { nativeCap } from "../store/native.js";
import { RATING_KEY, ratingAllowed, ratingMomentOf, ratingRecord } from "./rating-rules.js";
import { onOtherTab } from "../../core/tabs.js";

export const RATING_ON = flag("ratingPrompt") === true;
export const RATING_PAUSE_MS = 1500;   // after the moment, so the prompt does not cover the screen that celebrates it
export const ratingLog = [];           // this session's decisions, for the tests and the console: { moment, ok, why, at }

function read() { try { return JSON.parse(localStorage.getItem(RATING_KEY) || "null"); } catch (e) { return null; } }
/* Another tab or window saved the record (core/tabs.js): take it over (it is read at start-up only). */
onOtherTab(RATING_KEY, () => { if (rec) rec = ratingRecord(read()); return false; });
function keep(rec) { try { localStorage.setItem(RATING_KEY, JSON.stringify(rec)); } catch (e) { /* this session only */ } }

/* The store's prompt in the native app, or null (the website, or no plugin in this build). */
export function ratingAdapter() {
  const C = nativeCap(); if (!C || !C.Plugins) return null;
  for (const name of ["InAppReview", "AppReview"]) {
    const p = C.Plugins[name];
    if (p && typeof p.requestReview === "function") return { name, request: () => p.requestReview() };
  }
  return null;
}

let rec = null, before = null, firstRun = false, error = false, timer = null;
export const ratingState = () => ({ record: rec ? JSON.parse(JSON.stringify(rec)) : null, firstRunThisSession: firstRun, errorThisSession: error, log: ratingLog.slice() });
/* For other modules (and the tests): something went wrong in this session, so no prompt until the next start. */
export function ratingNoteError() { error = true; if (timer) { clearTimeout(timer); timer = null; } }

const UNDER_WAY = ["play", "debrief", "planner", "skip"];
export function trialUnderWay() {
  if (S.trial && S.trial.status === "running") return true;
  if (S.sim && typeof S.sim === "object" && (S.sim.live || UNDER_WAY.includes(S.sim.phase)) && S.sim.phase !== "result") return true;
  return !!(S.cat && S.cat.trial && S.cat.trial.status === "running");
}
const snapshot = () => {
  const r = S.sim && S.sim.result;
  return { cert: !!certReady(), test: !!allPassed(), goodDayAt: r && r.grades && r.grades.welfare === "asGood" ? r.at || 0 : 0 };
};

function decide(moment) {
  const now = Date.now(), adapter = ratingAdapter();
  const d = ratingAllowed(rec, { moment, available: !!adapter, firstRunThisSession: firstRun, errorThisSession: error,
    trialUnderWay: trialUnderWay(), offline: navigator.onLine === false }, now);
  ratingLog.push({ moment, ok: d.ok, why: d.why, at: now });
  if (!d.ok || timer) return;
  timer = setTimeout(() => {
    timer = null;
    /* Checked again: an error or a trial may have started during the pause. */
    const again = ratingAllowed(rec, { moment, available: true, firstRunThisSession: firstRun, errorThisSession: error,
      trialUnderWay: trialUnderWay(), offline: navigator.onLine === false }, Date.now());
    if (!again.ok) { ratingLog.push({ moment, ok: false, why: again.why, at: Date.now() }); return; }
    rec.asked.push(Date.now()); keep(rec);   // counted when asked: the store may show nothing, and never says
    try { const p = adapter.request(); if (p && typeof p.catch === "function") p.catch(() => {}); } catch (e) { /* nothing shown */ }
  }, RATING_PAUSE_MS);
}

if (RATING_ON) {
  rec = ratingRecord(read());
  rec.launches++; keep(rec);
  window.addEventListener("error", ratingNoteError);
  window.addEventListener("unhandledrejection", ratingNoteError);
  onAfterRender(() => {
    if (!S.onboard || !S.onboard.done || S.view === "intro") firstRun = true;
    if (window.TR && window.TR.ready === "failed") error = true;
    const now = snapshot();
    if (!before) { before = now; return; }   // the first screen: what was already true does not count
    const m = ratingMomentOf(before, now);
    before = now;
    if (m) decide(m);
  });
}
