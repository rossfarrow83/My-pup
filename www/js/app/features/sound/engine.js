/* The mixer (soundEngine flag; docs/sound.md): one AudioContext, a master gain and one gain per channel (ambience,
   puppy, ui), room-sound loops, and the sounds from www/sounds/manifest.json when a sound designer has added files
   (the made-in-code sounds in synth.js otherwise).

   The AudioContext is created only when something is to be played after the person has tapped or pressed a key on
   this page (browsers would refuse before that anyway), never at load: nothing ever plays by itself on opening the app.
   It is suspended while the page is hidden. The engine plays whatever it is asked to: whether a sound should play at
   all (the setting, the volumes, the rate limits) is decided in index.js before it gets here. */
import { CHANNELS, CUES } from "./cues.js";
import { LOOPS, SYNTH } from "./synth.js";

export const MIX = { ctx: null, gains: {}, loops: {}, files: {}, manifest: null, gesture: false, hidden: false, made: 0, log: [] };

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
    if (files.length) out.sounds[id] = { files: files.map((f) => f.file), gain: Math.max(0, Math.min(1, Number.isFinite(s.gain) ? s.gain : 1)) };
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
    for (const ch of CHANNELS.slice(1)) { const g = ctx.createGain(); g.connect(master); MIX.gains[ch] = g; }
    MIX.ctx = ctx;
    loadManifest();
    if (MIX.hidden && ctx.suspend) ctx.suspend();
    return ctx;
  } catch (e) { return null; }
}

/* Volumes: { master, ambience, puppy, ui } from 0 to 1, already multiplied by anything quieter (night). */
export function setLevels(levels) {
  const ctx = MIX.ctx; if (!ctx) return;
  for (const ch of CHANNELS) {
    const g = MIX.gains[ch], v = Math.max(0, Math.min(1, +levels[ch] || 0));
    if (g && g.gain) { try { g.gain.setTargetAtTime(v, ctx.currentTime, 0.08); } catch (e) { g.gain.value = v; } }
  }
}

function loadManifest() {
  if (MIX.manifest) return;
  MIX.manifest = { sounds: {}, refused: [] };
  /* Relative to the page (www/index.html), which also works in the single-file build. */
  fetch(MANIFEST_URL, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((m) => {
    MIX.manifest = cleanManifest(m);
    for (const r of MIX.manifest.refused) console.info("Trial Run sounds: not used: " + r);
    for (const id of Object.keys(MIX.manifest.sounds)) MIX.manifest.sounds[id].files.forEach((f, i) => {
      fetch("sounds/" + f).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((ab) => MIX.ctx.decodeAudioData(ab))
        .then((buf) => { (MIX.files[id] = MIX.files[id] || [])[i] = buf; }, () => { /* keeps the made-in-code sound */ });
    });
  }, () => { /* offline or no manifest: the made-in-code sounds */ });
}

/* Plays one sound on its channel. gain scales just this sound (0 to 1). Returns true when it was scheduled. */
export function playSound(id, gain = 1) {
  const c = CUES[id], ctx = audioCtx();
  if (!c || c.loop || !ctx || MIX.hidden) return false;
  try {
    const out = ctx.createGain(); out.gain.value = gain; out.connect(MIX.gains[c.channel]);
    const files = (MIX.files[id] || []).filter(Boolean);
    if (files.length) {
      const s = ctx.createBufferSource(); s.buffer = files[Math.floor(Math.random() * files.length)];
      out.gain.value = gain * ((MIX.manifest.sounds[id] || {}).gain || 1); s.connect(out); s.start(ctx.currentTime + 0.01);
    } else SYNTH[id](ctx, out, ctx.currentTime + 0.01);
    MIX.log.push({ id, at: Date.now() }); if (MIX.log.length > 200) MIX.log.shift();
    return true;
  } catch (e) { return false; }
}

/* Room sounds: want is { room: level, rain: level } (0 stops it). Loops fade in and out. */
export function setAmbience(want) {
  const ctx = MIX.ctx || (Object.values(want).some((v) => v > 0) ? audioCtx() : null);
  if (!ctx) return;
  for (const id of Object.keys(LOOPS)) {
    const level = Math.max(0, Math.min(1, +want[id] || 0)), cur = MIX.loops[id];
    if (level > 0 && !cur) {
      try {
        const L = LOOPS[id](ctx), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        const file = (MIX.files[id] || []).filter(Boolean)[0];
        s.buffer = file || L.buffer; s.loop = true; f.type = L.filter[0]; f.frequency.value = file ? 20000 : L.filter[1];
        g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.setTargetAtTime(L.gain * level, ctx.currentTime, 0.6);
        s.connect(f).connect(g).connect(MIX.gains.ambience); s.start();
        MIX.loops[id] = { s, g, base: L.gain, level };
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
/* Everything off (the setting switched off): the loops stop and the context is suspended. */
export function hush() {
  setAmbience({});
  if (MIX.ctx) try { MIX.ctx.suspend(); } catch (e) { /* nothing to pause */ }
}
export function wake() { if (MIX.ctx && !MIX.hidden) try { MIX.ctx.resume(); } catch (e) { /* carries on when it can */ } }
