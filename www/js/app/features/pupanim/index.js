/* The animated puppy (animatedPuppy flag, off by default). main.js loads this with later(...), so with the flag off
   nothing here is fetched. When it loads it adds its stylesheet, hands the rig to features/puppy/drawing.js
   (setPuppyRig), which the Puppy tab's home room and the simulation's room and practice room then draw with, and adds
   a coat pattern choice under the puppy's look in Me.
     rig.js     the rig: the SVG built from the art, and PuppyRig, which sets its state from the simulation's view
     states.js  every engine pose, behaviour and body-language signal mapped to a clip, layers and signal movements
     style.js   the poses and animations (CSS: transforms and opacity only)
     looks.js   the learner's choices (breed size, look, coat pattern, collar) as the rig's look
     art.js     which art to draw: the redrawn puppy's when the art2 flag is on (features/art2 sets it as it loads), else
                art/standin.js, fetched only then (docs/puppy-art-spec.md)
   The stylesheet and the rig go in once there is art: at once when art2 has set it; with art2 on but not loaded yet,
   as it loads (it imports this file first); with art2 off, once the stand-in has arrived, and the screen is drawn
   again. If art2 is on but its art never arrives (it could not be loaded), the stand-in is fetched after all. */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { flag } from "../../core/flags.js";
import { laterLoaded } from "../../core/lazy.js";
import { onAfterRender, registerClick } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { setPuppyRig } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { ART, loadStandin, whenArt } from "./art.js";
import { PATTERN_IDS, rigLook } from "./looks.js";
import { PuppyRig, puppyBody, puppySvg, reducedNow, watchVisible } from "./rig.js";
import { BEHAVIOUR_CLIP, CLIPS, CLIP_LAYERS, POSE_CLIP, SIGNAL_FX, SIGNAL_SHOWS, clipFor, layersFor } from "./states.js";
import { addStyle } from "./style.js";

addStrings("pupanim");
whenArt(() => {
  addStyle();
  setPuppyRig({ svg: puppySvg, body: puppyBody, create: (root, opts) => new PuppyRig(root, opts) });
});
if (!ART) {
  const standIn = () => { if (!ART) loadStandin().then(() => render(), (e) => console.error("Pawprentice: the puppy's art could not be loaded", e)); };
  if (flag("art2") === true) laterLoaded.then(standIn, standIn); else standIn();
}

/* The Puppy tab's home room: its animations pause while the puppy is scrolled out of view. */
onAfterRender(() => { if (S.view === "trial") watchVisible($("#home-dog")); });

/* Me: the coat pattern, under the puppy's look. */
export const coatPattern = () => (PATTERN_IDS.includes(S.pup.coatPattern) ? S.pup.coatPattern : "auto");
export function coatsHtml() {
  const now = coatPattern(), b = pupDog();
  return `<div id="pr-coats"><p class="small" style="margin-top:6px"><b>${t("pupanim.coat_heading")}</b></p><div class="looks pr-coats" role="group" aria-label="${t("pupanim.coat_group")}">${PATTERN_IDS.map((id) => `<button class="look" data-coat="${id}" aria-pressed="${now === id}">${puppySvg(b, "", { pose: "sit", pattern: id, still: true })}<span>${esc(t("pupanim.coat." + id))}</span></button>`).join("")}</div><p class="small">${t("pupanim.coat_note")}</p></div>`;
}
onAfterRender(() => {
  if (!ART || S.view !== "me" || $("#pr-coats")) return;
  const looks = $('#view .looks:not(.pr-coats)'); if (!looks) return;
  const after = looks.nextElementSibling && looks.nextElementSibling.matches('[data-look="-1"]') ? looks.nextElementSibling : looks;
  after.insertAdjacentHTML("afterend", coatsHtml());
});
registerClick((d) => d.coat != null, (d) => {
  if (!PATTERN_IDS.includes(d.coat)) return;
  S.pup.coatPattern = d.coat; save(); render();
  const f = $(`[data-coat="${d.coat}"]`); if (f) f.focus();
}, 71);

/* For the tests and the console: window.TR.pupanim (one name, so nothing here shadows another module's export). */
export const pupanim = { get ART() { return ART; }, PATTERN_IDS, rigLook, PuppyRig, puppySvg, puppyBody, reducedNow, BEHAVIOUR_CLIP, CLIPS, CLIP_LAYERS, POSE_CLIP, SIGNAL_FX, SIGNAL_SHOWS, clipFor, layersFor };
