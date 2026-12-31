/* Life events (lifeEvents flag, docs/life-events.md): a morning at work, a family party, a thunderstorm at night,
   something it should not have eaten and a weekend away, as life scenarios laid onto the puppy simulation's data
   (features/lifeevents/pack.js). Checks: the content follows the simulation's rules (tags, sources, review fields,
   graded options with a why and a lesson, kind wording, "Phone the vet" on the health card, the bundle up to date);
   each event is deterministic, good handling beats poor handling on its own outcome and the careful carer handles each
   one well; they come up by themselves in a quick trial (the director's seeded "lifeEvents" pool), the careful carer
   still passes and poor choices score lower; and with the flag off (no pack) nothing changes: no life event, no pool,
   the same seeded results, and a save made with life events still loads and plays on without them.
   SIM_LIFE_SEEDS sets the seeds (default 40). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { seeds, mean, report, carerPolicy, neglectPolicy, createSim, deserialize, runPolicy } from "./helpers.mjs";
import { SIM_DATA } from "../../www/js/app/features/sim/defaults.generated.js";
import { addScenarioPack, prepareData } from "../../www/js/app/features/sim/data.js";
import { startScenario, runScenario, scenarioMeasures, scenarioReport, scenarioFinished, carryShown, worstOption, asGoodAs } from "../../www/js/app/features/sim/scenarios.js";
import { runQuickTrial, scoreTrial, decisionsPart } from "../../www/js/app/features/sim/scoring.js";
import { availableActions } from "../../www/js/app/features/sim/actions.js";
import { LIFE_EVENTS, LIFE_IDS, LIFE_CARDS, lifePack, withLifeEvents } from "../../www/js/app/features/lifeevents/pack.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const N = Number(process.env.SIM_LIFE_SEEDS || Math.min(40, Number(process.env.SIM_SEEDS || 40)));
const TRIALS = Math.max(3, Math.min(8, Math.round(N / 5)));
const RAW = withLifeEvents(SIM_DATA);
const D = prepareData(RAW);
const D0 = prepareData(SIM_DATA);
const IDS = ["workDay", "familyParty", "stormNight", "sickScare", "weekendAway"];
const STATUSES = ["draft", "in_review", "approved"];
const isPhone = (o) => o.isPhoneVet || /^phone/.test(o.id);
const PUNISH = new Set(["tellOff", "pushAway"]);
const punishes = (o) => (o.effects || []).some((e) => e.op === "action" && PUNISH.has(e.action.type));
const walk = (node, fn, path = "") => {
  if (Array.isArray(node)) node.forEach((x, i) => walk(x, fn, path + "[" + i + "]"));
  else if (node && typeof node === "object") { fn(node, path); for (const [k, v] of Object.entries(node)) walk(v, fn, path + "." + k); }
};

/* The careful carer's routine with the worst choice on a life event's cards (it stays out once it has left). */
function poorPolicy() {
  const c = carerPolicy();
  return { id: "poor", tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => (LIFE_CARDS.has(card) ? worstOption(sim, card) : c.decide(sim, card)) };
}
function randomPolicy(seed, base) {
  let x = (seed * 2654435761) >>> 0;
  const next = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
  return { id: "random", tick: base.tick, decide: (sim, card) => { const os = sim.D.cards[card].card.options; return os[Math.floor(next() * os.length)].id; } };
}
const play = (id, seed, policy) => { const sim = startScenario({ id, seed, data: RAW }); const r = runScenario(sim, policy, { stopOnCard: false }); return { sim, r }; };

/* ---------- Content ---------- */
test("the pack follows the simulation's content rules: ids, review fields, tags and sources that exist", () => {
  const json = JSON.parse(readFileSync(root + "www/content/en/lifeevents/scenarios.json", "utf8"));
  /* (prepareData notes each scenario's beat ids on it, as for the puppy's own scenarios.) */
  assert.deepEqual(json, JSON.parse(JSON.stringify(LIFE_EVENTS, (k, v) => (k === "beatIds" ? undefined : v))), "the bundle holds the JSON");
  assert.equal(json.type, "sim-life-events");
  assert.ok(Number.isInteger(json.version) && json.about.length > 40);
  assert.deepEqual(json.items.map((x) => x.id), IDS);
  assert.deepEqual(LIFE_IDS, IDS);
  const sources = new Set(SIM_DATA.sources.items.map((s) => s.id));
  walk(json, (o, p) => {
    if ("id" in o) {
      assert.ok(STATUSES.includes(o.status), p + " status");
      assert.equal(o.status, "draft", p + " is a draft until the vet and behaviourist review");
      assert.equal(typeof o.reviewer, "string", p + " reviewer");
      assert.equal(typeof o.reviewedAt, "string", p + " reviewedAt");
    }
    if ("tag" in o) {
      assert.ok(["S", "RT", "GA"].includes(o.tag), p + " tag");
      assert.ok(Array.isArray(o.sourceIds), p + " sourceIds");
      for (const id of o.sourceIds) assert.ok(sources.has(id), `${p} cites unknown source ${id}`);
      if (o.tag !== "GA") assert.ok(o.sourceIds.length, p + " cites a source");
    }
  });
  /* No card id clashes with the puppy's own, and no life event is in the puppy's data. */
  for (const id of LIFE_CARDS) assert.ok(!D0.cards[id], id + " is new");
  for (const id of IDS) assert.ok(!D0.scenarios[id], id + " is not in scenarios.json");
});

test("the bundle (features/lifeevents/data.generated.js) is up to date", () => {
  execFileSync(process.execPath, [root + "tools/lifeevents-bundle-data.mjs", "--check"], { cwd: root });
});

test("each life event: a planned choice and a card of 2 to 4 graded options with a why and a lesson, a 'What we learned' line, notes for the reviewers", () => {
  const lessons = new Set(Object.keys(SIM_DATA.events.lessonMap));
  for (const id of IDS) {
    const def = D.scenarios[id];
    assert.ok(def.lifeEvent && def.title && def.body && def.text && def.debrief && def.debrief.length > 40, id + " wording");
    assert.ok(lessons.has(def.lesson), id + " lesson");
    assert.ok(def.outcome.length >= 1 && def.outcome.every((m) => m.better), id + " outcome");
    assert.ok(def.assumptions.length >= 2 && def.assumptions.every((a) => a.tag === "GA" && a.note), id + " assumptions");
    assert.ok(def.beats.length >= 2, id + ": a plan or first card, then what follows");
    assert.equal(def.beats.filter((b) => b.when).length, 1, id + " comes up by itself once");
    const first = def.beats[0];
    assert.ok(first.when && first.when.pool === "lifeEvents" && [2, 3].includes(first.when.keyDay), id + " is in the pool on a later key day");
    for (const b of def.beats) {
      const os = b.card.options;
      assert.ok(os.length >= 2 && os.length <= 4, b.id + " has 2 to 4 options");
      assert.ok(os.some((o) => o.grade === "best"), b.id + " has a best option");
      assert.ok(os.some((o) => o.grade === "poor" || o.grade === "harmful"), b.id + " has a poor option");
      assert.ok(os.filter((o) => o.onExpire).length === 1, b.id + " has one option on expiry");
      for (const o of os) {
        assert.ok(o.why && o.why.length > 30, b.id + "." + o.id + " why");
        assert.ok(lessons.has(o.lesson), b.id + "." + o.id + " lesson " + o.lesson);
        assert.ok(o.costs && o.costs.money === 0, b.id + "." + o.id + ": no prices are invented");
        if (isPhone(o)) assert.ok(o.grade === "best" || o.grade === "good", "phoning the vet is never graded down");
        if (punishes(o)) assert.equal(o.grade, "harmful", b.id + "." + o.id + ": punishment is graded harmful");
      }
    }
  }
  /* The illness scare: "Phone the vet" is the best answer, and the health card is marked as one. */
  const wrap = D.cards.leSickWrapper;
  assert.ok(wrap.health && wrap.card.options.find(isPhone).grade === "best");
  assert.ok(wrap.card.options.every((o) => o.grade === "best" ? isPhone(o) : true), "only phoning the vet is best");
});

test("kind and cautious wording: no death, injury or blood; no doses; health advice says to phone the vet", () => {
  const text = [];
  walk(LIFE_EVENTS, (o) => { for (const k of ["title", "body", "text", "debrief", "label", "why"]) if (typeof o[k] === "string") text.push(o[k]); });
  const all = text.join("\n").toLowerCase();
  for (const word of ["die", "dies", "died", "dying", "death", "dead", "injured", "injury", "bleeding", "wound", "euthanasia", "put down", "broken bone", "limping", "blood"]) {
    assert.ok(!new RegExp("\\b" + word + "\\b").test(all), "no '" + word + "'");
  }
  assert.ok(!/\b\d+\s*(mg|ml|tablets?|pills?|g)\b/.test(all), "no doses or amounts of medicine");
  assert.ok(/phone (the|your) vet/.test(D.scenarios.sickScare.text.toLowerCase()) && /vet/.test(D.scenarios.stormNight.debrief), "the illness scare and the storm say when to talk to the vet");
});

/* ---------- Flag off ---------- */
test("flag off (no pack): the simulation's data has no life event, no pool, and plays exactly as before", () => {
  assert.equal(Object.keys(D0.pools).length, 0);
  for (const id of IDS) assert.ok(!D0.scenarios[id]);
  assert.ok(!D0.milestones.some((m) => m.when && m.when.pool));
  /* An empty pack changes nothing: the hooks are inert without one. */
  const empty = addScenarioPack(SIM_DATA, { items: [], pools: [] });
  for (const seed of seeds(3)) {
    const a = runQuickTrial({ seed, difficulty: "realistic", breed: "lab" }, carerPolicy());
    const b = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: empty }, carerPolicy());
    assert.equal(a.hash(), b.hash(), "seed " + seed);
    assert.ok(!a.s.decisions.some((d) => LIFE_CARDS.has(d.card)), "no life event card without the pack");
  }
  /* SIM_DATA itself is not changed by laying the pack on. */
  assert.equal(SIM_DATA.scenarios.items.length, 10);
  assert.ok(!("pools" in SIM_DATA.scenarios));
});

test("flag switched off mid-trial: a save with a life event card open loads without it and plays on", () => {
  let sim = null;
  for (const seed of seeds(20)) {
    const s = createSim({ seed, ageDays: 70, data: RAW, mode: "keyday" });
    s.s.keyDay = 2; s.s.keyDayStart = 0;
    const live = createSim({ seed, ageDays: 91, data: RAW, mode: "live" });
    for (const c of [s, live]) {
      for (let i = 0; i < 2880 && !(c.s.events.pending && LIFE_CARDS.has(c.s.events.pending.card)); i++) {
        if (c.s.events.pending) c.act({ type: "decide", option: carerPolicy().decide(c, c.s.events.pending.card) });
        else c.step(1);
      }
      if (c.s.events.pending && LIFE_CARDS.has(c.s.events.pending.card)) { sim = c; break; }
    }
    if (sim) break;
  }
  assert.ok(sim, "a life event card came up");
  const saved = sim.serialize();
  const back = deserialize(saved, { data: SIM_DATA });
  assert.equal(back.s.events.pending, null, "the unknown card is dropped");
  assert.equal(back.cardView(), null);
  assert.ok(back.getView());
  runPolicy(back, carerPolicy(), 1440);
  assert.deepEqual(back.invariants(), []);
  /* With the pack still there, the same save keeps its card (nothing dropped). */
  assert.equal(deserialize(saved, { data: RAW }).s.events.pending.card, sim.s.events.pending.card);
});

/* ---------- Each event ---------- */
test(`each life event is deterministic: same seed and choices, same result; saving mid-event changes nothing`, () => {
  for (const id of IDS) for (const seed of seeds(3)) {
    const a = play(id, seed, carerPolicy()).sim, b = play(id, seed, carerPolicy()).sim;
    assert.equal(a.hash(), b.hash(), id + " seed " + seed);
    const p1 = play(id, seed, poorPolicy()).sim, p2 = play(id, seed, poorPolicy()).sim;
    assert.equal(p1.hash(), p2.hash(), id + " poor seed " + seed);
    const s = startScenario({ id, seed, data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: true });
    const re = deserialize(s.serialize(), { data: RAW });
    runScenario(s, carerPolicy(), { stopOnCard: false }); runScenario(re, carerPolicy(), { stopOnCard: false });
    assert.equal(re.hash(), s.hash(), id + ": save and load mid-event");
  }
});

test(`good handling beats poor handling on each life event's own outcome, and only poor handling leaves something for later (${N} seeds)`, () => {
  const rows = {};
  for (const id of IDS) {
    const def = D.scenarios[id], [primary, ...rest] = def.outcome;
    const restWins = rest.map(() => []), good = rest.map(() => []), poor = rest.map(() => []);
    for (const seed of seeds(N)) {
      const g = play(id, seed, carerPolicy()), p = play(id, seed, poorPolicy());
      const mg = scenarioMeasures(g.sim), mp = scenarioMeasures(p.sim);
      const better = primary.better === "lower" ? mg[0].value < mp[0].value : mg[0].value > mp[0].value;
      assert.ok(better, `${id} seed ${seed}: ${primary.kind} ${primary.key} ${mg[0].value} vs ${mp[0].value}`);
      rest.forEach((m, i) => { restWins[i].push(asGoodAs(m, mg[i + 1].value, mp[i + 1].value)); good[i].push(mg[i + 1].value); poor[i].push(mp[i + 1].value); });
      assert.equal(carryShown(g.sim).length, 0, `${id} seed ${seed}: the careful carer leaves nothing for later`);
      if (id === "sickScare") assert.ok(p.sim.s.health.conditions.some((c) => c.id === "ingested"), "the poor choice makes it ill (off-screen, then recovering)");
      else assert.ok(carryShown(p.sim).length >= 1, `${id} seed ${seed}: poor handling leaves a carry-forward effect`);
    }
    rows[id] = rest.map((m, i) => ({ key: m.key, noWorse: restWins[i].filter(Boolean).length / restWins[i].length, good: mean(good[i]), poor: mean(poor[i]) }));
    rest.forEach((m, i) => {
      assert.ok(rows[id][i].noWorse >= 0.75, `${id}: ${m.kind} no worse in at least 75% of seeds (${rows[id][i].noWorse})`);
      assert.ok(m.better === "lower" ? rows[id][i].good < rows[id][i].poor : rows[id][i].good > rows[id][i].poor, `${id}: ${m.kind} better on average`);
    });
  }
  report("life-events-good-vs-poor", { seeds: N, rows });
});

/* The practice room (features/simui/scenarios.js) plays card by card: the carer's routine up to each card, the player's
   answer, then on. With the best answer on every card it must come out "as well as a careful owner" with nothing left
   for later, every time. It did not on about 1 seed in 40 (work day 31, 83, 96...; family party 74, 94...) while the
   room started a new routine at each card, so the browser suite's "work day handled well" failed now and then (its
   seed is random). The room now keeps one routine for the run; this plays it the same way. */
const PRACTICE_SEEDS = 160;
test(`the best answer on every card, played card by card as the practice room does, is as good as the careful carer (${PRACTICE_SEEDS} seeds)`, () => {
  const ui = readFileSync(root + "www/js/app/features/simui/scenarios.js", "utf8");
  assert.match(ui, /runScenario\(R\.sim, R\.policy, \{ stopOnCard: true \}\)/, "the practice room plays on with the run's own routine (SC.run.policy), not a new one each time");
  for (const id of IDS) for (const seed of seeds(PRACTICE_SEEDS)) {
    const sim = startScenario({ id, seed, data: RAW }), policy = carerPolicy();
    let rep = null;
    for (let i = 0; i < 50 && !rep; i++) {
      const r = runScenario(sim, policy, { stopOnCard: true });
      if (r.stoppedBy !== "decision") { rep = scenarioReport(sim); break; }
      const card = sim.s.events.pending.card;
      sim.act({ type: "decide", option: sim.D.cards[card].card.options.find((o) => o.grade === "best").id });
    }
    assert.ok(rep, `${id} seed ${seed}: the scenario ends`);
    assert.ok(rep.asGood, `${id} seed ${seed}: as good as the careful carer ${JSON.stringify(rep.measures.filter((m) => !m.asGood))}`);
    assert.equal(rep.carry.length, 0, `${id} seed ${seed}: nothing left for later`);
  }
});

test(`the careful carer handles each life event well and in time; poor handling is never "as good" (${Math.min(N, 15)} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(Math.min(N, 15))) {
    const g = play(id, seed, carerPolicy());
    assert.equal(g.r.stoppedBy, "finished", `${id} seed ${seed}`);
    const rep = scenarioReport(g.sim);
    assert.ok(rep.choices.length >= D.scenarios[id].beatIds.length, id + ": every beat shown");
    assert.ok(rep.choices.every((c) => c.careful) && rep.asGood && rep.carry.length === 0, `${id} seed ${seed}`);
    const rp = scenarioReport(play(id, seed, poorPolicy()).sim);
    assert.equal(rp.asGood, false, id + ": poor handling is not as good");
    assert.ok(rp.choices.filter((c) => !c.careful).every((c) => c.why && c.lesson), "every poor choice explains why, with its lesson");
  }
});

test(`no life event can hold the day up: any choices, either routine, it finishes and the state stays sound (${N} seeds)`, () => {
  const minutes = [];
  for (const id of IDS) for (const seed of seeds(N)) {
    const base = seed % 2 ? carerPolicy() : neglectPolicy(), pol = randomPolicy(seed, base);
    const sim = startScenario({ id, seed, data: RAW });
    let bad = null;
    const r = runScenario(sim, { tick(s2, o) { const p = s2.invariants(); if (p.length && !bad) bad = s2.s.t + ": " + p.join(", "); return pol.tick(s2, o); }, decide: pol.decide }, { stopOnCard: false });
    assert.equal(bad, null, `${id} seed ${seed}: ${bad}`);
    assert.equal(r.stoppedBy, "finished", `${id} seed ${seed}`);
    assert.ok(scenarioFinished(sim));
    minutes.push(r.minutes);
  }
  report("life-events-length", { seeds: N, meanMinutes: Math.round(mean(minutes)), maxMinutes: Math.max(...minutes) });
});

test(`"Phone the vet" is there on every life event card and is never marked down (${Math.min(N, 8)} seeds)`, () => {
  for (const id of IDS) for (const seed of seeds(Math.min(N, 8))) {
    const sim = startScenario({ id, seed, data: RAW });
    for (;;) {
      const r = runScenario(sim, carerPolicy(), { stopOnCard: true });
      if (r.stoppedBy !== "decision") break;
      const card = sim.s.events.pending.card;
      assert.ok(availableActions(sim).includes("phoneVet"), id + ": phone the vet on " + card);
      assert.ok(sim.act({ type: "phoneVet" }).ok);
      if (sim.s.events.pending && sim.s.events.pending.card === card) sim.act({ type: "decide", option: carerPolicy().decide(sim, card) });
    }
    assert.ok(scenarioReport(sim).choices.every((c) => c.careful), id + ": phoning is never marked down");
  }
});

test("each event's consequences go through the model: left alone, crated, a storm in the night, the illness scare", () => {
  const pick = (map) => { const c = carerPolicy(); return { tick: (sim, o) => (o.away ? [] : c.tick(sim, o)), decide: (sim, card) => map[card] || c.decide(sim, card) }; };
  let worse = 0, n = 0;
  for (const seed of seeds(Math.min(N, 10))) {
    /* A morning crated: the player is away for four hours, and stress peaks far above a morning with company. */
    const crated = play("workDay", seed, pick({ leWorkPlan: "crateAll" })).sim, company = play("workDay", seed, carerPolicy()).sim;
    assert.ok(crated.s.log.some((e) => e.type === "aloneEnded" && e.minutes >= 200), "left for the morning");
    n++; if (crated.s.stats.maxStress > company.s.stats.maxStress) worse++;
    assert.ok(crated.s.carry.crateWorry > 0 && crated.s.carry.separationDistress > 0);
    /* The storm: thunder wakes it in the night, shown gently (the ladder capped) */
    const storm = play("stormNight", seed, carerPolicy()).sim;
    assert.ok(storm.s.log.some((e) => e.type === "card" && e.card === "leStormThunder"));
    assert.ok(storm.s.scen.gentleUntil > 0, "the storm is a gentle scenario");
    /* Waiting and watching may lead to the health card; giving people's medicine always does, and phoning resolves it */
    const med = play("sickScare", seed, pick({ leSickWrapper: "medicine" })).sim;
    assert.ok(med.s.decisions.some((d) => d.card === "ateSomethingToxic"), "the existing 'It ate something' card follows");
    assert.ok(med.s.health.conditions.every((c) => c.resolvedAt != null), "and the vet resolves it kindly");
    assert.ok(med.s.log.some((e) => e.type === "card" && e.card === "ateSomethingToxic"));
  }
  assert.ok(worse / n >= 0.9, `crated stress peaks higher in ${worse} of ${n}`);
});

/* ---------- In the trial ---------- */
test(`in a quick trial, life events come up by themselves (one per later key day, seeded), and the careful carer still passes (${TRIALS} seeds)`, () => {
  const met = {};
  for (const seed of seeds(TRIALS)) {
    const a = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW }, carerPolicy());
    const b = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW }, carerPolicy());
    assert.equal(a.hash(), b.hash(), "seeded: same events, same results");
    const ids = IDS.filter((id) => a.s.scen.met[id] != null);
    assert.equal(ids.length, 2, `seed ${seed}: two life events (${ids})`);
    assert.equal(ids.filter((id) => D.scenarios[id].beats[0].when.keyDay === 2).length, 1, "one on key day 2");
    for (const id of ids) met[id] = (met[id] || 0) + 1;
    assert.ok(!a.s.log.some((e) => e.type === "milestoneSkipped" && LIFE_CARDS.has(e.id)), "none skipped");
    const r = scoreTrial(a);
    assert.ok(Object.values(r.grades).every((g) => g === "asGood"), `seed ${seed}: ${JSON.stringify(r.grades)}`);
    assert.deepEqual(a.invariants(), []);
  }
  assert.ok(Object.keys(met).length >= 3, "different seeds meet different life events: " + JSON.stringify(met));
  report("life-events-in-trials", { trials: TRIALS, met });
});

test("poor choices on life events score lower than careful ones in the trial's decisions part", () => {
  const poor = { id: "poorLife", tick: carerPolicy().tick, decide: (sim, card) => (LIFE_CARDS.has(card) ? worstOption(sim, card) : carerPolicy().decide(sim, card)) };
  for (const seed of seeds(2)) {
    const good = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW }, carerPolicy());
    const bad = runQuickTrial({ seed, difficulty: "realistic", breed: "lab", data: RAW }, poor);
    assert.ok(decisionsPart(bad).score < decisionsPart(good).score, `seed ${seed}: ${decisionsPart(bad).score} < ${decisionsPart(good).score}`);
    assert.ok(bad.s.decisions.some((d) => LIFE_CARDS.has(d.card) && (d.grade === "poor" || d.grade === "harmful")));
  }
});

test("a translation changes only the wording: the same seed plays the same way", () => {
  const text = { items: [{ id: "workDay", title: "X", beats: [{ id: "leWorkPlan", card: { title: "Y", options: [{ id: "familySits", label: "Z" }] } }] }] };
  const loc = withLifeEvents(SIM_DATA, text);
  assert.equal(prepareData(loc).scenarios.workDay.title, "X");
  assert.equal(prepareData(loc).cards.leWorkPlan.card.options[0].label, "Z");
  assert.equal(lifePack(text).items[0].beats[0].card.options[0].grade, "best", "grades stay English");
  assert.equal(play("workDay", 5, carerPolicy()).sim.hash(), (() => { const s = startScenario({ id: "workDay", seed: 5, data: loc }); runScenario(s, carerPolicy(), { stopOnCard: false }); return s.hash(); })());
});
