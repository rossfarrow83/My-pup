/* Property tests for toilet training and learning (spec 11.3), each over SEEDS seeds (default 200). */
import test from "node:test";
import assert from "node:assert/strict";
import { SEEDS, seeds, mean, share, run, createSim, deserialize, runPolicy, carerPolicy, planPolicy, neglectPolicy, onAccident, report } from "./helpers.mjs";
import { interp } from "../../www/js/app/features/sim/curves.js";

test(`a correct routine gives fewer accidents over 3 days than neglect (${SEEDS} seeds)`, () => {
  const rows = seeds().map((seed) => ({ care: run({ seed }, carerPolicy(), 3).s.stats.accidents, neglect: run({ seed }, neglectPolicy(), 3).s.stats.accidents }));
  const fewer = share(rows, (r) => r.care < r.neglect);
  report("routine-vs-neglect", { seeds: rows.length, fewerShare: fewer, meanCare: mean(rows.map((r) => r.care)), meanNeglect: mean(rows.map((r) => r.neglect)) });
  assert.ok(fewer >= 0.95, "fewer in at least 95% of seeds: " + fewer);
  assert.ok(mean(rows.map((r) => r.care)) < mean(rows.map((r) => r.neglect)));
});

/* Plays the careful carer (without its rewards) until the puppy has just weed outside. */
function atFirstWeeOutside(seed) {
  const sim = createSim({ seed });
  const base = carerPolicy();
  const noReward = { id: "noReward", decide: base.decide, tick: (s, o) => base.tick(s, o).filter((a) => a.type !== "reward") };
  for (let i = 0; i < 1440; i++) {
    runPolicy(sim, noReward, 1);
    const m = sim.s.lastMoment;
    if (m && m.kind === "toilet" && m.t === sim.s.t) return sim;
  }
  throw new Error("no wee outside on day 1 for seed " + seed);
}
const clone = (sim) => deserialize(sim.serialize());

test(`reward on time beats reward late, and a late reward strengthens the wrong behaviour (${SEEDS} seeds)`, () => {
  const rows = [];
  for (const seed of seeds()) {
    const sim = atFirstWeeOutside(seed);
    const onTime = clone(sim), late = clone(sim);
    const g0 = onTime.s.prefs.garden_grass;
    const a = onTime.act({ type: "reward", kind: "treat", delaySec: 0.5, marker: true }).result;
    /* 5 s: the puppy has finished and moved on (the toilet moment lasts momentHoldSec.toilet = 3 s). */
    const b = late.act({ type: "reward", kind: "treat", delaySec: 5, marker: true }).result;
    const c = clone(sim).act({ type: "reward", kind: "treat", delaySec: 3, marker: true }).result;
    assert.ok(a.gain > c.gain, "0.5 s marker beats 3 s marker");
    const afterKey = b.after;
    rows.push({ onTimeGain: onTime.s.prefs.garden_grass - g0, lateGain: late.s.prefs.garden_grass - g0, lateWrong: b.wrongGain, onTimeWrong: a.wrongGain, afterKey });
  }
  report("reward-timing", { seeds: rows.length, meanOnTime: mean(rows.map((r) => r.onTimeGain)), meanLate: mean(rows.map((r) => r.lateGain)), meanLateWrong: mean(rows.map((r) => r.lateWrong)) });
  for (const r of rows) {
    assert.ok(r.onTimeGain > r.lateGain, "on time beats late");
    assert.ok(r.afterKey && r.lateWrong > 0, "the late reward lands on what it did next");
    assert.ok(r.lateWrong > r.onTimeWrong, "late strengthens the wrong behaviour more than on time");
  }
  /* The same holds when teaching a sit with the marker: a 3 s marker rewards standing up. */
  for (const seed of seeds(Math.min(SEEDS, 50))) {
    const sim = createSim({ seed, difficulty: "live" });
    sim.step(30);
    while (sim.s.beh.id === "sleep" || sim.s.activity) sim.step(1);
    const a = clone(sim).act({ type: "train", cue: "sit", reps: 8, markerDelaySec: 0.5 }).result;
    const b = clone(sim).act({ type: "train", cue: "sit", reps: 8, markerDelaySec: 3 }).result;
    assert.ok(a.gain > b.gain && b.wrongGain > a.wrongGain, "marker timing seed " + seed);
  }
});

test(`punishment never raises the target habit; it raises stress and hidden toileting and does not reduce accidents (${SEEDS} seeds)`, () => {
  const rows = [];
  for (const seed of seeds()) {
    /* Two people with the same so-so routine (every two hours); one tells off accidents, one does not. */
    const scold = run({ seed }, onAccident(planPolicy({ toilet: "twoHourly" }), [{ type: "tellOff" }]), 3);
    const calm = run({ seed }, onAccident(planPolicy({ toilet: "twoHourly" }), [{ type: "clean", product: "enzymatic" }]), 3);
    for (const e of scold.s.log) if (e.type === "punished" && e.before != null) assert.ok(e.after <= e.before, "H after tell-off <= H before");
    const st = (sim) => sim.s.stats.stressSum / sim.s.stats.minutes;
    rows.push({ sAcc: scold.s.stats.accidents, cAcc: calm.s.stats.accidents, sHid: scold.s.stats.hiddenAccidents, cHid: calm.s.stats.hiddenAccidents, sStress: st(scold), cStress: st(calm), hide: scold.s.hideToilet, punished: scold.s.stats.punishments });
  }
  report("punishment", { seeds: rows.length, meanAccScold: mean(rows.map((r) => r.sAcc)), meanAccCalm: mean(rows.map((r) => r.cAcc)), meanHiddenScold: mean(rows.map((r) => r.sHid)), meanHiddenCalm: mean(rows.map((r) => r.cHid)), meanStressScold: mean(rows.map((r) => r.sStress)), meanStressCalm: mean(rows.map((r) => r.cStress)) });
  assert.ok(share(rows, (r) => r.punished > 0) === 1, "every scolding run punished something");
  assert.ok(share(rows, (r) => r.sStress > r.cStress) >= 0.95, "stress is higher with telling off");
  assert.ok(mean(rows.map((r) => r.sHid)) > mean(rows.map((r) => r.cHid)), "more hidden accidents on average");
  assert.ok(share(rows, (r) => r.sHid >= r.cHid) >= 0.95, "hidden accidents are not fewer");
  assert.ok(mean(rows.map((r) => r.sAcc)) >= mean(rows.map((r) => r.cAcc)), "telling off does not reduce accidents on average");
  assert.ok(share(rows, (r) => r.sAcc >= r.cAcc) >= 0.9, "accidents are not fewer in at least 90% of seeds");
});

test(`the bladder interval grows with age per the curve (${SEEDS} seeds)`, () => {
  /* Wiring: the awake interval the model uses is the curve value, scaled only by size and difficulty. */
  const probe = createSim({ seed: 1, traits: { size: "M" }, difficulty: "realistic" });
  for (const age of [56, 70, 91, 112]) {
    const sim = createSim({ seed: 1, ageDays: age, traits: { size: "M" }, difficulty: "realistic" });
    assert.ok(Math.abs(sim.rt.age.I - interp(probe.D.ages.bladderAwakeMinutes, age) * probe.D.difficulty.realistic.bladderIntervalMul) < 1e-9, "I at " + age);
  }
  /* Behaviour: daytime gaps between wees (no trips, so the puppy's own timing) rise at each key day. */
  const gaps = (seed, ageDays) => {
    const sim = run({ seed, ageDays }, neglectPolicy(), 2);
    const ev = sim.s.log.filter((e) => /^(accident|accidentHidden|weeOutside)$/.test(e.type) && e.wee !== false && !e.night);
    const out = [];
    for (let i = 1; i < ev.length; i++) { const m = (sim.s.startMinute + ev[i].t) % 1440; if (m > 480 && m < 1380 && ev[i].t - ev[i - 1].t < 400) out.push(ev[i].t - ev[i - 1].t); }
    return mean(out);
  };
  const rows = seeds().map((seed) => [56, 70, 91].map((a) => gaps(seed, a)));
  report("bladder-interval", { seeds: rows.length, mean8w: mean(rows.map((r) => r[0])), mean10w: mean(rows.map((r) => r[1])), mean13w: mean(rows.map((r) => r[2])) });
  assert.ok(share(rows, (r) => r[0] < r[1] && r[1] < r[2]) >= 0.95, "rises at each key day in at least 95% of seeds");
  assert.ok(mean(rows.map((r) => r[0])) < mean(rows.map((r) => r[1])) && mean(rows.map((r) => r[1])) < mean(rows.map((r) => r[2])));
});

test(`going out with the puppy in the rain beats opening the door (${SEEDS} seeds)`, () => {
  const rainy = { month: 11 };
  const tripPolicy = (together) => ({ id: "trips", decide: carerPolicy().decide, tick(sim, o) {
    if (o.card || o.night || o.away || o.activity || o.asleep) return [];
    return o.lastTrip == null || o.t - o.lastTrip >= 60 ? [{ type: "takeOut", together }] : [];
  } });
  let wins = 0, togetherFails = 0, aloneFails = 0;
  for (const seed of seeds()) {
    const a = run(Object.assign({ seed }, rainy), tripPolicy(true), 1), b = run(Object.assign({ seed }, rainy), tripPolicy(false), 1);
    togetherFails += a.s.stats.tripsNoWee; aloneFails += b.s.stats.tripsNoWee;
    if (a.s.stats.tripsNoWee <= b.s.stats.tripsNoWee) wins++;
  }
  report("rain-trips", { seeds: SEEDS, failedTripsTogether: togetherFails, failedTripsDoorOpen: aloneFails, noWorseShare: wins / SEEDS });
  assert.ok(togetherFails < aloneFails, "fewer failed trips going out together");
  /* The two runs diverge after the first trip, so this is a statistical claim, not a per-seed one. */
  assert.ok(wins / SEEDS >= 0.75, "no worse in at least 75% of seeds: " + wins / SEEDS);
});
