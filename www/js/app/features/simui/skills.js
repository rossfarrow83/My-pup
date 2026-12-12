/* The simulation's results on the skills board and the badge shelf (spec 9.2; sim2 flag). features/sim/evidence.js
   works out what a finished trial earned; finishSimTrial (store.js) keeps each piece in S.best.simEv once earned.
   Here each piece becomes skills evidence, standing in for the old trial's "finished a trial with..." items, and two
   badges. The old trial fields the certificate reads (S.trial, S.best) are still filled by finishSimTrial. Levels
   already reached stay (features/skills.js).
   Loaded before the first screen, ahead of the rest of the simulation (load.js simBoot), so the skills board, skill
   levels and badges are complete from the start: it needs only the evidence ids (sim/evidence-ids.js), not the engine. */
import { t } from "../../core/i18n.js";
import { registerBadge, registerSkillSource } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { EVIDENCE } from "../sim/evidence-ids.js";
import { SIM_WANTED } from "./load.js";

/* The old trial's evidence (content/en/skills.json) that the simulation's replaces. */
const REPLACES = { toilet: ["trial-6-toilets", "trial-few-accidents"], feeding: ["trial-6-meals"], sleep: ["night-calm", "night-clean"], play: [], health: [] };
export const simEarned = (id) => !!(S.best && S.best.simEv && S.best.simEv[id]);

if (SIM_WANTED) {
  for (const [skill, ids] of Object.entries(EVIDENCE)) {
    ids.forEach((id, i) => registerSkillSource(skill, "sim-" + id, () => simEarned(id), { label: () => t("sim.ui.ev." + id), replaces: i === 0 ? REPLACES[skill] : [] }));
  }
  registerBadge("simproof", { ok: () => simEarned("puppy-proof"), title: () => t("sim.ui.badge.proof_title"), description: () => t("sim.ui.badge.proof_text") });
  registerBadge("simkind", { ok: () => simEarned("toilet-kind") && simEarned("mouth-redirect"), title: () => t("sim.ui.badge.kind_title"), description: () => t("sim.ui.badge.kind_text") });
}
