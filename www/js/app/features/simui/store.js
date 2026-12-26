/* The sim trial's lifecycle and saving (flag sim2). The engine (features/sim) is pure; this module owns the one
   running Sim, keeps it in S.sim (core/state.js, saved under trialrun.v1), and does the bookkeeping the screens
   share: key days and time skips, the day-start snapshot used by rewinds and "What if?", undo, live catch-up,
   and the final score. No DOM here.

   S.sim = { phase, mode, difficulty, seed, save, dayStart, dayStartT, dayLearn, plan, skip, result, paused,
             session, settings, coach, counts, live, restored, saveFailed }
   phase: idle (setup screen) | play | planner | skip (the "What happened" card) | debrief | result */
import { varyText } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { S, save } from "../../core/state.js";
import { track, ymd } from "../../core/util.js";
import { bestFromTrial } from "../progress.js";
import {
  DEFAULT_PLAN, SIM_DATA, SIM_TEXT_FILES, createSim, deserialize, liveCatchUp, momentsBetween, momentsForDay, nextKeyDay, finishDay, prepareData,
  carerBaseline, localiseSimData, playedDays, replayFrom, scoreTrial, simDefaultData, simEvidence, snapshotLearning, startQuickTrial, useSimData
} from "../sim/index.js";

/* Engine wording goes through the app's t(), so a translated strings-sim.json is used when there is one. */
export const simWords = (key, vars) => t(key, vars);
let DATA = null;
export const simData = () => DATA || (DATA = prepareData(simDefaultData()));
/* The simulation's own wording (card titles, options, hazards, rooms...) in the current language: the files in
   content/<locale>/sim/ laid over the bundled English (features/sim/data.js, localiseSimData). load.js calls this once,
   before the app starts; a file that cannot be fetched stays English. The single-file build is English only. */
/* packs (load.js SIM_PACKS): scenario packs of flag-gated features, laid over it afterwards; one that fails is left out. */
export async function loadSimText(locale, packs = []) {
  let raw = SIM_DATA;
  if (locale && locale !== "en" && !window.TR_CONTENT) {
    const parts = await Promise.all(SIM_TEXT_FILES.map((f) => fetch(`content/${locale}/sim/${f}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    const text = {};
    SIM_TEXT_FILES.forEach((f, i) => { if (parts[i]) text[f] = varyText("sim/" + f, parts[i]); });
    if (Object.keys(text).length) raw = localiseSimData(SIM_DATA, text);
  }
  for (const pack of packs) {
    try { raw = (await pack(raw, locale)) || raw; } catch (e) { console.warn("Pawprentice: a part of the simulation could not be added", e); }
  }
  if (raw !== SIM_DATA) { useSimData(raw); DATA = null; }
}
/* Interface numbers (tuning.json item "ui", tagged GA). */
export const UI = () => simData().T.ui;

export const SETTINGS_DEF = () => ({
  indicators: "auto", hints: "some", timingAssist: false, holdMs: 400, describe: false, captions: true, haptics: false,
  leftHanded: false, oneHanded: false, motion: "system", autoPause: true, latencyMs: 0, simple: false,
  /* Letter keys (WCAG 2.1.4): "single" (O, S, T...), "modifier" (Alt+Shift+O...) or "off" (controls.js, onKey) */
  keys: "single"
});
const newSimS = () => ({
  v: 1, phase: "idle", mode: "quick", difficulty: "realistic", seed: 0, save: null, dayStart: null, dayStartT: 0, dayLearn: null,
  plan: Object.assign({}, DEFAULT_PLAN), skip: null, result: null, paused: true, session: null, settings: SETTINGS_DEF(),
  coach: {}, counts: { undos: 0, hints: 0, whyTaps: 0, whatIf: 0, lessons: 0 }, live: null, restored: false, saveFailed: false, saveSeq: 0
});
/* The "Letter keys" setting (WCAG 2.1.4): "single", "modifier" (Alt+Shift) or "off". */
export const keysMode = () => { const k = S.sim && S.sim.settings && S.sim.settings.keys; return k === "modifier" || k === "off" ? k : "single"; };
/* The aria-keyshortcuts value for a key under that setting: none when letter keys are off. Escape, the arrows and
   Control+Z are not character keys and always work. */
export const keyHint = (key) => (!key || /^(Escape|Control\+|Arrow)/.test(key) ? key : keysMode() === "off" ? "" : keysMode() === "modifier" ? "Alt+Shift+" + key : key);
/* S.sim, created on first use, with any settings added since it was saved. */
export function simS() {
  if (!S.sim || typeof S.sim !== "object") S.sim = newSimS();
  const st = S.sim, def = newSimS();
  for (const k of Object.keys(def)) if (st[k] === undefined) st[k] = def[k];
  st.settings = Object.assign(SETTINGS_DEF(), st.settings || {});
  return st;
}

/* ---------- The running Sim ---------- */
let SIM = null;
const CREATED = [];
/* fn(sim) runs for every Sim this module creates or loads, so screens can listen to its events. */
export function onSimCreated(fn) { CREATED.push(fn); }
/* __save: the save this game stands for. A game made here (started, rewound, undone) replaces the one saved now; when
   S.sim's save is then replaced by another tab's (features/robust.js), the two differ and the game is loaded again. */
function adopt(sim) { SIM = sim; sim.__save = S.sim ? S.sim.save : undefined; for (const fn of CREATED) fn(sim); return sim; }
export function sim() {
  const st = S.sim;
  if (!st || !st.save) { SIM = null; return null; }
  if (SIM && SIM.__save === st.save) return SIM;
  try { adopt(deserialize(st.save, { words: simWords })); }
  catch (e) {
    /* The save cannot be read: go back to the start of the day, else to the setup screen (spec 8.12). */
    try { adopt(deserialize(st.dayStart, { words: simWords })); st.save = st.dayStart; st.restored = true; }
    catch (e2) { st.save = null; st.dayStart = null; st.phase = "idle"; SIM = null; return null; }
  }
  SIM.__save = st.save;
  return SIM;
}
export function dropSim() { SIM = null; }

/* ---------- Saving: about every two seconds while playing, at once on pause, hide and screen changes ---------- */
/* blocked(): another tab or window is playing this trial (tablock.js), so this tab does not save the game over it. */
export const SAVE_GUARD = { blocked: () => false };
let lastSave = 0;
export function persist(force) {
  const st = S.sim;
  if (!st || SAVE_GUARD.blocked()) return;
  /* the save was replaced from another tab since this game was loaded: carry on from that one, not over it */
  if (SIM && st.save && SIM.__save !== st.save) sim();
  const now = Date.now();
  if (!force && now - lastSave < UI().saveEverySeconds * 1000) return;
  lastSave = now;
  if (SIM) { st.save = SIM.serialize(); SIM.__save = st.save; }
  st.saveSeq = (st.saveSeq || 0) + 1;
  save();
  /* core save() swallows storage errors; check the write landed, so the player can be told (spec 8.12). */
  try { const raw = localStorage.getItem("trialrun.v1"); st.saveFailed = !raw || raw.indexOf('"saveSeq":' + st.saveSeq + ",") < 0; } catch (e) { st.saveFailed = true; }
}

/* ---------- Starting ---------- */
const newSeed = () => (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
export function startSimTrial({ mode = "quick", difficulty = "realistic", breed = "default", name = "", days = 3 } = {}) {
  const st = simS();
  const seed = newSeed();
  const diff = mode === "live" ? "live" : difficulty;
  let s;
  if (mode === "live") {
    const now = new Date(), startMinute = now.getHours() * 60 + now.getMinutes();
    s = createSim({ seed, mode: "live", difficulty: "live", breed, name, startMinute, month: now.getMonth() + 1, words: simWords });
    st.live = { startedAt: Date.now() - now.getSeconds() * 1000, days, lastSeenT: 0, debriefDay: -1, answered: [], rem: { native: "off", web: "off", inexact: false }, seen: [] };
  } else {
    s = startQuickTrial({ seed, difficulty: diff, breed, name, month: new Date().getMonth() + 1, words: simWords });
    st.live = null;
  }
  Object.assign(st, { phase: "play", mode, difficulty: diff, seed, result: null, skip: null, paused: mode !== "live", restored: false, counts: { undos: 0, hints: 0, whyTaps: 0, whatIf: 0, lessons: 0 } });
  adopt(s);
  markDayStart();
  persist(true);
  /* The funnel's trial steps (docs/analytics.md), as the hour-by-hour and kitten trials send them: "sim" for the key
     days, "live" with its days for the live trial. */
  track("trial_started", mode === "live" ? { mode: "live", days } : { mode: "sim" });
  return s;
}

/* Takes over a trial saved elsewhere (a household member's live trial, features/simui/share.js): the engine save and
   the settings that go with it. The save becomes the day-start snapshot too. */
export function adoptSave(saved, { mode = "live", plan = null, seed = 0, live = null } = {}) {
  const st = simS();
  const s = deserialize(saved, { words: simWords });
  Object.assign(st, { phase: "play", mode, difficulty: mode === "live" ? "live" : st.difficulty, seed: seed >>> 0, result: null, skip: null, paused: mode !== "live", restored: false, live,
    plan: Object.assign({}, DEFAULT_PLAN, plan || {}), counts: { undos: 0, hints: 0, whyTaps: 0, whatIf: 0, lessons: 0 }, session: null });
  adopt(s);
  markDayStart();
  persist(true);
  return s;
}

/* The key day's start (or a live day's start): the snapshot that rewinds and "What if?" replay from. The input
   record is trimmed here, so the save stays small: only today's commands are needed to replay today. */
export function markDayStart() {
  const st = S.sim, s = SIM.s;
  s.inputs = [];
  st.dayStartT = s.t;
  st.dayLearn = snapshotLearning(SIM);
  st.dayCost = { playerMinutes: s.playerMinutes || 0, sleepLost: s.playerSleepLostMinutes || 0 };
  st.dayStart = SIM.serialize();
  st.planFromT = null;
}
export const dayEndT = () => (S.sim ? S.sim.dayStartT + 1440 : 0);
/* "End the day now": the rest of the day runs on the player's routine plan (the one the skips use), minute by
   minute, so the debrief covers a whole day. The plan's actions are recorded like the player's, so What if? replays them. */
export function finishDayWithPlan() {
  if (!SIM) return 0;
  const left = dayEndT() - SIM.s.t;
  if (left > 0) S.sim.planFromT = SIM.s.t;   /* the replay (features/replay) marks where the plan took over */
  if (left > 0) finishDay(SIM, Object.assign({}, DEFAULT_PLAN, S.sim.plan), left);
  persist(true);
  return Math.max(0, left);
}

/* ---------- Key days and time skips (quick trial) ---------- */
export function isLastKeyDay() { const ks = SIM.D.keyDays; return (SIM.s.keyDay || 1) >= Math.max(...ks.map((k) => k.index)); }
export function runSkip(plan) {
  const st = S.sim;
  st.plan = Object.assign({}, DEFAULT_PLAN, plan || st.plan);
  const t0 = performance.now();
  const r = nextKeyDay(SIM, st.plan);
  const ms = Math.round(performance.now() - t0);
  if (!r) return finishSimTrial();
  st.skip = { keyDay: r.keyDay.index, ageDays: r.keyDay.ageDays, summary: r.summary, ms };
  st.phase = "skip";
  markDayStart();
  persist(true);
  return st.skip;
}

/* ---------- Live trial (spec 3.12): the same model on the real clock ---------- */
/* The model's minutes follow the local clock on the wall, not the time elapsed: across the change to or from summer
   time a live trial's day stays in step with the phone's clock (breakfast, bedtime and their reminders at the same
   local time every day). On the night the clocks go forward the model moves on an hour at once; when they go back it
   waits an hour. wall(ms) is the local time as if it were UTC. */
const wall = (ms) => ms - new Date(ms).getTimezoneOffset() * 60000;
export const liveTOf = (ms) => Math.floor((wall(ms) - wall(S.sim.live.startedAt)) / 60000);
export function liveNowT() { const L = S.sim && S.sim.live; return L ? Math.max(0, liveTOf(Date.now())) : 0; }
export function liveEndT() { const L = S.sim.live; return L.days * 1440; }
/* Plays the model forward to now after the app was closed. Returns what happened, for the "While you were away" card. */
export function liveResumeSim() {
  const st = S.sim; if (!SIM || st.mode !== "live") return null;
  const target = Math.min(liveNowT(), liveEndT()), from = SIM.s.t, wakings0 = SIM.s.stats.nightWakings;
  if (target <= from) return null;
  const t0 = performance.now();
  liveCatchUp(SIM, target, [], st.plan.moments ? st.plan : null);
  const ms = Math.round(performance.now() - t0);
  const log = SIM.s.log.filter((e) => e.t > from);
  const sum = { from, to: SIM.s.t, ms, accidents: log.filter((e) => e.type === "accident" || e.type === "accidentHidden").length, weesOutside: log.filter((e) => e.type === "weeOutside").length, nightWakings: SIM.s.stats.nightWakings - wakings0, minutes: SIM.s.t - from };
  st.live.lastSeenT = SIM.s.t;
  persist(true);
  return sum;
}
export function liveMoments() { return SIM ? momentsForDay(SIM, S.sim.plan.moments ? S.sim.plan : null) : []; }
/* The live trial's planned moments on the real clock, for reminders and for sharing with the household:
   [{ id ("2026-12-14-breakfast"), k, kind, g (part of the day), t (sim minute), at (ms), win (minutes), command, done }]
   from sim minute fromT to toT (default: the end of the trial). */
const KIND = { takeOut: "toilet", feed: "meal", train: "train", walk: "walk", nightTrip: "night" };
export const liveAt = (tt) => {
  const w = wall(S.sim.live.startedAt) + tt * 60000;   /* the moment whose local time is w (in the hour skipped in spring: an hour later) */
  const at = w + new Date(w).getTimezoneOffset() * 60000;
  return w + new Date(at).getTimezoneOffset() * 60000;
};
export const liveDayOf = (tt) => Math.floor(tt / 1440);
export function liveGroup(tt) {
  const N = simData().N, mod = ((SIM.s.startMinute + tt) % 1440 + 1440) % 1440, off = N.lightsOutMinute, on = N.lightsOnMinute;
  if (off > on ? mod >= off || mod < on : mod >= off && mod < on) return "night";
  return mod < 600 ? "morning" : mod < 1020 ? "day" : "evening";
}
export function liveDone(k, tt) { return ((S.sim.live && S.sim.live.answered) || []).some((a) => a.k === k && liveDayOf(a.t) === liveDayOf(tt)); }
export function livePlanned(fromT, toT) {
  const st = S.sim; if (!SIM || !st || st.mode !== "live" || !st.live) return [];
  const end = Math.min(toT == null ? liveEndT() : toT, liveEndT());
  return momentsBetween(SIM, Math.max(0, fromT), end, st.plan.moments ? st.plan : null).map((m) => ({
    id: ymd(new Date(liveAt(m.t))) + "-" + m.k, k: m.k, kind: KIND[m.command.type] || null, g: liveGroup(m.t), t: m.t, at: liveAt(m.t),
    win: m.windowMinutes, command: m.command, done: liveDone(m.k, m.t)
  }));
}

/* ---------- Gentle: go back an hour (spec 3.10), replaying today's commands from the day start ---------- */
export function canRewind() { return !!(SIM && S.sim.dayStart && S.sim.mode !== "live" && SIM.canRewind() && SIM.s.t > S.sim.dayStartT); }
export function rewind() {
  const st = S.sim;
  if (!canRewind()) return false;
  const target = Math.max(st.dayStartT, SIM.s.t - UI().rewindMinutes), used = SIM.s.rewinds.day;
  const inputs = SIM.s.inputs.filter((r) => r.t < target);
  const r = replayFrom(st.dayStart, inputs, target, { words: simWords });
  r.muted = 0;
  r.s.rewinds.day = used + 1;
  adopt(r);
  persist(true);
  return true;
}

/* ---------- Undo for care actions (spec 7.5): restore the snapshot taken just before, for 5 seconds ---------- */
let undoSnap = null;
export function snapForUndo(label) { if (SIM) undoSnap = { save: SIM.serialize(), at: Date.now(), label }; }
export function undoInfo() { return undoSnap && Date.now() - undoSnap.at < UI().undoSeconds * 1000 ? undoSnap : null; }
export function clearUndo() { undoSnap = null; }
export function undo() {
  const u = undoInfo(); if (!u) return false;
  undoSnap = null;
  adopt(deserialize(u.save, { words: simWords }));
  S.sim.counts.undos++;
  persist(true);
  return true;
}

/* ---------- "What if?" (spec 8.9): replay today with one decision changed, on the same seed ---------- */
export function todaysDecisions() {
  if (!SIM || !S.sim.dayStart) return [];
  const from = S.sim.dayStartT;
  return SIM.s.decisions.filter((d) => d.t >= from && !d.auto && !d.expired && SIM.D.cards[d.card]).map((d) => {
    const def = SIM.D.cards[d.card];
    return { t: d.t, card: d.card, option: d.option, title: def.card.title, options: def.card.options.map((o) => ({ id: o.id, label: o.label })) };
  });
}
function dayStats(sm, fromT) {
  const s = sm.s, log = s.log.filter((e) => e.t >= fromT);
  const d = s.days.length && s.days[s.days.length - 1].endT >= fromT + 1 ? s.days[s.days.length - 1] : s.day;
  const money = s.ledger.filter((l) => l.t >= fromT).reduce((a, l) => a + l.amount, 0);
  return {
    accidents: log.filter((e) => e.type === "accident" || e.type === "accidentHidden").length,
    weesOutside: log.filter((e) => e.type === "weeOutside").length,
    welfare: d.awakeMinutes ? Math.round(100 * d.welfareOkAwake / d.awakeMinutes) : 100,
    calm: d.minutes ? Math.round(100 - d.stressSum / d.minutes) : 100,
    money: Math.round(money),
    notes: log.filter((e) => e.type === "condition" || e.type === "recovering").length
  };
}
export function whatIf(decisionT, card, altOption) {
  const st = S.sim, untilT = SIM.s.t;
  let swapped = false;
  const inputs = SIM.s.inputs.map((r) => { if (swapped || r.t !== decisionT || r.a.type !== "decide") return r; swapped = true; return { t: r.t, a: Object.assign({}, r.a, { option: altOption }) }; });
  const t0 = performance.now();
  const alt = replayFrom(st.dayStart, inputs, untilT, { words: simWords });
  const ms = Math.round(performance.now() - t0);
  const def = SIM.D.cards[card], o = def.card.options.find((x) => x.id === altOption);
  st.counts.whatIf++;
  return { actual: dayStats(SIM, st.dayStartT), alt: dayStats(alt, st.dayStartT), why: o ? o.why : "", lesson: o ? o.lesson : null, ms };
}

/* ---------- Finishing: score against the careful carer, and keep the old trial fields meaningful ---------- */
export function finishSimTrial() {
  const st = S.sim;
  const t0 = performance.now();
  if (st.live) st.live.endedT = SIM.s.t;
  const carer = carerBaseline(SIM), r = scoreTrial(SIM, carer);
  /* Skills evidence (spec 9.2), each piece kept once it is earned: features/simui/skills.js shows it on the board. */
  let evidence = [];
  try { evidence = simEvidence(SIM, carer); } catch (e) { evidence = []; }
  S.best.simEv = S.best.simEv || {};
  for (const id of evidence) if (!S.best.simEv[id]) S.best.simEv[id] = Date.now();
  const ms = Math.round(performance.now() - t0);
  const all = SIM.s.stats;
  st.result = { lines: r.lines, grades: r.grades, days: r.days, mode: r.mode, difficulty: st.difficulty, ms, at: Date.now(), evidence, totals: { meals: all.meals, weesOutside: all.weesOutside, accidents: all.accidents, nightCalm: all.nightCalm, nightWakings: all.nightWakings, vetCalls: all.vetCalls } };
  st.phase = "result";
  /* The Road, badges, skills and the certificate read S.trial and S.best: fill them from the sim totals (spec 9.5). */
  const tt = S.trial;
  tt.status = "done"; tt.mode = "quick"; tt.live = null; tt.sim = true; tt.decision = null;
  /* "Needs met" on the certificate (trialTotals): the share of the puppy's awake minutes with no urgent need, over the
     days played, as in the result's welfare line. */
  const played = playedDays(SIM.s), awake = played.reduce((a, d) => a + (d.awakeMinutes || 0), 0), ok = played.reduce((a, d) => a + (d.welfareOkAwake || 0), 0);
  tt.st = Object.assign({}, tt.st, { wakeHours: awake / 60, okHours: ok / 60, feeds: all.meals, toilets: all.weesOutside, accidents: all.accidents, nightOk: all.nightCalm, nightBad: Math.max(0, all.nightWakings - all.nightCalm), chews: all.chewedItems || 0, plays: 0, trains: 0, hazOk: 0, hazBad: all.hazardsFound || 0 });
  tt.ledger = SIM.s.ledger.map((l) => ({ label: l.label, amount: l.amount }));
  /* What the certificate says about the trial (certificate.js trialLine): the key days played, by the puppy's age in
     weeks, or the live trial's days and the routine moments answered in their window. */
  if (st.mode === "live" && st.live) {
    const ran = livePlanned(0, SIM.s.t).filter((x) => x.t + x.win <= SIM.s.t || x.done);
    tt.simTrial = { mode: "live", days: st.live.days === 7 ? 7 : 3, met: ran.filter((x) => x.done).length, total: ran.length };
  } else tt.simTrial = { mode: "quick", weeks: (SIM.s.keyDayAges || []).map((a) => Math.floor(a / 7)).slice(0, 3) };
  bestFromTrial(S.best, tt);
  if (st.mode === "live" && all.nightCalm > 0) S.best.nightLive = true;
  S.road.trialDone = true;
  track("trial_finished", { day: played.length, household: S.house.people.filter(Boolean).length || 1, mode: st.mode === "live" ? "live" : "sim" });
  persist(true);
  return st.result;
}
export function endTrialNow() { if (SIM && S.sim.phase !== "result") finishSimTrial(); }
export function resetTrial() { const st = simS(); Object.assign(st, { phase: "idle", save: null, dayStart: null, result: null, skip: null, live: null, paused: true }); SIM = null; persist(true); }
