/* Body language and the plain view the UI draws (spec 6.2, 6.3, 7.8). No DOM. The view never contains
   hidden numbers except the optional meters at the "full" indicator level, and those use text bands. */
import { L } from "./words.js";
import { ageDays, ageWeeks, hhmm, minuteOfDay, trialDay } from "./state.js";

/* Discomfort and the ladder rung (spec 6.2). Returns { rung, shown } where shown allows for skipped rungs. */
export function ladderRung(s, D, trigger) {
  const R = D.ladderRules;
  const stress = s.needs.stress;
  const T = D.T;
  let discomfort = trigger > 0 ? Math.max(stress, trigger + stress * T.discomfortStressCarry) : stress * T.discomfortNoTriggerMul;
  discomfort += R.sensitivityShift * (s.profile.sensitivity - 0.5) * 2;
  let rung = 0;
  for (const r of D.ladder) if (discomfort >= r.discomfortAt) rung = r.rung;
  if (s.visitor && s.visitor.child && rung > R.maxRungWithChild) rung = R.maxRungWithChild;
  if (s.scen && s.scen.gentleUntil > s.t && D.scenarioRules && rung > D.scenarioRules.gentleMaxRung) rung = D.scenarioRules.gentleMaxRung;
  const suppressed = Math.floor(s.skip * 10 * R.skipPerTenth + 1e-9);
  const shown = rung === 0 ? 0 : rung <= suppressed ? 0 : rung;
  return { rung, shown, discomfort };
}

function valenceOf(s, D) {
  const V = D.valence, n = s.needs;
  const v = 1 - (V.stressWeight * n.stress + V.comfortWeight * (100 - n.comfort) + V.socialWeight * n.social) / 100;
  return v;
}

/* Pose, layers and visible signals for the current minute. */
export function bodyLanguage(sim) {
  const s = sim.s, D = sim.D, N = D.N, n = s.needs, c = sim.rt.ctx, b = D.behaviourMap[s.beh.id];
  let poseId = b ? b.pose : "stand";
  const J = D.T.jumpUpPoseAbove;
  if ((s.beh.id === "greet" || s.beh.id === "seekAttention") && (s.habits.jumpUp || 0) > J[s.beh.id]) poseId = "jumpUp";
  const pose = D.poses[poseId] || D.poses.stand;
  const layers = Object.assign({}, pose.layers);
  const signals = [];
  const add = (id) => { const sg = D.signals[id]; if (sg && !signals.some((x) => x.id === id)) signals.push({ id, caption: sg.caption, durationSec: sg.durationSec }); };
  const asleep = s.beh.id === "sleep";
  const val = valenceOf(s, D);
  if (!asleep) {
    layers.tailWag = val > D.tailWag.looseWagValenceAbove ? (n.arousal > D.tailWag.fastWagArousalAbove ? "fast" : "loose") : "none";
    if (c.toiletNeed >= N.toiletSubtleAt && !c.inGarden) { add("noseDown"); add("restless"); }
    if (c.toiletNeed >= N.toiletUrgentAt && !c.inGarden) { add("circling"); if (s.beh.id === "goToDoor") add("atDoor"); if ((s.habits.seekAttention || 0) > 0.4) add("whineSoft"); }
    if (n.sleepPressure > N.tiredAbove) { add("yawnTired"); add("slowBlink"); }
    if (s.beh.id === "mouth" || (n.arousal > N.arousalHighAbove && s.beh.id !== "zoomies")) { add("grabbing"); layers.eyes = "wide"; }
    if (s.beh.id === "invitePlay") add("playBow");
    if (s.beh.id === "greet" && poseId === "jumpUp") add("jumpingUp");
    if (s.beh.id === "greet" && poseId !== "jumpUp") add("looseWiggle");
    if (s.beh.id === "cry") add("crying");
    if (val > 0.75 && n.arousal < 50 && (s.beh.id === "settle" || s.beh.id === "playAlone" || s.beh.id === "follow")) add("looseWiggle");
  } else layers.tailWag = "none";
  if (s.health.conditions.some((x) => !x.recoveredAt || s.t < x.recoveredAt)) add("quietOffColour");
  /* The ladder: early signs of worry, later signs if early ones have been ignored. */
  const lr = sim.rt.ladder || { shown: 0 };
  let cutaway = null;
  if (lr.shown > 0 && !asleep) {
    const rung = D.ladder.find((r) => r.rung === lr.shown);
    for (const id of rung.signals) add(id);
    if (lr.shown >= 4) { layers.ears = "back"; layers.tail = "low"; layers.weight = "back"; }
    if (lr.shown >= 5) { layers.tail = "tucked"; layers.tailWag = "none"; }
    if (lr.shown >= 6) layers.eyes = "whale";
    if (lr.shown >= 7) layers.mouth = "tight";
    if (lr.shown >= 8) layers.mouth = "growl";
    if (lr.shown >= 9) cutaway = D.ladderRules.snapCutawayText;
  }
  const out = {
    pose: poseId, layers, signals, ladderRung: lr.shown,
    valence: val > 0.6 ? "happy" : val > 0.35 ? "ok" : "unhappy",
    arousal: n.arousal > 70 ? "excited" : n.arousal > 40 ? "lively" : "calm",
    cutaway
  };
  /* Another species reads its own body language from the same state (data.js, registerSpecies). */
  if (D.rules && D.rules.bodyLanguage) D.rules.bodyLanguage(sim, out, add);
  return out;
}

/* "What is it doing?" in words. Never reveals hidden numbers (spec 6.3). */
export function describe(sim, bl) {
  const s = sim.s, D = sim.D, b = D.behaviourMap[s.beh.id];
  const name = s.profile.name || sim.text(L("sim.describe.yourPuppy"));
  const room = D.rooms[s.room] ? D.rooms[s.room].label : s.room;
  let what = b ? b.label : s.beh.id;
  if (s.beh.id === "chew" && s.beh.target) {
    const tg = s.beh.target;
    what = sim.text(tg.kind === "toy" ? L("sim.describe.chewToy") : D.objects[tg.id] ? L("sim.describe.chewThe", { item: D.objects[tg.id].label }) : D.hazardMap[tg.id] ? L("sim.describe.chewing", { item: D.hazardMap[tg.id].label }) : L("sim.describe.chewSomething"));
  }
  const sig = bl.signals.slice(0, 3).map((x) => x.caption);
  const said = sig.length ? sig.join(", ") : "";
  const vars = { name, what, room, signals: said ? said.charAt(0).toUpperCase() + said.slice(1) : "" };
  return sim.text(s.room === "garden" ? (said ? L("sim.describe.gardenSignals", vars) : L("sim.describe.garden", vars)) : (said ? L("sim.describe.roomSignals", vars) : L("sim.describe.room", vars)));
}

const METERS = [["hunger", L("sim.meter.hunger")], ["thirst", L("sim.meter.thirst")], ["bladder", L("sim.meter.bladder")], ["bowel", L("sim.meter.bowel")], ["sleepPressure", L("sim.meter.sleepPressure")], ["social", L("sim.meter.social")], ["boredom", L("sim.meter.boredom")], ["stress", L("sim.meter.stress")]];

export function indicators(sim, level) {
  const s = sim.s, D = sim.D, lv = D.indicatorLevels[level] || D.indicatorLevels.hints, B = D.meterBands, n = s.needs, I = D.T.indicatorThresholds;
  const band = (v) => (v >= B.high ? "urgent" : v >= B.medium ? "high" : v >= B.low ? "medium" : "low");
  const bubbles = [];
  const c = sim.rt.ctx;
  const push = (id, urgent) => { if (lv.bubbles === "all" || (lv.bubbles === "urgent" && urgent)) bubbles.push({ id, text: D.bubbles[id].text }); };
  if (s.beh.id !== "sleep") {
    if (c.toiletNeed >= D.N.toiletUrgentAt) push("toilet", true); else if (c.toiletNeed >= D.N.toiletSubtleAt) push("toilet", false);
    if (n.sleepPressure > D.N.overtiredAbove) push("tired", true); else if (n.sleepPressure > D.N.tiredAbove) push("tired", false);
    if ((sim.rt.ladder && sim.rt.ladder.shown >= I.bubbleLadderRung) || n.stress > I.bubbleStressAbove) push("tooMuch", true);
    if (n.hunger > I.bubbleNeedAbove) push("hungry", true);
    if (n.social > I.bubbleNeedAbove) push("lonely", true);
    if (n.boredom > I.bubbleNeedAbove) push("bored", false);
  }
  return {
    level: lv.id,
    meters: lv.meters ? METERS.map(([k, label]) => ({ id: k, label: sim.text(label), band: k === "stress" ? (n.stress > I.stressWorriedAbove ? "worried" : n.stress > I.stressUnsettledAbove ? "unsettled" : "calm") : band(n[k]) })) : null,
    bubbles,
    captions: lv.captions
  };
}

/* The Puppy log: what a real owner would know (spec 6.3 "Realism"). Minutes ago, not hidden numbers. */
export function puppyLog(s) {
  const ago = (t) => (t == null ? null : s.t - t);
  const asleep = s.beh.id === "sleep";
  return {
    lastWee: ago(s.last.wee), lastPoo: ago(s.last.poo), lastMeal: ago(s.last.meal), lastTrip: ago(s.last.trip), lastDrink: ago(s.last.drink),
    awakeFor: asleep ? 0 : s.t - (s.last.wake == null ? 0 : Math.max(s.last.wake, s.awakeSince || 0)),
    asleepFor: asleep ? s.t - s.beh.since : 0,
    aloneToday: s.day.maxAloneMinutes, accidentsToday: s.day.accidents, mealsToday: s.day.meals
  };
}

export function buildView(sim, opts = {}) {
  const s = sim.s, D = sim.D, mod = minuteOfDay(s);
  const bl = bodyLanguage(sim);
  const level = opts.indicators || sim.rt.diff.indicators;
  const w = s.world;
  return {
    v: 1,
    clock: { t: s.t, day: trialDay(s), keyDay: s.keyDay, minuteOfDay: mod, time: hhmm(mod), isNight: s.night, ageDays: ageDays(s), ageWeeks: ageWeeks(s), weather: Object.assign({}, w.weather) },
    puppy: {
      name: s.profile.name, room: s.room, behaviour: s.beh.id, behaviourLabel: (D.behaviourMap[s.beh.id] || {}).label || s.beh.id,
      since: s.beh.since, asleep: s.beh.id === "sleep", awakeAtNight: !!s.nightAwake, inCrate: !!s.crate.closed,
      pose: bl.pose, layers: bl.layers, signals: bl.signals, ladderRung: bl.ladderRung, valence: bl.valence, arousal: bl.arousal, cutaway: bl.cutaway,
      describe: describe(sim, bl), size: s.profile.size, breed: s.profile.breed, ageWeeks: ageWeeks(s)
    },
    indicators: indicators(sim, level),
    log: puppyLog(s),
    world: {
      doors: Object.fromEntries(Object.entries(w.doors).map(([k, d]) => [k, d.open])),
      mat: Object.assign({}, w.mat), bowlFood: w.bowlFood > 0, waterDown: w.waterDown, binOpen: w.binOpen, radioOn: w.radioOn,
      chewToys: w.chewToys.map((x) => x.room),
      items: w.items.filter((x) => !x.tidied).map((x) => ({ id: x.id, room: x.room, chewed: x.chewed })),
      hazards: w.hazards.map((h) => ({ id: h.id, room: h.room, fixed: h.fixed, label: D.hazardMap[h.id].label, fix: D.hazardMap[h.id].fixLabel, why: D.hazardMap[h.id].why })),
      visitor: s.visitor ? { category: s.visitor.category, style: s.visitor.style, briefed: s.visitor.briefed, child: s.visitor.child } : null,
      noise: w.noise ? w.noise.id : null,
      scentLeft: Object.keys(s.scent)
    },
    player: { room: s.player.room, away: !!s.player.away, asleep: s.player.asleep, awayFor: s.player.away ? s.t - s.player.away.from : 0 },
    activity: s.activity ? { kind: s.activity.kind, endsIn: s.activity.until - s.t } : null,
    decision: sim.cardView(),
    lines: sim.rt.lines.slice(-5),
    actions: sim.availableActions()
  };
}

/* The view with what another species adds (its own things in the home): view.species. */
export function speciesView(sim, view) {
  if (sim.D.rules && sim.D.rules.view) view.species = sim.D.rules.view(sim);
  return view;
}
