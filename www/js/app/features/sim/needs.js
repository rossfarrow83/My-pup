/* Per-minute need updates (spec 3.4). Rates come from needs.json and the age curves in ages.json.
   Decays use first-order steps (k = ln 2 / half-life) so only + and * are used: identical on every device. */
import { clampNeed, minuteOfDay } from "./state.js";

const LN2 = 0.6931471805599453;

/* A pulse adds 'amount' to a need, spread evenly over 'spread' minutes, starting after 'delay' minutes. */
export function addPulse(s, need, amount, delay, spread) {
  if (!(amount > 0)) return;
  if (!spread || spread <= 1) { if (!delay) { s.needs[need] = clampNeed(s.needs[need] + amount); return; } spread = 1; }
  s.pulses.push({ n: need, per: amount / spread, from: s.t + (delay || 0), left: spread });
}

function applyPulses(s) {
  if (!s.pulses.length) return;
  let keep = 0;
  for (let i = 0; i < s.pulses.length; i++) {
    const p = s.pulses[i];
    if (s.t >= p.from) { s.needs[p.n] = clampNeed(s.needs[p.n] + p.per); p.left--; }
    if (p.left > 0) s.pulses[keep++] = p;
  }
  s.pulses.length = keep;
}

/* ctx: per-minute context from world.computeContext. sim.rt.age: age values for today. */
export function updateNeeds(sim, ctx) {
  const s = sim.s, D = sim.D, N = D.N, n = s.needs, age = sim.rt.age, p = s.profile, diff = sim.rt.diff;
  const beh = s.beh.id, asleep = beh === "sleep";
  const nightSleep = asleep && s.night;
  const mod = minuteOfDay(s);
  const playing = beh === "playWithYou" || beh === "playAlone" || beh === "zoomies" || beh === "onWalk";
  const away = !!s.player.away;
  const bdef = D.behaviourMap[beh];

  /* Hunger: by clock time, awake or asleep. */
  const gap = N.dayLengthForMealsMinutes / age.meals;
  let hr = N.hungerAtGap / gap;
  if (n.hunger > N.hungerSlowAbove) hr *= N.hungerSlowMul;
  if (s.night) hr *= N.hungerNightMul;
  n.hunger = clampNeed(n.hunger + hr);
  if (n.hunger > N.hungerStressAbove) n.stress = clampNeed(n.stress + N.hungerStressPerMinute);

  /* Thirst. */
  n.thirst = clampNeed(n.thirst + (asleep ? N.thirstPerMinuteAsleep : N.thirstPerMinuteAwake * (playing ? N.thirstPlayMul : 1) * (s.world.weather && s.world.weather.warm ? N.thirstWarmMul : 1)));

  /* Bladder: the interval curve (3.4.2). */
  const stateFactor = nightSleep ? N.bladderStateFactorNight : asleep ? N.bladderStateFactorNap : N.bladderStateFactorAwake;
  const holdFactor = 1 / (1 + N.holdSkillFactor * s.holdSkill);
  let fill = (100 / age.I) * stateFactor * holdFactor;
  if (n.bladder >= N.toiletUrgentAt && !asleep) {
    /* The signal window (80 to 100): Gentle doubles it; a tummy upset halves it. */
    fill /= diff.signalWindowMul;
  }
  n.bladder = clampNeed(n.bladder + fill);

  /* Bowel: slow drift awake plus meal pulses (queued when eating). */
  if (!asleep) {
    let bf = N.bowelPerMinuteAwake;
    if (n.bowel >= N.toiletUrgentAt) bf = (N.toiletMax - N.toiletUrgentAt) / (N.bowelSignalWindowMinutes * diff.signalWindowMul * (sim.rt.diarrhoea ? N.diarrhoeaSignalWindowMul : 1));
    n.bowel = clampNeed(n.bowel + bf);
  }
  applyPulses(s);

  /* Sleep pressure (3.4.4). */
  if (asleep) {
    n.sleepPressure = clampNeed(n.sleepPressure - 100 / age.recover);
    s.sleepThisHour++;
  } else {
    let r = 100 / age.awake;
    if (playing) r *= N.playSleepPressureMul;
    if (s.visitor || s.world.noise) r *= N.busySleepPressureMul;
    if (mod >= N.eveningFromMinute || mod < N.lightsOnMinute) r *= N.eveningSleepPressureMul;
    if (bdef && bdef.sleepPressureMul) r *= bdef.sleepPressureMul;
    n.sleepPressure = clampNeed(n.sleepPressure + r);
  }

  /* Social need (3.4.5). */
  const soc = N.socialTraitOffset + p.sociability;
  if (!asleep) {
    if (away || ctx.separated) n.social = clampNeed(n.social + N.socialRiseAlone * soc);
    else if (ctx.playerPresent) n.social = clampNeed(n.social + (N.socialRiseHome * soc) - N.socialFallCompany);
    else n.social = clampNeed(n.social + N.socialRiseHome * soc);
  }

  /* Boredom. */
  if (!asleep) {
    const busy = bdef && bdef.effects && bdef.effects.boredom < 0;
    if (!busy) n.boredom = clampNeed(n.boredom + N.boredomRise * (N.boredomEnergyOffset + p.energy));
  }

  /* Arousal: falls towards a baseline with a half-life; overtired puppies wind up instead (3.4.6). */
  const overtired = !asleep && n.sleepPressure > N.overtiredAbove;
  let base = asleep ? N.arousalBaselineAsleep : N.arousalBaselineAwake;
  if (s.sleepDebt > N.sleepDebtThresholdMinutes) base += N.sleepDebtArousalBaseline;
  if (overtired) n.arousal = clampNeed(n.arousal + N.overtiredArousalPerMinute);
  else if (n.arousal > base || asleep) {
    let hl = N.arousalHalfLifeMinutes;
    if (bdef && bdef.arousalHalfLifeMul) hl *= bdef.arousalHalfLifeMul;
    if (ctx.matHere && s.habits["settle|mat"] > D.L.matCalmAbove) hl /= D.L.matArousalMul;
    n.arousal = clampNeed(n.arousal + (base - n.arousal) * (LN2 / hl));
  } else n.arousal = clampNeed(n.arousal + (base - n.arousal) * (LN2 / (N.arousalHalfLifeMinutes * 4)));

  /* Stress: falls with a half-life when the puppy is safe (3.4.6). */
  const safe = !ctx.fearTrigger && n.hunger < N.hungerStressAbove && !(away && s.alone.session && s.t - s.alone.session.start > s.alone.T);
  if (safe) {
    let hl = N.stressHalfLifeMinutes;
    if (bdef && bdef.stressHalfLifeMul) hl *= bdef.stressHalfLifeMul;
    n.stress = clampNeed(n.stress - n.stress * (LN2 / hl));
  }

  /* Comfort: teething and conditions lower it; it recovers slowly. */
  let target = 100;
  if (age.teething) target -= N.teethingComfortDrop;
  for (const c of s.health.conditions) if (!c.resolvedAt || s.t < c.recoveredAt) target -= c.comfortDrop || 0;
  if (beh === "chew" && age.teething) n.comfort = Math.min(100, n.comfort + N.chewComfortRestorePerMinute);
  if (n.comfort > target) n.comfort = Math.max(target, n.comfort - 1);
  else n.comfort = Math.min(target, n.comfort + N.comfortRecoverPerMinute);
  if (n.comfort < 0) n.comfort = 0;

  /* Behaviour effects per minute. */
  if (bdef && bdef.effects) for (const k in bdef.effects) n[k] = clampNeed(n[k] + bdef.effects[k]);
}

/* Once an hour: roll the 24-hour sleep log and work out sleep debt (minutes short of the age's need). */
export function hourTick(sim) {
  const s = sim.s;
  s.sleepLog.push(s.sleepThisHour);
  if (s.sleepLog.length > 24) s.sleepLog.shift();
  s.sleepThisHour = 0;
  let slept = 0;
  for (const m of s.sleepLog) slept += m;
  s.sleepDebt = Math.max(0, sim.rt.age.sleepNeedMin - slept);
}
