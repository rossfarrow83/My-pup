/* Replay and coaching, engine level (features/replay/record.js; docs/replay.md). No browser.
   - The player's lane, replayed from the day-start snapshot, ends in exactly the state of the day that was played.
   - The careful carer's lane is deterministic: the same on every run, and the same as runPolicy(carerPolicy()).
   - Same seed, same commands: the same day record (both lanes) every time; another seed differs.
   - A day stays under the size cap, with one sample every 10 minutes; kept days are capped at KEEP_DAYS.
   - Reading a day back checks it (a save may come from another device); moments, outcomes and the biggest three.
   Run with: node --test tests/replay.test.mjs   (REPLAY_SEEDS=n for more seeds; default 6) */
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../www/js/app/features/sim/index.js";
import * as R from "../www/js/app/features/replay/record.js";

const SEEDS = Array.from({ length: +process.env.REPLAY_SEEDS || 6 }, (_, i) => 1000 + i * 7919);

/* A key day played by a person with some slips: no trips for the first hours, one telling-off, then the plan. */
function playDay(seed) {
  const sim = E.startQuickTrial({ seed, difficulty: "realistic", breed: "lab", name: "Biscuit", month: 3 });
  sim.s.inputs = [];
  const dayStart = sim.serialize();
  E.runPolicy(sim, E.neglectPolicy(), 240);
  sim.act({ type: "tellOff" });
  E.runPolicy(sim, E.planPolicy({ toilet: "signsOnly" }), 300);
  E.runPolicy(sim, E.planPolicy({}), 1440 - (sim.s.t - E.deserialize(dayStart).s.t));
  return { sim, dayStart };
}

test("the player's lane replays to exactly the day that was played", () => {
  for (const seed of SEEDS) {
    const { sim, dayStart } = playDay(seed);
    const r = R.buildDay({ dayStart, inputs: sim.s.inputs, untilT: sim.s.t });
    assert.equal(r.youHash, sim.hash(), "seed " + seed);
  }
});

test("the careful carer's lane is deterministic and is the careful carer's own day", () => {
  for (const seed of SEEDS) {
    const { sim, dayStart } = playDay(seed);
    const a = R.buildDay({ dayStart, inputs: sim.s.inputs, untilT: sim.s.t, keyDay: 1 });
    const b = R.buildDay({ dayStart, inputs: sim.s.inputs, untilT: sim.s.t, keyDay: 1 });
    assert.equal(JSON.stringify(a.day), JSON.stringify(b.day), "same day record, seed " + seed);
    assert.equal(a.carerHash, b.carerHash);
    const c = E.deserialize(dayStart);
    E.runPolicy(c, E.carerPolicy(), sim.s.t - c.s.t);
    assert.equal(a.carerHash, c.hash(), "carer lane = runPolicy(carerPolicy), seed " + seed);
    /* The carer's lane does not depend on what the player did. */
    const lazy = E.deserialize(dayStart); E.runPolicy(lazy, E.neglectPolicy(), sim.s.t - lazy.s.t);
    const d = R.buildDay({ dayStart, inputs: lazy.s.inputs, untilT: lazy.s.t, keyDay: 1 });
    assert.equal(JSON.stringify(d.day.carer), JSON.stringify(a.day.carer), "carer lane independent of the player's commands, seed " + seed);
  }
});

test("another seed gives another day", () => {
  const a = playDay(SEEDS[0]), b = playDay(SEEDS[1]);
  const da = R.buildDay({ dayStart: a.dayStart, inputs: a.sim.s.inputs, untilT: a.sim.s.t }).day;
  const db = R.buildDay({ dayStart: b.dayStart, inputs: b.sim.s.inputs, untilT: b.sim.s.t }).day;
  assert.notEqual(JSON.stringify(da.carer), JSON.stringify(db.carer));
});

test("a day is small: under the cap, one sample every 10 minutes, kept for the last few days", () => {
  const sizes = [];
  let list = [];
  for (const seed of SEEDS) {
    const { sim, dayStart } = playDay(seed);
    const t0 = performance.now();
    const { day } = R.buildDay({ dayStart, inputs: sim.s.inputs, untilT: sim.s.t, planFromT: sim.s.t - 300 });
    const ms = performance.now() - t0;
    sizes.push(R.dayChars(day));
    assert.ok(R.dayChars(day) <= R.MAX_DAY_CHARS, "under " + R.MAX_DAY_CHARS + " characters: " + R.dayChars(day));
    assert.equal(day.you.smp.length, (1440 / R.SAMPLE_MINUTES) * 4);
    assert.equal(day.carer.smp.length, (1440 / R.SAMPLE_MINUTES) * 4);
    assert.ok(day.you.ev.length <= R.MAX_EVENTS && day.carer.ev.length <= R.MAX_EVENTS);
    assert.equal(day.plan, 1440 - 300);
    assert.ok(ms < 2000, "built in " + Math.round(ms) + " ms");
    list = R.keepDay(list, day);
  }
  assert.equal(list.length, Math.min(R.KEEP_DAYS, SEEDS.length));
  console.log("# sizes " + JSON.stringify({ min: Math.min(...sizes), max: Math.max(...sizes), mean: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length), keepDays: R.KEEP_DAYS, cap: R.MAX_DAY_CHARS }));
  /* pruneDay brings an oversized day under a smaller cap. */
  const { sim, dayStart } = playDay(SEEDS[0]);
  const { day } = R.buildDay({ dayStart, inputs: sim.s.inputs, untilT: sim.s.t });
  assert.ok(R.dayChars(R.pruneDay(JSON.parse(JSON.stringify(day)), 6000)) <= 6000);
});

test("reading a day back: checked, with moments, outcomes and the biggest three", () => {
  const { sim, dayStart } = playDay(SEEDS[0]);
  const { day } = R.buildDay({ dayStart, inputs: sim.s.inputs, untilT: sim.s.t, keyDay: 1 });
  const dd = R.readDay(JSON.parse(JSON.stringify(day)));
  assert.ok(dd && dd.you.ev.length && dd.carer.ev.length);
  assert.equal(dd.you.smp.length, 144);
  const ms = R.moments(dd);
  assert.ok(ms.length > 10);
  for (let i = 1; i < ms.length; i++) assert.ok(ms[i].t >= ms[i - 1].t + R.CLUSTER || ms[i].t > ms[i - 1].t, "moments in order");
  for (const m of ms) for (const e of m.you.concat(m.carer)) assert.ok(e.t >= m.t && e.t < m.t + R.CLUSTER, "each event inside its moment");
  const n = ms.reduce((a, m) => a + m.you.length + m.carer.length, 0);
  assert.equal(n, dd.you.ev.length + dd.carer.ev.length, "every event is in one moment");
  const big = R.biggest(dd, ms);
  assert.ok(big.length >= 1 && big.length <= 3, "a day with slips has moments to try differently");
  for (const b of big) { assert.ok(b.diff >= 5); assert.ok(R.differs(b.m)); }
  for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) assert.ok(Math.abs(big[i].m.t - big[j].m.t) >= R.WINDOW);
  for (let i = 1; i < big.length; i++) assert.ok(big[i - 1].diff >= big[i].diff, "largest first");
  /* The careful carer playing as itself has nothing to try differently. */
  const self = R.readDay(Object.assign({}, day, { you: day.carer }));
  assert.equal(R.biggest(self).length, 0);
  /* Hostile or broken saves are refused or cleaned, never trusted. */
  assert.equal(R.readDay(null), null);
  assert.equal(R.readDay({ v: 99 }), null);
  assert.equal(R.readDay(Object.assign({}, day, { you: "x" })), null);
  const odd = R.readDay(Object.assign({}, day, { you: { ev: [[5, "a", "<img src=x onerror=alert(1)>"], ["x", "a", "feed"], [9, "?", "feed"]], smp: "zz" } }));
  assert.equal(odd.you.ev.length, 1);
  assert.ok(!/[<>=( ]/.test(odd.you.ev[0].d));
});

test("why the careful carer acted: every reason has a known name", () => {
  const { dayStart } = playDay(SEEDS[2]);
  const { day } = R.buildDay({ dayStart, inputs: [], untilT: E.deserialize(dayStart).s.t + 1440 });
  const known = new Set(["proof", "afterWake", "afterMeal", "afterPlay", "signal", "gap", "bedtime", "nightWake", "nightComfort", "meal", "reward", "rewardNight", "accident", "clean", "uneasy", "child", "visitor", "mouthing", "play", "train", "mat", "handle", "newThings", "alone", "comeBack", "walk", "bedMove", "other"]);
  const whys = day.carer.ev.filter((e) => e[1] === "a").map((e) => e[4]);
  assert.ok(whys.length > 10);
  for (const w of whys) assert.ok(known.has(w), w);
  assert.ok(whys.includes("signal") || whys.includes("afterWake") || whys.includes("afterMeal"));
});
