/* Every experiment point the app ships (docs/experiments.md, "Adding a point"). One place to read for the review:
   these are the only things an experiment can change, and every variant's value is here, in code. A point always
   shows its control unless the experiments flag is on, a running experiment in www/flags.json names it, and the
   person agreed to usage statistics (features/experiments/index.js).

   Imports only core/experiment-points.js, so it always loads (the first run uses it) at no cost, and the admin
   console's Experiments section and the Node tests import it too. */
import { experimentPoint } from "../../core/experiment-points.js";

/* The first run's first screen: its headline and the line under it. control: the wording as it is
   (onboarding.name_your_puppy, onboarding.you_will_look_after_it); b: strings-experiments.json's
   experiments.intro_b_title and experiments.intro_b_lede (drafts in en, de and cy). Puppy course only: the kitten and
   rescue courses reword "puppy" through their own overlays, which do not cover this wording. */
export const INTRO_POINT = experimentPoint("onboarding.intro", { control: "", b: "intro_b" }, {
  about: "First run, step 1: the headline and the line under it (two wordings)",
  courses: ["puppy"]
});

/* The paywall (payments flag): where "Always free" sits. control: below the passes, as it is; b: above them, before
   "What a pass opens". Presentation only: the same cards, wording, passes and prices, in another order. */
export const PAYWALL_POINT = experimentPoint("paywall.explainer", { control: "free_last", b: "free_first" }, {
  about: "Paywall: \"Always free\" below the passes (as now) or above them. Order only: same wording and prices"
});
