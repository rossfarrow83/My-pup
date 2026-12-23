/* The trial screen when the sim2 flag is on. With the flag off nothing here registers, and the old trial
   (features/trial, features/puppy/room.js) is exactly as it was. With it on, the "trial" view is replaced at
   boot by this one, which shows the setup, the key days (play), the debrief, the planner, the "What happened"
   card, the result, and the practice room. A trial that was already running in the old engine finishes there.

   Payments: the quick trial uses the existing "trial" gate (free) and live mode the "live" gate, through the
   same data-mode="live" attribute the old live trial uses, so the paywall needs no change. */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { VIEWS, onAfterRender, onBoot, onInput, registerClick, registerMeCard, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { $, esc, focusView } from "../../core/ui.js";
import { unobscure } from "../a11y.js";
import { catMode } from "../cats/species.js";
import { breed } from "../match.js";
import { gamesHtml, homeRoomHtml } from "../puppy/room.js";
import { accidentEvents, sceneSummary, sessionStart } from "../sim/index.js";
import { command, objectTap, onKey, roomTap, suppressed, wireGestures } from "./controls.js";
import { DB, SIM_DECISIONS, debriefHtml, plannerHtml, resultHtml, runWhatIf, skipHtml } from "./debrief.js";
import { inputMethod, simTrack, tel, watchInput } from "./feedback.js";
import { dismissHint } from "./hints.js";
import { P, doAct, frameStats, lineInView, liveMomentsHtml, playHtml, rerender, startLoop, stopLoop } from "./play.js";
import { PR, closePractice, mountPractice, practiceHtml, prPose, prSignal, tap, timingStart } from "./practice.js";
import { reminderHtml, remindersAtStart } from "./reminders.js";
import { applySetting, setHold, settingsHtml } from "./settings.js";
import { answerMoment } from "./share.js";
import { endTrialNow, finishDayWithPlan, liveResumeSim, persist, resetTrial, runSkip, sim, simS, startSimTrial } from "./store.js";
import { blockedHtml, gameBlocked } from "./tablock.js";
registerMeCard("sim-settings-me", "settings");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* Puppies only: a kitten course (cats flag, kitten chosen) keeps its own trial. The wording file (strings-sim.json)
   is asked for by load.js, which loads this module only in that case. */
export const SIM_ON = flag("sim2") && !catMode;

let oldTrial = null;
/* ---------- The view ---------- */
export function vSim() {
  const tt = S.trial;
  if (oldTrial && (tt.status === "running" || tt.tr || tt.walk)) return oldTrial();
  if (PR.on) return `<div id="sim-practice">${practiceHtml()}</div>`;
  /* the same trial being played in another tab or window: say so, with "Play here instead" (tablock.js) */
  if (gameBlocked()) return blockedHtml();
  const st = simS();
  if (st.phase !== "idle" && !sim() && st.phase !== "result") st.phase = "idle";
  const restored = st.restored ? `<div class="alert"><p>${t("sim.ui.restored")}</p></div>` : "";
  switch (st.phase) {
    case "play": {
      if (st.mode === "live" && st.liveDebrief) return restored + debriefHtml(true);
      return `<h1 class="sr-only">${t("sim.ui.setup_title")}</h1>${restored}${st.mode === "live" ? awayHtml() : ""}<div id="sim-play" class="sim-play">${playHtml()}</div>${st.mode === "live" ? liveMomentsHtml() + reminderHtml() : ""}${st.showSettings ? settingsHtml("trial") + `<button class="btn ghost" data-sim="closeSettings">${t("sim.ui.close_settings")}</button>` : ""}${st.mode === "live" ? `<button class="btn ghost" data-sim="endLive">${t("sim.ui.end_live")}</button>` : ""}`;
    }
    case "debrief": return debriefHtml(false);
    case "planner": return plannerHtml();
    case "skip": return skipHtml();
    case "result": return resultHtml() + gamesHtml();
    default: return setupHtml();
  }
}
function awayHtml() {
  const a = P.away; if (!a || !a.minutes) return "";
  return `<div class="card sim-awaycard"><h3>${t("sim.ui.while_away")}</h3><p>${t("sim.ui.while_away_body", { h: Math.floor(a.minutes / 60), m: a.minutes % 60, acc: a.accidents, out: a.weesOutside, nights: a.nightWakings })}</p><button class="btn ghost" data-sim="awayOk">${t("sim.ui.got_it")}</button></div>`;
}

function setupHtml() {
  const st = simS(), b = breed(), su = st.setup || (st.setup = { mode: "quick", days: 3 }), live = su.mode === "live";
  if (!b) return `${homeRoomHtml()}<h2>${t("sim.ui.setup_title")}</h2><p class="lede">${t("sim.ui.choose_breed_first")}</p><button class="btn" data-go="match">${t("sim.ui.choose_breed")}</button><button class="btn ghost" data-pick="lab">${t("sim.ui.try_lab")}</button>${gamesHtml()}`;
  const diff = st.nextDifficulty || st.difficulty || "realistic";
  const opt = (attr, val, sel, title, why, extra = "") => `<button class="btn opt ${sel ? "sel" : ""}" ${attr}="${val}" aria-pressed="${sel}" ${extra}><b>${title}</b><span class="why">${why}</span></button>`;
  return `${homeRoomHtml()}<h2>${t("sim.ui.setup_title_breed", { name: esc(b.name) })}</h2><p class="lede">${t("sim.ui.setup_lede")}</p>
    <div class="card"><h3 id="sim-mode-h">${t("sim.ui.setup_how")}</h3><div class="stack" role="group" aria-labelledby="sim-mode-h">
      ${opt("data-sim-mode", "quick", !live, t("sim.ui.mode_quick"), t("sim.ui.mode_quick_why"))}
      ${opt("data-sim-mode", "live", live, t("sim.ui.mode_live"), t("sim.ui.mode_live_why"), 'data-mode="live"')}</div></div>
    ${live ? `<div class="card"><h3 id="sim-days-h">${t("sim.ui.live_days")}</h3><div class="seg" role="group" aria-labelledby="sim-days-h">${[3, 7].map((n) => `<button class="btn opt ${su.days === n ? "sel" : ""}" data-sim-days="${n}" aria-pressed="${su.days === n}">${t("sim.ui.days", { n })}</button>`).join("")}</div><p class="small">${t("sim.ui.live_note")}</p></div>`
      : `<div class="card"><h3 id="sim-diff-h">${t("sim.ui.set.difficulty")}</h3><div class="stack" role="group" aria-labelledby="sim-diff-h">${["gentle", "realistic"].map((d) => opt("data-sim-set", "difficulty:" + d, diff === d, t("sim.ui.diff." + d), t("sim.ui.diff_why." + d))).join("")}</div></div>`}
    <button class="btn" data-sim="start" ${live ? 'data-mode="live"' : ""}>${live ? t("sim.ui.start_live") : t("sim.ui.start_quick")}</button>
    <button class="btn ghost" data-sim="practice">${t("sim.ui.open_practice")}</button>
    <p class="note">${t("sim.ui.setup_note")}</p>${gamesHtml()}`;
}

/* ---------- Moving between phases ---------- */
function go(phase) { const st = simS(); st.phase = phase; persist(true); render(); $("#view").scrollTop = 0; focusView(); }
function dayEnded() {
  const st = simS(), m = sim(); if (!m) return;
  stopLoop();
  /* The session ends with the day (played to its end, or "End the day now"): counted like a time-up or a natural break,
     so the simulation's sessions and their length in usage statistics include whole days played (docs/pilot-dryrun.md). */
  if (st.session && !st.session.ended) { st.session.ended = true; tel("sim_session_end", { simMinutes: Math.max(0, m.s.t - st.dayStartT), realSeconds: Math.round((st.session.usedMs || 0) / 1000), reason: "dayEnd" }); }
  const last = m.s.days[m.s.days.length - 1];
  simTrack(sceneSummary(m, last && last.endT === m.s.t ? last : null));
  tel("sim_scene_extra", { hints: st.counts.hints || 0, undos: st.counts.undos || 0 });
  for (const ev of accidentEvents(m, st.dayStartT)) simTrack(ev);
  perfReport();
  DB.open = null; DB.whatIf = null;
  debriefShown();
  go("debrief");
}
/* sim_debrief (docs/analytics.md): once when a debrief is shown (opened false), and again each time "What if?" is
   tried in it (opened true), so the debriefs nobody tried a What if on are counted too. */
function debriefShown() { tel("sim_debrief", { opened: false, whyTaps: simS().counts.whyTaps || 0, whatIf: false }); }
function perfReport() {
  const f = frameStats(); if (!f || f.frames < 60) return;
  const cores = navigator.hardwareConcurrency || 4;
  tel("sim_perf", { device: cores <= 4 ? "low" : cores <= 8 ? "mid" : "high", fpsMedian: f.medianFps, fpsP5: f.p5Fps, catchUpMs: P.away ? P.away.ms || 0 : 0 });
}
P.onDayEnd = dayEnded;
P.onRerender = wireGestures;
P.onLiveDay = () => { const st = simS(); st.liveDebrief = true; persist(true); stopLoop(); debriefShown(); render(); };
P.onLiveEnd = () => { stopLoop(); endTrialNow(); render(); };
function togglePause() {
  const st = simS(); if (st.mode === "live" || st.phase !== "play") return;
  st.paused = !st.paused;
  if (!st.paused && st.session && st.session.ended) st.session = null;
  persist(true); rerender();
  const b = document.querySelector('[data-sim="pause"]'); if (b) b.focus();
  /* On a narrow screen the sticky action bar can cover the paused card and its Carry on button (2.4.11). */
  clearPausedCard();
}
/* The paused card's Carry on must not sit under the sticky action bar (2.4.11). Checked after the next frame and again
   once late layout has settled (fonts, the folded bar with large text, a slow phone), as one pass can come too early. */
function clearPausedCard() {
  const w = innerWidth, h = innerHeight;
  const run = () => { const c = document.getElementById("sim-pausedcard"); if (c && c.isConnected && simS().paused) unobscure(c); };
  /* the later passes only while the window is the size it was on pausing (a resize is its own layout, not a late one) */
  const late = () => { if (innerWidth === w && innerHeight === h) run(); };
  requestAnimationFrame(run); setTimeout(late, 250); setTimeout(late, 800);
}

/* ---------- Clicks ---------- */
const SIM_CMDS = {
  start() {
    const st = simS(), su = st.setup || { mode: "quick", days: 3 };
    if (st.nextDifficulty) { st.difficulty = st.nextDifficulty; st.nextDifficulty = null; }
    startSimTrial({ mode: su.mode, difficulty: st.difficulty || "realistic", breed: S.breed || "default", name: S.pup.name || "", days: su.days });
    st.session = null; DB.open = null; DB.whatIf = null; P.away = null; P.line = null;
    if (su.mode === "live") { remindersAtStart(); st.session = { choice: 0, budgetMs: 0, usedMs: 0 }; simTrack(sessionStart(sim(), { session: 0, indicators: st.settings.indicators, input: inputMethod() })); }
    go("play");
  },
  pause: togglePause,
  what() { P.what = !P.what; rerender(); },
  log() { P.log = !P.log; rerender(); },
  settings() { const st = simS(); st.showSettings = !st.showSettings; if (st.mode !== "live") st.paused = true; persist(true); render(); const n = document.getElementById("sim-settings-trial"); if (n) n.scrollIntoView({ block: "start" }); },
  closeSettings() { simS().showSettings = false; render(); },
  endDay() { const m = sim(); if (!m) return; finishDayWithPlan(); dayEnded(); },
  choose() { const v = P.v; if (!v || !v.decision || !P.cardChoice) return; const option = P.cardChoice; P.cardChoice = null; doAct({ type: "decide", option }); rerender(); lineInView(); },
  newSession() { const st = simS(); st.session = null; st.paused = true; persist(true); rerender(); },
  retrySave() { persist(true); rerender(); },
  coachOk(d) { simS().coach[d.id] = true; persist(); rerender(); },
  hintOk() { dismissHint(); },
  practice() { const st = simS(); if (st.mode !== "live" && st.phase === "play") st.paused = true; stopLoop(); PR.on = true; render(); $("#view").scrollTop = 0; focusView(); },
  toPlanner() { go("planner"); },
  runSkip() {
    const st = simS(), host = $("#view");
    host.innerHTML = `<div class="card"><p>${t("sim.ui.running_weeks")}</p></div>`;
    setTimeout(() => { const r = runSkip(st.plan); if (r && r.lines) { go("result"); } else go(st.phase === "result" ? "result" : "skip"); }, 30);
  },
  startDay() { const st = simS(); st.session = null; st.paused = true; P.line = null; go("play"); },
  toResult() { const host = $("#view"); host.innerHTML = `<div class="card"><p>${t("sim.ui.scoring")}</p></div>`; setTimeout(() => { endTrialNow(); go("result"); }, 30); },
  again() { resetTrial(); go("idle"); },
  liveDebriefDone() { const st = simS(); st.liveDebrief = false; persist(true); render(); },
  endLive() { stopLoop(); endTrialNow(); go("result"); },
  awayOk() { P.away = null; render(); }
};
if (SIM_ON) {
  registerClick((d) => d.simAct != null, (d) => { if (suppressed()) return; command(d.simAct); }, 5);
  registerClick((d) => d.sim != null, (d) => { const fn = SIM_CMDS[d.sim]; if (fn) fn(d); }, 5);
  registerClick((d) => d.simObj != null, (d) => { if (suppressed()) return; objectTap(d.simObj); }, 5);
  registerClick((d) => d.simRoom != null, (d) => { if (suppressed()) return; roomTap(d.simRoom); }, 5);
  registerClick((d) => d.simOpt != null, (d) => { P.cardChoice = P.cardChoice === d.simOpt ? null : d.simOpt; rerender(); const n = document.querySelector(`[data-sim-opt="${d.simOpt}"]`); if (n) n.focus(); }, 5);
  registerClick((d) => d.simSession != null, (d) => {
    const st = simS(), m = +d.simSession;
    st.session = { choice: m, budgetMs: m * 60000, usedMs: 0, ended: false }; st.paused = false;
    simTrack(sessionStart(sim(), { session: m, indicators: st.settings.indicators, input: inputMethod() }));
    persist(true); rerender(); startLoop();
  }, 5);
  registerClick((d) => d.simPlan != null, (d) => { const [k, v] = d.simPlan.split(":"); simS().plan[k] = v; persist(true); render(); const n = document.querySelector(`[data-sim-plan="${d.simPlan}"]`); if (n) n.focus(); }, 5);
  registerClick((d) => d.simTl != null, (d) => { DB.open = +d.simTl; const st = simS(); st.counts.whyTaps = (st.counts.whyTaps || 0) + 1; render(); const n = document.getElementById("sim-why"); if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: "nearest" }); } }, 5);
  registerClick((d) => d.simWhatif != null, (d) => { runWhatIf(d.simWhatif); tel("sim_debrief", { opened: true, whyTaps: simS().counts.whyTaps || 0, whatIf: true }); render(); const n = document.getElementById("sim-wires"); if (n) n.focus(); }, 5);
  registerClick((d) => d.simSet != null, (d) => { applySetting(d.simSet); render(); const n = document.querySelector(`[data-sim-set="${d.simSet.split(":")[0]}:${d.simSet.split(":")[1]}"]`) || document.querySelector(`[data-sim-set^="${d.simSet.split(":")[0]}:"]`); if (n) n.focus(); }, 5);
  registerClick((d) => d.simMode != null, (d) => { simS().setup = Object.assign({ days: 3 }, simS().setup, { mode: d.simMode }); persist(true); render(); const n = document.querySelector(`[data-sim-mode="${d.simMode}"]`); if (n) n.focus(); }, 5);
  /* The go-ahead question on the result (debrief.js): recorded as the hour-by-hour trial records it. */
  registerClick((d) => d.simDec != null, (d) => { if (!SIM_DECISIONS.includes(d.simDec) || S.trial.status !== "done") return; S.trial.decision = d.simDec; persist(true); render(); const n = document.querySelector(`[data-sim-dec="${d.simDec}"]`); if (n) n.focus(); }, 5);
  registerClick((d) => d.simDays != null, (d) => { simS().setup.days = +d.simDays; persist(true); render(); }, 5);
  registerClick((d) => d.simMoment != null, (d) => { answerMoment(d.simMoment); render(); }, 5);
  registerClick((d) => d.prSig != null, (d) => prSignal(d.prSig), 5);
  registerClick((d) => d.prPose != null, (d) => prPose(d.prPose), 5);
  registerClick((d) => d.pr != null, (d) => {
    if (d.pr === "close") { closePractice(); render(); $("#view").scrollTop = 0; return; }
    if (d.pr === "timing") { timingStart(); render(); return; }
    if (d.pr === "yes") tap(false);
  }, 5);
  onInput(".sim-hold", (el) => { setHold(el.value); const l = el.previousElementSibling; if (l) l.textContent = t("sim.ui.set.hold", { ms: simS().settings.holdMs }); });
  onBoot(() => {
    oldTrial = VIEWS.trial;
    registerView("trial", vSim, { tab: "trial" });
    watchInput();
    document.addEventListener("keydown", (e) => { if (S.view === "trial" && S.sim && S.sim.phase === "play" && !PR.on) onKey(e, togglePause); });
    const hide = () => { const st = S.sim; if (!st || st.phase !== "play" || !sim()) return; if (st.mode !== "live" && st.settings.autoPause !== false) st.paused = true; persist(true); stopLoop(); };
    document.addEventListener("visibilitychange", () => { if (document.hidden) hide(); else if (S.view === "trial") render(); });
    window.addEventListener("pagehide", () => { const st = S.sim; if (st && st.phase === "play" && st.session && !st.session.ended) tel("sim_session_end", { simMinutes: sim() ? sim().s.t - st.dayStartT : 0, realSeconds: Math.round((st.session.usedMs || 0) / 1000), reason: "closed" }); hide(); });
  }, 900);
  onAfterRender(() => {
    if (S.view !== "trial") { stopLoop(); if (PR.on && S.view !== "trial") closePractice(); return; }
    /* Coming back to a paused game: the sticky bar can cover the paused card's Carry on, as after pausing (2.4.11). */
    requestAnimationFrame(() => { const c = document.getElementById("sim-pausedcard"); if (c) unobscure(c); });
    if (PR.on) { mountPractice(); return; }
    const st = S.sim;
    if (!st || st.phase !== "play" || !document.getElementById("sim-play")) { stopLoop(); return; }
    if (st.mode === "live" && !P.liveResumed) { P.liveResumed = true; const a = liveResumeSim(); if (a && a.minutes > 5) { P.away = a; render(); return; } }
    rerender();
    wireGestures();
    startLoop();
  }, 60);
  /* The certificate shows the sim trial's plain lines (spec 9.5): no settings, no single number. */
  onAfterRender(() => {
    if (S.view !== "pass" || !S.sim || !S.sim.result || !S.trial.sim) return;
    const cert = document.querySelector("#view .cert"); if (!cert || cert.querySelector(".sim-cert")) return;
    /* a result saved without its lines (an old or partial save) adds nothing rather than an empty list */
    const r = S.sim.result, lines = (Array.isArray(r.lines) ? r.lines : []).filter((l) => typeof l === "string" && l); if (!lines.length) return;
    cert.insertAdjacentHTML("beforeend", `<div class="sim-cert"><h3>${t("sim.ui.cert_title")}</h3><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><p class="small">${r.mode === "live" ? t("sim.ui.result_live") : t("sim.ui.result_quick", { mode: t("sim.ui.diff." + (r.difficulty === "gentle" ? "gentle" : "realistic")) })}</p></div>`);
  }, 70);
  /* Play settings in Me (spec 8.7). */
  onAfterRender(() => {
    if (S.view !== "me") return;
    const v = document.getElementById("view"); if (!v || v.querySelector("#sim-settings-me")) return;
    /* before "Start over", which stays the last card, above the page's footer */
    const last = v.querySelector('[data-act="reset"]'), card = last && last.closest(".card");
    if (card) card.insertAdjacentHTML("beforebegin", settingsHtml("me")); else v.insertAdjacentHTML("beforeend", settingsHtml("me"));
  }, 80);
}
