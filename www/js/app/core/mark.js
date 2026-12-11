/* The mark: an L-plate that flips over to a P-plate. Shapes and colours come from brand.json (mark). */
import { BRAND } from "./brand.js";
import { t } from "./i18n.js";
/* The learner plate's letter comes from the wording (mark.learner_letter): L in English and German, D in Welsh (a Welsh
   learner plate is D for dysgwr). L and P are the brand's own paths; other letters are drawn in the same style here. */
const LETTERS = { D: "M17 18H27A15 15 0 0 1 27 48H17ZM27 28V38A5 5 0 0 0 27 28Z" };
export const learnerLetter = () => t("mark.learner_letter");
/* The path for the plate of k ("L" for the learner plate, whatever its letter, or "P"). */
export const platePath = (k) => { const P = BRAND.mark.paths, l = k === "P" ? "P" : learnerLetter(); return l === "P" ? P.passed : LETTERS[l] || P.learner; };
export const plateSvg = (k, label) => { const M = BRAND.mark, P = M.paths;
  return `<svg viewBox="3 5 60 60" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><path d="${P.box}" fill="${M.plate}" stroke="${M.outline}" stroke-width="5"/><path d="${platePath(k)}" fill="${k === "P" ? M.passed : M.learner}" fill-rule="evenodd"/></svg>`; };
export const flipHtml = (on, cls, label) => `<div class="flip ${cls || ""} ${on ? "on" : ""}" role="img" aria-label="${label || (on ? t("mark.p_plate_passed") : t("mark.l_plate_learner_owner"))}"><div class="flip-in"><div class="face front">${plateSvg("L")}</div><div class="face back">${plateSvg("P")}</div></div></div>`;
