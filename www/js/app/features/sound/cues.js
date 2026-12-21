/* What makes a sound, and how often (soundEngine flag; docs/sound.md). Pure: no DOM, no audio, no clock of its own, so
   the rules can be read and tested on their own.

   CUES       every sound the app can make: its channel (ambience, puppy, ui), whether it is a key sound (it tells you
              something: kept with "Fewer sounds") or an extra (play noises, clicks: dropped with "Fewer sounds"), the
              shortest gap between two of it in real seconds, and its caption key (puppy sounds only).
   simCues    compares the simulation's view (getView()) with the one before and says which puppy sounds it calls for:
              a whine when the puppy needs the toilet, is alone or is unsettled, crying at night, a bark at a visitor,
              the doorbell or fireworks, play noises in a game, lapping at the water bowl, eating, the garden door. A sound fires when its
              condition starts, and again (after its gap) only for the ones marked repeat while it lasts.
   ambienceFor  which room sounds go with the view: a soft room tone indoors, the garden outside, the night, and rain.
   snap, momentsFrom  the app's moments (a badge, a level, a stop, the P-plate, a result, the streak) from its progress.
   allowCue   the rate limits: the cue's own gap, a short gap between any two puppy sounds and at most a few a minute,
              all longer with "Fewer sounds"; quiet hours at night turn the volume down (nightGain), never up. */

export const CHANNELS = ["master", "ambience", "puppy", "ui"];

/* prio: how much a sound matters when two would overlap (engine.js): a stinger (the short musical moments) is not
   cut by anything lower, and while one plays the taps, swipes and message sounds (prio 0 and 1) are left out. */
export const CUES = {
  /* the puppy (and the kitten: the same channel, "Puppy sounds" or "Kitten sounds" in the settings) */
  whine:  { channel: "puppy", key: true,  gap: 25, caption: "sound.cap.whine",  repeat: 40, prio: 2 },
  cry:    { channel: "puppy", key: true,  gap: 30, caption: "sound.cap.cry",    repeat: 30, prio: 2 },
  bark:   { channel: "puppy", key: true,  gap: 20, caption: "sound.cap.bark", prio: 2 },
  growl:  { channel: "puppy", key: true,  gap: 30, caption: "sound.cap.growl", prio: 2 },
  yip:    { channel: "puppy", key: false, gap: 8,  caption: "sound.cap.yip", prio: 1 },
  squeak: { channel: "puppy", key: false, gap: 5,  caption: "sound.cap.squeak", repeat: 12, prio: 1 },
  lap:    { channel: "puppy", key: false, gap: 15, caption: "sound.cap.lap", prio: 1 },
  eat:    { channel: "puppy", key: false, gap: 10, caption: "sound.cap.eat", prio: 1 },
  door:   { channel: "puppy", key: false, gap: 4,  caption: "sound.cap.door", prio: 1 },
  meow:   { channel: "puppy", key: true,  gap: 6,  caption: "sound.cap.meow", prio: 2 },
  purr:   { channel: "puppy", key: false, gap: 8,  caption: "sound.cap.purr", prio: 1 },
  /* the interface: fx(kind) and the app's moments (key: kept with "Fewer sounds") */
  good:   { channel: "ui", key: true,  gap: 0.08, prio: 2 },
  bad:    { channel: "ui", key: true,  gap: 0.08, prio: 2 },
  event:  { channel: "ui", key: true,  gap: 0.3, prio: 2 },
  tap:    { channel: "ui", key: false, gap: 0.08, prio: 0 },
  tab:    { channel: "ui", key: false, gap: 0.12, prio: 0 },
  swipe:  { channel: "ui", key: false, gap: 0.15, prio: 0, motion: true },
  toast:  { channel: "ui", key: false, gap: 1.5, prio: 1 },
  error:  { channel: "ui", key: true,  gap: 2, prio: 2 },
  mark:   { channel: "ui", key: true,  gap: 0.15, prio: 2 },
  reward: { channel: "ui", key: false, gap: 0.3, prio: 1 },
  /* stingers: short musical moments from the brand theme */
  pass:     { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  tryagain: { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  badge:    { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  level:    { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  checkin:  { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  streak:   { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  handover: { channel: "ui", key: true,  gap: 2, prio: 3, stinger: true },
  hello:    { channel: "ui", key: true,  gap: 1, prio: 3, stinger: true },
  stop:     { channel: "ui", key: true,  gap: 3, prio: 4, stinger: true },
  plate:    { channel: "ui", key: true,  gap: 3, prio: 5, stinger: true },
  cert:     { channel: "ui", key: true,  gap: 10, prio: 6, stinger: true },
  /* room sounds (loops) */
  room:   { channel: "ambience", key: false, loop: true },
  rain:   { channel: "ambience", key: false, loop: true },
  garden: { channel: "ambience", key: false, loop: true },
  night:  { channel: "ambience", key: false, loop: true }
};
export const PUPPY_CUES = Object.keys(CUES).filter((k) => CUES[k].channel === "puppy");
export const STINGERS = Object.keys(CUES).filter((k) => CUES[k].stinger);

/* The kitten course: the puppy's sounds become a kitten's (null: none). */
export const KITTEN = { yip: "meow", whine: "meow", cry: "meow", squeak: null, bark: null, growl: null, lap: "lap", eat: "eat", door: "door", meow: "meow", purr: "purr" };
export const forSpecies = (id, cat) => (cat && CUES[id] && CUES[id].channel === "puppy" ? KITTEN[id] || null : id);

/* The light vibration that goes with a moment (index.js BUZZ), where one helps. */
export const BUZZ_FOR = { good: "good", bad: "bad", "event": "event", mark: "mark", error: "bad", pass: "good", badge: "celebrate", level: "celebrate", stop: "celebrate", plate: "celebrate", cert: "celebrate", checkin: "good", streak: "good", handover: "event" };

/* The puppy channel as a whole: a short gap between any two sounds, and at most this many in a minute. */
export const PUPPY_GAP = 2.5, PUPPY_PER_MINUTE = 6;
/* "Fewer sounds": extras are dropped, gaps are this much longer, and fewer a minute. */
export const FEWER = { gapMul: 2, perMinute: 3 };
/* Quieter at night (the simulation's night, or 21:00 to 07:00 on the phone's clock elsewhere). */
export const NIGHT = { from: 21, to: 7, gain: { ambience: 0.5, puppy: 0.5, ui: 0.7 } };
export const isNightHour = (h) => h >= NIGHT.from || h < NIGHT.to;
export const nightGain = (channel, night) => (night ? NIGHT.gain[channel] || 1 : 1);

const has = (list, id) => Array.isArray(list) && list.some((x) => x && x.id === id);

/* The conditions a view shows, each named after the sound it calls for. */
export function simConditions(v) {
  if (!v || !v.puppy) return {};
  const p = v.puppy, w = v.world || {}, b = p.behaviour, sig = p.signals || [], bubbles = (v.indicators && v.indicators.bubbles) || [], act = v.activity && v.activity.kind;
  const awake = !p.asleep;
  return {
    cry: awake && (has(sig, "crying") || b === "cry"),
    whine: awake && (has(sig, "whineSoft") || has(bubbles, "toilet") || (!!(v.player && v.player.away) && b !== "settle")),
    growl: has(sig, "growl"),
    visitor: !!w.visitor,
    noise: w.noise === "doorbell" || w.noise === "fireworks" ? w.noise : "",
    lap: b === "drink",
    eat: b === "eat",
    garden: (v.player && v.player.room) === "garden",
    squeak: act === "play" || b === "playWithYou" || b === "playAlone",
    yip: b === "zoomies" || b === "invitePlay" || b === "greet" || has(sig, "playBow")
  };
}

/* Which cues the change from prev (the last conditions, or null) to v calls for. memo keeps when a repeating cue
   last fired (real seconds). Returns { cues: [ids], now: conditions }. A crying puppy only cries: no whine on top. */
export function simCues(prev, v, nowSec, memo = {}) {
  const c = simConditions(v), p = prev || {}, out = [];
  const rise = (k) => !!c[k] && !p[k];
  const again = (k, cue) => !!c[k] && CUES[cue].repeat && nowSec - (memo[cue] != null ? memo[cue] : -1e9) >= CUES[cue].repeat;
  if (rise("cry") || again("cry", "cry")) out.push("cry");
  else if (rise("whine") || again("whine", "whine")) out.push("whine");
  if (rise("growl")) out.push("growl");
  if (rise("visitor") || (c.noise && c.noise !== p.noise)) out.push("bark");
  if (rise("lap")) out.push("lap");
  if (rise("eat")) out.push("eat");
  if (prev && "garden" in p && !!c.garden !== !!p.garden) out.push("door");
  if (rise("squeak") || again("squeak", "squeak")) out.push("squeak");
  if (rise("yip")) out.push("yip");
  return { cues: out, now: c };
}

/* Room sounds for the view: the room tone indoors by day, the garden (soft air and birds) when you are out there by
   day, the quiet night at night, and rain when it rains (louder in the garden). */
export function ambienceFor(v) {
  const kind = (v && v.clock && v.clock.weather && v.clock.weather.kind) || "";
  const rain = /rain|storm|shower/.test(kind), night = !!(v && v.clock && v.clock.isNight), out = !!(v && v.player && v.player.room === "garden");
  return { room: night || out ? 0 : 1, garden: out && !night && !rain ? 1 : 0, night: night ? 1 : 0, rain: rain ? (out ? 1 : 0.45) : 0 };
}

/* The app's moments, from its saved progress (S), compared with how it was at the last screen: a new badge, a skill
   up a level, a stop on the Road done, the L-plate turning into a P-plate, a test part finished (passed or not), a
   game finished, today's puppy minute answered and the streak going on. snap(S) takes what is needed; momentsFrom(a, b)
   says which moments the change from a to b calls for, most important first. Pure, so it can be tested on its own. */
export function snap(S) {
  if (!S) return null;
  const T = S.test || {}, part = (x) => (x ? (x.status === "done" ? (x.passed ? "pass" : "fail") : x.status || "") : "");
  const n = (o) => (o && typeof o === "object" ? Object.keys(o).filter((k) => o[k]).length : 0);
  const lv = S.skillLv || {}, D = S.daily || {};
  return {
    badges: n(S.badges), levels: Object.keys(lv).reduce((a, k) => a + (+lv[k] || 0), 0), stops: n(S.road && S.road.done),
    plate: !!(S.road && S.road.flipSeen), mc: part(T.mc), hz: part(T.hz), rd: part(T.rd),
    sit: S.best ? S.best.sit : -1, walk: S.best ? S.best.walk : -1, snack: !!(S.snack && S.snack.done), ad: !!(S.ad && S.ad.done),
    daily: D.last || null, streak: +D.streak || 0, view: S.view, cert: S.view === "pass" && !!S.code, intro: S.view === "intro" || !(S.onboard && S.onboard.done)
  };
}
export function momentsFrom(a, b) {
  if (!a || !b || b.intro) return [];
  const out = [];
  if (b.cert && !a.cert) out.push("cert");
  if (b.plate && !a.plate) out.push("plate");
  if (b.stops > a.stops) out.push("stop");
  if (b.levels > a.levels) out.push("level");
  if (b.badges > a.badges) out.push("badge");
  for (const k of ["mc", "hz", "rd"]) if (b[k] !== a[k] && (b[k] === "pass" || b[k] === "fail")) out.push(b[k] === "pass" ? "pass" : "tryagain");
  if (b.sit > a.sit || b.walk > a.walk || (b.snack && !a.snack) || (b.ad && !a.ad)) out.push("pass");
  if (b.streak > a.streak && b.streak > 1) out.push("streak");
  else if (b.daily && b.daily !== a.daily) out.push("checkin");
  return out.sort((x, y) => (CUES[y].prio || 0) - (CUES[x].prio || 0));
}

/* The rate limits. state: { last: { cue: sec }, puppyLast: sec, puppyTimes: [sec] } (changed when allowed).
   Returns true when the cue may sound now. */
export function allowCue(state, id, nowSec, opts = {}) {
  const c = CUES[id];
  if (!c) return false;
  if (opts.fewer && !c.key) return false;
  if (opts.reduced && c.motion) return false;
  const mul = opts.fewer ? FEWER.gapMul : 1;
  state.last = state.last || {};
  if (state.last[id] != null && nowSec - state.last[id] < c.gap * mul) return false;
  if (c.channel === "puppy") {
    const per = opts.fewer ? FEWER.perMinute : PUPPY_PER_MINUTE;
    state.puppyTimes = (state.puppyTimes || []).filter((t) => nowSec - t < 60);
    if (state.puppyLast != null && nowSec - state.puppyLast < PUPPY_GAP * mul) return false;
    if (state.puppyTimes.length >= per) return false;
    state.puppyLast = nowSec; state.puppyTimes.push(nowSec);
  }
  state.last[id] = nowSec;
  return true;
}
