/* The kitten simulation's API (docs/kitten-sim.md), for the app (store.js) and the Node tests (tests/sim/kitten-*.test.mjs).
   The engine is the puppy's (features/sim) run on the kitten's data (data.js) with the kitten's rules (rules.js). Pure: no DOM. */
import { createSim, deserialize } from "../sim/engine.js";
import { neglectPolicy, nextKeyDay, runPolicy, startQuickTrial, timeSkip } from "../sim/schedule.js";
import { carerBaseline, scoreTrial } from "../sim/scoring.js";
import { kittenData, kittenEnglish, kittenRaw } from "./data.js";
import { KITTEN_PLAN, kittenPolicy } from "./rules.js";

export { KITTEN_PLAN, kittenPolicy, kittenData, kittenRaw, neglectPolicy, runPolicy, nextKeyDay, timeSkip, carerBaseline, scoreTrial };
export { KITTEN_ACTIONS, KITTEN_RULES, K, trayAppeal, bestTray } from "./rules.js";
export { kittenEvidence, KITTEN_EVIDENCE } from "./evidence.js";

const withData = (opts = {}) => Object.assign({ words: kittenEnglish }, opts, { data: opts.data || kittenData.raw() });
/* A kitten sim (any engine option: seed, difficulty, mode, ageDays...). */
export const createKitten = (opts) => createSim(withData(opts));
export const loadKitten = (saved, opts) => deserialize(saved, withData(opts));
/* A quick trial on key day 1 (9 weeks, its first day home). */
export const startKittenTrial = (opts) => startQuickTrial(withData(opts));

/* A whole quick trial: each key day played by one policy, the weeks between run on the plan. */
export function runKittenTrial(opts, policy, plan = KITTEN_PLAN) {
  const sim = startKittenTrial(opts);
  sim.muted++;
  for (;;) {
    runPolicy(sim, policy, 1440);
    if (!nextKeyDay(sim, plan)) break;
  }
  sim.muted--;
  return sim;
}
