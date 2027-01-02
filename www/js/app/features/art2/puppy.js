/* The redrawn puppy (art2 flag, off by default; docs/art2.md). main.js loads this with later(...) after the first
   screen, only on a puppy page load, so with the flag off nothing here is fetched and the puppy is drawn as before.

   It builds on the animated puppy (features/pupanim, which it imports, so the rig comes with it even when the
   animatedPuppy flag is off) and changes only how the puppy looks and moves:
     puppy-art.js  the new art for the rig (three sizes, every coat), set with pupanim/art.js useArt()
     style.js      its stylesheet: brows and shape cues that follow the body language, blinking, the wag by mood
     motion.js     the poses on the way between two poses (Art2Rig); morph.js moves drawings that are rebuilt
     face.js       the front-on face (lessons, the reading test, games), through puppy/drawing.js setPuppyArt()
     room.js       the game room's walls, floor, light and props (the "roomArt" screen part, core/registry.js)
   The still drawings elsewhere (the Road, the walk game, the hand-over screen...) are the rig's drawing in the same
   pose, held still; the share card gets the same drawing with its stylesheet inside, so it works as a picture. */
import "../pupanim/index.js";
import { t } from "../../core/i18n.js";
import { onAfterRender } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { useArt } from "../pupanim/art.js";
import { PuppyRig, puppyBody, puppySvg } from "../pupanim/rig.js";
import { CSS as PR_CSS } from "../pupanim/style.js";
import { POSE_CLIP } from "../pupanim/states.js";
import { BREEDS } from "../match.js";
import { dogBody, setPuppyArt, setPuppyRig } from "../puppy/drawing.js";
import { LOOKS, pupDog, pupWeeks } from "../puppy/growth.js";
import ART2 from "./puppy-art.js";
import { face, FACE_MOODS } from "./face.js";
import { Art2Rig, onMove, route } from "./motion.js";
import { addStyle, morph } from "./morph.js";
import { installRoom, ROOM_CSS } from "./room.js";
import { CSS } from "./style.js";

useArt(ART2);
addStyle("a2-style", CSS + ROOM_CSS);
installRoom();
setPuppyRig({ svg: puppySvg, body: puppyBody, create: (root, opts) => new Art2Rig(root, opts) });

/* The still drawings: the old drawing's pose names and wording ("Biscuit, sitting"), the rig's drawing held still. */
const WORDS = { stand: "standing", walk: "walking", sit: "sitting", lie: "lying_down_asleep", bow: "in_a_play_bow", sniff: "sniffing_the_ground", happy: "standing_happy", down: "lying_down_watching", paw: "sitting_offering_a_paw" };
const label = (b, pose) => (b.label || t("puppy.drawing.puppy", { name: b.name })) + ", " + t("puppy.drawing." + (WORDS[pose] || "standing"));
const stillPose = (pose) => (pose === "lie" ? "lieAsleep" : POSE_CLIP[pose] ? pose : "stand");
function body(b, pose) { return puppySvg(b, label(b, pose), { pose: stillPose(pose), still: true }); }
/* For pictures (the share card): the same drawing with both stylesheets inside it. */
function card(b, pose) { return body(b, pose).replace(/^<svg([^>]*)>/, `<svg$1><style>${PR_CSS}${CSS}</style>`); }
setPuppyArt({ face, body, card });

/* The Road is drawn before this loads: swap its puppy in place (the button and its focus stay). */
const road = $(".road-pup");
if (road && S.view === "road") road.innerHTML = dogBody(pupDog(), pupWeeks() >= 14 ? "sit" : "stand");

/* The first run's first screen (features/onboarding2) is drawn before this loads too, so the first puppy a new visitor
   met was the old drawing: swap the big one and the four looks in place (the buttons, focus and labels stay). */
const hello = $("#ob2-pup");
if (hello && S.view === "intro") {
  hello.innerHTML = dogBody(pupDog(), "sit");
  for (const b of document.querySelectorAll("[data-ob2look]")) { const lk = LOOKS[+b.dataset.ob2look]; if (lk) b.innerHTML = dogBody(Object.assign({}, BREEDS[0], lk, { label: lk.name }), "sit"); }
}

/* The Puppy tab's puppy and the hour-by-hour trial's are rebuilt after a trick, a tap or a new hour: they stay alive
   (breathing, blinking: not held still) and move from their last pose to the new one. */
const HOSTS = ["home-dog", "live-dog"], SEL = HOSTS.map((x) => "#" + x).join(",");
const wake = (h) => { const s = h.querySelector("svg.pr"); if (s) { s.classList.remove("pr-still"); morph(h, "data-clip", onMove); } };
let mo = null;
function watchHosts() {
  for (const id of HOSTS) { const h = document.getElementById(id); if (h) wake(h); }
  if (mo || typeof MutationObserver !== "function") return;
  const view = document.getElementById("view"); if (!view) return;
  mo = new MutationObserver((list) => {
    for (const r of list) {
      const h = r.target && r.target.closest && r.target.closest(SEL);
      if (h && [...r.addedNodes].some((x) => x.nodeName === "svg")) wake(h);
    }
  });
  mo.observe(view, { childList: true, subtree: true });
}
onAfterRender(watchHosts);

/* For the tests and the console: window.TR.art2 (one name, as pupanim does). */
export const art2 = { ART: ART2, FACE_MOODS, face, body, card, route, Art2Rig, isRig: (r) => r instanceof Art2Rig && r instanceof PuppyRig };
