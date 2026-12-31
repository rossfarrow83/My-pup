/* The weekend challenge's run (weekendChallenge flag, docs/weekend-challenge.md): a fixed-seed weekend with a puppy, on
   the simulation's own engine. Pure, like the engine: no DOM, no clock, no Math.random, so everyone with the same code
   meets the same weekend, and the same choices give the same result on every device.

     const run = startWeekend("K7PM3Q", { data, words });
     runWeekend(run, policy)          -> { stoppedBy: "decision" | "finished" | "time" }   (stops at each card for the UI)
     run.sim.act({ type: "decide", option })
     weekendResult(run)               -> the verdict, in the game's own words, and what was chosen

   The weekend: a puppy of 10 or 13 weeks (the trial's later key-day ages), Saturday 07:00 to Sunday night. Each day has
   two of the puppy's own life scenarios (scenarios.json: a morning one and a later one), played as in the practice room:
   the day runs on the careful carer's routine and the player answers the scenarios' cards (and any health card), with
   "Phone the vet" always there. The code picks the age, the breed, the puppy (the seed) and which scenario falls on which
   day. Only the puppy's own scenarios are used, never a flag-gated pack (the life events), so a code plays the same
   whatever else is switched on. Nothing here is saved, scored with the trial or sent anywhere. */
import { createSim, simDefaultData } from "../sim/engine.js";
import { prepareData } from "../sim/data.js";
import { applyEffect } from "../sim/events.js";
import { hash32, hashString } from "../sim/rng.js";
import { carerPolicy, observe } from "../sim/schedule.js";
import { band, decisionsPart, welfareShare } from "../sim/scoring.js";
import { carryShown, scenarioFinished } from "../sim/scenarios.js";
import { validCode } from "./code.js";

/* A new version changes what a code plays; a shared link names none, so keep it at 1 unless the weekend itself changes. */
export const CHALLENGE_VERSION = 1;
/* The two weekends a code can be (game assumptions: the trial's later key-day ages, with the four scenarios practised at
   that age, split into a morning one and a later one each day). */
export const WEEKENDS = Object.freeze([
  Object.freeze({ ageDays: 70, morning: ["rainyDay", "visitorsChildren"], later: ["leftAlone", "crateNight"] }),
  Object.freeze({ ageDays: 91, morning: ["carTravel", "groomingHandling"], later: ["parkRecall", "fireworks"] })
]);
/* Breeds a code can give (breeds-traits.json ids). */
export const BREEDS = Object.freeze(["lab", "cockapoo", "frenchie", "collie", "greyhound", "cavalier", "staffie", "dachshund"]);
/* How long a weekend may run at most: to Monday's lights-on and six hours more, so a late card's aftermath can finish. */
const MAX_MINUTES = 2 * 1440 + 360;

/* What a code plays: { code, version, seed, ageDays, breed, steps: [{ day: 0 | 1, id }] } (day 0 is Saturday). */
export function weekendPlan(code) {
  if (!validCode(code)) throw new Error("Not a challenge code: " + code);
  const seed = hashString("weekend:" + CHALLENGE_VERSION + ":" + code);
  const pick = (k, n) => hash32(seed, k) % n;
  const w = WEEKENDS[pick(1, WEEKENDS.length)], m = pick(2, 2), l = pick(3, 2);
  return {
    code, version: CHALLENGE_VERSION, seed: hash32(seed, 4), ageDays: w.ageDays, breed: BREEDS[pick(5, BREEDS.length)],
    steps: [{ day: 0, id: w.morning[m] }, { day: 0, id: w.later[l] }, { day: 1, id: w.morning[1 - m] }, { day: 1, id: w.later[1 - l] }]
  };
}

/* Saturday 07:00, with the first scenario on its way. opts: { data, words } (data: the simulation's raw data, translated
   or not; a translation never changes how the puppy behaves). */
export function startWeekend(code, opts = {}) {
  const plan = weekendPlan(code), raw = opts.data || simDefaultData(), D = prepareData(raw);
  for (const st of plan.steps) if (!D.scenarios[st.id]) throw new Error("Unknown scenario " + st.id);
  const sim = createSim({ seed: plan.seed, ageDays: plan.ageDays, startMinute: D.N.lightsOnMinute, mode: "keyday", difficulty: "realistic", breed: plan.breed, data: raw, words: opts.words });
  /* policy: the careful carer's routine for this run (its own memory), which the screen plays the days with. */
  const run = { plan, sim, step: -1, done: false, endT: MAX_MINUTES, policy: carerPolicy() };
  queueStep(run, 0);
  return run;
}

/* The next scenario: as the practice room starts one (sim/scenarios.js startScenario), on its own time of day on its day,
   or a little after the one before if that ran late. While one is under way no other milestone is planned. */
function queueStep(run, i) {
  const sim = run.sim, s = sim.s, st = run.plan.steps[i], def = sim.D.scenarios[st.id], P = def.practice, lead = P.leadMinutes || 10;
  run.step = i;
  s.scen.practice = { id: def.id, opts: { id: def.id, seed: run.plan.seed, difficulty: "realistic", breed: run.plan.breed }, stats0: { chewedItems: 0, accidents: 0, stressSum: 0, minutes: 0 } };
  s.events.dayPlan = [];
  Object.assign(s.flags, P.flags || {});
  for (const e of P.setup || []) applyEffect(sim, e, {}, null);
  const at = st.day * 1440 + P.startMinute - s.startMinute + lead;
  s.events.followUps.push({ card: def.beatIds[0], at: Math.max(at, s.t + lead), scene: true });
}

/* Plays on with a policy's routine, to the next card (stopOnCard, the screen) or to the end (the policy answers the
   cards: tests, and the careful carer's weekend). Never runs past Monday morning. */
export function runWeekend(run, policy, { stopOnCard = true } = {}) {
  const sim = run.sim, s = sim.s;
  let n = 0, guard = 0;
  for (;;) {
    if (s.events.pending) {
      if (stopOnCard) return { stoppedBy: "decision", minutes: n };
      sim.act({ type: "decide", option: policy.decide(sim, s.events.pending.card) });
      if (++guard > 1000) throw new Error("runWeekend: stuck on a decision");
      continue;
    }
    if (scenarioFinished(sim)) {
      if (run.step + 1 >= run.plan.steps.length) { run.done = true; return { stoppedBy: "finished", minutes: n }; }
      queueStep(run, run.step + 1);
      continue;
    }
    if (s.t >= run.endT) { run.done = true; return { stoppedBy: "time", minutes: n }; }
    for (const a of policy.tick(sim, observe(sim)) || []) { sim.act(a); if (s.events.pending) break; }
    if (s.events.pending) continue;
    sim.step(1);
    n++;
  }
}

/* The day of the weekend the sim is on: 0 Saturday, 1 Sunday (2 once it is Monday morning). */
export const weekendDay = (run) => Math.floor((run.sim.s.t + run.sim.s.startMinute - run.sim.D.N.lightsOnMinute) / 1440);
/* The scenario under way. */
export const currentScenario = (run) => run.sim.D.scenarios[run.plan.steps[Math.max(0, run.step)].id];

/* The careful carer's weekend on the same code: every card answered the careful way. */
export function carerWeekend(code, opts = {}) {
  const run = startWeekend(code, opts);
  run.sim.muted++;
  runWeekend(run, carerPolicy(), { stopOnCard: false });
  run.sim.muted--;
  return run;
}

/* The result, in the game's own words only: the verdict is one of the trial's grade bands (scoring.json gradeBands: "as
   good as a careful carer", "close to a careful carer", "room to grow"), the lower of two: the choices (graded as in the
   trial, "Phone the vet" never counted against anyone) and the puppy's welfare beside the careful carer's on the same
   weekend. No score is shown. Also: the trial's own lines (scoring.json lines), each situation's choices (careful, or
   worth rethinking) and what poor handling has left for later. */
export function weekendResult(run, carer) {
  const sim = run.sim, D = sim.D, s = sim.s, F = D.SC;
  carer = carer || carerWeekend(run.plan.code, { data: sim.rawData, words: sim.words });
  const dp = decisionsPart(sim);
  const pw = welfareShare(s.stats), cw = welfareShare(carer.sim.s.stats);
  const wr = Math.max(0, Math.min(1, (pw + F.welfareFloor) / (cw + F.welfareFloor)));
  const db = band(D, dp.score), wb = band(D, wr);
  const rank = (b) => F.gradeBands.findIndex((x) => x.id === b.id);
  const verdict = rank(wb) > rank(db) ? wb : db;
  const fill = (tx, v) => tx.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
  const lines = [fill(F.lines.decisions, { good: dp.goodOrBest, n: dp.n }), fill(F.lines.welfare, { band: wb.text })];
  if (s.vetCalls.some((v) => !v.auto)) lines.push(F.lines.vetCalls);
  const situations = run.plan.steps.map((st) => {
    const def = D.scenarios[st.id], beats = new Set(def.beatIds);
    const choices = s.decisions.filter((d) => !d.auto && (beats.has(d.card) || D.cardScenario[d.card] === st.id)).map((d) => {
      const card = D.cards[d.card].card, o = card.options.find((x) => x.id === d.option) || {};
      return { card: d.card, title: card.title, label: o.label || "", careful: !!d.phoneVet || d.grade === "best" || d.grade === "good", why: o.why || "" };
    });
    return { id: st.id, day: st.day, title: def.title, text: def.text, lesson: def.lesson, choices, met: s.scen.met[st.id] != null };
  });
  return { code: run.plan.code, verdict: { id: verdict.id, text: verdict.text }, decisions: { id: db.id, text: db.text }, welfare: { id: wb.id, text: wb.text }, lines, situations, carry: carryShown(sim) };
}
