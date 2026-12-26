/* The life events on the simulation's screens (lifeEvents flag, docs/life-events.md). Fetched with the simulation, after
   the first screen (load.js), so everything it imports from features/simui has already run.
   - The trial's set-up screen lists the five life events, each with "Practise", which opens it in the practice room on
     its own (simui/scenarios.js: open from the start, SC_OPEN), with "Phone the vet" there as always.
   - The practice room's report on a life event adds its "What we learned" line.
   - The day's debrief lists the life events met that day: what you chose on each card (careful, or worth rethinking),
     and the "What we learned" line with its lesson.
   In the trial they come up by themselves (the director, sim/events.js: the "lifeEvents" pool) and are graded like any
   other card. Nothing here is sent anywhere: a life event's cards are reported like every other card (sim_decision). */
import { t } from "../../core/i18n.js";
import { onAfterRender, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";
import { esc } from "../../core/ui.js";
import { lessonLink } from "../simui/play.js";
import { PR } from "../simui/practice.js";
import { SC, SC_OPEN, tryScenario } from "../simui/scenarios.js";
import { sim, simData, simS } from "../simui/store.js";
import { LIFE_IDS } from "./pack.js";

let ready = false;
/* load.js: the pack is being added to the simulation's data, so the screens can show it from the next render. */
export function lifeEventsReady() { ready = true; for (const id of LIFE_IDS) SC_OPEN.add(id); if (window.TR) window.TR.lifeEventsReady = true; }
const defs = () => LIFE_IDS.map((id) => simData().scenarios[id]).filter(Boolean);

/* ---------- The set-up screen ---------- */
export function setupHtml() {
  const list = defs();
  if (!list.length) return "";
  return `<div class="card" id="le-setup"><h3 id="le-setup-h">${t("lifeevents.setup_title")}</h3><p class="small">${t("lifeevents.setup_lede")}</p>
    <ul class="sim-sclist">${list.map((d) => `<li><strong>${esc(d.title)}</strong> <span class="small">${esc(d.body)}</span>
      <button class="btn ghost small-btn" data-le-try="${esc(d.id)}">${t("lifeevents.practise")}<span class="sr-only">: ${esc(d.title)}</span></button></li>`).join("")}</ul>
    <p class="small">${t("lifeevents.draft_note")}</p></div>`;
}

/* ---------- The day's debrief ---------- */
export function debriefHtml(m, from) {
  const met = defs().filter((d) => m.s.scen && m.s.scen.met[d.id] != null && m.s.scen.met[d.id] >= from);
  if (!met.length) return "";
  const D = m.D;
  return `<div class="card" id="le-debrief"><h3>${t("lifeevents.debrief_title")}</h3>${met.map((d) => {
    const beats = new Set(d.beatIds);
    const choices = m.s.decisions.filter((x) => x.t >= from && beats.has(x.card) && D.cards[x.card]).map((x) => {
      const card = D.cards[x.card].card, o = card.options.find((y) => y.id === x.option) || {}, careful = x.phoneVet || x.grade === "best" || x.grade === "good";
      return `<li>${t("lifeevents.choice", { title: esc(card.title), label: esc(o.label || "") })} <em>(${careful ? t("sim.ui.sc.careful") : t("sim.ui.sc.rethink")})</em></li>`;
    }).join("");
    return `<div class="le-event"><h4>${esc(d.title)}</h4>${choices ? `<ul>${choices}</ul>` : ""}<p><strong>${t("lifeevents.learned")}</strong> ${esc(d.debrief)}${lessonLink(d.lesson)}</p></div>`;
  }).join("")}</div>`;
}

/* The practice room's report: "What we learned", after what good handling looks like. */
export function learnedHtml(d) {
  return `<div class="card" id="le-learned"><h3>${t("lifeevents.learned_title")}</h3><p>${esc(d.debrief)}</p><p class="small">${t("lifeevents.draft_note")}</p></div>`;
}

onAfterRender(() => {
  if (!ready || S.view !== "trial" || !S.sim) return;
  const view = document.getElementById("view"); if (!view) return;
  if (PR.on) {
    const run = SC.run, d = run && run.report && LIFE_IDS.includes(run.id) ? simData().scenarios[run.id] : null;
    const again = d && view.querySelector(`#sc-report ~ .row [data-sc-try]`);
    if (again && !view.querySelector("#le-learned")) again.parentElement.insertAdjacentHTML("beforebegin", learnedHtml(d));
    return;
  }
  const st = simS();
  if (st.phase === "idle") {
    const practise = view.querySelector('[data-sim="practice"]');
    if (practise && !view.querySelector("#le-setup")) practise.insertAdjacentHTML("beforebegin", setupHtml());
    return;
  }
  const live = st.phase === "play" && st.mode === "live" && st.liveDebrief;
  if ((st.phase !== "debrief" && !live) || view.querySelector("#le-debrief")) return;
  const m = sim(); if (!m) return;
  const h = debriefHtml(m, live ? Math.max(0, m.s.t - 1440) : st.dayStartT); if (!h) return;
  const cards = view.querySelectorAll(":scope > .card"), after = cards[Math.min(1, cards.length - 1)];
  if (after) after.insertAdjacentHTML("afterend", h); else view.insertAdjacentHTML("beforeend", h);
}, 74);

/* "Practise": the life event on its own in the practice room. */
registerClick((d) => d.leTry != null, (d) => {
  if (!LIFE_IDS.includes(d.leTry)) return;
  PR.on = true;
  tryScenario(d.leTry);
  render();
  const h = document.getElementById("sc-h"); if (h) h.focus();
}, 5);
