/* The mixer (soundEngine flag; docs/sound.md): one AudioContext, a master gain and one gain per channel (ambience,
   puppy, ui), room-sound loops, and the sound files listed in www/sounds/manifest.json (made by
   scripts/sounds/make-sounds.py; the made-in-code sounds in synth.js until they have loaded, offline before they were
   ever fetched, and in the single-file build).

   The AudioContext is created only after the person has tapped or pressed a key on this page (browsers would refuse
   before that anyway), never at load: nothing ever plays by itself on opening the app. On that first tap with sound on,
   unlock() makes it inside the tap (iOS Safari only lets a context start there), plays one silent sample, asks iOS to
   treat the sounds as "ambient" (they follow the ring/silent switch and mix with other audio), and preloads the files.
   It is suspended while the page is hidden, and everything stops when the page is left.

   No pile-ups: a stinger (a short musical moment: a badge, a result, the certificate) plays one at a time, a more
   important one fades the other out, and while one plays the taps, swipes and message sounds are left out and the room
   sounds are turned down (ducked); at most MAX_VOICES sounds at once. The engine plays whatever it is asked to: whether
   a sound should play at all (the setting, the volumes, the rate limits) is decided in index.js before it gets here. */
import { CHANNELS, CUES } from "./cues.js";
import { LOOPS, SYNTH } from "./synth.js";

export const MIX = { ctx: null, gains: {}, duck: null, loops: {}, files: {}, manifest: null, gesture: false, hidden: false, made: 0, log: [], voices: [], stinger: null, unlocked: false, decoded: 0 };
export const MAX_VOICES = 6;   /* interface sounds at once */
/* How far the room sounds go down under a stinger. */
export const DUCK = 0.3;

/* The manifest: which sounds a designer has replaced with files. Format and budget: docs/sound.md. */
export const MANIFEST_URL = "sounds/manifest.json";
export const FILE_RX = /^[a-z0-9][a-z0-9-]{0,40}\.(mp3|m4a|ogg|opus|wav)$/;
export const BUDGET = { perFileBytes: 150 * 1024, totalBytes: 1024 * 1024 };
/* Checks a manifest and keeps only what may be used: known sound names, plain file names in www/sounds/, sizes under
   the budget. Returns { sounds: { id: { files, gain } }, refused: [reason] }. */
export function cleanManifest(m) {
  const out = { sounds: {}, refused: [] };
  if (!m || typeof m !== "object" || m.version !== 1 || !m.sounds || typeof m.sounds !== "object") { out.refused.push("format"); return out; }
  let total = 0;
  for (const id of Object.keys(m.sounds)) {
    const s = m.sounds[id];
    if (!CUES[id]) { out.refused.push(id + ": unknown sound"); continue; }
    if (!s || !Array.isArray(s.files) || !s.files.length) continue;
    const files = s.files.filter((f) => f && typeof f.file === "string" && FILE_RX.test(f.file) && Number.isFinite(f.bytes) && f.bytes > 0 && f.bytes <= BUDGET.perFileBytes);
    if (files.length !== s.files.length) out.refused.push(id + ": a file name or size is not allowed");
    const bytes = files.reduce((a, f) => a + f.bytes, 0);
    if (total + bytes > BUDGET.totalBytes) { out.refused.push(id + ": over the total budget"); continue; }
    total += bytes;
    if (!files.length) continue;
    out.sounds[id] = { files: files.map((f) => f.file), gain: Math.max(0, Math.min(1, Number.isFinite(s.gain) ? s.gain : 1)) };
    /* a room sound: the loop's length in seconds (the file holds a little more, so any window that long joins up) */
    if (CUES[id].loop && Number.isFinite(s.loop) && s.loop >= 1 && s.loop <= 30) out.sounds[id].loop = s.loop;
  }
  return out;
}

export function noteGesture() { MIX.gesture = true; }
export const audioReady = () => !!MIX.ctx;

/* The AudioContext, made on first need after a gesture. Returns null when there is no Web Audio or no gesture yet. */
export function audioCtx() {
  if (MIX.ctx) return MIX.ctx;
  if (!MIX.gesture) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC(); MIX.made++;
    const master = ctx.createGain(); master.connect(ctx.destination); MIX.gains.master = master;
    /* the room sounds go through one more gain, turned down under a stinger */
    const duck = ctx.createGain(); duck.connect(master); MIX.duck = duck;
    for (const ch of CHANNELS.slice(1)) { const g = ctx.createGain(); g.connect(ch === "ambience" ? duck : master); MIX.gains[ch] = g; }
    MIX.ctx = ctx;
    /* iOS: "ambient" sounds follow the ring/silent switch and never stop someone's music or podcast (Safari 16.4+). */
    try { if (navigator.audioSession && "type" in navigator.audioSession) navigator.audioSession.type = "ambient"; } catch (e) { /* older browser */ }
    loadManifest();
    if (MIX.hidden && ctx.suspend) ctx.suspend();
    return ctx;
  } catch (e) { return null; }
}

/* Inside the first tap or key press with sound on (and again after iOS has interrupted the audio, as for a call):
   the context is made or resumed there, one silent sample is played (what iOS Safari needs to let sound out), and the
   sound files start loading, so the first real sound is ready. */
export function unlock() {
  const ctx = audioCtx(); if (!ctx || MIX.hidden) return false;
  try { if (ctx.state !== "running" && ctx.resume) ctx.resume(); } catch (e) { /* carries on when it can */ }
  if (!MIX.unlocked) {
    try { const b = ctx.createBuffer(1, 1, ctx.sampleRate || 22050), s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0); MIX.unlocked = true; } catch (e) { /* tried again next tap */ }
  }
  return true;
}

/* Volumes: { master, ambience, puppy, ui } from 0 to 1, already multiplied by anything quieter (night). */
export function setLevels(levels) {
  const ctx = MIX.ctx; if (!ctx) return;
  for (const ch of CHANNELS) {
    const g = MIX.gains[ch], v = Math.max(0, Math.min(1, +levels[ch] || 0));
    if (g && g.gain) { try { g.gain.setTargetAtTime(v, ctx.currentTime, 0.08); } catch (e) { g.gain.value = v; } }
  }
}

/* decodeAudioData with the promise where there is one and the callbacks where not (older Safari). */
function decode(ab) {
  return new Promise((ok, no) => { try { const p = MIX.ctx.decodeAudioData(ab, ok, no); if (p && p.then) p.then(ok, no); } catch (e) { no(e); } });
}
/* The manifest, then every file (a few at a time). Fetched through the service worker, which keeps a copy for offline
   use (www/sw.js), so the sounds also play offline once they have been heard. */
function loadManifest() {
  if (MIX.manifest) return;
  MIX.manifest = { sounds: {}, refused: [] };
  /* Relative to the page (www/index.html), which also works in the single-file build. */
  fetch(MANIFEST_URL, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((m) => {
    MIX.manifest = cleanManifest(m);
    for (const r of MIX.manifest.refused) console.info("Pawprentice sounds: not used: " + r);
    const jobs = [];
    for (const id of Object.keys(MIX.manifest.sounds)) MIX.manifest.sounds[id].files.forEach((f, i) => jobs.push([id, f, i]));
    const next = () => {
      const j = jobs.shift(); if (!j || !MIX.ctx) return;
      const [id, f, i] = j;
      fetch("sounds/" + f).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(decode)
        .then((buf) => { (MIX.files[id] = MIX.files[id] || [])[i] = buf; MIX.decoded++; }, () => { /* keeps the made-in-code sound */ })
        .then(next);
    };
    for (let k = 0; k < 4; k++) next();
  }, () => { /* offline or no manifest: the made-in-code sounds */ });
}

/* A gain's value, moved smoothly (with what the browser has). */
function glide(param, v, at, tc) {
  try { if (param.cancelScheduledValues) param.cancelScheduledValues(at); param.setTargetAtTime(v, at, tc); } catch (e) { param.value = v; }
}

/* Plays one sound on its channel. gain scales just this sound (0 to 1). Returns true when it was scheduled. */
export function playSound(id, gain = 1) {
  const c = CUES[id], ctx = audioCtx();
  if (!c || c.loop || !ctx || MIX.hidden) return false;
  const now = ctx.currentTime || 0, prio = c.prio || 0;
  MIX.voices = MIX.voices.filter((v) => v.end > now);
  const st = MIX.stinger && MIX.stinger.end > now ? MIX.stinger : null;
  if (st) {
    if (c.stinger && prio <= st.prio) return false;                 /* one musical moment at a time */
    if (!c.stinger && c.channel === "ui" && prio < 2) return false; /* no taps or message sounds over it */
  }
  if (!c.stinger && c.channel === "ui" && MIX.voices.filter((v) => v.ui).length >= MAX_VOICES) return false;   /* the puppy has its own limits */
  try {
    const out = ctx.createGain(); out.gain.value = gain; out.connect(MIX.gains[c.channel]);
    const files = (MIX.files[id] || []).filter(Boolean);
    let len;
    if (files.length) {
      const s = ctx.createBufferSource(); s.buffer = files[Math.floor(Math.random() * files.length)];
      out.gain.value = gain * ((MIX.manifest.sounds[id] || {}).gain || 1); s.connect(out); s.start(now + 0.01);
      len = s.buffer.duration || 1;
    } else if (SYNTH[id]) len = SYNTH[id](ctx, out, now + 0.01);
    else return false;
    if (c.stinger) {
      if (st && st.out) { glide(st.out.gain, 0.0001, now, 0.04); MIX.voices = MIX.voices.filter((v) => v.id !== st.id); }
      MIX.stinger = { id, prio, end: now + len, out };
      if (MIX.duck) { glide(MIX.duck.gain, DUCK, now, 0.05); try { MIX.duck.gain.setTargetAtTime(1, now + Math.max(0.3, len - 0.2), 0.35); } catch (e) { /* back at once */ } }
    }
    MIX.voices.push({ id, end: now + (len || 0.3), ui: c.channel === "ui" });
    MIX.log.push({ id, at: Date.now() }); if (MIX.log.length > 200) MIX.log.shift();
    return true;
  } catch (e) { return false; }
}

/* Room sounds: want is { room, rain, garden, night: level } (0 stops it). Loops fade in and out. A room sound with
   neither a file nor a made-in-code version (the garden and the night before their files load) waits for its file. */
export function setAmbience(want) {
  const ctx = MIX.ctx || (Object.values(want).some((v) => v > 0) ? audioCtx() : null);
  if (!ctx) return;
  const ids = Object.keys(CUES).filter((k) => CUES[k].loop);
  for (const id of ids) {
    const level = Math.max(0, Math.min(1, +want[id] || 0)), cur = MIX.loops[id];
    if (level > 0 && !cur) {
      const file = (MIX.files[id] || []).filter(Boolean)[0], L = LOOPS[id] ? LOOPS[id](ctx) : null;
      if (!file && !L) continue;
      try {
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), base = file ? 1 : L.gain;
        s.buffer = file || L.buffer; s.loop = true;
        const loop = file && MIX.manifest.sounds[id] && MIX.manifest.sounds[id].loop;
        if (loop && file.duration > loop + 0.1) { s.loopStart = 0.1; s.loopEnd = 0.1 + loop; }
        f.type = file ? "lowpass" : L.filter[0]; f.frequency.value = file ? 20000 : L.filter[1];
        g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.setTargetAtTime(base * level, ctx.currentTime, 0.6);
        s.connect(f).connect(g).connect(MIX.gains.ambience); s.start(ctx.currentTime, loop ? 0.1 : 0);
        MIX.loops[id] = { s, g, base, level };
        MIX.log.push({ id, at: Date.now() });
      } catch (e) { /* no room sound */ }
    } else if (cur && level > 0 && level !== cur.level) {
      cur.level = level; try { cur.g.gain.setTargetAtTime(cur.base * level, ctx.currentTime, 0.6); } catch (e) { /* keep */ }
    } else if (cur && level === 0) {
      delete MIX.loops[id];
      try { cur.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25); cur.s.stop(ctx.currentTime + 1.2); } catch (e) { /* gone */ }
    }
  }
}
export const ambiencePlaying = () => Object.keys(MIX.loops);

/* The page hidden or shown: everything pauses and carries on. */
export function setHidden(hidden) {
  MIX.hidden = !!hidden;
  const ctx = MIX.ctx; if (!ctx) return;
  try { if (hidden) ctx.suspend(); else ctx.resume(); } catch (e) { /* nothing to pause */ }
}
/* Everything off (the setting switched off, or the page left): the loops stop, a stinger is cut short, and the context
   is suspended. */
export function hush() {
  setAmbience({});
  if (MIX.stinger && MIX.stinger.out && MIX.ctx) { glide(MIX.stinger.out.gain, 0.0001, MIX.ctx.currentTime, 0.03); MIX.stinger = null; }
  if (MIX.ctx) try { MIX.ctx.suspend(); } catch (e) { /* nothing to pause */ }
}
export function wake() { if (MIX.ctx && !MIX.hidden) try { MIX.ctx.resume(); } catch (e) { /* carries on when it can */ } }
