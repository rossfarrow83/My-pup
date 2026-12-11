/* Deterministic simulation tests (spec 11.3): same seed and inputs give the same state; saves resume
   exactly; replays reproduce; live catch-up equals stepping; no NaN and every need in range. */
import test from "node:test";
import assert from "node:assert/strict";
import { createSim, deserialize, replay, runPolicy, carerPolicy, neglectPolicy, run } from "./helpers.mjs";
import { liveCatchUp, momentsForDay } from "../../www/js/app/features/sim/schedule.js";

test("same seed and same policy give the same state hash after 3 simulated days", () => {
  const a = run({ seed: 42 }, carerPolicy(), 3), b = run({ seed: 42 }, carerPolicy(), 3);
  assert.equal(a.hash(), b.hash());
  assert.equal(a.s.t, 3 * 1440);
  const c = run({ seed: 43 }, carerPolicy(), 3);
  assert.notEqual(a.hash(), c.hash(), "different seeds should give different days");
});

test("save and load in the middle of a day, then continue: identical to not saving", () => {
  const straight = run({ seed: 7 }, carerPolicy(), 2);
  const first = createSim({ seed: 7 });
  const policy = carerPolicy();
  runPolicy(first, policy, 1440 + 613);
  const saved = JSON.stringify(first.serialize());
  const resumed = deserialize(saved);
  /* The policy's own memory is the player's, not the puppy's: carry it over too. */
  runPolicy(resumed, policy, 2 * 1440 - resumed.s.t);
  assert.equal(resumed.hash(), straight.hash());
});

test("serialize / deserialize round trip keeps every field", () => {
  const sim = run({ seed: 11, ageDays: 70, difficulty: "gentle" }, carerPolicy(), 1.3);
  const a = sim.serialize();
  const b = deserialize(JSON.parse(JSON.stringify(a))).serialize();
  assert.deepEqual(b, a);
  assert.equal(a.format, "trialrun-sim");
  assert.throws(() => deserialize({ state: { v: 999, needs: {} } }), /newer version/);
});

test("a recorded input log replays to the same state (What if?, bug reports, golden tests)", () => {
  const sim = run({ seed: 5 }, carerPolicy(), 1.5);
  assert.ok(sim.s.inputs.length > 50, "the carer's commands are logged");
  const again = replay({ seed: 5 }, sim.s.inputs, sim.s.t);
  assert.equal(again.s.t, sim.s.t);
  assert.equal(again.hash(), sim.hash());
});

test("live catch-up of 7 days in one go equals stepping minute by minute", () => {
  const opts = { seed: 9, difficulty: "live" };
  const a = createSim(opts), b = createSim(opts);
  /* Answers to planned moments on the first day, as the app would record them. */
  const answers = momentsForDay(a).slice(0, 6).map((m) => ({ k: m.k, t: m.t + 3 }));
  const end = 7 * 1440;
  liveCatchUp(a, end, answers);
  /* Same answers applied while stepping one minute at a time. */
  const byT = new Map(answers.map((x) => [x.t, x]));
  const moments = new Map(momentsForDay(b).map((m) => [m.k, m]));
  while (b.s.t < end) {
    const ans = byT.get(b.s.t);
    if (ans) b.act(moments.get(ans.k).command);
    b.step(1);
  }
  assert.equal(a.s.t, end);
  assert.equal(a.hash(), b.hash());
});

test("live mode never pauses for a card; quick mode pauses until the player decides", () => {
  const live = createSim({ seed: 3, difficulty: "live" });
  assert.equal(live.step(2 * 1440).stoppedBy, null);
  const quick = createSim({ seed: 3 });
  const r = quick.step(2 * 1440);
  assert.equal(r.stoppedBy, "decision");
  assert.ok(quick.getView().decision, "the view carries the open card");
  assert.equal(quick.getView().actions[0], "phoneVet", "Phone the vet is always the first action");
});

test("no NaN and every need stays in range, every minute, for neglect and careful care", () => {
  for (const [policy, seed] of [[neglectPolicy(), 1], [carerPolicy(), 2], [neglectPolicy(), 3]]) {
    let bad = null;
    run({ seed, difficulty: seed === 3 ? "realistic" : "gentle" }, policy, 3, { onMinute(sim) { if (!bad) { const p = sim.invariants(); if (p.length) bad = sim.s.t + ": " + p.join(", "); } } });
    assert.equal(bad, null);
  }
});

test("getView is a plain, serialisable object with the fields the UI needs", () => {
  const sim = run({ seed: 4 }, carerPolicy(), 0.4);
  const v = sim.getView();
  assert.deepEqual(JSON.parse(JSON.stringify(v)), v);
  for (const k of ["clock", "puppy", "indicators", "log", "world", "player", "actions"]) assert.ok(k in v, k);
  for (const k of ["pose", "layers", "signals", "ladderRung", "describe", "behaviour", "room"]) assert.ok(k in v.puppy, "puppy." + k);
});
