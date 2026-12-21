/* Regression tests for the bugs the headless playtest found (scripts/playtest.mjs, docs/playtest.md). Each test failed
   before its fix and passes after it. */
import test from "node:test";
import assert from "node:assert/strict";
import { createSim, carerPolicy, runPolicy } from "./helpers.mjs";
import { startQuickTrial, finishDay, DEFAULT_PLAN } from "../../www/js/app/features/sim/schedule.js";
import { scoreTrial } from "../../www/js/app/features/sim/scoring.js";

const SEEDS = [1, 2, 3, 4, 5, 6];

test("an exhausted puppy falls asleep within half an hour at full sleep pressure, even when worried or over-excited", () => {
  for (const seed of SEEDS) {
    const sim = createSim({ seed, startMinute: 600, mode: "live" }); /* live: cards never stop the clock */
    sim.muted++;
    const limit = sim.D.N.exhaustedAwakeMaxMinutes;
    let slept = false;
    for (let i = 0; i <= limit + 1 && !slept; i++) {
      Object.assign(sim.s.needs, { sleepPressure: 100, stress: 100, arousal: 100 });
      sim.step(1);
      slept = sim.s.beh.id === "sleep";
    }
    assert.ok(slept, `seed ${seed}: still ${sim.s.beh.id} after ${limit} minutes at sleep pressure 100`);
  }
});

test(`"End the day now" (finishDay): cards the plan answered are not graded as the player's decisions`, () => {
  for (const seed of [1, 2, 3]) {
    const sim = startQuickTrial({ seed });
    sim.muted++;
    finishDay(sim, DEFAULT_PLAN, 1440);
    assert.ok(sim.s.decisions.length > 0, "cards came up during the day");
    assert.ok(sim.s.decisions.every((d) => d.auto), "every card the plan answered is marked auto");
    assert.equal(scoreTrial(sim).parts.decisions.n, 0, "no graded decisions");
    assert.equal(sim.autoDeciding, false, "the flag is put back");
  }
});

test("a hazard found is logged as 'hazardFound', so the debrief can show it", () => {
  const sim = createSim({ seed: 3 });
  const h = sim.s.world.hazards.find((x) => !x.fixed);
  sim.hazardFound(h);
  const e = sim.s.log.filter((x) => x.type === "emergent").pop();
  assert.equal(e.id, "hazardFound");
  assert.equal(e.hazardId, h.id);
  assert.ok(sim.D.emergent[e.id] && sim.D.emergent[e.id].debrief, "the debrief finds its text");
});

test("cleaning with an unknown product is refused and never makes a NaN", () => {
  const sim = createSim({ seed: 2 });
  sim.s.scent.kitchen_floor = 1;
  const r = sim.act({ type: "clean", product: "bleach" });
  assert.equal(r.ok, false);
  sim.step(120);
  assert.deepEqual(sim.invariants(), []);
});

test("no card opens while the player is out; held cards come up after they are back", () => {
  for (const seed of SEEDS) {
    const sim = startQuickTrial({ seed });
    const shownAway = [];
    sim.on("decision", (card) => { if (sim.s.player.away) shownAway.push(card.id); });
    const pol = carerPolicy();
    let left = false;
    runPolicy(sim, { decide: pol.decide, tick(x, o) { if (!left && o.minute >= 425) { left = true; return [{ type: "leave", minutes: 300, chew: true, lowKey: true }]; } return o.away ? [] : pol.tick(x, o); } }, 1440);
    assert.deepEqual(shownAway, [], `seed ${seed}: cards opened while away`);
    const cards = sim.s.decisions.map((d) => d.card);
    for (const id of ["comingHome", "insurance"]) assert.ok(cards.includes(id), `seed ${seed}: ${id} still came up after the player was back`);
  }
});

test("carrying the puppy to another room does not count as answering a toilet signal; carrying it outside does", () => {
  for (const to of ["living", "garden"]) {
    const sim = createSim({ seed: 4, startMinute: 600 });
    sim.muted++;
    sim.s.needs.bladder = 90;
    sim.openSignal("toilet");
    sim.act({ type: "carry", to });
    const helped = sim.s.signals.open.toilet == null;
    assert.equal(helped, to === "garden", `carry to ${to}`);
  }
});

test("the best answer on a card is not always the first one shown (a first-option tapper must not score 'as good')", () => {
  let n = 0, firstBest = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const sim = createSim({ seed });
    for (const [id, def] of Object.entries(sim.D.cards)) {
      if (!def.card) continue;
      sim.s.events.pending = { card: id, vars: {}, shownAt: 0 };
      const view = sim.cardView(), data = def.card.options;
      assert.deepEqual(view.options.map((o) => o.id).sort(), data.map((o) => o.id).sort(), id + ": same options");
      data.forEach((o, i) => { if (o.isPhoneVet || /^phone/.test(o.id)) assert.equal(view.options[i].id, o.id, id + ": Phone the vet keeps its place"); });
      assert.deepEqual(sim.cardView().options, view.options, id + ": the same order every time it is drawn");
      n++;
      if (data.find((o) => o.id === view.options[0].id).grade === "best") firstBest++;
    }
    sim.s.events.pending = null;
  }
  assert.ok(firstBest / n < 0.6, `the first option shown is the best one on ${firstBest} of ${n} cards`);
});

/* The investor walkthrough's recording showed an empty garden just after "take outside" in 2 of 4 takes: takeOut
   moved the puppy to the garden, then started its "explore" with the reach of the room it had just left, so about one
   take-out in four sent it straight back indoors (exploreMoveChance) while you stood in the garden for the whole trip,
   and the trip counted as one without a wee. */
test("taken outside together, the puppy is in the garden with you for the whole trip", () => {
  let tries = 0;
  for (let seed = 1; seed <= 12; seed++) for (let k = 0; k < 12; k++) {
    const sim = createSim({ seed });
    for (let n = 0; n < 2000; n++) {
      const v = sim.getView({});
      if (v.decision) { sim.act({ type: "decide", option: v.decision.options[0].id }); continue; }
      if (!v.puppy.asleep && !v.activity && !v.player.away && !v.clock.isNight && n > 60 + k * 7) break;
      sim.step(1);
    }
    const v = sim.getView({});
    if (v.puppy.asleep || v.activity || v.player.away || v.clock.isNight) continue;
    if (!sim.act({ type: k % 2 ? "carry" : "takeOut", to: "garden", together: true }).ok) continue;
    tries++;
    for (let m = 0; m < 6 && sim.s.activity && sim.s.activity.kind === "trip"; m++) {
      assert.equal(sim.s.room, "garden", `seed ${seed}, t ${sim.s.t}: the puppy is in the ${sim.s.room}, you in the ${sim.s.player.room}`);
      assert.equal(sim.s.player.room, "garden");
      if (sim.getView({}).decision) break;
      sim.step(1);
    }
  }
  assert.ok(tries > 100, `only ${tries} take-outs tried`);
});
