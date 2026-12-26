/* The simulation engine: public API (spec 3, 11). Pure ES module, no DOM, no clock, no Math.random.
     const sim = createSim({ seed, ageDays, traits, difficulty });
     sim.step(minutes)    -> { minutes, stoppedBy }   advance simulated minutes
     sim.act(action)      -> { ok, line, ... }        a player command (spec 7.2)
     sim.getView()        -> plain object for the UI  (pose, body language, indicators, Puppy log, card)
     sim.serialize() / deserialize(saved)            exact resume, same RNG
     sim.on(type, fn)                                 events: decision, decided, event, condition, line, day
   Same seed + same input log = same result on every device. */
import { SIM_DATA } from "./defaults.generated.js";
import { prepareData } from "./data.js";
import { migrateSimState, STATE_VERSION } from "./migrate.js";
import { ageDays, ageValues, checkInvariants, createState, dayIndex, isNightClock, learningSnapshot, logEvent, minuteOfDay, newStats } from "./state.js";
import { computeContext, initWorld, planDay, tickVisitor, tickWorld, visitorLeaves } from "./world.js";
import { hourTick, updateNeeds, addPulse } from "./needs.js";
import { behaviourTick, compileBehaviours, startBehaviour, utilities } from "./behaviour.js";
import { aloneTick, scentTick } from "./learning.js";
import { cardView, conditionsTick, directorTick, dropUnknownCards, hazardFound, planMilestones } from "./events.js";
import { buildView, ladderRung, speciesView } from "./bodylang.js";
import { ACTIONS, availableActions, endActivity } from "./actions.js";
import { hash32 } from "./rng.js";
import { englishWords } from "./words.js";

export { migrateSimState };

/* The data a sim uses when none is given: the bundled English, or the same with a translation of its wording laid
   over it (data.js, localiseSimData), which the app sets once at start-up before any sim is made. */
let DEFAULT_DATA = SIM_DATA;
export function useSimData(raw) { DEFAULT_DATA = raw || SIM_DATA; }
export const simDefaultData = () => DEFAULT_DATA;

export function createSim(opts = {}) {
  const raw = opts.data || DEFAULT_DATA;
  const D = prepareData(raw);
  const s = createState(D, opts);
  if (D.rules && D.rules.init) D.rules.init(s, D, opts); /* another species' own state (data.js, registerSpecies) */
  /* The options, kept so the careful carer can replay the same puppy (spec 9.1). */
  s.origin = JSON.parse(JSON.stringify(Object.assign({}, opts, { data: undefined })));
  s.trialShape = [];
  s.learningStart = learningSnapshot(s, D);
  const sim = new Sim(D, s);
  sim.rawData = raw;
  if (typeof opts.words === "function") sim.words = opts.words;
  initWorld(s, D);
  planMilestones(sim);
  sim.refreshContext();
  return sim;
}

export function deserialize(saved, opts = {}) {
  const raw = opts.data || DEFAULT_DATA;
  const D = prepareData(raw);
  const obj = typeof saved === "string" ? JSON.parse(saved) : saved;
  const s = migrateSimState(JSON.parse(JSON.stringify(obj.state || obj)));
  const sim = new Sim(D, s);
  sim.rawData = raw;
  if (typeof opts.words === "function") sim.words = opts.words;
  dropUnknownCards(sim);
  sim.refreshContext();
  return sim;
}

export class Sim {
  constructor(D, s) {
    this.D = D;
    this.s = s;
    this.words = englishWords;
    this.listeners = Object.create(null);
    this.muted = 0;
    const compiled = compileBehaviours(D);
    this.rt = {
      ctx: {}, compiled, byId: Object.fromEntries(compiled.map((b) => [b.id, b])),
      age: null, ageDay: -1, diff: D.difficulty[s.difficulty], trigger: 0, ladder: { rung: 0, shown: 0 }, rung: 0,
      startle: false, cool: Object.create(null), cooldowns: Object.create(null), diarrhoea: false, recontext: false, lines: [],
      cooldownOk: (key, minutes) => { const last = this.rt.cooldowns[key]; if (last != null && s.t - last < minutes) return false; this.rt.cooldowns[key] = s.t; return true; }
    };
    this.refreshAge();
  }

  /* ---------- Events emitter ---------- */
  on(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); return () => this.off(type, fn); }
  off(type, fn) { const l = this.listeners[type]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
  emit(type, data) {
    if (this.muted) return;
    const l = this.listeners[type];
    if (l) for (const fn of l.slice()) fn(data, this);
    const all = this.listeners["*"];
    if (all) for (const fn of all.slice()) fn({ type, data }, this);
  }

  isLive() { return this.s.mode === "live"; }
  refreshAge() {
    const s = this.s, a = ageDays(s);
    if (this.rt.ageDay !== a) { this.rt.age = ageValues(this.D, a, s.difficulty, s.profile.size); this.rt.ageDay = a; }
  }
  refreshContext() { this.refreshAge(); computeContext(this); this.rt.ladder = ladderRung(this.s, this.D, this.rt.trigger); this.rt.rung = this.rt.ladder.rung; }

  /* ---------- Time ---------- */
  step(minutes = 1) {
    const s = this.s;
    let done = 0;
    while (done < minutes) {
      if (s.events.pending && !this.isLive()) return { minutes: done, stoppedBy: "decision" };
      this.stepMinute();
      done++;
    }
    return { minutes: done, stoppedBy: s.events.pending && !this.isLive() ? "decision" : null };
  }

  /* Steps until the given minute (used by replays and live catch-up). Decisions pause quick mode. */
  stepTo(t) { return this.step(Math.max(0, t - this.s.t)); }

  stepMinute() {
    const s = this.s, D = this.D, N = D.N, rt = this.rt;
    s.t++;
    rt.trigger = 0;
    const mod = minuteOfDay(s);
    if (mod === 0) this.newDay();
    if (s.t % 60 === 0) this.hourTick();
    if (mod === N.lightsOutMinute) this.lightsOut();
    if (mod === N.lightsOnMinute) this.lightsOn();
    this.activityTick();
    tickWorld(this);
    if (s.pendingMark && s.t - s.pendingMark.t >= 1) { s.marker = Math.max(0, s.marker - D.L.unpaidMarkerLoss); s.pendingMark = null; }
    if (s.fearLinks.player > D.T.fearOfPersonAbove && rt.ctx.playerPresent) rt.trigger = Math.max(rt.trigger, D.T.fearOfPersonTrigger * s.fearLinks.player);
    tickVisitor(this);
    const c = computeContext(this);
    updateNeeds(this, c);
    conditionsTick(this);
    aloneTick(this);
    this.crateTick();
    behaviourTick(this);
    if (D.rules && D.rules.minute) D.rules.minute(this);
    if (rt.recontext) { computeContext(this); rt.recontext = false; }
    rt.ladder = ladderRung(s, D, rt.trigger);
    rt.rung = rt.ladder.rung;
    this.signalTick();
    this.statsTick();
    directorTick(this);
  }

  newDay() {
    const s = this.s;
    this.refreshAge();
    planDay(s, this.D, dayIndex(s));
    if (s.flags.walkOkAt != null && s.t >= s.flags.walkOkAt) s.flags.walkOk = true;
    planMilestones(this);
    s.food.treatsToday = 0; s.food.mealsToday = 0;
    s.rewinds.day = 0;
  }

  hourTick() {
    const s = this.s, D = this.D;
    hourTick(this);
    scentTick(s, D);
    s.stressLog = s.stressLog || [];
    s.stressLog.push(s.stressHour || 0);
    if (s.stressLog.length > 24) s.stressLog.shift();
    s.stressHour = 0;
    let sum = 0; for (const x of s.stressLog) sum += x;
    if (s.stressLog.length >= D.T.chronicStressMinHours && sum / (s.stressLog.length * 60) > D.N.stressChronicAverageAbove) s.trust = Math.max(0, s.trust - D.N.stressChronicTrustLossPerHour);
  }

  lightsOut() {
    if (this.D.rules && this.D.rules.lightsOut) return this.D.rules.lightsOut(this);
    const s = this.s, D = this.D, L = D.L;
    if (s.player.away) ACTIONS.comeBack(this, {});
    if (s.activity) endActivity(this, "lightsOut");
    if (s.visitor) visitorLeaves(this, "bedtime");
    s.night = true;
    s.player.asleep = true; s.player.room = "bedroom";
    s.nightSaved = { kitchenLiving: s.world.doors.kitchenLiving.open, livingHall: s.world.doors.livingHall.open, gardenDoor: s.world.doors.gardenDoor.open };
    s.world.doors.gardenDoor.open = false;
    if (s.bed.place === "bedroom") s.room = "bedroom";
    else { s.room = s.bed.place === "landing" ? "hall" : s.bed.place === "hall" ? "hall" : "kitchen"; s.world.doors.kitchenLiving.open = false; s.world.doors.livingHall.open = false; }
    if (s.crate.night && s.bed.place !== "bedroom") { s.crate.closed = true; s.crate.closedSince = s.t; s.crate.closedUntil = null; }
    /* Away from you at night, and moves made too fast, add stress (S61, S62, S63). */
    const step = L.bedPlaceSteps[s.bed.place] || 0;
    const maxStep = Math.max(...Object.values(L.bedPlaceSteps));
    if (step > 0) this.addStress(D.N.nightAloneStress * step / maxStep * (1 - Math.min(D.N.nightSeparationAdaptMax, s.bed.nightsAtPlace * D.N.nightSeparationAdaptPerNight)));
    if (s.bed.tooFast) { this.addStress(L.bedMoveTooFastStress); s.bed.tooFast = false; }
    /* A scenario that left the crate or the night harder (scenarios.json carry, nightStressAdd) adds worry at bedtime apart from you. */
    if (step > 0 || s.crate.closed) for (const cd of D.carryList || []) if (cd.nightStressAdd && s.carry && s.carry[cd.id]) this.addStress(s.carry[cd.id] * cd.nightStressAdd);
    s.bed.nightsAtPlace++;
    s.nightSleep = { start: s.t, minutes: 0, wakings: 0, last: s.nightSleep ? s.nightSleep.last : null };
    if (s.beh.id !== "sleep") startBehaviour(this, "sleep");
    this.refreshContext();
  }

  lightsOn() {
    const s = this.s;
    if (!s.night) return;
    if (this.D.rules && this.D.rules.lightsOn) { this.D.rules.lightsOn(this); this.rollDay(); this.refreshContext(); return; }
    s.night = false;
    s.player.asleep = false; s.player.room = "kitchen";
    if (s.nightSaved) { Object.assign(s.world.doors.kitchenLiving, { open: s.nightSaved.kitchenLiving }); s.world.doors.livingHall.open = s.nightSaved.livingHall; s.nightSaved = null; }
    s.world.doors.kitchenLiving.open = true; s.world.doors.livingHall.open = true;
    if (s.crate.closed && s.crate.night) { s.crate.closed = false; s.crate.closedSince = null; }
    s.room = "kitchen";
    s.nightAwake = null;
    const ns = s.nightSleep;
    if (ns && ns.start != null) { ns.last = { minutes: ns.minutes, wakings: ns.wakings, goodNight: ns.minutes >= this.D.N.goodNightHours * 60 }; s.day.nightSleepMinutes = ns.minutes; }
    if (s.beh.id === "sleep") startBehaviour(this, "settle");
    this.rollDay();
    this.refreshContext();
  }

  /* Debrief days run from wake-up to wake-up, like the live trial. */
  rollDay() {
    const s = this.s;
    s.days.push(Object.assign({ endT: s.t, ageDays: ageDays(s) }, s.day));
    if (s.days.length > 40) s.days.shift();
    s.day = newStats();
    this.emit("day", s.days[s.days.length - 1]);
  }

  activityTick() {
    const s = this.s, a = s.activity;
    if (a && s.t >= a.until) endActivity(this, "time");
    const away = s.player.away;
    if (away && s.t >= away.until) ACTIONS.comeBack(this, { auto: true });
    if (s.crate.closed && s.crate.closedUntil != null && s.t >= s.crate.closedUntil) ACTIONS.crate(this, { door: "open", auto: true });
  }

  crateTick() {
    const s = this.s, cr = s.crate;
    if (!cr.closed || s.night || cr.closedSince == null) return;
    const d = s.t - cr.closedSince;
    if (d > cr.doorT && s.beh.id !== "sleep") {
      this.addStress(this.D.T.crateOverStressPerMinute);
      if (s.needs.stress > this.D.T.crateDistressStressAbove && !cr.distressLogged) { cr.distressLogged = true; cr.assoc = Math.max(-1, cr.assoc - this.D.L.bedAssocLoss.shutInDistressed); }
    }
  }

  signalTick() {
    const s = this.s, D = this.D, c = this.rt.ctx, cap = D.SC.responseCapMinutes;
    const awake = s.beh.id !== "sleep";
    if (awake && !s.night && !c.inGarden && !s.activity && c.toiletNeed >= D.N.toiletUrgentAt) this.openSignal("toilet");
    if (this.rt.ladder.shown >= 1 && awake) this.openSignal("ladder");
    else if (s.signals.open.ladder != null && this.rt.ladder.shown === 0) this.closeSignal("ladder", "selfResolved");
    if (s.signals.open.crying != null && s.beh.id !== "cry" && !s.nightAwake) this.closeSignal("crying", "selfResolved");
    for (const k of Object.keys(s.signals.open)) if (s.t - s.signals.open[k] >= cap) this.closeSignal(k, "missed");
    /* Door signal ignored: the door habit fades (spec 3.6.4). */
    if (s.last.signalDoor != null && s.t - s.last.signalDoor > D.L.doorHabitWindowMinutes + 1 && !(s.activity && s.activity.kind === "trip")) {
      if (s.last.trip == null || s.last.trip < s.last.signalDoor) { const h = s.habits["goToDoor|bladder"] || 0; s.habits["goToDoor|bladder"] = h - D.L.beta * h; }
      s.last.signalDoor = null;
    }
  }

  statsTick() {
    const s = this.s, D = this.D, n = s.needs, N = D.N, asleep = s.beh.id === "sleep";
    for (const st of [s.stats, s.day]) {
      st.minutes++;
      if (asleep) st.sleepMinutes++; else st.awakeMinutes++;
      st.stressSum += n.stress;
      if (n.stress > st.maxStress) st.maxStress = n.stress;
    }
    if (s.night && asleep && s.nightSleep) s.nightSleep.minutes++;
    s.stressHour = (s.stressHour || 0) + n.stress;
    const U = N.urgentNeedAt;
    /* Needs are felt awake; asleep, only stress counts (spec 9.1 "no urgent need and stress under 40"). */
    const ok = n.stress < N.welfareStressBelow && (asleep || (n.hunger < U && n.thirst < U && n.bladder < U && n.bowel < U && n.social < U && n.boredom < U && n.sleepPressure < U));
    if (ok) { s.stats.welfareOk++; s.day.welfareOk++; if (!asleep) { s.stats.welfareOkAwake++; s.day.welfareOkAwake++; } }
  }

  /* ---------- Signals and responsiveness (spec 9.1) ---------- */
  openSignal(type) {
    const s = this.s;
    if (s.signals.open[type] != null) return;
    s.signals.open[type] = s.t;
    if (type === "toilet") { s.signals.lastToiletSignal = s.t; s.stats.toiletSignals++; s.day.toiletSignals++; }
    if (type === "ladder") { s.stats.ladderSignals++; s.day.ladderSignals++; }
  }
  closeSignal(type, how) {
    const s = this.s, t0 = s.signals.open[type];
    if (t0 == null) return;
    delete s.signals.open[type];
    const lat = s.signals.latencies[type];
    let v = null;
    if (how === "helped") { v = s.t - t0; s.stats.signalsAnswered++; s.day.signalsAnswered++; }
    else if (how === "missed") v = this.D.SC.responseCapMinutes;
    if (v != null) { lat.push(v); s.day.lat.push(v); }
    if (lat.length > 400) lat.splice(0, lat.length - 400);
  }
  /* An action that answers the open signals it helps with (scoring.json signals), except those listed in notFor. */
  helpful(actionType, notFor) {
    const map = this.D.SC.signals;
    for (const type of Object.keys(map)) if (this.s.signals.open[type] != null && map[type].includes(actionType) && !(notFor && notFor.includes(type))) this.closeSignal(type, "helped");
  }

  /* ---------- Helpers used by the modules ---------- */
  addStress(v) { const n = this.s.needs; n.stress = Math.max(0, Math.min(100, n.stress + v)); }
  pulse(need, amount, delay, spread) { addPulse(this.s, need, amount, delay, spread); }
  wake(reason) {
    const s = this.s;
    if (s.beh.id !== "sleep" || s.night) return;
    this.rt.startle = true;
    startBehaviour(this, "settle");
    s.beh.minUntil = s.t;
    logEvent(s, "woken", { reason });
  }
  ledger(label, amount) { if (!amount) return; this.s.ledger.push({ t: this.s.t, label: this.text(label), amount }); }
  /* Wording: a plain string, or an L(key, vars) descriptor looked up with this.words (see words.js). */
  text(x) { return x == null ? x : typeof x === "string" ? x : this.words(x.key, x.vars); }
  line(text) { this.rt.lines.push({ t: this.s.t, text }); if (this.rt.lines.length > this.D.T.liveLinesKept) this.rt.lines.shift(); this.emit("line", { t: this.s.t, text }); }
  emergent(id, vars) {
    const s = this.s, def = this.D.emergent[id];
    logEvent(s, "emergent", Object.assign({ id }, vars));
    if (!def) return;
    const text = String(def.text).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
    this.line(text);
    this.emit("event", { id, text, debrief: def.debrief, lesson: def.lesson, sourceIds: def.sourceIds, vars });
  }
  hazardFound(h) { hazardFound(this, h); }
  startActivity(a) {
    const s = this.s;
    if (s.activity) endActivity(this, "replaced");
    s.activity = Object.assign({ since: s.t }, a, { until: s.t + Math.max(1, Math.round(a.minutes || 1)) });
    delete s.activity.minutes;
  }
  cardView() { return cardView(this); }
  availableActions() { return availableActions(this); }

  /* ---------- Player commands (spec 7.2): every input method produces these ---------- */
  act(action) {
    const s = this.s;
    /* Another species may add commands or replace some (data.js, registerSpecies). */
    const own = this.D.rules && this.D.rules.actions, fn = (own && own[action && action.type]) || (action && ACTIONS[action.type]);
    if (!action || !fn) return { ok: false, reason: "unknownAction" };
    if (!action.fromCard) {
      const rec = { t: s.t, a: action };
      s.inputs.push(JSON.parse(JSON.stringify(rec)));
    }
    const r = fn(this, action) || { ok: true };
    if (r.line && typeof r.line === "object") { r.lineKey = r.line.key; r.line = this.text(r.line); }
    if (r.line) this.line(r.line);
    this.refreshContext();
    return r;
  }

  getView(opts) { this.refreshContext(); return speciesView(this, buildView(this, opts)); }
  utilities() { return utilities(this); }
  invariants() { return checkInvariants(this.s); }

  /* ---------- Saving ---------- */
  serialize() { return { format: "trialrun-sim", v: STATE_VERSION, state: JSON.parse(JSON.stringify(this.s)) }; }
  hash() { const str = JSON.stringify(this.s); let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }

  /* Gentle only: go back an hour, up to the day's allowance (spec 3.10). The UI keeps the snapshots. */
  canRewind() { return this.s.rewinds.day < this.rt.diff.rewindsPerDay; }
}

/* Replays an input log from a fresh start: the basis of "What if?", bug reports and golden tests. */
export function replay(opts, inputs, untilT) {
  const sim = createSim(opts);
  sim.muted++;
  for (const rec of inputs) {
    while (sim.s.t < rec.t) { const r = sim.step(rec.t - sim.s.t); if (r.stoppedBy && sim.s.t < rec.t) break; }
    sim.act(rec.a);
  }
  if (untilT != null) while (sim.s.t < untilT) { const r = sim.step(untilT - sim.s.t); if (r.stoppedBy) break; }
  sim.muted--;
  return sim;
}

export const isNight = (sim) => isNightClock(sim.D, minuteOfDay(sim.s));
export { hash32 };

/* Replays recorded inputs from a saved state (a key day's start, an hourly mark) up to untilT. Used for
   rewinds and "What if?" (spec 8.9). When a card is open and the next input is not for now, onStuck(sim)
   answers it (by default the first option), so a changed choice that brings a new card cannot stall. */
export function replayFrom(saved, inputs, untilT, opts = {}) {
  const sim = deserialize(saved, opts);
  sim.muted++;
  const stuck = opts.onStuck || ((x) => { const c = x.cardView(); if (c) x.act({ type: "decide", option: c.options[0].id }); });
  const go = (to) => {
    let guard = 0;
    while (sim.s.t < to && guard++ < 100000) {
      const r = sim.step(to - sim.s.t);
      if (r.stoppedBy && sim.s.t < to) stuck(sim);
    }
  };
  for (const rec of inputs) {
    if (rec.t < sim.s.t) continue;
    if (untilT != null && rec.t > untilT) break;
    go(rec.t);
    sim.act(rec.a);
  }
  if (untilT != null) go(untilT);
  sim.muted--;
  return sim;
}
