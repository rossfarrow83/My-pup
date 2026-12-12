/* Coaching and hints (spec 8.1, 8.2). No tutorial wall: each mechanic gets one line of coaching the first time
   the story needs it, with a glow on the thing to use, and the line goes once the player has done it. Hints
   appear only when the player seems stuck, and climb a ladder: the puppy looks at what it needs, then a glow on
   the button, then a sentence, then "Show me". Hints never change the score and never appear in live quiet hours. */
import { t } from "../../core/i18n.js";
import { whyLink } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { tel } from "./feedback.js";
import { UI, sim } from "./store.js";

/* ---------- Coaching (progressive disclosure, spec 8.1) ---------- */
/* Each step: when it applies, what to glow, and which command marks it done. */
const COACH = [
  { id: "carry", when: (v) => v.indicators.bubbles.some((b) => b.id === "toilet") || v.puppy.signals.some((s) => s.id === "circling" || s.id === "noseDown"), glow: '[data-sim-act="takeOut"]', doneBy: ["takeOut", "carry"] },
  { id: "feed", when: (v) => v.clock.minuteOfDay >= 450 && v.log.mealsToday === 0 && !v.clock.isNight, glow: '[data-sim-act="feed"]', doneBy: ["feed"] },
  { id: "afterMeal", when: (v) => v.log.lastMeal != null && v.log.lastMeal < 20 && !v.puppy.asleep, glow: '[data-sim-act="takeOut"]', doneBy: ["takeOut"] },
  { id: "nap", when: (v) => v.puppy.signals.some((s) => s.id === "yawnTired" || s.id === "slowBlink"), glow: "#sim-pup", doneBy: ["carry", "putMat", "crate"] },
  { id: "stroke", when: (v) => v.clock.minuteOfDay >= 600 && !v.puppy.asleep && v.puppy.ladderRung === 0, glow: '[data-sim-act="stroke"]', doneBy: ["stroke"] },
  { id: "swap", when: (v) => v.puppy.behaviour === "chew" && v.world.items.some((i) => i.room === v.puppy.room), glow: '[data-sim-act="giveChew"]', doneBy: ["redirect", "giveChew", "tidy"] },
  { id: "sit", when: (v) => v.clock.minuteOfDay >= 840 && !v.puppy.asleep, glow: '[data-sim-act="train"]', doneBy: ["train"] },
  { id: "alone", when: (v) => v.clock.minuteOfDay >= 1080 && !v.puppy.asleep, glow: '[data-sim-act="more"]', doneBy: ["leave"] },
  { id: "vet", when: (v) => !!(v.decision && v.decision.health), glow: '[data-sim-act="phoneVet"]', doneBy: ["phoneVet", "decide"] }
];
export function coachStep(v) {
  const st = S.sim; if (!st || !v || st.mode === "live" || (st.settings.hints === "off" && st.coachOff)) return null;
  const c = st.coach || (st.coach = {});
  for (const step of COACH) if (!c[step.id] && step.when(v)) return step;
  return null;
}
export function coachHtml(v) {
  const step = coachStep(v);
  glow(step ? step.glow : null, "coach");
  return step ? `<p class="sim-coach" id="sim-coach">${esc(t("sim.ui.coach." + step.id))}${whyLink("coach:" + step.id)} <button class="btn ghost small-btn" data-sim="coachOk" data-id="${step.id}">${t("sim.ui.got_it")}</button></p>` : "";
}
/* A command was used: any coaching it answers is done. */
export function coachDone(type) {
  const st = S.sim; if (!st) return;
  for (const step of COACH) if (step.doneBy.includes(type)) st.coach[step.id] = true;
}

/* ---------- Glows ---------- */
const glows = {};
function glow(sel, who) {
  if (glows[who] === sel) { if (sel) apply(sel); return; }
  if (glows[who]) document.querySelectorAll(glows[who]).forEach((n) => n.classList.remove("sim-glow"));
  glows[who] = sel;
  if (sel) apply(sel);
}
function apply(sel) { requestAnimationFrame(() => document.querySelectorAll(sel).forEach((n) => n.classList.add("sim-glow"))); }

/* ---------- Stuck signals (spec 8.2) ---------- */
const H = { idleMs: 0, urgentSince: null, drops: 0, lateRun: 0, active: null, level: 0, stepMs: 0, shownAt: 0 };
export function noteInput() { H.idleMs = 0; if (H.active) resolve(true); }
export function noteDrop(onNothing) { if (onNothing) { H.drops++; if (H.drops >= UI().hints.dropsOnNothing) { H.drops = 0; show("drops", 3); } } else H.drops = 0; }
export function noteMark(res) { if (res === "late" || res === "early" || res === "missed") { H.lateRun++; if (H.lateRun >= UI().hints.lateMarksRunning) { H.lateRun = 0; show("timing", 3); } } else H.lateRun = 0; }
const LEVEL_MAX = { off: 0, some: 3, lots: 4 };
function show(id, level) {
  const st = S.sim; if (!st || LEVEL_MAX[st.settings.hints] === 0) return;
  if (H.active && H.active !== id) resolve(false);
  H.active = id; H.level = Math.min(level || 1, LEVEL_MAX[st.settings.hints] || 3); H.stepMs = 0; H.shownAt = Date.now();
  st.counts.hints = (st.counts.hints || 0) + 1;
}
function resolve(acted) {
  if (!H.active) return;
  tel("sim_hint", { trigger: H.active, level: H.level, resolved: !!acted && Date.now() - H.shownAt < 60000 });
  H.active = null; H.level = 0;
  glow(null, "hint");
}
/* Called every frame with the latest view and the real milliseconds since the last frame. */
export function hintsTick(v, dt) {
  const st = S.sim, m = sim(); if (!st || !m || !v) return;
  const U = UI().hints;
  if (st.settings.hints === "off" || (st.mode === "live" && v.clock.isNight)) { if (H.active) resolve(false); return; }
  H.idleMs += dt;
  const urgent = !v.puppy.asleep && (v.indicators.bubbles.some((b) => b.id === "toilet") || Object.keys(m.s.signals.open).includes("toilet"));
  const openSince = m.s.signals.open.toilet;
  const urgentMin = urgent && openSince != null ? m.s.t - openSince : 0;
  if (!H.active && urgent && urgentMin >= U.urgentSimMinutes && H.idleMs >= U.idleRealSeconds * 1000) show("urgentNeed", 1);
  if (!H.active && H.idleMs >= U.needAHandRealSeconds * 1000 && (urgent || v.decision)) show("needAHand", 3);
  if (H.active === "urgentNeed" && !urgent) resolve(true);
  if (H.active) {
    H.stepMs += dt;
    const max = LEVEL_MAX[st.settings.hints] || 3, every = U.stepEveryRealSeconds * 1000 * (st.settings.hints === "lots" ? 0.6 : 1);
    if (H.stepMs > every && H.level < max) { H.level++; H.stepMs = 0; }
    const sel = H.active === "urgentNeed" || H.active === "needAHand" ? '[data-sim-act="takeOut"]' : H.active === "timing" ? '[data-sim="practice"]' : "#sim-scene";
    glow(H.level >= 2 ? sel : null, "hint");
    if (H.level === 1 && H.active === "urgentNeed" && st.settings.motion !== "on") { const n = document.getElementById("sim-pup"); if (n) n.classList.add("look"); }
    const host = document.getElementById("sim-hint"), html = hintInner();
    if (host && host.__h !== html) { host.innerHTML = html; host.__h = html; }
  }
}
function hintInner() {
  if (!H.active || H.level < 3) return "";
  const text = t("sim.ui.hint." + H.active);
  return `<p class="sim-hintline">${esc(text)}${H.level >= 4 ? ` <span class="sim-showme" aria-hidden="true">👆</span>` : ""} <button class="btn ghost small-btn" data-sim="hintOk">${t("sim.ui.got_it")}</button>${H.active === "timing" ? ` <button class="btn ghost small-btn" data-sim="practice">${t("sim.ui.open_practice")}</button>` : ""}</p>`;
}
export function hintHtml() { return `<div id="sim-hint">${hintInner()}</div>`; }
export function dismissHint() { resolve(false); const n = document.getElementById("sim-hint"); if (n) { n.innerHTML = ""; n.__h = ""; } }
export const hintState = () => ({ active: H.active, level: H.level });
