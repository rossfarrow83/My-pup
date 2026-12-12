/* What makes a sound, and how often (soundEngine flag; docs/sound.md). Pure: no DOM, no audio, no clock of its own, so
   the rules can be read and tested on their own.

   CUES       every sound the app can make: its channel (ambience, puppy, ui), whether it is a key sound (it tells you
              something: kept with "Fewer sounds") or an extra (play noises, clicks: dropped with "Fewer sounds"), the
              shortest gap between two of it in real seconds, and its caption key (puppy sounds only).
   simCues    compares the simulation's view (getView()) with the one before and says which puppy sounds it calls for:
              a whine when the puppy needs the toilet, is alone or is unsettled, crying at night, a bark at a visitor,
              the doorbell or fireworks, play noises in a game, lapping at the water bowl. A sound fires when its
              condition starts, and again (after its gap) only for the ones marked repeat while it lasts.
   ambienceFor  which room sounds go with the view: a soft room tone, and rain when it is raining.
   allowCue   the rate limits: the cue's own gap, a short gap between any two puppy sounds and at most a few a minute,
              all longer with "Fewer sounds"; quiet hours at night turn the volume down (nightGain), never up. */

export const CHANNELS = ["master", "ambience", "puppy", "ui"];

export const CUES = {
  /* the puppy */
  whine:  { channel: "puppy", key: true,  gap: 25, caption: "sound.cap.whine",  repeat: 40 },
  cry:    { channel: "puppy", key: true,  gap: 30, caption: "sound.cap.cry",    repeat: 30 },
  bark:   { channel: "puppy", key: true,  gap: 20, caption: "sound.cap.bark" },
  growl:  { channel: "puppy", key: true,  gap: 30, caption: "sound.cap.growl" },
  yip:    { channel: "puppy", key: false, gap: 8,  caption: "sound.cap.yip" },
  squeak: { channel: "puppy", key: false, gap: 5,  caption: "sound.cap.squeak", repeat: 12 },
  lap:    { channel: "puppy", key: false, gap: 15, caption: "sound.cap.lap" },
  /* the interface (fx kinds) */
  good:   { channel: "ui", key: true,  gap: 0.08 },
  bad:    { channel: "ui", key: true,  gap: 0.08 },
  event:  { channel: "ui", key: true,  gap: 0.3 },
  tap:    { channel: "ui", key: false, gap: 0.08 },
  /* room sounds (loops) */
  room:   { channel: "ambience", key: false, loop: true },
  rain:   { channel: "ambience", key: false, loop: true }
};
export const PUPPY_CUES = Object.keys(CUES).filter((k) => CUES[k].channel === "puppy");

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
  if (rise("squeak") || again("squeak", "squeak")) out.push("squeak");
  if (rise("yip")) out.push("yip");
  return { cues: out, now: c };
}

/* Room sounds for the view: the room tone always, rain when it rains (outside it is louder). */
export function ambienceFor(v) {
  const kind = (v && v.clock && v.clock.weather && v.clock.weather.kind) || "";
  const rain = /rain|storm|shower/.test(kind);
  return { room: 1, rain: rain ? (v.player && v.player.room === "garden" ? 1 : 0.45) : 0 };
}

/* The rate limits. state: { last: { cue: sec }, puppyLast: sec, puppyTimes: [sec] } (changed when allowed).
   Returns true when the cue may sound now. */
export function allowCue(state, id, nowSec, opts = {}) {
  const c = CUES[id];
  if (!c) return false;
  if (opts.fewer && !c.key) return false;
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
