/* The ten life scenarios (scenarios.json, plan item B2): good handling beats poor handling on each scenario's own
   outcome, the careful carer handles every one well (so fair scoring still works), no scenario can hold the day up,
   poor handling leaves its carry-forward effect, and the welfare rules hold (punishment never graded above poor,
   comfort at night, "Phone the vet" always there, fireworks shown gently). */
import test from "node:test";
import assert from "node:assert/strict";
import { seeds, mean, share, report, carerPolicy, neglectPolicy } from "./helpers.mjs";
import { startScenario, runScenario, scenarioMeasures, scenarioReport, scenarioDefs, scenarioFinished, carryShown, worstOption, asGoodAs } from "../../www/js/app/features/sim/scenarios.js";
import { runQuickTrial, scoreTrial } from "../../www/js/app/features/sim/scoring.js";
import { availableActions } from "../../www/js/app/features/sim/actions.js";
import { simDefaultData } from "../../www/js/app/features/sim/engine.js";
import { prepareData } from "../../www/js/app/features/sim/data.js";

const N = Number(process.env.SIM_SCENARIO_SEEDS || Math.min(60, Number(process.env.SIM_SEEDS || 60)));
const TRIALS = Number(process.env.SIM_TRIAL_SEEDS || 20) >= 6 ? 6 : Number(process.env.SIM_TRIAL_SEEDS || 6);
const D = prepareData(simDefaultData());
const DEFS = scenarioDefs();
const IDS = ["firstVetVisit", "fireworks", "carTravel", "groomingHandling", "visitorsChildren", "leftAlone", "parkRecall", "teething", "crateNight", "rainyDay"];
const isPhone = (o) => o.isPhoneVet || /^phone/.test(o.id);
const PUNISH = new Set(["tellOff", "pushAway"]);
const punishes = (o) => (o.effects || []).some((e) => e.op === "action" && PUNISH.has(e.action.type));

/* The careful carer's routine with the worst choice on the scenario's own cards; it stays out once it has left. */
function poorPolicy() {
  const c = carerPolicy();
  return { id: "poor", tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => (sim.D.cardScenario[card] ? worstOption(sim, card) : c.decide(sim, card)) };
}
/* Any option at all, chosen by a seeded generator, with the carer's or the neglectful routine. */
function randomPolicy(seed, base) {
  let x = (seed * 2654435761) >>> 0;
  const next = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
  return { id: "random", tick: base.tick, decide: (sim, card) => { const os = sim.D.cards[card].card.options; return os[Math.floor(next() * os.length)].id; } };
}
const play = (id, seed, policy) => { const sim = startScenario({ id, seed }); const r = runScenario(sim, policy, { stopOnCard: false }); return { sim, r }; };

test("the ten scenarios are all there, each with beats, an outcome, carry-forward effects and notes for the behaviourist", () => {
  assert.deepEqual(DEFS.map((d) => d.id), IDS);
  const lessons = new Set(Object.keys(simDefaultData().events.lessonMap));
  for (const def of DEFS) {
    assert.ok(def.title && def.body && def.text && def.debrief, def.id + " wording");
    assert.ok(lessons.has(def.lesson), def.id + " lesson " + def.lesson);
    assert.ok(def.outcome.length >= 2, def.id + " outcome");
    assert.ok(def.outcome.some((m) => m.kind === "carry" && D.carry[m.key]), def.id + " has a carry-forward outcome");
    assert.ok(def.assumptions.length >= 2 && def.assumptions.every((a) => a.tag === "GA" && a.note), def.id + " assumptions");
    assert.ok(def.beatIds.length >= 2, def.id + " has at least two beats");
    assert.ok(def.beats.some((b) => b.when || b.ref), def.id + " appears in the full game by itself");
    for (const id of def.beatIds) {
      const card = D.cards[id];
      assert.ok(card, def.id + " beat " + id);
      const os = card.card.options;
      assert.ok(os.some((o) => o.grade === "best"), id + " has a best option");
      if (!card.scenario) continue; // an existing card the scenario builds on
      assert.ok(os.some((o) => o.grade === "poor" || o.grade === "harmful"), id + " has a poor option");
      for (const o of os) {
        assert.ok(o.why && o.why.length > 20, id + "." + o.id + " has a why");
        assert.ok(lessons.has(o.lesson), id + "." + o.id + " lesson " + o.lesson);
        if (isPhone(o)) assert.ok(o.grade === "best" || o.grade === "good", "phoning the vet is never graded down");
        if (punishes(o)) assert.ok(o.grade === "poor" || o.grade === "harmful", id + "." + o.id + ": punishment never works");
      }
      assert.ok(os.filter((o) => o.onExpire).length <= 1, id + " has one option on expiry at most");
    }
  }
  for (const c of D.carryList) assert.ok(c.label && c.debrief && lessons.has(c.lesson) && c.note, "carry " + c.id);
});

test(`good handling beats poor handling on each scenario's own outcome, and leaves nothing for later (${N} seeds)`, () => {
  const rows = {};
  for (const id of IDS) {
    const def = D.scenarios[id], [primary, ...rest] = def.outcome;
    const restWins = rest.map(() => []), restGood = rest.map(() => []), restPoor = rest.map(() => []);
    for (const seed of seeds(N)) {
      const g = play(id, seed, carerPolicy()), p = play(id, seed, poorPolicy());
      const mg = scenarioMeasures(g.sim), mp = scenarioMeasures(p.sim);
      const better = primary.better === "lower" ? mg[0].value < mp[0].value : mg[0].value > mp[0].value;
      assert.ok(better, `${id} seed ${seed}: ${primary.kind} ${primary.key} ${mg[0].value} vs ${mp[0].value}`);
      rest.forEach((m, i) => { restWins[i].push(asGoodAs(m, mg[i + 1].value, mp[i + 1].value)); restGood[i].push(mg[i + 1].value); restPoor[i].push(mp[i + 1].value); });
      /* Carry-forward: the poor run shows it, the careful carer's does not. */
      assert.ok(carryShown(p.sim).length >= 1, `${id} seed ${seed}: poor handling leaves a carry-forward effect`);
      assert.equal(carryShown(g.sim).length, 0, `${id} seed ${seed}: the careful carer leaves none`);
    }
    rows[id] = rest.map((m, i) => ({ key: m.key, noWorse: share(restWins[i], (x) => x), good: mean(restGood[i]), poor: mean(restPoor[i]) }));
    rest.forEach((m, i) => {
      assert.ok(share(restWins[i], (x) => x) >= 0.75, `${id}: ${m.key} no worse in at least 75% of seeds (${share(restWins[i], (x) => x)})`);
      const gm = mean(restGood[i]), pm = mean(restPoor[i]);
      assert.ok(m.better === "lower" ? gm < pm : gm > pm, `${id}: ${m.key} better on average (${gm} vs ${pm})`);
    });
  }
  report("scenarios-good-vs-poor", { seeds: N, rows });
});

test(`the careful carer handles every scenario well: best choices, "as good", finished in time (${N} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(Math.min(N, 20))) {
    const g = play(id, seed, carerPolicy());
    assert.equal(g.r.stoppedBy, "finished", `${id} seed ${seed}`);
    const rep = scenarioReport(g.sim);
    assert.ok(rep.choices.length >= D.scenarios[id].beatIds.length, `${id}: every beat was shown`);
    assert.ok(rep.choices.every((c) => c.careful), `${id} seed ${seed}: ${JSON.stringify(rep.choices.map((c) => c.option + ":" + c.grade))}`);
    assert.ok(rep.asGood, `${id} seed ${seed}: as good as itself`);
    assert.equal(rep.carry.length, 0);
    const p = play(id, seed, poorPolicy());
    const rp = scenarioReport(p.sim);
    assert.equal(rp.asGood, false, `${id}: poor handling is not "as good"`);
    assert.ok(rp.carry.length >= 1 && rp.carry.every((c) => c.label && c.debrief && c.lesson));
    assert.ok(rp.choices.filter((c) => !c.careful).every((c) => c.why && c.lesson), "every poor choice explains why, with its lesson");
  }
});

test(`no scenario can hold the day up: any choices, either routine, it finishes and the state stays sound (${N} seeds)`, () => {
  let minutes = [];
  for (const id of IDS) for (const seed of seeds(N)) {
    const base = seed % 2 ? carerPolicy() : neglectPolicy();
    const sim = startScenario({ id, seed });
    let bad = null;
    const pol = randomPolicy(seed, base);
    const r = runScenario(sim, { tick(s2, o) { const p = s2.invariants(); if (p.length && !bad) bad = s2.s.t + ": " + p.join(", "); return pol.tick(s2, o); }, decide: pol.decide }, { stopOnCard: false });
    assert.equal(bad, null, `${id} seed ${seed}: ${bad}`);
    assert.equal(r.stoppedBy, "finished", `${id} seed ${seed}: ${r.stoppedBy} after ${r.minutes} minutes`);
    assert.ok(scenarioFinished(sim));
    minutes.push(r.minutes);
  }
  report("scenarios-length", { seeds: N, meanMinutes: mean(minutes), maxMinutes: Math.max(...minutes) });
  assert.ok(Math.max(...minutes) <= 2880);
});

test(`"Phone the vet" is there on every scenario card, and costs nothing (${Math.min(N, 10)} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(Math.min(N, 10))) {
    const sim = startScenario({ id, seed });
    for (;;) {
      const r = runScenario(sim, carerPolicy(), { stopOnCard: true });
      if (r.stoppedBy !== "decision") break;
      assert.ok(availableActions(sim).includes("phoneVet"), `${id}: phone the vet available on ${sim.s.events.pending.card}`);
      const card = sim.s.events.pending.card;
      const r2 = sim.act({ type: "phoneVet" });
      assert.ok(r2.ok);
      if (sim.s.events.pending && sim.s.events.pending.card === card) sim.act({ type: "decide", option: carerPolicy().decide(sim, card) });
    }
    const rep = scenarioReport(sim);
    assert.ok(rep.choices.every((c) => c.careful), `${id}: phoning the vet is never marked down`);
  }
});

test(`crying in the crate at night: comfort is best, and leaving it to cry leaves crate worry (${N} seeds)`, () => {
  const cry = D.cards.crateCry.card.options;
  const best = cry.filter((o) => o.grade === "best");
  assert.ok(best.length && best.every((o) => o.effects.some((e) => e.op === "action" && e.action.type === "comfort")), "distress at night means comfort");
  assert.ok(cry.find((o) => o.id === "ignore").grade !== "best" && cry.find((o) => o.id === "tellOff").grade === "harmful");
  for (const seed of seeds(Math.min(N, 20))) {
    const sim = startScenario({ id: "crateNight", seed });
    let r;
    while ((r = runScenario(sim, carerPolicy())).stoppedBy === "decision") {
      const card = sim.s.events.pending.card;
      if (card === "crateCry") assert.ok(sim.s.night && sim.s.nightAwake, "the crying card comes while it is awake in the night");
      sim.act({ type: "decide", option: card === "crateCry" ? "ignore" : carerPolicy().decide(sim, card) });
    }
    assert.ok(sim.s.carry.crateWorry > 0);
  }
});

test(`fireworks are shown gently: worry stops at a tucked tail, whatever the player chooses (${N} seeds)`, () => {
  const R = D.scenarioRules;
  let maxRung = 0, maxPeak = 0;
  for (const seed of seeds(N)) for (const pol of [carerPolicy(), poorPolicy(), randomPolicy(seed, neglectPolicy())]) {
    const sim = startScenario({ id: "fireworks", seed });
    runScenario(sim, { tick(s2, o) { if (s2.s.scen.gentleUntil > s2.s.t) maxRung = Math.max(maxRung, s2.rt.ladder.shown || 0); return pol.tick(s2, o); }, decide: pol.decide }, { stopOnCard: false });
    for (const e of sim.s.log) if (e.type === "exposure" && e.category === "fireworksThunder") maxPeak = Math.max(maxPeak, e.peak || 0);
  }
  report("fireworks-gentle", { seeds: N, maxRung, maxPeak, cap: R.gentleMaxRung, peakCap: R.gentleMaxPeak });
  assert.ok(maxRung <= R.gentleMaxRung, `ladder rung ${maxRung}`);
  assert.ok(maxPeak <= R.gentleMaxPeak, `exposure peak ${maxPeak}`);
});

test(`in the full game the scenarios come up by themselves; the careful carer passes and neglect carries effects forward (${TRIALS} seeds)`, () => {
  const met = {};
  for (const seed of seeds(TRIALS, 1000)) {
    const g = runQuickTrial({ seed }, carerPolicy()), sg = scoreTrial(g);
    for (const k of Object.keys(g.s.scen.met)) met[k] = (met[k] || 0) + 1;
    assert.equal(sg.grades.decisions, "asGood", `seed ${seed}`);
    assert.ok(sg.days.every((d) => d.band !== "growing"), `seed ${seed}: ${JSON.stringify(sg.days)}`);
    assert.equal(carryShown(g).length, 0, `seed ${seed}: the careful carer leaves nothing for later`);
    const b = runQuickTrial({ seed }, neglectPolicy());
    assert.ok(carryShown(b).length >= 5, `seed ${seed}: neglect leaves carry-forward effects (${carryShown(b).map((c) => c.id)})`);
  }
  report("scenarios-in-trial", { seeds: TRIALS, met });
  for (const id of IDS) assert.equal(met[id], TRIALS, `${id} came up in every quick trial`);
});

test("carry-forward effects change later behaviour: a puppy with noise sensitivity worries more at the next bangs", () => {
  const peaks = [];
  for (const seed of seeds(Math.min(N, 20))) {
    const a = startScenario({ id: "fireworks", seed }), b = startScenario({ id: "fireworks", seed });
    b.s.carry.noiseSensitivity = 1;
    const ra = a.act({ type: "expose", category: "doorbell", intensity: 2, minutes: 5 }), rb = b.act({ type: "expose", category: "doorbell", intensity: 2, minutes: 5 });
    peaks.push([ra.result.peak, rb.result.peak]);
  }
  assert.ok(peaks.every(([x, y]) => y > x), JSON.stringify(peaks.slice(0, 3)));
});
