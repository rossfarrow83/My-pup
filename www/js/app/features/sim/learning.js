/* Learning (spec 3.6) and socialisation (3.7). Reward-based: rewarded behaviours get likelier, ignored
   ones fade after a short burst, punishment never changes the target habit but raises stress and fear
   and teaches the puppy to hide its toileting. All numbers come from learning.json and social.json. */
import { STREAMS, draw } from "./rng.js";
import { addNeed, ageDays, habit, logEvent, setHabit } from "./state.js";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/* ---------- Reward ---------- */
export function learningFactor(s, D) {
  const F = D.L.learningStateFactors, n = s.needs;
  let f = 1;
  if (n.arousal > F.arousalAbove) f *= F.arousalMul;
  if (n.stress > F.stressAbove) f *= F.stressMul;
  if (n.hunger > F.hungerAbove) f *= F.hungerMul;
  if (s.sleepDebt > D.N.sleepDebtThresholdMinutes) f *= F.sleepDebtMul;
  return f;
}

export function timing(D, delaySec, marker) {
  for (const row of D.L.timingTable) if (delaySec <= row.upToSec) return marker ? row.marker : row.noMarker;
  return 0;
}

export function quality(s, D, kind) {
  const Q = D.L.rewardQuality;
  if (kind === "praise") return Q.praise * s.trust / 100;
  return Q[kind] == null ? Q.attention : Q[kind];
}

/* Adds habit strength. key is a habit key or "pref:<spot>" for toilet locations. Returns the gain. */
export function credit(s, key, amount) {
  if (!(amount > 0)) return 0;
  if (key.startsWith("pref:")) {
    const sp = key.slice(5), h = s.prefs[sp] || 0, g = amount * (1 - h);
    s.prefs[sp] = clamp(h + g, 0, 1);
    return g;
  }
  const h = habit(s, key), g = amount * (1 - h);
  setHabit(s, key, h + g);
  return g;
}

/* The habit key the puppy's current behaviour expresses (what a late reward lands on). */
export function currentHabitKey(sim) {
  const s = sim.s, b = sim.D.behaviourMap[s.beh.id];
  if (s.beh.id === "settle") return sim.rt.ctx.matHere ? "settle|mat" : "settle";
  if (s.beh.id === "greet") return "jumpUp";
  return (b && b.habit) || "sniffAround";
}

/* A reward lands. delaySec: seconds from the moment the UI asked about (the last rewardable moment) to the
   marker, or to the reward if there was no marker. Credit goes to what the puppy is doing when it lands. */
export function reward(sim, { kind = "treat", delaySec = 0, marker = false } = {}) {
  const s = sim.s, D = sim.D, L = D.L;
  const Q = quality(s, D, kind), Lf = learningFactor(s, D), a = L.alpha;
  let intended = null, after = currentHabitKey(sim), hold = L.momentHoldSec.default;
  const m = s.lastMoment;
  if (m && s.t - m.t <= 1) { intended = m.key; hold = L.momentHoldSec[m.kind] == null ? hold : L.momentHoldSec[m.kind]; after = L.momentAfter[m.kind] || after; }
  const T = timing(D, delaySec, marker) * (marker ? s.marker : 1);
  const out = { intended, after: null, gain: 0, wrongGain: 0, T };
  if (intended) out.gain = credit(s, intended, a * Q * T * Lf);
  if (!intended || delaySec > hold) { out.after = after; out.wrongGain = credit(s, after, a * Q * (intended ? 1 - T : 1) * Lf); }
  if (marker && s.marker < 1) s.marker = Math.min(1, s.marker + D.T.markerRecoveryPerReward);
  if (kind === "treat") { addNeed(s, "hunger", -D.N.treatHungerDrop); s.food.treatsToday++; }
  if (kind === "play") { addNeed(s, "boredom", -D.N.boredomFallPlay); addNeed(s, "social", -D.N.socialFallPlay); }
  if (kind === "praise") addNeed(s, "social", -D.N.socialFallStroke);
  s.beh.rewarded = true;
  s.stats.rewards++; s.day.rewards++;
  if (delaySec >= D.T.lateRewardSec) { s.stats.lateRewards++; s.day.lateRewards++; }
  logEvent(s, "reward", { kind, delaySec, marker, intended, after: out.after, gain: round3(out.gain), wrongGain: round3(out.wrongGain) });
  return out;
}

/* Any attention (a look, a word, pushing off) is a small reward for whatever the puppy is doing (spec 3.6.2). */
export function attention(sim) {
  const s = sim.s, D = sim.D;
  const key = currentHabitKey(sim);
  s.beh.attended = true;
  if (D.L.attentionHabits.includes(key)) credit(s, key, D.L.alpha * D.L.rewardQuality.attention * learningFactor(s, D));
  addNeed(s, "social", -1);
  return key;
}

/* ---------- Ignoring: extinction and the burst ---------- */
export function boutEnded(sim, beh) {
  const s = sim.s, D = sim.D, L = D.L, b = D.behaviourMap[beh.id];
  if (!b || !b.extinguishable || beh.rewarded || beh.attended) return;
  if (!beh.audience) return;
  const key = beh.id === "greet" ? "jumpUp" : b.habit;
  const h = habit(s, key);
  setHabit(s, key, h - L.beta * h);
  const e = s.ext[key] || (s.ext[key] = { tries: [], burstUntil: -1 });
  e.tries = e.tries.filter((t) => s.t - t <= L.burstWindowMinutes);
  e.tries.push(s.t);
  if (e.tries.length >= L.burstTries) { e.burstUntil = s.t + L.burstMinutes; e.tries = []; logEvent(s, "extinctionBurst", { habit: key }); }
}
export const inBurst = (s, key) => !!(s.ext[key] && s.ext[key].burstUntil > s.t);

/* ---------- Punishment (spec 3.6.3) ---------- */
export function punish(sim, type) {
  const s = sim.s, D = sim.D, L = D.L;
  const target = s.lastMoment && s.t - s.lastMoment.t <= D.T.punishTargetWithinMinutes ? s.lastMoment : { kind: s.beh.id, key: currentHabitKey(sim) };
  const before = target.key ? (target.key.startsWith("pref:") ? s.prefs[target.key.slice(5)] : habit(s, target.key)) : null;
  addNeed(s, "stress", L.punishStress);
  const repeat = s.lastPunishDay === Math.floor((s.startMinute + s.t) / 1440);
  s.trust = clamp(s.trust - (repeat ? L.punishTrustLossRepeat : L.punishTrustLoss), 0, 100);
  s.lastPunishDay = Math.floor((s.startMinute + s.t) / 1440);
  s.fearLinks.player = clamp((s.fearLinks.player || 0) + L.punishFearLink, 0, 1);
  s.fearLinks[s.room] = clamp((s.fearLinks[s.room] || 0) + L.punishFearLink, 0, 1);
  if (target.kind === "accident" || target.kind === "toilet") {
    s.hideToilet = clamp(s.hideToilet + L.punishToiletHide, 0, 1);
    s.toiletReluctance = clamp(s.toiletReluctance + L.punishToiletReluctance, 0, 1);
  }
  if (!s.aversiveTypes[type]) { s.aversiveTypes[type] = true; s.sepSensitivity = clamp(s.sepSensitivity + L.punishSeparationSensitivity, 0, 1); }
  if (type === "pushAway") attention(sim); /* pushing off is still attention */
  if (s.crate.closed && s.crate.shutAsPunishment) s.crate.assoc = clamp(s.crate.assoc - L.bedAssocLoss.punishment, -1, 1);
  sim.rt.trigger = Math.max(sim.rt.trigger, L.punishStress);
  s.stats.punishments++; s.day.punishments++;
  const after = target.key ? (target.key.startsWith("pref:") ? s.prefs[target.key.slice(5)] : habit(s, target.key)) : null;
  logEvent(s, "punished", { type, target: target.key, before, after });
  return { target: target.key, before, after };
}

export function interrupt(sim) {
  const s = sim.s;
  addNeed(s, "stress", sim.D.L.interruptStress);
}

/* ---------- Toilet: location habits, scent, hold skill, door habit (spec 3.6.4) ---------- */
export function toiletDone(sim, spot, kinds, ctx) {
  const s = sim.s, D = sim.D, L = D.L, N = D.N;
  /* "good": the right place for another species (a kitten's litter tray), counted like a puppy's outside spot. */
  const sp = D.spots[spot], outside = !!(sp && (sp.outside || sp.good));
  const need = Math.max(kinds.wee ? s.needs.bladder : 0, kinds.poo ? s.needs.bowel : 0);
  s.prefs[spot] = clamp((s.prefs[spot] || 0) + L.toiletSpotGain * (1 - (s.prefs[spot] || 0)), 0, 1);
  if (kinds.wee) { s.needs.bladder = 0; s.last.wee = s.t; }
  if (kinds.poo) { s.needs.bowel = 0; s.last.poo = s.t; }
  if (outside) {
    if (kinds.wee) { s.stats.weesOutside++; s.day.weesOutside++; }
    if (kinds.poo) { s.stats.poosOutside++; s.day.poosOutside++; }
    if (need >= L.holdSkillGainMinBladder) s.holdSkill = clamp(s.holdSkill + L.holdSkillGain, 0, 1);
    if (s.last.signalDoor != null && s.t - s.last.signalDoor <= L.doorHabitWindowMinutes + (s.last.tripStart != null && s.last.tripStart >= s.last.signalDoor ? D.world.trip.minutes : 0)) {
      credit(s, "goToDoor|bladder", L.alpha * L.doorHabitQuality * learningFactor(s, D));
      s.last.signalDoor = null;
    }
    if (s.activity && s.activity.kind === "trip") s.activity.weed = true;
    s.lastMoment = { kind: "toilet", key: "pref:" + spot, t: s.t };
    logEvent(s, kinds.wee ? "weeOutside" : "pooOutside", { spot, poo: !!kinds.poo, wee: !!kinds.wee, need: Math.round(need) });
    sim.closeSignal("toilet", s.activity && s.activity.kind === "trip" ? "helped" : "selfResolved");
    return { outside: true };
  }
  /* An accident indoors. */
  s.holdSkill = clamp(s.holdSkill - L.holdSkillLoss, 0, 1);
  s.scent[spot] = 1;
  const hidden = !!(sp && sp.hidden);
  s.stats.accidents++; s.day.accidents++;
  if (hidden) { s.stats.hiddenAccidents++; s.day.hiddenAccidents++; }
  const cause = accidentCause(s, D);
  const sinceTrip = s.last.trip == null ? null : s.t - s.last.trip;
  const signalled = s.signals.lastToiletSignal != null && s.t - s.signals.lastToiletSignal <= D.T.accidentSignalledWithinMinutes;
  s.lastMoment = { kind: "accident", key: "pref:" + spot, t: s.t, spot };
  s.last.accident = s.t;
  logEvent(s, hidden ? "accidentHidden" : "accident", { spot, cause, wee: !!kinds.wee, poo: !!kinds.poo, minutesSinceTrip: sinceTrip, signalled, alone: !!s.player.away, night: s.night, ageWeeks: Math.floor(ageDays(s) / 7) });
  return { outside: false, hidden, cause };
}

export function accidentCause(s, D) {
  if (s.health.conditions.some((c) => c.id === "tummyUpset" && !c.resolvedAt)) return "diarrhoea";
  if (s.night) return "night";
  if (s.player.away) return "alone";
  const W = D.T.accidentCauseWindows;
  if (s.last.meal != null && s.t - s.last.meal <= W.afterMeal) return "afterMeal";
  if (s.last.playEnd != null && s.t - s.last.playEnd <= W.afterPlay) return "afterPlay";
  if (s.last.wake != null && s.t - s.last.wake <= W.afterWake) return "afterWake";
  return "gap";
}

export function clean(sim, product) {
  const s = sim.s, mul = sim.D.L.cleanerScentMul[product];
  const spot = s.lastMoment && s.lastMoment.kind === "accident" ? s.lastMoment.spot : Object.keys(s.scent)[0];
  for (const k of Object.keys(s.scent)) { if (mul === 0) delete s.scent[k]; else s.scent[k] = Math.min(s.scent[k], mul); }
  return spot;
}

/* Hourly: uncleaned accidents keep drawing the puppy back (scent). */
export function scentTick(s, D) {
  for (const [spot, lvl] of Object.entries(s.scent)) s.prefs[spot] = clamp((s.prefs[spot] || 0) + D.L.scentGainPerHour * lvl, 0, 1);
}

/* ---------- Alone tolerance (spec 3.6.6) ---------- */
export function aloneStart(sim, { minutes, prepared }) {
  const s = sim.s, D = sim.D;
  s.alone.session = { start: s.t, planned: minutes, peak: s.needs.stress, prepared: !!prepared, cut: false };
  if (s.departureCue > 0) addNeed(s, "arousal", s.departureCue * D.T.departureCueArousal);
}

export function aloneTick(sim) {
  const s = sim.s, L = sim.D.L, se = s.alone.session;
  if (!se) return;
  const elapsed = s.t - se.start;
  if (elapsed > s.alone.T && s.beh.id !== "sleep") {
    addNeed(s, "stress", L.aloneOvershootStressPerMinute * (se.prepared ? L.alonePreparedMul : 1) * (1 + s.sepSensitivity));
    if (s.needs.stress > L.aloneBreakdownStress && !se.cut) {
      se.cut = true;
      s.alone.T = Math.max(L.aloneStartMin * sim.D.T.aloneFloorMul, s.alone.T * L.aloneBreakdownMul);
      s.departureCue = clamp(s.departureCue + L.aloneDepartureCueGain, 0, 1);
      logEvent(s, "aloneOvershoot", { T: round3(s.alone.T) });
    }
  }
  if (s.needs.stress > se.peak) se.peak = s.needs.stress;
}

export function aloneEnd(sim) {
  const s = sim.s, L = sim.D.L, se = s.alone.session;
  if (!se) return null;
  const d = s.t - se.start, T0 = s.alone.T;
  let grew = false;
  if (se.peak < L.aloneCalmStressBelow && !se.cut) {
    s.alone.T = Math.min(L.aloneAdultMaxHours * 60, T0 * (1 + L.aloneGrowth * Math.min(1, d / T0)));
    s.alone.lastCalm = Math.max(s.alone.lastCalm, d);
    grew = true;
  }
  s.alone.sessions++;
  s.stats.aloneSessions++; s.day.aloneSessions++;
  if (d > s.day.maxAloneMinutes) s.day.maxAloneMinutes = d;
  if (d > s.stats.maxAloneMinutes) s.stats.maxAloneMinutes = d;
  if (se.peak > s.day.maxStressAlone) s.day.maxStressAlone = se.peak;
  exposure(sim, { category: "beingAlone", intensity: 1, minutes: d, canRetreat: true, paired: se.prepared, forced: false, source: "alone", peakOverride: se.peak });
  s.alone.session = null;
  s.alone.lastResult = se.cut ? "cut" : grew ? "grew" : "same";
  logEvent(s, "aloneEnded", { minutes: d, peak: Math.round(se.peak), Tbefore: round3(T0), Tafter: round3(s.alone.T), grew, cut: se.cut });
  return { minutes: d, peak: se.peak, grew, cut: se.cut };
}

/* ---------- Handling tolerance (spec 3.6.7) ---------- */
export function handle(sim, { area = "body", seconds, treats = true, stopIfWorried = true } = {}) {
  const s = sim.s, D = sim.D, L = D.L, T = D.T;
  if (seconds == null) seconds = T.actionDefaults.handleSeconds;
  if (!(area in s.handling)) area = "body";
  const tol = s.handling[area];
  const intensity = seconds / L.handlingSecondsPerUnit;
  const worried = intensity > tol;
  let result;
  if (!worried) {
    s.handling[area] = clamp(tol + L.handlingGain * (treats ? 1 : L.handlingGainNoTreats) * (1 - tol), 0, 1);
    if (treats) addNeed(s, "hunger", -D.N.treatHungerDrop);
    result = "relaxed";
  } else if (stopIfWorried) {
    if (treats) s.handling[area] = clamp(tol + L.handlingGain * T.handlingStopInTimeGainMul * (1 - tol), 0, 1);
    result = "stoppedInTime";
    sim.rt.trigger = Math.max(sim.rt.trigger, T.handlingWorriedTrigger);
  } else {
    s.handling[area] = clamp(tol - L.handlingPushOnLoss, 0, 1);
    addNeed(s, "stress", L.handlingPushOnStress);
    s.skip = clamp(s.skip + L.ladderSkipGain, 0, 1);
    s.trust = clamp(s.trust - T.handlingPushOnTrustLoss, 0, 100);
    sim.rt.trigger = Math.max(sim.rt.trigger, T.handlingPushOnTrigger);
    result = "pushedOn";
  }
  logEvent(s, "handled", { area, seconds, result, tolerance: round3(s.handling[area]) });
  return result;
}

/* ---------- Cue training: lure, mark, reward, fade the lure (spec 3.6.1, 3.6.8, 7.4) ---------- */
export function trainCue(sim, { cue = "sit", method = "lure", reps = 5, markerDelaySec = 0.4, marker = true, reward: rKind = "treat", sessionStartedMin = 0 } = {}) {
  const s = sim.s, D = sim.D, L = D.L;
  const key = cue + "|cue", c = s.cues[cue] || (s.cues[cue] = { goodLureReps: 0, faded: false });
  const Q = quality(s, D, rKind), hold = L.momentHoldSec[cue] || L.momentHoldSec.default, afterKey = L.momentAfter[cue] || "jumpUp";
  const res = { performed: 0, gain: 0, wrongGain: 0, reps };
  for (let i = 0; i < reps; i++) {
    const minuteIn = sessionStartedMin + (i * L.cueSecondsPerRep) / 60;
    const sessionMul = minuteIn > L.sessionDiminishAfterMinutes ? L.sessionDiminishMul : 1;
    const p = method === "lure" ? L.lureSuccess : (c.faded ? habit(s, key) * L.signalSuccessFromHabit : D.T.cueWithoutLureSuccess);
    const did = draw(s.seed, STREAMS.outcomes, s.t * 64 + i, s.stats.rewards + 1) < p;
    if (!did) { if (method !== "lure") setHabit(s, key, habit(s, key) - L.cueIgnoredRepeatLoss); continue; }
    res.performed++;
    const Lf = learningFactor(s, D);
    const T = timing(D, markerDelaySec, marker) * (marker ? s.marker : 1);
    res.gain += credit(s, key, L.alpha * Q * T * Lf * sessionMul);
    if (markerDelaySec > hold) res.wrongGain += credit(s, afterKey, L.alpha * Q * (1 - T) * Lf * sessionMul);
    if (method === "lure" && T >= D.T.lureGoodTimingAtLeast) { c.goodLureReps++; if (c.goodLureReps >= L.lureFadeAfterGoodReps) c.faded = true; }
    if (rKind === "treat") { addNeed(s, "hunger", -D.N.treatHungerDrop); s.food.treatsToday++; }
  }
  s.last.training = { t: s.t, key, gain: res.gain, bonused: false };
  logEvent(s, "training", { cue, method, reps, performed: res.performed, markerDelaySec, gain: round3(res.gain), wrongGain: round3(res.wrongGain), faded: c.faded });
  return res;
}

/* Sleep after learning (S58): a nap within the window adds a small bonus to that session's gains. */
export function napAfterTraining(s, D) {
  const tr = s.last.training;
  if (!tr || tr.bonused || s.t - tr.t > D.L.napAfterTrainingWithinMinutes) return;
  tr.bonused = true;
  credit(s, tr.key, tr.gain * (D.L.napAfterTrainingMul - 1));
}

/* ---------- Socialisation ledger (spec 3.7) ---------- */
export function exposurePeak(s, D, rtAge, { category, intensity = 1, minutes = 5, canRetreat = true, paired = false, forced = false, carried = false }) {
  const S = D.S, T = D.T, conf = s.social[category] ? s.social[category].conf : 0, sens = s.profile.sensitivity;
  let peak = intensity * S.peakPerIntensity * (S.peakSensitivityBase + S.peakSensitivityScale * sens) * (1 - S.peakConfidenceScale * conf);
  if (forced) peak += S.peakForced;
  if (canRetreat) peak -= S.peakRetreatRelief;
  if (paired) peak -= S.peakPairedRelief;
  if (carried) peak -= S.peakCarriedRelief;
  if (rtAge.fearPeriod) peak += S.peakFearPeriodAdd;
  peak += Math.min(T.exposureLongPeakCap, Math.max(0, minutes - T.exposureLongFromMinutes) * S.peakLongExposurePerMinute);
  peak += s.needs.stress * T.exposureStressCarry;
  /* What a life scenario left behind (scenarios.json "carry"): a puppy frightened by fireworks finds later bangs harder. */
  if (s.carry) for (const cd of D.carryList || []) if (cd.peakAdd && s.carry[cd.id] && cd.categories && cd.categories.includes(category)) peak += s.carry[cd.id] * cd.peakAdd;
  return clamp(peak, 0, 100);
}

export function exposure(sim, ex) {
  const s = sim.s, D = sim.D, S = D.S, age = sim.rt.age;
  const led = s.social[ex.category];
  if (!led) return null;
  let peak = exposurePeak(s, D, age, ex);
  if (ex.peakOverride != null) peak = Math.max(ex.peakOverride, ex.forced ? peak : 0);
  /* A gentle scenario (fireworks) never shows more than mild worry, for young players (scenarios.json rules). */
  if (s.scen && s.scen.gentleUntil > s.t && D.scenarioRules && D.scenarioRules.gentleMaxPeak != null) peak = Math.min(peak, D.scenarioRules.gentleMaxPeak);
  let q;
  if (ex.forced || peak > S.badPeakAbove) q = -1;
  else if (peak < S.goodPeakBelow && ex.canRetreat && ex.paired) q = 1;
  else if (peak <= S.neutralPeakBelow) q = 0;
  else q = ex.canRetreat ? 0 : -1;
  const day = Math.floor((s.startMinute + s.t) / 1440);
  if (led.lastDay !== day) { led.today = {}; led.lastDay = day; }
  const rep = led.today[ex.intensity] || 0;
  led.today[ex.intensity] = rep + 1;
  let delta = age.socialWeight * q * S.confidenceStep / (1 + S.repeatDiminish * rep);
  if (q > 0 && led.good === 0) delta *= S.firstGoodMul;
  if (q < 0 && age.fearPeriod) delta *= S.fearPeriodBadMul;
  led.conf = clamp(led.conf + delta, -1, 1);
  led.n++; if (q > 0) led.good++; if (q < 0) led.bad++;
  if (peak > s.needs.stress) s.needs.stress = peak;
  sim.rt.trigger = Math.max(sim.rt.trigger, peak * D.T.exposureTriggerShare);
  logEvent(s, "exposure", { category: ex.category, intensity: ex.intensity, quality: q, peak: Math.round(peak), source: ex.source || "player", delta: round3(delta) });
  return { peak, quality: q, delta, confidence: led.conf };
}

/* The plain "Ready for the world" card (spec 3.7.3): no percentages. */
export function readyForTheWorld(s, D) {
  const S = D.S, well = [], hard = [];
  for (const c of D.socialCats) {
    const led = s.social[c.id];
    if (!led || led.n === 0) continue;
    if (led.conf >= S.copeWellAbove) well.push(c.label);
    else if (led.conf <= S.mightFindHardBelow) hard.push(c.label);
  }
  const untried = D.socialCats.filter((c) => !s.social[c.id] || s.social[c.id].n === 0).map((c) => c.label);
  return { copeWell: well, mightFindHard: hard, notMetYet: untried, note: S.laterFearNote };
}

export const round3 = (x) => (x == null ? x : Math.round(x * 1000) / 1000);
