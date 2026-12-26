/* The realistic kitten trial (kitSim flag, docs/kitten-sim.md) is loaded only when it will be used: the flag on and the
   kitten course (main.js later(...)). With the flag off nothing in features/kitsim is fetched or run, and the kitten
   trial is the hour-by-hour one in features/cats/trial.js, exactly as before.

   This small module runs before the app starts (core/lazy.js), so it asks for its wording file and adds its skills
   evidence and badges in time. The trial itself (all.js: the engine, the kitten's data and the screens) is fetched
   after the flag-gated modules have run, without holding up the first screen; once it is in, the Trial tab is drawn
   again. If it cannot be loaded (offline before it was cached), the hour-by-hour kitten trial stays, as for sim2. */
import { addStrings, contentLocale } from "../../core/content.js";
import { exposeDebug } from "../../core/debug.js";
import { t } from "../../core/i18n.js";
import { laterLoaded } from "../../core/lazy.js";
import { registerBadge, registerSkillSource } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S } from "../../core/state.js";

addStrings("kitsim");

/* The kitten's evidence (features/kitsim/evidence.js; kept in S.cat.ksimEv once earned) on the skills board, standing in
   for the hour-by-hour kitten trial's (content/en/cat-skills.json). */
const EVIDENCE = {
  toilet: [["ks-tray-kind", ["cat-trial-litter"]], ["ks-tray-clean", []]],
  feeding: [["ks-small-meals", ["cat-trial-meals"]], ["ks-food-gradual", []]],
  sleep: [["ks-night-calm", ["cat-night-calm"]], ["ks-safe-room", []]],
  play: [["ks-wand-not-hands", ["cat-trial-plays"]], ["ks-scratch-post", []]],
  health: [["ks-kitten-proof", []], ["ks-health-cards", []], ["ks-phone-vet", []]]
};
export const ksEarned = (id) => !!(S.cat && S.cat.ksimEv && S.cat.ksimEv[id]);
for (const [skill, list] of Object.entries(EVIDENCE)) for (const [id, replaces] of list) registerSkillSource(skill, id, () => ksEarned(id), { label: () => t("kitsim.ev." + id), replaces });
registerBadge("kskind", { ok: () => ksEarned("ks-tray-kind") && ksEarned("ks-wand-not-hands") && ksEarned("ks-scratch-post"), title: () => t("kitsim.badge.kind_title"), description: () => t("kitsim.badge.kind_text") });

export let kitsimLoadedOk = false;
export const kitsimLoaded = laterLoaded.then(() => import("./all.js")).then(async (m) => {
  exposeDebug(m.MODULES);
  /* the kitten's own wording in the current language (English if it cannot be loaded) */
  await m.MODULES.kitsimStore.loadKitText(contentLocale()).catch((e) => console.warn("Pawprentice: the kitten trial's wording stays in English", e));
  m.MODULES.kitsimView.setReady();
  kitsimLoadedOk = true;
  window.TR.kitsimReady = true;
  if (window.TR.ready === true && S.view === "trial") render();
  return true;
}, (e) => {
  console.error("Pawprentice: the realistic kitten trial could not be loaded; using the hour-by-hour kitten trial", e);
  window.TR.kitsimReady = "failed";
  return false;
});
