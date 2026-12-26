/* The realistic simulation (sim2 flag) is loaded only when it will be used: the flag on, and a puppy rather than the
   kitten course. Otherwise none of features/sim or features/simui is fetched or run, and the trial is the
   hour-by-hour one in features/trial, exactly as before.

   It loads after the first screen, so the Road does not wait for it (about 190 KB on the wire): as soon as the browser
   is idle after the first render, or at once when a screen needs it (SIM_VIEWS: the Puppy tab, with the trial, its
   debrief and result and the practice room; the certificate of a simulation trial; and the replay, replay/index.js). Until it is there those
   screens show a short loading state (simLoadingHtml), and they are drawn again once it is. What the first screen does
   need loads before it, with the content: the wording (strings-sim.json), and the skills evidence and badges
   (skills.js, with sim/evidence-ids.js), so skill levels, badges and the skills board are the same as before.

   Its modules still run after the flag-gated modules that are switched on (core/lazy.js, laterLoaded: those that load
   after the first screen too; its files are fetched alongside theirs). Their boot hooks
   run as soon as they have loaded (core/registry.js, runHooksSince), and then the screen catches up: drawn again if it
   is one of SIM_VIEWS, otherwise their after-render hooks run once on it as it is (the play settings on Me, the live
   trial's reminders), so nothing the person is typing is lost. Every module of the simulation is hinted at once
   (SIM_FILES), so its import tree costs one round trip, not four.
   If the modules cannot be loaded (offline before they were cached), the app carries on with the old trial. */
import { addStrings, contentLocale } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { flag } from "../../core/flags.js";
import { earlyLoaded, laterLoaded, loadCss, preloadModule } from "../../core/lazy.js";
import { t } from "../../core/i18n.js";
import { hookMark, onAfterRender, onBoot, runHooksSince, wrapView } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { $, focusView } from "../../core/ui.js";
import { catMode } from "../cats/species.js";

/* The adult rescue dog course (rescue flag, features/rescue/) keeps the hour-by-hour trial, with an older dog's settings. */
const rescuePage = () => { try { const d = JSON.parse(localStorage.getItem("trialrun.v1") || "null"); return flag("rescue") === true && !catMode && !!d && d.track === "rescue"; } catch (e) { return false; } };
export const SIM_WANTED = flag("sim2") === true && !catMode && !rescuePage();
/* The wording file must be asked for now, before loadContent() starts. */
if (SIM_WANTED) addStrings("sim");

/* Every module of the simulation but this one, skills.js and the two the app needs without it (sim/migrate.js for
   core/state.js, sim/evidence-ids.js for skills.js), from js/app/. tests/structure.js checks the list is complete. */
export const SIM_FILES = ["all", "store", "feedback", "rig", "scene", "hints", "play", "controls", "debrief", "practice", "scenarios", "settings", "reminders", "share", "tablock", "view"].map((f) => "./features/simui/" + f + ".js")
  .concat(["index", "engine", "data", "defaults.generated", "words", "telemetry", "scoring", "evidence", "scenarios", "state", "actions", "learning", "schedule", "events", "curves", "rng", "needs", "world", "bodylang", "behaviour"].map((f) => "./features/sim/" + f + ".js"));
/* The modules it imports from outside features/sim and features/simui that main.js does not load up front, hinted with
   it: live households' sync (simui/share.js), which loads before the first screen only with liveHouseholds on (main.js).
   tests/structure.js checks the list is complete. */
export const SIM_ALSO = ["./features/live/sync.js"];

/* Before the first render (main.js waits for this with the content): the skills evidence and badges. They run after
   the flag-gated modules needed for the first screen, but are fetched now, alongside them. */
if (SIM_WANTED) ["./features/simui/skills.js", "./features/sim/evidence-ids.js"].forEach(preloadModule);
export const simBoot = !SIM_WANTED ? Promise.resolve() : earlyLoaded.then(() => Promise.all([import("./skills.js"), import("../sim/evidence-ids.js")])).then(([m]) => exposeDebug({ simuiSkills: m }));

/* Scenario packs a flag-gated feature adds to the simulation's data (the life events: lifeEvents flag,
   features/lifeevents/load.js): async (raw, locale) => raw, each registered before the simulation loads and applied
   by simui/store.js loadSimText once it has. None is registered with those flags off, so the data is the bundled one. */
export const SIM_PACKS = [];
/* Their modules (paths as in SIM_FILES), fetched alongside the simulation's own when it starts loading, so a pack
   adds no wait of its own. */
export const SIM_PACK_FILES = [];

export let simLoadedOk = false;
let simFailed = false, started = false, settle;
/* Resolves true once the simulation is loaded and on screen, false if it is not wanted or could not be loaded. */
export const simLoaded = !SIM_WANTED ? Promise.resolve(false) : new Promise((resolve) => { settle = resolve; });
/* Wanted, and not there yet (or still loading). */
export const simPending = () => SIM_WANTED && !simLoadedOk && !simFailed;
/* Wanted, and not known to be missing: what the Road and the other screens go by while it loads. */
export const simExpected = () => SIM_WANTED && !simFailed;

/* The screens that show the simulation. The certificate only for a simulation trial (its plain lines, simui/view.js). */
const SIM_VIEWS = { trial: () => true, pass: () => !!(S.sim && S.sim.result && S.trial.sim) };
const needsSim = () => !!(SIM_VIEWS[S.view] && SIM_VIEWS[S.view]());

/* Starts loading the simulation, once; resolves as simLoaded. */
export function loadSim() {
  if (!SIM_WANTED || started) return simLoaded;
  started = true;
  let mark;
  SIM_FILES.concat(SIM_ALSO, SIM_PACK_FILES).forEach(preloadModule);
  /* Its stylesheet comes with it (index.html has its place, <meta name="lazy-css" content="sim">): nothing drawn before
     the simulation uses it, and its screens are drawn only once it has loaded. */
  const css = loadCss("sim");
  laterLoaded.then(() => {
    mark = hookMark();
    return Promise.all([import("./all.js"), import("../sim/index.js"), css]);
  }).then(async ([m]) => {
    exposeDebug(m.MODULES);
    /* the simulation's own wording in the current language (English if it cannot be loaded) */
    await m.MODULES.simuiStore.loadSimText(contentLocale(), SIM_PACKS).catch((e) => console.warn("Pawprentice: the simulation's wording stays in English", e));
    simLoadedOk = true;
    runHooksSince("boot", mark);
    return true;
  }, (e) => {
    console.error("Pawprentice: the simulation could not be loaded; using the hour-by-hour trial", e);
    simFailed = true;
    return false;
  }).catch((e) => { console.error(e); return simLoadedOk; }).then(async (ok) => {
    try {
      /* Only once the app is on screen (a screen that needs it can ask before the first render ends). */
      if (!S || !document.getElementById("view") || !window.TR || !window.TR.interactive) return;
      const wasLoading = !!document.activeElement && !!document.activeElement.closest && !!document.activeElement.closest("#sim-loading");
      if (needsSim() || (!ok && ["road", "stop", "trial"].includes(S.view))) {
        const { render } = await import("../../core/router.js");
        render();
        if (wasLoading) focusView();
      } else if (ok) runHooksSince("after", mark);
    } catch (e) { console.error(e); } finally { settle(ok); }
  });
  return simLoaded;
}

/* The loading state, in place of a screen that needs the simulation: the same top and tabs, a heading for focusView()
   and a status line; aria-busy until the screen is drawn again. */
export function simLoadingHtml() {
  loadSim();
  return `<div id="sim-loading" class="sim-loading" aria-busy="true"><h1 class="sr-only">${t("router.puppy")}</h1><div class="card" role="status"><p>${t("sim.ui.loading")}</p></div></div>`;
}

if (SIM_WANTED) onBoot(() => {
  /* Those screens show the loading state until it is there (the simulation's own trial view replaces this one at its
     boot; this one then stands for the old trial: simui/view.js oldTrial). They are among the course's screens, which
     usually load after the Road (main.js): each is wrapped as soon as it is registered (core/registry.js wrapView). */
  for (const name of Object.keys(SIM_VIEWS)) wrapView(name, (show) => (...a) => (simPending() && SIM_VIEWS[name]() ? simLoadingHtml() : show(...a)));
  /* Everyone else: once the first screen is drawn and the browser is idle. */
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 50));
  idle(() => loadSim(), { timeout: 1500 });
}, 990);

/* A simulation trial saved part-way while the simulation is switched off (sim2: false) or could not be loaded: it stays
   in S.sim untouched, and carries on where it was when the simulation is back. Meanwhile the Road and the Trial tab say
   so and offer the quick (hour-by-hour) trial, instead of a "Carry on" that leads to nothing. While it is still loading
   it is not on hold: the Trial tab shows the loading state, and "Carry on" waits for it there. */
const UNDER_WAY = ["play", "debrief", "planner", "skip"];
export const simPaused = () => !simExpected() && !catMode && !!(S.sim && typeof S.sim === "object" && S.sim.save && UNDER_WAY.includes(S.sim.phase));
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
