/* Sound and haptics (soundEngine flag; docs/sound.md). Loaded only with the flag on (main.js later(...)); with it off,
   core/registry.js soundCue() returns false everywhere and the app makes its old sounds exactly as before.

   - The "Sound and vibration" setting (S.sound, off by default) stays the master switch: with it off nothing plays and
     nothing vibrates. Captions for puppy sounds, when chosen, still show (they are for people who cannot hear them).
   - On this phone only (trialrun.sound.v1, never synced or sent): the volume of each channel, "Fewer sounds",
     captions, and vibration (Automatic: on, unless the device or the game's Motion setting asks for reduced motion;
     On; Off).
   - fx(kind) (core/ui.js) plays a gentle interface sound and buzz; on the Puppy tab and in the games a right answer
     also gets a happy yip (a meow or a purr in the kitten course); in the sit game a right answer is the trainer's
     clicker and a treat. The simulation's view after each minute (simui/play.js) gives the room sounds (indoors, the
     garden, the night, rain) and the puppy's sounds (cues.js: whines, barks, eating, the garden door...), with rate
     limits so it never gets noisy, and quieter at night. Its haptic(kind) comes here too. soundCue("act", kind) from
     the hour-by-hour trials (trial/quick.js, cats/trial.js): feeding, the garden door, water, play, a stroke.
   - The app's moments, without touching the features: the saved progress is compared after each screen (cues.js
     snap/momentsFrom) for a new badge, a skill level, a stop on the Road, the P-plate, a test or game result, the
     certificate, today's puppy minute and the streak; a tap on a tab, a primary button, a hand-over or a check-in; a
     lesson card moving on; a message (toast); an error (role="alert"). Moments from the progress play only just after
     your own tap or key press (never for a background sync), and only the most important one at a time.
   - The first run ends with a one-time choice, "Turn on sounds?" (soundHtml("onboard")).
   - Nothing is ever only a sound: every puppy sound goes with what the puppy shows (the bubble, the body-language
     captions, the noise line), and the captions here say it in words as well.
   - The game's settings panel shows the same controls; the engine takes over its "Sound captions" and "Vibration"
     switches (someone who had switched the game's vibration on starts with vibration On). */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBoot, onChange, onInput, registerClick, registerSound } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { RM, esc } from "../../core/ui.js";
import { catMode } from "../cats/species.js";
import { BUZZ_FOR, CHANNELS, CUES, allowCue, ambienceFor, forSpecies, isNightHour, momentsFrom, nightGain, simCues, snap } from "./cues.js";
import { MIX, ambiencePlaying, audioReady, hush, noteGesture, playSound, setAmbience, setHidden, setLevels, unlock, wake } from "./engine.js";
import { onOtherTab } from "../../core/tabs.js";

addStrings("sound");

export const SND_KEY = "trialrun.sound.v1";
const DEFAULT = () => ({ v: 1, vol: { master: 0.8, ambience: 0.5, puppy: 0.8, ui: 0.6 }, fewer: false, captions: false, vibrate: "auto", asked: false });
const VIBRATE = ["auto", "on", "off"];
/* Test and debug handles: clock (seconds) and hour override the real ones; log lists what played, captioned and buzzed. */
export const SND = { prefs: null, clock: null, hour: null, limits: {}, prev: null, memo: {}, simNight: false, simSeen: 0, lastView: null, log: [], lastBuzz: 0, watch: 0,
  played: 0, lastGesture: -1e9, snap: null, card: null, swipe: false, certDone: false, asked: "" };
/* Moments from the progress sound only this soon after your own tap or key press (seconds). */
const RECENT = 4;

/* ---------- Preferences, on this phone only ---------- */
export function sndPrefs() {
  if (SND.prefs) return SND.prefs;
  let p = null;
  try { p = JSON.parse(localStorage.getItem(SND_KEY) || "null"); } catch (e) { p = null; }
  const d = DEFAULT();
  if (!p || p.v !== 1 || typeof p !== "object") p = d;
  const out = { v: 1, vol: {}, fewer: p.fewer === true, captions: p.captions === true, vibrate: VIBRATE.includes(p.vibrate) ? p.vibrate : "auto", stored: !!p.stored, asked: p.asked === true };
  for (const ch of CHANNELS) { const x = p.vol && +p.vol[ch]; out.vol[ch] = Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d.vol[ch]; }
  return (SND.prefs = out);
}
/* Another tab or window saved the settings (core/tabs.js): read them again, and play at those levels. */
onOtherTab(SND_KEY, () => { SND.prefs = null; applyLevels(); return true; });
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
/* @capacitor/haptics in the iOS and Android apps: from window.Capacitor.Plugins, or registered by name (Capacitor 3 and
   later, with no bundler), as features/store/native.js does; only inside the native app. */
function nativeHaptics() {
  try {
    const C = window.Capacitor; if (!C || window.claude || typeof C.isNativePlatform !== "function" || !C.isNativePlatform()) return null;
    const H = (C.Plugins && C.Plugins.Haptics) || (typeof C.registerPlugin === "function" ? C.registerPlugin("Haptics") : null);
    return H && typeof H.impact === "function" ? H : null;
  } catch (e) { return null; }
}
const canVibrate = () => !!(nativeHaptics() || navigator.vibrate);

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
    const H = nativeHaptics();
    if (H) { Promise.resolve(H.impact({ style: p[0] })).catch(() => {}); if (Array.isArray(p[1])) setTimeout(() => Promise.resolve(H.impact({ style: "LIGHT" })).catch(() => {}), p[1][0] + p[1][1]); }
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
/* A puppy (or kitten) sound: the rate limits first, then the caption (if chosen) and the sound (if switched on). In the
   kitten course only a kitten's sounds play (cues.js KITTEN). */
export function sndPuppy(id) {
  if (!CUES[id] || CUES[id].channel !== "puppy" || forSpecies(id, catMode) !== id) return false;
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
  if (!MIX.unlocked && nowSec() - SND.lastGesture < 1) unlock();   /* sound just switched on in this tap (Me) */
  applyLevels();
  const ok = playSound(id);
  if (ok) { SND.played++; note("play", id); }
  return ok;
}
function puppyScreen() { return !!document.getElementById("home-dog") || (!catMode && ["g2play", "g2spot"].includes(S.view)) || !!document.getElementById("scene"); }
const sitGame = () => S.view === "trial" && !!(S.trial && S.trial.tr);
const limitsOk = (id) => allowCue(SND.limits, id, nowSec(), { fewer: sndPrefs().fewer, reduced: sndReduced() });

/* An interface moment (cues.js: a tap, a tab, a result, a badge...): its light buzz, then its sound, within the rate
   limits. Puppy and kitten sounds go through sndPuppy (captions, their own limits). Returns true when it sounded. */
export function sndMoment(id) {
  const k = forSpecies(id, catMode), c = k && CUES[k];
  if (!c || c.loop) return false;
  if (c.channel === "puppy") return sndPuppy(k);
  if (BUZZ_FOR[k]) sndBuzz(BUZZ_FOR[k]);
  if (!S.sound || !limitsOk(k)) return false;
  return play(k);
}

/* fx(kind) from anywhere in the app. */
function onFx(kind) {
  if (kind === "good" && sitGame()) {   /* "Yes!" at the right moment: the trainer's clicker, then the treat */
    sndMoment("mark");
    setTimeout(() => sndMoment("reward"), 260);
    return;
  }
  const k = CUES[kind] && CUES[kind].channel === "ui" && !CUES[kind].stinger ? kind : "tap";
  if (kind !== "tap") sndBuzz(kind);
  if (S.sound && limitsOk(k)) play(k);
  if (kind === "good" && puppyScreen()) sndPuppy(catMode ? (SND.played % 2 ? "purr" : "meow") : "yip");
}

/* The hour-by-hour trials (trial/quick.js act(), cats/trial.js): what the person just did. */
const ACTS = { feed: "eat", food: "eat", toilet: "door", water: "lap", play: "squeak", wand: "meow", pet: "purr" };
function onAct(kind) {
  const id = forSpecies(ACTS[kind], catMode);
  if (id) sndPuppy(id);   /* before the action's own fx("good"), so this (not a yip) is the puppy's sound */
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
    case "act": onAct(data); return true;
    case "moment": sndMoment(data); return true;
    case "owns": return data === "captions" || data === "haptics";
    default: return false;
  }
}

/* ---------- Settings: in Me (the Settings card) and in the game's settings panel ---------- */
export function sndSettingsHtml(where) {
  if (where === "sim-me") return "";   /* Me already has them, in its Settings card */
  if (where === "onboard") return askHtml();
  const p = sndPrefs(), w = esc(where), sim = where.startsWith("sim-"), H = sim ? "h4" : "h3";
  const vol = (ch) => { const n = Math.round(p.vol[ch] * 100); return `<label for="snd-vol-${ch}-${w}">${t("sound.set.vol." + (ch === "puppy" && catMode ? "kitten" : ch))}</label><input type="range" class="snd-vol" id="snd-vol-${ch}-${w}" data-snd-vol="${ch}" min="0" max="100" step="10" value="${n}" aria-valuetext="${esc(t("sound.set.percent", { n }))}">`; };
  const tog = (key) => { const w2 = key === "captions" && catMode ? "captions_kitten" : key; return `<button class="btn opt ${p[key] ? "sel" : ""}" role="switch" aria-checked="${p[key]}" data-snd-set="${key}:${p[key] ? "off" : "on"}">${t("sound.set." + w2)}<span class="why">${t("sound.set." + w2 + "_note")}</span></button>`; };
  const vib = VIBRATE.map((v) => `<button class="btn opt ${p.vibrate === v ? "sel" : ""}" data-snd-set="vibrate:${v}" aria-pressed="${p.vibrate === v}">${t("sound.set.vibrate." + v)}</button>`).join("");
  return `<div class="snd-set" id="snd-set-${w}">
    <div class="row"><div class="grow"><${H}>${t("me.sound_and_vibration")}</${H}><p class="small">${catMode ? t("sound.set.intro_kitten") : t("sound.set.intro")}</p></div><button class="btn ghost" data-act="sound" aria-pressed="${S.sound}">${S.sound ? t("me.on") : t("me.off")}</button></div>
    ${S.sound ? `<fieldset class="snd-vols"><legend>${t("sound.set.volumes")}</legend>${CHANNELS.map(vol).join("")}<p class="small">${t("sound.set.night_note")}</p></fieldset>` : `<p class="small snd-vols-off">${t("sound.set.volumes_off")}</p>` /* volumes only while sound is on (docs/ux-ideas.md idea 2) */}
    <div class="stack">${tog("fewer")}${tog("captions")}</div>
    <${H} id="snd-vib-${w}">${t("sound.set.vibration")}</${H}><div class="seg" role="group" aria-labelledby="snd-vib-${w}">${vib}</div>
    <p class="small">${canVibrate() ? t("sound.set.vibrate_note") : t("sound.set.vibrate_none")}</p></div>`;
}

/* ---------- The first run's one-time choice: "Turn on sounds?" ----------
   At the end of the first run (onboarding.js, the "Nice!" card), asked once on this phone (trialrun.sound.v1 asked),
   only while sound is off. Choosing never plays anything by itself except the short "hello" that answers the tap on
   "Turn on sounds" (so the volume can be heard at once). The setting stays in Me. */
function askHtml() {
  const p = sndPrefs();
  if (SND.asked) return `<p class="small snd-ask-done" role="status">${SND.asked === "on" ? t("sound.ask.on") : t("sound.ask.off")}</p>`;
  if (p.asked || S.sound) return "";
  return `<div class="snd-ask" role="group" aria-labelledby="snd-ask-h"><p class="snd-ask-h" id="snd-ask-h"><b>${t("sound.ask.title")}</b></p><p class="small">${catMode ? t("sound.ask.body_kitten") : t("sound.ask.body")}</p>
    <div class="row snd-ask-row"><button class="btn ghost" data-snd-ask="on">${t("sound.ask.yes")}</button><button class="btn ghost" data-snd-ask="off">${t("sound.ask.no")}</button></div></div>`;
}
registerClick((d) => d.sndAsk != null, (d) => {
  const on = d.sndAsk === "on", p = sndPrefs();
  p.asked = true; sndSave(); SND.asked = on ? "on" : "off";
  if (on) { S.sound = true; save(); unlock(); wake(); applyLevels(); sndMoment("hello"); }
  render();
  const n = document.querySelector(".snd-ask-done"); if (n) { n.setAttribute("tabindex", "-1"); n.focus(); }
}, 6);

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
/* A tap on a tab, a primary button, a hand-over or a check-in. Looked at before the app handles the tap, sounded just
   after, and only if the app made no sound of its own for it (a right answer has its own). */
function onClick(e) {
  const b = e.target && e.target.closest ? e.target.closest("button, a[href], [role=button]") : null;
  if (!b || b.disabled) return;
  const d = b.dataset || {};
  let m = null;
  if (b.closest("#tabs")) m = "tab";
  else if (d.handto != null || d.act === "take" || d.act === "handback") m = "handover";
  else if (d.act === "cisend") m = "checkin";
  else if (b.matches(".btn") && !b.matches(".ghost, .opt, .link, [data-snd-ask], [data-act='sound'], [data-snd-set]")) m = "tap";
  if (!m) return;
  const before = SND.played;
  setTimeout(() => {
    if (SND.swipe) { SND.swipe = false; sndMoment("swipe"); return; }   /* the tap moved a lesson card on */
    if (SND.played === before || CUES[m].stinger) sndMoment(m);
  }, 0);
}
/* A message (#toast) appearing: a soft note, unless something said it already (a stinger, a right answer). */
let toastText = "";
function onToast() {
  const n = document.getElementById("toast"); if (!n) return;
  const txt = n.hidden ? "" : n.textContent;
  if (txt && txt !== toastText) { const before = SND.played; setTimeout(() => { if (SND.played === before) sndMoment("toast"); }, 30); }
  toastText = txt;
}
/* An error shown on the screen (role="alert", not a screen reader's own announcement region): a gentle low knock, only
   right after your own action. */
const ALERT = '[role="alert"]:not(.sr-only)';
function onAlert(list) {
  if (nowSec() - SND.lastGesture > RECENT) return;
  for (const r of list) for (const n of r.addedNodes || []) {
    if (n.nodeType === 1 && (n.matches(ALERT) || n.querySelector(ALERT))) { sndMoment("error"); return; }
  }
}

onBoot(() => {
  registerSound({ cue, html: sndSettingsHtml });
  /* The first tap or key press on the page allows sound: with sound on, the audio is unlocked inside it (iOS) and the
     files start loading; on the game's screen the room sound can start then. */
  const g = () => {
    const first = !MIX.gesture; noteGesture(); SND.lastGesture = nowSec();
    if (S.sound) unlock();
    if (first && SND.lastView) setTimeout(() => roomSounds(SND.lastView), 0);
  };
  document.addEventListener("pointerdown", g, true);
  document.addEventListener("keydown", g, true);
  document.addEventListener("touchend", g, true);   /* iOS before 13 unlocks only on touchend */
  document.addEventListener("click", onClick, true);
  document.addEventListener("visibilitychange", () => { setHidden(document.hidden); if (document.hidden) setAmbience({}); });
  /* Leaving the page (or the app going to the background for good): everything stops at once. */
  window.addEventListener("pagehide", () => { setAmbience({}); hush(); });
  const tn = document.getElementById("toast"); if (tn && window.MutationObserver) new MutationObserver(onToast).observe(tn, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  const vw = document.getElementById("view"); if (vw && window.MutationObserver) new MutationObserver(onAlert).observe(vw, { childList: true, subtree: true });
  if (!document.getElementById("snd-style")) { const s = document.createElement("style"); s.id = "snd-style"; s.textContent = CSS; document.head.appendChild(s); }
});
/* After each screen: the progress compared with the last screen (a badge, a level, a stop, the P-plate, a result, the
   certificate, the puppy minute and the streak), and a lesson card moving on. The first screen only takes note. */
function moments() {
  const now = snap(S), was = SND.snap; SND.snap = now;
  if (was && nowSec() - SND.lastGesture <= RECENT) {
    const m = momentsFrom(was, now).filter((x) => x !== "cert" || !SND.certDone)[0];
    if (m) { if (m === "cert") SND.certDone = true; sndMoment(m); }
  }
  const L = S.learn, card = S.view === "learn" && L && L.open != null ? L.open + ":" + L.card : null;
  if (card && SND.card && card !== SND.card && card.split(":")[0] === SND.card.split(":")[0]) {
    SND.swipe = true;   /* played by the tap's own handler (instead of its tap), or here for a swipe or an arrow key */
    setTimeout(() => { if (SND.swipe) { SND.swipe = false; sndMoment("swipe"); } }, 0);
  }
  SND.card = card;
}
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
  moments();
});

const CSS = `
.snd-cap { position: absolute; right: 8px; bottom: 8px; max-width: 60%; font-size: 0.8125rem; font-weight: 700; padding: 2px 8px; border-radius: 8px;
  background: rgba(255,255,255,0.94); color: #17201B; pointer-events: none; z-index: 3; }
@supports (background: color-mix(in srgb, red 50%, blue)) { .snd-cap { background: color-mix(in srgb, var(--surface) 94%, transparent); color: var(--ink); } }
.room .snd-cap, .scene .snd-cap { bottom: auto; top: 8px; }
.snd-set .snd-vols { border: 0; padding: 0; margin: 8px 0; min-width: 0; }
.snd-set .snd-vols legend { font-weight: 700; padding: 0; margin-bottom: 4px; }
.snd-set .snd-vol { display: block; width: 100%; min-height: 24px; margin: 2px 0 8px; }
.snd-set .seg { display: flex; flex-wrap: wrap; gap: 6px; }
.snd-ask { margin: 12px 0 4px; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line, rgba(0,0,0,0.15)); }
.snd-ask p { margin: 0 0 6px; }
.snd-ask-row { gap: 8px; flex-wrap: wrap; }
.snd-ask-row .btn { flex: 1 1 auto; min-height: 44px; }
`;
