/* Skills evidence from the simulation (spec 9.2; features/sim/evidence.js): the careful carer earns the care
   evidence, neglect does not, punishment loses the kind-handling items, fixing every hazard is puppy-proofing. */
import test from "node:test";
import assert from "node:assert/strict";
import { createSim, runPolicy, carerPolicy, neglectPolicy, onAccident, seeds } from "./helpers.mjs";
import { runQuickTrial, carerBaseline } from "../../www/js/app/features/sim/scoring.js";
import { simEvidence, EVIDENCE } from "../../www/js/app/features/sim/evidence.js";

const N = Math.min(10, seeds().length);
const earn = (policy) => seeds(N).map((seed) => { const sim = runQuickTrial({ seed }, policy()); return new Set(simEvidence(sim, carerBaseline(sim))); });
const share = (sets, id) => sets.filter((s) => s.has(id)).length / sets.length;

test("every evidence id is listed under a skill", () => {
  const all = Object.values(EVIDENCE).flat();
  assert.equal(new Set(all).size, all.length);
  const sim = runQuickTrial({ seed: 1 }, carerPolicy());
  for (const id of simEvidence(sim, carerBaseline(sim))) assert.ok(all.includes(id), id);
});

test("the careful carer earns the toilet, feeding, sleep and training evidence; neglect does not", () => {
  const good = earn(carerPolicy), bad = earn(neglectPolicy);
  for (const id of ["toilet-outdoor", "food-gradual", "first-night", "lure-faded", "mouth-redirect"]) {
    assert.ok(share(good, id) >= 0.8, `carer: ${id} ${share(good, id)}`);
    assert.ok(share(bad, id) <= share(good, id) - 0.5, `neglect: ${id} ${share(bad, id)}`);
  }
});

test("telling the puppy off for accidents loses the kind-handling evidence", () => {
  const scold = earn(() => onAccident(carerPolicy(), [{ type: "tellOff" }]));
  const accidents = seeds(N).map((seed) => runQuickTrial({ seed }, onAccident(carerPolicy(), [{ type: "tellOff" }])).s.stats.punishments > 0);
  scold.forEach((s, i) => { if (accidents[i]) { assert.ok(!s.has("toilet-kind")); assert.ok(!s.has("mouth-redirect")); } });
});

test("fixing every hazard in the home is the puppy-proof challenge; the same trial gives the same evidence", () => {
  const sim = createSim({ seed: 7 });
  for (const h of sim.s.world.hazards) sim.act({ type: "fixHazard", hazard: h.id });
  runPolicy(sim, carerPolicy(), 600);
  assert.ok(simEvidence(sim, null).includes("puppy-proof"));
  const other = createSim({ seed: 7 });
  other.act({ type: "fixHazard", hazard: other.s.world.hazards[0].id });
  runPolicy(other, carerPolicy(), 600);
  assert.ok(!simEvidence(other, null).includes("puppy-proof"));
  const a = runQuickTrial({ seed: 3 }, carerPolicy()), b = runQuickTrial({ seed: 3 }, carerPolicy());
  assert.deepEqual(simEvidence(a, carerBaseline(a)), simEvidence(b, carerBaseline(b)));
});
