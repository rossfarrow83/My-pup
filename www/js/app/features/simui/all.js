/* Every module of the realistic simulation, in load order. Imported only by load.js, and only when the sim2 flag is
   on for a puppy, so the engine and its bundled data (about 160 KB) are not fetched otherwise. */
import * as simEngine from "../sim/index.js";
import * as simuiStore from "./store.js";
import * as simuiFeedback from "./feedback.js";
import * as simuiRig from "./rig.js";
import * as simuiScene from "./scene.js";
import * as simuiHints from "./hints.js";
import * as simuiPlay from "./play.js";
import * as simuiControls from "./controls.js";
import * as simuiDebrief from "./debrief.js";
import * as simuiPractice from "./practice.js";
import * as simuiScenarios from "./scenarios.js";
import * as simuiSettings from "./settings.js";
import * as simuiReminders from "./reminders.js";
import * as simuiShare from "./share.js";
import * as simuiSkills from "./skills.js";
import * as simuiTablock from "./tablock.js";
import * as simuiView from "./view.js";

/* For the window.TR debug namespace. The engine sits under one name (TR.simEngine), so its names do not shadow the app's. */
export const MODULES = { simEngine: { simEngine }, simuiStore, simuiFeedback, simuiRig, simuiScene, simuiHints, simuiPlay, simuiControls, simuiDebrief, simuiPractice, simuiScenarios, simuiSettings, simuiReminders, simuiShare, simuiSkills, simuiTablock, simuiView };
