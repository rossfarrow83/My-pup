/* Property tests for the kitten simulation (docs/kitten-sim.md), each over many seeds (SIM_SEEDS, default 200; the slower
   ones over a quarter of that). The engine is the puppy's; these check the kitten's rules and data give the behaviour the
   course teaches: a good routine beats neglect on tray accidents and stress, hand play leads to more pouncing on hands later,
   punishment (spraying water, pulling out of hiding, telling off) raises stress and costs trust, the careful carer scores well,
   and everything is determined by the seed. */
import test from "node:test";
import assert from "node:assert/strict";
import { SEEDS, seeds, mean, share, report } from "./helpers.mjs";
import { createKitten, loadKitten, runPolicy, kittenPolicy, neglectPolicy, runKittenTrial, scoreTrial, carerBaseline, kittenEvidence, KITTEN_PLAN } from "../../www/js/app/features/kitsim/index.js";
import { replay } from "../../www/js/app/features/sim/engine.js";
import { kittenData, kittenEnglish } from "../../www/js/app/features/kitsim/data.js";

const FEW = Math.max(5, Math.round(SEEDS / 4));
const run = (seed, policy, days) => { const sim = createKitten({ seed }); runPolicy(sim, policy, Math.round(days * 1440)); return sim; };
const avgStress = (s) => s.stats.stressSum / s.stats.minutes;
/* The neglectful owner's plan for the weeks between key days: tray scooped rarely, little play, the whole house at once. */
const NEGLECT_PLAN = { litter: "scoopRarely", play: "little", safeRoom: "allAtOnce", newThings: "none", handling: "none", foodChange: "overnight" };

test(`a good routine gives fewer tray accidents and less stress over 3 days than neglect (${SEEDS} seeds)`, () => {
  const rows = seeds().map((seed) => {
    const c = run(seed, kittenPolicy(), 3), n = run(seed, neglectPolicy(), 3);
    return { care: c.s.stats.accidents, neglect: n.s.stats.accidents, careStress: avgStress(c.s), neglectStress: avgStress(n.s) };
  });
  report("kitten-routine-vs-neglect", { seeds: rows.length, meanCare: mean(rows.map((r) => r.care)), meanNeglect: mean(rows.map((r) => r.neglect)), careStress: mean(rows.map((r) => r.careStress)), neglectStress: mean(rows.map((r) => r.neglectStress)) });
  assert.ok(share(rows, (r) => r.care < r.neglect) >= 0.95, "fewer accidents in at least 95% of seeds");
  assert.ok(share(rows, (r) => r.careStress < r.neglectStress) >= 0.95, "less stress in at least 95% of seeds");
  assert.ok(mean(rows.map((r) => r.care)) < mean(rows.map((r) => r.neglect)));
});

test(`a dirty tray, or one by the food bowl, leads to accidents elsewhere (${SEEDS} seeds)`, () => {
  const rows = seeds().map((seed) => {
    const base = kittenPolicy();
    const noScoop = { id: "noScoop", decide: base.decide, tick: (sim, o) => base.tick(sim, o).filter((a) => a.type !== "scoopTray") };
    const byFood = { id: "byFood", decide: base.decide, tick: (sim, o) => { if (!sim.s.kit.trays[0].nearFood) sim.act({ type: "moveTray", tray: 0, room: "spare", nearFood: true }); return base.tick(sim, o).filter((a) => a.type !== "moveTray"); } };
    const c = run(seed, base, 2), d = run(seed, noScoop, 2), f = run(seed, byFood, 2);
    return { care: c.s.stats.accidents, dirty: d.s.stats.accidents, byFood: f.s.stats.accidents, dirtyCause: d.s.stats.acc_dirty || 0, foodCause: f.s.stats.acc_nearFood || 0 };
  });
  report("kitten-tray", { seeds: rows.length, care: mean(rows.map((r) => r.care)), dirty: mean(rows.map((r) => r.dirty)), byFood: mean(rows.map((r) => r.byFood)) });
  assert.ok(share(rows, (r) => r.dirty > r.care) >= 0.9, "an unscooped tray gives more accidents");
  assert.ok(share(rows, (r) => r.byFood >= r.care) >= 0.95 && mean(rows.map((r) => r.byFood)) > mean(rows.map((r) => r.care)), "a tray by the food bowl gives more accidents");
  assert.ok(mean(rows.map((r) => r.dirtyCause)) > 0, "accidents put down to the dirty tray");
});

test(`playing with hands leads to more pouncing on hands later than playing with a wand (${FEW} seeds)`, () => {
  const rows = seeds(FEW).map((seed) => {
    const out = {};
    for (const play of ["handsPlay", "wandOften"]) {
      const sim = createKitten({ seed });
      runPolicy(sim, kittenPolicy({ play }), 7 * 1440);
      const habit = sim.s.habits.mouth, m0 = sim.s.stats.mouthMinutes;
      /* Then a week of the same good routine (wand toys) for both: what was learned shows. */
      runPolicy(sim, kittenPolicy({ play: "wandOften" }), 7 * 1440);
      out[play] = { habit, later: sim.s.stats.mouthMinutes - m0 };
    }
    return out;
  });
  report("kitten-hand-play", { seeds: rows.length, handsHabit: mean(rows.map((r) => r.handsPlay.habit)), wandHabit: mean(rows.map((r) => r.wandOften.habit)), handsLater: mean(rows.map((r) => r.handsPlay.later)), wandLater: mean(rows.map((r) => r.wandOften.later)) });
  assert.ok(share(rows, (r) => r.handsPlay.habit > r.wandOften.habit) >= 0.95, "the pouncing-on-hands habit is stronger after hand play");
  assert.ok(share(rows, (r) => r.handsPlay.later > r.wandOften.later) >= 0.9, "more pouncing on hands the week after");
});

/* The careful carer, except that it punishes: sprays water at accidents and sofa scratching, pulls the kitten out of hiding,
   and tells it off for pouncing on hands. Each episode is punished once. */
function punisher() {
  const base = kittenPolicy(), last = {};
  const once = (k, t) => { if (last[k] != null && t - last[k] < 30) return false; last[k] = t; return true; };
  return { id: "punisher", decide: (sim, card) => (card === "sofaScratching" ? "spray" : base.decide(sim, card)), tick(sim, o) {
    if (!o.night && !o.away && !o.card) {
      if (o.justHadAccident && once("acc", o.t)) return [{ type: "spray" }];
      if (o.scratchingFurniture && once("sofa", o.t)) return [{ type: "spray" }];
      if (o.hiding && once("hide", o.t)) return [{ type: "pullOut" }];
      if (o.mouthing && once("mouth", o.t)) return [{ type: "tellOff" }];
    }
    return base.tick(sim, o).filter((a) => a.type !== "giveSpace" || !o.hiding);
  } };
}

test(`punishment raises stress and costs trust, and does not cut accidents (${SEEDS} seeds)`, () => {
  const rows = seeds().map((seed) => {
    const k = run(seed, kittenPolicy(), 3), p = run(seed, punisher(), 3);
    return { n: p.s.stats.punishments, kindStress: avgStress(k.s), punStress: avgStress(p.s), kindTrust: k.s.trust, punTrust: p.s.trust, kindAcc: k.s.stats.accidents, punAcc: p.s.stats.accidents, fear: p.s.fearLinks.player || 0 };
  });
  const hit = rows.filter((r) => r.n > 0);
  report("kitten-punishment", { seeds: rows.length, punished: hit.length, kindStress: mean(hit.map((r) => r.kindStress)), punStress: mean(hit.map((r) => r.punStress)), kindTrust: mean(hit.map((r) => r.kindTrust)), punTrust: mean(hit.map((r) => r.punTrust)) });
  assert.ok(hit.length >= 0.8 * rows.length, "the punisher found something to punish in most seeds");
  assert.ok(share(hit, (r) => r.punStress > r.kindStress) >= 0.95, "more stress");
  assert.ok(share(hit, (r) => r.punTrust < r.kindTrust) >= 0.95, "less trust");
  assert.ok(hit.every((r) => r.fear > 0), "the kitten learns to be wary of the person");
  assert.ok(mean(hit.map((r) => r.punAcc)) >= mean(hit.map((r) => r.kindAcc)), "no fewer accidents");
});

test(`spraying water does not change the scratching habit it was aimed at (${FEW} seeds)`, () => {
  for (const seed of seeds(FEW)) {
    const sim = createKitten({ seed });
    sim.act({ type: "openDoor", door: "spareDoor" });
    runPolicy(sim, neglectPolicy(), 600);
    const before = sim.s.habits["scratch|furniture"], stress = sim.s.needs.stress, trust = sim.s.trust;
    const r = sim.act({ type: "spray" });
    assert.equal(sim.s.habits["scratch|furniture"], before, "the habit is unchanged");
    assert.ok(sim.s.needs.stress > stress || stress >= 100, "stress rises");
    assert.ok(sim.s.trust < trust, "trust falls");
    assert.ok(r.ok);
  }
});

test(`the careful carer scores well against itself and earns the kitten's evidence (${FEW} seeds, whole quick trials)`, () => {
  const rows = seeds(Math.min(FEW, 20)).map((seed) => {
    const sim = runKittenTrial({ seed }, kittenPolicy());
    const carer = carerBaseline(sim), sc = scoreTrial(sim, carer), ev = kittenEvidence(sim, carer);
    const neg = runKittenTrial({ seed }, neglectPolicy(), NEGLECT_PLAN), nsc = scoreTrial(neg);
    return { grades: sc.grades, welfare: sc.parts.welfare.ratio, ev, negWelfare: nsc.parts.welfare.ratio, negGrades: nsc.grades };
  });
  report("kitten-carer", { seeds: rows.length, welfare: mean(rows.map((r) => r.welfare)), negWelfare: mean(rows.map((r) => r.negWelfare)), ev: mean(rows.map((r) => r.ev.length)) });
  for (const r of rows) {
    assert.equal(r.grades.welfare, "asGood", "welfare as good as the careful carer");
    assert.equal(r.grades.decisions, "asGood", "decisions");
    assert.ok(r.welfare > r.negWelfare, "the carer's welfare beats neglect's");
    for (const id of ["ks-tray-kind", "ks-food-gradual", "ks-safe-room", "ks-wand-not-hands", "ks-scratch-post"]) assert.ok(r.ev.includes(id), id);
  }
  assert.ok(share(rows, (r) => r.negGrades.welfare !== "asGood") >= 0.9, "neglect is not graded as good as a careful carer");
});

test(`determinism: the same seed and inputs give the same kitten, saves round-trip, replays match (${FEW} seeds)`, () => {
  for (const seed of seeds(FEW)) {
    const a = run(seed, kittenPolicy(), 1), b = run(seed, kittenPolicy(), 1);
    assert.equal(a.hash(), b.hash(), "same seed, same policy, same state");
    const c = loadKitten(a.serialize());
    runPolicy(c, kittenPolicy(), 300); runPolicy(a, kittenPolicy(), 300);
    assert.equal(c.s.t, a.s.t);
    assert.equal(c.invariants().length, 0, "invariants hold after a reload");
    const r = replay({ seed, data: kittenData.raw(), words: kittenEnglish }, b.s.inputs, b.s.t);
    assert.equal(r.hash(), b.hash(), "a replay of the inputs gives the same kitten");
  }
  assert.notEqual(run(1, kittenPolicy(), 1).hash(), run(2, kittenPolicy(), 1).hash(), "different seeds differ");
});

test("the kitten's plan default is a complete routine for the planner", () => {
  const D = kittenData();
  for (const [group, id] of Object.entries(KITTEN_PLAN)) assert.ok(D.schedule.planOptions[group] && D.schedule.planOptions[group].some((o) => o.id === id), group + "." + id);
});
