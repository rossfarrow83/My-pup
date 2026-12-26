/* Events and storylines (spec 5): scripted milestones with trigger windows, emergent events from the
   model, decision cards with costs and rubric grades, health conditions with kind resolutions, and the
   always-available "Phone the vet". No condition ever leads to death or visible injury. */
import { L } from "./words.js";
import { STREAMS, draw, hash32 } from "./rng.js";
import { addNeed, ageDays, dayIndex, logEvent, trialDay } from "./state.js";
import { credit, exposure, learningFactor } from "./learning.js";
import { visitorArrives } from "./world.js";
import { startBehaviour } from "./behaviour.js";

const GRADE_ORDER = { best: 0, good: 1, poor: 2, harmful: 3 };

/* ---------- Planning a day's milestones ---------- */
export function planMilestones(sim) {
  const s = sim.s, D = sim.D, day = dayIndex(s), base = day * 1440 - s.startMinute, age = ageDays(s);
  const plan = [], pooled = Object.create(null);
  /* The practice room plays one scenario on its own: no other milestones (scenarios.js queues its beats). */
  if (s.scen && s.scen.practice) { s.events.dayPlan = plan; return; }
  for (const m of D.milestones) {
    if (s.events.fired[m.id]) continue;
    const w = m.when;
    let ok = false;
    if (w.trialDay != null) ok = trialDay(s) === w.trialDay && (s.keyDay == null || s.keyDay === 1);
    /* A key-day milestone happens on that key day. Outside a key-day trial (live) it happens on that trial day; in a
       quick trial's time skip (keyDayAges set, keyDay null) it waits for its key day rather than firing unseen. */
    if (w.keyDay != null) ok = ok || (s.keyDay != null ? s.keyDay === w.keyDay && s.keyDayStart === day : !(s.keyDayAges && s.keyDayAges.length) && trialDay(s) === (w.orTrialDay || w.keyDay));
    if (w.ageDaysFrom != null) {
      const from = Math.max(w.ageDaysFrom, s.ageAtStart), to = w.ageDaysTo;
      if (from <= to) {
        const chosen = w.seededDay ? from + Math.floor(draw(s.seed, STREAMS.events, from, hashId(m.id)) * (to - from + 1)) : from;
        ok = age === chosen || (s.keyDay != null && age >= from && age <= to && s.keyDayStart === day);
      }
    }
    if (ok && w.requires && !w.requires.every((f) => s.flags[f])) ok = false;
    if (ok && w.maxAgeDays != null && age > w.maxAgeDays) ok = false;
    if (!ok) continue;
    /* A pool's milestone (the life events) is only a candidate: the pick below decides. */
    if (w.pool && D.pools[w.pool]) { (pooled[w.pool] || (pooled[w.pool] = [])).push(m); continue; }
    const at = base + w.minuteFrom + Math.floor(draw(s.seed, STREAMS.events, day, hashId(m.id) ^ 7) * Math.max(1, w.minuteTo - w.minuteFrom));
    if (at + D.director.maxDelayMinutes < s.t) continue;
    plan.push({ id: m.id, at });
  }
  /* Each pool gives at most perDay of its candidates due today, picked by a seeded draw (the same every time for a seed
     and day), so a trial meets some of them and another trial others. Nothing here runs without a pool. */
  for (const pid of Object.keys(pooled)) {
    const cands = pooled[pid].slice(), n = Math.max(0, Math.floor(D.pools[pid].perDay || 1));
    for (let k = 0; k < n && cands.length; k++) {
      const m = cands.splice(Math.floor(draw(s.seed, STREAMS.events, day * 8 + k, hashId("pool:" + pid)) * cands.length), 1)[0], w = m.when;
      const at = base + w.minuteFrom + Math.floor(draw(s.seed, STREAMS.events, day, hashId(m.id) ^ 7) * Math.max(1, w.minuteTo - w.minuteFrom));
      if (at + D.director.maxDelayMinutes >= s.t) plan.push({ id: m.id, at });
    }
  }
  /* Parvovirus on the player's own puppy: only in Realistic or live, and only after two explicit choices against advice. */
  const cond = D.conditions.parvo;
  if (sim.rt.diff.allowParvoPath && s.flags.skippedVaccine && s.flags.publicBeforeOk && !s.health.conditions.some((c) => c.id === "parvo")) {
    if (draw(s.seed, STREAMS.events, day, 4242) < cond.chancePerDay) plan.push({ id: "__parvo", at: base + 600 });
  }
  s.events.dayPlan = plan.sort((a, b) => a.at - b.at);
}

function hashId(str) { let h = 7; for (let i = 0; i < str.length; i++) h = (h * 33 + str.charCodeAt(i)) | 0; return h >>> 0; }

/* ---------- The director: one card at a time, spaced out (spec 5.1) ---------- */
export function directorTick(sim) {
  const s = sim.s, D = sim.D, E = s.events, dir = D.director;
  if (E.pending) {
    if (sim.isLive() && s.t - E.pending.shownAt >= dir.liveCardExpiresMinutes) expireCard(sim);
    return;
  }
  for (let i = E.followUps.length - 1; i >= 0; i--) {
    const f = E.followUps[i];
    if (s.t < f.at) continue;
    E.followUps.splice(i, 1);
    if (f.start) startCondition(sim, f.start, f.vars || {});
    else E.queue.push({ card: f.card, vars: f.vars || {}, health: !f.scene, scene: !!f.scene, at: f.at });
  }
  if (E.dayPlan) while (E.dayPlan.length && E.dayPlan[0].at <= s.t) {
    const p = E.dayPlan.shift();
    if (p.id === "__parvo") { startCondition(sim, "parvo", {}); continue; }
    E.queue.push({ card: p.id, vars: {}, milestone: true, at: p.at });
  }
  if (!E.queue.length) return;
  /* While the player is out, every card waits until they are back (nobody can answer it); a milestone's time to be
     skipped (maxDelayMinutes) starts again from the moment they are home. */
  if (s.player.away) { for (const q of E.queue) if (q.milestone && q.at < s.t) q.at = s.t; return; }
  /* Health cards first, then the next beat of a scenario already under way (it follows the beat before at its own
     time: at the vet, at night, in the middle of something); then the oldest. */
  const rank = (q) => (q.health ? 2 : q.scene ? 1 : 0);
  E.queue.sort((a, b) => rank(b) - rank(a) || a.at - b.at);
  const next = E.queue[0];
  const urgent = next.health || next.scene;
  const busy = s.activity && !urgent;
  const spaced = s.t - E.lastCardAt >= dir.minCardGapMinutes && s.t >= E.quietUntil;
  if (s.night && !urgent) {
    const def = D.cards[next.card];
    if (!(def && (def.id === "firstNight" || def.night))) return;
  }
  if (!urgent && (busy || !spaced)) {
    if (next.milestone && s.t - next.at > dir.maxDelayMinutes) { E.queue.shift(); logEvent(s, "milestoneSkipped", { id: next.card }); }
    return;
  }
  if (urgent && s.t - E.lastCardAt < 1) return;
  E.queue.shift();
  showCard(sim, next);
}

function showCard(sim, q) {
  const s = sim.s, D = sim.D, def = D.cards[q.card];
  if (!def || !def.card) return;
  if (D.milestones.some((m) => m.id === q.card)) s.events.fired[q.card] = true;
  const vars = Object.assign({}, q.vars || {}, cardVars(sim, def));
  s.events.pending = { card: q.card, vars, shownAt: s.t, health: !!def.health };
  s.events.lastCardAt = s.t;
  logEvent(s, "card", { card: q.card });
  scenarioShown(sim, q.card, def, vars);
  sim.emit("decision", cardView(sim));
}

/* Numbers a card's text shows, read from the state when it opens: "varsFrom": { "minutes": "alone.T" } (rounded down). */
function cardVars(sim, def) {
  const out = {};
  for (const [k, path] of Object.entries(def.varsFrom || {})) out[k] = Math.max(1, Math.floor(getPath(sim.s, path) || 0));
  return out;
}
const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);

/* ---------- Life scenarios (scenarios.json) ---------- */
/* A scenario's beat opens: it is met, a gentle scenario keeps the puppy's reactions mild for a while, and the beat's
   onShow effects set the scene (rain, bangs outside, a waking in the night). */
function scenarioShown(sim, cardId, def, vars) {
  const s = sim.s, D = sim.D, sid = D.cardScenario[cardId];
  if (!sid) return;
  const sc = D.scenarios[sid];
  if (s.scen.met[sid] == null) { s.scen.met[sid] = s.t; logEvent(s, "scenario", { id: sid, started: true }); }
  if (sc.gentle) s.scen.gentleUntil = Math.max(s.scen.gentleUntil, s.t + (sc.gentleMinutes || 0));
  for (const e of def.onShow || []) applyEffect(sim, e, vars, def);
}

/* After a beat is answered: the next beat follows (in the practice room, every beat does), or the scenario is done. */
function scenarioDecided(sim, cardId, vars) {
  const s = sim.s, D = sim.D, sid = D.cardScenario[cardId];
  if (!sid) return;
  const chain = (s.scen.practice ? D.practiceChain : D.chain)[cardId];
  /* A beat marked afterReturn (coming home) waits until you are back from going out. */
  if (chain) { s.events.followUps.push({ card: chain.next, at: (chain.afterReturn && s.player.away ? Math.max(s.t, s.player.away.until) : s.t) + chain.afterMinutes, vars: vars || {}, scene: true }); return; }
  const ids = D.scenarios[sid].beatIds;
  if (ids[ids.length - 1] === cardId && s.scen.done[sid] == null) { s.scen.done[sid] = s.t; logEvent(s, "scenario", { id: sid, done: true }); }
}

/* Cards a save names that the data no longer has (a feature's scenario pack switched off since it was saved): the open
   card, the queue and the follow-ups drop them, so the game carries on without them. With the same data, nothing changes. */
export function dropUnknownCards(sim) {
  const E = sim.s.events, known = (id) => id == null || !!sim.D.cards[id];
  if (!E) return;
  if (E.pending && !known(E.pending.card)) E.pending = null;
  if (E.queue && E.queue.some((q) => !known(q.card))) E.queue = E.queue.filter((q) => known(q.card));
  if (E.followUps && E.followUps.some((f) => !known(f.card))) E.followUps = E.followUps.filter((f) => known(f.card));
  if (E.dayPlan && E.dayPlan.some((p) => p.id !== "__parvo" && !known(p.id))) E.dayPlan = E.dayPlan.filter((p) => p.id === "__parvo" || known(p.id));
}

export function queueCard(sim, card, vars, health) {
  const E = sim.s.events;
  if ((E.pending && E.pending.card === card) || E.queue.some((q) => q.card === card)) return;
  E.queue.push({ card, vars: vars || {}, health: !!health, at: sim.s.t });
}

const fill = (text, vars) => String(text || "").replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));

const isPhoneOpt = (o) => !!(o.isPhoneVet || /^phone/.test(o.id));

/* The order a card's options are shown in. In the data the best answer is nearly always written first, so a player who
   always took the first one would be graded "as good as a careful carer" without reading a card (found by the playtest,
   docs/playtest.md). The answers are shuffled, the same way every time for a seed and card (so replays and What if?
   match); "Phone the vet" keeps its place. */
export function optionOrder(sim, cardId) {
  const opts = sim.D.cards[cardId].card.options, free = [], slots = [];
  opts.forEach((o, i) => { if (!isPhoneOpt(o)) { free.push(o); slots.push(i); } });
  for (let i = free.length - 1; i > 0; i--) {
    const j = hash32(sim.s.seed, "cardOrder", cardId, i) % (i + 1);
    [free[i], free[j]] = [free[j], free[i]];
  }
  const out = opts.slice();
  slots.forEach((slot, k) => { out[slot] = free[k]; });
  return out;
}

/* The pending card as plain data for the UI. Grades are not shown to players. */
export function cardView(sim) {
  const s = sim.s, D = sim.D, p = s.events.pending;
  if (!p) return null;
  const def = D.cards[p.card];
  return {
    id: p.card, title: def.card.title, body: fill(def.card.body, p.vars), health: !!def.health, shownAt: p.shownAt,
    options: optionOrder(sim, p.card).map((o) => ({ id: o.id, label: fill(o.label, p.vars), costs: Object.assign({}, o.costs), phoneVet: !!(o.isPhoneVet || /^phone/.test(o.id)) }))
  };
}

/* ---------- Deciding ---------- */
export function decide(sim, optionId, { expired = false } = {}) {
  const s = sim.s, D = sim.D, p = s.events.pending;
  if (!p) return { ok: false, reason: "noCard" };
  const def = D.cards[p.card], opt = def.card.options.find((o) => o.id === optionId);
  if (!opt) return { ok: false, reason: "unknownOption" };
  s.events.pending = null;
  const isPhone = !!(opt.isPhoneVet || /^phone/.test(opt.id));
  s.decisions.push({ t: s.t, card: p.card, option: opt.id, grade: opt.grade, phoneVet: isPhone, expired, keyDay: s.keyDay || null, auto: !!sim.autoDeciding });
  s.playerMinutes += (opt.costs && opt.costs.timeMin) || 0;
  if (def.hard) s.events.quietUntil = s.t + D.director.quietAfterHardMinutes;
  logEvent(s, "decided", { card: p.card, option: opt.id, grade: opt.grade, expired });
  if (isPhone) { s.vetCalls.push({ t: s.t, needed: true, card: p.card, auto: !!sim.autoDeciding }); s.stats.vetCalls++; s.day.vetCalls++; }
  for (const e of opt.effects || []) applyEffect(sim, e, p.vars, def);
  scenarioDecided(sim, p.card, p.vars);
  sim.emit("decided", { card: p.card, option: opt.id });
  return { ok: true, why: opt.why, lesson: opt.lesson, line: opt.why };
}

function expireCard(sim) {
  const s = sim.s, def = sim.D.cards[s.events.pending.card];
  const opts = def.card.options;
  const fallback = opts.find((o) => o.onExpire) || opts.find((o) => /wait|nothing/.test(o.id)) || opts.slice().sort((a, b) => GRADE_ORDER[b.grade] - GRADE_ORDER[a.grade])[0];
  decide(sim, fallback.id, { expired: true });
}

/* ---------- Effects ---------- */
function setPath(obj, path, value, add, min, max) {
  const parts = path.split(".");
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] || (o[parts[i]] = {});
  const k = parts[parts.length - 1];
  let v = add ? (o[k] || 0) + value : value;
  if (min != null && v < min) v = min;
  if (max != null && v > max) v = max;
  o[k] = v;
}

/* Something a scenario leaves behind for later (scenarios.json "carry"): a value from 0 to 1, raised by poor handling and
   lowered by good handling. scaleBy scales it by a trait (a sensitive puppy is affected more). Its "state" entries move
   the model's own values with it (a habit, the crate's association, separation sensitivity); its categories make later
   meetings with those things more worrying (learning.js exposurePeak); carryChance raises a condition's chance. */
function carryForward(sim, e) {
  const s = sim.s, D = sim.D, R = D.scenarioRules, id = e.carry, cd = D.carry[id];
  if (!cd) throw new Error("Unknown carry " + id);
  let v = e.value;
  if (e.scaleBy) v *= R.scaleBase + (s.profile[e.scaleBy] || 0) * R.scaleTraitMul;
  const before = s.carry[id] || 0, after = Math.max(0, Math.min(1, before + v)), d = after - before;
  s.carry[id] = after;
  for (const st of cd.state || []) setPath(s, st.path, d * st.perUnit, true, st.min == null ? 0 : st.min, st.max == null ? 1 : st.max);
  if (d) logEvent(s, "carry", { id, from: Math.round(before * 1000) / 1000, to: Math.round(after * 1000) / 1000 });
}

/* The model's own night waking, started by a scenario's beat (the crate at night). */
function nightWaking(sim, reason) {
  const s = sim.s;
  if (!s.night || s.nightAwake) return;
  s.nightAwake = { since: s.t, reason };
  s.nightSleep.wakings++;
  s.stats.nightWakings++; s.day.nightWakings++;
  startBehaviour(sim, "cry");
}

export function applyEffect(sim, e, vars, def) {
  const s = sim.s, D = sim.D;
  switch (e.op) {
    case "ledger": sim.ledger(e.label, e.amount); break;
    case "playerTime": s.playerMinutes += e.minutes; break;
    case "set": setPath(s, e.path, e.value, false); break;
    case "add":
      if (e.path.startsWith("needs.")) addNeed(s, e.path.slice(6), e.value); else setPath(s, e.path, e.value, true, e.min, e.max);
      break;
    case "carry": carryForward(sim, e); break;
    /* A habit learned from the scenario: a gain goes through the learning rules (state factors, diminishing near 1). */
    case "habit": {
      const h = s.habits[e.key] || 0;
      if (e.value > 0) credit(s, e.key, e.value * learningFactor(s, D)); else s.habits[e.key] = Math.max(0, h + e.value);
      break;
    }
    /* Effects that depend on what the puppy has learned so far: { path, atLeast, then: [...], else: [...] }. */
    case "if": for (const x of (getPath(s, e.path) || 0) >= e.atLeast ? e.then || [] : e.else || []) applyEffect(sim, x, vars, def); break;
    case "until": setPath(s, e.path, s.t + e.minutes, false); break;
    case "weather": s.world.weather = { kind: e.kind, warm: false, bad: e.kind !== "dry" }; break;
    case "noise": s.world.noise = { id: e.noise, until: s.t + e.minutes }; break;
    case "nightWaking": nightWaking(sim, e.reason || "company"); break;
    case "flag": s.flags[e.flag] = e.value; break;
    case "action": {
      const a = Object.assign({ fromCard: true }, e.action);
      /* A length read from the state, such as "as long as it has coped with alone" (minutesFrom: "alone.T"). */
      if (e.minutesFrom) a.minutes = Math.max(1, Math.floor(getPath(s, e.minutesFrom) || 0));
      sim.act(a);
      break;
    }
    case "condition": {
      /* label: what it got hold of, for the health card's {hazard} (a scenario's own wording, translated with it) */
      if (e.label) vars = Object.assign({}, vars, { hazard: e.label });
      let chance = e.chance;
      if (e.chanceKey && def && def.chances) chance = def.chances[e.chanceKey];
      if (e.carryChance) chance += (s.carry[e.carryChance.carry] || 0) * e.carryChance.mul;
      if (draw(s.seed, STREAMS.outcomes, s.t, hashId(e.condition)) < chance) {
        if (e.condition === "tummyUpset") s.events.followUps.push({ card: null, at: s.t + D.T.tummyUpsetDelayMinutes, start: "tummyUpset" });
        else startCondition(sim, e.condition, vars || {});
      }
      break;
    }
    case "resolveCondition": resolveCondition(sim, e.condition, e.via, e); break;
    case "vetVisit": vetVisit(sim, e); break;
    case "expose": exposure(sim, Object.assign({ source: "card" }, e)); break;
    case "visitor": visitorArrives(sim, e); break;
    case "followUp": s.events.followUps.push({ card: e.card, at: s.t + e.afterMinutes, vars: vars || {} }); break;
    case "log": logEvent(s, "note", { text: e.text }); break;
    default: throw new Error("Unknown effect op " + e.op);
  }
}

/* ---------- Health conditions (spec 3.4.7, 5.4) ---------- */
export function startCondition(sim, id, vars) {
  const s = sim.s, def = sim.D.conditions[id];
  if (!def) return;
  if (def.difficulties && !def.difficulties.includes(s.difficulty)) return;
  if (s.health.conditions.some((c) => c.id === id && !c.resolvedAt)) return;
  s.health.conditions.push({ id, since: s.t, comfortDrop: def.comfortDrop || 0, resolvedAt: null, recoveredAt: null, via: null, vars: vars || {} });
  logEvent(s, "condition", { id, text: def.text });
  sim.emit("condition", { id, text: def.text });
  if (def.card) queueCard(sim, def.card, vars, true);
}

export function resolveCondition(sim, id, via, e) {
  const s = sim.s, def = sim.D.conditions[id];
  const c = s.health.conditions.find((x) => x.id === id && !x.resolvedAt);
  if (!c || !def) return;
  c.resolvedAt = s.t; c.via = via;
  const delayed = via === "vetDelayed";
  const dur = delayed ? def.delayedDurationMinutes || def.durationMinutes : via === "advice" ? def.durationMinutes * (def.adviceDurationMul || 1) : def.durationMinutes;
  /* A tummy upset runs its course from when it started; treatment sets the recovery from now. */
  c.recoveredAt = id === "tummyUpset" ? Math.max(s.t, c.since + dur) : s.t + dur;
  const bill = delayed ? def.delayedBill : def.bill;
  if ((via === "vet" || delayed) && bill) {
    const pay = s.health.insured ? Math.min(bill, sim.D.phoneVet.insuranceExcess) : bill;
    sim.ledger(s.health.insured ? L("sim.ledger.vetTreatmentExcess") : L("sim.ledger.vetTreatment"), pay);
    vetVisit(sim, { minutes: delayed ? sim.D.T.vetTreatmentDelayedMinutes : sim.D.T.vetTreatmentMinutes, carried: true, treats: true, label: null, amount: 0, treatment: true });
  }
  if (e && e.label && e.amount) sim.ledger(e.label, e.amount);
  const related = def.cards || [def.card];
  s.events.followUps = s.events.followUps.filter((f) => !(f.card && related.includes(f.card)));
  s.events.queue = s.events.queue.filter((q) => !related.includes(q.card));
  logEvent(s, "recovering", { id, via, home: true });
  sim.emit("condition", { id, recovering: true });
}

/* Conditions resolve kindly with time; a tummy upset settles on its own in 1 to 3 days (S40). */
export function conditionsTick(sim) {
  const s = sim.s;
  let diarrhoea = false;
  for (const c of s.health.conditions) {
    if (c.id === "tummyUpset" && !c.resolvedAt && s.t - c.since >= sim.D.conditions.tummyUpset.durationMinutes) { c.resolvedAt = s.t; c.recoveredAt = s.t; c.via = "time"; }
    if (c.id === "tummyUpset" && (!c.recoveredAt || s.t < c.recoveredAt)) diarrhoea = true;
  }
  sim.rt.diarrhoea = diarrhoea;
}

/* An off-screen vet visit: the puppy and player are out, handling is practised (or not). */
export function vetVisit(sim, e) {
  const s = sim.s, D = sim.D, V = D.world.vetVisit;
  if (e.amount) sim.ledger(e.label || L("sim.ledger.vetVisit"), e.amount);
  const handled = (s.handling.body + s.handling.ears + s.handling.mouth + s.handling.still) / 4;
  exposure(sim, { category: "vetHandling", intensity: handled > D.T.vetHandledAbove ? V.handlingIntensity : V.unhandledIntensity, minutes: D.T.vetHandlingExposureMinutes, canRetreat: false, paired: !!e.treats, forced: false, carried: !!e.carried, source: "vet" });
  if (!s.night && !s.activity) sim.startActivity({ kind: "vet", minutes: e.minutes || D.T.actionDefaults.vetMinutes });
}

/* "Phone the vet": always available, never penalised (spec 5.4). */
export function phoneVet(sim) {
  const s = sim.s, D = sim.D, p = s.events.pending;
  if (p) {
    const def = D.cards[p.card];
    const opt = def.card.options.find((o) => o.isPhoneVet) || def.card.options.find((o) => /^phone/.test(o.id));
    if (opt) { const r = decide(sim, opt.id); return Object.assign({ needed: true, text: D.phoneVet.neededText }, r); }
  }
  const active = s.health.conditions.find((c) => !c.resolvedAt);
  if (active) {
    s.vetCalls.push({ t: s.t, needed: true, condition: active.id }); s.stats.vetCalls++; s.day.vetCalls++;
    resolveCondition(sim, active.id, "vet");
    s.events.queue = s.events.queue.filter((q) => !q.health);
    return { ok: true, needed: true, text: D.phoneVet.neededText };
  }
  s.vetCalls.push({ t: s.t, needed: false }); s.stats.vetCalls++; s.day.vetCalls++;
  s.playerMinutes += D.phoneVet.notNeededMinutes;
  logEvent(s, "vetCall", { needed: false });
  return { ok: true, needed: false, text: D.phoneVet.notNeededText };
}

/* A hazard left in reach has been found (luck guard: only unfixed hazards can be found). */
export function hazardFound(sim, h) {
  const s = sim.s, D = sim.D, def = D.hazardMap[h.id];
  if (h.fixed || h.found) return;
  h.found = true;
  s.stats.hazardsFound++; s.day.hazardsFound++;
  sim.emergent("hazardFound", { hazard: def.label, hazardId: h.id });
  const vars = { hazard: def.label };
  if (def.kind === "ingest" || def.kind === "chemical") { h.fixed = true; startCondition(sim, "ingested", vars); }
  else if (def.kind === "cable") queueCard(sim, "cableNearMiss", vars, true);
  else if (def.kind === "swallow") {
    h.fixed = true;
    if (draw(s.seed, STREAMS.outcomes, s.t, 77) < D.T.swallowChance) startCondition(sim, "swallowedToy", vars);
    else logEvent(s, "note", { text: sim.text(L("sim.note.tookAway", { hazard: def.label })) });
  } else {
    h.fixed = true;
    logEvent(s, "note", { text: sim.text(L("sim.note.nearMiss", { why: def.why })) });
  }
}
