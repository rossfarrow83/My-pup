/* The world: rooms and doors, objects, hazards, weather, noises, deliveries and visitors (spec 3.8, 4).
   Pure functions over the state. Everything random comes from per-day seeded streams, so the careful
   carer replaying the same seed meets exactly the same weather, noises and deliveries. */
import { STREAMS, draw, streamRng } from "./rng.js";
import { addNeed, dayIndex, habit, logEvent, minuteOfDay } from "./state.js";
import { exposure } from "./learning.js";

/* ---------- Setup ---------- */
export function initWorld(s, D) {
  const doors = {};
  for (const d of D.doors) doors[d.id] = { open: !!d.open, gate: !!d.gate };
  const items = [];
  for (const o of Object.values(D.objects)) if (o.chewKind === "household") items.push({ id: o.id, room: o.room, tidied: false, chewed: false });
  /* Hazards: a seeded pick from the pool, each in one of its rooms. */
  const r = streamRng(s.seed, STREAMS.world, "hazards");
  const pool = D.hazards.map((h) => h.id);
  const picked = [];
  while (picked.length < Math.min(D.hazardsPick, pool.length)) {
    const i = Math.floor(r.next() * pool.length);
    picked.push(pool.splice(i, 1)[0]);
  }
  const hazards = picked.sort().map((id) => { const h = D.hazardMap[id]; return { id, room: h.rooms[Math.floor(r.next() * h.rooms.length)], fixed: false, found: false }; });
  s.world = {
    doors,
    bowlFood: 0, waterDown: true, binOpen: hazards.some((h) => h.id === "onionGravy"), radioOn: false,
    mat: { down: false, room: null },
    chewToys: [{ room: "living" }], toyRoom: "living", chewOffered: 0, puzzleFood: 0,
    items, hazards,
    weather: null, today: [], noise: null, busySpikeUntil: -1
  };
  if (hazards.some((h) => h.id === "frontDoorOpen")) s.world.frontDoorOpen = true;
  if (hazards.some((h) => h.id === "stairs")) doors.stairsGate.open = true;
  if (D.rules && D.rules.initWorld) D.rules.initWorld(s, D); /* another species' home (data.js, registerSpecies) */
  planDay(s, D, dayIndex(s));
}

/* ---------- Rooms ---------- */
const ADJ_CACHE = new WeakMap();
function adjacency(D) {
  let a = ADJ_CACHE.get(D);
  if (!a) { a = D.doors.map((d) => [d.id, d.between[0], d.between[1]]); ADJ_CACHE.set(D, a); }
  return a;
}
/* Rooms the puppy can walk to from 'from' through open doors. */
export function reachable(s, D, from) {
  if (s.crate.closed) return [from];
  const out = [from], adj = adjacency(D), doors = s.world.doors;
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    for (const [id, a, b] of adj) {
      if (!doors[id].open) continue;
      const other = a === r ? b : b === r ? a : null;
      if (other && !out.includes(other)) out.push(other);
    }
  }
  return out;
}

/* ---------- Weather and the day's plan ---------- */
export function weatherFor(s, D, day) {
  const r = streamRng(s.seed, STREAMS.weather, day);
  const m = D.world.weatherByMonth.months[String(s.month)] || D.world.weatherByMonth.months["3"];
  const u = r.next();
  let kind = "dry", acc = 0;
  for (const k of ["rain", "wind", "cold"]) { acc += m[k]; if (u < acc) { kind = k; break; } }
  const warm = kind === "dry" && r.next() < (m.warm || 0) / Math.max(0.01, 1 - m.rain - m.wind - m.cold);
  return { kind, warm, bad: kind !== "dry" };
}

export function planDay(s, D, day) {
  s.world.weather = weatherFor(s, D, day);
  const base = (day * 1440) - s.startMinute; /* t of midnight that starts this day */
  const items = [];
  const W = D.world;
  for (const n of W.noises) {
    const r = streamRng(s.seed, STREAMS.world, "noise", n.id, day);
    for (let i = 0; i < n.perDay; i++) items.push({ t: base + n.fromMinute + Math.floor(r.next() * (n.toMinute - n.fromMinute)), kind: "noise", id: n.id });
  }
  const dr = streamRng(s.seed, STREAMS.visitors, "delivery", day);
  for (let i = 0; i < W.deliveries.maxPerDay; i++) if (dr.next() < W.deliveries.chance) items.push({ t: base + W.deliveries.fromMinute + Math.floor(dr.next() * (W.deliveries.toMinute - W.deliveries.fromMinute)), kind: "delivery" });
  if (s.household.busy) {
    const br = streamRng(s.seed, STREAMS.world, "busy", day);
    for (let i = 0; i < W.household.busySpikesPerDay; i++) items.push({ t: base + D.T.busySpikeWindow[0] + Math.floor(br.next() * D.T.busySpikeWindow[1]), kind: "busy" });
  }
  s.world.today = items.filter((x) => x.t > s.t).sort((a, b) => a.t - b.t || (a.kind < b.kind ? -1 : 1));
}

/* ---------- Per-minute context: what is in reach, who is here ---------- */
export function computeContext(sim) {
  const s = sim.s, D = sim.D, c = sim.rt.ctx, n = s.needs, w = s.world, N = D.N;
  /* Out in the garden together on a toilet trip, the puppy stays in the garden with you. */
  const onTrip = s.activity && s.activity.kind === "trip" && s.activity.together && s.room === "garden";
  const reach = onTrip ? ["garden"] : reachable(s, D, s.room);
  c.reach = reach;
  const away = !!s.player.away, asleep = s.player.asleep;
  const playerHome = !away && !asleep;
  c.inGarden = s.room === "garden" ? 1 : 0;
  c.notInGarden = 1 - c.inGarden;
  c.playerPresent = playerHome && s.player.room === s.room ? 1 : 0;
  c.playerElsewhereReachable = playerHome && s.player.room !== s.room && reach.includes(s.player.room) ? 1 : 0;
  c.visitorPresent = s.visitor ? 1 : 0;
  c.handInReach = c.playerPresent || (s.visitor && reach.includes("living")) ? 1 : 0;
  c.separated = away || (asleep && !(s.bed.place === "bedroom" && s.room === "bedroom")) || s.crate.closed || (playerHome && !reach.includes(s.player.room)) ? 1 : 0;
  const need = n.bladder > n.bowel ? n.bladder : n.bowel;
  c.toiletNeed = need;
  c.toiletUrgent = need >= N.toiletUrgentAt ? 1 : 0;
  c.gardenDoorShut = w.doors.gardenDoor.open ? 0 : 1;
  c.gardenReachable = reach.includes("garden") ? 1 : 0;
  c.foodReachable = w.bowlFood > 0 && reach.includes("kitchen") ? 1 : 0;
  c.waterReachable = w.waterDown && reach.includes("kitchen") ? 1 : 0;
  c.binOpenReachable = w.binOpen && reach.includes("kitchen") ? 1 : 0;
  let toy = 0;
  for (const ct of w.chewToys) if (reach.includes(ct.room)) { toy = 1; break; }
  let household = 0;
  for (const it of w.items) if (!it.tidied && reach.includes(it.room)) { household = 1; break; }
  for (const h of w.hazards) if (!h.fixed && (h.id === "cables" || h.id === "socks" || h.id === "smallToys" || h.id === "smallStuffedToy") && reach.includes(h.room)) { household = 1; break; }
  c.toyReachable = toy || reach.includes(w.toyRoom) ? 1 : 0;
  c.chewToyReachable = toy;
  c.householdReachable = household;
  c.chewReachable = toy || household ? 1 : 0;
  c.chewOffered = w.chewOffered > s.t ? 1 : 0;
  c.matHere = w.mat.down && w.mat.room === s.room ? 1 : 0;
  c.matReachable = w.mat.down && reach.includes(w.mat.room) ? 1 : 0;
  c.quietRoom = D.rooms[s.room] && D.rooms[s.room].quiet && !s.visitor && !w.noise ? 1 : 0;
  c.teething = sim.rt.age.teething || (s.scen && s.scen.teethingUntil > s.t) ? 1 : 0;
  c.fearTrigger = sim.rt.trigger > 0 ? 1 : 0;
  c.retreatAvailable = reach.length > 1 || s.room === "kitchen" ? 1 : 0;
  c.noRetreat = 1 - c.retreatAvailable;
  c.arrival = s.last.arrival != null && s.t - s.last.arrival <= D.selection.arrivalWindowMinutes && (c.playerPresent || s.visitor) ? 1 : 0;
  c.novelty = 0;
  c.gardenPrefHere = c.inGarden ? s.prefs.garden_grass : 0;
  c.matHabitHere = c.matHere ? habit(s, "settle|mat") : 0;
  c.bedHabit = (s.crate.assoc + 1) / 2;
  c.canToiletNow = canToiletNow(s, D, c, need);
  if (D.rules && D.rules.context) D.rules.context(sim, c); /* another species' own context (data.js, registerSpecies) */
  return c;
}

function canToiletNow(s, D, c, need) {
  const N = D.N, L = D.L, n = s.needs;
  if (need >= N.toiletMax) return 1;
  if (c.inGarden) {
    const a = s.activity;
    if (a && a.kind === "trip" && a.fail) return 0;
    if (s.toiletReluctance > 0 && c.playerPresent && !(a && a.kind === "trip")) return 0;
    return n.bladder >= (a && a.kind === "trip" ? N.gardenWeeOnTripFrom : N.gardenWeeFrom) || n.bowel >= N.gardenPooFrom ? 1 : 0;
  }
  if (need >= L.indoorToiletStrongPrefAt) {
    for (const sp of D.spotList) if (!sp.outside && c.reach.includes(sp.room) && s.prefs[sp.id] >= L.indoorToiletStrongPrefAbove) return 1;
  }
  if (need >= N.toiletUrgentAt && s.hideToilet >= L.hiddenToiletHideAbove && c.playerPresent && c.reach.includes("living")) return 1;
  return 0;
}

/* Where the puppy toilets now: the highest-preference spot it can reach (spec 3.6.4). */
export function chooseToiletSpot(s, D, c) {
  if (D.rules && D.rules.toiletSpot) return D.rules.toiletSpot(s, D, c);
  if (s.crate.closed) return "crate";
  if (c.inGarden) return s.prefs.garden_patio > s.prefs.garden_grass ? "garden_patio" : "garden_grass";
  const L = D.L;
  if (c.playerPresent && s.hideToilet >= L.hiddenToiletHideAbove && c.reach.includes("living")) return "behind_sofa";
  let best = null, bv = -1;
  for (const sp of D.spotList) {
    if (!c.reach.includes(sp.room)) continue;
    if (sp.hidden && s.hideToilet < L.hiddenToiletHideAbove) continue;
    const v = s.prefs[sp.id];
    if (v > bv) { bv = v; best = sp.id; }
  }
  if (s.night && s.room === s.bed.place && s.prefs.bed > bv) best = "bed";
  return best || (s.room + "_floor");
}

/* ---------- Scheduled world items: noises, deliveries, busy moments ---------- */
export function tickWorld(sim) {
  const s = sim.s, D = sim.D, w = s.world;
  if (w.noise && s.t >= w.noise.until) w.noise = null;
  while (w.today.length && w.today[0].t <= s.t) {
    const it = w.today.shift();
    if (it.kind === "noise") noiseStarts(sim, D.world.noises.find((n) => n.id === it.id));
    else if (it.kind === "delivery") deliveryArrives(sim);
    else if (it.kind === "busy") busyMoment(sim);
  }
}

function roomDistance(s, D, a, b) {
  if (a === b) return 0;
  return D.doors.some((d) => (d.between[0] === a && d.between[1] === b) || (d.between[1] === a && d.between[0] === b)) ? 1 : 2;
}

function noiseStarts(sim, n) {
  const s = sim.s, D = sim.D;
  if (s.night) return;
  s.world.noise = { id: n.id, until: s.t + n.minutes };
  const dist = roomDistance(s, D, s.room, n.room);
  const intensity = dist === 0 ? n.intensitySameRoom : dist === 1 ? n.intensityNextRoom : n.intensityFar;
  addNeed(s, "arousal", n.arousal);
  if (s.beh.id === "sleep" && dist === 0) sim.wake("noise");
  exposure(sim, { category: n.category, intensity, minutes: n.minutes, canRetreat: sim.rt.ctx.reach ? sim.rt.ctx.reach.length > 1 : true, paired: false, forced: false, source: n.id });
}

function deliveryArrives(sim) {
  const s = sim.s, D = sim.D, W = D.world.deliveries;
  if (s.night) return;
  addNeed(s, "arousal", D.N.arousalDoorbellSpike);
  if (s.beh.id === "sleep") sim.wake("doorbell");
  const inHall = s.room === "hall";
  exposure(sim, { category: "doorbell", intensity: inHall ? W.doorbellIntensity : W.doorbellIntensity - 1, minutes: 1, canRetreat: true, paired: false, forced: false, source: "delivery" });
  if (inHall) exposure(sim, { category: "delivery", intensity: D.T.deliveryIntensity, minutes: W.minutes, canRetreat: true, paired: false, forced: false, source: "delivery" });
  logEvent(s, "doorbell", { by: "delivery" });
}

function busyMoment(sim) {
  const s = sim.s, H = sim.D.world.household;
  if (s.night) return;
  addNeed(s, "arousal", H.busyArousal);
  if (s.beh.id === "sleep" && draw(s.seed, STREAMS.world, s.t, 7) < H.busyNapInterruptChance) sim.wake("busy");
}

/* ---------- Visitors (spec 4.4, 4.5) ---------- */
export function visitorArrives(sim, v) {
  const s = sim.s, D = sim.D, style = D.visitorStyles[v.style] || D.visitorStyles.calm;
  const child = /^children/.test(v.category);
  s.visitor = { category: v.category, style: style.id, until: s.t + (v.minutes || D.T.actionDefaults.visitorMinutes), briefed: !!v.briefed, childJob: !!v.childJob, child, peak: s.needs.stress, arrivedAt: s.t, ignoredRungs: 0 };
  s.last.arrival = s.t;
  addNeed(s, "arousal", D.N.arousalDoorbellSpike * D.T.doorbellVisitorShare + (v.briefed ? style.arousal * D.T.briefedVisitorArousalShare : style.arousal));
  sim.pulse("bladder", D.N.visitorBladderPulse, 0, 1);
  if (s.beh.id === "sleep") sim.wake("visitor");
  logEvent(s, "visitor", { category: v.category, style: style.id, briefed: !!v.briefed });
}

export function tickVisitor(sim) {
  const s = sim.s, D = sim.D, v = s.visitor;
  if (!v) return;
  const C = D.world.child, style = D.visitorStyles[v.style];
  let trigger = 0;
  if (v.child && !v.childJob && !s.player.away) {
    if (draw(s.seed, STREAMS.visitors, s.t, 11) < C.hugChancePerMinute) trigger = C.hugDiscomfort;
  } else if (v.child && v.childJob) {
    if (draw(s.seed, STREAMS.visitors, s.t, 11) < C.hugChancePerMinute) trigger = C.hugDiscomfort * C.jobDiscomfortMul;
  }
  if (style.forced && !v.briefed && draw(s.seed, STREAMS.visitors, s.t, 12) < D.T.forcedVisitorTriggerChance) trigger = Math.max(trigger, D.T.forcedVisitorTrigger);
  if (trigger) { sim.rt.trigger = Math.max(sim.rt.trigger, trigger); addNeed(s, "stress", trigger * D.T.visitorTriggerStressShare); }
  if (s.needs.stress > v.peak) v.peak = s.needs.stress;
  if (s.t >= v.until || (v.child && sim.rt.rung >= C.leaveAtRung)) visitorLeaves(sim, v.child && sim.rt.rung >= C.leaveAtRung ? "signals" : "time");
}

export function visitorLeaves(sim, why) {
  const s = sim.s, D = sim.D, v = s.visitor;
  if (!v) return;
  const style = D.visitorStyles[v.style];
  exposure(sim, { category: v.category, intensity: v.briefed ? 1 : style.intensity, minutes: s.t - v.arrivedAt, canRetreat: v.briefed || v.childJob, paired: v.briefed || v.childJob, forced: style.forced && !v.briefed, source: "visitor", peakOverride: v.peak });
  s.visitor = null;
  logEvent(s, "visitorLeft", { why, category: v.category });
}
