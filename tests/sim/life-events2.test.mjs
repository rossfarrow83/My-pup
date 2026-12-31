/* Three more life events (lifeEvents2 flag, with lifeEvents; docs/life-events.md): moving house, a toddler visiting and a
   first trip in the car, laid onto the puppy simulation's data after the first five (features/lifeevents/pack2.js).
   Checks, as tests/sim/life-events.test.mjs does for the first five: the content follows the simulation's rules (tags,
   sources, review fields, all draft and held for the vet and behaviourist review, graded options with a why and a lesson,
   kind wording, no invented prices); each event is deterministic, good handling beats poor handling on its own outcome,
   and the careful carer handles each one well and leaves nothing for later over many seeds; they come up by themselves
   in a quick trial from the same seeded pool (one life event at most per later key day), the careful carer still passes;
   and with the flag off (no second pack, or no first pack) nothing changes: the same seeded results.
   SIM_LIFE_SEEDS sets the seeds for the sweeps (default 40); the careful carer's sweep uses SIM_SEEDS (default 200). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { seeds, SEEDS, mean, report, carerPolicy, neglectPolicy, deserialize } from "./helpers.mjs";
import { SIM_DATA } from "../../www/js/app/features/sim/defaults.generated.js";
import { prepareData } from "../../www/js/app/features/sim/data.js";
import { startScenario, runScenario, scenarioMeasures, scenarioReport, scenarioFinished, carryShown, worstOption, asGoodAs } from "../../www/js/app/features/sim/scenarios.js";
import { runQuickTrial, scoreTrial } from "../../www/js/app/features/sim/scoring.js";
import { withLifeEvents, LIFE_IDS, LIFE_CARDS, addLifeIds } from "../../www/js/app/features/lifeevents/pack.js";
import { LIFE_EVENTS_2, LIFE2_IDS, LIFE2_CARDS, life2Pack, withMoreLifeEvents, hasLifePool } from "../../www/js/app/features/lifeevents/pack2.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const N = Number(process.env.SIM_LIFE_SEEDS || Math.min(40, Number(process.env.SIM_SEEDS || 40)));
const TRIALS = Math.max(3, Math.min(8, Math.round(N / 5)));
const RAW1 = withLifeEvents(SIM_DATA);
const RAW = withMoreLifeEvents(RAW1);
const D = prepareData(RAW);
const D1 = prepareData(RAW1);
const IDS = ["newHome", "toddlerVisit", "firstCarTrip"];
const ALL = LIFE_IDS.concat(IDS);
const isPhone = (o) => o.isPhoneVet || /^phone/.test(o.id);
const PUNISH = new Set(["tellOff", "pushAway"]);
const punishes = (o) => (o.effects || []).some((e) => e.op === "action" && PUNISH.has(e.action.type));
const walk = (node, fn, path = "") => {
  if (Array.isArray(node)) node.forEach((x, i) => walk(x, fn, path + "[" + i + "]"));
  else if (node && typeof node === "object") { fn(node, path); for (const [k, v] of Object.entries(node)) walk(v, fn, path + "." + k); }
};
function poorPolicy() {
  const c = carerPolicy();
  return { id: "poor", tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => (LIFE2_CARDS.has(card) ? worstOption(sim, card) : c.decide(sim, card)) };
}
function randomPolicy(seed, base) {
  let x = (seed * 2654435761) >>> 0;
  const next = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
  return { id: "random", tick: base.tick, decide: (sim, card) => { const os = sim.D.cards[card].card.options; return os[Math.floor(next() * os.length)].id; } };
}
const play = (id, seed, policy) => { const sim = startScenario({ id, seed, data: RAW }); const r = runScenario(sim, policy, { stopOnCard: false }); return { sim, r }; };

/* ---------- Content ---------- */
test("the second pack follows the simulation's content rules, and everything in it is a draft held for review", () => {
  const json = JSON.parse(readFileSync(root + "www/content/en/lifeevents/scenarios2.json", "utf8"));
  assert.deepEqual(json, JSON.parse(JSON.stringify(LIFE_EVENTS_2, (k, v) => (k === "beatIds" ? undefined : v))), "the bundle holds the JSON");
  assert.equal(json.type, "sim-life-events");
  assert.ok(Number.isInteger(json.version) && /HOLD-FOR-REVIEW/.test(json.about), "marked HOLD-FOR-REVIEW");
  assert.deepEqual(json.items.map((x) => x.id), IDS);
  assert.deepEqual(LIFE2_IDS, IDS);
  assert.ok(!json.pools, "it uses the first pack's pool and defines none of its own");
  const sources = new Set(SIM_DATA.sources.items.map((s) => s.id));
  walk(json, (o, p) => {
    if ("id" in o) {
      assert.equal(o.status, "draft", p + " is a draft until the vet and behaviourist review");
      assert.equal(o.reviewer, "", p + " reviewer");
      assert.equal(o.reviewedAt, "", p + " reviewedAt");
    }
    if ("tag" in o) {
      assert.ok(["S", "RT", "GA"].includes(o.tag), p + " tag");
      for (const id of o.sourceIds) assert.ok(sources.has(id), `${p} cites unknown source ${id}`);
      if (o.tag !== "GA") assert.ok(o.sourceIds.length, p + " cites a source");
    }
  });
  for (const id of LIFE2_CARDS) assert.ok(!D1.cards[id], id + " is new");
  for (const id of IDS) assert.ok(!D1.scenarios[id], id + " is not in the first pack or scenarios.json");
});

test("the bundles (data.generated.js, data2.generated.js) are up to date", () => {
  execFileSync(process.execPath, [root + "tools/lifeevents-bundle-data.mjs", "--check"], { cwd: root });
});

test("each new life event: a planned choice, then a card of 2 to 4 graded options with a why and a lesson; 'What we learned'; questions for the reviewers", () => {
  const lessons = new Set(Object.keys(SIM_DATA.events.lessonMap));
  for (const id of IDS) {
    const def = D.scenarios[id];
    assert.ok(def.lifeEvent && def.title && def.body && def.text && def.debrief && def.debrief.length > 40, id + " wording");
    assert.ok(lessons.has(def.lesson), id + " lesson");
    assert.ok(def.outcome.length >= 1 && def.outcome.every((m) => m.better), id + " outcome");
    assert.ok(def.assumptions.length >= 2 && def.assumptions.every((a) => a.tag === "GA" && a.note && a.ask), id + " assumptions, each with a question");
    assert.equal(def.beats.length, 2, id + ": a plan, then what follows");
    assert.equal(def.beats.filter((b) => b.when).length, 1, id + " comes up by itself once");
    const first = def.beats[0];
    assert.ok(first.when.pool === "lifeEvents" && [2, 3].includes(first.when.keyDay), id + " is in the life events' pool on a later key day");
    for (const b of def.beats) {
      const os = b.card.options;
      assert.ok(os.length >= 2 && os.length <= 4, b.id + " has 2 to 4 options");
      assert.equal(os.filter((o) => o.grade === "best").length, 1, b.id + " has one best option");
      assert.ok(os.some((o) => o.grade === "poor" || o.grade === "harmful"), b.id + " has a poor option");
      assert.equal(os.filter((o) => o.onExpire).length, 1, b.id + " has one option on expiry");
      for (const o of os) {
        assert.ok(["best", "good", "poor", "harmful"].includes(o.grade), b.id + "." + o.id + " grade");
        assert.ok(o.why && o.why.length > 30, b.id + "." + o.id + " why");
        assert.ok(lessons.has(o.lesson), b.id + "." + o.id + " lesson " + o.lesson);
        assert.ok(o.costs && o.costs.money === 0, b.id + "." + o.id + ": no prices are invented");
        if (isPhone(o)) assert.ok(o.grade === "best" || o.grade === "good");
        if (punishes(o)) assert.equal(o.grade, "harmful", b.id + "." + o.id + ": punishment is graded harmful");
      }
    }
  }
  /* The car: safe restraint is part of the best and good answers, a lap or loose is not; the toddler: never alone together. */
  assert.ok(/restrain/.test(D.scenarios.firstCarTrip.text) && /never leave it alone in a parked car/.test(D.scenarios.firstCarTrip.text));
  assert.ok(/never leave a puppy and a young child together/i.test(D.scenarios.toddlerVisit.text));
});

test("kind and cautious wording: no death, injury or blood; no doses, laws, prices, statistics or brands", () => {
  const text = [];
  walk(LIFE_EVENTS_2, (o) => { for (const k of ["title", "body", "text", "debrief", "label", "why"]) if (typeof o[k] === "string") text.push(o[k]); });
  const all = text.join("\n").toLowerCase();
  for (const word of ["die", "dies", "died", "dying", "death", "dead", "injured", "injury", "injuries", "bleeding", "wound", "euthanasia", "put down", "broken bone", "limping", "blood", "crash", "killed"]) {
    assert.ok(!new RegExp("\\b" + word + "\\b").test(all), "no '" + word + "'");
  }
  assert.ok(!/\b\d+\s*(mg|ml|tablets?|pills?|g)\b/.test(all), "no doses");
  assert.ok(!/£|€|\$|\bper ?cent\b|%/.test(all), "no prices or percentages");
  assert.ok(!/\b(law|legal|illegal|fine[ds]?|regulations?|act of)\b/.test(all), "no claims about the law");
  assert.ok(!/\d/.test(all.replace(/\bs\d+\b/g, "")), "no numbers in the wording but the source ids");
});

/* ---------- Flag off ---------- */
test("flag off: without the second pack, or without the first, the data and every seed are exactly as before", () => {
  for (const id of IDS) assert.ok(!D1.scenarios[id]);
  assert.equal(hasLifePool(SIM_DATA), false);
  assert.equal(withMoreLifeEvents(SIM_DATA), SIM_DATA, "no first pack: nothing is added (they would never be picked)");
  assert.equal(hasLifePool(RAW1), true);
  for (const seed of seeds(3)) {
    /* lifeEvents on, lifeEvents2 off: the first pack alone, as tests/sim/life-events.test.mjs plays it */
    const a = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW1 }, carerPolicy());
    assert.ok(!a.s.decisions.some((d) => LIFE2_CARDS.has(d.card)), "no new life event card without the second pack");
    /* lifeEvents off, lifeEvents2 on: the puppy's own data, unchanged */
    const b = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: withMoreLifeEvents(SIM_DATA) }, carerPolicy());
    const c = runQuickTrial({ seed, difficulty: "realistic", breed: "lab" }, carerPolicy());
    assert.equal(b.hash(), c.hash(), "seed " + seed);
  }
  assert.equal(SIM_DATA.scenarios.items.length, 10, "SIM_DATA is not changed");
  assert.equal(RAW1.scenarios.items.length, 15, "the first pack's data is not changed");
});

test("flag switched off mid-trial: a save with a new life event's card open loads without it and plays on", () => {
  let sim = null;
  for (const seed of seeds(30)) {
    const s = startScenario({ id: IDS[seed % 3], seed, data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: true });
    if (s.s.events.pending && LIFE2_CARDS.has(s.s.events.pending.card)) { sim = s; break; }
  }
  assert.ok(sim, "a new life event's card came up");
  const back = deserialize(sim.serialize(), { data: RAW1 });
  assert.equal(back.s.events.pending, null, "the unknown card is dropped");
  assert.deepEqual(back.invariants(), []);
});

/* ---------- Each event ---------- */
test("each new life event is deterministic: same seed and choices, same result; saving mid-event changes nothing", () => {
  for (const id of IDS) for (const seed of seeds(3)) {
    assert.equal(play(id, seed, carerPolicy()).sim.hash(), play(id, seed, carerPolicy()).sim.hash(), id + " seed " + seed);
    assert.equal(play(id, seed, poorPolicy()).sim.hash(), play(id, seed, poorPolicy()).sim.hash(), id + " poor seed " + seed);
    const s = startScenario({ id, seed, data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: true });
    const re = deserialize(s.serialize(), { data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: false }); runScenario(re, carerPolicy(), { stopOnCard: false });
    assert.equal(re.hash(), s.hash(), id + ": save and load mid-event");
  }
});

test(`the careful carer never fails a new life event: finished, every choice careful, as good, nothing left for later (${SEEDS} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(SEEDS)) {
    const g = play(id, seed, carerPolicy());
    assert.equal(g.r.stoppedBy, "finished", `${id} seed ${seed}`);
    const rep = scenarioReport(g.sim);
    assert.ok(rep.choices.length >= 2 && rep.choices.every((c) => c.careful), `${id} seed ${seed}: careful choices`);
    assert.ok(rep.asGood, `${id} seed ${seed}: as good as a careful carer`);
    assert.equal(carryShown(g.sim).length, 0, `${id} seed ${seed}: nothing left for later`);
    assert.deepEqual(g.sim.invariants(), []);
  }
});

test(`good handling beats poor handling on each new life event's own outcome, and poor handling leaves something for later (${N} seeds)`, () => {
  const rows = {};
  for (const id of IDS) {
    const def = D.scenarios[id], [primary, ...rest] = def.outcome;
    const restWins = rest.map(() => []), good = rest.map(() => []), poor = rest.map(() => []);
    for (const seed of seeds(N)) {
      const g = play(id, seed, carerPolicy()), p = play(id, seed, poorPolicy());
      const mg = scenarioMeasures(g.sim), mp = scenarioMeasures(p.sim);
      assert.ok(primary.better === "lower" ? mg[0].value < mp[0].value : mg[0].value > mp[0].value, `${id} seed ${seed}: ${primary.key} ${mg[0].value} vs ${mp[0].value}`);
      rest.forEach((m, i) => { restWins[i].push(asGoodAs(m, mg[i + 1].value, mp[i + 1].value)); good[i].push(mg[i + 1].value); poor[i].push(mp[i + 1].value); });
      assert.ok(carryShown(p.sim).length >= 1, `${id} seed ${seed}: poor handling leaves a carry-forward effect`);
      const rp = scenarioReport(p.sim);
      assert.equal(rp.asGood, false, id + ": poor handling is not as good");
      assert.ok(rp.choices.filter((c) => !c.careful).every((c) => c.why && c.lesson), "every poor choice explains why, with its lesson");
    }
    rows[id] = rest.map((m, i) => ({ key: m.key, noWorse: restWins[i].filter(Boolean).length / restWins[i].length, good: mean(good[i]), poor: mean(poor[i]) }));
    rest.forEach((m, i) => {
      assert.ok(rows[id][i].noWorse >= 0.75, `${id}: ${m.kind} no worse in at least 75% of seeds (${rows[id][i].noWorse})`);
      assert.ok(m.better === "lower" ? rows[id][i].good < rows[id][i].poor : rows[id][i].good > rows[id][i].poor, `${id}: ${m.kind} better on average`);
    });
  }
  report("life-events2-good-vs-poor", { seeds: N, rows });
});

test(`no new life event can hold the day up: any choices, either routine, it finishes and the state stays sound (${N} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(N)) {
    const pol = randomPolicy(seed, seed % 2 ? carerPolicy() : neglectPolicy());
    const sim = startScenario({ id, seed, data: RAW });
    let bad = null;
    const r = runScenario(sim, { tick(s2, o) { const p = s2.invariants(); if (p.length && !bad) bad = s2.s.t + ": " + p.join(", "); return pol.tick(s2, o); }, decide: pol.decide }, { stopOnCard: false });
    assert.equal(bad, null, `${id} seed ${seed}: ${bad}`);
    assert.equal(r.stoppedBy, "finished", `${id} seed ${seed}`);
    assert.ok(scenarioFinished(sim));
  }
});

test("the consequences go through the model: the car trip's exposure and sickness card, the toddler's visit, the first night", () => {
  const pick = (map) => { const c = carerPolicy(); return { tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => map[card] || c.decide(sim, card) }; };
  for (const seed of seeds(Math.min(N, 10))) {
    const loose = play("firstCarTrip", seed, pick({ leCarPlan: "looseMeal" })).sim;
    assert.ok(loose.s.decisions.some((d) => d.card === "carSickOnce"), "the existing 'Sick in the car' card follows");
    assert.ok(loose.s.health.conditions.every((c) => c.resolvedAt != null), "and it is resolved kindly");
    const careful = play("firstCarTrip", seed, carerPolicy()).sim;
    assert.ok(careful.s.social.car.conf > loose.s.social.car.conf, "practice first leaves it more at ease in the car");
    const toddler = play("toddlerVisit", seed, pick({ leToddlerPlan: "floorPlay" })).sim;
    assert.ok(toddler.s.log.some((e) => e.type === "card" && e.card === "leToddlerChew"));
    assert.ok(toddler.s.carry.childWariness > 0);
    const night = play("newHome", seed, pick({ leMoveNight: "newPlace" })).sim;
    assert.ok(night.s.carry.crateWorry > 0);
  }
});

/* ---------- In the trial ---------- */
test(`in a quick trial with both packs, one life event at most per later key day comes up from all eight, none is skipped, and the careful carer still passes (${TRIALS} seeds)`, () => {
  const met = {};
  for (const seed of seeds(Math.max(TRIALS, 8))) {
    const a = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW }, carerPolicy());
    const b = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW }, carerPolicy());
    assert.equal(a.hash(), b.hash(), "seeded: same events, same results");
    const ids = ALL.filter((id) => a.s.scen.met[id] != null);
    assert.equal(ids.length, 2, `seed ${seed}: two life events (${ids})`);
    for (const id of ids) met[id] = (met[id] || 0) + 1;
    const cards = new Set([...LIFE_CARDS, ...LIFE2_CARDS]);
    assert.ok(!a.s.log.some((e) => e.type === "milestoneSkipped" && cards.has(e.id)), "none skipped");
    const r = scoreTrial(a);
    assert.ok(Object.values(r.grades).every((g) => g === "asGood"), `seed ${seed}: ${JSON.stringify(r.grades)}`);
    assert.deepEqual(a.invariants(), []);
  }
  assert.ok(IDS.some((id) => met[id]), "the new ones come up: " + JSON.stringify(met));
  report("life-events2-in-trials", { met });
});

test("a translation changes only the wording; the ids join the first pack's list after the five", () => {
  const text = { items: [{ id: "newHome", title: "X", beats: [{ id: "leMovePlan", card: { title: "Y", options: [{ id: "friendMinds", label: "Z" }] } }] }] };
  const loc = withMoreLifeEvents(RAW1, text);
  assert.equal(prepareData(loc).scenarios.newHome.title, "X");
  assert.equal(prepareData(loc).cards.leMovePlan.card.options[0].label, "Z");
  assert.equal(life2Pack(text).items[0].beats[0].card.options[0].grade, "best", "grades stay English");
  const s = startScenario({ id: "newHome", seed: 5, data: loc }); runScenario(s, carerPolicy(), { stopOnCard: false });
  assert.equal(play("newHome", 5, carerPolicy()).sim.hash(), s.hash());
  const before = LIFE_IDS.slice();
  addLifeIds(LIFE2_IDS, LIFE2_CARDS); addLifeIds(LIFE2_IDS, LIFE2_CARDS);
  assert.deepEqual(LIFE_IDS, before.concat(IDS), "added once, after the five");
  assert.ok([...LIFE2_CARDS].every((c) => LIFE_CARDS.has(c)));
});
