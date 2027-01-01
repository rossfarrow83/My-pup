/* The adult dog (art2 flag with the rescue flag; docs/adult-dog-art.md). main.js loads this after the first screen on
   a dog page load when both flags are on, so with either off nothing here is fetched and every drawing is as before.

   It is the redrawn puppy's rig and style with an adult's art (adult-art.js), so every pose, signal, size and coat
   the puppy has, the poses on the way (motion.js) and reduced motion come with it; adult-style.js adds the adult's
   own angles and the grey muzzle. It imports the puppy's entry (puppy.js) first, so the puppy is set up as before.
     - On every dog page load: the "Which course?" choice (features/rescue/track.js) shows the adult dog for the rescue
       course and the puppy for the puppy course (puppy/drawing.js setAdultArt).
     - In the adult rescue dog course (track.js rescueMode): the course's dog is the adult everywhere the puppy was
       drawn: the Road, the dog tab's room and the quick trial, the walk, the hand-over, Me's looks and coats, the
       front-on faces (lessons, the reading test, trial events), the share card and, if it is shown, the game room
       (pupanim/art.js useArt, puppy/drawing.js setPuppyArt and setPuppyRig). Me adds a choice of a grey muzzle, for
       an older dog (S.pup.greyMuzzle; a look, not another animal).
   Accessible names say who, the pose and the body language: "Rex, an adult dog, lying down, relaxed" (strings-art2.json,
   art2.adult.*). */
import "./puppy.js";
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, onBoot, registerAction } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $ } from "../../core/ui.js";
import { useArt } from "../pupanim/art.js";
import { puppySvg } from "../pupanim/rig.js";
import { CSS as PR_CSS } from "../pupanim/style.js";
import { CLIPS, POSE_CLIP } from "../pupanim/states.js";
import { dogBody, setAdultArt, setPuppyArt, setPuppyRig } from "../puppy/drawing.js";
import { pupDog, pupWeeks } from "../puppy/growth.js";
import { coursePic, rescueMode } from "../rescue/track.js";
import ADULT, { SENIOR } from "./adult-art.js";
import { ADULT_CSS } from "./adult-style.js";
import { adultFace, FACE_LABEL, FACE_MOODS } from "./face.js";
import { Art2Rig } from "./motion.js";
import { addStyle } from "./morph.js";
import PUPPY from "./puppy-art.js";
import { CSS } from "./style.js";

addStrings("art2");
addStyle("a2-adult-style", ADULT_CSS);

/* ---------- Words ---------- */
/* The body language a drawing shows, in a word or two: from the signals first (they are what the learner reads),
   then the pose. */
const STATE_SIG = [["growl", "growl"], ["whaleEye", "whaleEye"], ["lipLick", "lipLick"], ["yawnNotTired", "yawn"], ["yawnTired", "yawn"], ["stiffen", "tense"], ["tailTucked", "stressed"], ["crouchEarsBack", "stressed"], ["whineSoft", "worried"], ["crying", "worried"], ["quietOffColour", "worried"], ["atDoor", "alert"], ["playBow", "playful"], ["looseWiggle", "playful"]];
const STATE_CLIP = { sleep: "asleep", cower: "worried", whine: "worried", freeze: "tense", play: "playful", bow: "playful", mouthy: "playful", wag: "playful", jump: "excited", zoomies: "excited", trot: "alert" };
const STATES = ["relaxed", "playful", "excited", "alert", "asleep", "worried", "stressed", "lipLick", "whaleEye", "growl", "tense", "yawn"];
const stateOf = (clip, sig = []) => (STATE_SIG.find(([s]) => sig.includes(s)) || [])[1] || STATE_CLIP[clip] || "relaxed";

/* A still drawing's pose (the puppy's still poses: stand, sit, lie...) or a clip, as a clip. */
const stillPose = (pose) => (pose === "lie" ? "lieAsleep" : POSE_CLIP[pose] ? pose : CLIPS.includes(pose) ? pose : "stand");
const clipOf = (pose) => { const p = stillPose(pose); return POSE_CLIP[p] || p; };
const greyOn = () => !!(rescueMode && S && S.pup && S.pup.greyMuzzle);
/* Who: the label the caller gives (the course choice: "An adult rescue dog"), else the dog's name, else "an adult dog". */
function who(b, senior) {
  if (b && b.label) return b.label;
  if (b && b.name) return senior ? t("art2.adult.named_older", { name: b.name }) : t("art2.adult.named", { name: b.name });
  return senior ? t("art2.adult.an_older_dog") : t("art2.adult.a_dog");
}
const labelFor = (b, clip, sig, senior) => who(b, senior) + ", " + t("art2.adult.pose." + clip) + ", " + t("art2.adult.state." + stateOf(clip, sig));

/* ---------- Drawings ---------- */
/* The adult dog as an SVG. pose: a still pose or a clip; opts: { sig (signals to show), senior, label ("" when the
   element around it is labelled), still, reduced, pattern }. */
function adultSvg(b, pose, opts = {}) {
  const senior = opts.senior != null ? !!opts.senior : greyOn(), clip = clipOf(pose), sig = opts.sig || [];
  const label = opts.label != null ? opts.label : labelFor(b, clip, sig, senior);
  return puppySvg(b, label, { pose: clip, art: senior ? SENIOR : ADULT, sig, still: opts.still, reduced: opts.reduced, pattern: opts.pattern });
}
/* Still drawings (the Road, the quick trial, the walk, Me...): held still, as the puppy's are. */
const body = (b, pose) => adultSvg(b, pose, { still: true });
function face(b, mood, opts = {}) {
  const m = FACE_MOODS.includes(mood) ? mood : "happy", senior = opts.senior != null ? !!opts.senior : greyOn();
  return adultFace(b, m, who(b, senior) + ", " + t("puppy.drawing." + FACE_LABEL[m]), senior);
}
/* For pictures (the share card): the same drawing with every stylesheet it needs inside it. */
const card = (b, pose) => body(b, pose).replace(/^<svg([^>]*)>/, `<svg$1><style>${PR_CSS}${CSS}${ADULT_CSS}</style>`);
/* The dog tab's room: alive (breathing, blinking), as the puppy's is there. */
const rigBody = (b, pose) => adultSvg(b, pose);
/* The puppy, for the puppy course's card beside it on the course choice (in the rescue course every other drawing is
   the adult): the puppy's art, still, with its own wording ("Biscuit, sitting"), as puppy.js draws it. */
const PUP_WORDS = { stand: "standing", walk: "walking", sit: "sitting", lie: "lying_down_asleep", bow: "in_a_play_bow", sniff: "sniffing_the_ground", happy: "standing_happy", down: "lying_down_watching", paw: "sitting_offering_a_paw" };
const puppyStill = (b, pose) => puppySvg(b, (b.label || t("puppy.drawing.puppy", { name: b.name })) + ", " + t("puppy.drawing." + (PUP_WORDS[pose] || "standing")), { pose: stillPose(pose), art: PUPPY, still: true });

if (rescueMode) {
  /* (with the saved progress: on a page load that brings everything in before the first screen, a link or a screen of
     the course's screens, S is set only at start-up, so the art is chosen just before the first render) */
  if (S) useArt(greyOn() ? SENIOR : ADULT);
  else { let chosen = false; onBeforeRender(() => { if (!chosen) { chosen = true; useArt(greyOn() ? SENIOR : ADULT); } }, 0); }
  setPuppyArt({ face, body, card });
  setPuppyRig({ svg: puppySvg, body: rigBody, create: (root, opts) => new Art2Rig(root, opts) });
  setAdultArt({ body, puppy: puppyStill });
} else {
  setAdultArt({ body });
}
/* The Road and the course choice (the first run) are drawn before this loads and are not drawn again under the
   person: once its wording is in, swap their dogs in place (the buttons and their focus stay), as puppy.js does. */
onBoot(() => {
  const road = $(".road-pup");
  if (rescueMode && road && S.view === "road") road.innerHTML = dogBody(pupDog(), pupWeeks() >= 14 ? "sit" : "stand");
  for (const btn of document.querySelectorAll('.track-pick [data-course="rescue"], .track-pick [data-course="puppy"]')) {
    const old = btn.querySelector("svg"); if (!old) continue;
    const tmp = document.createElement("div"); tmp.innerHTML = coursePic(btn.getAttribute("data-course"));
    if (tmp.firstElementChild) old.replaceWith(tmp.firstElementChild);
  }
});

/* ---------- Me: a grey muzzle, for an older dog (rescue course only) ---------- */
function greyHtml() {
  const on = greyOn();
  return `<div id="a2-grey"><div class="looks a2-grey" role="group" aria-label="${t("art2.adult.grey_group")}"><button class="look" data-act="a2grey" aria-pressed="${on}">${adultSvg(pupDog(), "sit", { senior: true, still: true, label: "" })}<span>${t("art2.adult.grey_muzzle")}</span></button></div></div>`;
}
if (rescueMode) {
  onAfterRender(() => {
    if (S.view !== "me" || $("#a2-grey")) return;
    /* after the coat patterns (pupanim/index.js), else after the looks and their "breed's own coat" button */
    const looks = $("#view .looks:not(.pr-coats):not(.a2-grey)"), own = looks && looks.nextElementSibling;
    const after = $("#pr-coats") || (own && own.matches('[data-look="-1"]') ? own : looks); if (!after) return;
    after.insertAdjacentHTML("afterend", greyHtml());
  }, 600);
  registerAction("a2grey", () => {
    S.pup.greyMuzzle = !S.pup.greyMuzzle; save();
    useArt(S.pup.greyMuzzle ? SENIOR : ADULT);
    render();
    const f = $('[data-act="a2grey"]'); if (f) f.focus();
  });
}

/* For the tests and the console: window.TR.art2Adult (one name, as puppy.js and kitten.js do). */
export const art2Adult = { ART: ADULT, SENIOR, PUPPY, STATES, FACE_MOODS, CLIPS, stateOf, clipOf, labelFor, who, adultSvg, body, face, card, greyHtml, puppy: puppyStill };
