/* The realistic simulation (sim2 flag) is loaded only when it will be used: the flag on, and a puppy rather than the
   kitten course. Otherwise none of features/sim or features/simui is fetched or run, and the trial is the
   hour-by-hour one in features/trial, exactly as before.

   main.js starts loading the content and this at the same time, and boots once both are ready, so every simulation
   module has registered its views, clicks and hooks before the first render, as if it had been imported up front.
   If the modules cannot be loaded (offline before they were cached), the app carries on with the old trial. */
import { addStrings } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { flag } from "../../core/flags.js";
import { catMode } from "../cats/species.js";

export const SIM_WANTED = flag("sim2") === true && !catMode;
/* The wording file must be asked for now, before loadContent() starts. */
if (SIM_WANTED) addStrings("sim");

export let simLoadedOk = false;
export const simLoaded = !SIM_WANTED ? Promise.resolve(false) : import("./all.js").then((m) => {
  exposeDebug(m.MODULES);
  simLoadedOk = true;
  return true;
}, (e) => {
  console.error("Trial Run: the simulation could not be loaded; using the hour-by-hour trial", e);
  return false;
});
