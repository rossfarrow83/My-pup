/* The practice room (spec 8.3): a sandbox with the clock stopped and nothing scored. Watch each body-language
   signal on demand, with captions and slow motion (it doubles as revision for "Reading your dog"); try the
   gestures and see their button alternatives; and use the timing trainer, which measures how late your taps
   land and compensates up to 120 ms in the real trial (spec 7.4). */
import { t } from "../../core/i18n.js";
import { S } from "../../core/state.js";
import { esc, focusKey, restoreFocus } from "../../core/ui.js";
import { puppyRig } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { announce, haptic, reducedMotion, tel } from "./feedback.js";
import { Rig, rigSvg } from "./rig.js";
import { scenarioActive, scenarioHtml, scenariosListHtml } from "./scenarios.js";
import { UI, persist, simData, simS } from "./store.js";

export const PR = { on: false, slow: false, rig: null, raf: 0, pose: "stand", trainer: null, caption: "" };
const GALLERY = ["lipLick", "yawnNotTired", "blink", "headTurn", "bodyTurn", "crouchEarsBack", "pawLift", "tailTucked", "whaleEye", "stiffen", "growl", "playBow", "looseWiggle", "noseDown", "circling", "yawnTired"];
const POSES_SHOWN = ["stand", "sit", "down", "bow", "lieAsleep", "squat", "crouch", "wiggle", "jumpUp"];

export function practiceHtml() {
  if (scenarioActive()) return scenarioHtml();
  const D = simData(), sig = (id) => D.signals[id] || { caption: id };
  const T = PR.trainer;
  return `<h1 class="h2" tabindex="-1">${t("sim.ui.practice_title")}</h1><p class="lede">${t("sim.ui.practice_lede")}</p>
    <div class="card"><div class="sim-scene practice" id="pr-scene"><div class="sim-pup" id="pr-pup" role="img" aria-label="${esc(t("sim.ui.practice_pup"))}" style="width:130px;transform:translate3d(0,0,0)">${(puppyRig() || { svg: rigSvg }).svg(pupDog(), "")}</div><div class="sim-caption" id="pr-caption" aria-live="polite">${esc(PR.caption)}</div></div>
      <label class="row"><input type="checkbox" id="pr-slow" ${PR.slow ? "checked" : ""}> ${t("sim.ui.slow_motion")}</label></div>
    <div class="card"><h3>${t("sim.ui.practice_signals")}</h3><p class="small">${t("sim.ui.practice_signals_note")}</p><div class="sim-acts">${GALLERY.map((id) => `<button class="btn ghost" data-pr-sig="${id}">${esc(sig(id).caption)}</button>`).join("")}</div>
      <h3>${t("sim.ui.practice_poses")}</h3><div class="sim-acts">${POSES_SHOWN.map((p) => `<button class="btn ghost" data-pr-pose="${p}" aria-pressed="${PR.pose === p}">${esc(t("sim.ui.pose." + p))}</button>`).join("")}</div></div>
    <div class="card"><h3>${t("sim.ui.timing_title")}</h3><p class="small">${t("sim.ui.timing_note")}</p>
      ${T ? `<p class="sim-fb" id="pr-fb" aria-live="assertive">${esc(T.fb || "")}</p><p class="small">${t("sim.ui.train_count", { done: T.taps.length, n: 5 })}</p><button class="btn big-yes" data-pr="yes">${t("sim.ui.act.yes")}</button>` : `<button class="btn" data-pr="timing">${t("sim.ui.timing_start")}</button>`}
      <p class="small">${t("sim.ui.latency_now", { ms: simS().settings.latencyMs || 0 })}</p></div>
    <div class="card"><h3>${t("sim.ui.gestures_title")}</h3><table class="sim-gestures">${["carry", "stroke", "pat", "throw", "tug", "lure", "mark", "give", "undo", "pause"].map((g) => `<tr><td>${t("sim.ui.g." + g)}</td><td>${t("sim.ui.gb." + g)}</td></tr>`).join("")}</table></div>
    ${scenariosListHtml()}
    <button class="btn ghost" data-pr="close">${t("sim.ui.practice_close")}</button>`;
}

export function mountPractice() {
  const n = document.getElementById("pr-pup"); if (!n) return;
  const ar = puppyRig();   /* the animated puppy (animatedPuppy flag), or the simulation's rig */
  PR.rig = ar ? ar.create(n, { reduced: reducedMotion() }) : new Rig(n, { reduced: reducedMotion() });
  PR.rig.slow = PR.slow ? 3 : 1;
  PR.rig.update({ pose: PR.pose, layers: {}, signals: [], asleep: PR.pose === "lieAsleep" }, performance.now());
  const slow = document.getElementById("pr-slow");
  if (slow) slow.onchange = () => { PR.slow = slow.checked; if (PR.rig) PR.rig.slow = PR.slow ? 3 : 1; };
  let last = performance.now();
  const frame = (now) => {
    PR.raf = 0;
    if (!document.getElementById("pr-pup") || document.hidden) return;
    const dt = Math.min(100, now - last); last = now;
    PR.rig.setReduced(reducedMotion());
    PR.rig.frame(now, dt / (PR.slow ? 3 : 1));
    PR.raf = requestAnimationFrame(frame);
  };
  if (!PR.raf) PR.raf = requestAnimationFrame(frame);
}
export function prSignal(id) {
  const D = simData(), sg = D.signals[id]; if (!sg || !PR.rig) return;
  PR.rig.play(id, sg.durationSec, performance.now());
  PR.caption = sg.caption;
  const c = document.getElementById("pr-caption"); if (c) c.textContent = sg.caption;
}
export function prPose(p) {
  PR.pose = p; if (!PR.rig) return;
  PR.rig.update({ pose: p, layers: p === "crouch" ? { ears: "flat", tail: "tucked", eyes: "wide" } : p === "wiggle" ? { tailWag: "fast" } : { tailWag: "loose" }, signals: [], asleep: p === "lieAsleep" }, performance.now());
  PR.caption = t("sim.ui.pose." + p);
  const c = document.getElementById("pr-caption"); if (c) c.textContent = PR.caption;
}

/* ---------- Timing trainer with latency calibration ---------- */
export function timingStart() {
  PR.trainer = { taps: [], fb: t("sim.ui.timing_watch"), t0: 0 };
  queueSit();
}
function queueSit() {
  const T = PR.trainer; if (!T) return;
  prPose("stand");
  const wait = 1200 + Math.floor(Math.random() * 1600);
  T.timer = setTimeout(() => { if (PR.trainer !== T) return; prPose("sit"); T.t0 = performance.now(); T.timer = setTimeout(() => { if (PR.trainer === T && T.t0) tap(true); }, 2500); }, wait);
}
export function tap(missed) {
  const T = PR.trainer; if (!T) return;
  if (!T.t0 && !missed) { T.fb = t("sim.ui.mark_early"); refresh(); return; }
  clearTimeout(T.timer);
  const ms = missed ? null : Math.round(performance.now() - T.t0);
  T.t0 = 0;
  if (ms != null) { T.taps.push(ms); haptic("mark"); }
  T.fb = ms == null ? t("sim.ui.mark_missed") : t("sim.ui.timing_ms", { ms });
  announce(T.fb);
  if (T.taps.length >= 5) {
    const sorted = T.taps.slice().sort((a, b) => a - b), med = sorted[2];
    /* A reaction always takes some time; only the part over a quick reaction (about 250 ms) is input delay. */
    const lat = Math.max(0, Math.min(UI().latencyMaxMs, med - 250));
    simS().settings.latencyMs = lat;
    tel("sim_setting", { name: "latencyMs", value: lat });
    PR.trainer = null; PR.caption = t("sim.ui.timing_done", { ms: med, lat });
    persist(true);
  } else queueSit();
  refresh();
}
/* Keyboard focus goes back to the same control after the redraw (2.4.3); not after a tap, so Space still marks. */
function refresh() { const host = document.getElementById("sim-practice"); if (host) { let k = null; try { if (document.activeElement.matches(":focus-visible")) k = focusKey(); } catch (e) { /* old browser */ } host.innerHTML = practiceHtml(); PR.rig = null; mountPractice(); restoreFocus(k); } }
export function closePractice() { if (PR.trainer) clearTimeout(PR.trainer.timer); PR.trainer = null; PR.on = false; if (PR.raf) cancelAnimationFrame(PR.raf); PR.raf = 0; }
export const practiceOpen = () => PR.on && !!S;
