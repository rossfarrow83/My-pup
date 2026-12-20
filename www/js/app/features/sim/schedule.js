/* Routines, bots, time skips and key days (spec 3.11, 3.12, 8.5, 9.1).
   - observe(sim): what an owner could see right now. Bots decide from this only, never from hidden needs.
   - Policies: carerPolicy (the careful carer of 9.1), planPolicy (the routine planner of 8.5, followed with
     small seeded slips), neglectPolicy (a test bot: meals only). A policy is { id, tick(sim, obs), decide(sim, card) }.
   - runPolicy(sim, policy, minutes): runs a policy minute by minute. Used for the carer comparison,
     time skips and tests.
   - Quick trial: keyDays(), startQuickTrial(), timeSkip() between key days with a "What happened" summary.
   - Live trial: momentsForDay() turns the routine plan into today's planned moments; liveCatchUp() plays
     the model forward over the time the app was closed, applying only the moments answered in their window.
   All numbers come from schedule.json (and the age curves). */
import { STREAMS, draw } from "./rng.js";
import { interp } from "./curves.js";
import { ageDays, dayIndex, minuteOfDay, learningSnapshot, addLearning } from "./state.js";
import { createSim, deserialize } from "./engine.js";
import { bodyLanguage } from "./bodylang.js";

const GRADE_ORDER = { best: 0, good: 1, poor: 2, harmful: 3 };
const SIGNAL_BEHAVIOURS = { circle: true, goToDoor: true };
/* Visible body-language signals (bodylang.json) that mean "I need the toilet soon". */
const TOILET_SIGNALS = { noseDown: true, restless: true, circling: true, atDoor: true };

/* ---------- What an owner can observe ---------- */
export function observe(sim) {
  const s = sim.s, last = s.last;
  const asleep = s.beh.id === "sleep";
  const lm = s.lastMoment;
  const signals = asleep ? [] : bodyLanguage(sim).signals.map((x) => x.id);
  return {
    signals,
    t: s.t, minute: minuteOfDay(s), day: dayIndex(s), ageDays: ageDays(s),
    night: s.night, nightAwake: !!s.nightAwake, asleep,
    behaviour: s.beh.id, room: s.room, inGarden: s.room === "garden",
    activity: s.activity ? s.activity.kind : null,
    away: !!s.player.away, awayFor: s.player.away ? s.t - s.player.away.from : 0,
    crying: s.beh.id === "cry",
    toiletSignal: !!SIGNAL_BEHAVIOURS[s.beh.id] || signals.some((id) => TOILET_SIGNALS[id]),
    justWeedOutside: !!(lm && lm.kind === "toilet" && lm.t === s.t),
    justHadAccident: !!(lm && lm.kind === "accident" && s.t - lm.t <= 1),
    accidentSpot: lm && lm.kind === "accident" ? lm.spot : null,
    ladder: sim.rt.ladder.shown,
    mouthing: s.beh.id === "mouth",
    lastWee: last.wee, lastMeal: last.meal, lastTrip: last.trip, lastWake: last.wake, lastPlayEnd: last.playEnd,
    awakeFor: asleep ? 0 : s.t - Math.max(last.wake == null ? 0 : last.wake, s.awakeSince || 0),
    visitor: s.visitor ? { child: !!s.visitor.child, briefed: !!s.visitor.briefed, childJob: !!s.visitor.childJob } : null,
    card: s.events.pending ? s.events.pending.card : null,
    bowlFood: s.world.bowlFood > 0,
    walkOk: !!s.flags.walkOk,
    aloneResult: s.alone.lastResult || null,
    hazardsLeft: s.world.hazards.some((h) => !h.fixed),
    itemsLeft: s.world.items.some((x) => !x.tidied),
    ...(sim.D.rules && sim.D.rules.observe ? sim.D.rules.observe(sim) : null)
  };
}

/* Published guidance an owner reads: a rough toilet gap for the age, meals a day, awake spell. */
export function guidance(sim) {
  const D = sim.D, a = ageDays(sim.s);
  return {
    toiletGap: interp(D.ages.bladderAwakeMinutes, a),
    meals: Math.round(interp(D.ages.mealsPerDay, a)),
    awakeSpell: interp(D.ages.awakeSpellMinutes, a)
  };
}

/* The common "5 minutes per month of age" guide (exerciseMinutesPerMonthOfAge in ages.json). */
export function walkMinutes(sim, o) {
  return Math.max(1, Math.round(interp(sim.D.ages.exerciseMinutesPerMonthOfAge, o.ageDays) * o.ageDays / sim.D.N.daysPerMonth));
}

export function mealTimes(D, meals) {
  const by = D.schedule.mealTimes.byCount;
  return by[String(meals)] || by[Object.keys(by).sort().pop()];
}

const bestOption = (sim, cardId) => {
  const def = sim.D.cards[cardId];
  return def.card.options.slice().sort((a, b) => GRADE_ORDER[a.grade] - GRADE_ORDER[b.grade])[0].id;
};

/* ---------- The careful carer (spec 9.1) ---------- */
export function carerPolicy() {
  const mem = { done: {}, aloneMinutes: null, lastAloneDay: -1, socialIdx: 0, bedNights: 0, proofed: false, cleanedFor: null, rewardedFor: null };
  return {
    id: "carer",
    decide: (sim, card) => bestOption(sim, card),
    tick(sim, o) {
      const C = sim.D.schedule.carer, s = sim.s, out = [];
      if (o.card) return out;
      const once = (key) => { const k = o.day + ":" + key; if (mem.done[k]) return false; mem.done[k] = true; return true; };
      if (o.away) { if (o.crying || o.ladder >= 2) out.push({ type: "comeBack" }); return out; }
      if (o.night) {
        /* Crying at night: a calm trip out first; if it has just been out, brief calm comfort. */
        if (o.nightAwake && !o.activity) {
          if (o.lastTrip == null || o.t - o.lastTrip > C.nightTripGapMinutes) out.push({ type: "nightTrip", calm: true });
          else if (mem.lastComfort == null || o.t - mem.lastComfort >= C.nightComfortEveryMinutes) { mem.lastComfort = o.t; out.push({ type: "comfort", brief: true }); }
        }
        else if (o.justWeedOutside && mem.rewardedFor !== o.t) { mem.rewardedFor = o.t; out.push({ type: "reward", kind: "praise", delaySec: C.markerDelaySec, marker: true }); }
        return out;
      }
      if (!mem.proofed) { mem.proofed = true; out.push({ type: "puppyProof" }); }
      /* Reward a wee outside straight away, with the marker. */
      if (o.justWeedOutside && mem.rewardedFor !== o.t) { mem.rewardedFor = o.t; out.push({ type: "reward", kind: "treat", delaySec: C.markerDelaySec, marker: true }); return out; }
      /* An accident: calm interrupt, then clean with an enzymatic cleaner. No telling off. */
      if (o.justHadAccident) { out.push({ type: "interrupt" }); return out; }
      if (s.lastMoment && s.lastMoment.kind === "accident" && mem.cleanedFor !== s.lastMoment.t && !o.activity) { mem.cleanedFor = s.lastMoment.t; out.push({ type: "clean", product: "enzymatic" }); }
      /* Body language: step in early and give space. */
      if (o.ladder >= 1 && (mem.lastSpace == null || o.t - mem.lastSpace >= C.giveSpaceEveryMinutes)) {
        mem.lastSpace = o.t;
        if (o.visitor) out.push({ type: o.visitor.child ? "childJob" : "stepIn" }, { type: "endVisit" });
        else out.push({ type: "giveSpace" });
        return out;
      }
      if (o.visitor && !o.visitor.briefed) out.push({ type: "briefVisitor" });
      if (o.visitor && o.visitor.child && !o.visitor.childJob) out.push({ type: "childJob" });
      if (o.mouthing && !o.activity) out.push({ type: "redirect" });
      if (o.activity && o.activity !== "trip") return out;
      if (o.activity === "trip") return out;
      const g = guidance(sim);
      const m = o.minute;
      /* Meals at the times on the food pack. */
      const times = mealTimes(sim.D, g.meals);
      for (let i = 0; i < times.length; i++) if (m >= times[i] && m < times[i] + 60 && !o.bowlFood && once("meal" + i)) { out.push({ type: "feed" }); break; }
      /* Toilet trips: signals, after waking, after meals and play, and on the age guidance. */
      const sinceTrip = o.lastTrip == null ? 1e9 : o.t - o.lastTrip;
      const afterMeal = o.lastMeal != null && o.t - o.lastMeal >= C.afterMealMinutes[0] && o.t - o.lastMeal <= C.afterMealMinutes[1] && (o.lastTrip == null || o.lastTrip < o.lastMeal + C.afterMealMinutes[0]);
      const afterWake = !o.asleep && o.awakeFor >= C.afterWakeMinutes && o.awakeFor <= C.afterWakeMinutes + C.eventWindowMinutes && (o.lastTrip == null || o.lastTrip < o.t - o.awakeFor);
      const afterPlay = o.lastPlayEnd != null && o.t - o.lastPlayEnd >= C.afterPlayMinutes && o.t - o.lastPlayEnd <= C.afterPlayMinutes + C.eventWindowMinutes && (o.lastTrip == null || o.lastTrip < o.lastPlayEnd);
      const gapDue = !o.asleep && sinceTrip >= g.toiletGap * C.gapFactor && (o.lastWee == null || o.t - o.lastWee >= g.toiletGap * C.gapFactor * C.minSinceWeeFactor);
      /* The last trip just before bed, whenever the one before was. */
      if (m >= C.lastTripMinute && m < sim.D.N.lightsOutMinute && once("lastTrip")) { out.push({ type: "takeOut", together: true, force: true }); return out; }
      if ((o.toiletSignal || afterMeal || afterWake || afterPlay || gapDue) && sinceTrip >= C.minTripGapMinutes && !o.asleep) {
        out.push({ type: "takeOut", together: true });
        return out;
      }
      if (o.asleep) return out;
      /* Bed moves one step at a time, every few nights, towards where it will sleep long term. */
      if (m === C.bedMoveCheckMinute && once("bed")) {
        mem.bedNights++;
        const order = Object.keys(sim.D.L.bedPlaceSteps).sort((a, b) => sim.D.L.bedPlaceSteps[a] - sim.D.L.bedPlaceSteps[b]);
        const i = order.indexOf(s.bed.place);
        if (C.bedMoveEveryNights > 0 && s.bed.nightsAtPlace >= C.bedMoveEveryNights && i < order.length - 1 && o.ageDays >= C.bedMoveFromAgeDays) out.push({ type: "bedPlace", place: order[i + 1] });
      }
      /* Play, training, mat practice, handling, gentle new things, short alone practice. */
      for (const at of C.playAt) if (m >= at && m < at + 30 && o.awakeFor < g.awakeSpell && once("play" + at)) { out.push({ type: "play", minutes: C.playMinutes, kind: "tug" }); return out; }
      for (const [at] of C.trainingSessions) if (m >= at && m < at + 30 && once("train" + at)) { out.push({ type: "train", cue: "sit", method: "lure", reps: C.trainingReps, markerDelaySec: C.markerDelaySec }); return out; }
      for (const at of C.matPracticeAt) if (m >= at && m < at + 30 && once("mat" + at)) { out.push({ type: "putMat", room: o.room }); break; }
      for (const at of C.handlingAt) if (m >= at && m < at + 30 && once("handle" + at)) { out.push({ type: "handle", area: "ears", gentle: true, stopIfWorried: true, treats: true }); return out; }
      for (const at of C.exposuresAt) if (m >= at && m < at + 60 && once("expose" + at)) {
        const cats = sim.D.socialCats.filter((c) => c.carer !== false);
        const cat = cats[mem.socialIdx++ % cats.length];
        out.push({ type: "expose", category: cat.id, intensity: 1, minutes: C.exposureMinutes, canRetreat: true, paired: true });
        return out;
      }
      for (const at of C.aloneSessionsAt) if (m >= at && m < at + 60 && o.lastTrip != null && o.t - o.lastTrip <= 20 && once("alone" + at)) {
        if (mem.aloneMinutes == null) mem.aloneMinutes = C.aloneStartMinutes;
        else if (o.aloneResult === "grew") mem.aloneMinutes = Math.round(mem.aloneMinutes * C.aloneGrowth * 10) / 10;
        else if (o.aloneResult === "cut") mem.aloneMinutes = Math.max(C.aloneStartMinutes, Math.round(mem.aloneMinutes / C.aloneGrowth * 10) / 10);
        /* Build towards the goal of about 30 minutes (S21), never past it at this age. */
        out.push({ type: "leave", minutes: Math.max(1, Math.round(Math.min(mem.aloneMinutes, sim.D.L.aloneGoalMinutes))), chew: true, lowKey: true });
        return out;
      }
      if (o.walkOk && m >= C.walkAt && m < C.walkAt + 60 && once("walk")) { out.push({ type: "walk", minutes: walkMinutes(sim, o), sniff: true, quiet: true }); return out; }
      return out;
    }
  };
}

/* ---------- The routine planner's plan, followed with small seeded slips (spec 8.5) ---------- */
export const DEFAULT_PLAN = { toilet: "hourlyPlus", alone: "shortGrowing", newThings: "gentle", night: "roomMovingSlowly", training: "shortTwice", foodChange: "gradual" };

export function planPolicy(plan = {}) {
  const P = Object.assign({}, DEFAULT_PLAN, plan);
  const carer = carerPolicy();
  const mem = { done: {}, aloneMinutes: null, socialIdx: 0, slipUntil: -1 };
  return {
    id: "plan",
    plan: P,
    decide(sim, card) {
      if (card === "foodChange") return P.foodChange === "overnight" ? "overnight" : "gradual";
      if (card === "firstNight") return P.night === "kitchenStraightAway" ? "kitchenCrate" : "bedroom";
      return bestOption(sim, card);
    },
    tick(sim, o) {
      const D = sim.D, S = D.schedule, opt = (group, id) => S.planOptions[group].find((x) => x.id === id) || S.planOptions[group][0];
      const out = [], m = o.minute;
      if (o.card) return out;
      const once = (key) => { const k = o.day + ":" + key; if (mem.done[k]) return false; mem.done[k] = true; return true; };
      /* Night, accidents, rewards, meals and the last trip follow the careful routine. */
      if (o.away || o.night || o.justWeedOutside || o.justHadAccident || o.ladder >= 1 || (o.activity && o.activity !== "trip")) return carer.tick(sim, o);
      if (o.activity === "trip") return out;
      /* Reactions follow the lessons too: mouthing is redirected to a toy. */
      if (o.mouthing) out.push({ type: "redirect" });
      const g = guidance(sim);
      const slip = S.planSlips;
      if (!o.bowlFood) {
        const times = mealTimes(D, g.meals);
        for (let i = 0; i < times.length; i++) {
          const late = draw(sim.s.seed, STREAMS.plan, o.day * 16 + i, 1) < slip.mealLateChance ? slip.mealLateMinutes : 0;
          if (m >= times[i] + late && m < times[i] + 60 + late && once("meal" + i)) { out.push({ type: "feed" }); return out; }
        }
      }
      const t = opt("toilet", P.toilet);
      const sinceTrip = o.lastTrip == null ? 1e9 : o.t - o.lastTrip;
      let due = false;
      if (t.gapMinutes == null && t.gapFactor == null) due = o.toiletSignal && sim.s.beh.id === "goToDoor";
      else {
        const gap = t.gapMinutes != null ? t.gapMinutes : g.toiletGap * t.gapFactor;
        const late = draw(sim.s.seed, STREAMS.plan, Math.floor(o.t / 60), 2) < slip.tripLateChance ? slip.tripLateMinutes : 0;
        due = !o.asleep && sinceTrip >= gap + late;
        if (t.afterEvents) {
          const C = D.schedule.carer;
          due = due || o.toiletSignal
            || (o.lastMeal != null && o.t - o.lastMeal >= C.afterMealMinutes[0] && o.t - o.lastMeal <= C.afterMealMinutes[1] && (o.lastTrip == null || o.lastTrip < o.lastMeal + C.afterMealMinutes[0]))
            || (!o.asleep && o.awakeFor >= C.afterWakeMinutes && o.awakeFor <= C.afterWakeMinutes + C.eventWindowMinutes && (o.lastTrip == null || o.lastTrip < o.t - o.awakeFor))
            || (o.lastPlayEnd != null && o.t - o.lastPlayEnd >= C.afterPlayMinutes && o.t - o.lastPlayEnd <= C.afterPlayMinutes + C.eventWindowMinutes && (o.lastTrip == null || o.lastTrip < o.lastPlayEnd));
        }
      }
      if (m >= D.schedule.carer.lastTripMinute && m < D.N.lightsOutMinute && once("lastTrip")) { out.push({ type: "takeOut", together: true, force: true }); return out; }
      if (due && sinceTrip >= D.schedule.carer.minTripGapMinutes && !o.asleep) { out.push({ type: "takeOut", together: true }); return out; }
      if (o.asleep) return out;
      const C = D.schedule.carer;
      for (const at of C.playAt) if (m >= at && m < at + 30 && once("play" + at)) { out.push({ type: "play", minutes: C.playMinutes, kind: "tug" }); return out; }
      for (const at of C.matPracticeAt) if (m >= at && m < at + 30 && once("mat" + at)) { out.push({ type: "putMat", room: o.room }); break; }
      const tr = opt("training", P.training);
      for (let i = 0; i < tr.sessions; i++) {
        const at = C.trainingSessions[i][0];
        if (m >= at && m < at + 30 && once("train" + at)) { out.push({ type: "train", cue: "sit", method: "lure", reps: tr.reps, markerDelaySec: C.markerDelaySec }); return out; }
      }
      const nt = opt("newThings", P.newThings);
      for (let i = 0; i < nt.perDay; i++) {
        const at = C.exposuresAt[0] + i * Math.floor((C.exposuresAt[C.exposuresAt.length - 1] - C.exposuresAt[0]) / Math.max(1, nt.perDay - 1));
        if (m >= at && m < at + 60 && once("expose" + i)) {
          const cats = D.socialCats.filter((c) => c.carer !== false);
          const cat = cats[mem.socialIdx++ % cats.length];
          out.push({ type: "expose", category: cat.id, intensity: nt.intensity, minutes: C.exposureMinutes, canRetreat: nt.intensity <= 1, paired: nt.intensity <= 1 });
          return out;
        }
      }
      const al = opt("alone", P.alone);
      if (al.id !== "none") for (const at of C.aloneSessionsAt) if (m >= at && m < at + 60 && once("alone" + at)) {
        let minutes;
        if (al.minutes) minutes = al.minutes;
        else {
          if (mem.aloneMinutes == null) mem.aloneMinutes = C.aloneStartMinutes;
          else if (o.aloneResult === "grew") mem.aloneMinutes *= C.aloneGrowth;
          else if (o.aloneResult === "cut") mem.aloneMinutes = Math.max(C.aloneStartMinutes, mem.aloneMinutes / C.aloneGrowth);
          minutes = Math.max(1, Math.round(Math.min(mem.aloneMinutes, D.L.aloneGoalMinutes)));
        }
        out.push({ type: "leave", minutes, chew: true, lowKey: true });
        return out;
      }
      if (o.walkOk && m >= C.walkAt && m < C.walkAt + 60 && once("walk")) { out.push({ type: "walk", minutes: walkMinutes(sim, o), sniff: true, quiet: true }); return out; }
      return out;
    }
  };
}

/* ---------- A neglectful routine (tests only): meals, nothing else ---------- */
export function neglectPolicy() {
  const mem = { done: {} };
  return {
    id: "neglect",
    decide(sim, card) {
      const opts = sim.D.cards[card].card.options;
      return (opts.find((x) => /wait|nothing|skip/.test(x.id)) || opts[opts.length - 1]).id;
    },
    tick(sim, o) {
      if (o.card || o.night || o.away || o.activity) return [];
      const times = mealTimes(sim.D, guidance(sim).meals);
      for (let i = 0; i < times.length; i++) if (o.minute >= times[i] && o.minute < times[i] + 60 && !o.bowlFood && !mem.done[o.day + ":" + i]) { mem.done[o.day + ":" + i] = true; return [{ type: "feed" }]; }
      return [];
    }
  };
}

/* ---------- Running a policy ---------- */
export function runPolicy(sim, policy, minutes, hooks = {}) {
  const end = sim.s.t + minutes;
  let guard = 0;
  while (sim.s.t < end) {
    if (sim.s.events.pending) {
      sim.act({ type: "decide", option: policy.decide(sim, sim.s.events.pending.card) });
      if (++guard > 10000) throw new Error("runPolicy: stuck on a decision");
      continue;
    }
    const o = observe(sim);
    const acts = policy.tick(sim, o) || [];
    for (const a of acts) {
      const r = sim.act(a);
      if (hooks.onAct) hooks.onAct(a, r, sim);
      if (sim.s.events.pending) break;
    }
    if (sim.s.events.pending) continue;
    sim.step(1);
    if (hooks.onMinute) hooks.onMinute(sim);
  }
  return sim;
}

/* "End the day now" (simui/store.js finishDayWithPlan): the rest of a key day runs on the player's routine plan. As in
   a time skip, cards that come up are answered by the plan and are not graded: the player never saw them. */
export function finishDay(sim, plan, minutes) {
  const was = sim.autoDeciding;
  sim.autoDeciding = true;
  try { return runPolicy(sim, sim.D.rules && sim.D.rules.planPolicy ? sim.D.rules.planPolicy(plan) : planPolicy(plan), minutes); }
  finally { sim.autoDeciding = was || false; }
}

/* ---------- Quick trial: key days and time skips (spec 3.11) ---------- */
export function keyDays(D) { return D.keyDays.slice().sort((a, b) => a.index - b.index); }

/* Minutes from now to the next day start (the key day boundary). */
export function minutesToDayStart(sim) {
  const mod = minuteOfDay(sim.s), start = sim.D.schedule.dayStartMinute.value;
  return ((start - mod) + 1440) % 1440 || 1440;
}

const HABIT_KEYS = (D) => D.schedule.timeSkipSummary.habitsShown;

export function snapshotLearning(sim) {
  const s = sim.s, D = sim.D, habits = {};
  for (const k of HABIT_KEYS(D)) habits[k] = k === "garden" ? (s.prefs.garden_grass || 0) : k.startsWith("pref:") ? (s.prefs[k.slice(5)] || 0) : (s.habits[k] || 0);
  let conf = 0, n = 0;
  for (const c of D.socialCats) { conf += s.social[c.id].conf; n++; }
  return { t: s.t, ageDays: ageDays(s), habits, aloneT: s.alone.T, holdSkill: s.holdSkill, socialConfidence: n ? conf / n : 0, hideToilet: s.hideToilet, trust: s.trust, crate: s.crate.assoc };
}

/* Runs the weeks between key days at full speed with the player's plan, then summarises what changed. */
export function timeSkip(sim, plan, days) {
  const R = sim.D.rules, extra0 = R && R.skipStart ? R.skipStart(sim) : null;
  const before = snapshotLearning(sim), stats0 = Object.assign({}, sim.s.stats);
  const was = sim.muted; sim.muted = (sim.muted || 0) + 1;
  /* Cards that come up in a skip are answered by the plan, and are not graded. */
  sim.autoDeciding = true;
  runPolicy(sim, R && R.planPolicy ? R.planPolicy(plan) : planPolicy(plan), Math.round(days * 1440));
  sim.autoDeciding = false;
  sim.muted = was;
  const after = snapshotLearning(sim), st = sim.s.stats, D = sim.D;
  const min = D.schedule.timeSkipSummary.minChangeToShow;
  const changes = [];
  for (const k of Object.keys(after.habits)) { const d = after.habits[k] - before.habits[k]; if (Math.abs(d) >= min) changes.push({ id: k, from: before.habits[k], to: after.habits[k] }); }
  return {
    ...(R && R.skipEnd ? R.skipEnd(sim, extra0) : null),
    days, plan: Object.assign({}, R && R.defaultPlan ? R.defaultPlan : DEFAULT_PLAN, plan),
    accidents: st.accidents - stats0.accidents, hiddenAccidents: st.hiddenAccidents - stats0.hiddenAccidents,
    weesOutside: st.weesOutside - stats0.weesOutside, nightWakings: st.nightWakings - stats0.nightWakings,
    aloneMinutes: { from: before.aloneT, to: after.aloneT },
    socialConfidence: { from: before.socialConfidence, to: after.socialConfidence },
    holdSkill: { from: before.holdSkill, to: after.holdSkill },
    habitChanges: changes, before, after
  };
}

/* Marks the start of a key day (spec 3.11): its scripted milestones are planned from now. */
export function enterKeyDay(sim, index) {
  const s = sim.s;
  s.keyDay = index;
  s.keyDayStart = dayIndex(s);
  s.keyDayMark = s.t;
  s.keyDayLearnMark = learningSnapshot(s, sim.D);
  if (!s.keyDayAges) s.keyDayAges = [];
  if (!s.keyDayAges.includes(ageDays(s))) s.keyDayAges.push(ageDays(s));
  if (s.t > 0) sim.newDay();
  recordShape(sim, { kind: "keyDay", index });
}

/* Records the trial's shape as it is played, so the careful carer can play the same shape (spec 9.1). */
export function recordShape(sim, seg) {
  const sh = sim.s.trialShape || (sim.s.trialShape = []);
  const last = sh[sh.length - 1];
  if (seg.kind === "play" && last && last.kind === "play") last.minutes += seg.minutes;
  else sh.push(Object.assign({}, seg));
}

/* Starts a quick trial on key day 1 (8 weeks, 07:00). The UI then steps and acts through the day. */
export function startQuickTrial(opts = {}) {
  const sim = createSim(Object.assign({ mode: "keyday" }, opts));
  enterKeyDay(sim, keyDays(sim.D)[0].index);
  return sim;
}

/* Ends the current key day and runs the time skip to the next one with the player's plan.
   Call it once the day is done (normally at the next 07:00). Returns { keyDay, summary } or null at the end. */
export function nextKeyDay(sim, plan) {
  const s = sim.s, ks = keyDays(sim.D), cur = s.keyDay || ks[0].index, next = ks.find((k) => k.index === cur + 1);
  if (s.keyDayMark != null && s.t > s.keyDayMark) recordShape(sim, { kind: "play", minutes: s.t - s.keyDayMark });
  if (s.keyDayLearnMark) s.learnPlayed = addLearning(s.learnPlayed, s.keyDayLearnMark, learningSnapshot(s, sim.D));
  s.keyDayMark = null; s.keyDayLearnMark = null;
  if (!next) return null;
  /* The rest of today (if any) and the skipped days run on the plan. */
  const align = minuteOfDay(s) === sim.D.schedule.dayStartMinute.value ? 0 : minutesToDayStart(sim);
  s.keyDay = null;
  const days = Math.max(0, next.ageDays - ageDays(s) - (align ? 1 : 0));
  const minutes = align + days * 1440;
  const summary = timeSkip(sim, plan, minutes / 1440);
  recordShape(sim, { kind: "skip", minutes });
  enterKeyDay(sim, next.index);
  return { keyDay: next, summary };
}

/* ---------- Live trial (spec 3.12) ---------- */
/* Today's planned moments from the routine plan: [{ k, t, windowMinutes, command }]. */
export function momentsForDay(sim, plan) {
  const s = sim.s;
  return momentsForDayAt(sim.D, dayIndex(s) * 1440 - s.startMinute, plan).sort((a, b) => a.t - b.t);
}

/* Plays the model forward to untilT. answers: [{ k, t }] (sim minutes at which the player answered a
   planned moment). A moment counts only if answered inside its window; it then runs its command at
   that time. Night wakings answered in their window run a calm night trip. Decisions that come up
   while the app is closed expire kindly (live cards never block). Returns what happened. */
export function liveCatchUp(sim, untilT, answers = [], plan) {
  const s = sim.s;
  const queue = [];
  const byDay = new Map();
  for (const a of answers.slice().sort((x, y) => x.t - y.t)) {
    const day = Math.floor((s.startMinute + a.t) / 1440);
    if (!byDay.has(day)) byDay.set(day, momentsForDayAt(sim.D, day * 1440 - s.startMinute, plan));
    const mo = byDay.get(day).find((m) => m.k === a.k);
    if (a.k === "night") { queue.push({ t: a.t, command: { type: "nightTrip", calm: true }, k: "night" }); continue; }
    if (mo && a.t >= mo.t && a.t <= mo.t + mo.windowMinutes) queue.push({ t: a.t, command: mo.command, k: a.k });
  }
  const applied = [], missed = [];
  for (const q of queue) {
    if (q.t < s.t) { missed.push(q.k); continue; }
    sim.stepTo(Math.min(q.t, untilT));
    if (s.t !== q.t) break;
    const r = sim.act(q.command);
    (r.ok ? applied : missed).push(q.k);
  }
  if (s.t < untilT) sim.stepTo(untilT);
  return { applied, missed, t: s.t };
}

/* The planned moments from simulated minute fromT up to (not including) toT, over as many days as that spans: for
   reminders and for sharing a live trial with the household. Same shape as momentsForDay(). */
export function momentsBetween(sim, fromT, toT, plan) {
  const s = sim.s, out = [];
  const d0 = Math.floor((s.startMinute + fromT) / 1440), d1 = Math.floor((s.startMinute + toT) / 1440);
  for (let d = d0; d <= d1; d++) for (const m of momentsForDayAt(sim.D, d * 1440 - s.startMinute, plan)) if (m.t >= fromT && m.t < toT) out.push(m);
  return out.sort((a, b) => a.t - b.t);
}

/* When the model expects the puppy to wake in the night between now and untilT, if the person answers every planned
   moment on time and each waking with a calm trip out: a copy of the sim is played forward that way, so the live
   trial can remind people of the night wakings as well (spec 3.12). It is a forecast: what really happens is worked
   out when the app next opens (liveCatchUp). Returns simulated minutes. The sim itself is not changed. */
export function forecastNightWakings(sim, untilT, plan) {
  const copy = deserialize(sim.serialize(), { data: sim.rawData });
  copy.muted++;
  const planned = momentsBetween(copy, copy.s.t, untilT, plan), out = [];
  let seen = copy.s.stats.nightWakings, i = 0;
  while (copy.s.t < untilT) {
    while (i < planned.length && planned[i].t <= copy.s.t) { const mo = planned[i++]; if (mo.t === copy.s.t) copy.act(mo.command); }
    copy.step(1);
    if (copy.s.stats.nightWakings > seen) { seen = copy.s.stats.nightWakings; out.push(copy.s.t); copy.act({ type: "nightTrip", calm: true }); }
  }
  return out;
}

function momentsForDayAt(D, base, plan) {
  const moments = (plan && plan.moments) || D.schedule.routinePlan.moments;
  const out = [];
  for (const mo of moments) {
    if (mo.onNightWaking) continue;
    const minute = mo.fromWake ? D.N.lightsOnMinute + mo.at : mo.fromSleep ? D.N.lightsOutMinute + mo.at : mo.at;
    out.push({ k: mo.k, t: base + minute, windowMinutes: mo.windowMinutes, command: Object.assign({}, mo.command) });
  }
  return out;
}
