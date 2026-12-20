/* Behaviour selection by utility (spec 3.5), plus what each behaviour does minute by minute and the
   emergent events it causes (5.3). Weights and terms come from behaviours.json. Noise is seeded per
   minute and per behaviour, so the careful carer and the player face the same dice. */
import { L } from "./words.js";
import { STREAMS, draw, drawNormal } from "./rng.js";
import { addNeed, habit, logEvent, setHabit } from "./state.js";
import { chooseToiletSpot, reachable } from "./world.js";
import { addPulse } from "./needs.js";
import { boutEnded, credit, inBurst, napAfterTraining, toiletDone, attention } from "./learning.js";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const FORCED_BY_ACTIVITY = { play: "playWithYou", training: "training", walk: "onWalk", vet: "away", outing: "away", carry: "carried" };
const OUT_AND_ABOUT = { walk: true, vet: true, outing: true };

/* ---------- Compile behaviours.json into fast scoring functions (not saved) ---------- */
function sourceFn(src, f) {
  const sq = f === "q";
  if (src === "const") return () => 1;
  if (src === "toiletNeed") return sq ? (s, c) => (c.toiletNeed / 100) * (c.toiletNeed / 100) : (s, c) => c.toiletNeed / 100;
  if (src === "bedHabit" || src === "matHabitHere" || src === "gardenPrefHere") return (s, c) => c[src];
  const [kind, key] = [src.slice(0, src.indexOf(":")), src.slice(src.indexOf(":") + 1)];
  if (kind === "need") return sq ? (s) => (s.needs[key] / 100) * (s.needs[key] / 100) : (s) => s.needs[key] / 100;
  if (kind === "habit") return key === "garden" ? (s) => s.prefs.garden_grass : (s) => s.habits[key] || 0;
  if (kind === "trait") return (s) => s.profile[key];
  if (kind === "ctx") return (s, c) => c[key];
  throw new Error("Unknown behaviour term source: " + src);
}
function rawFn(src) {
  if (src.startsWith("need:")) { const k = src.slice(5); return (s) => s.needs[k]; }
  return sourceFn(src, "l");
}
function condFn(cond) {
  const get = rawFn(cond.src);
  const base = cond.gt != null ? (s, c) => get(s, c) > cond.gt : (s, c) => get(s, c) < cond.lt;
  if (!cond.unless) return base;
  const unless = condFn(cond.unless);
  return (s, c) => base(s, c) && !unless(s, c);
}

export function compileBehaviours(D) {
  return D.behaviours.filter((b) => !b.forced).map((b, idx) => {
    const terms = (b.terms || []).map((t) => {
      const fn = sourceFn(t.src, t.f), w = t.w;
      const when = t.when ? condFn(t.when) : null, whenMul = t.when ? t.when.mul : 1;
      const only = t.if ? condFn(t.if) : null;
      return (s, c) => { if (only && !only(s, c)) return 0; const v = w * fn(s, c); return when && when(s, c) ? v * whenMul : v; };
    });
    return {
      id: b.id, idx, def: b,
      requires: (b.requires || []),
      startIf: (b.startIf || []).map(condFn),
      endIf: (b.endIf || []).map(condFn),
      blockIf: (b.blockIf || []).map(condFn),
      score: (s, c) => { let u = 0; for (const t of terms) u += t(s, c); return u; }
    };
  });
}

/* Utility of every behaviour this minute, for the debug panel and tests. */
export function utilities(sim) {
  const s = sim.s, c = sim.rt.ctx, out = {};
  for (const b of sim.rt.compiled) { const u = scoreOne(sim, b, s, c); if (u != null) out[b.id] = Math.round(u * 1000) / 1000; }
  return out;
}

function scoreOne(sim, b, s, c, withNoise) {
  for (const r of b.requires) if (!c[r]) return null;
  for (const f of b.blockIf) if (f(s, c)) return null;
  const cur = s.beh.id === b.id;
  if (!cur) for (const f of b.startIf) if (!f(s, c)) return null;
  let u = b.score(s, c);
  const D = sim.D, sel = D.selection;
  const hk = b.def.habit === "jumpUp" || b.id === "greet" ? "jumpUp" : b.def.habit;
  if (hk && sel.burstAppliesTo.includes(hk) && inBurst(s, hk)) u *= sim.D.L.burstMul;
  if ((b.id === "follow" || b.id === "seekAttention" || b.id === "invitePlay") && s.fearLinks.player) u *= 1 - s.fearLinks.player;
  if (cur) u += sel.inertia;
  const cd = sim.rt.cool[b.id];
  if (!cur && cd != null && s.t - cd < sim.D.T.reselectCooldownMinutes) u -= sel.cooldownPenalty;
  if (withNoise) u += sim.rt.diff.noiseSigma * drawNormal(s.seed, STREAMS.behaviour, s.t, b.idx);
  return u;
}

/* ---------- The minute tick ---------- */
export function behaviourTick(sim) {
  const s = sim.s, D = sim.D, c = sim.rt.ctx, N = D.N;

  /* At night the puppy sleeps or cries for help; a night trip to the garden runs the day rules. */
  if (s.night && !(s.activity && s.activity.kind === "trip")) return D.rules && D.rules.nightTick ? D.rules.nightTick(sim) : nightTick(sim);

  /* Activities that set what the puppy does (play with you, training, a walk, out at the vet). */
  const a = s.activity;
  if (a && FORCED_BY_ACTIVITY[a.kind]) {
    const id = FORCED_BY_ACTIVITY[a.kind];
    if (s.beh.id !== id) startBehaviour(sim, id);
    /* Out with you, it can go on the grass outside (not an accident, and not a garden habit). */
    if (OUT_AND_ABOUT[a.kind] && c.toiletNeed >= N.toiletUrgentAt) {
      toiletDone(sim, "outAndAbout", { wee: s.needs.bladder >= N.gardenWeeFrom, poo: s.needs.bowel >= N.gardenPooFrom }, c);
    }
    return;
  }

  /* Emergencies pre-empt: bladder or bowel at 100. */
  if (c.toiletNeed >= N.toiletMax && s.beh.id !== "toilet") { startBehaviour(sim, "toilet"); return runBehaviour(sim); }
  /* Tired but wired is real (S17), but not for hours: after exhaustedAwakeMaxMinutes awake at the top of the sleep-pressure
     scale the puppy falls asleep, however worried or over-excited it is (needs.json). */
  if (N.exhaustedSleepAt != null && s.needs.sleepPressure >= N.exhaustedSleepAt) { if (s.exhaustedSince == null) s.exhaustedSince = s.t; }
  else s.exhaustedSince = null;
  if (s.exhaustedSince != null && s.t - s.exhaustedSince >= N.exhaustedAwakeMaxMinutes && s.beh.id !== "sleep" && !s.activity && sim.rt.byId.sleep) { startBehaviour(sim, "sleep"); return runBehaviour(sim); }

  const cur = sim.rt.byId[s.beh.id];
  let keep = false;
  if (cur && s.t < s.beh.minUntil && !sim.rt.startle) {
    keep = cur.requires.every((r) => c[r]) && !cur.blockIf.some((f) => f(s, c));
  }
  if (cur && keep && s.beh.maxUntil != null && s.t >= s.beh.maxUntil) keep = false;
  if (cur && cur.endIf.some((f) => f(s, c))) keep = false;
  if (!keep) {
    let best = null, bu = -Infinity;
    for (const b of sim.rt.compiled) {
      if (cur && b === cur && cur.endIf.some((f) => f(s, c))) continue;
      const u = scoreOne(sim, b, s, c, true);
      if (u != null && u > bu) { bu = u; best = b; }
    }
    if (!best) best = sim.rt.byId.settle;
    if (best.id !== s.beh.id) startBehaviour(sim, best.id);
  }
  sim.rt.startle = false;
  runBehaviour(sim);
}

export function startBehaviour(sim, id) {
  const s = sim.s, D = sim.D, def = D.behaviourMap[id], prev = s.beh;
  if (prev && prev.id !== id) endBehaviour(sim, prev);
  const c = sim.rt.ctx;
  s.beh = { id, since: s.t, minUntil: s.t + (def.minMinutes || 1), maxUntil: def.maxMinutes ? s.t + def.maxMinutes : null, target: null, attended: false, rewarded: false, audience: !!(c.playerPresent || s.visitor) };
  if (def.moveTo) moveFor(sim, def.moveTo);
  onStart(sim, id);
}

function endBehaviour(sim, prev) {
  const s = sim.s, N = sim.D.N;
  sim.rt.cool[prev.id] = s.t;
  boutEnded(sim, prev);
  if (prev.id === "sleep") {
    const slept = s.t - prev.since;
    if (slept > 0) logEvent(s, "slept", { from: prev.since, minutes: slept });
    s.last.wake = s.t;
    s.awakeSince = s.t;
    if (slept > N.wakePulseAfterSleepMinutes) addPulse(s, "bladder", N.wakeBladderPulse, 0, 1);
  }
  if (prev.id === "playWithYou" || prev.id === "onWalk") { s.last.playEnd = s.t; addPulse(s, "bladder", N.playEndBladderPulse, 0, 1); }
  if (prev.id === "goToDoor" && s.last.signalDoor == null) s.last.signalDoor = prev.since;
}

function moveFor(sim, where) {
  const s = sim.s, D = sim.D, reach = sim.rt.ctx.reach;
  let to = null;
  if (where === "player") to = s.player.room;
  else if (where === "bed") to = !s.crate.closed && reach.includes("kitchen") ? "kitchen" : null;
  else if (where === "mat") to = s.world.mat.down ? s.world.mat.room : null;
  else if (where === "wander") {
    if (draw(s.seed, STREAMS.behaviour, s.t, 991) < D.selection.exploreMoveChance && reach.length > 1) to = reach[1 + Math.floor(draw(s.seed, STREAMS.behaviour, s.t, 992) * (reach.length - 1))];
  } else to = where;
  if (to && to !== s.room && reach.includes(to)) { s.room = to; sim.rt.recontext = true; }
}

function onStart(sim, id) {
  const s = sim.s, D = sim.D, N = D.N, c = sim.rt.ctx, LP = D.L;
  /* Another species may handle a behaviour's start itself (true), or prepare it and let the rules below run (false). */
  if (D.rules && D.rules.onStart && D.rules.onStart(sim, id)) return;
  if (id === "sleep") {
    s.last.sleepStart = s.t;
    s.stats.naps++; s.day.naps++;
    napAfterTraining(s, D);
    if (s.room === "kitchen" && !s.night) s.crate.assoc = clamp(s.crate.assoc + LP.bedAssocGain.sleep, -1, 1);
  } else if (id === "toilet") {
    doToilet(sim);
  } else if (id === "eat") {
    const h = s.needs.hunger;
    if (h < N.mealTooSoonBelow) s.food.overfeed++;
    s.needs.hunger = N.mealSetsHungerTo;
    s.world.bowlFood = 0;
    s.last.meal = s.t;
    s.stats.meals++; s.day.meals++;
    addPulse(s, "bladder", N.mealBladderPulse, 0, N.pulseSpreadMinutes);
    if (sim.rt.diarrhoea) addPulse(s, "bowel", N.diarrhoeaBowelPulse, N.diarrhoeaBowelLagFrom, N.diarrhoeaBowelLagTo - N.diarrhoeaBowelLagFrom);
    else addPulse(s, "bowel", N.mealBowelPulse, N.mealBowelLagFrom, N.mealBowelLagTo - N.mealBowelLagFrom);
    if (s.world.mealInCrate) s.crate.assoc = clamp(s.crate.assoc + LP.bedAssocGain.meal, -1, 1);
    logEvent(s, "meal", { hungerBefore: Math.round(h) });
  } else if (id === "drink") {
    s.needs.thirst = 0;
    s.last.drink = s.t;
    addPulse(s, "bladder", N.drinkBladderPulse, 0, N.pulseSpreadMinutes);
  } else if (id === "seekFood") {
    if (c.binOpenReachable) {
      s.room = "kitchen";
      credit(s, "binRaid", LP.binRaidGain);
      addNeed(s, "hunger", -D.T.binRaidHungerDrop);
      s.stats.binRaids++; s.day.binRaids++;
      sim.emergent("binRaid", {});
      const h = s.world.hazards.find((x) => x.id === "onionGravy" && !x.fixed);
      if (h) sim.hazardFound(h);
    }
  } else if (id === "chew") {
    chooseChew(sim);
  } else if (id === "cry") {
    s.stats.crying++; s.day.crying++;
    sim.openSignal("crying");
    const se = s.alone.session;
    if (s.player.away && se && s.t - se.start > s.alone.T && !se.cryLogged) { se.cryLogged = true; sim.emergent("cryingBehindGate", {}); }
  } else if (id === "zoomies") {
    s.stats.zoomies++; s.day.zoomies++;
    if (sim.rt.cooldownOk("zoomies", D.T.emergentCooldownMinutes.zoomies)) sim.emergent("zoomies", { overtired: s.needs.sleepPressure > N.overtiredAbove });
  } else if (id === "mouth") {
    if ((s.needs.sleepPressure > N.overtiredAbove || s.needs.arousal > N.arousalHighAbove) && sim.rt.cooldownOk("hardMouthing", D.T.emergentCooldownMinutes.hardMouthing)) sim.emergent("hardMouthing", {});
  } else if (id === "greet") {
    const v = s.visitor;
    if (v) {
      const style = D.visitorStyles[v.style];
      if (style.rewardsJumping && !v.briefed && habit(s, "jumpUp") > D.T.jumpingRewardedAbove) {
        attention(sim);
        sim.emergent("jumpingAtVisitors", {});
      }
    }
  } else if (id === "goToDoor" || id === "circle") {
    sim.openSignal("toilet");
    if (id === "goToDoor") s.last.signalDoor = s.t;
  } else if (id === "hide") {
    if (s.fearLinks.player > D.T.fearOfPersonAbove && c.playerPresent && sim.rt.cooldownOk("hides", D.T.emergentCooldownMinutes.hides)) sim.emergent("hidesFromPerson", {});
  }
}

function runBehaviour(sim) {
  const s = sim.s, D = sim.D, c = sim.rt.ctx, N = D.N;
  const id = s.beh.id;
  if (D.rules && D.rules.run) D.rules.run(sim, id);
  if (id === "explore") {
    for (const h of s.world.hazards) {
      if (h.fixed || h.found || h.room !== s.room) continue;
      if (draw(s.seed, STREAMS.events, s.t, hashIdx(h.id)) < D.hazardFindChance) { sim.hazardFound(h); break; }
    }
  } else if (id === "mouth") {
    s.stats.mouthMinutes++; s.day.mouthMinutes++;
  } else if (id === "chew" && s.beh.target) {
    if (s.beh.target.kind === "toy") credit(s, "chew|toy", D.L.selfRewardingChew * D.T.toyChewHabitShare);
  }
  /* Overtired vs rested mouthing bookkeeping (property test 'overtired puppies mouth more'). */
  if (id !== "sleep" && c.handInReach) {
    const sp = s.needs.sleepPressure;
    if (sp > N.overtiredAbove) { s.stats.overtiredMinutes++; if (id === "mouth") s.stats.mouthOvertired++; }
    else if (sp < D.T.restedSleepPressureBelow) { s.stats.restedMinutes++; if (id === "mouth") s.stats.mouthRested++; }
  }
}

function hashIdx(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h >>> 0; }

function chooseChew(sim) {
  const s = sim.s, D = sim.D, c = sim.rt.ctx, reach = c.reach;
  const toyScore = c.chewToyReachable ? habit(s, "chew|toy") + (c.chewOffered ? D.T.chewOfferedBonus : 0) : -1;
  let item = null;
  for (const it of s.world.items) if (!it.tidied && !it.chewed && reach.includes(it.room)) { item = it; break; }
  let hz = null;
  for (const h of s.world.hazards) if (!h.fixed && (h.id === "cables" || h.id === "socks" || h.id === "smallToys" || h.id === "smallStuffedToy") && reach.includes(h.room)) { hz = h; break; }
  const houseScore = item || hz ? habit(s, "chew|household") + (c.teething ? D.T.teethingHouseholdChewBonus : 0) : -1;
  if (toyScore >= houseScore && toyScore >= 0) {
    const ct = s.world.chewToys.find((x) => reach.includes(x.room));
    if (ct && ct.room !== s.room) s.room = ct.room;
    s.beh.target = { kind: "toy" };
    if (s.room === "kitchen") s.crate.assoc = clamp(s.crate.assoc + D.L.bedAssocGain.chew, -1, 1);
    return;
  }
  /* A household item, or a hazard left in reach. */
  const useHazard = hz && (!item || draw(s.seed, STREAMS.events, s.t, 31) < D.T.hazardChewChance);
  if (useHazard) { s.room = hz.room; s.beh.target = { kind: "hazard", id: hz.id }; sim.hazardFound(hz); return; }
  if (item) {
    s.room = item.room;
    item.chewed = true;
    s.beh.target = { kind: "household", id: item.id };
    credit(s, "chew|household", D.L.selfRewardingChew);
    const o = D.objects[item.id];
    s.stats.chewedItems++; s.day.chewedItems++;
    sim.ledger(L("sim.ledger.replacing", { item: o.label }), o.cost || 0);
    sim.emergent("chewedItem", { item: o.label });
  }
}

/* ---------- Toileting ---------- */
function doToilet(sim) {
  const s = sim.s, D = sim.D, N = D.N, c = sim.rt.ctx;
  const spot = chooseToiletSpot(s, D, c);
  const sp = D.spots[spot];
  if (sp && sp.room !== s.room && c.reach.includes(sp.room)) { s.room = sp.room; sim.rt.recontext = true; }
  const garden = !!(sp && sp.outside);
  const kinds = garden
    ? { wee: s.needs.bladder >= (s.activity && s.activity.kind === "trip" ? N.gardenWeeOnTripFrom : N.gardenWeeFrom), poo: s.needs.bowel >= N.gardenPooFrom }
    : { wee: s.needs.bladder >= N.toiletUrgentAt, poo: s.needs.bowel >= N.toiletUrgentAt };
  if (!kinds.wee && !kinds.poo) kinds.wee = true;
  const r = toiletDone(sim, spot, kinds, c);
  if (!r.outside) {
    if (sim.rt.diarrhoea) sim.emergent("accidentTummy", { spot });
    else sim.emergent(r.hidden ? "accidentHidden" : "accident", { spot: (sp && sp.label) || spot, cause: r.cause });
    sim.closeSignal("toilet", "missed");
    if (spot === "crate" || spot === "bed") s.crate.assoc = clamp(s.crate.assoc - sim.D.L.bedAssocLoss.tooLong, -1, 1);
  } else sim.emergent(kinds.wee ? "weeOutside" : "pooOutside", { spot });
}

/* ---------- Nights (spec 3.4.2, 5.2 first night) ---------- */
function nightTick(sim) {
  const s = sim.s, D = sim.D, N = D.N, c = sim.rt.ctx, n = s.needs;
  const na = s.nightAwake;
  if (!na) {
    if (s.beh.id !== "sleep") startBehaviour(sim, "sleep");
    let reason = null;
    if (n.bladder >= N.toiletUrgentAt || n.bowel >= N.toiletUrgentAt) reason = "toilet";
    else if (n.stress >= N.nightDistressWakeStress) reason = "distress";
    else if (habit(s, "nightWake|company") > 0 && draw(s.seed, STREAMS.behaviour, s.t, 501) < N.nightCompanyWakeChancePerMinute * habit(s, "nightWake|company")) reason = "company";
    if (reason) {
      s.nightAwake = { since: s.t, reason };
      s.nightSleep.wakings++;
      s.stats.nightWakings++; s.day.nightWakings++;
      startBehaviour(sim, "cry");
      sim.emergent("nightWaking", { reason });
    }
    return;
  }
  /* Awake in the night: crying for help. */
  if (c.toiletNeed >= N.toiletMax) { startBehaviour(sim, "toilet"); startBehaviour(sim, "cry"); }
  else if (s.beh.id !== "cry") startBehaviour(sim, "cry");
  /* Crying apart from you is more upsetting, less so once used to the place; brief comfort counts as company. */
  const company = !c.separated || (s.nightComfortUntil != null && s.t < s.nightComfortUntil);
  const adapt = Math.min(N.nightSeparationAdaptMax, s.bed.nightsAtPlace * N.nightSeparationAdaptPerNight);
  if (company) addNeed(s, "stress", N.nightCryStressPerMinute * N.nightCryCompanyStressMul);
  else addNeed(s, "stress", N.nightCryStressPerMinute * (1 - adapt) * (1 + s.sepSensitivity));
  if (c.toiletNeed < N.toiletUrgentAt && n.stress < N.nightResettleStressBelow && s.t - na.since >= N.nightResettleMinMinutes) { s.nightAwake = null; startBehaviour(sim, "sleep"); sim.closeSignal("crying", "selfResolved"); }
  else if (s.t - na.since > N.nightResettleMaxMinutes && c.toiletNeed < N.toiletUrgentAt) { s.nightAwake = null; startBehaviour(sim, "sleep"); }
}
