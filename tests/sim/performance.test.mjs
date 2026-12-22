/* Performance (spec 11.3): a week of minutes must run far faster than the player can notice.
   Spec target: 10,080 steps under 150 ms on a mid-range phone; here we assert well under a second
   on this machine and print the measured numbers.
   Steady under load (docs/ci.md): a busy runner (other test files in parallel, a shared CI machine) slows every
   piece of JavaScript alike, so each timed week runs straight after a fixed baseline workload. The thresholds scale
   with how slow that baseline ran (never below the spec numbers, at most LOAD_CAP times them), and the engine's own
   cost is also checked as a ratio to the baseline, which load does not move: a real slowdown of the engine still
   fails, a slow machine does not. CI also runs this file on its own, after the other simulation tests. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, runPolicy, carerPolicy, report } from "./helpers.mjs";
import { deserialize } from "../../www/js/app/features/sim/engine.js";

const WEEK = 7 * 1440;
const median = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
/* The baseline's median on an unloaded machine (a 4-core Linux container, Node 22, December 2026: 19 to 32 ms).
   Faster machines keep the spec thresholds; a baseline slower than this widens them in proportion. */
const BASELINE_REF_MS = 25;
const LOAD_CAP = 4;
/* A week costs about 2 to 4 baselines on an idle or a loaded machine alike (measured with six to eight busy processes
   on four cores: the week went from about 70 to 170-300 ms, the ratio stayed 2.2 to 3.6); 8 leaves room for machine
   differences while catching an engine that got several times slower. */
const MAX_RATIO = 8;

/* A fixed piece of plain JavaScript of the same kind as the engine's work (small objects, arrays, Math, spreads). */
function baseline() {
  const t0 = performance.now();
  let s = { a: 0, xs: [] }, acc = 0;
  for (let i = 0; i < 240000; i++) {
    const o = { t: i, v: Math.sin(i) * 100, k: "k" + (i % 97) };
    s.xs.push(o);
    if (s.xs.length > 512) s.xs = s.xs.filter((x) => x.v > 0).slice(-256);
    acc += o.v | 0;
    s = { ...s, a: s.a + (acc & 7) };
  }
  return performance.now() - t0 + (acc === 0.5 ? 1 : 0);   /* acc used, so the loop is not optimised away */
}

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
  for (let i = 0; i < 3; i++) { rawWeek(900 + i); baseline(); } // warm up the JIT
  const runs = [], base = [];
  for (let i = 0; i < 10; i++) { base.push(baseline()); runs.push(rawWeek(i + 1)); }
  for (const r of runs) assert.equal(r.steps, WEEK);
  const ms = runs.map((r) => r.ms);
  const med = median(ms), max = Math.max(...ms), baseMed = median(base);
  const ratio = median(runs.map((r, i) => r.ms / base[i]));
  const load = Math.min(LOAD_CAP, Math.max(1, baseMed / BASELINE_REF_MS));
  const note = `(baseline ${baseMed.toFixed(1)} ms, load factor ${load.toFixed(2)})`;
  assert.ok(ratio < MAX_RATIO, `a week costs ${ratio.toFixed(2)} baselines (limit ${MAX_RATIO}) ${note}`);
  assert.ok(max < 1000 * load, `slowest week took ${max.toFixed(1)} ms ${note}`);
  assert.ok(med < 150 * load, `median week took ${med.toFixed(1)} ms (spec target 150 ms, x${load.toFixed(2)} for load) ${note}`);

  /* With the careful carer deciding every minute (observe + policy on top of the engine). */
  const carer = Array.from({ length: 5 }, (_, i) => {
    const sim = createSim({ seed: i + 1 });
    const t0 = performance.now();
    runPolicy(sim, carerPolicy(), WEEK);
    return performance.now() - t0;
  });
  assert.ok(Math.max(...carer) < 1000 * load, `slowest week with the carer took ${Math.max(...carer).toFixed(1)} ms ${note}`);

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
    baselineMs: +baseMed.toFixed(1), weekPerBaseline: +ratio.toFixed(2), loadFactor: +load.toFixed(2),
    node: process.version
  });
});
