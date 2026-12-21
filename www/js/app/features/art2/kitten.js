/* The redrawn kitten (art2 flag, off by default; docs/art2.md). main.js loads this with later(...) after the first
   screen, only on a kitten page load, so with the flag off nothing here is fetched and the kitten is drawn as before.
   It hands features/cats/drawing.js (setKittenArt) the new kittenBody and kittenFace (kitten-art.js) and adds their
   stylesheet (kitten-style.js); every kitten room, game, card and the share card then draws with them. Kitten rooms
   are rebuilt rather than updated, so a pose change moves from the last pose to the new one (motion.js morph). */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender } from "../../core/registry.js";
import { KLOOKS, setKittenArt } from "../cats/drawing.js";
import { KIT_MOODS, KIT_POSES, kitPose, kittenFaceSvg, kittenSvg } from "./kitten-art.js";
import { KIT_CSS } from "./kitten-style.js";
import { addStyle, morph, reduced } from "./morph.js";

addStrings("art2");
addStyle("k2-style", KIT_CSS);

/* The kitten's pattern and eye colour come from its look when the caller passes only a coat (cats/drawing.js does the same). */
const fit = (b) => { const lk = KLOOKS.find((l) => l.coat === b.coat) || {}; return Object.assign({}, b, { pattern: b.pattern || lk.pattern || "tabby", eye: b.eye || lk.eye || "#7FA83A" }); };
const name = (b) => b.label || t("cats.draw.kitten");
/* Wording: the old drawing's for its poses; the two this drawing adds (the tray, curled up asleep) are art2's own. */
const OLD = ["stand", "walk", "sit", "lie", "sniff", "paw", "tailup", "crouch", "pounce", "puffed", "hide", "groom", "scratch", "loaf", "lash", "eat"];
const words = (p) => (OLD.includes(p) ? t("cats.draw.pose." + p) : p === "litter" || p === "curl" ? t("art2.kit_pose." + p) : t("cats.draw.pose.stand"));
const MOODS = ["happy", "needy", "asleep", "away", "lick", "yawn", "whale", "stiff", "hyper", "growl", "slowblink", "earsflat", "hiss", "dilated", "content", "sideways"];

/* raw: the engine's pose when the caller has it (kitsim: "toilet" is the tray, "curl" curled up asleep). */
function body(b, pose, raw) {
  const p = raw === "toilet" ? "litter" : raw === "curl" ? "curl" : kitPose(pose);
  return kittenSvg(fit(b), p, name(b) + ", " + words(p), { reduced: reduced() });
}
function face(b, mood) { const m = MOODS.includes(mood) ? mood : "happy"; return kittenFaceSvg(fit(b), m, name(b) + ", " + t("cats.draw.mood." + m)); }
/* For pictures (the share card): held still, with its stylesheet inside. */
function card(b, pose) { return kittenSvg(fit(b), kitPose(pose), name(b) + ", " + words(kitPose(pose)), { still: true }).replace(/^<svg([^>]*)>/, `<svg$1><style>${KIT_CSS}</style>`); }
setKittenArt({ face, body, card });

/* Kitten rooms are rebuilt on every change: each moves from its last pose to the new one. */
const HOSTS = ["home-dog", "live-dog"], SEL = HOSTS.map((x) => "#" + x).join(",") + ",.ks-kitten";
let mo = null;
const host = (h) => { if (h.classList.contains("ks-kitten") && !h.id) h.id = "ks-kitten"; morph(h, "data-pose"); };
function watch() {
  document.querySelectorAll(SEL).forEach(host);
  if (mo || typeof MutationObserver !== "function") return;
  const view = document.getElementById("view"); if (!view) return;
  mo = new MutationObserver((list) => {
    for (const r of list) for (const x of r.addedNodes) {
      if (x.nodeType !== 1) continue;
      const h = x.matches(SEL) ? x : x.nodeName === "svg" && r.target.closest ? r.target.closest(SEL) : x.querySelector && x.querySelector(SEL);
      if (h) host(h);
    }
  });
  mo.observe(view, { childList: true, subtree: true });
}
onAfterRender(watch);
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.documentElement.classList.toggle("k2-hidden", document.hidden));

/* For the tests and the console: window.TR.art2Kitten. */
export const art2Kitten = { KIT_POSES, KIT_MOODS, body, face, card, kitPose };
