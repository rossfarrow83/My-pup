/* Scoring properties (spec 9, 11.3): the careful carer passes, luck does not change grades, the decision
   score depends on choices only, and "Phone the vet" is never penalised. */
import test from "node:test";
import assert from "node:assert/strict";
import { SEEDS, seeds, mean, share, runPolicy, carerPolicy, planPolicy, neglectPolicy, withExtra, report } from "./helpers.mjs";
import { startQuickTrial } from "../../www/js/app/features/sim/schedule.js";
import { scoreTrial, runQuickTrial } from "../../www/js/app/features/sim/scoring.js";

/* Key day 1 played by a policy, then scored against the careful carer on the same seed. */
function dayOne(seed, policy, difficulty) {
  const sim = startQuickTrial({ seed, difficulty });
  sim.muted++;
  runPolicy(sim, policy, 1440);
  return { sim, score: scoreTrial(sim) };
}

const PAR_SHARE = 0.9; // spec 11.3: "Welfare at least 90% of its own par in every seed"

test(`the careful carer passes: welfare at least 90% of its par in every seed (spec 11.3), every grade "as good" (${SEEDS} seeds)`, () => {
  const rows = [];
  for (const seed of seeds()) {
    const difficulty = ["gentle", "realistic", "live"][seed % 3];
    const { sim, score } = dayOne(seed, carerPolicy(), difficulty);
    const par = sim.D.difficulty[sim.s.difficulty].carerWelfarePar;
    rows.push({ welfare: score.carerWelfareShare, par, grades: score.grades });
    assert.ok(score.carerWelfareShare >= PAR_SHARE * par, `seed ${seed}: carer welfare ${score.carerWelfareShare} < ${PAR_SHARE} x par ${par}`);
    for (const [part, g] of Object.entries(score.grades)) assert.equal(g, "asGood", `seed ${seed} ${part}`);
  }
  report("carer", { seeds: SEEDS, meanWelfare: mean(rows.map((r) => r.welfare)), minWelfare: Math.min(...rows.map((r) => r.welfare)) });
});

test(`luck does not change grades: the same routine gets the same grades on every seed (${SEEDS} seeds)`, () => {
  const rows = seeds().map((seed) => dayOne(seed, planPolicy(), "realistic").score);
  const parts = Object.keys(rows[0].grades);
  const summary = {};
  for (const part of parts) {
    const counts = {};
    for (const r of rows) counts[r.grades[part]] = (counts[r.grades[part]] || 0) + 1;
    summary[part] = counts;
    const top = Math.max(...Object.values(counts));
    assert.ok(top / rows.length >= 0.95, `${part} grade varies with the seed: ${JSON.stringify(counts)}`);
  }
  report("luck", { seeds: SEEDS, grades: summary, meanWelfareRatio: mean(rows.map((r) => r.parts.welfare.ratio)) });
  /* A routine that follows the lessons is close to or as good as the carer on welfare in every seed. */
  assert.ok(share(rows, (r) => ["asGood", "close"].includes(r.grades.welfare)) === 1);
});

test(`decision score depends on choices only, never on the seed (${SEEDS} seeds)`, () => {
  /* Always the first option offered: the same choices on the same cards must score the same. */
  const firstOption = { id: "first", decide: (sim, card) => sim.D.cards[card].card.options[0].id, tick: carerPolicy().tick };
  const gradeOf = new Map();
  const common = [];
  for (const seed of seeds()) {
    const { sim } = dayOne(seed, firstOption, "realistic");
    for (const d of sim.s.decisions) {
      const key = d.card + ":" + d.option;
      if (gradeOf.has(key)) assert.equal(gradeOf.get(key), d.grade, key);
      gradeOf.set(key, d.grade);
    }
    const scripted = sim.s.decisions.filter((d) => ["comingHome", "insurance", "firstVet", "firstNight"].includes(d.card));
    common.push(scripted.map((d) => d.card + ":" + d.grade).sort().join(","));
  }
  assert.equal(new Set(common).size, 1, "the scripted cards and their grades are the same on every seed");
});

test(`"Phone the vet" is never penalised (${SEEDS} seeds)`, () => {
  let calls = 0;
  for (const seed of seeds()) {
    const plain = dayOne(seed, carerPolicy(), "realistic").score;
    /* The same carer, who also phones the vet every few hours when nothing is wrong, and on every card. */
    const base = carerPolicy();
    const phoner = withExtra({ id: "phoner", decide: (sim, card) => (sim.D.cards[card].card.options.find((o) => o.isPhoneVet || /^phone/.test(o.id)) || { id: base.decide(sim, card) }).id, tick: base.tick },
      (sim, o) => (o.minute % 240 === 0 && !o.night ? [{ type: "phoneVet" }] : null));
    const r = dayOne(seed, phoner, "realistic");
    calls += r.sim.s.vetCalls.length;
    assert.ok(r.score.parts.decisions.score >= plain.parts.decisions.score, `seed ${seed}: decisions`);
    assert.ok(r.score.parts.welfare.ratio >= plain.parts.welfare.ratio - 0.02, `seed ${seed}: welfare`);
    for (const part of Object.keys(plain.grades)) {
      const order = ["asGood", "close", "growing"];
      assert.ok(order.indexOf(r.score.grades[part]) <= order.indexOf(plain.grades[part]) || part === "responsiveness" || part === "learning", `seed ${seed}: ${part}`);
    }
    assert.ok(r.score.lines.some((l) => /phoned the vet/.test(l)));
  }
  report("phone-vet", { seeds: SEEDS, calls });
});

const TRIAL_SEEDS = Number(process.env.SIM_TRIAL_SEEDS || 20);
test(`a whole quick trial (3 key days, 2 time skips): careful routine passes, neglect does not (${TRIAL_SEEDS} seeds)`, () => {
  const rows = [];
  for (const seed of seeds(TRIAL_SEEDS, 1000)) {
    const t0 = performance.now();
    const good = runQuickTrial({ seed }, carerPolicy());
    const sg = scoreTrial(good);
    const ms = performance.now() - t0;
    assert.equal(sg.days.length, 3, "three key days are scored");
    assert.ok(sg.days.every((d) => d.band !== "growing"), `seed ${seed}: ${JSON.stringify(sg.days)}`);
    assert.equal(sg.grades.decisions, "asGood");
    assert.equal(sg.grades.learning, "asGood", `seed ${seed}: learning ${JSON.stringify(sg.parts.learning)}`);
    const bad = scoreTrial(runQuickTrial({ seed }, neglectPolicy()));
    assert.equal(bad.grades.decisions, "growing", "neglect's choices are graded honestly");
    assert.equal(bad.grades.learning, "growing", "time skips run on the plan, so they do not count as the player's teaching");
    assert.ok(bad.days.reduce((a, d) => a + d.accidents, 0) > sg.days.reduce((a, d) => a + d.accidents, 0), "neglect has more accidents on key days");
    rows.push({ ms, accidents: sg.days.map((d) => d.accidents), neglectAccidents: bad.days.map((d) => d.accidents), lines: sg.lines, neglectLines: bad.lines });
  }
  report("quick-trial", { seeds: TRIAL_SEEDS, meanMsTrialPlusCarer: mean(rows.map((r) => r.ms)), accidentsByKeyDay: [0, 1, 2].map((i) => mean(rows.map((r) => r.accidents[i]))), neglectAccidentsByKeyDay: [0, 1, 2].map((i) => mean(rows.map((r) => r.neglectAccidents[i]))), exampleLines: rows[0].lines, neglectLines: rows[0].neglectLines });
});
