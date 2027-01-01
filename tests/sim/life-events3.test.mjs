/* Two more life events (lifeEvents3 flag, with lifeEvents; docs/life-events.md): a holiday and a new baby arriving, laid
   onto the puppy simulation's data after the others (features/lifeevents/pack3.js), with or without the second pack.
   Checks, as tests/sim/life-events2.test.mjs does for the three before them: the content follows the simulation's rules
   (tags, sources, review fields, all draft and held for the vet and behaviourist review, graded options with a why and a
   lesson, kind and cautious wording: nothing said as certain about vaccinations, kennels or the law, no invented prices
   or numbers); each event is deterministic, good handling beats poor handling on its own outcome, and the careful carer
   handles each one well and leaves nothing for later over many seeds; every card played card by card as the practice
   room plays it (one carer routine for the run, features/simui/scenarios.js) with the best answer always comes out "as
   well as a careful owner"; they come up by themselves in a quick trial from the same seeded pool (one life event at most
   per later key day), with and without the second pack, and the careful carer still passes; and with the flag off (no
   third pack, or no first pack) nothing changes: the same seeded results.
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
import { LIFE2_IDS, LIFE2_CARDS, withMoreLifeEvents } from "../../www/js/app/features/lifeevents/pack2.js";
import { LIFE_EVENTS_3, LIFE3_IDS, LIFE3_CARDS, life3Pack, withLifeEvents3, hasLifePool } from "../../www/js/app/features/lifeevents/pack3.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const N = Number(process.env.SIM_LIFE_SEEDS || Math.min(40, Number(process.env.SIM_SEEDS || 40)));
const TRIALS = Math.max(3, Math.min(8, Math.round(N / 5)));
const PRACTICE_SEEDS = Number(process.env.SIM_LIFE_SEEDS || 160);
const RAW1 = withLifeEvents(SIM_DATA);
const RAW12 = withMoreLifeEvents(RAW1);
const RAW = withLifeEvents3(RAW1);            /* lifeEvents and lifeEvents3 on, lifeEvents2 off */
const RAW123 = withLifeEvents3(RAW12);        /* all three on */
const D = prepareData(RAW);
const D12 = prepareData(RAW12);
const IDS = ["holiday", "newBaby"];
const isPhone = (o) => o.isPhoneVet || /^phone/.test(o.id);
const PUNISH = new Set(["tellOff", "pushAway"]);
const punishes = (o) => (o.effects || []).some((e) => e.op === "action" && PUNISH.has(e.action.type));
const walk = (node, fn, path = "") => {
  if (Array.isArray(node)) node.forEach((x, i) => walk(x, fn, path + "[" + i + "]"));
  else if (node && typeof node === "object") { fn(node, path); for (const [k, v] of Object.entries(node)) walk(v, fn, path + "." + k); }
};
function poorPolicy() {
  const c = carerPolicy();
  return { id: "poor", tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => (LIFE3_CARDS.has(card) ? worstOption(sim, card) : c.decide(sim, card)) };
}
function randomPolicy(seed, base) {
  let x = (seed * 2654435761) >>> 0;
  const next = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
  return { id: "random", tick: base.tick, decide: (sim, card) => { const os = sim.D.cards[card].card.options; return os[Math.floor(next() * os.length)].id; } };
}
const play = (id, seed, policy, data = RAW) => { const sim = startScenario({ id, seed, data }); const r = runScenario(sim, policy, { stopOnCard: false }); return { sim, r }; };

/* ---------- Content ---------- */
test("the third pack follows the simulation's content rules, and everything in it is a draft held for review", () => {
  const json = JSON.parse(readFileSync(root + "www/content/en/lifeevents/scenarios3.json", "utf8"));
  assert.deepEqual(json, JSON.parse(JSON.stringify(LIFE_EVENTS_3, (k, v) => (k === "beatIds" ? undefined : v))), "the bundle holds the JSON");
  assert.equal(json.type, "sim-life-events");
  assert.ok(Number.isInteger(json.version) && /HOLD-FOR-REVIEW/.test(json.about), "marked HOLD-FOR-REVIEW");
  assert.deepEqual(json.items.map((x) => x.id), IDS);
  assert.deepEqual(LIFE3_IDS, IDS);
  assert.ok(!json.pools && !json.carry, "it uses the first pack's pool and the puppy's own carry-forward effects, and defines none of its own");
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
  const D1 = prepareData(RAW1);
  for (const id of LIFE3_CARDS) assert.ok(!D1.cards[id] && !D12.cards[id], id + " is new");
  for (const id of IDS) assert.ok(!D12.scenarios[id], id + " is not in the first or second pack or scenarios.json");
  /* the translations hold only wording, for every card and option */
  for (const loc of ["de", "cy"]) {
    const tr = JSON.parse(readFileSync(root + `www/content/${loc}/lifeevents/scenarios3.json`, "utf8"));
    assert.deepEqual(tr.items.map((x) => x.id), IDS, loc);
    const d = prepareData(withLifeEvents3(RAW1, tr));
    for (const id of LIFE3_CARDS) for (const o of d.cards[id].card.options) assert.ok(o.label && o.why && o.grade, `${loc} ${id}.${o.id}`);
  }
});

test("the bundles (data.generated.js, data2.generated.js, data3.generated.js) are up to date", () => {
  execFileSync(process.execPath, [root + "tools/lifeevents-bundle-data.mjs", "--check"], { cwd: root });
});

test("each new life event: a plan, then cards of 2 to 4 graded options with a why and a lesson; 'What we learned'; questions for the reviewers", () => {
  const lessons = new Set(Object.keys(SIM_DATA.events.lessonMap));
  for (const id of IDS) {
    const def = D.scenarios[id];
    assert.ok(def.lifeEvent && def.title && def.body && def.text && def.debrief && def.debrief.length > 40, id + " wording");
    assert.ok(lessons.has(def.lesson), id + " lesson");
    assert.ok(def.outcome.length >= 1 && def.outcome.every((m) => m.better), id + " outcome");
    assert.ok(def.assumptions.length >= 2 && def.assumptions.every((a) => a.tag === "GA" && a.note && a.ask), id + " assumptions, each with a question");
    assert.equal(def.beats.length, 3, id + ": a plan, getting ready, then what follows");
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
  /* The holiday: the four kinds of care are offered; what a provider or the vet needs is asked, never stated. */
  const plan = D.cards.leHolidayPlan.card.options.map((o) => o.label).join(" ");
  assert.ok(/take it with you/i.test(plan) && /dog sitter/.test(plan) && /trusted friend or family/.test(plan) && /kennels/.test(plan), "take it, a sitter, a friend or family, kennels");
  const h = D.scenarios.holiday;
  assert.ok(/ask the sitter or kennels what they need/i.test(h.text) && /ask your vet/i.test(h.text), "vaccinations and kennel needs are questions for the provider and the vet");
  /* The baby: never alone together, supervision, a safe space. */
  const b = D.scenarios.newBaby;
  assert.ok(/never leave a dog and a baby alone together, even for a moment/i.test(b.text) && /never leave a dog and a baby alone together/i.test(b.debrief));
  assert.ok(/supervise every moment/i.test(b.text) && /safe space/.test(b.text));
  assert.equal(D.cards.leBabyAlone.card.options.find((o) => o.grade === "best").id, "takeOrGate");
});

test("kind and cautious wording: no death, injury or blood; no doses, laws, prices, statistics, organisations or certainties about vaccinations and kennels", () => {
  const text = [];
  walk(LIFE_EVENTS_3, (o) => { for (const k of ["title", "body", "text", "debrief", "label", "why"]) if (typeof o[k] === "string") text.push(o[k]); });
  const all = text.join("\n").toLowerCase();
  for (const word of ["die", "dies", "died", "dying", "death", "dead", "injured", "injury", "injuries", "bleeding", "wound", "euthanasia", "put down", "broken bone", "limping", "blood", "crash", "killed", "bite", "bites", "bitten", "attack", "sids"]) {
    assert.ok(!new RegExp("\\b" + word + "\\b").test(all), "no '" + word + "'");
  }
  assert.ok(!/\b\d+\s*(mg|ml|tablets?|pills?|g)\b/.test(all), "no doses");
  assert.ok(!/£|€|\$|\bper ?cent\b|%/.test(all), "no prices or percentages");
  assert.ok(!/\b(law|laws|legal|illegal|licen[cs]ed?|licen[cs]ing|fine[ds]?|regulations?|act of|required by|compulsory|mandatory)\b/.test(all), "no claims about the law or licensing");
  assert.ok(!/\b(must be vaccinated|all kennels|every kennel|kennels require|you will need|is required)\b/.test(all), "nothing said as certain about what kennels or sitters require");
  assert.ok(!/\b(guaranteed?|always safe|completely safe|perfectly safe|keeps? (them|it|both) safe)\b/.test(all), "nothing reads as a promise of safety");
  assert.ok(!/\b(rspca|pdsa|dogs trust|blue cross|kennel club|bsava|nhs|rcvs)\b/.test(all), "no organisations named");
  assert.ok(!/\d/.test(all.replace(/\bs\d+\b/g, "")), "no numbers in the wording but the source ids");
  /* vaccinations are only ever something to ask about */
  for (const t of text) if (/vaccination/i.test(t)) assert.ok(/\bask\b|\bcheck\b/i.test(t), "vaccinations come with 'ask' or 'check': " + t);
});

/* ---------- Flag off ---------- */
test("flag off: without the third pack, or without the first, the data and every seed are exactly as before", () => {
  for (const id of IDS) assert.ok(!D12.scenarios[id]);
  assert.equal(hasLifePool(SIM_DATA), false);
  assert.equal(withLifeEvents3(SIM_DATA), SIM_DATA, "no first pack: nothing is added (they would never be picked)");
  assert.equal(hasLifePool(RAW1), true);
  for (const seed of seeds(3)) {
    /* lifeEvents on, lifeEvents3 off (with lifeEvents2 off or on): the packs before it alone, unchanged */
    for (const data of [RAW1, RAW12]) {
      const a = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data }, carerPolicy());
      assert.ok(!a.s.decisions.some((d) => LIFE3_CARDS.has(d.card)), "no new life event card without the third pack");
      const a2 = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: data === RAW1 ? withLifeEvents(SIM_DATA) : withMoreLifeEvents(withLifeEvents(SIM_DATA)) }, carerPolicy());
      assert.equal(a.hash(), a2.hash(), "seed " + seed + ": the same as before");
    }
    /* lifeEvents off, lifeEvents3 on: the puppy's own data, unchanged */
    const b = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: withLifeEvents3(SIM_DATA) }, carerPolicy());
    const c = runQuickTrial({ seed, difficulty: "realistic", breed: "lab" }, carerPolicy());
    assert.equal(b.hash(), c.hash(), "seed " + seed);
  }
  assert.equal(SIM_DATA.scenarios.items.length, 10, "SIM_DATA is not changed");
  assert.equal(RAW1.scenarios.items.length, 15, "the first pack's data is not changed");
  assert.equal(RAW12.scenarios.items.length, 18, "the second pack's data is not changed");
  assert.equal(RAW123.scenarios.items.length, 20, "all three: twenty scenarios");
  assert.deepEqual(RAW123.scenarios.items.slice(-2).map((x) => x.id), IDS, "laid on after the second pack");
});

test("flag switched off mid-trial: a save with a new life event's card open loads without it and plays on", () => {
  let sim = null;
  for (const seed of seeds(30)) {
    const s = startScenario({ id: IDS[seed % 2], seed, data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: true });
    if (s.s.events.pending && LIFE3_CARDS.has(s.s.events.pending.card)) { sim = s; break; }
  }
  assert.ok(sim, "a new life event's card came up");
  const back = deserialize(sim.serialize(), { data: RAW1 });
  assert.equal(back.s.events.pending, null, "the unknown card is dropped");
  assert.deepEqual(back.invariants(), []);
});

/* ---------- Each event ---------- */
test("each new life event is deterministic: same seed and choices, same result; saving mid-event changes nothing; the second pack changes nothing", () => {
  for (const id of IDS) for (const seed of seeds(3)) {
    assert.equal(play(id, seed, carerPolicy()).sim.hash(), play(id, seed, carerPolicy()).sim.hash(), id + " seed " + seed);
    assert.equal(play(id, seed, poorPolicy()).sim.hash(), play(id, seed, poorPolicy()).sim.hash(), id + " poor seed " + seed);
    const s = startScenario({ id, seed, data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: true });
    const re = deserialize(s.serialize(), { data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: false }); runScenario(re, carerPolicy(), { stopOnCard: false });
    assert.equal(re.hash(), s.hash(), id + ": save and load mid-event");
    const w = play(id, seed, carerPolicy(), RAW123).sim;
    assert.deepEqual(scenarioMeasures(w), scenarioMeasures(play(id, seed, carerPolicy()).sim), id + ": the same with the second pack on");
  }
});

test(`the careful carer never fails a new life event: finished, every choice careful, as good, nothing left for later (${SEEDS} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(SEEDS)) {
    const g = play(id, seed, carerPolicy());
    assert.equal(g.r.stoppedBy, "finished", `${id} seed ${seed}`);
    const rep = scenarioReport(g.sim);
    assert.ok(rep.choices.length >= 3 && rep.choices.every((c) => c.careful), `${id} seed ${seed}: careful choices`);
    assert.ok(rep.asGood, `${id} seed ${seed}: as good as a careful carer`);
    assert.equal(carryShown(g.sim).length, 0, `${id} seed ${seed}: nothing left for later`);
    assert.deepEqual(g.sim.invariants(), []);
  }
});

/* The practice room (features/simui/scenarios.js) plays card by card: the carer's routine up to each card, the player's
   answer, then on, with one routine for the whole run (SC.run.policy). With the best answer on every card the player must
   always be told they handled it "as well as a careful owner", with nothing left for later. */
test(`the best answer on every card, played card by card as the practice room does, is always as good as the careful carer (${PRACTICE_SEEDS} seeds)`, () => {
  const ui = readFileSync(root + "www/js/app/features/simui/scenarios.js", "utf8");
  assert.match(ui, /runScenario\(R\.sim, R\.policy, \{ stopOnCard: true \}\)/, "the practice room plays on with the run's own routine (SC.run.policy)");
  for (const data of [RAW, RAW123]) for (const id of IDS) for (const seed of seeds(PRACTICE_SEEDS)) {
    const sim = startScenario({ id, seed, data }), policy = carerPolicy();
    let rep = null, cards = 0;
    for (let i = 0; i < 50 && !rep; i++) {
      const r = runScenario(sim, policy, { stopOnCard: true });
      if (r.stoppedBy !== "decision") { assert.equal(r.stoppedBy, "finished", `${id} seed ${seed}`); rep = scenarioReport(sim); break; }
      const card = sim.s.events.pending.card;
      if (LIFE3_CARDS.has(card)) cards++;
      sim.act({ type: "decide", option: sim.D.cards[card].card.options.find((o) => o.grade === "best").id });
    }
    assert.ok(rep, `${id} seed ${seed}: the scenario ends`);
    assert.equal(cards, 3, `${id} seed ${seed}: every card is played`);
    assert.ok(rep.asGood, `${id} seed ${seed}: as good as the careful carer ${JSON.stringify(rep.measures.filter((m) => !m.asGood))}`);
    assert.equal(rep.carry.length, 0, `${id} seed ${seed}: nothing left for later`);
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
  report("life-events3-good-vs-poor", { seeds: N, rows });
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

test("the consequences go through the model: the sitter's visit, the homecoming, the first meeting, a moment alone together", () => {
  const pick = (map) => { const c = carerPolicy(); return { tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => map[card] || c.decide(sim, card) }; };
  for (const seed of seeds(Math.min(N, 10))) {
    const ready = play("holiday", seed, carerPolicy()).sim;
    assert.ok(ready.s.log.some((e) => e.type === "visitor" && e.category === "calmAdults"), "getting it ready: whoever will look after it visits");
    const late = play("holiday", seed, pick({ leHolidayPlan: "lastMinute", leHolidayReady: "assume" })).sim;
    assert.ok(late.s.carry.separationDistress >= 0.1, "a late plan and no preparation leave being alone harder");
    const fuss = play("holiday", seed, pick({ leHolidayHome: "bigFuss" })).sim;
    assert.ok(fuss.s.carry.restless > 0 && fuss.s.log.some((e) => e.type === "visitor" && e.style === "excited"), "a big fuss and visitors at once leave it unsettled");
    const meet = play("newBaby", seed, carerPolicy()).sim;
    assert.ok(meet.s.log.some((e) => e.type === "card" && e.card === "leBabyAlone"), "the baby: the moment alone follows the first meeting");
    const rush = play("newBaby", seed, pick({ leBabyMeet: "letRush" })).sim;
    assert.ok(rush.s.carry.childWariness > 0);
    const alone = play("newBaby", seed, pick({ leBabyAlone: "quickDash" })).sim;
    assert.ok(alone.s.carry.childWariness > 0);
    assert.ok(!scenarioReport(alone).asGood, "leaving them alone together, even for a moment, is never handled well");
  }
});

/* ---------- In the trial ---------- */
test(`in a quick trial, one life event at most per later key day comes up from the pool, none is skipped, and the careful carer still passes, with and without the second pack (${TRIALS} seeds)`, () => {
  const met = {};
  for (const [data, all] of [[RAW, LIFE_IDS.slice(0, 5).concat(IDS)], [RAW123, LIFE_IDS.slice(0, 5).concat(LIFE2_IDS, IDS)]]) {
    for (const seed of seeds(Math.max(TRIALS, 8))) {
      const a = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data }, carerPolicy());
      const b = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data }, carerPolicy());
      assert.equal(a.hash(), b.hash(), "seeded: same events, same results");
      const ids = all.filter((id) => a.s.scen.met[id] != null);
      assert.equal(ids.length, 2, `seed ${seed}: two life events (${ids})`);
      for (const id of ids) met[id] = (met[id] || 0) + 1;
      const cards = new Set([...LIFE_CARDS, ...LIFE2_CARDS, ...LIFE3_CARDS]);
      assert.ok(!a.s.log.some((e) => e.type === "milestoneSkipped" && cards.has(e.id)), "none skipped");
      for (const id of ids.filter((x) => IDS.includes(x))) assert.ok(a.s.scen.done[id] != null, `seed ${seed}: ${id} is played to its end`);
      const r = scoreTrial(a);
      assert.ok(Object.values(r.grades).every((g) => g === "asGood"), `seed ${seed}: ${JSON.stringify(r.grades)}`);
      assert.deepEqual(a.invariants(), []);
    }
  }
  assert.ok(IDS.some((id) => met[id]), "the new ones come up: " + JSON.stringify(met));
  report("life-events3-in-trials", { met });
});

test("a translation changes only the wording; the ids join the list after the others", () => {
  const text = { items: [{ id: "holiday", title: "X", beats: [{ id: "leHolidayPlan", card: { title: "Y", options: [{ id: "familiar", label: "Z" }] } }] }] };
  const loc = withLifeEvents3(RAW1, text);
  assert.equal(prepareData(loc).scenarios.holiday.title, "X");
  assert.equal(prepareData(loc).cards.leHolidayPlan.card.options[0].label, "Z");
  assert.equal(life3Pack(text).items[0].beats[0].card.options[0].grade, "best", "grades stay English");
  const s = startScenario({ id: "holiday", seed: 5, data: loc }); runScenario(s, carerPolicy(), { stopOnCard: false });
  assert.equal(play("holiday", 5, carerPolicy()).sim.hash(), s.hash());
  const before = LIFE_IDS.slice();
  addLifeIds(LIFE3_IDS, LIFE3_CARDS); addLifeIds(LIFE3_IDS, LIFE3_CARDS);
  assert.deepEqual(LIFE_IDS, before.concat(IDS), "added once, after the others");
  assert.ok([...LIFE3_CARDS].every((c) => LIFE_CARDS.has(c)));
});
