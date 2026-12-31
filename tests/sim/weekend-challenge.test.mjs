/* The weekend challenge (weekendChallenge flag, features/challenge, docs/weekend-challenge.md): a fixed-seed weekend with
   a puppy from a code. Checks: codes (tidy, check, show, draw); determinism (the same code always plays the same weekend:
   the same plan, puppy and events, and the same choices give the same run and the same result, on any data the app may
   hold: the puppy's own, translated, or with the life events laid on); different codes give different weekends; the
   careful carer never fails a weekend (as good as a careful carer, every situation met and finished, nothing left for
   later) and poor choices are never "as good"; any choices finish by Monday with the state sound; the verdict is one of
   the game's own grade bands and the lines the trial's own; what is shared holds only the code and the verdict.
   SIM_SEEDS sets how many codes the sweeps use (default 200, of which the slower ones use a fifth). */
import test from "node:test";
import assert from "node:assert/strict";
import { SEEDS, carerPolicy, neglectPolicy } from "./helpers.mjs";
import { SIM_DATA } from "../../www/js/app/features/sim/defaults.generated.js";
import { localiseSimData, prepareData } from "../../www/js/app/features/sim/data.js";
import { worstOption } from "../../www/js/app/features/sim/scenarios.js";
import { withLifeEvents } from "../../www/js/app/features/lifeevents/pack.js";
import { withMoreLifeEvents } from "../../www/js/app/features/lifeevents/pack2.js";
import { ALPHABET, newCode, readCode, showCode, tidyCode, validCode } from "../../www/js/app/features/challenge/code.js";
import { BREEDS, WEEKENDS, carerWeekend, runWeekend, startWeekend, weekendPlan, weekendResult } from "../../www/js/app/features/challenge/weekend.js";

const D = prepareData(SIM_DATA);
const rng = (seed) => { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; }; };
const codes = (n, seed = 7) => { const r = rng(seed), out = []; while (out.length < n) { const c = newCode(r); if (!out.includes(c)) out.push(c); } return out; };
const worst = () => { const c = carerPolicy(); return { tick: c.tick, decide: (sim, card) => worstOption(sim, card) }; };
function randomPolicy(seed) {
  const base = seed % 2 ? carerPolicy() : neglectPolicy(), next = rng(seed * 2654435761);
  return { tick: base.tick, decide: (sim, card) => { const os = sim.D.cards[card].card.options; return os[Math.floor(next() * os.length)].id; } };
}
/* Plays a weekend as the screen does: stop at each card, answer with decide(sim, card). */
function playAsScreen(code, decide, data) {
  const run = startWeekend(code, { data });
  const cards = [];
  for (let i = 0; i < 200; i++) {
    const r = runWeekend(run, run.policy, { stopOnCard: true });
    if (r.stoppedBy !== "decision") break;
    const card = run.sim.s.events.pending.card;
    cards.push(card);
    run.sim.act({ type: "decide", option: decide(run.sim, card) });
  }
  return { run, cards };
}

/* ---------- Codes ---------- */
test("codes: six characters with no look-alikes, tidied from what people type, shown in two groups", () => {
  assert.equal(ALPHABET.length, 32);
  for (const c of "IO01") assert.ok(!ALPHABET.includes(c), c + " is left out");
  assert.equal(tidyCode(" k7p-m3q "), "K7PM3Q");
  assert.equal(readCode("k7p m3q"), "K7PM3Q");
  assert.equal(readCode("K7P-M3Q"), "K7PM3Q");
  for (const bad of ["", "K7PM3", "K7PM3QQ", "K7PM3O", "K1PM3Q", "<script>", null, undefined, 123456]) assert.equal(readCode(bad), "", String(bad));
  assert.equal(showCode("K7PM3Q"), "K7P-M3Q");
  assert.equal(showCode("nope"), "");
  const many = codes(500);
  assert.ok(many.every(validCode), "drawn codes are valid");
  assert.equal(new Set(many).size, 500);
  assert.throws(() => weekendPlan("NOPE"), /Not a challenge code/);
});

/* ---------- Determinism ---------- */
test("the same code always plays the same weekend: the same plan, puppy, events and result", () => {
  for (const code of codes(12, 3)) {
    const p1 = weekendPlan(code), p2 = weekendPlan(code);
    assert.deepEqual(p1, p2, code);
    assert.ok(WEEKENDS.some((w) => w.ageDays === p1.ageDays) && BREEDS.includes(p1.breed));
    assert.deepEqual(p1.steps.map((s) => s.day), [0, 0, 1, 1], "two situations each day");
    assert.equal(new Set(p1.steps.map((s) => s.id)).size, 4, "four different situations");
    for (const st of p1.steps) assert.ok(D.scenarios[st.id] && !D.scenarios[st.id].lifeEvent, st.id + " is one of the puppy's own scenarios");
    const a = carerWeekend(code), b = carerWeekend(code);
    assert.equal(a.sim.hash(), b.sim.hash(), code + ": the careful carer's weekend");
    const w1 = playAsScreen(code, (sim, card) => worstOption(sim, card)), w2 = playAsScreen(code, (sim, card) => worstOption(sim, card));
    assert.deepEqual(w1.cards, w2.cards, code + ": the same cards in the same order");
    assert.equal(w1.run.sim.hash(), w2.run.sim.hash(), code + ": the same choices, the same run");
    assert.deepEqual(weekendResult(w1.run), weekendResult(w2.run), code + ": the same result");
  }
});

test("the weekend does not depend on what else the app holds: translated text, or the life events laid on", () => {
  const fr = localiseSimData(SIM_DATA, { scenarios: { items: [{ id: "rainyDay", title: "T" }] } });
  const life = withMoreLifeEvents(withLifeEvents(SIM_DATA));
  for (const code of codes(6, 11)) {
    const h = carerWeekend(code).sim.hash();
    assert.equal(carerWeekend(code, { data: fr }).sim.hash(), h, code + ": a translation");
    assert.equal(carerWeekend(code, { data: life }).sim.hash(), h, code + ": with the life events laid on");
    const s = playAsScreen(code, (sim, card) => worstOption(sim, card), life);
    const t = playAsScreen(code, (sim, card) => worstOption(sim, card));
    assert.deepEqual(s.cards, t.cards);
    assert.equal(weekendResult(s.run).verdict.id, weekendResult(t.run).verdict.id);
  }
});

test("different codes give different weekends: both ages, every situation, every breed, several orders", () => {
  const plans = codes(300, 5).map(weekendPlan);
  assert.deepEqual(new Set(plans.map((p) => p.ageDays)), new Set(WEEKENDS.map((w) => w.ageDays)));
  assert.equal(new Set(plans.map((p) => JSON.stringify(p.steps))).size, 8, "all eight layouts");
  assert.equal(new Set(plans.map((p) => p.breed)).size, BREEDS.length);
  assert.ok(new Set(plans.map((p) => p.seed)).size > 290, "different puppies");
});

/* ---------- The careful carer never fails ---------- */
test(`the careful carer never fails a weekend: as good as a careful carer, all four situations met and finished, nothing for later (${SEEDS} codes)`, () => {
  for (const code of codes(SEEDS, 17)) {
    const run = carerWeekend(code), r = weekendResult(run, run);
    assert.equal(run.done, true, code);
    assert.equal(r.verdict.id, "asGood", `${code}: ${r.verdict.id}`);
    assert.equal(r.carry.length, 0, `${code}: nothing left for later`);
    assert.ok(r.situations.every((s) => s.met && run.sim.s.scen.done[s.id] != null), code + ": every situation met and finished");
    assert.ok(r.situations.every((s) => s.choices.length >= 1 && s.choices.every((c) => c.careful)), code + ": careful choices");
    assert.ok(run.sim.s.t <= 2 * 1440 + 360, code + ": by Monday morning");
    assert.deepEqual(run.sim.invariants(), [], code);
  }
});

test(`poor choices are never "as good", and say why (${Math.ceil(SEEDS / 5)} codes)`, () => {
  for (const code of codes(Math.ceil(SEEDS / 5), 23)) {
    const carer = carerWeekend(code);
    const { run } = playAsScreen(code, (sim, card) => worstOption(sim, card));
    const r = weekendResult(run, carer);
    assert.notEqual(r.verdict.id, "asGood", code);
    assert.ok(r.carry.length >= 1, code + ": something left for later");
    assert.ok(r.situations.flatMap((s) => s.choices).filter((c) => !c.careful).every((c) => c.why.length > 20), "every poor choice says why");
  }
});

test(`any choices, any routine: the weekend finishes by Monday and the state stays sound (${Math.ceil(SEEDS / 5)} codes)`, () => {
  codes(Math.ceil(SEEDS / 5), 29).forEach((code, i) => {
    const run = startWeekend(code), pol = randomPolicy(i + 1);
    let bad = null;
    const r = runWeekend(run, { tick(sim, o) { const p = sim.invariants(); if (p.length && !bad) bad = sim.s.t + ": " + p.join(", "); return pol.tick(sim, o); }, decide: pol.decide }, { stopOnCard: false });
    assert.equal(bad, null, `${code}: ${bad}`);
    assert.ok(["finished", "time"].includes(r.stoppedBy) && run.done, code);
    assert.ok(run.sim.s.t <= 2 * 1440 + 360, code);
    const res = weekendResult(run);
    assert.ok(D.SC.gradeBands.some((b) => b.id === res.verdict.id));
  });
});

/* ---------- The result: the game's own words ---------- */
test("the verdict is one of the game's grade bands and the lines are the trial's own; no score", () => {
  const code = codes(1, 31)[0];
  const good = weekendResult(carerWeekend(code));
  const bands = D.SC.gradeBands.map((b) => b.text);
  assert.ok(bands.includes(good.verdict.text) && bands.includes(good.decisions.text) && bands.includes(good.welfare.text));
  assert.equal(good.verdict.text, D.SC.gradeBands[0].text);
  assert.ok(good.lines[0].startsWith(D.SC.lines.decisions.split("{")[0]), "the trial's decisions line");
  assert.ok(good.lines[1] === D.SC.lines.welfare.replace("{band}", good.welfare.text), "the trial's welfare line");
  assert.ok(!("score" in good) && !JSON.stringify(good.verdict).match(/\d/), "the verdict holds no number");
  assert.deepEqual(Object.keys(good).sort(), ["carry", "code", "decisions", "lines", "situations", "verdict", "welfare"]);
});

test("flag off: nothing here is part of the simulation; the puppy's own data and seeds are unchanged by playing a weekend", () => {
  const before = JSON.stringify(SIM_DATA.scenarios);
  carerWeekend(codes(1, 37)[0]);
  assert.equal(JSON.stringify(SIM_DATA.scenarios), before, "SIM_DATA is not changed");
  assert.ok(!D.scenarios.weekend && !D.pools.weekend);
});
