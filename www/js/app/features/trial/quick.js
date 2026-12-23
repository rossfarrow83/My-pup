/* The quick trial: three puppy days in a few minutes. The hour-by-hour simulation lives here. */
import { t } from "../../core/i18n.js";
import { pace } from "../../core/pace.js";
import { RENDER, onAfterRender, registerAction, registerClick, soundCue } from "../../core/registry.js";
import { render, updateTop } from "../../core/router.js";
import { S, addXp, newTrial, save } from "../../core/state.js";
import { floatFx, fx, wiggle } from "../../core/ui.js";
import { hm, track } from "../../core/util.js";
import { walkCues } from "../games/walk.js";
import { breed } from "../match.js";
import { bestFromTrial } from "../progress.js";
import { setLastAct, suppressClick } from "../puppy/room.js";
import { isLive } from "../screens.js";
import { catMode } from "../cats/species.js";
import { lockGame, otherTabPlays } from "../tablock.js";
import { EVENTS } from "./events.js";
import { liveAdvance, liveDay, liveEvents, liveNow, liveOpen, liveTouch, liveWhoNow, liveWrapUp, startLive } from "./live.js";
import { liveCancel } from "./reminders.js";
import { updateLive } from "./view.js";

export let timer = null;
/* How fast the toilet need grows each hour: awake, napping and at night. A puppy's; a course for an older dog
   (features/rescue/trial.js, rescue flag) slows them at start-up. */
export const RATES = { dayToilet: 14, napToilet: 8, nightToilet: 7 };

/* ---------- Trial simulation ---------- */
/* In a live trial, day and hour follow the real clock (see liveClock), and absHour counts real hours since the start. */
export { isLive };
export const absHour = (t) => (isLive(t) ? t.abs || 0 : (t.day - 1) * 24 + t.hour);
export const isNight = (t) => { if (isLive(t)) { const q = t.live.quiet; return q.from === 0 ? t.hour < q.to : t.hour >= q.from || t.hour < q.to; } return t.hour >= 23 || t.hour < 7; };
export const wakeHour = (t) => (isLive(t) ? t.live.quiet.to : 7);
export const isNapping = (t) => t.napUntil != null && absHour(t) < t.napUntil;
export const hh = (h) => String(h).padStart(2, "0") + ":00";
export function cost(label, amount) { const t = S.trial; t.ledger.push({ d: t.day, label, amount }); }
export function logLine(text, at) {
  const tt = S.trial;
  if (isLive(tt)) {
    /* Live diary lines carry the real time they happened, including while the app was closed. */
    const ts = at || liveNow(), L = tt.live;
    L.diary.unshift({ at: ts, text }); if (L.diary.length > 500) L.diary.length = 500;
    tt.log.unshift(t("trial.quick.day", { v1: liveDay(L, ts), ts: hm(ts), text }));
  } else tt.log.unshift(t("trial.quick.day_2", { day: tt.day, hour: hh(tt.hour), text }));
  tt.log = tt.log.slice(0, 5);
}
export function liveCount(k) { const t = S.trial; if (!isLive(t)) return; const ds = t.live.ds, d = ds[t.day] || (ds[t.day] = { acc: 0, chew: 0 }); d[k]++; }
export function accident(where) { const tt = S.trial; tt.mess = { kind: "puddle", until: absHour(tt) + 2 }; tt.st.accidents++; liveCount("acc"); tt.m.toilet = 60; cost(t("trial.quick.cleaning_up_an_accident"), 2); logLine(t("trial.quick.accident_house_training_takes_a", { where })); }
export function chew() { const tt = S.trial; const items = [[t("trial.quick.a_shoe"), 40, t("trial.quick.shoe")], [t("trial.quick.a_phone_charger"), 15, t("trial.quick.phone_charger")], [t("trial.quick.a_cushion"), 20, t("trial.quick.cushion")]]; const it = items[tt.st.chews % 3]; tt.mess = { kind: "chew", what: it[2], until: absHour(tt) + 3 }; tt.st.chews++; liveCount("chew"); tt.lastChew = absHour(tt); tt.m.play = Math.min(100, tt.m.play + 20); cost(t("trial.quick.replacing", { v1: it[0] }), it[1]); logLine(t("trial.quick.bored_and_lonely_the_puppy", { v1: it[0] })); }
export function credit(k, i) { const t = S.trial; if (i == null) i = isLive(t) ? liveWhoNow() : S.house.duty; if (!t.by[i]) t.by[i] = { acts: 0, nights: 0, calls: 0 }; t.by[i][k]++; }
export function startTrial() {
  if (isLive(S.trial) && S.trial.status === "running") liveCancel();
  S.house.people = S.house.people.map((n) => n.trim()); S.trial = newTrial(); const tt = S.trial; tt.status = "running";
  if (S.liveSetup.mode === "live") return startLive();
  cost(t("trial.quick.bed_crate_bowls_lead_and"), 150); logLine(t("trial.quick.the_puppy_is_home_toilet"));
  track("trial_started", { mode: "quick" });
}
export function act(kind) {
  const tt = S.trial, m = tt.m, b = breed();
  if (tt.status !== "running" || tt.pending || isNight(tt) || tt.away) return;
  if (isNapping(tt) && kind !== "wake") { logLine(t("trial.quick.the_puppy_is_asleep_let")); floatFx(t("trial.quick.shh_asleep"), true); updateLive(); return; }
  if (kind === "pet") {
    wiggle(); fx("tap");
    if (tt.petHour === absHour(tt)) { floatFx("♥"); return; }
    tt.petHour = absHour(tt); m.company = Math.min(100, m.company + 5); floatFx(t("trial.quick.company_5")); updateLive(); save(); return;
  }
  if (kind === "train") { tt.tr = { rep: 0, hits: 0, phase: "ready", fb: null, res: [] }; liveTouch("train"); save(); render(); return; }
  if (kind === "walk") { tt.walk = { phase: "ready", i: 0, cues: walkCues(), res: [], fb: null }; liveTouch("walk"); save(); render(); return; }
  if (["feed", "toilet", "play", "nap"].includes(kind)) setLastAct({ kind, until: Date.now() + 1800 });
  soundCue("act", kind); /* eating, the garden door, the squeaky toy (soundEngine flag) */
  const before = Object.assign({}, m);
  if (kind === "feed") {
    if (m.food > 80 && !liveOpen("meal")) { logLine(t("trial.quick.not_hungry_yet_extra_meals")); }
    else { if (m.food < 60) addXp(2); m.food = 100; m.company = Math.min(100, m.company + 8); m.toilet = Math.max(0, m.toilet - 15); tt.st.feeds++; credit("acts"); cost(t("trial.quick.puppy_food"), { S: 0.6, M: 0.9, L: 1.4 }[b.size]); logLine(t("trial.quick.fed_puppies_often_need_the")); liveTouch("feed"); }
  } else if (kind === "toilet") { if (m.toilet < 60) addXp(2); m.toilet = 100; m.company = Math.min(100, m.company + 8); tt.st.toilets++; credit("acts"); logLine(t("trial.quick.toilet_break_outside_with_praise")); liveTouch("toilet"); }
  else if (kind === "play") { if (m.play < 60) addXp(2); m.play = Math.min(100, m.play + 30); m.company = Math.min(100, m.company + 20); m.rest = Math.max(0, m.rest - 12); m.toilet = Math.max(0, m.toilet - 10); tt.st.plays++; credit("acts"); logLine(t("trial.quick.a_game_with_the_ball")); }
  else if (kind === "nap") { tt.napUntil = absHour(tt) + 2; logLine(t("trial.quick.settled_for_a_nap")); }
  const names = { food: t("trial.quick.food"), toilet: t("trial.quick.toilet"), play: t("trial.quick.play"), company: t("trial.quick.company"), rest: t("trial.quick.rest") };
  const up = Object.keys(names).filter((k) => m[k] - before[k] >= 10).map((k) => names[k] + " +" + (m[k] - before[k]));
  if (up.length) { floatFx(up.slice(0, 2).join(" · ")); fx("good"); wiggle(); } else if (kind === "nap") floatFx(t("trial.quick.nap_time"));
  updateLive(); updateTop(); save();
}
export function tick() {
  const tt = S.trial, m = tt.m, b = breed(), live = isLive(tt);
  /* A live trial has already set the day and hour from the real clock (liveAdvance), and ends at its planned time. */
  if (!live) { tt.hour++; if (tt.hour >= 24) { tt.hour = 0; tt.day++; } }
  if (!live && tt.day === 3 && tt.hour >= 22) { finishTrial(); return; }
  const night = isNight(tt), nap = isNapping(tt);
  if (night) { m.toilet -= RATES.nightToilet; m.food -= 3; m.rest = Math.min(100, m.rest + 12); }
  else if (nap) { m.rest = Math.min(100, m.rest + 25); m.toilet -= RATES.napToilet; m.food -= 5; }
  else {
    m.food -= 7; m.toilet -= RATES.dayToilet; m.play -= 2 + b.ex * 1.3; m.company -= 6; m.rest -= 6;
    tt.st.wakeHours++; if (Object.values(m).every((v) => v > 25)) tt.st.okHours++;
  }
  for (const k in m) m[k] = Math.max(0, Math.round(m[k]));
  if (tt.hour === wakeHour(tt)) { m.toilet = Math.min(m.toilet, 25); logLine(t("trial.quick.morning_the_puppy_is_awake")); }
  if (m.toilet <= 0) accident(night ? "overnight" : "indoors");
  if (!night && !nap) {
    if (m.rest <= 0) { tt.napUntil = absHour(tt) + 2; m.rest = 10; logLine(t("trial.quick.overtired_and_nippy_the_puppy")); }
    if (m.play < 20 && m.company < 30 && absHour(tt) - tt.lastChew > 5) chew();
    if (m.food <= 0 && tt.hour % 4 === 0) logLine(t("trial.quick.a_meal_was_missed_a"));
  }
  if (live) { liveEvents(); return; }
  const ev = EVENTS.find((e) => e.day === tt.day && e.hour === tt.hour && !tt.fired.includes(e.id) && (!e.cond || e.cond()));
  if (ev) { tt.pending = ev.id; tt.result = null; tt.fired.push(ev.id); fx("event"); save(); render(); return; }
  updateLive(); save(); syncTimer();
}
export function finishTrial() { const t = S.trial; if (isLive(t)) liveWrapUp(); t.status = "done"; S.road.trialDone = true; bestFromTrial(S.best, t); track("trial_finished", { day: t.day || 0, household: S.house.people.filter(Boolean).length || 1, mode: t.mode || "quick" }); t.pending = null; t.result = null; addXp(40); save(); render(); }
/* The needs met (% of waking hours) and the spend. missing: the figures were not kept (no waking hours or no cost
   ledger: an old or partial save, the App Review demo account's seed), so the certificate and the result say the
   summary is not available instead of showing 0% and £0.00. */
export function trialTotals() {
  const t = S.trial, st = t.st || {}, ledger = Array.isArray(t.ledger) ? t.ledger : null;
  const spent = ledger ? ledger.reduce((s, l) => s + (l && Number.isFinite(l.amount) ? l.amount : 0), 0) : 0;
  const missing = !ledger || !(st.wakeHours > 0) || !Number.isFinite(st.okHours);
  const care = missing ? 0 : Math.round(100 * st.okHours / st.wakeHours);
  return { spent, care, missing };
}
export function syncTimer() {
  clearTimeout(timer); timer = null;
  const t = S.trial;
  /* the trial is being played in another tab (features/tablock.js): its clock runs there, not here */
  if (otherTabPlays()) return;
  if (S.view === "trial" && t.status === "running" && !isLive(t) && !t.pending && !t.paused && !pace().untimed && !t.tr && !t.walk) timer = setTimeout(tick, (isNight(t) ? 450 : 2600) * pace().m);
}
export const clockNow = () => { const tt = S.trial; return isLive(tt) ? t("trial.quick.day_of", { day: tt.day, days: tt.live.days, v1: hm(Date.now()) }) : t("trial.quick.day_3", { day: tt.day, hour: hh(tt.hour) }); };
export const clockText = () => (S.trial.status === "running" ? clockNow() : t("trial.quick.practice_game"));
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
  const tt = S.trial;
  if (isLive(tt) && tt.status === "running") { if (typeof window.confirm === "function" && !window.confirm(t("trial.quick.end_the_live_trial_now"))) return; liveAdvance(Date.now()); if (tt.status !== "running") { save(); return render(); } } finishTrial(); return;
});
registerAction("pause", (d, b, e) => {
  const t = S.trial;
  if (t.away || isLive(t)) return; t.paused = !t.paused; return RENDER;
});
registerAction("step", (d, b, e) => {
  const t = S.trial;
  if (t.status === "running" && !isLive(t) && (t.paused || pace().untimed) && !t.pending && !t.tr) { tick(); return; } return RENDER;
});
onAfterRender(syncTimer, 30);

/* One tab plays the trial at a time (features/tablock.js, docs/robustness.md): the puppy's or the rescue dog's
   hour-by-hour trial, quick or live. The kitten course has its own (features/cats/trial.js). */
lockGame({
  underWay: () => !catMode && !!S.trial && S.trial.status === "running",
  stop: () => { clearTimeout(timer); timer = null; },
  keep: (next, cur) => { if (!catMode && cur.trial) next.trial = cur.trial; },
  words: () => (S.track === "rescue" ? t("robust.sim_elsewhere_dog") : t("robust.sim_elsewhere"))
});
