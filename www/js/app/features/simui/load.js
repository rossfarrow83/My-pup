/* The realistic simulation (sim2 flag) is loaded only when it will be used: the flag on, and a puppy rather than the
   kitten course. Otherwise none of features/sim or features/simui is fetched or run, and the trial is the
   hour-by-hour one in features/trial, exactly as before.

   main.js starts loading the content and this at the same time, and boots once both are ready, so every simulation
   module has registered its views, clicks and hooks before the first render, as if it had been imported up front.
   They run after the flag-gated modules that are switched on (core/lazy.js, laterLoaded), which main.js imports
   before them, as before. The engine (sim/index.js, all.js's first import) is asked for at the same time as all.js,
   so its files are fetched a round trip sooner; it still runs first.
   If the modules cannot be loaded (offline before they were cached), the app carries on with the old trial. */
import { addStrings, contentLocale } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { flag } from "../../core/flags.js";
import { laterLoaded } from "../../core/lazy.js";
import { t } from "../../core/i18n.js";
import { onAfterRender } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { catMode } from "../cats/species.js";

export const SIM_WANTED = flag("sim2") === true && !catMode;
/* The wording file must be asked for now, before loadContent() starts. */
if (SIM_WANTED) addStrings("sim");

export let simLoadedOk = false;
export const simLoaded = !SIM_WANTED ? Promise.resolve(false) : laterLoaded.then(() => Promise.all([import("./all.js"), import("../sim/index.js")])).then(async ([m]) => {
  exposeDebug(m.MODULES);
  /* the simulation's own wording in the current language (English if it cannot be loaded) */
  await m.MODULES.simuiStore.loadSimText(contentLocale()).catch((e) => console.warn("Trial Run: the simulation's wording stays in English", e));
  simLoadedOk = true;
  return true;
}, (e) => {
  console.error("Trial Run: the simulation could not be loaded; using the hour-by-hour trial", e);
  return false;
});

/* A simulation trial saved part-way while the simulation is switched off (sim2: false) or could not be loaded: it stays
   in S.sim untouched, and carries on where it was when the simulation is back. Meanwhile the Road and the Trial tab say
   so and offer the quick (hour-by-hour) trial, instead of a "Carry on" that leads to nothing. */
const UNDER_WAY = ["play", "debrief", "planner", "skip"];
export const simPaused = () => !simLoadedOk && !catMode && !!(S.sim && typeof S.sim === "object" && S.sim.save && UNDER_WAY.includes(S.sim.phase));
export function simPausedHtml() {
  if (!simPaused()) return "";
  const start = S.trial.status !== "running" ? `<button class="btn" data-go="trial">${t("road.sim_paused_start")}</button>` : "";
  return `<div class="card" id="sim-paused"><h3>${t("road.sim_paused_title")}</h3><p class="small">${t("road.sim_paused_text")}</p>${S.view === "trial" ? "" : start}</div>`;
}
onAfterRender(() => {
  if (!simPaused() || $("#sim-paused")) return;
  const view = $("#view"); if (!view) return;
  if (S.view === "road") { const road = $("#road"); if (road) road.insertAdjacentHTML("beforebegin", simPausedHtml()); }
  else if (S.view === "stop") { const it = view.querySelector('.card .items [data-go="trial"]'), card = it && it.closest(".card"); if (card) card.insertAdjacentHTML("afterend", simPausedHtml()); }
  else if (S.view === "trial" && S.trial.status !== "running") view.insertAdjacentHTML("afterbegin", simPausedHtml());
}, 58);
