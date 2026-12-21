/* The command layer (spec 7.2). Gestures, buttons, keys, switches and bots all produce these commands;
   the simulation only sees commands, so the score cannot depend on the input method.
   Each handler returns { ok, line?, reason? }. 'line' is the change line for the UI (spec 6.4). */
import { STREAMS, draw } from "./rng.js";
import { addNeed, ageDays, logEvent } from "./state.js";
import { aloneEnd, aloneStart, attention, clean, exposure, handle, interrupt, punish, reward, trainCue } from "./learning.js";
import { decide, phoneVet } from "./events.js";
import { startBehaviour } from "./behaviour.js";
import { computeContext, visitorLeaves } from "./world.js";
import { interp } from "./curves.js";

import { L } from "./words.js";
const no = (reason, line) => ({ ok: false, reason, line });
const home = (s) => !s.player.away && !s.player.asleep;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function toPuppy(s) { s.player.room = s.room; }

/* A night waking answered calmly (a quiet trip out or brief comfort) counts once (spec 9.5). */
function nightHandled(s, calm) {
  if (s.nightAwake.handled) return;
  s.nightAwake.handled = true;
  if (calm) { s.stats.nightCalm++; s.day.nightCalm++; }
}

/* ---------- Ending timed activities ---------- */
export function endActivity(sim, why) {
  const s = sim.s, a = s.activity, D = sim.D;
  if (!a) return;
  s.activity = null;
  /* For the debrief timeline: what the puppy did with you, and when. */
  logEvent(s, "activity", { kind: a.kind, from: a.since, minutes: s.t - a.since, weed: !!a.weed });
  if (a.kind === "trip") {
    if (!a.weed && a.needAtStart) { s.stats.tripsNoWee++; s.day.tripsNoWee++; sim.emergent("tripNoWee", { weather: s.world.weather.kind }); }
    if (!a.doorWasOpen) s.world.doors.gardenDoor.open = false;
    if (a.night && s.night) {
      s.room = s.bed.place === "bedroom" ? "bedroom" : "kitchen";
      s.player.room = "bedroom"; s.player.asleep = true;
      s.nightAwake = null;
      sim.closeSignal("crying", "helped");
      if (!a.calm) s.habits["nightWake|company"] = clamp((s.habits["nightWake|company"] || 0) + D.T.nightCompanyHabitGain, 0, 1);
      startBehaviour(sim, "sleep");
    } else {
      s.room = "kitchen";
      if (s.player.room === "garden") s.player.room = "kitchen";
    }
  } else if (a.kind === "walk" || a.kind === "outing" || a.kind === "vet") {
    /* home again: the kitchen, or the room a species' rules name (the kitten's safe room) */
    s.room = sim.D.rules && sim.D.rules.homeRoom ? sim.D.rules.homeRoom(sim) : "kitchen"; s.player.room = s.room;
    logEvent(s, a.kind + "Home", { why });
  }
  sim.rt.recontext = true;
  void D;
}

/* ---------- Toilet trips ---------- */
function takeOut(sim, a = {}) {
  const s = sim.s, D = sim.D, W = D.world.tripFailChance, n = s.needs;
  if (s.player.away) return no("away");
  if (s.activity && s.activity.kind !== "trip") return no("busy");
  if (s.activity && s.activity.kind === "trip") return { ok: true, line: L("sim.line.alreadyOutside") };
  const night = s.night;
  if (night && !s.nightAwake && !a.force) return no("asleep", L("sim.line.asleepNight"));
  if (s.beh.id === "sleep" && !night) sim.wake("takenOut");
  const together = a.together !== false || night;
  const helped = together || a.umbrella || a.shelter;
  let p = s.world.weather.bad ? (helped ? W.badWeatherHelped : W.badWeatherAlone) : (together ? W.dryTogether : W.dryAlone);
  if (together && s.toiletReluctance > 0) p = 1 - (1 - p) * (1 - Math.min(D.L.reluctanceFailCap, s.toiletReluctance * D.L.reluctanceFailMul));
  const fail = draw(s.seed, STREAMS.outcomes, s.t, 101 + s.stats.trips) < p;
  const doorWasOpen = s.world.doors.gardenDoor.open;
  s.world.doors.gardenDoor.open = true;
  s.room = "garden";
  s.player.room = together ? "garden" : "kitchen";
  if (night) { s.player.asleep = false; s.playerSleepLostMinutes += D.T.playerMinutes.nightTrip; }
  const needAtStart = n.bladder >= D.N.gardenWeeFrom || n.bowel >= D.N.gardenPooFrom;
  sim.startActivity({ kind: "trip", minutes: D.world.trip.minutes, together, fail, weed: false, needAtStart, doorWasOpen, night, calm: a.calm !== false });
  s.last.trip = s.t; s.last.tripStart = s.t;
  s.stats.trips++; s.day.trips++;
  if (n.bladder >= D.N.toiletUrgentAt) { s.stats.tripsInWindow++; s.day.tripsInWindow++; }
  s.playerMinutes += D.world.trip.playerMinutes;
  sim.helpful(night ? "nightTrip" : "takeOut");
  /* What is in reach is worked out again for the garden before the puppy starts exploring it: with the reach of the
     room it was just in, "explore" could send it straight back indoors (to a room it could reach from there), leaving
     you alone in an empty garden for the whole trip, and the trip counted as one without a wee. */
  if (typeof sim.refreshContext === "function") sim.refreshContext(); else computeContext(sim);
  startBehaviour(sim, "explore");
  s.beh.minUntil = s.t;
  sim.rt.startle = true;
  return { ok: true, line: together ? L("sim.line.outTogether") : L("sim.line.doorOpen") };
}

/* ---------- The commands ---------- */
export const ACTIONS = {
  goTo(sim, a) { const s = sim.s; if (!home(s)) return no("notHome"); if (!sim.D.rooms[a.room] || a.room === "bedroom") return no("noRoom"); s.player.room = a.room; return { ok: true }; },

  carry(sim, a) {
    const s = sim.s;
    if (!home(s) && !(s.night && s.nightAwake)) return no("notHome");
    if (a.to === "garden") { const r = takeOut(sim, { together: true }); sim.helpful("carry"); return r; }
    /* Carried to another room indoors: a comfort for crying or worry, but no answer to "I need the toilet". */
    if (!sim.D.rooms[a.to]) return no("noRoom");
    if (s.activity && s.activity.kind !== "trip") return no("busy");
    if (s.activity) sim.s.activity = null;
    s.room = a.to; s.player.room = a.to;
    sim.helpful("carry", ["toilet"]);
    if (s.beh.id !== "sleep") { sim.rt.startle = true; s.beh.minUntil = s.t; }
    return { ok: true, line: L("sim.line.carried", { room: sim.D.rooms[a.to].label }) };
  },

  takeOut,

  openDoor(sim, a) { const d = sim.s.world.doors[a.door]; if (!d) return no("noDoor"); d.open = true; if (a.door === "gardenDoor") sim.helpful("openDoor"); return { ok: true }; },
  closeDoor(sim, a) { const d = sim.s.world.doors[a.door]; if (!d) return no("noDoor"); d.open = false; return { ok: true }; },

  feed(sim, a = {}) {
    const s = sim.s, D = sim.D;
    if (!home(s)) return no("notHome");
    if (s.world.bowlFood > 0) return no("alreadyFed", L("sim.line.foodInBowl"));
    s.world.bowlFood = 1;
    s.world.mealInCrate = !!a.inCrate;
    s.player.room = "kitchen";
    s.food.mealsToday++;
    const sz = D.sizes[s.profile.size] || D.sizes.M;
    sim.ledger(L("sim.ledger.puppyFood"), Math.round(sz.foodCostPerDay / sim.rt.age.meals * 100) / 100);
    s.playerMinutes += D.T.playerMinutes.feed;
    return { ok: true, line: s.needs.hunger < D.N.mealTooSoonBelow ? L("sim.line.fedNotHungry") : L("sim.line.fed") };
  },
  water(sim) { sim.s.world.waterDown = true; return { ok: true }; },
  closeBin(sim) { sim.s.world.binOpen = false; const h = sim.s.world.hazards.find((x) => x.id === "onionGravy"); if (h) h.fixed = true; return { ok: true }; },
  openBin(sim) { sim.s.world.binOpen = true; return { ok: true }; },
  radio(sim, a) { sim.s.world.radioOn = a.on !== false; return { ok: true }; },

  mark(sim, a = {}) { const s = sim.s; s.pendingMark = { t: s.t, delaySec: a.delaySec || 0 }; return { ok: true }; },
  reward(sim, a = {}) {
    const s = sim.s;
    let { kind = "treat", delaySec = 0, marker } = a;
    if (s.pendingMark && s.t - s.pendingMark.t <= 0 && marker == null) { marker = true; delaySec = s.pendingMark.delaySec; }
    s.pendingMark = null;
    const r = reward(sim, { kind, delaySec, marker: !!marker });
    s.trust = clamp(s.trust + sim.D.N.trustGainPerNeedMet, 0, 100);
    let line;
    if (r.intended && r.intended.startsWith("pref:garden")) line = r.T >= 0.8 ? L("sim.line.rewardOnTime") : L("sim.line.rewardBitLate");
    else if (r.after && r.wrongGain > r.gain) line = L("sim.line.rewardLate");
    return { ok: true, line, result: r };
  },
  attend(sim) { const key = attention(sim); return { ok: true, line: L("sim.line.attend"), habit: key }; },
  ignore(sim) { const s = sim.s; s.beh.audience = true; s.beh.minUntil = s.t; return { ok: true, line: L("sim.line.ignore") }; },
  redirect(sim) {
    const s = sim.s, w = s.world;
    if (!home(s)) return no("notHome");
    toPuppy(s);
    if (!w.chewToys.some((c) => c.room === s.room)) w.chewToys.push({ room: s.room });
    w.chewOffered = s.t + sim.D.T.chewOfferedMinutes;
    s.beh.audience = true; s.beh.minUntil = s.t;
    sim.rt.startle = true;
    sim.helpful("giveSpace");
    return { ok: true, line: L("sim.line.redirect") };
  },
  giveChew(sim, a = {}) {
    const s = sim.s, w = s.world, room = a.room || s.room;
    if (!w.chewToys.some((c) => c.room === room)) w.chewToys.push({ room });
    w.chewOffered = s.t + sim.D.T.chewOfferedMinutes;
    return { ok: true, line: L("sim.line.giveChew") };
  },
  putMat(sim, a = {}) { const s = sim.s; s.world.mat = { down: true, room: a.room || s.room }; return { ok: true }; },
  pickUpMat(sim) { sim.s.world.mat = { down: false, room: null }; return { ok: true }; },

  stroke(sim, a = {}) {
    const s = sim.s, D = sim.D;
    if (!home(s) && !(s.night && s.nightAwake)) return no("notHome");
    toPuppy(s);
    const T = D.T;
    if (sim.rt.ladder.shown >= T.strokeRefuseRung || s.needs.stress > T.strokeRefuseStressAbove) { sim.rt.trigger = Math.max(sim.rt.trigger, T.strokeRefuseTrigger); return { ok: true, line: L("sim.line.strokeRefused") }; }
    addNeed(s, "social", -D.N.socialFallStroke);
    s.needs.stress = Math.max(0, s.needs.stress - T.strokeStressDrop);
    s.trust = clamp(s.trust + T.strokeTrustGain, 0, 100);
    attention(sim);
    sim.helpful("stroke");
    return { ok: true, line: L("sim.line.stroke") };
  },
  pat(sim) { const s = sim.s; if (!home(s)) return no("notHome"); toPuppy(s); addNeed(s, "arousal", sim.D.N.arousalPatPerMinute * sim.D.T.patArousalMinutes); addNeed(s, "social", -sim.D.T.patSocialDrop); attention(sim); return { ok: true }; },

  play(sim, a = {}) {
    const s = sim.s;
    if (!home(s)) return no("notHome");
    if (s.activity) return no("busy");
    if (s.beh.id === "sleep") return no("asleep", L("sim.line.asleep"));
    toPuppy(s);
    sim.startActivity({ kind: "play", minutes: a.minutes || sim.D.T.actionDefaults.playMinutes, toy: a.kind || "tug" });
    return { ok: true, line: a.kind === "ball" ? L("sim.line.playBall") : L("sim.line.playTug") };
  },
  endPlay(sim) { if (sim.s.activity && sim.s.activity.kind === "play") { endActivity(sim, "ended"); return { ok: true }; } return no("notPlaying"); },

  train(sim, a = {}) {
    const s = sim.s, LP = sim.D.L;
    if (!home(s)) return no("notHome");
    if (s.activity) return no("busy");
    if (s.beh.id === "sleep") return no("asleep");
    toPuppy(s);
    const reps = a.reps || sim.D.T.actionDefaults.trainReps;
    const r = trainCue(sim, Object.assign({}, a, { reps }));
    sim.startActivity({ kind: "training", minutes: Math.max(1, Math.ceil(reps * LP.cueSecondsPerRep / 60)) });
    const late = (a.markerDelaySec || 0) > (LP.momentHoldSec[a.cue || "sit"] || 1);
    return { ok: true, result: r, line: late ? L("sim.line.trainLate") : r.performed ? L("sim.line.trainOnTime") : L("sim.line.trainMissed") };
  },

  handle(sim, a = {}) { const s = sim.s; if (!home(s)) return no("notHome"); toPuppy(s); const r = handle(sim, a); if (r !== "pushedOn") sim.helpful("stopHandling"); return { ok: true, result: r, line: r === "pushedOn" ? L("sim.line.handlePushedOn") : r === "stoppedInTime" ? L("sim.line.handleStopped") : L("sim.line.handleRelaxed") }; },

  leave(sim, a = {}) {
    const s = sim.s, D = sim.D;
    if (!home(s)) return no("notHome");
    if (s.activity) endActivity(sim, "leaving");
    const minutes = Math.max(1, Math.round(a.minutes || D.T.actionDefaults.leaveMinutes));
    const prepared = s.last.trip != null && s.t - s.last.trip <= D.T.alonePreparedTripWithinMinutes && s.last.playEnd != null && s.t - s.last.playEnd <= D.T.alonePreparedPlayWithinMinutes && a.chew !== false;
    s.player.away = { from: s.t, until: s.t + minutes, prepared, fuss: a.lowKey === false, doors: { kitchenLiving: s.world.doors.kitchenLiving.open, gardenDoor: s.world.doors.gardenDoor.open } };
    s.room = "kitchen";
    s.world.doors.kitchenLiving.open = false; s.world.doors.gardenDoor.open = false;
    if (a.chew !== false) ACTIONS.giveChew(sim, { room: "kitchen" });
    if (a.radio) s.world.radioOn = true;
    if (a.lowKey === false) addNeed(s, "arousal", D.N.arousalFussSpike);
    aloneStart(sim, { minutes, prepared });
    if (s.beh.id !== "sleep") { sim.rt.startle = true; s.beh.minUntil = s.t; }
    return { ok: true, line: L("sim.line.leave") };
  },
  comeBack(sim, a = {}) {
    const s = sim.s, D = sim.D, aw = s.player.away;
    if (!aw) return no("notAway");
    s.player.away = null;
    s.world.doors.kitchenLiving.open = aw.doors ? aw.doors.kitchenLiving : true;
    s.world.doors.gardenDoor.open = aw.doors ? aw.doors.gardenDoor : false;
    s.player.room = "kitchen";
    const r = aloneEnd(sim);
    s.last.arrival = s.t;
    if (a.fuss) { addNeed(s, "arousal", D.N.arousalFussSpike); attention(sim); }
    sim.helpful("comeBack");
    let line = null;
    if (r) line = r.cut ? L("sim.line.backUpset") : r.grew ? L("sim.line.backCalm") : L("sim.line.backHome");
    return { ok: true, result: r, line };
  },

  interrupt(sim) {
    const s = sim.s, D = sim.D, lm = s.lastMoment;
    if (!home(s)) return no("notHome");
    interrupt(sim);
    sim.helpful("interrupt");
    if (lm && lm.kind === "accident" && s.t - lm.t <= 1) s.needs.bladder = Math.max(s.needs.bladder, D.N.accidentLeavesBladder);
    const r = takeOut(sim, { together: true });
    return { ok: r.ok, line: L("sim.line.interrupt") };
  },
  tellOff(sim) { const r = punish(sim, "tellOff"); return { ok: true, result: r, line: L("sim.line.tellOff") }; },
  pushAway(sim) { const r = punish(sim, "pushAway"); return { ok: true, result: r, line: L("sim.line.pushAway") }; },

  clean(sim, a = {}) { if (a.product != null && !(a.product in sim.D.L.cleanerScentMul)) return no("noProduct"); const spot = clean(sim, a.product || "ordinary"); sim.s.playerMinutes += sim.D.T.playerMinutes.clean; return { ok: true, line: a.product === "enzymatic" ? L("sim.line.cleanEnzymatic") : L("sim.line.cleanOrdinary"), spot }; },

  fixHazard(sim, a) {
    const s = sim.s, id = a.hazard || a.id, h = s.world.hazards.find((x) => x.id === id);
    if (!h) return no("noHazard");
    h.fixed = true;
    if (h.id === "frontDoorOpen") s.world.frontDoorOpen = false;
    if (h.id === "stairs") s.world.doors.stairsGate.open = false;
    if (h.id === "onionGravy") s.world.binOpen = false;
    s.playerMinutes += sim.D.T.playerMinutes.fixHazard;
    return { ok: true, line: sim.D.hazardMap[h.id].why };
  },
  puppyProof(sim) { for (const h of sim.s.world.hazards) if (!h.fixed) ACTIONS.fixHazard(sim, { hazard: h.id }); for (const it of sim.s.world.items) it.tidied = true; return { ok: true }; },
  tidy(sim, a = {}) { for (const it of sim.s.world.items) if (!a.item || it.id === a.item) it.tidied = true; return { ok: true }; },

  crate(sim, a = {}) {
    const s = sim.s, cr = s.crate, LP = sim.D.L, T = sim.D.T;
    if (a.night) { cr.night = a.door === "closed"; return { ok: true }; }
    if (a.door === "closed") {
      if (cr.closed) return { ok: true };
      s.room = "kitchen";
      cr.closed = true; cr.closedSince = s.t; cr.closedUntil = a.minutes ? s.t + a.minutes : null; cr.distressLogged = false; cr.shutAsPunishment = !!a.punishment;
      if (s.needs.stress > T.crateDistressStressAbove) cr.assoc = clamp(cr.assoc - LP.bedAssocLoss.shutInDistressed, -1, 1);
      if (a.punishment) cr.assoc = clamp(cr.assoc - LP.bedAssocLoss.punishment, -1, 1);
      return { ok: true };
    }
    if (!cr.closed) return { ok: true };
    const d = s.t - cr.closedSince;
    if (!cr.distressLogged && s.needs.stress < T.crateCalmStressBelow) cr.doorT = cr.doorT * (1 + T.crateDoorGrowth * Math.min(1, d / Math.max(cr.doorT, T.crateDoorMinGain))) + (d >= cr.doorT ? T.crateDoorMinGain : 0);
    cr.closed = false; cr.closedSince = null; cr.closedUntil = null;
    return { ok: true };
  },
  bedPlace(sim, a = {}) {
    const s = sim.s, LP = sim.D.L, steps = LP.bedPlaceSteps;
    if (!(a.place in steps)) return no("noPlace");
    const from = steps[s.bed.place], to = steps[a.place];
    if (from !== to && (Math.abs(to - from) > LP.bedMoveMaxStep || s.bed.nightsAtPlace < LP.bedMoveMinNights) && s.bed.lastMoveNight > -99) s.bed.tooFast = true;
    if (from !== to && Math.abs(to - from) > LP.bedMoveMaxStep) s.bed.tooFast = true;
    if (from !== to) { s.bed.place = a.place; s.bed.step = to; s.bed.nightsAtPlace = 0; s.bed.lastMoveNight = s.t; }
    return { ok: true };
  },

  nightTrip(sim, a = {}) {
    const s = sim.s;
    if (!s.night || !s.nightAwake) return no("notAwake");
    nightHandled(s, a.calm !== false);
    return takeOut(sim, { together: true, calm: a.calm !== false });
  },
  comfort(sim, a = {}) {
    const s = sim.s;
    s.needs.stress = Math.max(0, s.needs.stress - sim.D.T.comfortStressDrop);
    if (s.night && s.nightAwake) { nightHandled(s, a.brief !== false); s.nightComfortUntil = s.t + sim.D.T.nightComfortMinutes; }
    if (s.night) { s.playerSleepLostMinutes += sim.D.T.playerMinutes.comfortNight; if (a.brief === false) s.habits["nightWake|company"] = clamp((s.habits["nightWake|company"] || 0) + sim.D.T.nightCompanyHabitGain, 0, 1); }
    sim.helpful("comfort");
    return { ok: true, line: L("sim.line.comfort") };
  },
  ignoreCry(sim) { logEvent(sim.s, "ignoredCry", {}); return { ok: true, line: L("sim.line.ignoreCry") }; },
  playAtNight(sim) { const s = sim.s, T = sim.D.T; if (s.nightAwake) nightHandled(s, false); s.habits["nightWake|company"] = clamp((s.habits["nightWake|company"] || 0) + T.nightPlayHabitGain, 0, 1); addNeed(s, "arousal", T.nightPlayArousal); s.playerSleepLostMinutes += T.playerMinutes.playAtNight; return { ok: true, line: L("sim.line.playAtNight") }; },

  expose(sim, a = {}) {
    const s = sim.s;
    if (!home(s)) return no("notHome");
    const minutes = a.minutes || sim.D.T.actionDefaults.exposeMinutes;
    const r = exposure(sim, { category: a.category, intensity: a.intensity || 1, minutes, canRetreat: a.canRetreat !== false, paired: !!a.paired, forced: !!a.forced, carried: !!a.carried, source: "player" });
    if (!r) return no("noCategory");
    s.playerMinutes += minutes;
    return { ok: true, result: r, line: r.quality > 0 ? L("sim.line.exposeGood") : r.quality < 0 ? L("sim.line.exposeTooMuch") : L("sim.line.exposeCoped") };
  },
  soundsPractice(sim, a = {}) { return ACTIONS.expose(sim, { category: a.category || "fireworksThunder", intensity: a.volume || 1, minutes: a.minutes, canRetreat: true, paired: true }); },
  carryOut(sim, a = {}) {
    const s = sim.s, busy = a.place === "busyStreet";
    if (!home(s) || s.activity) return no("busy");
    const minutes = a.minutes || sim.D.T.actionDefaults.carryOutMinutes;
    exposure(sim, { category: "carriedInPublic", intensity: busy ? 3 : 1, minutes, canRetreat: true, paired: a.treats !== false, carried: true, source: "outing" });
    exposure(sim, { category: "traffic", intensity: busy ? 3 : 1, minutes, canRetreat: true, paired: a.treats !== false, carried: true, source: "outing" });
    sim.startActivity({ kind: "outing", minutes });
    s.playerMinutes += minutes;
    return { ok: true, line: L("sim.line.carryOut") };
  },
  walk(sim, a = {}) {
    const s = sim.s, D = sim.D, W = D.world.walk;
    if (!home(s) || s.activity) return no("busy");
    if (!s.flags.walkOk) {
      if (!a.publicGround) return no("notYet", L("sim.line.walkNotYet"));
      s.flags.publicBeforeOk = true;
      logEvent(s, "note", { text: sim.text(L("sim.note.walkedTooSoon")) });
    }
    const minutes = a.minutes || D.T.actionDefaults.walkMinutes, months = ageDays(s) / D.N.daysPerMonth;
    const guide = months * interp(D.ages.exerciseMinutesPerMonthOfAge, ageDays(s));
    exposure(sim, { category: "traffic", intensity: a.quiet ? W.trafficIntensityQuiet : W.trafficIntensityBusy, minutes, canRetreat: true, paired: !!a.sniff, source: "walk" });
    exposure(sim, { category: "calmDogs", intensity: a.quiet ? W.dogsIntensityQuiet : W.dogsIntensityBusy, minutes: Math.min(minutes, 5), canRetreat: true, paired: !!a.sniff, source: "walk" });
    exposure(sim, { category: "surfaces", intensity: 1, minutes, canRetreat: true, paired: !!a.sniff, source: "walk" });
    if (minutes > guide * W.tooLongFactor) { addNeed(s, "stress", D.T.walkTooLongStress); addNeed(s, "sleepPressure", D.T.walkTooLongSleepPressure); }
    sim.startActivity({ kind: "walk", minutes });
    s.playerMinutes += minutes;
    return { ok: true, line: a.sniff ? L("sim.line.walkSniff") : L("sim.line.walk") };
  },

  briefVisitor(sim) { if (!sim.s.visitor) return no("noVisitor"); sim.s.visitor.briefed = true; return { ok: true, line: L("sim.line.briefVisitor") }; },
  childJob(sim) { if (!sim.s.visitor) return no("noVisitor"); sim.s.visitor.childJob = true; sim.helpful("stepIn"); return { ok: true, line: L("sim.line.childJob") }; },
  stepIn(sim) { const s = sim.s; sim.rt.trigger = 0; if (s.visitor && s.visitor.child) s.visitor.childJob = true; sim.helpful("stepIn"); return { ok: true, line: L("sim.line.stepIn") }; },
  giveSpace(sim) { const s = sim.s; if (s.activity) { sim.helpful("giveSpace"); return { ok: true }; } const other = sim.rt.ctx.reach && sim.rt.ctx.reach.find((r) => r !== s.room && r !== "garden"); if (other) s.room = other; sim.helpful("giveSpace"); return { ok: true, line: L("sim.line.giveSpace") }; },
  endVisit(sim) { if (!sim.s.visitor) return no("noVisitor"); visitorLeaves(sim, "ended"); sim.helpful("endVisit"); return { ok: true }; },

  vaccinate(sim, a = {}) {
    const s = sim.s, dose = a.dose || s.health.vaccines.length + 1;
    s.health.vaccines.push({ dose, t: s.t, ageDays: ageDays(s) });
    if (dose >= 2) s.flags.walkOkAt = s.t + sim.D.T.walkOkDaysAfterSecondVaccine * 1440;
    return { ok: true };
  },
  worm(sim) { sim.s.health.wormed = true; return { ok: true }; },
  fleaPlan(sim) { sim.s.health.fleaPlan = true; return { ok: true }; },

  wakePuppy(sim) { sim.wake("player"); return { ok: true }; },
  phoneVet(sim) { const r = phoneVet(sim); return Object.assign({ ok: true, line: r.text }, r); },
  decide(sim, a = {}) { const r = decide(sim, a.option); return r.ok ? Object.assign({ line: r.why }, r) : r; }
};

/* What the player can do now. "Phone the vet" is always first (spec 5.4, 7.8). */
export function availableActions(sim) {
  if (sim.D.rules && sim.D.rules.availableActions) return sim.D.rules.availableActions(sim);
  const s = sim.s, out = ["phoneVet"];
  if (s.events.pending) return out.concat(["decide"]);
  if (s.player.away) return out.concat(["comeBack"]);
  if (s.night) return s.nightAwake ? out.concat(["nightTrip", "comfort", "ignoreCry", "playAtNight"]) : out;
  if (s.activity && s.activity.kind !== "trip") return out.concat(s.activity.kind === "play" ? ["endPlay"] : []);
  out.push("takeOut", "carry", "feed", "giveChew", "stroke", "play", "train", "putMat", "leave", "openDoor", "closeDoor", "reward", "mark", "redirect", "ignore", "handle", "expose", "soundsPractice", "clean", "crate", "tidy", "fixHazard");
  if (sim.s.lastMoment && sim.s.lastMoment.kind === "accident" && s.t - sim.s.lastMoment.t <= 1) out.push("interrupt", "tellOff");
  if (s.visitor) out.push("briefVisitor", "stepIn", "giveSpace", "endVisit");
  if (s.flags.walkOk) out.push("walk"); else out.push("carryOut");
  return out;
}
