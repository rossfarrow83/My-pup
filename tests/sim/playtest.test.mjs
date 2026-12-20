/* The headless playtest (scripts/playtest.mjs, docs/playtest.md) in miniature: every persona plays puppy quick and live
   trials and a kitten trial, and the same thresholds as the CI step must hold. The full run is `node scripts/playtest.mjs`. */
import test from "node:test";
import assert from "node:assert/strict";
import { PERSONAS, buildJobs, runJob, runJobs, analyse, check, THRESHOLDS } from "../../scripts/playtest.mjs";
import { prepareData } from "../../www/js/app/features/sim/data.js";
import { SIM_DATA } from "../../www/js/app/features/sim/defaults.generated.js";
import { kittenData } from "../../www/js/app/features/kitsim/data.js";

const DATA = () => ({ puppy: prepareData(SIM_DATA), kitten: prepareData(kittenData.raw()) });

test("the playtest has at least the eight asked-for player personas", () => {
  for (const id of ["careful", "busy", "nightOwl", "overFeeder", "neverRewards", "punisher", "randomTapper", "speedRunner", "minimumEffort"]) {
    assert.ok(PERSONAS[id], id);
    assert.equal(typeof PERSONAS[id].make, "function", id);
  }
});

test("a playtest run is deterministic: the same job gives the same scores", () => {
  const job = { species: "puppy", mode: "quick", seed: 11, variant: "seeded", breed: "lab", personas: ["careful", "randomTapper"], keyDays: 1 };
  const a = runJob(job), b = runJob(job);
  assert.deepEqual(a.results.map((r) => [r.persona, r.composite, r.parts]), b.results.map((r) => [r.persona, r.composite, r.parts]));
  assert.equal(a.results.length, 2);
  for (const r of a.results) assert.ok(Number.isFinite(r.composite), r.persona);
});

test("a small playtest matrix: no crashes, softlocks or broken numbers, careful clearly beats the punisher, telling off never helps", async () => {
  const jobs = buildJobs({ seeds: 1, liveSeeds: 1, kittenSeeds: 1, probeSeeds: 0 });
  jobs.push({ species: "puppy", mode: "quick", seed: 7000, variant: "seeded", breed: "lab", personas: ["careful", "minimumEffort"], probes: ["tellOff"], keyDays: 1 });
  const runs = await runJobs(jobs, 4);
  const summary = analyse(runs, DATA());
  assert.equal(summary.problems.softlocks.length, 0, summary.problems.softlocks.join("\n"));
  assert.equal(summary.problems.crashes.length, 0, summary.problems.crashes.join("\n"));
  assert.deepEqual(check(summary), []);
  for (const [key, g] of Object.entries(summary.groups)) if (g.careful.punisher) assert.ok(g.careful.punisher.beatsBy10 >= THRESHOLDS.carefulBeatsPunisherBy10, key);
});

test("the thresholds catch a regression: a summary where the punisher does as well as the careful player fails", () => {
  const row = (mean) => ({ n: 4, mean, allFourAsGood: mean > 0.9 ? 1 : 0 });
  const pair = (gap) => ({ n: 4, beats: gap > 0 ? 1 : 0, beatsBy10: gap >= 0.1 ? 1 : 0, meanGap: gap, welfareNotWorse: gap > 0 ? 1 : 0, learningNotWorse: gap > 0 ? 1 : 0 });
  const summary = {
    problems: { crashes: [], errors: [], softlocks: [], invariants: [], badLines: [] },
    groups: { "puppy/quick": { personas: { careful: row(0.99), punisher: row(0.98) }, careful: { punisher: pair(0.01) } } }
  };
  const fails = check(summary);
  assert.ok(fails.some((f) => /beats the punisher by 0.1/.test(f)), fails.join("\n"));
  assert.ok(fails.some((f) => /punisher got all four parts/.test(f)), fails.join("\n"));
  summary.problems.softlocks.push("puppy/quick seed 1 punisher at t=100");
  assert.ok(check(summary).some((f) => /softlock/.test(f)));
});
