/* The quick trial: three puppy days in a few minutes. The hour-by-hour simulation lives here. */
import { pace } from "../../core/pace.js";
import { RENDER, onAfterRender, registerAction, registerClick } from "../../core/registry.js";
import { render, updateTop } from "../../core/router.js";
import { S, addXp, newTrial, save } from "../../core/state.js";
import { floatFx, fx, wiggle } from "../../core/ui.js";
import { hm, track } from "../../core/util.js";
import { walkCues } from "../games/walk.js";
import { breed } from "../match.js";
import { bestFromTrial } from "../progress.js";
import { setLastAct, suppressClick } from "../puppy/room.js";
import { EVENTS } from "./events.js";
import { liveAdvance, liveDay, liveEvents, liveNow, liveOpen, liveTouch, liveWhoNow, liveWrapUp, startLive } from "./live.js";
import { liveCancel } from "./reminders.js";
import { updateLive } from "./view.js";

export let timer = null;

/* ---------- Trial simulation ---------- */
/* In a live trial, day and hour follow the real clock (see liveClock), and absHour counts real hours since the start. */
export const isLive = (t) => t.mode === "live" && !!t.live;
export const absHour = (t) => (isLive(t) ? t.abs || 0 : (t.day - 1) * 24 + t.hour);
export const isNight = (t) => { if (isLive(t)) { const q = t.live.quiet; return q.from === 0 ? t.hour < q.to : t.hour >= q.from || t.hour < q.to; } return t.hour >= 23 || t.hour < 7; };
export const wakeHour = (t) => (isLive(t) ? t.live.quiet.to : 7);
export const isNapping = (t) => t.napUntil != null && absHour(t) < t.napUntil;
export const hh = (h) => String(h).padStart(2, "0") + ":00";
export function cost(label, amount) { const t = S.trial; t.ledger.push({ d: t.day, label, amount }); }
export function logLine(text, at) {
  const t = S.trial;
  if (isLive(t)) {
    /* Live diary lines carry the real time they happened, including while the app was closed. */
    const ts = at || liveNow(), L = t.live;
    L.diary.unshift({ at: ts, text }); if (L.diary.length > 500) L.diary.length = 500;
    t.log.unshift("Day " + liveDay(L, ts) + ", " + hm(ts) + ": " + text);
  } else t.log.unshift("Day " + t.day + ", " + hh(t.hour) + ": " + text);
  t.log = t.log.slice(0, 5);
}
export function liveCount(k) { const t = S.trial; if (!isLive(t)) return; const ds = t.live.ds, d = ds[t.day] || (ds[t.day] = { acc: 0, chew: 0 }); d[k]++; }
export function accident(where) { const t = S.trial; t.mess = { kind: "puddle", until: absHour(t) + 2 }; t.st.accidents++; liveCount("acc"); t.m.toilet = 60; cost("Cleaning up an accident", 2); logLine("Accident " + where + ". House training takes a step back."); }
export function chew() { const t = S.trial; const items = [["a shoe", 40], ["a phone charger", 15], ["a cushion", 20]]; const it = items[t.st.chews % 3]; t.mess = { kind: "chew", what: it[0].replace(/^a /, ""), until: absHour(t) + 3 }; t.st.chews++; liveCount("chew"); t.lastChew = absHour(t); t.m.play = Math.min(100, t.m.play + 20); cost("Replacing " + it[0], it[1]); logLine("Bored and lonely, the puppy chewed " + it[0] + "."); }
export function credit(k, i) { const t = S.trial; if (i == null) i = isLive(t) ? liveWhoNow() : S.house.duty; if (!t.by[i]) t.by[i] = { acts: 0, nights: 0, calls: 0 }; t.by[i][k]++; }
export function startTrial() {
  if (isLive(S.trial) && S.trial.status === "running") liveCancel();
  S.house.people = S.house.people.map((n) => n.trim()); S.trial = newTrial(); const t = S.trial; t.status = "running";
  if (S.liveSetup.mode === "live") return startLive();
  cost("Bed, crate, bowls, lead and toys", 150); logLine("The puppy is home. Toilet first, then breakfast.");
  track("trial_started", { mode: "quick" });
}
export function act(kind) {
  const t = S.trial, m = t.m, b = breed();
  if (t.status !== "running" || t.pending || isNight(t) || t.away) return;
  if (isNapping(t) && kind !== "wake") { logLine("The puppy is asleep. Let sleeping dogs lie."); floatFx("Shh, asleep", true); updateLive(); return; }
  if (kind === "pet") {
    wiggle(); fx("tap");
    if (t.petHour === absHour(t)) { floatFx("♥"); return; }
    t.petHour = absHour(t); m.company = Math.min(100, m.company + 5); floatFx("♥ Company +5"); updateLive(); save(); return;
  }
  if (kind === "train") { t.tr = { rep: 0, hits: 0, phase: "ready", fb: null, res: [] }; liveTouch("train"); save(); render(); return; }
  if (kind === "walk") { t.walk = { phase: "ready", i: 0, cues: walkCues(), res: [], fb: null }; liveTouch("walk"); save(); render(); return; }
  if (["feed", "toilet", "play", "nap"].includes(kind)) setLastAct({ kind, until: Date.now() + 1800 });
  const before = Object.assign({}, m);
  if (kind === "feed") {
    if (m.food > 80 && !liveOpen("meal")) { logLine("Not hungry yet. Extra meals lead to an overweight dog."); }
    else { if (m.food < 60) addXp(2); m.food = 100; m.company = Math.min(100, m.company + 8); m.toilet = Math.max(0, m.toilet - 15); t.st.feeds++; credit("acts"); cost("Puppy food", { S: 0.6, M: 0.9, L: 1.4 }[b.size]); logLine("Fed. Puppies often need the toilet soon after eating."); liveTouch("feed"); }
  } else if (kind === "toilet") { if (m.toilet < 60) addXp(2); m.toilet = 100; m.company = Math.min(100, m.company + 8); t.st.toilets++; credit("acts"); logLine("Toilet break outside, with praise."); liveTouch("toilet"); }
  else if (kind === "play") { if (m.play < 60) addXp(2); m.play = Math.min(100, m.play + 30); m.company = Math.min(100, m.company + 20); m.rest = Math.max(0, m.rest - 12); m.toilet = Math.max(0, m.toilet - 10); t.st.plays++; credit("acts"); logLine("A game with the ball."); }
  else if (kind === "nap") { t.napUntil = absHour(t) + 2; logLine("Settled for a nap."); }
  const names = { food: "Food", toilet: "Toilet", play: "Play", company: "Company", rest: "Rest" };
  const up = Object.keys(names).filter((k) => m[k] - before[k] >= 10).map((k) => names[k] + " +" + (m[k] - before[k]));
  if (up.length) { floatFx(up.slice(0, 2).join(" · ")); fx("good"); wiggle(); } else if (kind === "nap") floatFx("Nap time");
  updateLive(); updateTop(); save();
}
export function tick() {
  const t = S.trial, m = t.m, b = breed(), live = isLive(t);
  /* A live trial has already set the day and hour from the real clock (liveAdvance), and ends at its planned time. */
  if (!live) { t.hour++; if (t.hour >= 24) { t.hour = 0; t.day++; } }
  if (!live && t.day === 3 && t.hour >= 22) { finishTrial(); return; }
  const night = isNight(t), nap = isNapping(t);
  if (night) { m.toilet -= 7; m.food -= 3; m.rest = Math.min(100, m.rest + 12); }
  else if (nap) { m.rest = Math.min(100, m.rest + 25); m.toilet -= 8; m.food -= 5; }
  else {
    m.food -= 7; m.toilet -= 14; m.play -= 2 + b.ex * 1.3; m.company -= 6; m.rest -= 6;
    t.st.wakeHours++; if (Object.values(m).every((v) => v > 25)) t.st.okHours++;
  }
  for (const k in m) m[k] = Math.max(0, Math.round(m[k]));
  if (t.hour === wakeHour(t)) { m.toilet = Math.min(m.toilet, 25); logLine("Morning. The puppy is awake and needs the toilet straight away."); }
  if (m.toilet <= 0) accident(night ? "overnight" : "indoors");
  if (!night && !nap) {
    if (m.rest <= 0) { t.napUntil = absHour(t) + 2; m.rest = 10; logLine("Overtired and nippy, the puppy crashed out. Puppies need a lot of sleep."); }
    if (m.play < 20 && m.company < 30 && absHour(t) - t.lastChew > 5) chew();
    if (m.food <= 0 && t.hour % 4 === 0) logLine("A meal was missed. A hungry puppy cannot settle or learn.");
  }
  if (live) { liveEvents(); return; }
  const ev = EVENTS.find((e) => e.day === t.day && e.hour === t.hour && !t.fired.includes(e.id) && (!e.cond || e.cond()));
  if (ev) { t.pending = ev.id; t.result = null; t.fired.push(ev.id); fx("event"); save(); render(); return; }
  updateLive(); save(); syncTimer();
}
export function finishTrial() { const t = S.trial; if (isLive(t)) liveWrapUp(); t.status = "done"; S.road.trialDone = true; bestFromTrial(S.best, t); track("trial_finished", { day: t.day || 0, household: S.house.people.filter(Boolean).length || 1, mode: t.mode || "quick" }); t.pending = null; t.result = null; addXp(40); save(); render(); }
export function trialTotals() {
  const t = S.trial, spent = t.ledger.reduce((s, l) => s + l.amount, 0);
  const care = t.st.wakeHours ? Math.round(100 * t.st.okHours / t.st.wakeHours) : 0;
  return { spent, care };
}
export function syncTimer() {
  clearTimeout(timer); timer = null;
  const t = S.trial;
  if (S.view === "trial" && t.status === "running" && !isLive(t) && !t.pending && !t.paused && !t.tr && !t.walk) timer = setTimeout(tick, (isNight(t) ? 450 : 2600) * pace().m);
}
export const clockNow = () => { const t = S.trial; return isLive(t) ? "Day " + t.day + " of " + t.live.days + " · " + hm(Date.now()) : "Day " + t.day + " · " + hh(t.hour); };
export const clockText = () => (S.trial.status === "running" ? clockNow() : "Practice game");
registerClick((d) => d.do, (d, b, e) => {
  if (suppressClick) return; return act(d.do);
}, 130);
registerAction("tstart", (d, b, e) => {
  startTrial(); return RENDER;
});
registerAction("tsetup", (d, b, e) => {
  const t = S.trial;
  if (isLive(t) && t.status === "running") liveCancel(); S.trial = newTrial(); return RENDER;
});
registerAction("tend", (d, b, e) => {
  const t = S.trial;
  if (isLive(t) && t.status === "running") { if (typeof window.confirm === "function" && !window.confirm("End the live trial now? Its reminders will be cancelled.")) return; liveAdvance(Date.now()); if (t.status !== "running") { save(); return render(); } } finishTrial(); return;
});
registerAction("pause", (d, b, e) => {
  const t = S.trial;
  if (t.away || isLive(t)) return; t.paused = !t.paused; return RENDER;
});
registerAction("step", (d, b, e) => {
  const t = S.trial;
  if (t.status === "running" && !isLive(t) && t.paused && !t.pending && !t.tr) { tick(); return; } return RENDER;
});
onAfterRender(syncTimer, 30);
