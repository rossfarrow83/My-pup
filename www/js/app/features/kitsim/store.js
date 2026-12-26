/* The realistic kitten trial's lifecycle and saving (kitSim flag, docs/kitten-sim.md). The engine (features/sim with the
   kitten's data and rules, index.js) is pure; this module owns the one running kitten Sim, keeps it in S.cat.ksim
   (saved under trialrun.v1 with the rest of the kitten course), and does the bookkeeping: key days, the routine for the
   weeks between, the result. When the trial ends it fills the kitten course's own trial record (S.cat.trial, S.cat.best),
   so the Road, the skills and the certificate see it as the trial, as the hour-by-hour kitten trial does. No DOM here.

   S.cat.ksim = { v, phase, seed, save, plan, skip, result, quick, lines, session, counts }
   phase: idle (set-up) | play (a key day) | planner (the routine for the weeks between) | skip ("What happened") | result
   quick: true when the person chose the hour-by-hour kitten trial instead (features/cats/trial.js) */
import { varyText } from "../../core/content.js";
import { hasT, t } from "../../core/i18n.js";
import { S, addXp, save } from "../../core/state.js";
import { track } from "../../core/util.js";
import { catName } from "../cats/species.js";
import { catState } from "../cats/trial.js";
import { accidentEvents, decisionEvents, sceneSummary, sessionStart, vetCallEvents } from "../sim/telemetry.js";
import { keyDays, nextKeyDay } from "../sim/schedule.js";
import { KITSIM_TEXT_FILES, KITSIM_WORDS, kittenData, kittenEnglish, useKittenText } from "./data.js";
import { lockGame, otherTabPlays } from "../tablock.js";
import { KITTEN_PLAN, carerBaseline, kittenEvidence, loadKitten, scoreTrial, startKittenTrial } from "./index.js";

/* The engine's wording through the app's t(), in the current language: the kitten's own lines ("kitsim.line.*") and its
   versions of the puppy engine's ("kitsim.w.<key>", strings-kitsim.json), then the puppy engine's own where its
   wording is loaded and the kitten has no version (strings-sim.json, with sim2 on), else the bundled English. */
export const kitWords = (key, vars) =>
  key.startsWith("kitsim.") && hasT(key) ? t(key, vars) : hasT("kitsim.w." + key) ? t("kitsim.w." + key, vars) : !KITSIM_WORDS[key] && hasT(key) ? t(key, vars) : kittenEnglish(key, vars);

/* The kitten's own wording in the current language (card titles, options, rooms, body language...): content/<locale>/kitsim/
   laid over the bundled English. A file that cannot be fetched stays English. load.js calls this once. */
export async function loadKitText(locale) {
  if (!locale || locale === "en" || window.TR_CONTENT) return;
  const parts = await Promise.all(KITSIM_TEXT_FILES.map((f) => fetch(`content/${locale}/kitsim/${f}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  const text = {};
  KITSIM_TEXT_FILES.forEach((f, i) => { if (parts[i]) text[f] = varyText("kitsim/" + f, parts[i]); });
  useKittenText(text);
}
export const kitD = () => kittenData();

const newKs = () => ({ v: 1, phase: "idle", seed: 0, save: null, plan: Object.assign({}, KITTEN_PLAN), skip: null, result: null, quick: false, meters: false, lines: [], session: null, counts: { undos: 0, hints: 0 } });
/* S.cat.ksim, created on first use, with anything added since it was saved. */
export function ksS() {
  catState();
  const C = S.cat;
  if (!C.ksim || typeof C.ksim !== "object") C.ksim = newKs();
  const st = C.ksim, def = newKs();
  for (const k of Object.keys(def)) if (st[k] === undefined) st[k] = def[k];
  if (!["idle", "play", "planner", "skip", "result"].includes(st.phase)) st.phase = "idle";
  if (st.phase !== "idle" && st.phase !== "result" && !st.save) st.phase = "idle";
  if (!C.ksimEv || typeof C.ksimEv !== "object") C.ksimEv = {};
  return st;
}
export const ksEarned = (id) => !!(S.cat && S.cat.ksimEv && S.cat.ksimEv[id]);

/* ---------- The running Sim ---------- */
let SIM = null;
const LINES_KEPT = 8;
function adopt(sim) {
  SIM = sim;
  sim.on("line", (l) => { const st = S.cat.ksim; st.lines.unshift(l.text); if (st.lines.length > LINES_KEPT) st.lines.length = LINES_KEPT; });
  return sim;
}
export function ksim() {
  const st = S.cat && S.cat.ksim;
  if (!st || !st.save) { SIM = null; return null; }
  if (SIM && SIM.__save === st.save) return SIM;
  try { adopt(loadKitten(st.save, { words: kitWords })); }
  catch (e) { console.warn("Pawprentice: the kitten trial's save could not be read; starting again", e); st.save = null; st.phase = "idle"; SIM = null; return null; }
  SIM.__save = st.save;
  return SIM;
}
export function persist() {
  if (otherTabPlays()) return;   /* another tab is playing it (features/tablock.js): never save over its game */
  const st = S.cat.ksim;
  if (SIM) { st.save = SIM.serialize(); SIM.__save = st.save; }
  save();
}

/* ---------- Starting, playing, the weeks between, the result ---------- */
const newSeed = () => (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
export function ksStart() {
  const st = ksS();
  const seed = newSeed();
  const sim = startKittenTrial({ seed, difficulty: "realistic", name: S.pup && S.pup.name ? catName() : "", month: new Date().getMonth() + 1, words: kitWords });
  Object.assign(st, { phase: "play", seed, result: null, skip: null, quick: false, lines: [], plan: Object.assign({}, KITTEN_PLAN), session: { at: Date.now(), t: 0 } });
  adopt(sim);
  S.cat.trial.status = "idle";
  persist();
  track("trial_started", { mode: "sim", species: "cat" });
  sendEvents(sessionStart(sim, { session: 0, indicators: "hints", input: "buttons" }));
  return sim;
}
const sendEvents = (evs) => { for (const ev of [].concat(evs || [])) if (ev && ev.event) track(ev.event, ev.props); };

/* The key day's end: 24 hours after it started (the next 07:00). */
export const dayEndT = (sim) => (sim.s.keyDayMark != null ? sim.s.keyDayMark : sim.s.t) + 1440;
export const keyDayIndex = (sim) => sim.s.keyDay || 1;
export const keyDayCount = () => keyDays(kitD()).length;

/* A player command. Returns the engine's result ({ ok, line, ... }). */
export function ksAct(action) {
  const sim = ksim();
  if (!sim) return { ok: false };
  const r = sim.act(action);
  persist();
  return r;
}

/* Lets time run: up to 'minutes', stopping at a card, a new line from the kitten or the end of the key day ('until'
   "line": stop at the first thing that happens). Returns why it stopped. */
export function ksWait(minutes, until) {
  const sim = ksim();
  if (!sim) return null;
  const end = Math.min(sim.s.t + minutes, dayEndT(sim));
  const lines0 = sim.rt.lines.length ? sim.rt.lines[sim.rt.lines.length - 1].t : -1;
  let why = "time";
  while (sim.s.t < end) {
    const r = sim.step(1);
    if (r.stoppedBy === "decision" || sim.s.events.pending) { why = "card"; break; }
    const last = sim.rt.lines.length ? sim.rt.lines[sim.rt.lines.length - 1].t : -1;
    if (until === "line" && last !== lines0 && last === sim.s.t) { why = "line"; break; }
    if (until === "night" && !sim.s.night) { why = "morning"; break; }
    if (until === "night" && sim.s.nightAwake) { why = "awake"; break; }
  }
  if (sim.s.t >= dayEndT(sim) && !sim.s.events.pending) { why = "dayEnd"; dayDone(); }
  persist();
  return why;
}

/* The key day is over: the debrief's numbers for analytics, then the routine planner (or the result after the last). */
function dayDone() {
  const st = S.cat.ksim, sim = SIM, s = sim.s;
  const last = s.days[s.days.length - 1];
  sendEvents(sceneSummary(sim, last && last.endT === s.t ? last : null));
  sendEvents(accidentEvents(sim, s.keyDayMark || 0)); sendEvents(decisionEvents(sim, s.keyDayMark || 0)); sendEvents(vetCallEvents(sim, s.keyDayMark || 0));
  track("sim_session_end", { simMinutes: s.t - (s.keyDayMark || 0), realSeconds: st.session ? Math.round((Date.now() - st.session.at) / 1000) : 0, reason: "dayEnd" });
  st.phase = keyDayIndex(sim) >= keyDayCount() ? "result" : "planner";
  if (st.phase === "result") finish();
}

/* The routine for the weeks between key days, then the skip with a "What happened" summary. */
export function ksSkip(plan) {
  const st = S.cat.ksim, sim = ksim();
  if (!sim) return;
  st.plan = Object.assign({}, KITTEN_PLAN, plan || st.plan);
  const fromT = sim.s.t;
  const r = nextKeyDay(sim, st.plan);
  /* The weeks between ran on the plan: their commands are not the player's and are not needed again (evidence.js reads played days only). */
  sim.s.inputs = sim.s.inputs.filter((x) => x.t <= fromT);
  if (!r) { st.phase = "result"; finish(); persist(); return; }
  const k = r.summary.kitten || {};
  st.skip = { days: Math.round(r.summary.days), ageWeeks: Math.floor(r.keyDay.ageDays / 7), keyDay: r.keyDay.index, accidents: r.summary.accidents, trayUses: k.trayUses || 0, causes: k.causes || {}, scratchPost: k.scratchPost || 0, scratchFurniture: k.scratchFurniture || 0, mouthMinutes: k.mouthMinutes || 0, nightWakings: r.summary.nightWakings, habits: r.summary.habitChanges.map((h) => ({ id: h.id, from: Math.round(h.from * 100), to: Math.round(h.to * 100) })) };
  st.phase = "skip";
  st.lines = [];
  persist();
}
export function ksNextDay() {
  const st = S.cat.ksim;
  st.phase = "play"; st.skip = null; st.session = { at: Date.now(), t: SIM ? SIM.s.t : 0 };
  if (SIM) sendEvents(sessionStart(SIM, { session: keyDayIndex(SIM) - 1, indicators: "hints", input: "buttons" }));
  persist();
}

/* The end of the trial: the score against the careful carer on the same seed, the skills evidence, and the kitten
   course's trial record (S.cat.trial "done", S.cat.best), so the Road and the certificate count it. */
function finish() {
  const st = S.cat.ksim, sim = SIM, s = sim.s;
  const carer = carerBaseline(sim), sc = scoreTrial(sim, carer), ev = kittenEvidence(sim, carer);
  for (const id of ev) S.cat.ksimEv[id] = true;
  const spent = Math.round(s.ledger.reduce((a, l) => a + l.amount, 0) * 100) / 100;
  const care = Math.round(100 * (sc.parts.welfare.player || 0));
  st.result = { lines: sc.lines, grades: sc.grades, ev, spent, care, days: sc.days.map((d) => ({ ageWeeks: Math.floor(d.ageDays / 7), band: d.band, accidents: d.accidents, carerAccidents: d.carerAccidents })), decisions: sc.parts.decisions.n, good: sc.parts.decisions.goodOrBest };
  const tt = S.cat.trial, B = S.cat.best;
  const meals = s.stats.meals, litters = s.stats.trayUses || 0, plays = s.inputs.filter((r) => r.a.type === "play").length;
  Object.assign(tt, { status: "done", mode: "sim", pending: null, result: null, kitsim: { care, decisions: st.result.decisions, good: st.result.good },
    ledger: s.ledger.map((l) => ({ label: l.label, amount: l.amount })),
    st: Object.assign(tt.st || {}, { meals, litters, plays, nightOk: s.stats.nightCalm || 0, nightBad: Math.max(0, (s.stats.nightWakings || 0) - (s.stats.nightCalm || 0)), misses: s.stats.accidents, okHours: care, wakeHours: 100, cycles: s.stats.huntCycles || 0 }) });
  B.meals = Math.max(B.meals, meals); B.litters = Math.max(B.litters, litters); B.plays = Math.max(B.plays, plays); B.cycles = Math.max(B.cycles, s.stats.huntCycles || 0);
  B.nightOk = Math.max(B.nightOk, s.stats.nightCalm || 0); B.misses = B.misses == null ? s.stats.accidents : Math.min(B.misses, s.stats.accidents);
  if (s.kit && !s.kit.openedTooSoon) B.hideOk = true;
  S.trial.status = "done"; S.road.trialDone = true;
  track("trial_finished", { mode: "sim", species: "cat" });
  addXp(40);
}

/* Back to the set-up screen (the kitten course's "Run it again"). */
export function ksReset() {
  const st = ksS();
  Object.assign(st, newKs(), { quick: st.quick });
  SIM = null;
  save();
}

/* One tab plays the kitten trial at a time (features/tablock.js, docs/robustness.md). Time only moves when the person
   asks, so there is no clock to stop; the game in memory is read again from the save when it was replaced (ksim()). */
lockGame({
  underWay: () => { const st = S.cat && S.cat.ksim; return !!(st && !st.quick && st.save && ["play", "planner", "skip"].includes(st.phase)); },
  keep: (next, cur) => { if (cur.cat && cur.cat.ksim) { next.cat = next.cat || {}; next.cat.ksim = cur.cat.ksim; } },
  drop: () => { SIM = null; },
  words: () => t("robust.sim_elsewhere_kitten")
});
