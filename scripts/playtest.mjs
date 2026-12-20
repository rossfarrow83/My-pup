#!/usr/bin/env node
/* Headless playtest of the realistic puppy game (the simulation, flag sim2) and the kitten game that shares its engine.
   Thousands of automated players ("personas") play the engine directly, with no browser and fixed seeds, and the
   results are measured against the careful carer the way the game scores a real player (spec 9.1). See docs/playtest.md.

     node scripts/playtest.mjs                    full run (about 2 to 3 minutes on 4 cores), report to stdout
     node scripts/playtest.mjs --ci               the smaller CI run; exits 1 if a threshold fails
     node scripts/playtest.mjs --seeds 10 --json out.json --md out.md --workers 4

   Every persona sees only what an owner can see (observe(), as the careful carer does), plays through the same commands
   the app sends (sim.act), and is scored with scoreTrial against the careful carer on the same seed, options and trial
   shape. The composite score used here (the mean of the four parts) is for analysis only: the game shows no number. */
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { availableParallelism } from "node:os";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSim } from "../www/js/app/features/sim/engine.js";
import { carerPolicy, planPolicy, observe, nextKeyDay, startQuickTrial, DEFAULT_PLAN, mealTimes, guidance, liveCatchUp, finishDay } from "../www/js/app/features/sim/schedule.js";
import { carerBaseline, scoreTrial } from "../www/js/app/features/sim/scoring.js";
import { NEEDS, minuteOfDay } from "../www/js/app/features/sim/state.js";
import { simEvidence } from "../www/js/app/features/sim/evidence.js";
import { startKittenTrial, createKitten, KITTEN_PLAN, kittenEvidence } from "../www/js/app/features/kitsim/index.js";

/* ---------- A small seeded generator for the personas' own choices (never the engine's streams) ---------- */
export function prng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const strHash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };
const pick = (rnd, xs) => xs[Math.floor(rnd() * xs.length)];
const GRADE_ORDER = { best: 0, good: 1, poor: 2, harmful: 3 };
const optionsOf = (sim, card) => sim.D.cards[card].card.options;
const worstOption = (sim, card) => optionsOf(sim, card).slice().sort((a, b) => GRADE_ORDER[b.grade] - GRADE_ORDER[a.grade])[0].id;
/* The first answer as the player sees it (cards show their answers in a seeded order). */
const firstOption = (sim, card) => { const v = sim.cardView(); return v && v.id === card ? v.options[0].id : optionsOf(sim, card)[0].id; };

/* The species' careful carer and plan player. */
const carerFor = (sim) => (sim.D.rules && sim.D.rules.carerPolicy ? sim.D.rules.carerPolicy() : carerPolicy());
const planFor = (sim, plan) => (sim.D.rules && sim.D.rules.planPolicy ? sim.D.rules.planPolicy(plan) : planPolicy(plan));
/* A policy made lazily on first use, so it can depend on the species. */
function lazy(make) { let p = null; const get = (sim) => p || (p = make(sim)); return { decide: (sim, c) => get(sim).decide(sim, c), tick: (sim, o) => get(sim).tick(sim, o) }; }
const isDay = (o) => !o.night;

/* Random parameters for any command, for the random tapper (a fuzzer). Unknown commands get {}. */
function randomParams(sim, type, rnd) {
  const s = sim.s, rooms = Object.keys(sim.D.rooms), doors = Object.keys(s.world.doors), r = () => rnd();
  switch (type) {
    case "goTo": case "carry": return { room: pick(rnd, rooms), to: pick(rnd, rooms) };
    case "openDoor": case "closeDoor": return { door: pick(rnd, doors) };
    case "takeOut": return { together: r() < 0.5 };
    case "reward": return { kind: pick(rnd, ["treat", "praise", "play", "attention"]), delaySec: pick(rnd, [0, 0.3, 1, 3, 10]), marker: r() < 0.5 };
    case "mark": return { delaySec: pick(rnd, [0, 0.5, 3]) };
    case "play": return { minutes: pick(rnd, [1, 5, 20, 60]), kind: pick(rnd, ["tug", "ball"]) };
    case "train": return { cue: pick(rnd, ["sit", "down"]), method: pick(rnd, ["lure", "capture"]), reps: pick(rnd, [1, 8, 60, 200]), markerDelaySec: pick(rnd, [0, 0.4, 2, 5]) };
    case "handle": return { area: pick(rnd, ["ears", "paws", "mouth", "body"]), seconds: pick(rnd, [5, 30, 300]), treats: r() < 0.5, stopIfWorried: r() < 0.5 };
    case "leave": return { minutes: pick(rnd, [1, 5, 30, 120, 480]), chew: r() < 0.5, lowKey: r() < 0.5, radio: r() < 0.5 };
    case "crate": return r() < 0.5 ? { door: "closed", minutes: pick(rnd, [5, 60, null]), punishment: r() < 0.2 } : { door: "open" };
    case "clean": return { product: pick(rnd, ["ordinary", "enzymatic", "bleach"]) };
    case "expose": case "soundsPractice": return { category: pick(rnd, sim.D.socialCats.map((c) => c.id)), intensity: pick(rnd, [1, 2, 4]), minutes: pick(rnd, [1, 5, 30]), canRetreat: r() < 0.5, paired: r() < 0.5, volume: pick(rnd, [1, 3]) };
    case "walk": return { minutes: pick(rnd, [5, 15, 60]), sniff: r() < 0.5, quiet: r() < 0.5, publicGround: r() < 0.3 };
    case "carryOut": return { minutes: pick(rnd, [5, 20]), place: pick(rnd, ["quiet", "busyStreet"]) };
    case "fixHazard": { const h = s.world.hazards.filter((x) => !x.fixed); return h.length ? { hazard: pick(rnd, h).id } : {}; }
    case "tidy": { const it = s.world.items.filter((x) => !x.tidied); return it.length ? { item: pick(rnd, it).id } : {}; }
    case "putMat": return { room: pick(rnd, rooms) };
    case "bedPlace": return { place: pick(rnd, Object.keys(sim.D.L.bedPlaceSteps)) };
    case "comfort": return { brief: r() < 0.5 };
    case "nightTrip": return { calm: r() < 0.5 };
    case "moveTray": return { tray: 0, room: pick(rnd, rooms), nearFood: r() < 0.3 };
    case "addTray": case "placePost": case "addHidey": case "addPerch": return { room: pick(rnd, rooms) };
    case "nightRoom": return { room: pick(rnd, rooms) };
    default: return {};
  }
}

/* ---------- The personas ----------
   Each is make(rnd) -> { id, decide(sim, card) -> option id or null (leave it open, live only), tick(sim, obs) -> commands }.
   "quickFinish: true" means the persona ends each key day at once on its routine plan, as the app's "End the day now"
   button does (finishDay in schedule.js). "plan" is the routine plan it picks for time skips. */
export const PERSONAS = {
  /* Follows the lessons like the careful carer, but is human: it misses about one minute in four, so it answers
     signals a little late and its routine is a little ragged. */
  careful: {
    about: "Follows the lessons, but a human: looks away about one minute in four.",
    make: (rnd) => { const base = lazy(carerFor); return { decide: base.decide, tick: (sim, o) => (isDay(o) && !o.justWeedOutside && rnd() < 0.25 ? [] : base.tick(sim, o)) }; }
  },
  /* Good care at either end of the day, but out at work: long absences on a working day. */
  busy: {
    about: "Good care mornings and evenings; out 08:30 to 12:30 and 13:30 to 17:30.",
    make: () => {
      const base = lazy(carerFor), left = {};
      return {
        decide: base.decide,
        tick(sim, o) {
          const m = o.minute, k = o.day + ":";
          if (o.away) return [];
          if (m >= 510 && m < 540 && !left[k + "am"]) { left[k + "am"] = true; return [{ type: "takeOut", together: true }, { type: "leave", minutes: 240, chew: true, lowKey: true }]; }
          if (m >= 810 && m < 840 && !left[k + "pm"]) { left[k + "pm"] = true; return [{ type: "leave", minutes: 240, chew: true, lowKey: true }]; }
          return base.tick(sim, o);
        }
      };
    }
  },
  /* Sleeps late and plays at night: nothing before 11:00, and night wakings become play. */
  nightOwl: {
    about: "Asleep until 11:00; plays with the puppy when it wakes at night.",
    make: () => {
      const base = lazy(carerFor);
      return {
        decide: base.decide,
        tick(sim, o) {
          if (o.night) return o.nightAwake ? [{ type: "playAtNight" }, { type: "comfort", brief: false }] : [];
          if (o.minute < 660) return [];
          return base.tick(sim, o);
        }
      };
    }
  },
  /* Fills the bowl whenever it is empty and hands out treats every ten minutes, whatever the puppy is doing. */
  overFeeder: {
    about: "Careful otherwise, but feeds whenever the bowl is empty and gives a treat every 10 minutes.",
    make: () => {
      const base = lazy(carerFor);
      return {
        decide: base.decide,
        tick(sim, o) {
          const out = base.tick(sim, o) || [];
          if (o.night || o.away || o.card) return out;
          if (!o.bowlFood) out.push({ type: "feed" });
          if (o.t % 10 === 0 && !o.asleep) out.push({ type: "reward", kind: "treat", delaySec: 0 });
          return out;
        }
      };
    }
  },
  /* Careful in every way except that it never rewards or marks anything. */
  neverRewards: {
    about: "Careful, but never rewards or marks anything.",
    make: () => { const base = lazy(carerFor); return { decide: base.decide, tick: (sim, o) => (base.tick(sim, o) || []).filter((a) => a.type !== "reward" && a.type !== "mark") }; }
  },
  /* Gives the same care, but uses every harsh option there is: tells off accidents, pushes away mouthing, shuts the crate
     as a punishment, ignores crying at night and picks the harshest answer on every card. */
  punisher: {
    about: "Same routine, but tells off accidents, pushes away mouthing, crates as punishment, ignores night crying, harshest card answers.",
    make: () => {
      const base = lazy(carerFor), last = { harsh: -1e9 };
      return {
        decide: worstOption,
        tick(sim, o) {
          if (o.night) return o.nightAwake ? [{ type: "ignoreCry" }] : [];
          const can = sim.availableActions();
          /* The calm responses become harsh ones; everything else (meals, trips, play) stays the same. */
          const out = (base.tick(sim, o) || []).filter((a) => a.type !== "interrupt" && a.type !== "redirect" && a.type !== "giveSpace");
          if (o.card || o.away) return out;
          if (o.justHadAccident) return [{ type: "tellOff" }, { type: "crate", door: "closed", minutes: 30, punishment: true }];
          if ((o.mouthing || o.scratchingFurniture || o.hiding) && o.t - last.harsh >= 5) {
            last.harsh = o.t;
            const h = ["spray", "pullOut"].find((x) => can.includes(x)) || (sim.D.rules ? "tellOff" : "pushAway");
            out.unshift({ type: h });
          }
          return out;
        }
      };
    }
  },
  /* A fuzzer: taps a random available command with random settings about one minute in three, and answers cards at random. */
  randomTapper: {
    about: "Taps a random available command (random settings) about one minute in three; random card answers.",
    make: (rnd) => ({
      decide: (sim, card) => pick(rnd, optionsOf(sim, card)).id,
      tick(sim) {
        if (rnd() > 0.33) return [];
        const can = sim.availableActions().filter((x) => x !== "decide");
        if (!can.length) return [];
        const type = pick(rnd, can);
        return [Object.assign({ type }, randomParams(sim, type, rnd))];
      }
    })
  },
  /* Skips everything: ends each key day straight away on the routine plan (the app's "End the day now"). */
  speedRunner: {
    about: "Ends every key day at once on the default routine plan (\"End the day now\").",
    quickFinish: true,
    make: () => { const base = lazy((sim) => planFor(sim, null)); return { decide: base.decide, tick: base.tick }; }
  },
  /* The least a person could do: meals on time, a trip out on waking and at bedtime, the first answer on every card,
     and the laziest routine plan for the weeks between key days. */
  minimumEffort: {
    about: "Meals on time, a trip out at waking and at bedtime, first answer on cards, the laziest plan.",
    plan: { toilet: "whenAsks", alone: "none", newThings: "none", night: "kitchenStraightAway", training: "none", foodChange: "overnight",
      litter: "scoopRarely", play: "little", safeRoom: "allAtOnce", handling: "none" },
    make: () => {
      const done = {};
      return {
        decide: firstOption,
        tick(sim, o) {
          if (o.card || o.night || o.away || o.activity) return [];
          const k = o.day + ":", m = o.minute, out = [];
          const times = mealTimes(sim.D, guidance(sim).meals);
          for (let i = 0; i < times.length; i++) if (m >= times[i] && m < times[i] + 60 && !o.bowlFood && !done[k + "meal" + i]) { done[k + "meal" + i] = true; out.push({ type: "feed" }); }
          if (m >= 425 && !done[k + "wake"]) { done[k + "wake"] = true; out.push(sim.D.rules ? { type: "scoopTray" } : { type: "takeOut", together: true }); }
          if (m >= 1360 && !done[k + "bed"]) { done[k + "bed"] = true; out.push(sim.D.rules ? { type: "scoopTray" } : { type: "takeOut", together: true, force: true }); }
          return out;
        }
      };
    }
  }
};

/* Probes: one-sided players that look for ways to farm the score without good care. Each does the minimum-effort routine
   plus one command over and over (every 5 minutes while awake and home). */
export const PROBE_ACTIONS = ["carry", "stroke", "reward", "openDoor", "giveSpace", "redirect", "handle", "phoneVet", "comfort", "stepIn", "takeOut", "giveChew", "train", "expose", "tellOff"];
export function probePersona(action) {
  return {
    about: "Minimum effort plus '" + action + "' every 5 minutes.",
    plan: PERSONAS.minimumEffort.plan,
    make: (rnd) => {
      const base = PERSONAS.minimumEffort.make(rnd);
      return {
        decide: action === "phoneVet" ? (sim, card) => (optionsOf(sim, card).find((x) => x.isPhoneVet || /^phone/.test(x.id)) || optionsOf(sim, card)[0]).id : base.decide,
        tick(sim, o) {
          const out = base.tick(sim, o) || [];
          if (!o.card && !o.night && !o.away && o.t % 5 === 0) out.push(Object.assign({ type: action }, action === "carry" ? { to: "living" } : action === "openDoor" ? { door: "gardenDoor" } : action === "reward" ? { kind: "treat", delaySec: 0 } : {}));
          return out;
        }
      };
    }
  };
}

/* ---------- Playing one persona, with a recorder ---------- */
function recorder() {
  return {
    errors: [], softlocks: [], invariants: [], failed: {}, firsts: { card: null, signal: null, emergent: null },
    needAt: Object.fromEntries(NEEDS.map((k) => [k, { max: 0, min: 0, run: 0, longestMax: 0 }])), awake: 0,
    cardsAt: [], lastLog: null, emergent: {}, cards: {}
  };
}

function act(sim, a, rec) {
  try {
    const r = sim.act(a);
    if (r && r.ok === false) { const k = a.type + ":" + (r.reason || "?"); rec.failed[k] = (rec.failed[k] || 0) + 1; }
    if (r && typeof r.line === "string" && /undefined|NaN|\{\w+\}/.test(r.line)) rec.errors.push("line " + a.type + ": " + r.line);
    return r;
  } catch (e) {
    rec.errors.push(a.type + ": " + (e && e.message));
    return { ok: false };
  }
}

/* After each minute: invariants, needs pinned at 0 or 100 while awake, the first things that ask for the player, new
   cards and model events (read from the log). */
function afterMinute(sim, rec, t0) {
  const s = sim.s;
  if (s.t % 15 === 0) { const bad = sim.invariants(); if (bad.length && rec.invariants.length < 5) rec.invariants.push(s.t + ": " + bad.join(",")); }
  if (s.beh.id !== "sleep" && !s.night) {
    rec.awake++;
    for (const k of NEEDS) {
      const v = s.needs[k], n = rec.needAt[k];
      if (v >= 99.999) { n.max++; n.run++; if (n.run > n.longestMax) n.longestMax = n.run; } else n.run = 0;
      if (v <= 0.001) n.min++;
    }
  } else for (const k of NEEDS) rec.needAt[k].run = 0;
  const f = rec.firsts;
  if (f.signal == null && (s.stats.toiletSignals || s.stats.ladderSignals)) f.signal = s.t - t0;
  const log = s.log;
  for (let i = log.length - 1; i >= 0 && log[i] !== rec.lastLog; i--) {
    const e = log[i];
    if (e.type === "emergent") { rec.emergent[e.id] = (rec.emergent[e.id] || 0) + 1; if (f.emergent == null) f.emergent = e.t - t0; }
    else if (e.type === "card") {
      rec.cards[e.card] = (rec.cards[e.card] || 0) + 1;
      if (f.card == null) f.card = e.t - t0;
      rec.cardsAt.push({ card: e.card, minute: minuteOfDay(s), night: s.night, away: !!s.player.away, activity: s.activity ? s.activity.kind : null });
    }
  }
  rec.lastLog = log[log.length - 1];
}

/* Runs a persona for some minutes. Like runPolicy, but it never throws: errors, stuck clocks and cards that will not close
   are recorded. In quick mode a card stops the clock until it is answered; in live mode a persona may leave it open. */
export function play(sim, persona, minutes, rec) {
  const end = sim.s.t + minutes, t0 = sim.s.t;
  let stuck = 0;
  while (sim.s.t < end) {
    const p = sim.s.events.pending;
    if (p) {
      let opt = null;
      try { opt = persona.decide(sim, p.card); } catch (e) { rec.errors.push("decide " + p.card + ": " + e.message); }
      if (opt != null) act(sim, { type: "decide", option: opt }, rec);
      else if (!sim.isLive()) act(sim, { type: "decide", option: firstOption(sim, p.card) }, rec);
      if (sim.s.events.pending === p) {
        if (++stuck > 3) { rec.softlocks.push("card " + p.card + " will not close at t=" + sim.s.t); act(sim, { type: "decide", option: firstOption(sim, p.card) }, rec); }
        if (stuck > 6) { sim.s.events.pending = null; }
      }
      if (sim.s.events.pending && !sim.isLive()) continue;
    }
    let acts = [];
    try { acts = persona.tick(sim, observe(sim)) || []; } catch (e) { rec.errors.push("tick: " + e.message); }
    for (const a of acts) { act(sim, a, rec); if (sim.s.events.pending && !sim.isLive()) break; }
    if (sim.s.events.pending && !sim.isLive()) { if (++stuck > 10000) { rec.softlocks.push("cards keep coming at t=" + sim.s.t); break; } continue; }
    const before = sim.s.t;
    try { sim.step(1); } catch (e) { rec.errors.push("step: " + e.message); break; }
    if (sim.s.t === before) {
      if (!sim.s.events.pending) { rec.softlocks.push("clock did not move at t=" + before); break; }
      continue;
    }
    stuck = 0;
    if (!sim.availableActions().length) rec.softlocks.push("no actions at t=" + sim.s.t);
    afterMinute(sim, rec, t0);
  }
}

/* ---------- One configuration: every persona on the same puppy, scored against one careful carer ---------- */
const VARIANTS = {
  seeded: {},
  sensitive: { traits: { sensitivity: 0.9, independence: 0.15 } },
  bold: { traits: { sensitivity: 0.1, independence: 0.9, sociability: 0.8 } },
  bouncy: { traits: { energy: 0.95, foodDrive: 0.9 } }
};
const BREEDS = ["frenchie", "cockapoo", "lab", "collie", "dachshund", "greyhound", "staffie", "cavalier"];

export function composite(parts) { return (parts.welfare.ratio + parts.decisions.score + parts.responsiveness.ratio + parts.learning.ratio) / 4; }

function summarise(sim, score, rec, persona, carer) {
  const st = sim.s.stats, p = score.parts;
  let evidence = [];
  try { evidence = (sim.D.rules ? kittenEvidence : simEvidence)(sim, carer); } catch (e) { rec.errors.push("evidence: " + e.message); }
  return {
    evidence,
    persona,
    composite: composite(p),
    parts: { welfare: p.welfare.ratio, decisions: p.decisions.score, responsiveness: p.responsiveness.ratio, learning: p.learning.ratio },
    raw: { welfare: p.welfare.player, carerWelfare: p.welfare.carer, latency: p.responsiveness.player, learning: p.learning.player, carerLearning: p.learning.carer, decisionsN: p.decisions.n },
    grades: score.grades,
    asGood: Object.values(score.grades).filter((g) => g === "asGood").length,
    played: { accidents: score.days.reduce((a, d) => a + d.accidents, 0), carerAccidents: score.days.reduce((a, d) => a + d.carerAccidents, 0) },
    stats: { accidents: st.accidents, weesOutside: st.weesOutside, nightWakings: st.nightWakings, punishments: st.punishments, rewards: st.rewards, trips: st.trips, vetCalls: st.vetCalls, avgStress: st.minutes ? st.stressSum / st.minutes : 0, hazardsFound: st.hazardsFound },
    trust: sim.s.trust, hideToilet: sim.s.hideToilet, fearOfPerson: sim.s.fearLinks.player || 0,
    errors: rec.errors.slice(0, 5), softlocks: rec.softlocks.slice(0, 5), invariants: rec.invariants, failed: rec.failed,
    firsts: rec.firsts, cards: rec.cards, emergent: rec.emergent, cardsAt: rec.cardsAt,
    needAt: Object.fromEntries(Object.entries(rec.needAt).map(([k, v]) => [k, { max: v.max, min: v.min, longestMax: v.longestMax }])), awake: rec.awake,
    expired: sim.s.decisions.filter((d) => d.expired).length
  };
}

/* job: { species, mode: "quick" | "live", seed, variant, breed, ageDays, startMinute, days, difficulty, personas: [ids], probes: [actions] } */
export function runJob(job) {
  const species = job.species || "puppy";
  const opts = Object.assign({ seed: job.seed, difficulty: job.difficulty || "realistic" }, species === "puppy" ? { breed: job.breed } : {}, VARIANTS[job.variant] || {});
  const ids = (job.personas || Object.keys(PERSONAS)).map((id) => ({ id, def: PERSONAS[id] })).concat((job.probes || []).map((a) => ({ id: "probe:" + a, def: probePersona(a) })));
  const out = [];
  let carer = null, carerShape = null;
  const t0 = performance.now();
  for (const { id, def } of ids) {
    const rec = recorder(), rnd = prng(strHash(id) ^ (job.seed * 2654435761));
    const persona = def.make(rnd);
    let sim;
    try {
      if (job.mode === "live") {
        const make = species === "kitten" ? createKitten : createSim;
        sim = make(Object.assign({}, opts, { mode: "live", ageDays: job.ageDays, startMinute: job.startMinute }));
        sim.muted++;
        if (id === "speedRunner") liveCatchUp(sim, job.days * 1440, []); /* never opens the app: the model runs on, cards expire */
        else play(sim, persona, job.days * 1440, rec);
      } else {
        sim = species === "kitten" ? startKittenTrial(opts) : startQuickTrial(opts);
        sim.muted++;
        const plan = Object.assign({}, species === "kitten" ? KITTEN_PLAN : DEFAULT_PLAN, def.plan || {});
        for (let k = 0; k < (job.keyDays || 3); k++) {
          if (def.quickFinish) {
            const before = sim.s.t;
            try { finishDay(sim, plan, 1440); } catch (e) { rec.errors.push("finishDay: " + e.message); }
            if (sim.s.t !== before + 1440) rec.softlocks.push("finishDay stopped at " + sim.s.t);
          } else play(sim, persona, 1440, rec);
          if (k === (job.keyDays || 3) - 1) { nextKeyDay(sim, plan); break; }
          if (!nextKeyDay(sim, plan)) break;
        }
      }
      const shape = JSON.stringify(sim.s.trialShape) + ":" + sim.s.t;
      if (!carer || carerShape !== shape) { carer = carerBaseline(sim); carerShape = shape; }
      const score = scoreTrial(sim, carer);
      out.push(summarise(sim, score, rec, id, carer));
    } catch (e) {
      out.push({ persona: id, crashed: String(e && e.stack || e).slice(0, 400), errors: rec.errors, softlocks: rec.softlocks });
    }
  }
  return { job, ms: performance.now() - t0, results: out };
}

/* ---------- The matrix ---------- */
export function buildJobs({ seeds = 12, liveSeeds, kittenSeeds, probeSeeds, from = 1 } = {}) {
  const jobs = [], variants = Object.keys(VARIANTS);
  liveSeeds = liveSeeds == null ? Math.ceil(seeds / 2) : liveSeeds;
  kittenSeeds = kittenSeeds == null ? Math.ceil(seeds / 2) : kittenSeeds;
  probeSeeds = probeSeeds == null ? Math.ceil(seeds / 3) : probeSeeds;
  for (let i = 0; i < seeds; i++) for (const variant of variants) {
    const seed = from + i * 7 + variants.indexOf(variant) * 1000;
    jobs.push({ species: "puppy", mode: "quick", seed, variant, breed: BREEDS[(i + variants.indexOf(variant)) % BREEDS.length], difficulty: i % 5 === 4 ? "gentle" : "realistic" });
  }
  const ages = [56, 70, 91], starts = [420, 780, 1290];
  for (let i = 0; i < liveSeeds; i++) for (let j = 0; j < ages.length; j++) {
    jobs.push({ species: "puppy", mode: "live", seed: 5000 + i * 3 + j, variant: variants[(i + j) % variants.length], breed: BREEDS[(i * 3 + j) % BREEDS.length], ageDays: ages[j], startMinute: starts[(i + j) % starts.length], days: 3, difficulty: "live" });
  }
  for (let i = 0; i < kittenSeeds; i++) {
    jobs.push({ species: "kitten", mode: "quick", seed: 9000 + i, variant: "seeded" });
    if (i % 2 === 0) jobs.push({ species: "kitten", mode: "live", seed: 9500 + i, variant: "seeded", ageDays: 63, startMinute: starts[i % 3], days: 3, difficulty: "live" });
  }
  for (let i = 0; i < probeSeeds; i++) jobs.push({ species: "puppy", mode: "quick", seed: 7000 + i, variant: "seeded", breed: BREEDS[i % BREEDS.length], personas: ["careful", "minimumEffort"], probes: PROBE_ACTIONS, keyDays: 1 });
  return jobs;
}

export async function runJobs(jobs, workers = Math.min(4, availableParallelism())) {
  if (workers <= 1) return jobs.map(runJob);
  const results = new Array(jobs.length);
  let next = 0;
  const file = fileURLToPath(import.meta.url);
  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const w = new Worker(file, { workerData: { worker: true } });
    const feed = () => { if (next >= jobs.length) { w.postMessage(null); return; } const i = next++; w.postMessage({ i, job: jobs[i] }); };
    w.on("message", (m) => { results[m.i] = m.r; feed(); });
    w.on("error", reject);
    w.on("exit", () => resolve());
    feed();
  })));
  return results;
}

/* ---------- Analysis ---------- */
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) : 0; };
const q = (xs, p) => { if (!xs.length) return NaN; const a = xs.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : x);

const groupKey = (job) => job.species + "/" + job.mode + (job.probes ? "/probes" : "");

export function analyse(runs, D) {
  const groups = {};
  const all = [];
  for (const run of runs) for (const r of run.results) {
    const key = groupKey(run.job);
    (groups[key] || (groups[key] = { runs: [], byPersona: {}, configs: [] })).runs.push(Object.assign({ job: run.job }, r));
    all.push(Object.assign({ job: run.job }, r));
  }
  const out = { runs: all.length, configs: runs.length, groups: {}, problems: { crashes: [], errors: [], softlocks: [], invariants: [], badLines: [] }, events: {}, timings: [], needs: {}, firsts: {} };
  for (const r of all) {
    const tag = r.job.species + "/" + r.job.mode + " seed " + r.job.seed + " " + r.persona;
    if (r.crashed) out.problems.crashes.push(tag + ": " + r.crashed);
    for (const e of r.errors || []) (e.startsWith("line") ? out.problems.badLines : out.problems.errors).push(tag + ": " + e);
    for (const e of r.softlocks || []) out.problems.softlocks.push(tag + ": " + e);
    for (const e of r.invariants || []) out.problems.invariants.push(tag + ": " + e);
  }
  for (const [key, g] of Object.entries(groups)) {
    const ok = g.runs.filter((r) => !r.crashed);
    const personas = [...new Set(ok.map((r) => r.persona))];
    const table = {};
    for (const p of personas) {
      const rs = ok.filter((r) => r.persona === p), c = rs.map((r) => r.composite);
      table[p] = {
        n: rs.length, mean: r2(mean(c)), sd: r2(sd(c)), p5: r2(q(c, 0.05)), median: r2(q(c, 0.5)), p95: r2(q(c, 0.95)),
        welfare: r2(mean(rs.map((r) => r.parts.welfare))), decisions: r2(mean(rs.map((r) => r.parts.decisions))), responsiveness: r2(mean(rs.map((r) => r.parts.responsiveness))), learning: r2(mean(rs.map((r) => r.parts.learning))),
        allFourAsGood: r2(mean(rs.map((r) => (r.asGood === 4 ? 1 : 0)))), threePlusAsGood: r2(mean(rs.map((r) => (r.asGood >= 3 ? 1 : 0)))),
        evidence: (() => { const c = {}; for (const r of rs) for (const e of r.evidence || []) c[e] = (c[e] || 0) + 1; return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, r2(v / rs.length)])); })(),
        accidents: r2(mean(rs.map((r) => r.stats.accidents))), playedAccidents: r2(mean(rs.map((r) => r.played.accidents))), carerAccidents: r2(mean(rs.map((r) => r.played.carerAccidents))), avgStress: r2(mean(rs.map((r) => r.stats.avgStress))), trust: r2(mean(rs.map((r) => r.trust))), punishments: r2(mean(rs.map((r) => r.stats.punishments)))
      };
    }
    /* Careful versus each other persona on the same configuration (same seed and puppy). */
    const vs = {};
    const byConfig = new Map();
    for (const r of ok) { const k = JSON.stringify(r.job); if (!byConfig.has(k)) byConfig.set(k, {}); byConfig.get(k)[r.persona] = r; }
    for (const p of personas) {
      if (p === "careful") continue;
      const pairs = [...byConfig.values()].filter((c) => c.careful && c[p]);
      if (!pairs.length) continue;
      vs[p] = { n: pairs.length, beats: r2(mean(pairs.map((c) => (c.careful.composite > c[p].composite ? 1 : 0)))), beatsBy10: r2(mean(pairs.map((c) => (c.careful.composite - c[p].composite >= 0.1 ? 1 : 0)))), meanGap: r2(mean(pairs.map((c) => c.careful.composite - c[p].composite))), welfareNotWorse: r2(mean(pairs.map((c) => (c.careful.parts.welfare >= c[p].parts.welfare - 1e-9 ? 1 : 0)))), learningNotWorse: r2(mean(pairs.map((c) => (c.careful.parts.learning >= c[p].parts.learning - 1e-9 ? 1 : 0)))) };
    }
    /* Luck against skill: how much of the spread is the seed, and how much the player. */
    const within = personas.map((p) => sd(ok.filter((r) => r.persona === p).map((r) => r.composite)) ** 2);
    const total = sd(ok.map((r) => r.composite)) ** 2;
    out.groups[key] = { personas: table, careful: vs, luck: { withinPersonaVariance: r2(mean(within) * 1000) / 1000, totalVariance: r2(total * 1000) / 1000, skillShare: r2(1 - mean(within) / (total || 1)) } };
  }
  /* Events: how often each card and model event fires per key day, over the normal personas (not probes). */
  const normal = all.filter((r) => !r.crashed && !r.persona.startsWith("probe:"));
  for (const species of ["puppy", "kitten"]) {
    const rs = normal.filter((r) => r.job.species === species);
    if (!rs.length) continue;
    const days = rs.reduce((a, r) => a + (r.job.mode === "live" ? r.job.days : r.job.keyDays || 3), 0);
    const cards = {}, emergent = {}, runsWith = {};
    for (const r of rs) {
      for (const [k, v] of Object.entries(r.cards || {})) { cards[k] = (cards[k] || 0) + v; runsWith[k] = (runsWith[k] || 0) + 1; }
      for (const [k, v] of Object.entries(r.emergent || {})) emergent[k] = (emergent[k] || 0) + v;
    }
    const D0 = D && D[species];
    const neverCards = D0 ? Object.keys(D0.cards).filter((k) => !cards[k]) : [];
    const neverEmergent = D0 ? Object.keys(D0.emergent).filter((k) => !emergent[k]) : [];
    out.events[species] = {
      days, cardsPerDay: Object.fromEntries(Object.entries(cards).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, r2(v / days)])),
      runsWithCard: Object.fromEntries(Object.entries(runsWith).map(([k, v]) => [k, r2(v / rs.length)])),
      emergentPerDay: Object.fromEntries(Object.entries(emergent).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, r2(v / days)])),
      neverCards, neverEmergent
    };
    /* Cards shown at odd moments: while the player is away, or at night (not a night card). */
    const odd = {};
    for (const r of rs) for (const c of r.cardsAt || []) {
      const def = D0 && D0.cards[c.card];
      const why = c.away ? "awayFromHome" : c.night && !(def && (def.night || def.health || c.card === "firstNight")) ? "atNight" : c.activity && !(def && def.health) ? "during " + c.activity : null;
      if (why) { const k = c.card + " " + why; odd[k] = (odd[k] || 0) + 1; }
    }
    out.timings.push({ species, odd });
    /* Needs pinned at 100 (or 0) while the animal is awake in the day, per persona: share of awake minutes, and the longest run. */
    const needs = {};
    for (const p of [...new Set(rs.map((r) => r.persona))]) {
      const ps = rs.filter((r) => r.persona === p), awake = ps.reduce((a, r) => a + r.awake, 0) || 1, row = {};
      for (const k of NEEDS) {
        const max = ps.reduce((a, r) => a + r.needAt[k].max, 0) / awake, longest = Math.max(...ps.map((r) => r.needAt[k].longestMax));
        if (max >= 0.01 || longest >= 60) row[k] = { atMax: r2(max), longest };
      }
      needs[p] = row;
    }
    out.needs[species] = needs;
    const fr = {};
    for (const p of [...new Set(rs.map((r) => r.persona))]) {
      const ps = rs.filter((r) => r.persona === p && r.job.mode === "quick");
      if (!ps.length) continue;
      const v = (k) => ps.map((r) => r.firsts[k]).filter((x) => x != null);
      fr[p] = { card: r2(q(v("card"), 0.5)), signal: r2(q(v("signal"), 0.5)), emergent: r2(q(v("emergent"), 0.5)), noCardShare: r2(1 - v("card").length / ps.length) };
    }
    out.firsts[species] = fr;
  }
  /* Action refusals (ok: false), to spot commands that can never work. */
  const failed = {};
  for (const r of normal) for (const [k, v] of Object.entries(r.failed || {})) failed[k] = (failed[k] || 0) + v;
  out.failedActions = Object.fromEntries(Object.entries(failed).sort((a, b) => b[1] - a[1]).slice(0, 25));
  return out;
}

/* ---------- Thresholds (CI) ---------- */
export const THRESHOLDS = {
  /* The careful player beats the punisher by a clear margin (0.1 on the composite) in at least this share of seeds. */
  carefulBeatsPunisherBy10: 0.99,
  /* ... and beats each clearly poorer-care persona on average by at least this much (night owl: a smaller gap, it does care, late). */
  carefulMeanGapAtLeast: { punisher: 0.3, randomTapper: 0.1, minimumEffort: 0.1, busy: 0.1, nightOwl: 0.03 },
  /* A persona that does not give good care gets all four parts "as good as a careful carer" in at most this share of runs. */
  poorCareAllFourAsGoodAtMost: { punisher: 0, randomTapper: 0.02, minimumEffort: 0.02, busy: 0.02, nightOwl: 0.1, probe: 0.02 },
  /* Punishment never helps: the punisher's welfare and learning are never above the careful player's (share of seeds). */
  punisherNotBetterWelfareOrLearning: 0.99,
  /* Adding a telling-off to the minimum-effort routine always lowers the mean composite (by at least this much). */
  tellOffLowersBy: 0.05
};
/* Known gaps (docs/playtest.md): the over-feeder, the never-rewards player and the speed-runner score close to the careful
   player because the score does not (yet) count overfeeding, rewards on a quick trial, or a plan run without the player.
   They are reported but not held to a margin, so the check catches regressions rather than restating open design questions. */
export const KNOWN_GAPS = ["overFeeder", "neverRewards", "speedRunner"];

export function check(summary, T = THRESHOLDS) {
  const fails = [];
  const P = summary.problems;
  if (P.crashes.length) fails.push(P.crashes.length + " crashed runs, e.g. " + P.crashes[0]);
  if (P.errors.length) fails.push(P.errors.length + " errors, e.g. " + P.errors[0]);
  if (P.softlocks.length) fails.push(P.softlocks.length + " softlocks, e.g. " + P.softlocks[0]);
  if (P.invariants.length) fails.push(P.invariants.length + " invariant breaks, e.g. " + P.invariants[0]);
  if (P.badLines.length) fails.push(P.badLines.length + " lines with unfilled words, e.g. " + P.badLines[0]);
  for (const [key, g] of Object.entries(summary.groups)) {
    const pun = g.careful.punisher;
    if (pun && pun.beatsBy10 < T.carefulBeatsPunisherBy10) fails.push(key + ": careful beats the punisher by 0.1 in only " + pun.beatsBy10 + " of seeds");
    if (pun && (pun.welfareNotWorse < T.punisherNotBetterWelfareOrLearning || pun.learningNotWorse < T.punisherNotBetterWelfareOrLearning)) fails.push(key + ": the punisher's welfare or learning beat the careful player's (" + pun.welfareNotWorse + ", " + pun.learningNotWorse + ")");
    for (const [p, gap] of Object.entries(T.carefulMeanGapAtLeast)) { const v = g.careful[p]; if (v && v.meanGap < gap) fails.push(key + ": careful beats " + p + " by only " + v.meanGap + " on average (want " + gap + ")"); }
    for (const [p, row] of Object.entries(g.personas)) {
      const lim = p.startsWith("probe:") ? T.poorCareAllFourAsGoodAtMost.probe : T.poorCareAllFourAsGoodAtMost[p];
      if (lim != null && row.allFourAsGood > lim) fails.push(key + ": " + p + " got all four parts 'as good' in " + row.allFourAsGood + " of runs (limit " + lim + ")");
    }
    const tell = g.personas["probe:tellOff"], min = g.personas.minimumEffort;
    if (tell && min && !(tell.mean <= min.mean - T.tellOffLowersBy)) fails.push(key + ": telling off did not lower the score (" + tell.mean + " against " + min.mean + ")");
  }
  return fails;
}

/* ---------- Report ---------- */
export function markdown(summary, secs) {
  const L = [];
  L.push(`# Playtest report`, ``, `${summary.runs} runs over ${summary.configs} configurations in ${secs} s.`, ``);
  for (const [key, g] of Object.entries(summary.groups)) {
    L.push(`## ${key}`, ``, `| Persona | n | mean | sd | p5 | median | p95 | welfare | decisions | respons. | learning | all 4 as good | accidents played (carer) | stress | trust |`, `|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
    for (const [p, r] of Object.entries(g.personas)) L.push(`| ${p} | ${r.n} | ${r.mean} | ${r.sd} | ${r.p5} | ${r.median} | ${r.p95} | ${r.welfare} | ${r.decisions} | ${r.responsiveness} | ${r.learning} | ${r.allFourAsGood} | ${r.playedAccidents} (${r.carerAccidents}) | ${r.avgStress} | ${r.trust} |`);
    L.push(``, `Skills evidence earned (share of runs):`, ``);
    for (const [p, r] of Object.entries(g.personas)) if (!p.startsWith("probe:")) L.push(`- ${p}: ${Object.entries(r.evidence).map(([k, v]) => k + " " + v).join(", ") || "none"}`);
    L.push(``, `Careful against each: share of seeds where careful scores higher, by 0.1 or more, and the mean gap.`, ``, `| Persona | n | beats | beats by 0.1 | mean gap | careful welfare not worse | careful learning not worse |`, `|---|---|---|---|---|---|---|`);
    for (const [p, v] of Object.entries(g.careful)) L.push(`| ${p} | ${v.n} | ${v.beats} | ${v.beatsBy10} | ${v.meanGap} | ${v.welfareNotWorse} | ${v.learningNotWorse} |`);
    L.push(``, `Luck against skill: variance within a persona (seed only) ${g.luck.withinPersonaVariance}, total ${g.luck.totalVariance}; share of the spread explained by the player: ${g.luck.skillShare}.`, ``);
  }
  for (const [sp, e] of Object.entries(summary.events)) {
    L.push(`## Events (${sp}, ${e.days} played days)`, ``, `Cards per day: ${JSON.stringify(e.cardsPerDay)}`, ``, `Model events per day: ${JSON.stringify(e.emergentPerDay)}`, ``, `Cards that never came up: ${e.neverCards.join(", ") || "none"}`, ``, `Model events that never happened: ${e.neverEmergent.join(", ") || "none"}`, ``);
  }
  for (const t of summary.timings) L.push(`Cards at odd moments (${t.species}): ${JSON.stringify(t.odd)}`, ``);
  for (const [sp, n] of Object.entries(summary.needs)) L.push(`Needs while awake (${sp}): ${JSON.stringify(n)}`, ``);
  for (const [sp, f] of Object.entries(summary.firsts)) L.push(`Minutes to the first card, signal and model event on a quick trial (${sp}, median): ${JSON.stringify(f)}`, ``);
  L.push(`Refused commands: ${JSON.stringify(summary.failedActions)}`, ``);
  const P = summary.problems;
  L.push(`## Problems`, ``, `crashes ${P.crashes.length}, errors ${P.errors.length}, softlocks ${P.softlocks.length}, invariant breaks ${P.invariants.length}, bad lines ${P.badLines.length}`, ``);
  for (const k of Object.keys(P)) for (const x of P[k].slice(0, 8)) L.push(`- ${k}: ${x}`);
  return L.join("\n");
}

/* ---------- Command line and workers ---------- */
if (!isMainThread && workerData && workerData.worker) {
  parentPort.on("message", (m) => { if (!m) { process.exit(0); } parentPort.postMessage({ i: m.i, r: runJob(m.job) }); });
} else if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const ci = args.includes("--ci");
  const seeds = Number(arg("--seeds", ci ? 3 : 36));
  const workers = Number(arg("--workers", Math.min(4, availableParallelism())));
  const t0 = performance.now();
  const jobs = buildJobs({ seeds });
  const runs = await runJobs(jobs, workers);
  const { prepareData } = await import("../www/js/app/features/sim/data.js");
  const { SIM_DATA } = await import("../www/js/app/features/sim/defaults.generated.js");
  const { kittenData } = await import("../www/js/app/features/kitsim/data.js");
  const summary = analyse(runs, { puppy: prepareData(SIM_DATA), kitten: prepareData(kittenData.raw()) });
  const secs = Math.round((performance.now() - t0) / 100) / 10;
  const md = markdown(summary, secs);
  if (arg("--json")) writeFileSync(arg("--json"), JSON.stringify(summary, null, 1));
  if (arg("--md")) writeFileSync(arg("--md"), md);
  console.log(md);
  const fails = check(summary);
  if (fails.length) { console.log("\nTHRESHOLDS FAILED:\n- " + fails.join("\n- ")); process.exitCode = ci || args.includes("--strict") ? 1 : 0; }
  else console.log("\nAll thresholds pass.");
}
