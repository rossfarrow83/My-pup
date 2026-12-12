/* Sound and haptics (soundEngine flag; docs/sound.md). Loaded only with the flag on (main.js later(...)); with it off,
   core/registry.js soundCue() returns false everywhere and the app makes its old sounds exactly as before.

   - The "Sound and vibration" setting (S.sound, off by default) stays the master switch: with it off nothing plays and
     nothing vibrates. Captions for puppy sounds, when chosen, still show (they are for people who cannot hear them).
   - On this phone only (trialrun.sound.v1, never synced or sent): the volume of each channel, "Fewer sounds",
     captions, and vibration (Automatic: on, unless the device or the game's Motion setting asks for reduced motion;
     On; Off).
   - fx(kind) (core/ui.js) plays a gentle interface sound and buzz; on the Puppy tab and in the games a right answer
     also gets a happy yip. The simulation's view after each minute (simui/play.js) gives the room sounds and the puppy's
     sounds (cues.js), with rate limits so it never gets noisy, and quieter at night. Its haptic(kind) comes here too.
   - Nothing is ever only a sound: every puppy sound goes with what the puppy shows (the bubble, the body-language
     captions, the noise line), and the captions here say it in words as well.
   - The game's settings panel shows the same controls; the engine takes over its "Sound captions" and "Vibration"
     switches (someone who had switched the game's vibration on starts with vibration On). */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBoot, onChange, onInput, registerClick, registerSound } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { RM, esc } from "../../core/ui.js";
import { catMode } from "../cats/species.js";
import { CHANNELS, CUES, allowCue, ambienceFor, isNightHour, nightGain, simCues } from "./cues.js";
import { MIX, ambiencePlaying, audioReady, hush, noteGesture, playSound, setAmbience, setHidden, setLevels, wake } from "./engine.js";

addStrings("sound");

export const SND_KEY = "trialrun.sound.v1";
const DEFAULT = () => ({ v: 1, vol: { master: 0.8, ambience: 0.5, puppy: 0.8, ui: 0.6 }, fewer: false, captions: false, vibrate: "auto" });
const VIBRATE = ["auto", "on", "off"];
/* Test and debug handles: clock (seconds) and hour override the real ones; log lists what played, captioned and buzzed. */
export const SND = { prefs: null, clock: null, hour: null, limits: {}, prev: null, memo: {}, simNight: false, simSeen: 0, lastView: null, log: [], lastBuzz: 0, watch: 0 };

/* ---------- Preferences, on this phone only ---------- */
export function sndPrefs() {
  if (SND.prefs) return SND.prefs;
  let p = null;
  try { p = JSON.parse(localStorage.getItem(SND_KEY) || "null"); } catch (e) { p = null; }
  const d = DEFAULT();
  if (!p || p.v !== 1 || typeof p !== "object") p = d;
  const out = { v: 1, vol: {}, fewer: p.fewer === true, captions: p.captions === true, vibrate: VIBRATE.includes(p.vibrate) ? p.vibrate : "auto", stored: !!p.stored };
  for (const ch of CHANNELS) { const x = p.vol && +p.vol[ch]; out.vol[ch] = Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d.vol[ch]; }
  return (SND.prefs = out);
}
export function sndSave() {
  const p = sndPrefs(); p.stored = true;
  try { localStorage.setItem(SND_KEY, JSON.stringify(p)); } catch (e) { /* kept for this visit */ }
  applyLevels();
}

const nowSec = () => (SND.clock != null ? SND.clock : performance.now() / 1000);
const inSim = () => !!document.getElementById("sim-play") && nowSec() - SND.simSeen < 5;
const night = () => (inSim() ? SND.simNight : isNightHour(SND.hour != null ? SND.hour : new Date().getHours()));
/* Reduced motion: the game's Motion setting when it says, else the device. */
export function sndReduced() {
  const m = S.sim && S.sim.settings && S.sim.settings.motion;
  return m === "on" ? true : m === "off" ? false : RM();
}
export const vibrateOk = () => !!S.sound && sndPrefs().vibrate !== "off" && (sndPrefs().vibrate === "on" || !sndReduced());
const canVibrate = () => !!((window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics) || navigator.vibrate);

function levels() {
  const p = sndPrefs(), n = night(), out = { master: S.sound ? p.vol.master : 0 };
  for (const ch of CHANNELS.slice(1)) out[ch] = p.vol[ch] * nightGain(ch, n);
  return out;
}
function applyLevels() { if (audioReady()) setLevels(levels()); }

/* ---------- Haptics: short and gentle. @capacitor/haptics in the apps (already a dependency), navigator.vibrate on
   the web where there is one (not iOS Safari). ---------- */
const BUZZ = {
  good: ["LIGHT", 12], bad: ["MEDIUM", [18, 60, 18]], event: ["LIGHT", [12, 50, 12]], mark: ["LIGHT", 14], celebrate: ["LIGHT", [16, 40, 24]],
  pickUp: ["LIGHT", 8], drop: ["LIGHT", 12], lead: ["LIGHT", 10], urgent: ["MEDIUM", [14, 60, 14]], decision: ["LIGHT", [16, 40, 16]]
};
export function sndBuzz(kind) {
  const p = BUZZ[kind];
  if (!p || !vibrateOk()) return false;
  const at = nowSec();
  if (at - SND.lastBuzz < 0.25) return false;   /* one buzz at a time: a celebration is not followed by a second one */
  SND.lastBuzz = at;
  try {
    const H = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
    if (H && typeof H.impact === "function") { H.impact({ style: p[0] }); if (Array.isArray(p[1])) setTimeout(() => H.impact({ style: "LIGHT" }), p[1][0] + p[1][1]); }
    else if (navigator.vibrate) navigator.vibrate(p[1]);
    else return false;
  } catch (e) { return false; }
  note("buzz", kind);
  return true;
}

function note(what, id) { SND.log.push({ what, id, at: nowSec() }); if (SND.log.length > 300) SND.log.shift(); }

/* ---------- Captions for puppy sounds ---------- */
function captionHost() {
  const d = document.getElementById("home-dog");
  return document.getElementById("sim-scene") || (d && d.parentElement) || document.getElementById("scene");
}
let capTimer = 0;
export function sndCaption(id) {
  const host = captionHost();
  if (!host) return false;
  let n = document.getElementById("snd-cap");
  if (!n || n.parentElement !== host) { if (n) n.remove(); n = document.createElement("div"); n.id = "snd-cap"; n.className = "snd-cap"; n.setAttribute("aria-hidden", "true"); host.appendChild(n); }
  n.textContent = t("sound.cap." + id);
  clearTimeout(capTimer); capTimer = setTimeout(() => { const m = document.getElementById("snd-cap"); if (m) m.remove(); }, 4000);
  note("caption", id);
  return true;
}

/* ---------- Playing ---------- */
/* A puppy sound: the rate limits first, then the caption (if chosen) and the sound (if switched on). */
export function sndPuppy(id) {
  if (catMode || !CUES[id] || CUES[id].channel !== "puppy") return false;
  const p = sndPrefs();
  if (!p.captions && !S.sound) return false;
  if (!allowCue(SND.limits, id, nowSec(), { fewer: p.fewer })) return false;
  SND.memo[id] = nowSec();
  if (p.captions) sndCaption(id);
  if (S.sound) play(id);
  return true;
}
function play(id) {
  if (!S.sound || document.hidden) return false;
  const ok = playSound(id);
  if (ok) { applyLevels(); note("play", id); }
  return ok;
}
function puppyScreen() { return !catMode && (!!document.getElementById("home-dog") || ["g2play", "g2spot"].includes(S.view) || !!document.getElementById("scene")); }

/* fx(kind) from anywhere in the app. */
function onFx(kind) {
  const k = CUES[kind] && CUES[kind].channel === "ui" ? kind : "tap";
  if (kind !== "tap") sndBuzz(kind);
  if (S.sound && allowCue(SND.limits, k, nowSec(), { fewer: sndPrefs().fewer })) play(k);
  if (kind === "good" && puppyScreen()) sndPuppy("yip");
}

/* The simulation's view after each minute and action. */
function onSim(v) {
  if (!v || catMode) return;
  SND.simSeen = nowSec(); SND.simNight = !!(v.clock && v.clock.isNight); SND.lastView = v;
  const r = simCues(SND.prev, v, nowSec(), SND.memo);
  SND.prev = r.now;
  for (const id of r.cues) sndPuppy(id);
  roomSounds(v);
}
/* Room sounds: only on the simulation's screen while it runs, with sound on, after a tap on this page, never with
   "Fewer sounds". */
function roomSounds(v) {
  const p = sndPrefs(), st = S.sim;
  const want = S.sound && !p.fewer && MIX.gesture && !document.hidden && v && st && st.phase === "play" && !st.paused && !!document.getElementById("sim-play");
  if (!want) { if (ambiencePlaying().length) setAmbience({}); return; }
  setAmbience(ambienceFor(v));
  applyLevels();
  if (!SND.watch) SND.watch = setInterval(watchRoom, 1000);
}
/* Stops the room sounds once the simulation's screen has gone, or is paused. */
function watchRoom() {
  const st = S.sim, on = S.sound && !sndPrefs().fewer && !document.hidden && st && st.phase === "play" && !st.paused && !!document.getElementById("sim-play");
  if (!on) { setAmbience({}); clearInterval(SND.watch); SND.watch = 0; }
}

function cue(name, data) {
  switch (name) {
    case "fx": onFx(data); return true;
    case "vibrate": case "haptic": sndBuzz(data); return true;
    case "sim": onSim(data); return true;
    case "owns": return data === "captions" || data === "haptics";
    default: return false;
  }
}

/* ---------- Settings: in Me (the Settings card) and in the game's settings panel ---------- */
export function sndSettingsHtml(where) {
  if (where === "sim-me") return "";   /* Me already has them, in its Settings card */
  const p = sndPrefs(), w = esc(where), sim = where.startsWith("sim-"), H = sim ? "h4" : "h3";
  const vol = (ch) => { const n = Math.round(p.vol[ch] * 100); return `<label for="snd-vol-${ch}-${w}">${t("sound.set.vol." + ch)}</label><input type="range" class="snd-vol" id="snd-vol-${ch}-${w}" data-snd-vol="${ch}" min="0" max="100" step="10" value="${n}" aria-valuetext="${esc(t("sound.set.percent", { n }))}">`; };
  const tog = (key) => `<button class="btn opt ${p[key] ? "sel" : ""}" role="switch" aria-checked="${p[key]}" data-snd-set="${key}:${p[key] ? "off" : "on"}">${t("sound.set." + key)}<span class="why">${t("sound.set." + key + "_note")}</span></button>`;
  const vib = VIBRATE.map((v) => `<button class="btn opt ${p.vibrate === v ? "sel" : ""}" data-snd-set="vibrate:${v}" aria-pressed="${p.vibrate === v}">${t("sound.set.vibrate." + v)}</button>`).join("");
  return `<div class="snd-set" id="snd-set-${w}">
    <div class="row"><div class="grow"><${H}>${t("me.sound_and_vibration")}</${H}><p class="small">${t("sound.set.intro")}</p></div><button class="btn ghost" data-act="sound" aria-pressed="${S.sound}">${S.sound ? t("me.on") : t("me.off")}</button></div>
    <fieldset class="snd-vols"><legend>${t("sound.set.volumes")}</legend>${CHANNELS.map(vol).join("")}<p class="small">${t("sound.set.night_note")}</p></fieldset>
    <div class="stack">${tog("fewer")}${tog("captions")}</div>
    <${H} id="snd-vib-${w}">${t("sound.set.vibration")}</${H}><div class="seg" role="group" aria-labelledby="snd-vib-${w}">${vib}</div>
    <p class="small">${canVibrate() ? t("sound.set.vibrate_note") : t("sound.set.vibrate_none")}</p></div>`;
}

registerClick((d) => d.sndSet != null, (d, b) => {
  const [key, val] = String(d.sndSet).split(":"), p = sndPrefs(), host = b.closest(".snd-set"), hostId = host && host.id;
  if (key === "fewer" || key === "captions") p[key] = val === "on";
  else if (key === "vibrate" && VIBRATE.includes(val)) p.vibrate = val;
  else return;
  sndSave();
  if (key === "fewer" && p.fewer) setAmbience({});
  if (key === "captions" && !p.captions) { const c = document.getElementById("snd-cap"); if (c) c.remove(); }
  if (key === "vibrate") sndBuzz("good");
  render();
  const sel = `#${hostId} [data-snd-set^="${key}:"]`, n = hostId && (document.querySelector(`#${hostId} [data-snd-set="${key}:${val}"]`) || document.querySelector(sel));
  if (n) n.focus();
}, 6);
onInput("[data-snd-vol]", (el) => {
  const ch = el.dataset.sndVol; if (!CHANNELS.includes(ch)) return;
  const n = Math.max(0, Math.min(100, Math.round(+el.value || 0)));
  sndPrefs().vol[ch] = n / 100; el.setAttribute("aria-valuetext", t("sound.set.percent", { n }));
  applyLevels();
});
onChange("[data-snd-vol]", (el) => {
  sndSave();
  /* A short sample at the new volume, so it can be judged (only with sound on). */
  const ch = el.dataset.sndVol;
  if (S.sound) play(ch === "puppy" && !catMode ? "yip" : "good");
});

/* ---------- Wiring ---------- */
onBoot(() => {
  registerSound({ cue, html: sndSettingsHtml });
  /* The first tap or key press on the page allows sound; on the game's screen the room sound can start then. */
  const g = () => { const first = !MIX.gesture; noteGesture(); if (first && SND.lastView) setTimeout(() => roomSounds(SND.lastView), 0); };
  document.addEventListener("pointerdown", g, true);
  document.addEventListener("keydown", g, true);
  document.addEventListener("visibilitychange", () => { setHidden(document.hidden); if (document.hidden) setAmbience({}); });
  if (!document.getElementById("snd-style")) { const s = document.createElement("style"); s.id = "snd-style"; s.textContent = CSS; document.head.appendChild(s); }
});
let migrated = false;
onAfterRender(() => {
  /* Someone who had switched the game's own Vibration on starts with vibration On. */
  if (!migrated && S.sim && S.sim.settings) {
    migrated = true;
    const p = sndPrefs();
    if (!p.stored && S.sim.settings.haptics === true) { p.vibrate = "on"; sndSave(); }
  }
  if (!S.sound) { if (ambiencePlaying().length) setAmbience({}); if (audioReady()) hush(); }
  else { wake(); applyLevels(); }
});

const CSS = `
.snd-cap { position: absolute; right: 8px; bottom: 8px; max-width: 60%; font-size: 13px; font-weight: 700; padding: 2px 8px; border-radius: 8px;
  background: rgba(255,255,255,0.94); color: #17201B; pointer-events: none; z-index: 3; }
@supports (background: color-mix(in srgb, red 50%, blue)) { .snd-cap { background: color-mix(in srgb, var(--surface) 94%, transparent); color: var(--ink); } }
.room .snd-cap, .scene .snd-cap { bottom: auto; top: 8px; }
.snd-set .snd-vols { border: 0; padding: 0; margin: 8px 0; min-width: 0; }
.snd-set .snd-vols legend { font-weight: 700; padding: 0; margin-bottom: 4px; }
.snd-set .snd-vol { display: block; width: 100%; min-height: 24px; margin: 2px 0 8px; }
.snd-set .seg { display: flex; flex-wrap: wrap; gap: 6px; }
`;
