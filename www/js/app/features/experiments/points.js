/* Every experiment point the app ships (docs/experiments.md, "Adding a point"; notes: docs/code-notes.md). */
import { experimentPoint } from "../../core/experiment-points.js";

/* The first run's first screen: headline and the line under it (docs/code-notes.md). */
export const INTRO_POINT = experimentPoint("onboarding.intro", { control: "", b: "intro_b" }, {
  about: "First run, step 1: the headline and the line under it (two wordings)",
  courses: ["puppy"]
});

/* The paywall (payments flag): where "Always free" sits. control: below the passes, as it is; b: above them, before
   "What a pass opens". Presentation only: the same cards, wording, passes and prices, in another order. */
export const PAYWALL_POINT = experimentPoint("paywall.explainer", { control: "free_last", b: "free_first" }, {
  about: "Paywall: \"Always free\" below the passes (as now) or above them. Order only: same wording and prices"
});
