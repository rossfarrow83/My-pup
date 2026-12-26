/* Life scenarios on their own (the practice room, spec 8.3): one scenario from scenarios.json, played from a fresh
   puppy of the right age with nothing else scripted. The day's routine (meals, toilet trips, naps) runs on the careful
   carer's routine; the player answers the scenario's cards. Nothing here is scored or saved with the trial.

     const sim = startScenario({ id: "fireworks", seed });
     runScenario(sim, policy)       -> { stoppedBy: "decision" | "finished" | "time" }   (stops at each card for the UI)
     sim.act({ type: "decide", option })
     scenarioFinished(sim)          -> true once the last beat is answered and its aftermath has played out
     scenarioReport(sim)            -> the choices with their "why", what was left for later, and how the outcome
                                       compares with the careful carer on the same puppy (same seed and options)

   In the full game the same scenarios come up by themselves (their "when"), and their cards are graded like any
   other. Pure, like the rest of the engine: no DOM, no clock, no Math.random. */
import { createSim, simDefaultData } from "./engine.js";
import { prepareData } from "./data.js";
import { carerPolicy, observe } from "./schedule.js";
import { applyEffect } from "./events.js";

const GRADE_ORDER = { best: 0, good: 1, poor: 2, harmful: 3 };

export const scenarioDefs = (data) => prepareData(data || simDefaultData()).scenarioList;

/* A puppy of the scenario's practice age, just before its first beat. opts: { id, seed, difficulty, breed, traits, name, data, words } */
export function startScenario(opts = {}) {
  const raw = opts.data || simDefaultData(), D = prepareData(raw), def = D.scenarios[opts.id];
  if (!def) throw new Error("Unknown scenario " + opts.id);
  const P = def.practice;
  const seed = opts.seed == null ? 1 : opts.seed;
  const sim = createSim({ seed, ageDays: P.ageDays, startMinute: P.startMinute, mode: "keyday", difficulty: opts.difficulty || "realistic", breed: opts.breed, traits: opts.traits, name: opts.name, month: opts.month, data: raw, words: opts.words });
  const s = sim.s;
  s.scen.practice = { id: def.id, opts: { id: def.id, seed, difficulty: opts.difficulty || "realistic", breed: opts.breed, traits: opts.traits, month: opts.month }, stats0: { chewedItems: 0, accidents: 0, stressSum: 0, minutes: 0 } };
  s.events.dayPlan = [];
  Object.assign(s.flags, P.flags || {});
  for (const e of P.setup || []) applyEffect(sim, e, {}, null);
  s.events.followUps.push({ card: def.beatIds[0], at: s.t + (P.leadMinutes || 10), scene: true });
  return sim;
}

export function scenarioFinished(sim) {
  const s = sim.s, p = s.scen.practice;
  if (!p) return false;
  const done = s.scen.done[p.id], def = sim.D.scenarios[p.id];
  return done != null && s.t >= done + (def.practice.tailMinutes || 60) && !s.events.pending && !s.player.away;
}

/* Plays on with a policy's routine. With stopOnCard (the UI), it stops whenever a card is open; without, the policy
   answers the cards too (tests, and the careful carer's comparison run). Never runs past maxMinutes, so a scenario can
   never hold the day up. */
export function runScenario(sim, policy, { stopOnCard = true, maxMinutes = 2880 } = {}) {
  const s = sim.s;
  let n = 0, guard = 0;
  while (n < maxMinutes) {
    if (s.events.pending) {
      if (stopOnCard) return { stoppedBy: "decision", minutes: n };
      sim.act({ type: "decide", option: policy.decide(sim, s.events.pending.card) });
      if (++guard > 1000) throw new Error("runScenario: stuck on a decision");
      continue;
    }
    if (scenarioFinished(sim)) return { stoppedBy: "finished", minutes: n };
    for (const a of policy.tick(sim, observe(sim)) || []) { sim.act(a); if (s.events.pending) break; }
    if (s.events.pending) continue;
    sim.step(1);
    n++;
  }
  return { stoppedBy: "time", minutes: n };
}

/* The careful carer, played on the same puppy to the end of the scenario. */
export function scenarioCarer(sim) {
  const p = sim.s.scen.practice;
  const c = startScenario(Object.assign({}, p.opts, { data: sim.rawData }));
  c.muted++;
  runScenario(c, carerPolicy(), { stopOnCard: false });
  return c;
}

/* The scenario's outcome measures (scenarios.json "outcome"), read from the state. */
export function scenarioMeasures(sim, id) {
  const s = sim.s, def = sim.D.scenarios[id || (s.scen.practice && s.scen.practice.id)];
  return (def.outcome || []).map((m) => ({ kind: m.kind, key: m.key, better: m.better, value: measure(s, m) }));
}
function measure(s, m) {
  switch (m.kind) {
    case "carry": return s.carry[m.key] || 0;
    case "social": return s.social[m.key] ? s.social[m.key].conf : 0;
    case "habit": return s.habits[m.key] || 0;
    case "handling": return s.handling[m.key] || 0;
    case "aloneT": return s.alone.T;
    case "crate": return s.crate.assoc;
    case "stat": return s.stats[m.key] || 0;
    case "meanStress": return s.stats.minutes ? s.stats.stressSum / s.stats.minutes : 0;
    case "peakStress": return s.stats.maxStress;
    /* health conditions that began (a life event's illness scare, features/lifeevents) */
    case "conditions": return s.health.conditions.length;
    default: throw new Error("Unknown outcome measure " + m.kind);
  }
}
/* true when a is at least as good as b on a measure (with a small tolerance for the model's noise). */
export function asGoodAs(m, a, b) {
  const tol = m.kind === "aloneT" ? 0.5 : m.kind === "meanStress" || m.kind === "peakStress" || m.kind === "stat" ? 1 : 0.01;
  return m.better === "lower" ? a <= b + tol : a >= b - tol;
}

/* What the player chose, what it left for later, and the outcome next to the careful carer's. */
export function scenarioReport(sim, carer) {
  const s = sim.s, D = sim.D, id = s.scen.practice.id, def = D.scenarios[id];
  carer = carer || scenarioCarer(sim);
  const beats = new Set(def.beatIds);
  const choices = s.decisions.filter((d) => beats.has(d.card) || D.cardScenario[d.card] === id || D.cards[d.card].health).map((d) => {
    const card = D.cards[d.card].card, o = card.options.find((x) => x.id === d.option) || {};
    return { card: d.card, title: card.title, option: d.option, label: o.label, grade: d.grade, careful: d.phoneVet || d.grade === "best" || d.grade === "good", why: o.why, lesson: o.lesson };
  });
  const pm = scenarioMeasures(sim, id), cm = scenarioMeasures(carer, id);
  const measures = pm.map((m, i) => Object.assign({}, m, { carer: cm[i].value, asGood: asGoodAs(m, m.value, cm[i].value) }));
  const carry = D.carryList.filter((c) => (s.carry[c.id] || 0) >= D.scenarioRules.carryShowAbove).map((c) => ({ id: c.id, label: c.label, debrief: c.debrief, lesson: c.lesson, value: s.carry[c.id] }));
  return { id, title: def.title, text: def.text, choices, measures, carry, asGood: measures.every((m) => m.asGood) && choices.every((c) => c.careful), lesson: def.lesson };
}

/* Carry-forward effects worth showing in a debrief (any sim): the label, why, and its lesson. */
export function carryShown(sim) {
  const s = sim.s, D = sim.D;
  return D.carryList.filter((c) => (s.carry[c.id] || 0) >= D.scenarioRules.carryShowAbove).map((c) => ({ id: c.id, label: c.label, debrief: c.debrief, lesson: c.lesson, value: s.carry[c.id] }));
}

/* For tests and bots: the worst choice on a scenario's cards (harmful, then poor), the best elsewhere. */
export function worstOption(sim, cardId) {
  const opts = sim.D.cards[cardId].card.options.filter((o) => !(o.isPhoneVet || /^phone/.test(o.id)));
  return opts.slice().sort((a, b) => GRADE_ORDER[b.grade] - GRADE_ORDER[a.grade])[0].id;
}
