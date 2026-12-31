/* Life scenarios in the practice room (plan item B2, spec 8.3): try one situation on its own (the first vet visit,
   fireworks, car travel...) with a fresh puppy of the right age. The puppy's day runs on the careful carer's
   routine; you answer the scenario's cards, can phone the vet at any time, and see why each choice helps or not,
   with a link to its lesson. Nothing is scored or saved: the run lives in memory only.

   A scenario opens here once it has come up in your trial (sim.s.scen.met), and all of them once a trial is
   finished. The debrief and the result also list what poor handling has left for later ("May be harder later"). */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { registerClick, onAfterRender } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { catMode } from "../cats/species.js";
import { carerPolicy, carryShown, runScenario, scenarioFinished, scenarioReport, startScenario } from "../sim/index.js";
import { announce } from "./feedback.js";
import { lessonLink } from "./play.js";
import { persist, sim, simData, simS, simWords } from "./store.js";

/* The scenario being tried: { id, sim, line, why, choice, report } */
export const SC = { run: null };

const SIM_ON = flag("sim2") && !catMode;
const defs = () => simData().scenarioList;

/* Scenario ids that have come up in a trial on this device, kept in S.sim.scenSeen. */
function seen() {
  const st = simS(), out = new Set(Array.isArray(st.scenSeen) ? st.scenSeen : []);
  const m = sim();
  if (m && m.s.scen) for (const id of Object.keys(m.s.scen.met)) out.add(id);
  return out;
}
function remember() {
  const st = simS(), before = (st.scenSeen || []).length, all = [...seen()];
  if (all.length !== before) { st.scenSeen = all; persist(); }
}
/* Scenarios open from the start, whatever the trial has met (a flag-gated feature's own: the life events,
   features/lifeevents). Empty otherwise. */
export const SC_OPEN = new Set();
const unlocked = (id) => SC_OPEN.has(id) || !!(S.sim && S.sim.result) || seen().has(id);

/* ---------- The list (in the practice room) ---------- */
export function scenariosListHtml() {
  remember();
  return `<div class="card" id="sim-scenarios"><h3 id="sim-scenarios-h" tabindex="-1">${t("sim.ui.sc.title")}</h3><p class="small">${t("sim.ui.sc.lede")}</p>
    <ul class="sim-sclist">${defs().map((d) => `<li><strong>${esc(d.title)}</strong> <span class="small">${esc(d.body)}</span>
      ${unlocked(d.id) ? `<button class="btn ghost small-btn" data-sc-try="${esc(d.id)}">${t("sim.ui.sc.try")}<span class="sr-only">: ${esc(d.title)}</span></button>` : `<span class="small">${t("sim.ui.sc.locked")}</span>`}</li>`).join("")}</ul>
    <p class="small">${t("sim.ui.sc.unlock_note")}</p></div>`;
}

/* ---------- One scenario ---------- */
export const scenarioActive = () => !!SC.run;

export function scenarioHtml() {
  const R = SC.run, m = R.sim, def = simData().scenarios[R.id], v = m.getView();
  const head = `<h1 class="h2" id="sc-h" tabindex="-1">${esc(def.title)}</h1><p class="lede">${esc(def.body)}</p>
    ${def.gentle ? `<p class="small">${t("sim.ui.sc.gentle")}</p>` : ""}`;
  if (R.report) return head + reportHtml(R.report);
  const status = `<p class="small" id="sc-status">${t("sim.ui.sc.time", { time: v.clock.time })} · ${esc(v.puppy.describe)}</p>`;
  const line = R.line ? `<div class="card sim-fb" id="sc-line" tabindex="-1" aria-live="polite"><p>${esc(R.line)}</p>${R.lesson ? lessonLink(R.lesson) : ""}</div>` : "";
  const c = v.decision;
  const body = c
    ? `<section class="card sim-card" id="sc-card" aria-labelledby="sc-card-h"><h3 id="sc-card-h" tabindex="-1">${esc(c.title)}</h3><p>${esc(c.body)}</p>
        <div class="stack">${c.options.map((o) => `<button class="btn opt ${R.choice === o.id ? "sel" : ""} ${o.phoneVet ? "vetopt" : ""}" data-sc-opt="${esc(o.id)}" aria-pressed="${R.choice === o.id}">${esc(o.label)}</button>`).join("")}</div>
        ${R.choice ? `<button class="btn" data-sc="choose">${t("sim.ui.choose_this")}</button>` : `<p class="small">${t("sim.ui.choose_hint")}</p>`}</section>`
    : `<div class="card"><button class="btn" data-sc="go" id="sc-go">${t("sim.ui.sc.carry_on")}</button></div>`;
  return head + status + line + body + `<div class="row"><button class="btn ghost vetopt" data-sc="vet">${t("sim.ui.sc.phone")}</button><button class="btn ghost" data-sc="back">${t("sim.ui.sc.back")}</button></div>`;
}

function reportHtml(r) {
  const choices = r.choices.map((c) => `<li><strong>${esc(c.title)}:</strong> ${esc(c.label || "")} <em>(${c.careful ? t("sim.ui.sc.careful") : t("sim.ui.sc.rethink")})</em>
    <br><span class="small">${esc(c.why || "")}</span>${c.lesson ? lessonLink(c.lesson) : ""}</li>`).join("");
  const later = r.carry.length
    ? `<ul>${r.carry.map((c) => `<li><strong>${esc(c.label)}:</strong> ${esc(c.debrief)}${lessonLink(c.lesson)}</li>`).join("")}</ul>`
    : `<p>${t("sim.ui.sc.none_later")}</p>`;
  return `<div class="card" id="sc-report"><h3 id="sc-report-h" tabindex="-1">${t("sim.ui.sc.done_title")}</h3><p>${r.asGood ? t("sim.ui.sc.as_good") : t("sim.ui.sc.not_as_good")}</p><ul class="sim-scchoices">${choices}</ul></div>
    <div class="card"><h3>${t("sim.ui.sc.later_title")}</h3>${later}</div>
    <div class="card"><h3>${t("sim.ui.sc.good_handling")}</h3><p>${esc(r.text)}</p>${lessonLink(r.lesson)}</div>
    <div class="row"><button class="btn" data-sc-try="${esc(r.id)}">${t("sim.ui.sc.again")}</button><button class="btn ghost" data-sc="back">${t("sim.ui.sc.back")}</button></div>`;
}

export function tryScenario(id) {
  if (!unlocked(id)) return;
  const st = simS();
  const m = startScenario({ id, seed: 1 + Math.floor(Math.random() * 1e6), difficulty: st.difficulty === "gentle" ? "gentle" : "realistic", words: simWords });
  /* One carer's routine for the whole run, as the careful carer it is compared with has (sim/scenarios.js
     scenarioCarer) and as the weekend challenge keeps (challenge/weekend.js): a new routine at each card started its
     day plan again, so on about 1 seed in 40 a player who chose the best answer every time was told a careful owner
     would have done better (December 2026, docs/ci.md "Flaky checks"). */
  SC.run = { id, sim: m, policy: carerPolicy(), line: "", lesson: null, choice: null, report: null };
  advance();
}

/* Plays on (the carer's routine) to the next card or the end. A scenario can never hold the day up: runScenario
   stops after two days at the most, and the report is shown then. */
function advance() {
  const R = SC.run; if (!R) return;
  const r = runScenario(R.sim, R.policy, { stopOnCard: true });
  if (r.stoppedBy !== "decision" && (scenarioFinished(R.sim) || r.stoppedBy === "time")) finish();
  else if (r.minutes > 1 && !R.line) R.line = t("sim.ui.sc.later", { n: r.minutes });
}
function finish() {
  const R = SC.run;
  R.report = scenarioReport(R.sim);
}
function choose() {
  const R = SC.run; if (!R || !R.choice) return;
  const card = R.sim.s.events.pending && R.sim.s.events.pending.card;
  const opt = card && R.sim.D.cards[card].card.options.find((o) => o.id === R.choice);
  const r = R.sim.act({ type: "decide", option: R.choice });
  R.choice = null;
  R.line = (r && r.line) || (opt && opt.why) || ""; R.lesson = opt ? opt.lesson : null;
  announce(R.line);
  if (!R.sim.s.events.pending) advance();
}
function phoneVet() {
  const R = SC.run; if (!R) return;
  const r = R.sim.act({ type: "phoneVet" });
  R.line = (r && (r.text || r.line)) || ""; R.lesson = null; R.choice = null;
  announce(R.line);
  if (!R.sim.s.events.pending && !R.report) advance();
}
const focus = (sel) => { const n = document.querySelector(sel); if (n) n.focus(); };

/* "May be harder later" on the debrief and the result: what poor handling in a scenario has left. */
export function carryHtml(m) {
  const list = m ? carryShown(m) : [];
  if (!list.length) return "";
  return `<div class="card" id="sim-carry"><h3>${t("sim.ui.sc.later_title")}</h3><ul>${list.map((c) => `<li><strong>${esc(c.label)}:</strong> ${esc(c.debrief)}${lessonLink(c.lesson)}</li>`).join("")}</ul></div>`;
}

if (SIM_ON) {
  registerClick((d) => d.scTry != null, (d) => { tryScenario(d.scTry); render(); focus("#sc-h"); }, 5);
  registerClick((d) => d.scOpt != null, (d) => { if (!SC.run) return; SC.run.choice = SC.run.choice === d.scOpt ? null : d.scOpt; render(); focus(`[data-sc-opt="${d.scOpt}"]`); }, 5);
  registerClick((d) => d.sc != null, (d) => {
    if (d.sc === "back") { SC.run = null; render(); focus("#sim-scenarios-h"); const n = document.getElementById("sim-scenarios"); if (n) n.scrollIntoView({ block: "start" }); return; }
    if (!SC.run) return;
    if (d.sc === "choose") { choose(); render(); focus(SC.run.report ? "#sc-report-h" : SC.run.sim.s.events.pending ? "#sc-card-h" : "#sc-go"); return; }
    if (d.sc === "go") { SC.run.line = ""; advance(); render(); focus(SC.run.report ? "#sc-report-h" : "#sc-card-h"); return; }
    if (d.sc === "vet") { phoneVet(); render(); focus("#sc-line"); }
  }, 5);
  /* The debrief and the result list the carry-forward effects of the trial so far. */
  onAfterRender(() => {
    if (S.view !== "trial" || !S.sim || (S.sim.phase !== "debrief" && S.sim.phase !== "result")) return;
    const v = document.getElementById("view"); if (!v || v.querySelector("#sim-carry")) return;
    remember();
    const h = carryHtml(sim()); if (!h) return;
    const cards = v.querySelectorAll(":scope > .card"), after = cards[cards.length - 1];
    if (after) after.insertAdjacentHTML("afterend", h); else v.insertAdjacentHTML("beforeend", h);
  }, 75);
}
