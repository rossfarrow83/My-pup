/* The realistic kitten trial's modules (kitSim flag), loaded together by load.js once the app's flag-gated modules
   have run. Each registers what it needs as it is imported. */
import * as kitsimData from "./data.js";
import * as kitsimRules from "./rules.js";
import * as kitsimEvidence from "./evidence.js";
import * as kitsimIndex from "./index.js";
import * as kitsimStore from "./store.js";
import * as kitsimView from "./view.js";

export const MODULES = { kitsimData, kitsimRules, kitsimEvidence, kitsimIndex, kitsimStore, kitsimView };
