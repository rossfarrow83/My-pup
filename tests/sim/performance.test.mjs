/* Performance (spec 11.3): a week of minutes must run far faster than the player can notice.
   Spec target: 10,080 steps under 150 ms on a mid-range phone; here we assert well under a second
   on this machine and print the measured numbers. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, runPolicy, carerPolicy, report } from "./helpers.mjs";
import { deserialize } from "../../www/js/app/features/sim/engine.js";

const WEEK = 7 * 1440;
const median = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1];

/* The bare engine: step() through 7 days, answering any card with its first option. */
function rawWeek(seed) {
  const sim = createSim({ seed });
  const t0 = performance.now();
  let left = WEEK, steps = 0;
  while (left > 0) {
    const r = sim.step(left);
    left -= r.minutes; steps += r.minutes;
    if (r.stoppedBy) sim.act({ type: "decide", option: sim.cardView().options[0].id });
  }
  return { ms: performance.now() - t0, steps };
}

test("7 days of minutes (10,080 steps) run well under a second", () => {
  for (let i = 0; i < 3; i++) rawWeek(900 + i); // warm up the JIT
  const runs = Array.from({ length: 10 }, (_, i) => rawWeek(i + 1));
  for (const r of runs) assert.equal(r.steps, WEEK);
  const ms = runs.map((r) => r.ms);
  const med = median(ms), max = Math.max(...ms);
  assert.ok(max < 1000, `slowest week took ${max.toFixed(1)} ms`);
  assert.ok(med < 150, `median week took ${med.toFixed(1)} ms (spec target 150 ms)`);

  /* With the careful carer deciding every minute (observe + policy on top of the engine). */
  const carer = Array.from({ length: 5 }, (_, i) => {
    const sim = createSim({ seed: i + 1 });
    const t0 = performance.now();
    runPolicy(sim, carerPolicy(), WEEK);
    return performance.now() - t0;
  });
  assert.ok(Math.max(...carer) < 1000);

  /* Save size and save/load time after a week. */
  const sim = createSim({ seed: 1 });
  runPolicy(sim, carerPolicy(), WEEK);
  const t0 = performance.now();
  const blob = sim.serialize();
  const back = deserialize(blob);
  const saveLoadMs = performance.now() - t0;
  assert.equal(back.s.t, sim.s.t);

  report("performance", {
    steps: WEEK,
    rawMedianMs: +med.toFixed(1), rawMinMs: +Math.min(...ms).toFixed(1), rawMaxMs: +max.toFixed(1),
    stepsPerMs: Math.round(WEEK / med),
    withCarerMedianMs: +median(carer).toFixed(1),
    saveBytesAfterWeek: JSON.stringify(blob).length, saveLoadMs: +saveLoadMs.toFixed(1),
    node: process.version
  });
});
