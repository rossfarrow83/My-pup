/* The kitten's rules for the simulation engine (docs/kitten-sim.md). Pure: no DOM, no clock, no Math.random.
   The engine (features/sim) is the puppy's, parameterised by species: the kitten's data (content/en/kitsim) sets the
   numbers, behaviours, body language, home, hazards and cards, and this rules object handles what a kitten does
   differently at a few fixed points (sim/data.js registerSpecies): the litter tray instead of the garden, scratching,
   hiding and the safe room, nights with zoomies, its own commands (scoop, trays, posts, wand or hands), the careful
   carer and the learning snapshot. Everything else (needs, learning, punishment, socialisation, cards, conditions,
   "Phone the vet", scoring against the careful carer) is the same engine with the same rules. */
import { registerSpecies } from "../sim/data.js";
import { STREAMS, draw } from "../sim/rng.js";
import { addNeed, habit, logEvent, minuteOfDay } from "../sim/state.js";
import { aloneStart, credit, learningFactor, punish, toiletDone } from "../sim/learning.js";
import { startBehaviour } from "../sim/behaviour.js";
import { ACTIONS, endActivity } from "../sim/actions.js";
import { visitorLeaves } from "../sim/world.js";
import { guidance, mealTimes } from "../sim/schedule.js";
import { L } from "../sim/words.js";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const no = (reason, line) => ({ ok: false, reason, line });
const home = (s) => !s.player.away && !s.player.asleep;
const GRADE_ORDER = { best: 0, good: 1, poor: 2, harmful: 3 };
/* The kitten's own numbers (kitsim/species.json), cached on the prepared data. */
export const K = (D) => D.K || (D.K = Object.fromEntries(D.species.items.map((x) => [x.id, x.value])));
/* Kitten counters live in the engine's stats and day records (the debrief and the scoring read those). */
function inc(s, k, by = 1) { s.stats[k] = (s.stats[k] || 0) + by; s.day[k] = (s.day[k] || 0) + by; }

/* ---------- Rooms ---------- */
const ACCIDENT_SPOT = { spare: "spare_corner", living: "living_rug", hall: "hall_mat", kitchen: "kitchen_floor", bedroom: "bedroom_floor" };
/* Rooms between a and b through open doors (or 3 if it cannot get there). */
function steps(s, D, a, b) {
  if (a === b) return 0;
  const seen = { [a]: 0 }, q = [a];
  while (q.length) {
    const r = q.shift();
    for (const d of D.doors) {
      if (!s.world.doors[d.id].open) continue;
      const o = d.between[0] === r ? d.between[1] : d.between[1] === r ? d.between[0] : null;
      if (o && seen[o] == null) { seen[o] = seen[r] + 1; if (o === b) return seen[o]; q.push(o); }
    }
  }
  return 3;
}

/* ---------- The litter tray (K3) ---------- */
/* How appealing each tray is to the kitten now: clean, quiet, away from food, close by. */
export function trayAppeal(s, D, tr) {
  const k = K(D), room = D.rooms[tr.room];
  let a = 1 - tr.dirt * k.trayDirtPenalty;
  if (tr.nearFood) a -= k.trayNearFoodPenalty;
  if (room && !room.quiet) a -= k.trayBusyPenalty;
  a -= steps(s, D, s.room, tr.room) * k.trayFarPenalty;
  if (s.kit.carriedToTray != null && s.t - s.kit.carriedToTray <= k.carriedToTrayMinutes && tr.room === s.room) a += k.carriedToTrayBonus;
  return a;
}
export function bestTray(s, D, reach) {
  let best = null;
  s.kit.trays.forEach((tr, i) => {
    if (!reach.includes(tr.room)) return;
    const a = trayAppeal(s, D, tr);
    if (!best || a > best.appeal) best = { i, appeal: a, tray: tr };
  });
  return best;
}
/* The other place it has used before, if any pulls harder than the tray (scent from accidents not cleaned away). */
function altSpot(s, D, c) {
  let best = null, bv = -1;
  for (const sp of D.spotList) {
    if (sp.good || !sp.room || !c.reach.includes(sp.room)) continue;
    if (sp.hidden && s.hideToilet < D.L.hiddenToiletHideAbove) continue;
    const v = (s.prefs[sp.id] || 0) + (s.scent[sp.id] ? 0.1 : 0);
    if (v > bv) { bv = v; best = sp.id; }
  }
  return best;
}
function canToilet(s, D, c, best) {
  const N = D.N, k = K(D), need = c.toiletNeed;
  if (need >= N.toiletMax) return 1;
  if (need >= N.toiletUrgentAt && s.hideToilet >= D.L.hiddenToiletHideAbove && c.playerPresent && c.reach.includes("living")) return 1;
  if (!best) return 0;
  if (need >= k.trayUseFrom && best.appeal >= k.trayMinAppeal) return 1;
  if (need >= N.toiletUrgentAt && best.appeal >= k.trayForcedMinAppeal) return 1;
  return 0;
}
const ACCIDENT_LINE = { dirty: "accidentDirty", nearFood: "accidentNearFood", busy: "accidentBusy", far: "accidentFar", noTray: "accidentNoTray", habit: "accidentHabit", hidden: "accidentHidden", diarrhoea: "accidentTummy" };
function kittenToilet(sim) {
  const s = sim.s, D = sim.D, N = D.N, k = K(D), c = sim.rt.ctx;
  const best = bestTray(s, D, c.reach), need = c.toiletNeed;
  let useTray = !!best && (best.appeal >= k.trayMinAppeal || (need >= N.toiletUrgentAt && best.appeal >= k.trayForcedMinAppeal));
  const hidden = s.hideToilet >= D.L.hiddenToiletHideAbove && c.playerPresent && c.reach.includes("living");
  const alt = hidden ? "behind_sofa" : altSpot(s, D, c);
  const pull = best ? (s.prefs.tray || 0) * Math.max(0, best.appeal) : 0;
  let cause = null;
  if (useTray && hidden) { useTray = false; cause = "hidden"; }
  else if (useTray && alt && (s.prefs[alt] || 0) + (s.scent[alt] ? 0.1 : 0) > pull + k.trayHabitMargin) { useTray = false; cause = "habit"; }
  const kinds = { wee: s.needs.bladder >= 40, poo: s.needs.bowel >= 50 };
  if (!kinds.wee && !kinds.poo) kinds.wee = true;
  if (useTray) {
    const tr = best.tray;
    if (tr.room !== s.room) { s.room = tr.room; sim.rt.recontext = true; }
    toiletDone(sim, "tray", kinds, c);
    tr.dirt += (kinds.wee ? k.trayDirtPerWee : 0) + (kinds.poo ? k.trayDirtPerPoo : 0);
    s.kit.lastTrayUse = { t: s.t, i: best.i };
    inc(s, "trayUses");
    sim.emergent(kinds.wee ? "weeOutside" : "pooOutside", {});
    return;
  }
  const spot = alt && (cause || !best) ? alt : ACCIDENT_SPOT[s.room] || "spare_corner";
  const sp = D.spots[spot];
  if (sp && sp.room && sp.room !== s.room && c.reach.includes(sp.room)) { s.room = sp.room; sim.rt.recontext = true; }
  if (!cause) {
    if (sim.rt.diarrhoea) cause = "diarrhoea";
    else if (!best) cause = "noTray";
    else {
      const tr = best.tray, room = D.rooms[tr.room];
      const why = [["dirty", tr.dirt * k.trayDirtPenalty], ["nearFood", tr.nearFood ? k.trayNearFoodPenalty : 0], ["busy", room && !room.quiet ? k.trayBusyPenalty : 0], ["far", steps(s, D, s.room, tr.room) * k.trayFarPenalty]];
      why.sort((a, b) => b[1] - a[1]);
      cause = why[0][1] > 0 ? why[0][0] : "gap";
    }
  }
  toiletDone(sim, spot, kinds, c);
  for (let i = s.log.length - 1; i >= 0; i--) if (s.log[i].t === s.t && (s.log[i].type === "accident" || s.log[i].type === "accidentHidden")) { s.log[i].cause = cause; break; }
  inc(s, "acc_" + cause);
  sim.emergent(ACCIDENT_LINE[cause] || "accident", { spot: (sp && sp.label) || spot });
  sim.closeSignal("toilet", "missed");
}

/* ---------- State and context ---------- */
function init(s, D) {
  const k = K(D);
  s.room = "spare"; s.player.room = "spare";
  s.bed.place = "spare";
  s.kit = { trays: [{ room: "spare", dirt: 0, nearFood: false }], bowls: "spare", posts: [{ room: "spare" }], hideys: [{ room: "spare" }], perches: [], nightRoom: "spare", confidence: k.confidenceStart, opened: null, sitUntil: -1, carriedToTray: null, eveningPlay: false, lastPlay: null, lastTrayUse: null, hideSince: null, spaceGiven: null, pulledOut: false };
}
function initWorld(s) {
  s.world.items = [];
  s.world.chewToys = [{ room: "living" }, { room: "spare" }];
}
function context(sim, c) {
  const s = sim.s, D = sim.D, kit = s.kit, reach = c.reach, w = s.world;
  c.inGarden = 0; c.notInGarden = 1; c.gardenDoorShut = 1; c.gardenReachable = 0; c.binOpenReachable = 0;
  c.chewReachable = 0; c.chewToyReachable = 0; c.householdReachable = 0; c.chewOffered = 0; c.matHere = 0; c.matReachable = 0; c.matHabitHere = 0; c.gardenPrefHere = 0; c.bedHabit = 0.5;
  c.foodReachable = w.bowlFood > 0 && reach.includes(kit.bowls) ? 1 : 0;
  c.waterReachable = w.waterDown && reach.includes(kit.bowls) ? 1 : 0;
  const best = bestTray(s, D, reach);
  c.trayAppeal = best ? Math.max(0, best.appeal) : 0;
  c.postReachable = kit.posts.some((p) => reach.includes(p.room)) ? 1 : 0;
  c.postHere = kit.posts.some((p) => p.room === s.room) ? 1 : 0;
  c.furnitureReachable = reach.includes("living") ? 1 : 0;
  c.perchReachable = kit.perches.some((p) => reach.includes(p.room)) ? 1 : 0;
  c.justWoke = s.beh.id !== "sleep" && s.last.wake != null && s.t > 5 && s.t - s.last.wake <= 5 ? 1 : 0;
  c.justAte = s.last.meal != null && s.t - s.last.meal <= 20 ? 1 : 0;
  const mod = minuteOfDay(s);
  c.evening = mod >= 1080 || mod < 420 ? 1 : 0;
  c.newHome = Math.max(0, 1 - kit.confidence);
  c.retreatAvailable = 1; c.noRetreat = 0;
  c.canToiletNow = canToilet(s, D, c, best);
}

/* ---------- Behaviours: where it goes and what each does ---------- */
function onStart(sim, id) {
  const s = sim.s, D = sim.D, k = K(D), kit = s.kit, c = sim.rt.ctx;
  const move = (room) => { if (room && room !== s.room && c.reach.includes(room)) { s.room = room; sim.rt.recontext = true; } };
  if (kit.hideSince != null && id !== "hide") {
    if (s.t - kit.hideSince >= 10 && !kit.pulledOut) { inc(s, "cameOut"); if (sim.rt.cooldownOk("cameOut", 240)) sim.emergent("cameOut", {}); }
    kit.hideSince = null; kit.pulledOut = false;
  }
  if (id === "toilet") { kittenToilet(sim); return true; }
  if (id === "eat" || id === "drink") {
    move(kit.bowls);
    if (id === "eat" && kit.lastPlay && kit.lastPlay.kind !== "hands" && s.t - kit.lastPlay.end <= k.huntCycleWindowMinutes && !kit.lastPlay.ate) {
      kit.lastPlay.ate = true; inc(s, "huntCycles");
      addNeed(s, "arousal", -k.huntCycleArousalDrop); addNeed(s, "sleepPressure", k.huntCycleSleepPressure);
      if (sim.rt.cooldownOk("huntCycle", 180)) sim.emergent("huntCycle", {});
    }
    return false;
  }
  if (id === "sleep" && !s.night) { const h = kit.hideys.find((x) => c.reach.includes(x.room)); if (h && s.needs.stress > 20) move(h.room); return false; }
  if (id === "scratchPost") {
    const p = kit.posts.find((x) => x.room === s.room) || kit.posts.find((x) => c.reach.includes(x.room));
    if (p) move(p.room);
    inc(s, "scratchPost");
    return true;
  }
  if (id === "scratchFurniture") {
    move("living");
    inc(s, "scratchFurniture");
    if (s.t - (kit.lastSofa == null ? -1e9 : kit.lastSofa) >= k.scratchedSofaCooldownMinutes) { kit.lastSofa = s.t; sim.emergent("scratchedSofa", {}); }
    return true;
  }
  if (id === "perch") { const p = kit.perches.find((x) => c.reach.includes(x.room)); if (p) move(p.room); return true; }
  if (id === "hide") {
    const h = kit.hideys.find((x) => x.room === s.room) || kit.hideys.find((x) => c.reach.includes(x.room));
    if (h) move(h.room);
    kit.hideSince = s.t; inc(s, "hides");
    return false;
  }
  return false;
}
function run(sim, id) {
  const s = sim.s, D = sim.D, k = K(D);
  if (id === "playWithYou" && s.activity) {
    if (s.activity.toy === "hands") { credit(s, "mouth", k.handPlayMouthGainPerMinute * learningFactor(s, D)); addNeed(s, "arousal", 1); inc(s, "handPlayMinutes"); }
    else { addNeed(s, "arousal", -1); inc(s, "wandPlayMinutes"); }
    s.kit.lastPlay = { kind: s.activity.toy, end: s.t, ate: false };
    if (minuteOfDay(s) >= k.eveningPlayFromMinute && s.activity.toy !== "hands") s.kit.eveningPlay = true;
  } else if (id === "scratchPost") credit(s, "scratch|post", k.scratchSelfRewardPerMinute);
  else if (id === "scratchFurniture") credit(s, "scratch|furniture", k.scratchSelfRewardPerMinute);
}
function minute(sim) {
  const s = sim.s, D = sim.D, k = K(D), n = s.needs, kit = s.kit, asleep = s.beh.id === "sleep";
  if (!s.night && !asleep && n.stress < 25) kit.confidence = Math.min(1, kit.confidence + k.confidenceGainPerCalmMinute);
  if (!asleep && !s.night) {
    if (n.boredom > k.boredomStressAbove) addNeed(s, "stress", k.boredomStressPerMinute);
    if (n.social > k.lonelyStressAbove) addNeed(s, "stress", k.lonelyStressPerMinute);
    if (sim.rt.ctx.toiletNeed > k.holdStressAbove) addNeed(s, "stress", k.holdStressPerMinute);
  }
  if (kit.sitUntil > s.t && home(s) && s.player.room === s.room) { addNeed(s, "social", -1); s.trust = Math.min(100, s.trust + k.sitWithTrustGain); }
  if (s.beh.id === "hide" && kit.hideys.some((h) => h.room === s.room)) n.stress = Math.max(0, n.stress * (1 - k.hideyStressMul));
}

/* ---------- Nights ---------- */
function lightsOut(sim) {
  const s = sim.s, D = sim.D, k = K(D);
  if (s.player.away) ACTIONS.comeBack(sim, {});
  if (s.activity) endActivity(sim, "lightsOut");
  if (s.visitor) visitorLeaves(sim, "bedtime");
  s.night = true;
  s.player.asleep = true; s.player.room = "bedroom";
  s.room = s.kit.nightRoom;
  s.bed.place = s.kit.nightRoom;
  const nights = s.bed.nightsAtPlace;
  addNeed(s, "stress", k.firstNightStress * Math.max(0, 1 - nights * k.nightAdaptPerNight));
  s.bed.nightsAtPlace++;
  s.nightSleep = { start: s.t, minutes: 0, wakings: 0, last: s.nightSleep ? s.nightSleep.last : null };
  if (s.beh.id !== "sleep") startBehaviour(sim, "sleep");
  sim.refreshContext();
}
function lightsOn(sim) {
  const s = sim.s;
  s.night = false;
  s.player.asleep = false; s.player.room = s.room;
  s.nightAwake = null;
  const ns = s.nightSleep;
  if (ns && ns.start != null) { ns.last = { minutes: ns.minutes, wakings: ns.wakings, goodNight: ns.minutes >= sim.D.N.goodNightHours * 60 }; s.day.nightSleepMinutes = ns.minutes; }
  if (s.beh.id === "sleep" || s.beh.id === "zoomies" || s.beh.id === "cry") startBehaviour(sim, "settle");
  s.kit.eveningPlay = false;
}
function nightTick(sim) {
  const s = sim.s, D = sim.D, N = D.N, k = K(D), c = sim.rt.ctx, n = s.needs, na = s.nightAwake;
  /* With a tray in reach, it gets up, goes and settles again without waking you. */
  if (c.toiletNeed >= k.nightToiletAt && (c.canToiletNow || c.toiletNeed >= N.toiletMax)) { kittenToilet(sim); if (!na && s.beh.id !== "sleep") startBehaviour(sim, "sleep"); return; }
  if (!na) {
    if (s.beh.id !== "sleep") startBehaviour(sim, "sleep");
    const mod = minuteOfDay(s), Z = k.nightZoomiesWindow;
    let reason = null;
    if (n.stress >= N.nightDistressWakeStress) reason = "distress";
    else if (mod >= Z[0] && mod < Z[1] && draw(s.seed, STREAMS.behaviour, s.t, 777) < k.nightZoomiesChancePerMinute * (0.5 + n.boredom / 100) * (s.kit.eveningPlay ? k.nightZoomiesAfterPlayMul : 1)) reason = "zoomies";
    else if (habit(s, "nightWake|company") > 0 && draw(s.seed, STREAMS.behaviour, s.t, 501) < N.nightCompanyWakeChancePerMinute * habit(s, "nightWake|company")) reason = "company";
    if (reason) {
      s.nightAwake = { since: s.t, reason };
      s.nightSleep.wakings++;
      s.stats.nightWakings++; s.day.nightWakings++;
      if (reason === "zoomies") { startBehaviour(sim, "zoomies"); addNeed(s, "arousal", 30); sim.emergent("nightZoomies", {}); }
      else { startBehaviour(sim, "cry"); sim.emergent("nightWaking", { reason }); }
    }
    return;
  }
  const since = s.t - na.since;
  if (na.reason === "zoomies") {
    if (s.beh.id !== "zoomies" && since < k.nightZoomiesMinutes) startBehaviour(sim, "zoomies");
    if (since >= k.nightZoomiesMinutes && n.arousal < 50) { s.nightAwake = null; startBehaviour(sim, "sleep"); }
    else if (since > N.nightResettleMaxMinutes) { s.nightAwake = null; startBehaviour(sim, "sleep"); }
    return;
  }
  if (s.beh.id !== "cry") startBehaviour(sim, "cry");
  const company = s.nightComfortUntil != null && s.t < s.nightComfortUntil;
  addNeed(s, "stress", N.nightCryStressPerMinute * (company ? N.nightCryCompanyStressMul : 0.5));
  if (n.stress < N.nightResettleStressBelow && since >= N.nightResettleMinMinutes) { s.nightAwake = null; startBehaviour(sim, "sleep"); sim.closeSignal("crying", "selfResolved"); }
  else if (since > N.nightResettleMaxMinutes) { s.nightAwake = null; startBehaviour(sim, "sleep"); }
}

/* ---------- The kitten's commands (the engine's own commands work as well: stroke, handle, clean, comfort...) ---------- */
function nightHandled(s, calm) {
  if (!s.nightAwake || s.nightAwake.handled) return;
  s.nightAwake.handled = true;
  if (calm) { s.stats.nightCalm++; s.day.nightCalm++; }
}
export const KITTEN_ACTIONS = {
  feed(sim) {
    const s = sim.s, D = sim.D;
    if (!home(s)) return no("notHome");
    if (s.world.bowlFood > 0) return no("alreadyFed", L("sim.line.foodInBowl"));
    s.world.bowlFood = 1;
    s.food.mealsToday++;
    sim.ledger(L("kitsim.line.ledgerFood"), Math.round(K(D).costs.food / sim.rt.age.meals * 100) / 100);
    s.playerMinutes += D.T.playerMinutes.feed;
    return { ok: true, line: s.needs.hunger < D.N.mealTooSoonBelow ? L("sim.line.fedNotHungry") : L("sim.line.fed") };
  },
  scoopTray(sim, a = {}) {
    const s = sim.s;
    if (!home(s)) return no("notHome");
    s.kit.trays.forEach((tr, i) => { if (a.tray == null || a.tray === i) tr.dirt = 0; });
    inc(s, "scoops");
    s.playerMinutes += sim.D.T.playerMinutes.scoop;
    sim.helpful("scoopTray");
    return { ok: true, line: L("kitsim.line.scooped") };
  },
  addTray(sim, a = {}) {
    const s = sim.s, k = K(sim.D), room = a.room || s.player.room;
    if (!sim.D.rooms[room] || room === "garden") return no("noRoom");
    if (s.kit.trays.length >= k.trayMax) return no("enough", L("kitsim.line.enoughTrays"));
    s.kit.trays.push({ room, dirt: 0, nearFood: !!a.nearFood });
    sim.ledger(L("kitsim.line.ledgerTray"), k.costs.tray);
    s.playerMinutes += sim.D.T.playerMinutes.tray;
    sim.helpful("addTray");
    return { ok: true, line: L("kitsim.line.trayAdded", { room: sim.D.rooms[room].label }) };
  },
  moveTray(sim, a = {}) {
    const s = sim.s, tr = s.kit.trays[a.tray || 0];
    if (!tr) return no("noTray");
    if (a.room && sim.D.rooms[a.room] && a.room !== "garden") tr.room = a.room;
    tr.nearFood = !!a.nearFood;
    sim.helpful("moveTray");
    return { ok: true, line: tr.nearFood ? L("kitsim.line.trayByFood") : L("kitsim.line.trayMoved", { room: sim.D.rooms[tr.room].label }) };
  },
  carryToTray(sim) {
    const s = sim.s, D = sim.D;
    if (!home(s)) return no("notHome");
    if (s.beh.id === "sleep") return no("asleep", L("sim.line.asleep"));
    let best = null;
    for (const tr of s.kit.trays) { const a = 1 - tr.dirt * K(D).trayDirtPenalty - (tr.nearFood ? K(D).trayNearFoodPenalty : 0); if (!best || a > best.a) best = { tr, a }; }
    if (!best) return no("noTray", L("kitsim.line.noTray"));
    s.room = best.tr.room; s.player.room = s.room;
    s.kit.carriedToTray = s.t;
    s.beh.minUntil = s.t; sim.rt.startle = true;
    sim.helpful("carryToTray");
    return { ok: true, line: L("kitsim.line.carriedToTray") };
  },
  placePost(sim, a = {}) {
    const s = sim.s, room = a.room || s.player.room;
    if (!sim.D.rooms[room] || room === "garden") return no("noRoom");
    if (!s.kit.posts.some((p) => p.room === room)) { s.kit.posts.push({ room }); sim.ledger(L("kitsim.line.ledgerPost"), K(sim.D).costs.post); }
    return { ok: true, line: L("kitsim.line.postPlaced", { room: sim.D.rooms[room].label }) };
  },
  redirectScratch(sim) {
    const s = sim.s, D = sim.D;
    if (!home(s)) return no("notHome");
    const p = s.kit.posts.find((x) => x.room === s.room) || s.kit.posts[0];
    if (!p) return no("noPost", L("kitsim.line.noPost"));
    s.player.room = s.room;
    if (s.beh.id === "scratchFurniture") {
      s.room = p.room; s.player.room = p.room;
      startBehaviour(sim, "scratchPost");
      credit(s, "scratch|post", K(D).redirectScratchGain * learningFactor(s, D));
      inc(s, "redirects");
      return { ok: true, line: L("kitsim.line.redirectScratch") };
    }
    return { ok: true, line: L("kitsim.line.postShown") };
  },
  play(sim, a = {}) {
    const s = sim.s, kind = a.kind === "hands" ? "hands" : a.kind === "ball" ? "ball" : "wand";
    if (!home(s)) return no("notHome");
    if (s.activity) return no("busy");
    if (s.beh.id === "sleep") return no("asleep", L("sim.line.asleep"));
    s.player.room = s.room;
    sim.startActivity({ kind: "play", minutes: a.minutes || sim.D.T.actionDefaults.playMinutes, toy: kind });
    return { ok: true, line: kind === "hands" ? L("kitsim.line.playHands") : L("kitsim.line.playWand") };
  },
  redirect(sim) {
    const s = sim.s;
    if (!home(s)) return no("notHome");
    s.beh.audience = true; s.beh.minUntil = s.t;
    if (!s.activity && s.beh.id !== "sleep") { s.player.room = s.room; sim.startActivity({ kind: "play", minutes: 3, toy: "wand" }); }
    return { ok: true, line: L("kitsim.line.redirect") };
  },
  giveSpace(sim) {
    const s = sim.s;
    if (s.activity && s.activity.kind === "play") endActivity(sim, "space");
    if (home(s) && s.player.room === s.room) { const other = ["living", "kitchen", "hall", "spare"].find((r) => r !== s.room); s.player.room = other; }
    s.kit.spaceGiven = s.t;
    s.trust = clamp(s.trust + 0.1, 0, 100);
    sim.helpful("giveSpace");
    return { ok: true, line: L("kitsim.line.giveSpace") };
  },
  pullOut(sim) {
    const s = sim.s, k = K(sim.D);
    if (!home(s)) return no("notHome");
    s.player.room = s.room;
    const r = punish(sim, "pullOut");
    addNeed(s, "stress", k.pullOutStress);
    s.kit.pulledOut = true; inc(s, "pullOuts");
    s.beh.minUntil = s.t;
    return { ok: true, result: r, line: L("kitsim.line.pullOut") };
  },
  spray(sim) {
    const s = sim.s;
    const r = punish(sim, "spray");
    addNeed(s, "stress", K(sim.D).sprayStress);
    inc(s, "sprays");
    return { ok: true, result: r, line: L("kitsim.line.spray") };
  },
  sitWith(sim) {
    const s = sim.s, k = K(sim.D);
    if (!home(s)) return no("notHome");
    s.player.room = s.room;
    s.kit.sitUntil = s.t + k.sitWithMinutes;
    s.playerMinutes += sim.D.T.playerMinutes.sitWith;
    sim.helpful("sitWith");
    return { ok: true, line: L("kitsim.line.sitWith") };
  },
  openDoor(sim, a = {}) {
    const s = sim.s, k = K(sim.D), d = s.world.doors[a.door];
    if (!d || a.door === "gardenDoor") return no("noDoor", L("kitsim.line.staysIn"));
    if (d.open) return { ok: true };
    d.open = true;
    if (a.door === "spareDoor" && s.kit.opened == null) {
      s.kit.opened = s.t;
      if (s.kit.confidence < k.openReadyAt) { addNeed(s, "stress", k.openTooSoonStress); s.kit.openedTooSoon = true; inc(s, "openedTooSoon"); sim.emergent("openedTooSoon", {}); }
    }
    return { ok: true, line: a.door === "spareDoor" ? L("kitsim.line.roomOpen") : null };
  },
  closeDoor(sim, a = {}) { const d = sim.s.world.doors[a.door]; if (!d) return no("noDoor"); d.open = false; return { ok: true }; },
  addHidey(sim, a = {}) { const s = sim.s, room = a.room || s.player.room; if (!s.kit.hideys.some((h) => h.room === room)) s.kit.hideys.push({ room }); return { ok: true, line: L("kitsim.line.hideyAdded") }; },
  addPerch(sim, a = {}) {
    const s = sim.s, room = a.room || s.player.room;
    if (!s.kit.perches.some((h) => h.room === room)) { s.kit.perches.push({ room }); sim.ledger(L("kitsim.line.ledgerPerch"), K(sim.D).costs.perch); }
    return { ok: true, line: L("kitsim.line.perchAdded") };
  },
  nightRoom(sim, a = {}) { if (!sim.D.rooms[a.room]) return no("noRoom"); sim.s.kit.nightRoom = a.room; return { ok: true }; },
  addHazard(sim, a = {}) {
    const s = sim.s;
    if (!sim.D.hazardMap[a.hazard] || s.world.hazards.some((h) => h.id === a.hazard && !h.fixed)) return { ok: true };
    s.world.hazards = s.world.hazards.filter((h) => h.id !== a.hazard).concat([{ id: a.hazard, room: a.room || sim.D.hazardMap[a.hazard].rooms[0], fixed: false, found: false }]);
    return { ok: true };
  },
  ignoreCry(sim) {
    const s = sim.s, na = s.nightAwake;
    if (na && (na.reason === "zoomies" || (na.reason === "company" && s.needs.stress < sim.D.N.nightDistressWakeStress))) nightHandled(s, true);
    logEvent(s, "ignoredCry", {});
    return { ok: true, line: na && na.reason === "zoomies" ? L("kitsim.line.ignoreZoomies") : L("kitsim.line.ignoreCry") };
  },
  comfort(sim, a = {}) { const r = ACTIONS.comfort(sim, a); return Object.assign(r, { line: L("kitsim.line.comfort") }); },
  leave(sim, a = {}) {
    const s = sim.s, D = sim.D;
    if (!home(s)) return no("notHome");
    if (s.activity) endActivity(sim, "leaving");
    const minutes = Math.max(1, Math.round(a.minutes || D.T.actionDefaults.leaveMinutes));
    /* The kitten stays where it is, with its room, tray, water and hiding place (no garden door, no crate). */
    s.player.away = { from: s.t, until: s.t + minutes, prepared: true, fuss: false, doors: { kitchenLiving: s.world.doors.kitchenLiving.open, gardenDoor: false } };
    aloneStart(sim, { minutes, prepared: true });
    if (s.beh.id !== "sleep") { sim.rt.startle = true; s.beh.minUntil = s.t; }
    return { ok: true, line: L("sim.line.leave") };
  }
};

/* What the player can do now. "Phone the vet" is always first. */
function availableActions(sim) {
  const s = sim.s, out = ["phoneVet"];
  if (s.events.pending) return out.concat(["decide"]);
  if (s.player.away) return out.concat(["comeBack"]);
  if (s.night) return s.nightAwake ? out.concat(["comfort", "ignoreCry", "playAtNight"]) : out;
  if (s.activity) return out.concat(s.activity.kind === "play" ? ["endPlay"] : []);
  out.push("feed", "scoopTray", "carryToTray", "play", "redirect", "redirectScratch", "sitWith", "giveSpace", "stroke", "handle", "addTray", "moveTray", "placePost", "addHidey", "addPerch", "openDoor", "closeDoor", "clean", "fixHazard", "ignore", "leave", "tellOff");
  if (s.beh.id === "hide") out.push("pullOut");
  if (s.visitor) out.push("stepIn", "endVisit");
  return out;
}

/* ---------- What an owner can see (the bots read only this) ---------- */
function observe(sim) {
  const s = sim.s, k = K(sim.D), lu = s.kit.lastTrayUse;
  return {
    trays: s.kit.trays.map((tr) => ({ room: tr.room, dirty: tr.dirt >= k.trayDirtVisibleAt, nearFood: tr.nearFood })),
    justUsedTray: !!(lu && lu.t === s.t),
    scratchingFurniture: s.beh.id === "scratchFurniture",
    hiding: s.beh.id === "hide",
    /* Sniffing and scratching at the floor, or circling, means "tray soon" (bodylang.json floorScratch). */
    toiletSignal: s.beh.id === "circle" || (s.beh.id !== "sleep" && sim.rt.ctx.toiletNeed >= sim.D.N.toiletUrgentAt),
    safeRoomOpen: !!s.world.doors.spareDoor.open,
    /* Confidence shows: exploring with its tail up, no hiding, coming to you. */
    confident: s.kit.confidence >= k.openReadyAt,
    posts: s.kit.posts.map((p) => p.room),
    playerRoom: s.player.room,
    nightReason: s.nightAwake ? s.nightAwake.reason : null,
    waterDown: !!s.world.waterDown
  };
}

/* ---------- The careful carer, the plan and the bots ---------- */
const bestOption = (sim, cardId) => sim.D.cards[cardId].card.options.slice().sort((a, b) => GRADE_ORDER[a.grade] - GRADE_ORDER[b.grade])[0].id;
export const KITTEN_PLAN = { litter: "scoopOften", play: "wandOften", safeRoom: "gradual", newThings: "gentle", handling: "dailyGentle", foodChange: "gradual" };
export function kittenPolicy(plan) {
  const P = Object.assign({}, KITTEN_PLAN, plan || {});
  const mem = { done: {}, lastScoop: -1e9, socialIdx: 0, lastSpace: -1e9, lastComfort: -1e9, ignored: {} };
  const carer = !plan;
  return {
    id: carer ? "carer" : "plan", plan: P,
    decide(sim, card) {
      if (card === "foodChange") return P.foodChange === "overnight" ? "overnight" : "gradual";
      if (card === "handPlayFriend" && P.play === "handsPlay") return "letThem";
      return bestOption(sim, card);
    },
    tick(sim, o) {
      const D = sim.D, S = D.schedule, C = S.carer, s = sim.s, out = [], m = o.minute;
      const opt = (g, id) => S.planOptions[g].find((x) => x.id === id) || S.planOptions[g][0];
      if (o.card) return out;
      const once = (key) => { const kk = o.day + ":" + key; if (mem.done[kk]) return false; mem.done[kk] = true; return true; };
      if (o.away) { if (o.crying) out.push({ type: "comeBack" }); return out; }
      if (o.night) {
        if (o.nightAwake && !mem.ignored[s.nightAwake.since]) {
          if (o.nightReason === "zoomies" || o.nightReason === "company") { mem.ignored[s.nightAwake.since] = true; out.push({ type: "ignoreCry" }); }
          else if (o.t - mem.lastComfort >= C.nightComfortEveryMinutes) { mem.lastComfort = o.t; out.push({ type: "comfort", brief: true }); }
        }
        return out;
      }
      if (o.hazardsLeft) out.push({ type: "puppyProof" });
      if (!o.waterDown) out.push({ type: "water" });
      if (o.trays.some((tr) => tr.nearFood)) o.trays.forEach((tr, i) => { if (tr.nearFood) out.push({ type: "moveTray", tray: i, room: tr.room, nearFood: false }); });
      if (o.justHadAccident) { out.push({ type: "clean", product: "enzymatic" }); return out; }
      /* Small meals at the times on the food pack, asleep or not: the food waits in the bowl (K6). */
      const g = guidance(sim), times = mealTimes(D, g.meals);
      for (let i = 0; i < times.length; i++) if (m >= times[i] && m < times[i] + 60 && !o.bowlFood && once("meal" + i)) out.push({ type: "feed" });
      if (o.activity) return out;
      /* Signs: the tray, worry, hands and the sofa. */
      if (o.toiletSignal && !o.asleep) { out.push({ type: "carryToTray" }); return out; }
      if ((o.ladder >= 1 || o.hiding) && o.t - mem.lastSpace >= C.giveSpaceEveryMinutes) { mem.lastSpace = o.t; out.push(o.visitor ? { type: "endVisit" } : { type: "giveSpace" }); return out; }
      if (o.mouthing) { out.push(P.play === "handsPlay" ? { type: "attend" } : { type: "redirect" }); return out; }
      if (o.scratchingFurniture) { if (!o.posts.includes("living")) out.push({ type: "placePost", room: "living" }); out.push({ type: "redirectScratch" }); return out; }
      const lit = opt("litter", P.litter), every = carer ? C.scoopCheckEveryMinutes : lit.scoopEveryMinutes;
      if ((carer ? o.trays.some((tr) => tr.dirty) : true) && o.t - mem.lastScoop >= every) { mem.lastScoop = o.t; out.push({ type: "scoopTray" }); }
      /* The safe room first; the rest of the house when it is confident (K2). */
      if (!o.safeRoomOpen && (P.safeRoom === "allAtOnce" || (o.confident && o.day >= C.openSafeRoomFromDay && m >= C.openSafeRoomFromMinute))) out.push({ type: "openDoor", door: "spareDoor" });
      if (o.safeRoomOpen && (carer || lit.secondTray) && o.trays.length < 2) out.push({ type: "addTray", room: C.secondTrayRoom });
      if (o.safeRoomOpen && !o.posts.includes(C.postRoom) && carer) out.push({ type: "placePost", room: C.postRoom });
      if (o.asleep) return out;
      /* Play before each meal, then the meal: hunt, catch, eat, groom, sleep (K5). */
      const pl = opt("play", P.play);
      for (let i = 0; i < times.length && i < pl.sessions; i++) {
        const at = times[i] - C.playMinutes - 5;
        if (m >= at && m < at + 20 && once("play" + i)) { out.push({ type: "play", kind: pl.kind, minutes: C.playMinutes }); return out; }
      }
      if (!o.safeRoomOpen) for (const at of C.sitWithAt) if (m >= at && m < at + 30 && once("sit" + at)) { out.push({ type: "sitWith" }); return out; }
      const hd = opt("handling", P.handling);
      for (let i = 0; i < hd.perDay && i < C.handlingAt.length; i++) { const at = C.handlingAt[i]; if (m >= at && m < at + 30 && once("handle" + at)) { out.push({ type: "handle", area: i ? "paws" : "body", seconds: 4, treats: true, stopIfWorried: true }); return out; } }
      const nt = opt("newThings", P.newThings);
      for (let i = 0; i < nt.perDay; i++) {
        const at = C.exposuresAt[0] + i * Math.floor((C.exposuresAt[C.exposuresAt.length - 1] - C.exposuresAt[0]) / Math.max(1, nt.perDay - 1));
        if (m >= at && m < at + 60 && once("expose" + i)) {
          const cats = D.socialCats.filter((x) => x.carer !== false);
          const cat = cats[mem.socialIdx++ % cats.length];
          out.push({ type: "expose", category: cat.id, intensity: nt.intensity, minutes: C.exposureMinutes, canRetreat: nt.intensity <= 1, paired: nt.intensity <= 1 });
          return out;
        }
      }
      return out;
    }
  };
}

/* ---------- Learning snapshot and the time-skip summary ---------- */
function learningSnapshot(s, D) {
  let conf = 0, n = 0;
  for (const c of D.socialCats) { conf += s.social[c.id].conf; n++; }
  const h = s.handling, areas = Object.keys(h);
  return {
    tray: s.prefs.tray || 0,
    "scratch|post": s.habits["scratch|post"] || 0,
    mouth: s.habits.mouth || 0,
    handling: areas.length ? areas.reduce((a, x) => a + h[x], 0) / areas.length : 0,
    socialConfidence: n ? conf / n : 0
  };
}
const SKIP_KEYS = ["trayUses", "scoops", "scratchPost", "scratchFurniture", "mouthMinutes", "zoomies", "hides", "huntCycles", "handPlayMinutes"];
const skipStart = (sim) => Object.fromEntries(SKIP_KEYS.map((k) => [k, sim.s.stats[k] || 0]).concat([["acc", Object.fromEntries(Object.entries(sim.s.stats).filter(([k]) => k.startsWith("acc_")))]]));
function skipEnd(sim, x0) {
  const st = sim.s.stats, kitten = {};
  for (const k of SKIP_KEYS) kitten[k] = (st[k] || 0) - (x0[k] || 0);
  kitten.causes = {};
  for (const [k, v] of Object.entries(st)) if (k.startsWith("acc_") && v - (x0.acc[k] || 0) > 0) kitten.causes[k.slice(4)] = v - (x0.acc[k] || 0);
  return { kitten };
}

/* ---------- Body language and the drawing ---------- */
function bodyLanguage(sim, out, add) {
  const s = sim.s, D = sim.D, n = s.needs, c = sim.rt.ctx, b = s.beh.id, asleep = b === "sleep", k = K(D), rung = out.ladderRung;
  out.layers.tailWag = "none";
  const log = s.stressLog || [], avg = log.length ? log.reduce((a, x) => a + x, 0) / (log.length * 60) : 0;
  if (!asleep) {
    if (c.toiletNeed >= D.N.toiletUrgentAt) add("floorScratch");
    if (n.sleepPressure > D.N.tiredAbove) { add("yawnTired"); add("sleepyEyes"); }
    if (b === "mouth") add("pouncingHands");
    if (b === "zoomies") add("racing");
    if (b === "hide") add("hidingAway");
    if (b === "cry") add("crying");
    if ((b === "follow" || b === "seekAttention" || b === "greet") && rung === 0) { add("tailUp"); out.layers.tail = "up"; }
    if (out.valence === "happy" && n.arousal < 40 && c.playerPresent && (b === "settle" || b === "groom")) add("slowBlink");
    if (b === "groom" && avg >= k.overGroomingStressAverage) add("overGrooming");
  } else if (c.playerPresent && out.valence === "happy") add("purring");
  /* The kitten drawing: pose (cats/drawing.js kittenBody) and face (kittenFace). */
  let pose = out.pose, face = asleep ? "asleep" : out.valence === "happy" ? "content" : out.valence === "ok" ? "happy" : "needy";
  if (b === "zoomies" || b === "mouth") face = "hyper";
  if (b === "cry" || b === "seekFood") face = "needy";
  if (out.signals.some((x) => x.id === "slowBlink")) face = "slowblink";
  if (!asleep && rung > 0) {
    face = rung >= 8 ? "hiss" : rung >= 4 ? "earsflat" : rung >= 2 ? "sideways" : face;
    if (rung >= 7) pose = "puffed"; else if (rung >= 5 && pose !== "hide") pose = "lash"; else if (rung >= 3 && pose !== "hide") pose = "crouch";
    if (rung === 4) face = "dilated";
  }
  out.pose = pose; out.layers.face = face;
}
function view(sim) {
  const s = sim.s, k = K(sim.D), kit = s.kit;
  return {
    trays: kit.trays.map((tr) => ({ room: tr.room, state: tr.dirt >= 2 * k.trayDirtVisibleAt ? "dirty" : tr.dirt >= k.trayDirtVisibleAt ? "used" : "clean", nearFood: tr.nearFood })),
    posts: kit.posts.map((p) => p.room), hideys: kit.hideys.map((p) => p.room), perches: kit.perches.map((p) => p.room), bowls: kit.bowls,
    safeRoomOpen: !!s.world.doors.spareDoor.open, nightRoom: kit.nightRoom,
    settled: kit.confidence >= 0.8 ? "settled" : kit.confidence >= k.openReadyAt ? "settling" : "new"
  };
}

export const KITTEN_RULES = {
  init, initWorld, context, onStart, run, minute, nightTick, lightsOut, lightsOn,
  toiletSpot: () => "tray",
  /* back from the vet: to its safe room while that is shut, else to the room with its food (K2) */
  homeRoom: (sim) => (sim.s.world.doors.spareDoor.open ? sim.s.kit.bowls || "spare" : "spare"),
  actions: KITTEN_ACTIONS, availableActions, observe,
  carerPolicy: () => kittenPolicy(), planPolicy: (plan) => kittenPolicy(plan || {}), defaultPlan: KITTEN_PLAN,
  learningSnapshot, skipStart, skipEnd, bodyLanguage, view
};
registerSpecies("kitten", KITTEN_RULES);
